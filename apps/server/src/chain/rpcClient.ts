import { ethers } from 'ethers';

export class RpcManager {
  private readonly urls: string[];
  private readonly chainId: number;
  private activeIndex = 0;
  private providers: ethers.JsonRpcProvider[];
  private readonly walletLocks = new Map<string, Promise<unknown>>();

  constructor(rpcUrl: string, fallbackRpcUrl: string | null, chainId: number) {
    this.urls = [rpcUrl];
    if (fallbackRpcUrl && fallbackRpcUrl !== rpcUrl) {
      this.urls.push(fallbackRpcUrl);
    }
    this.chainId = chainId;
    const network = ethers.Network.from({ chainId: this.chainId, name: 'bsc' });
    this.providers = this.urls.map(
      (url) => new ethers.JsonRpcProvider(url, network, { staticNetwork: network })
    );
  }

  getActiveProvider(): ethers.JsonRpcProvider {
    return this.providers[this.activeIndex];
  }

  getActiveUrl(): string {
    return this.urls[this.activeIndex];
  }

  async withProvider<T>(fn: (provider: ethers.JsonRpcProvider) => Promise<T>): Promise<T> {
    let lastErr: unknown;
    for (let attempt = 0; attempt < this.providers.length; attempt++) {
      const idx = (this.activeIndex + attempt) % this.providers.length;
      const provider = this.providers[idx];
      try {
        const result = await fn(provider);
        this.activeIndex = idx;
        return result;
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
  }

  /**
   * 为每个钱包地址维护独立串行队列，避免并发发送交易导致 nonce 冲突。
   */
  runWalletExclusive<T>(address: string, task: () => Promise<T>): Promise<T> {
    const key = address.toLowerCase();
    const prev = this.walletLocks.get(key) ?? Promise.resolve();
    const next = prev
      .catch(() => undefined)
      .then(() => task());
    this.walletLocks.set(key, next);
    next.finally(() => {
      if (this.walletLocks.get(key) === next) {
        this.walletLocks.delete(key);
      }
    });
    return next;
  }
}
