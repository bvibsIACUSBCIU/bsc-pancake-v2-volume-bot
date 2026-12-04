import type { PoolSnapshot, TradeSide, TradingConfig, WalletSnapshot } from '../types.js';

export interface TradePlan {
  walletIndex: number;
  walletAddress: string;
  side: TradeSide;
  amountIn: string;
  quoteVolumeEstimate: string;
  rebalanceTag?: string;
}

export interface PlanSkipReason {
  skipped: true;
  reason: string;
}

export function needsTokenTopUp(
  balance: number,
  minThreshold: number,
  targetBalance: number
): boolean {
  if (!Number.isFinite(targetBalance) || targetBalance <= 0) return false;
  if (!Number.isFinite(minThreshold) || targetBalance < minThreshold) return false;
  if (minThreshold <= 0) return balance <= 0;
  return balance < minThreshold;
}

export type DecisionResult = ({ skipped: false } & TradePlan) | PlanSkipReason;

function quoteToInputAmount(
  quoteAmount: number,
  side: TradeSide,
  volumeQuote: TradingConfig['volumeQuote'],
  priceAInB: number
): number {
  if (side === 'SELL_A') {
    return volumeQuote === 'TOKEN_A' ? quoteAmount : quoteAmount / priceAInB;
  }
  return volumeQuote === 'TOKEN_B' ? quoteAmount : quoteAmount * priceAInB;
}

function inputToQuoteAmount(
  inputAmount: number,
  side: TradeSide,
  volumeQuote: TradingConfig['volumeQuote'],
  priceAInB: number
): number {
  if (side === 'SELL_A') {
    return volumeQuote === 'TOKEN_A' ? inputAmount : inputAmount * priceAInB;
  }
  return volumeQuote === 'TOKEN_B' ? inputAmount : inputAmount / priceAInB;
}

function getAvailableInput(wallet: WalletSnapshot, side: TradeSide): number {
  return side === 'SELL_A' ? Number(wallet.tokenABalance) : Number(wallet.tokenBBalance);
}

export function decideTradePlan(params: {
  config: TradingConfig;
  pool: PoolSnapshot;
  wallets: WalletSnapshot[];
  rng?: () => number;
}): DecisionResult {
  const { config, pool, wallets, rng = Math.random } = params;

  const priceAInB = Number(pool.priceAInB);
  const reserveA = Number(pool.reserveA);
  const reserveB = Number(pool.reserveB);

  if (priceAInB <= 0 || reserveA <= 0 || reserveB <= 0) {
    return { skipped: true, reason: '池子储备或价格异常，暂缓交易' };
  }

  const eligible = wallets.filter(
    (w) =>
      !w.lowGas &&
      (Number(w.tokenABalance) > 0 || Number(w.tokenBBalance) > 0)
  );

  if (eligible.length === 0) {
    return {
      skipped: true,
      reason: '没有可用钱包（请检查各钱包 BNB Gas 及 Token A/B 余额）',
    };
  }

  // 随机选择一名活跃钱包（稍微倾向选取交易次数较少或随机均匀选取）
  const selectedWallet = eligible[Math.floor(rng() * eligible.length)];

  // 1. 决定交易方向（优先级：池子价格锚定回归 > 单钱包 A/B 仓位均衡 > 随机均衡）
  let preferredSide: TradeSide;
  let rebalanceTag: string | undefined;

  const refPrice = Number(config.referencePriceAInB);
  let priceBiasedSide: TradeSide | null = null;

  if (config.priceAnchorEnabled && refPrice > 0) {
    const deviationPct = ((priceAInB - refPrice) / refPrice) * 100;
    if (deviationPct >= config.maxPriceDeviationPct) {
      priceBiasedSide = 'SELL_A';
      rebalanceTag = `池价偏高 +${deviationPct.toFixed(2)}% 自动回归`;
    } else if (deviationPct <= -config.maxPriceDeviationPct) {
      priceBiasedSide = 'BUY_A';
      rebalanceTag = `池价偏低 ${deviationPct.toFixed(2)}% 自动回归`;
    }
  }

  if (priceBiasedSide) {
    preferredSide = priceBiasedSide;
  } else if (
    config.walletRebalanceThresholdPct > 0 &&
    selectedWallet.shareAPct < config.walletRebalanceThresholdPct
  ) {
    preferredSide = 'BUY_A';
    rebalanceTag = `钱包#${selectedWallet.index} A占比 ${selectedWallet.shareAPct}% 自动补仓`;
  } else if (
    config.walletRebalanceThresholdPct > 0 &&
    selectedWallet.shareBPct < config.walletRebalanceThresholdPct
  ) {
    preferredSide = 'SELL_A';
    rebalanceTag = `钱包#${selectedWallet.index} B占比 ${selectedWallet.shareBPct}% 自动补仓`;
  } else {
    // 若无强制平衡触发，则根据当前仓位略作均值倾斜
    const buyProbability =
      selectedWallet.shareAPct > 55 ? 0.35 : selectedWallet.shareAPct < 45 ? 0.65 : 0.5;
    preferredSide = rng() < buyProbability ? 'BUY_A' : 'SELL_A';
  }

  // 2. 生成随机交易额并结合池子冲击与钱包可用余额做校验
  const minQuote = Number(config.minTradeAmount);
  const maxQuote = Number(config.maxTradeAmount);
  const rawTargetQuote = minQuote + rng() * (maxQuote - minQuote);

  const tryBuildForSide = (side: TradeSide, tag?: string): TradePlan | null => {
    const reserveIn = side === 'SELL_A' ? reserveA : reserveB;
    const maxImpactInput = (reserveIn * config.maxPoolImpactBps) / 10000;
    const available = getAvailableInput(selectedWallet, side) * 0.98;
    const desiredInput = quoteToInputAmount(rawTargetQuote, side, config.volumeQuote, priceAInB);
    const minInputAllowed =
      quoteToInputAmount(minQuote, side, config.volumeQuote, priceAInB) * 0.25;

    const cappedInput = Math.min(desiredInput, maxImpactInput, available);
    if (!Number.isFinite(cappedInput) || cappedInput <= 0) {
      return null;
    }
    // 如果可用余额连最小笔的 25% 都不足，则改走另一侧或放弃
    if (cappedInput < minInputAllowed && available < minInputAllowed) {
      return null;
    }

    const quoteEst = inputToQuoteAmount(cappedInput, side, config.volumeQuote, priceAInB);
    return {
      walletIndex: selectedWallet.index,
      walletAddress: selectedWallet.address,
      side,
      amountIn: cappedInput.toFixed(6),
      quoteVolumeEstimate: quoteEst.toFixed(4),
      rebalanceTag: tag,
    };
  };

  const primaryPlan = tryBuildForSide(preferredSide, rebalanceTag);
  if (primaryPlan) {
    return { skipped: false, ...primaryPlan };
  }

  // 若首选方向该钱包余额不足，尝试反向交易以自然平衡
  const fallbackSide: TradeSide = preferredSide === 'BUY_A' ? 'SELL_A' : 'BUY_A';
  const fallbackPlan = tryBuildForSide(
    fallbackSide,
    `钱包#${selectedWallet.index} 单边余额不足，切换反向平衡`
  );
  if (fallbackPlan) {
    return { skipped: false, ...fallbackPlan };
  }

  return {
    skipped: true,
    reason: `钱包#${selectedWallet.index} 当前 A/B 余额均不足以执行最小交易`,
  };
}
