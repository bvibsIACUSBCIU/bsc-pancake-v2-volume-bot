import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { ethers } from 'ethers';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PancakeService } from './pancakeService.js';
import type { LoadedEnv } from '../config/env.js';
import type { WalletStore } from '../store/walletStore.js';
import { RpcManager } from './rpcClient.js';

const cleanup: Array<() => Promise<void>> = [];
afterEach(async () => {
  vi.restoreAllMocks();
  for (const close of cleanup.splice(0)) await close();
});

async function localUrls(handler: (req: IncomingMessage, res: ServerResponse) => void) {
  const server = createServer(handler);
  await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready));
  cleanup.push(() => new Promise<void>((done) => {
    server.close(() => done());
    server.closeAllConnections();
  }));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  // All configured endpoints are local, including when every request fails.
  const urls = Array.from({ length: 5 }, (_, i) => base + '/' + i);
  return urls;
}

async function localRpc(handler: (req: IncomingMessage, res: ServerResponse) => void) {
  const urls = await localUrls(handler);
  return new RpcManager(urls[0], urls.slice(1).join(','), 56);
}

async function replyWithBlock(req: IncomingMessage, res: ServerResponse) {
  let body = '';
  for await (const chunk of req) body += chunk;
  res.end(JSON.stringify({ jsonrpc: '2.0', id: JSON.parse(body).id, result: '0x1234' }));
}

describe('RPC connection recovery', () => {
  it('reuses the connection for successive successful reads', async () => {
    const sockets = new Set();
    const rpc = await localRpc((req, res) => {
      sockets.add(req.socket);
      void replyWithBlock(req, res);
    });
    for (let i = 0; i < 2; i++) {
      await rpc.withReadProvider((p) => p.send('eth_blockNumber', []));
    }
    expect(sockets.size).toBe(1);
  });

  it('recovers a read after all nodes temporarily reset the connection', async () => {
    const paths: string[] = [];
    const rpc = await localRpc((req, res) => {
      paths.push(req.url!);
      if (paths.length <= 5) req.socket.destroy();
      else void replyWithBlock(req, res);
    });
    await expect(rpc.withReadProvider((p) => p.send('eth_blockNumber', []))).resolves.toBe('0x1234');
    expect(paths).toEqual(['/0', '/1', '/2', '/3', '/4', '/0']);
  });

  it('reports a persistent outage after a bounded number of read attempts', async () => {
    let count = 0;
    const rpc = await localRpc((req) => { count++; req.socket.destroy(); });
    await expect(rpc.withReadProvider((p) => p.send('eth_blockNumber', []))).rejects.toThrow(/RPC.*5.*节点/);
    expect(count).toBe(6);
  });

  it('keeps the original failover order when a concurrent read changes the active node', async () => {
    const rpc = await localRpc((_req, res) => res.end());
    const paths: string[] = [];
    await rpc.withReadProvider(async (p) => {
      const path = new URL(p._getConnection().url).pathname;
      paths.push(path);
      if (path === '/0') {
        await rpc.withReadProvider(async (other) => {
          if (other === p) throw new Error('socket hang up');
          return true;
        });
        throw new Error('socket hang up');
      }
    });
    expect(paths).toEqual(['/0', '/1']);
  });

  it('does not send a second top-up if the wallet loses its reply', async () => {
    const funder = ethers.Wallet.createRandom();
    const urls = await localUrls(async (req, res) => {
      let body = '';
      for await (const chunk of req) body += chunk;
      const { id, method, params } = JSON.parse(body);
      expect(method).toBe('eth_getBalance');
      const balance = params[0].toLowerCase() === funder.address.toLowerCase() ? '0xde0b6b3a7640000' : '0x0';
      res.end(JSON.stringify({ jsonrpc: '2.0', id, result: balance }));
    });
    const env = { rpcUrl: urls[0], fallbackRpcUrl: urls.slice(1).join(','), chainId: 56 } as LoadedEnv;
    const wallets = {
      getFunderAddress: () => funder.address,
      getFunderPrivateKey: () => funder.privateKey,
    } as WalletStore;
    const send = vi.spyOn(ethers.Wallet.prototype, 'sendTransaction')
      .mockRejectedValue(Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' }));
    await expect(new PancakeService(env, wallets).topUpWalletGas(ethers.ZeroAddress, '0.01'))
      .rejects.toThrow('socket hang up');
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('propagates a failed wallet operation once and releases its queue', async () => {
    const rpc = await localRpc((_req, res) => res.end());
    let executions = 0;
    const first = rpc.runWalletExclusive('wallet', async () => {
      executions++;
      throw new Error('socket hang up');
    });
    const next = rpc.runWalletExclusive('WALLET', async () => 'ready');
    await expect(first).rejects.toThrow('socket hang up');
    await expect(next).resolves.toBe('ready');
    await new Promise<void>((done) => setImmediate(done));
    expect(executions).toBe(1);
  });

  it('serializes the same wallet on the same chain across instances', async () => {
    const urls = await localUrls((_req, res) => res.end());
    const first = new RpcManager(urls[0], null, 56);
    const second = new RpcManager(urls[1], null, 56);
    const otherChain = new RpcManager(urls[2], null, 97);
    const order: string[] = [];
    const operation = first.runWalletExclusive('wallet', async () => {
      await new Promise<void>((done) => setImmediate(done));
      order.push('first');
    });
    const next = second.runWalletExclusive('WALLET', async () => { order.push('second'); });
    const separate = otherChain.runWalletExclusive('wallet', async () => { order.push('other'); });

    await Promise.all([operation, next, separate]);
    expect(order).toEqual(['other', 'first', 'second']);
  });
});
