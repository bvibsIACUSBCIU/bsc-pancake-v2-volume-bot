import { describe, expect, it } from 'vitest';
import { decideTradePlan, needsTokenTopUp } from './strategy.js';
import { DEFAULT_TRADING_CONFIG } from '../store/storage.js';
import type { PoolSnapshot, WalletSnapshot, WindowBalanceStats } from '../types.js';

const mockPool: PoolSnapshot = {
  pairAddress: '0x0000000000000000000000000000000000000001',
  tokenA: { address: '0x000000000000000000000000000000000000000a', symbol: 'TKA', decimals: 18 },
  tokenB: { address: '0x000000000000000000000000000000000000000b', symbol: 'TKB', decimals: 18 },
  reserveA: '100000',
  reserveB: '2000',
  priceAInB: '0.02',
  priceBInA: '50',
  updatedAt: new Date().toISOString(),
};

function makeWallet(overrides: Partial<WalletSnapshot> = {}): WalletSnapshot {
  return {
    index: 1,
    address: '0x0000000000000000000000000000000000000011',
    bnbBalance: '0.05',
    tokenABalance: '5000',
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

describe('decideTradePlan 动态双向平衡与防卡死策略', () => {
  it('所有钱包均低 Gas 时跳过本轮', () => {
    const res = decideTradePlan({
      config: DEFAULT_TRADING_CONFIG,
      pool: mockPool,
      wallets: [makeWallet({ lowGas: true, status: 'LOW_GAS' })],
    });
    expect(res.skipped).toBe(true);
  });

  it('当单钱包 A 占比较低时不会锁死全买，依然允许有买有卖并优先向平衡收敛', () => {
    const walletLowA = makeWallet({
      tokenABalance: '500',
      tokenBBalance: '200',
      shareAPct: 4.7,
      shareBPct: 95.3,
    });
    const windowBalanced: WindowBalanceStats = {
      windowMinutes: 60,
      buyTokenA: '1000',
      sellTokenA: '1000',
      netTokenA: '0',
      tradeCount: 10,
    };

    const buyRes = decideTradePlan({
      config: { ...DEFAULT_TRADING_CONFIG, priceAnchorEnabled: false },
      pool: mockPool,
      wallets: [walletLowA],
      windowStats: windowBalanced,
      rng: () => 0.1,
    });
    const sellRes = decideTradePlan({
      config: { ...DEFAULT_TRADING_CONFIG, priceAnchorEnabled: false },
      pool: mockPool,
      wallets: [walletLowA],
      windowStats: windowBalanced,
      rng: () => 0.9,
    });

    expect(buyRes.skipped).toBe(false);
    expect(sellRes.skipped).toBe(false);
    if (!buyRes.skipped && !sellRes.skipped) {
      expect(buyRes.side).toBe('BUY_A');
      expect(sellRes.side).toBe('SELL_A');
    }
  });

  it('时间窗口内净买入 A 过多时显著提高卖出 A 概率', () => {
    const windowNetBuy: WindowBalanceStats = {
      windowMinutes: 60,
      buyTokenA: '8000',
      sellTokenA: '2000',
      netTokenA: '6000',
      tradeCount: 20,
    };

    const res = decideTradePlan({
      config: {
        ...DEFAULT_TRADING_CONFIG,
        priceAnchorEnabled: false,
        windowBalanceStrengthPct: 90,
      },
      pool: mockPool,
      wallets: [makeWallet()],
      windowStats: windowNetBuy,
      rng: () => 0.4,
    });
    expect(res.skipped).toBe(false);
    if (!res.skipped) {
      expect(res.side).toBe('SELL_A');
      expect(res.rebalanceTag).toContain('窗口净买A');
    }
  });

  it('池子冲击上限低于配置最大金额时，仍在安全区间内生成随机不等的交易金额', () => {
    // reserveB = 2000, maxPoolImpactBps = 150 -> maxImpact = 30
    // 配置 min=10, max=50 时，不能全卡在 30，应在 [10, 30] 随机变化
    const cfg = {
      ...DEFAULT_TRADING_CONFIG,
      priceAnchorEnabled: false,
      volumeQuote: 'TOKEN_B' as const,
      minTradeAmount: '10',
      maxTradeAmount: '50',
      maxPoolImpactBps: 150,
    };

    const resLow = decideTradePlan({
      config: cfg,
      pool: mockPool,
      wallets: [makeWallet()],
      rng: () => 0.15,
    });
    const resHigh = decideTradePlan({
      config: cfg,
      pool: mockPool,
      wallets: [makeWallet()],
      rng: () => 0.45,
    });

    expect(resLow.skipped).toBe(false);
    expect(resHigh.skipped).toBe(false);
    if (!resLow.skipped && !resHigh.skipped) {
      expect(Number(resLow.quoteVolumeEstimate)).toBeLessThanOrEqual(30.01);
      expect(Number(resHigh.quoteVolumeEstimate)).toBeLessThanOrEqual(30.01);
      expect(resLow.amountIn).not.toBe(resHigh.amountIn);
    }
  });

  it('needsTokenTopUp 正确判断是否需要由补给主钱包补充 AB 代币', () => {
    expect(needsTokenTopUp(5, 10, 50)).toBe(true);
    expect(needsTokenTopUp(10, 10, 50)).toBe(false);
    expect(needsTokenTopUp(0, 0, 50)).toBe(true);
    expect(needsTokenTopUp(1, 0, 50)).toBe(false);
    expect(needsTokenTopUp(0, 10, 0)).toBe(false);
  });

  it('AUTO_BUY 自动买入策略只执行 BUY_A 并在达成目标价格时要求停止', () => {
    const buyPlan = decideTradePlan({
      config: {
        ...DEFAULT_TRADING_CONFIG,
        strategyMode: 'AUTO_BUY',
        targetPriceAInB: '0.03', // 当前池价 0.02 < 0.03
      },
      pool: mockPool,
      wallets: [makeWallet()],
      rng: () => 0.4,
    });
    expect(buyPlan.skipped).toBe(false);
    if (!buyPlan.skipped) {
      expect(buyPlan.side).toBe('BUY_A');
    }

    const reached = decideTradePlan({
      config: {
        ...DEFAULT_TRADING_CONFIG,
        strategyMode: 'AUTO_BUY',
        targetPriceAInB: '0.02', // 当前池价 0.02 >= 0.02
      },
      pool: mockPool,
      wallets: [makeWallet()],
    });
    expect(reached.skipped).toBe(true);
    if (reached.skipped) {
      expect(reached.stopStrategy).toBe(true);
    }
  });

  it('AUTO_SELL 自动卖出策略只执行 SELL_A 并在跌至目标价格时要求停止', () => {
    const sellPlan = decideTradePlan({
      config: {
        ...DEFAULT_TRADING_CONFIG,
        strategyMode: 'AUTO_SELL',
        targetPriceAInB: '0.015', // 当前池价 0.02 > 0.015
      },
      pool: mockPool,
      wallets: [makeWallet()],
      rng: () => 0.4,
    });
    expect(sellPlan.skipped).toBe(false);
    if (!sellPlan.skipped) {
      expect(sellPlan.side).toBe('SELL_A');
    }

    const reached = decideTradePlan({
      config: {
        ...DEFAULT_TRADING_CONFIG,
        strategyMode: 'AUTO_SELL',
        targetPriceAInB: '0.025', // 当前池价 0.02 <= 0.025
      },
      pool: mockPool,
      wallets: [makeWallet()],
    });
    expect(reached.skipped).toBe(true);
    if (reached.skipped) {
      expect(reached.stopStrategy).toBe(true);
    }
  });
});
