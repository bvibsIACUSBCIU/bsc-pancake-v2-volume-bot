import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildLoadedEnv } from '../config/env.js';
import { EnvOverrideStore } from './envOverrideStore.js';

describe('EnvOverrideStore 前端环境覆盖与合并', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    vi.unstubAllEnvs();
    for (const dir of tempDirs) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
    tempDirs.length = 0;
  });

  it('新实例的默认环境不加载默认实例的币对、节点和私钥', () => {
    vi.stubEnv('BSC_RPC_URL', 'https://legacy.invalid');
    vi.stubEnv('TOKEN_A_ADDRESS', '0x00000000000000000000000000000000000000aa');
    vi.stubEnv('WALLET_PRIVATE_KEYS', `0x${'1'.repeat(64)}`);
    vi.stubEnv('FUNDER_PRIVATE_KEY', `0x${'2'.repeat(64)}`);

    const env = buildLoadedEnv(null, 'instance');
    expect(env.rpcUrl).not.toBe('https://legacy.invalid');
    expect(env.tokenAAddress).toBe('0x0000000000000000000000000000000000000000');
    expect(env.pairAddress).toBeNull();
    expect(env.walletPrivateKeys).toEqual([]);
    expect(env.funderPrivateKey).toBeNull();
  });

  it('能够保存前端环境覆盖、合并生效并支持恢复默认值', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'env-override-'));
    tempDirs.push(dir);
    const store = new EnvOverrideStore(dir);

    expect(store.load()).toBeNull();

    const saved = store.save({
      rpcUrl: 'https://bsc-rpc.publicnode.com',
      fallbackRpcUrl: 'https://bsc.drpc.org',
      chainId: 56,
      routerAddress: '0x10ED43C718714eb63d5aA57B78B54704E256024E',
      tokenAAddress: '0x00000000000000000000000000000000000000aa',
      tokenBAddress: '0x00000000000000000000000000000000000000bb',
      pairAddress: '',
    });

    const loaded = store.load();
    expect(loaded?.rpcUrl).toBe(saved.rpcUrl);

    const merged = buildLoadedEnv(loaded);
    expect(merged.overridesActive).toBe(true);
    expect(merged.rpcUrl).toBe('https://bsc-rpc.publicnode.com');
    expect(merged.tokenAAddress.toLowerCase()).toBe('0x00000000000000000000000000000000000000aa');

    store.clear();
    expect(store.load()).toBeNull();
  });

  it('Token A 与 Token B 相同时校验拒绝保存', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'env-invalid-'));
    tempDirs.push(dir);
    const store = new EnvOverrideStore(dir);

    expect(() =>
      store.save({
        rpcUrl: 'https://bsc-rpc.publicnode.com',
        fallbackRpcUrl: '',
        chainId: 56,
        routerAddress: '0x10ED43C718714eb63d5aA57B78B54704E256024E',
        tokenAAddress: '0x00000000000000000000000000000000000000aa',
        tokenBAddress: '0x00000000000000000000000000000000000000AA',
        pairAddress: '',
      })
    ).toThrow();
  });
});
