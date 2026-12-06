import fs from 'node:fs';
import path from 'node:path';
import { ethers } from 'ethers';
import { DATA_DIR, type LoadedEnv } from '../config/env.js';
import { ensurePrivateDirectory, writePrivateText } from './privateData.js';

export const MAX_TRADING_WALLETS = 200;
const SECP256K1_ORDER = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;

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
  const scalar = BigInt(prefixed);
  return scalar > 0n && scalar < SECP256K1_ORDER ? prefixed : null;
}

export class WalletStore {
  private readonly filePath: string;
  private wallets: StoredWalletEntry[] = [];
  private funderPrivateKey: string | null = null;

  constructor(env: LoadedEnv, dataDir = DATA_DIR) {
    this.filePath = path.join(dataDir, 'wallets.json');
    ensurePrivateDirectory(dataDir);
    this.load(env);
  }

  private save(wallets: StoredWalletEntry[], funderPrivateKey: string | null): void {
    const payload: PersistedWalletFile = { wallets, funderPrivateKey };
    writePrivateText(this.filePath, JSON.stringify(payload, null, 2));
    this.wallets = wallets;
    this.funderPrivateKey = funderPrivateKey;
  }

  private load(env: LoadedEnv): void {
    const exists = fs.existsSync(this.filePath);
    let entries: { privateKey: string; label?: string }[];
    let funder: string | null;
    if (exists) {
      try {
        const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as PersistedWalletFile;
        if (!Array.isArray(parsed.wallets) ||
            !parsed.wallets.every((item) => typeof item?.privateKey === 'string') ||
            (parsed.funderPrivateKey != null && typeof parsed.funderPrivateKey !== 'string')) {
          throw new Error('invalid wallet data');
        }
        entries = parsed.wallets;
        funder = parsed.funderPrivateKey ?? null;
      } catch {
        throw new Error('无法读取本地钱包文件，请检查文件权限和格式');
      }
    } else {
      entries = env.walletPrivateKeys.map((privateKey) => ({ privateKey }));
      funder = env.funderPrivateKey;
    }

    const seen = new Set<string>();
    const wallets: StoredWalletEntry[] = [];
    for (const item of entries) {
      const pk = normalizePrivateKey(item.privateKey);
      if (!pk) continue;
      const addr = new ethers.Wallet(pk).address;
      if (!seen.has(addr.toLowerCase()) && wallets.length < MAX_TRADING_WALLETS) {
        seen.add(addr.toLowerCase());
        wallets.push({ address: addr, privateKey: pk, label: item.label });
      }
    }
    const funderPrivateKey = funder ? normalizePrivateKey(funder) : null;
    if (exists) {
      this.wallets = wallets;
      this.funderPrivateKey = funderPrivateKey;
    } else {
      this.save(wallets, funderPrivateKey);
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

    if (mode === 'append' || importedCount > 0) this.save(base, this.funderPrivateKey);
    return {
      importedCount,
      skippedInvalid,
      duplicates,
      totalCount: this.wallets.length,
    };
  }

  removeWallets(addresses: string[]): number {
    const targets = new Set(addresses.map((a) => a.toLowerCase()));
    const remaining = this.wallets.filter((w) => !targets.has(w.address.toLowerCase()));
    const removed = this.wallets.length - remaining.length;
    if (removed > 0) {
      this.save(remaining, this.funderPrivateKey);
    }
    return removed;
  }

  setFunderPrivateKey(rawKey: string | null): string | null {
    if (!rawKey || !rawKey.trim()) {
      this.save(this.wallets, null);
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
    this.save(this.wallets, norm);
    return addr;
  }
}
