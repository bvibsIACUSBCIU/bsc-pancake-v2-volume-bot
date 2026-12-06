import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ethers } from 'ethers';
import { afterEach, describe, expect, it } from 'vitest';
import { loadEnvConfig } from '../config/env.js';
import { MAX_TRADING_WALLETS, WalletStore } from './walletStore.js';

describe('WalletStore 1-200 钱包导入与主钱包管理', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
    tempDirs.length = 0;
  });

  it('支持批量导入去重、移除钱包及设置主钱包', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wallet-store-'));
    tempDirs.push(dir);

    const baseEnv = loadEnvConfig();
    baseEnv.walletPrivateKeys = [];
    baseEnv.funderPrivateKey = null;

    const store = new WalletStore(baseEnv, dir);
    const k1 = ethers.Wallet.createRandom().privateKey;
    const k2 = ethers.Wallet.createRandom().privateKey;
    const funderKey = ethers.Wallet.createRandom().privateKey;

    const funderAddr = store.setFunderPrivateKey(funderKey);
    expect(funderAddr).toBe(new ethers.Wallet(funderKey).address);

    const res = store.importPrivateKeys([k1, k2, k1, 'invalid-key', funderKey], 'append');
    expect(res.importedCount).toBe(2);
    expect(res.duplicates).toBe(2); // k1 重复 + funderKey 与主钱包重复
    expect(res.skippedInvalid).toBe(1);
    expect(res.totalCount).toBe(2);

    const wallets = store.getWallets();
    expect(wallets).toHaveLength(2);

    const removed = store.removeWallets([wallets[0].address]);
    expect(removed).toBe(1);
    expect(store.getWallets()).toHaveLength(1);
  });

  it('限制最多导入 200 个交易钱包', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wallet-limit-'));
    tempDirs.push(dir);
    const baseEnv = loadEnvConfig();
    baseEnv.walletPrivateKeys = [];
    baseEnv.funderPrivateKey = null;

    const store = new WalletStore(baseEnv, dir);
    const keys = Array.from({ length: MAX_TRADING_WALLETS + 1 }, () =>
      ethers.Wallet.createRandom().privateKey
    );
    expect(() => store.importPrivateKeys(keys, 'replace')).toThrow(/200/);
  });
});
