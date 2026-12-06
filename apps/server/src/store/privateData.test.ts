import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildLoadedEnv } from '../config/env.js';
import { EnvOverrideStore } from './envOverrideStore.js';
import { prepareDataDirectory } from './privateData.js';
import { WalletStore } from './walletStore.js';

const key = (digit: string) => `0x${digit.repeat(64)}`;
let root: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'trading-private-data-'));
});

afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

function mode(file: string) {
  return fs.statSync(file).mode & 0o777;
}

describe('private trading data', () => {
  it('copies existing instance data once and keeps subsequent saves authoritative', () => {
    const legacy = path.join(root, 'project', 'data');
    const target = path.join(root, 'app-data');
    const instance = '36b27b1b-12bd-433f-8e36-482ff0e36755';
    const child = path.join('instances', instance);
    fs.mkdirSync(path.join(legacy, child), { recursive: true, mode: 0o755 });
    fs.writeFileSync(path.join(legacy, 'instances.json'), JSON.stringify([{ id: instance, name: 'CD' }]));
    fs.writeFileSync(path.join(legacy, child, 'trades.jsonl'), '{"id":"cd-trade"}\n');
    fs.writeFileSync(path.join(legacy, 'wallets.json.tmp'), 'partial');
    fs.writeFileSync(path.join(legacy, 'wallets.json'), JSON.stringify({ wallets: [], funderPrivateKey: key('2') }));

    prepareDataDirectory(target, legacy);
    expect(fs.readFileSync(path.join(target, child, 'trades.jsonl'), 'utf8')).toContain('cd-trade');
    expect(fs.existsSync(path.join(target, 'wallets.json.tmp'))).toBe(false);
    if (process.platform !== 'win32') {
      expect(mode(target)).toBe(0o700);
      expect(mode(path.join(target, child))).toBe(0o700);
      expect(mode(path.join(target, 'wallets.json'))).toBe(0o600);
      expect(mode(legacy)).toBe(0o700);
    }

    const env = buildLoadedEnv(null, 'instance');
    const store = new WalletStore(env, target);
    expect(store.getFunderPrivateKey()).toBe(key('2'));
    store.setFunderPrivateKey(null);
    prepareDataDirectory(target, legacy);
    expect(new WalletStore(env, target).getFunderPrivateKey()).toBeNull();
  });

  it('saves newly entered RPC and wallet settings as owner-only files for the selected instance', () => {
    const target = path.join(root, 'app-data');
    const instanceDir = path.join(target, 'instances', 'test');
    prepareDataDirectory(target);
    const env = buildLoadedEnv(null, 'instance');
    const envStore = new EnvOverrideStore(instanceDir);
    const wallets = new WalletStore(env, instanceDir);
    envStore.save({
      ...env.envDefaults,
      rpcUrl: 'http://127.0.0.1/test',
      tokenAAddress: '0x0000000000000000000000000000000000000011',
      tokenBAddress: '0x0000000000000000000000000000000000000022',
    });
    wallets.setFunderPrivateKey(key('2'));
    wallets.importPrivateKeys([key('3')], 'append');

    if (process.platform !== 'win32') {
      expect(mode(instanceDir)).toBe(0o700);
      expect(mode(path.join(instanceDir, 'env-overrides.json'))).toBe(0o600);
      expect(mode(path.join(instanceDir, 'wallets.json'))).toBe(0o600);
    }
    expect(new EnvOverrideStore(instanceDir).load()?.rpcUrl).toBe('http://127.0.0.1/test');
    expect(new WalletStore(env, instanceDir).getWallets()).toHaveLength(1);
    expect(new WalletStore(env, target).getWallets()).toHaveLength(0);
  });

  it.skipIf(process.platform === 'win32')('rejects a pre-existing shared storage directory', () => {
    const target = path.join(root, 'shared');
    fs.mkdirSync(target, { mode: 0o755 });
    expect(() => prepareDataDirectory(target)).toThrow(/0700/);
  });

  it('uses optional environment wallets only on first initialization', () => {
    const env = { ...buildLoadedEnv(null, 'instance'), walletPrivateKeys: [key('1')], funderPrivateKey: key('2') };
    const store = new WalletStore(env, root);
    expect(store.getWallets()).toHaveLength(1);
    expect(store.getFunderPrivateKey()).toBe(key('2'));
    store.removeWallets(store.getWallets().map(({ address }) => address));
    store.setFunderPrivateKey(null);
    const reopened = new WalletStore(env, root);
    expect(reopened.getWallets()).toHaveLength(0);
    expect(reopened.getFunderPrivateKey()).toBeNull();
  });
});
