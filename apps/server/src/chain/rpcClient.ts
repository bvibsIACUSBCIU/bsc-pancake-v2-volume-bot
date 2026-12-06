import { setTimeout as delay } from 'node:timers/promises';
import { ethers } from 'ethers';

export function isDeterministicRevertError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: string; message?: string; reason?: string };
  if (
    e.code === 'CALL_EXCEPTION' ||
    e.code === 'INSUFFICIENT_FUNDS' ||
    e.code === 'UNSUPPORTED_OPERATION' ||
    e.code === 'INVALID_ARGUMENT'
  ) {
    return true;
  }
  const msg = `${e.message || ''} ${e.reason || ''}`.toLowerCase();
  return (
    msg.includes('execution reverted') ||
    msg.includes('insufficient_output_amount') ||
    msg.includes('insufficient funds') ||
    msg.includes('transfer_from_failed') ||
    msg.includes('nonce too low')
  );
}

function isConnectionError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const { code } = err as NodeJS.ErrnoException;
  return ['ECONNRESET', 'ECONNREFUSED', 'EPIPE', 'ETIMEDOUT', 'EAI_AGAIN', 'TIMEOUT'].includes(code ?? '')
    || /socket hang up|disconnected before secure TLS connection/i.test(err.message);
}

export class RpcManager {
  private readonly urls: string[];
  private readonly chainId: number;
  private activeIndex = 0;
  private providers: ethers.JsonRpcProvider[];
  private readonly walletLocks = new Map<string, Promise<unknown>>();

  constructor(rpcUrl: string, fallbackRpcUrl: string | null, chainId: number) {
    const fallbacks = (fallbackRpcUrl || '')
      .split(',')
      .map((u) => u.trim())
      .filter((u) => u.length > 0 && u !== rpcUrl);

    // 补充多组独立基础设施的 BSC 主网备用节点，降低单家 CDN 限流或 TLS 断连概率
    const defaultPublicBackups = [
      'https://bsc-rpc.publicnode.com',
      'https://bsc.drpc.org',
      'https://bsc-dataseed1.defibit.io/',
      'https://bsc-dataseed1.ninicoin.io/',
    ];

    const urlSet = new Set<string>([rpcUrl, ...fallbacks]);
    for (const backup of defaultPublicBackups) {
      if (urlSet.size >= 5) break;
      urlSet.add(backup);
    }

    this.urls = Array.from(urlSet);
    this.chainId = chainId;
    const network = ethers.Network.from({ chainId: this.chainId, name: 'bsc' });

    this.providers = this.urls.map((url) => {
      const fetchReq = new ethers.FetchRequest(url);
      fetchReq.timeout = 12_000;
      return new ethers.JsonRpcProvider(fetchReq, network, {
        staticNetwork: network,
        batchMaxCount: 1,
      });
    });
  }

  getActiveProvider(): ethers.JsonRpcProvider {
    return this.providers[this.activeIndex];
  }

  getActiveUrl(): string {
    return this.urls[this.activeIndex];
  }

  /** 仅用于只读查询。断线时可切换节点并在短暂退避后再试一次。 */
  async withReadProvider<T>(fn: (provider: ethers.JsonRpcProvider) => Promise<T>): Promise<T> {
    const start = this.activeIndex;
    const count = this.providers.length;
    for (let attempt = 0; ; attempt++) {
      const idx = (start + attempt) % count;
      try {
        const result = await fn(this.providers[idx]);
        this.activeIndex = idx;
        return result;
      } catch (err) {
        if (isDeterministicRevertError(err)) throw err;
        if (attempt < count - 1) continue;
        if (!isConnectionError(err)) throw err;
        if (attempt === count) {
          throw new Error(`RPC 读取失败，已尝试 ${count} 个节点并重试，连接仍未恢复。请稍后刷新链上状态。`, { cause: err });
        }
        await delay(500);
      }
    }
  }

  /**
   * 为每个钱包地址维护独立串行队列，避免并发发送交易导致 nonce 冲突。
   */
  runWalletExclusive<T>(address: string, task: (provider: ethers.JsonRpcProvider) => Promise<T>): Promise<T> {
    const key = address.toLowerCase();
    const prev = this.walletLocks.get(key) ?? Promise.resolve();
    const next = prev
      .catch(() => undefined)
      // 固定本次写操作的节点，提交或等待回执时断线不可重放整个任务。
      .then(() => task(this.getActiveProvider()));
    this.walletLocks.set(key, next);
    return next.finally(() => {
      if (this.walletLocks.get(key) === next) {
        this.walletLocks.delete(key);
      }
    });
  }
}
