import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PancakeService } from '../chain/pancakeService.js';
import { TradingInstances } from '../engine/tradingInstances.js';
import { DEFAULT_TRADING_CONFIG, LocalStore } from '../store/storage.js';
import type { PoolSnapshot, TradeRecord } from '../types.js';
import { registerApiRoutes } from './routes.js';

const tokenA = '0x0000000000000000000000000000000000000011';
const tokenB = '0x0000000000000000000000000000000000000022';
const key = (n: string) => `0x${n.repeat(64)}`;

let dataDir: string;
let app: FastifyInstance;

function openApp() {
  const instances = new TradingInstances(dataDir);
  app = Fastify();
  registerApiRoutes(app, () => instances);
}

async function createInstance(name: string) {
  const response = await app.inject({ method: 'POST', url: '/api/instances', payload: { name } });
  expect(response.statusCode).toBe(201);
  return response.json<{ id: string; name: string }>();
}

beforeEach(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'trading-instances-'));
  vi.stubEnv('WALLET_PRIVATE_KEYS', key('1'));
  vi.stubEnv('FUNDER_PRIVATE_KEY', key('2'));
  vi.stubEnv('TOKEN_A_ADDRESS', tokenA);
  vi.stubEnv('TOKEN_B_ADDRESS', tokenB);
  vi.stubEnv('BSC_RPC_FALLBACK_URL', 'https://legacy.invalid');
  vi.stubEnv('PAIR_ADDRESS', '');
});

