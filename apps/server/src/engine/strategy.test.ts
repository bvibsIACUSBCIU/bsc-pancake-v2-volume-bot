import { describe, expect, it } from 'vitest';
import { decideTradePlan, needsTokenTopUp } from './strategy.js';
import { DEFAULT_TRADING_CONFIG } from '../store/storage.js';
import type { PoolSnapshot, WalletSnapshot } from '../types.js';

const mockPool: PoolSnapshot = {
  pairAddress: '0x0000000000000000000000000000000000000001',
  tokenA: { address: '0x000000000000000000000000000000000000000a', symbol: 'TKA', decimals: 18 },
  tokenB: { address: '0x000000000000000000000000000000000000000b', symbol: 'TKB', decimals: 18 },
  reserveA: '100000',
  reserveB: '200000',
  priceAInB: '2.0',
  priceBInA: '0.5',
  updatedAt: new Date().toISOString(),
};

function makeWallet(overrides: Partial<WalletSnapshot> = {}): WalletSnapshot {
  return {
    index: 1,
    address: '0x0000000000000000000000000000000000000011',
    bnbBalance: '0.05',
    tokenABalance: '500',
    tokenBBalance: '1000',
    allowanceA: '1000000',
    allowanceB: '1000000',
    shareAPct: 50,
    shareBPct: 50,
    lowGas: false,
    needsApprove: false,
    tradeCount: 0,
    lastTradeAt: null,
    status: 'READY',
    ...overrides,
  };
}

describe('decideTradePlan 自动平衡与风控策略', () => {
  it('所有钱包均低 Gas 时跳过本轮', () => {
    const res = decideTradePlan({
      config: DEFAULT_TRADING_CONFIG,
      pool: mockPool,
      wallets: [makeWallet({ lowGas: true, status: 'LOW_GAS' })],
    });
    expect(res.skipped).toBe(true);
  });

  it('单钱包 A 占比低于阈值时自动买入 A 补仓', () => {
    const res = decideTradePlan({
      config: {
        ...DEFAULT_TRADING_CONFIG,
        priceAnchorEnabled: false,
        walletRebalanceThresholdPct: 25,
      },
      pool: mockPool,
      wallets: [
        makeWallet({
          tokenABalance: '50',
          tokenBBalance: '1900',
          shareAPct: 5,
          shareBPct: 95,
        }),
      ],
      rng: () => 0.5,
    });
    expect(res.skipped).toBe(false);
    if (!res.skipped) {
      expect(res.side).toBe('BUY_A');
      expect(res.rebalanceTag).toContain('自动补仓');
    }
  });

  it('池子价格高于参考价超出偏离阈值时触发卖出 A 回归', () => {
    const res = decideTradePlan({
      config: {
        ...DEFAULT_TRADING_CONFIG,
        priceAnchorEnabled: true,
        referencePriceAInB: '1.8',
        maxPriceDeviationPct: 5,
      },
      pool: mockPool, // priceAInB = 2.0 (+11.1%)
      wallets: [makeWallet()],
      rng: () => 0.5,
    });
    expect(res.skipped).toBe(false);
    if (!res.skipped) {
      expect(res.side).toBe('SELL_A');
      expect(res.rebalanceTag).toContain('池价偏高');
    }
  });

  it('单笔金额受池子最大冲击占比限制', () => {
    const res = decideTradePlan({
      config: {
        ...DEFAULT_TRADING_CONFIG,
        priceAnchorEnabled: false,
        volumeQuote: 'TOKEN_B',
        minTradeAmount: '5000',
        maxTradeAmount: '5000',
        maxPoolImpactBps: 50, // 0.5% of 200,000 = 1000
      },
      pool: mockPool,
      wallets: [makeWallet({ tokenABalance: '10000', tokenBBalance: '10000' })],
      rng: () => 0.1,
    });
    expect(res.skipped).toBe(false);
    if (!res.skipped) {
      expect(Number(res.quoteVolumeEstimate)).toBeLessThanOrEqual(1000.01);
    }
  });

  it('needsTokenTopUp 正确判断是否需要由补给主钱包补充 AB 代币', () => {
    expect(needsTokenTopUp(5, 10, 50)).toBe(true);
    expect(needsTokenTopUp(10, 10, 50)).toBe(false);
    expect(needsTokenTopUp(0, 0, 50)).toBe(true);
    expect(needsTokenTopUp(1, 0, 50)).toBe(false);
    expect(needsTokenTopUp(0, 10, 0)).toBe(false);
  });
});
