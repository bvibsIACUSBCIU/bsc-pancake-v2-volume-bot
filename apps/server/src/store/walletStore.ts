import fs from 'node:fs';
import path from 'node:path';
import { ethers } from 'ethers';
import { DATA_DIR, type LoadedEnv } from '../config/env.js';

export const MAX_TRADING_WALLETS = 200;

export interface StoredWalletEntry {
  address: string;
  privateKey: string;
  label?: string;
}

interface PersistedWalletFile {
  wallets: StoredWalletEntry[];
  funderPrivateKey: string | null;
}

export interface WalletIdentity {
  index: number;
  address: string;
  privateKey: string;
  label?: string;
}

export function normalizePrivateKey(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const prefixed = trimmed.startsWith('0x') ? trimmed : `0x${trimmed}`;
  if (!/^0x[0-9a-fA-F]{64}$/.test(prefixed)) {
    return null;
  }
  return prefixed;
}

export class WalletStore {
  private readonly filePath: string;
  private wallets: StoredWalletEntry[] = [];
  private funderPrivateKey: string | null = null;

  constructor(env: LoadedEnv, dataDir = DATA_DIR) {
    this.filePath = path.join(dataDir, 'wallets.json');
    fs.mkdirSync(dataDir, { recursive: true });
    this.loadAndMergeEnv(env);
  }

  private writeAtomic(): void {
    const payload: PersistedWalletFile = {
      wallets: this.wallets,
      funderPrivateKey: this.funderPrivateKey,
    };
    const tmpPath = `${this.filePath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpPath, this.filePath);
  }

  private loadAndMergeEnv(env: LoadedEnv): void {
    let loaded: PersistedWalletFile = { wallets: [], funderPrivateKey: null };
    if (fs.existsSync(this.filePath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as PersistedWalletFile;
        loaded = {
          wallets: Array.isArray(parsed.wallets) ? parsed.wallets : [],
          funderPrivateKey: parsed.funderPrivateKey ?? null,
        };
      } catch {
        loaded = { wallets: [], funderPrivateKey: null };
      }
    }

    const seen = new Set<string>();
    const merged: StoredWalletEntry[] = [];

    for (const item of loaded.wallets) {
      const pk = normalizePrivateKey(item.privateKey);
      if (!pk) continue;
      const addr = new ethers.Wallet(pk).address;
      if (!seen.has(addr.toLowerCase()) && merged.length < MAX_TRADING_WALLETS) {
        seen.add(addr.toLowerCase());
        merged.push({ address: addr, privateKey: pk, label: item.label });
      }
    }

    // 若配置文件尚未包含 .env 里的密钥，按去重方式合入
    for (const pk of env.walletPrivateKeys) {
      const norm = normalizePrivateKey(pk);
      if (!norm) continue;
      const addr = new ethers.Wallet(norm).address;
      if (!seen.has(addr.toLowerCase()) && merged.length < MAX_TRADING_WALLETS) {
        seen.add(addr.toLowerCase());
        merged.push({ address: addr, privateKey: norm });
      }
    }

    this.wallets = merged;
    this.funderPrivateKey = loaded.funderPrivateKey
      ? normalizePrivateKey(loaded.funderPrivateKey)
      : env.funderPrivateKey;

    if (!fs.existsSync(this.filePath) || merged.length !== loaded.wallets.length) {
      this.writeAtomic();
    }
  }

  getWallets(): WalletIdentity[] {
    return this.wallets.map((w, idx) => ({
      index: idx + 1,
      address: w.address,
      privateKey: w.privateKey,
      label: w.label,
    }));
  }

  getFunderPrivateKey(): string | null {
    return this.funderPrivateKey;
  }

  getFunderAddress(): string | null {
    return this.funderPrivateKey ? new ethers.Wallet(this.funderPrivateKey).address : null;
  }

  importPrivateKeys(
    rawKeys: string[],
    mode: 'append' | 'replace'
  ): { importedCount: number; skippedInvalid: number; duplicates: number; totalCount: number } {
    const base: StoredWalletEntry[] = mode === 'replace' ? [] : [...this.wallets];
    const seen = new Set(base.map((w) => w.address.toLowerCase()));
    const funderAddr = this.getFunderAddress()?.toLowerCase();

    let importedCount = 0;
    let skippedInvalid = 0;
    let duplicates = 0;

    for (const raw of rawKeys) {
      const norm = normalizePrivateKey(raw);
      if (!norm) {
        if (raw.trim()) skippedInvalid += 1;
        continue;
      }
      const addr = new ethers.Wallet(norm).address;
      const lower = addr.toLowerCase();
      if (seen.has(lower) || (funderAddr && lower === funderAddr)) {
        duplicates += 1;
        continue;
      }
      if (base.length >= MAX_TRADING_WALLETS) {
        throw new Error(`最多支持导入 ${MAX_TRADING_WALLETS} 个交易钱包`);
      }
      seen.add(lower);
      base.push({ address: addr, privateKey: norm });
      importedCount += 1;
    }

    this.wallets = base;
    this.writeAtomic();
    return {
      importedCount,
      skippedInvalid,
      duplicates,
      totalCount: this.wallets.length,
    };
  }

  removeWallets(addresses: string[]): number {
    const targets = new Set(addresses.map((a) => a.toLowerCase()));
    const before = this.wallets.length;
    this.wallets = this.wallets.filter((w) => !targets.has(w.address.toLowerCase()));
    const removed = before - this.wallets.length;
    if (removed > 0) {
      this.writeAtomic();
    }
    return removed;
  }

  setFunderPrivateKey(rawKey: string | null): string | null {
    if (!rawKey || !rawKey.trim()) {
      this.funderPrivateKey = null;
      this.writeAtomic();
      return null;
    }
    const norm = normalizePrivateKey(rawKey);
    if (!norm) {
      throw new Error('补给主钱包私钥格式无效（需为 64 位十六进制私钥）');
    }
    const addr = new ethers.Wallet(norm).address;
    // 若该地址原先在交易钱包中，提示冲突以免自己转自己
    if (this.wallets.some((w) => w.address.toLowerCase() === addr.toLowerCase())) {
      throw new Error('补给主钱包不能与已导入的交易钱包地址重复');
    }
    this.funderPrivateKey = norm;
    this.writeAtomic();
    return addr;
  }
}