afterEach(async () => {
  await app?.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('trading instance routes', () => {
  it('preserves legacy data and persists isolated wallet, strategy, chain and history data', async () => {
    const legacy = new LocalStore(dataDir);
    legacy.saveConfig({ ...DEFAULT_TRADING_CONFIG, dailyMaxTrades: 71 });
    legacy.appendTrade({ id: 'legacy-trade', status: 'FAILED' } as TradeRecord);
    openApp();

    expect((await app.inject('/api/instances')).json()).toEqual([{ id: 'default', name: '默认实例' }]);
    expect((await app.inject('/api/config')).json().dailyMaxTrades).toBe(71);
    const cd = await createInstance(' C / D ');
    const prefix = `/api/instances/${cd.id}`;
    expect(cd.name).toBe('C / D');
    expect((await app.inject(`${prefix}/overview`)).json().env).toMatchObject({
      configured: false, walletCount: 0, funderConfigured: false, fallbackRpcUrl: null,
    });
    expect((await app.inject(`${prefix}/trades`)).json()).toEqual([]);
    expect((await app.inject(`${prefix}/logs`)).json()).toEqual([]);
    expect((await app.inject(`${prefix}/config`)).json()).toEqual(DEFAULT_TRADING_CONFIG);

    const env = (await app.inject(`${prefix}/env`)).json().envDefaults;
    const cdTokenA = '0x0000000000000000000000000000000000000033';
    expect((await app.inject({ method: 'PUT', url: `${prefix}/env`, payload: {
      ...env, rpcUrl: 'http://127.0.0.1:1', tokenAAddress: cdTokenA,
    } })).statusCode).toBe(200);
    expect((await app.inject({ method: 'PUT', url: `${prefix}/config`, payload: {
      ...DEFAULT_TRADING_CONFIG, dailyMaxTrades: 27,
    } })).statusCode).toBe(200);
    expect((await app.inject({ method: 'POST', url: `${prefix}/wallets/import`, payload: {
      keysText: key('3'),
    } })).json().totalCount).toBe(1);
    const funder = (await app.inject({ method: 'POST', url: `${prefix}/wallets/funder`, payload: {
      privateKey: key('4'),
    } })).json().address;
    expect((await app.inject(`${prefix}/overview`)).json().funder.address).toBe(funder);
    expect((await app.inject(`${prefix}/wallets`)).json()).toHaveLength(1);
    expect((await app.inject(`${prefix}/logs`)).json()).toHaveLength(4);
    expect((await app.inject('/api/logs')).json()).toEqual([]);

    await app.close();
    openApp();
    expect((await app.inject('/api/instances')).json()).toContainEqual(cd);
    expect((await app.inject(`${prefix}/overview?refresh=1`)).json()).toMatchObject({
      env: { tokenAAddress: cdTokenA, walletCount: 1, funderConfigured: true },
      funder: { address: funder },
      config: { dailyMaxTrades: 27 },
    });
    expect((await app.inject('/api/instances/default/overview')).json()).toMatchObject({
      env: { tokenAAddress: tokenA, walletCount: 1, funderConfigured: true },
      config: { dailyMaxTrades: 71 },
    });
    expect((await app.inject('/api/trades')).json()).toEqual([{ id: 'legacy-trade', status: 'FAILED' }]);

    const reset = await app.inject({ method: 'DELETE', url: `${prefix}/env` });
    expect(reset.json().env).toMatchObject({
      tokenAAddress: '0x0000000000000000000000000000000000000000',
      fallbackRpcUrl: null, walletCount: 1, funderConfigured: true,
    });
  });

  it('keeps engines running and stopping independently', async () => {
    const pool = { priceAInB: '1' } as PoolSnapshot;
    vi.spyOn(PancakeService.prototype, 'getPoolSnapshot').mockResolvedValue(pool);
    vi.spyOn(PancakeService.prototype, 'getWalletsSnapshot').mockResolvedValue([]);
    vi.spyOn(PancakeService.prototype, 'getFunderSnapshot').mockResolvedValue({
      address: null, configured: false, bnbBalance: '0', tokenABalance: '0', tokenBBalance: '0',
    });
    openApp();
    const { id } = await createInstance('CD');
    const prefix = `/api/instances/${id}`;
    const post = (url: string, payload?: object) => app.inject({ method: 'POST', url, payload });
    const defaults = (await app.inject(`${prefix}/env`)).json().envDefaults;
    await app.inject({ method: 'PUT', url: `${prefix}/env`, payload: { ...defaults, tokenAAddress: tokenA, tokenBAddress: tokenB } });
    await post(`${prefix}/wallets/import`, { keysText: key('3') });
    expect((await post(`${prefix}/engine/start`)).json().error).toContain('尚未配置主钱包');
    await post(`${prefix}/wallets/funder`, { privateKey: key('4') });

    expect((await post('/api/engine/start')).json().engine.running).toBe(true);
    expect((await post(`${prefix}/engine/start`)).json().engine.running).toBe(true);
    expect((await post(`${prefix}/engine/stop`)).json().engine.running).toBe(false);
    expect((await app.inject('/api/overview')).json().engine.running).toBe(true);
  });

  it('rejects invalid names and requests for unknown instance IDs', async () => {
    openApp();
    expect((await app.inject({ method: 'POST', url: '/api/instances', payload: { name: ' ' } })).statusCode).toBe(400);
    expect((await app.inject({ method: 'POST', url: '/api/instances', payload: { name: 'a'.repeat(41) } })).statusCode).toBe(400);
    expect((await app.inject('/api/instances/missing/overview')).statusCode).toBe(404);
    expect((await app.inject({ method: 'POST', url: '/api/instances/missing/engine/stop' })).statusCode).toBe(404);
  });

  it('keeps saved configuration API responses local to the workbench origin', async () => {
    openApp();
    const url = '/api/instances/default/env';
    const allowed = await app.inject({ url, headers: { host: 'console.local', origin: 'http://console.local' } });
    expect(allowed.statusCode).toBe(200);
    expect(allowed.headers['cache-control']).toBe('no-store');
    expect((await app.inject({ url, headers: { origin: 'https://outside.invalid' } })).statusCode).toBe(403);
  });

  it('only streams log events to clients of the matching instance', async () => {
    openApp();
    const { id } = await createInstance('CD');
    const prefix = `/api/instances/${id}`;
    const url = await app.listen({ port: 0, host: '127.0.0.1' });
    const signal = AbortSignal.timeout(3000);
    const [legacy, cd] = await Promise.all([
      fetch(`${url}/api/events`, { signal }),
      fetch(`${url}${prefix}/events`, { signal }),
    ]);
    expect(cd.headers.get('content-type')).toContain('text/event-stream');
    async function collect(response: Response) {
      const chunks: string[] = [];
      for await (const chunk of response.body!) chunks.push(Buffer.from(chunk).toString('utf8'));
      return chunks.join('');
    }
    const legacyStream = collect(legacy);
    const cdStream = collect(cd);
    await app.inject({ method: 'POST', url: `${prefix}/wallets/import`, payload: { keysText: key('3') } });

    await app.close();
    const [legacyEvents, cdEvents] = await Promise.all([legacyStream, cdStream]);
    expect(legacyEvents).toContain('event: overview');
    expect(legacyEvents).not.toContain('event: log');
    expect(cdEvents).toContain('event: overview');
    expect(cdEvents).toContain('event: log');
    expect(cdEvents).toContain('钱包导入完成');
  });
});
