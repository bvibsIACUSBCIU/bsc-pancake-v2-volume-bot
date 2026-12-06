import type {
  PoolSnapshot,
  TradeSide,
  TradingConfig,
  WalletSnapshot,
  WindowBalanceStats,
} from '../types.js';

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
  stopStrategy?: boolean;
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

export type DecisionResult = ({ skipped: false } & TradePlan) | PlanSkipReason;

/**
 * 动态双向平衡调度算法：
 * 1. 先根据「自定义时间周期内 Token A 净买入/卖出量」与「池子价格偏离」计算买入概率（确保有买有卖、且周期内 A 买卖总量近似相等）。
 * 2. 再从具备对应代币余额的钱包中优选持仓最适配该方向的钱包（同时实现钱包内部 A/B 资产均衡）。
 * 3. 在有效池子冲击上限与可用余额范围内生成真正随机的交易金额，避免全被 clamp 到同一上限。
 */
export function decideTradePlan(params: {
  config: TradingConfig;
  pool: PoolSnapshot;
  wallets: WalletSnapshot[];
  windowStats?: WindowBalanceStats;
  rng?: () => number;
}): DecisionResult {
  const { config, pool, wallets, windowStats, rng = Math.random } = params;

  const priceAInB = Number(pool.priceAInB);
  const reserveA = Number(pool.reserveA);
  const reserveB = Number(pool.reserveB);

  if (priceAInB <= 0 || reserveA <= 0 || reserveB <= 0) {
    return { skipped: true, reason: '池子储备或价格异常，暂缓交易' };
  }

  const eligible = wallets.filter(
    (w) => !w.lowGas && (Number(w.tokenABalance) > 0 || Number(w.tokenBBalance) > 0)
  );

  if (eligible.length === 0) {
    return {
      skipped: true,
      reason: '没有可用钱包（请检查各钱包 BNB Gas 及 Token A/B 余额）',
    };
  }

  const minQuote = Number(config.minTradeAmount);
  const maxQuote = Number(config.maxTradeAmount);
  const avgQuote = (minQuote + maxQuote) / 2;
  const avgTokenA =
    config.volumeQuote === 'TOKEN_A' ? avgQuote : avgQuote / priceAInB;

  const targetPrice = Number(config.targetPriceAInB);
  const isAutoBuy = config.strategyMode === 'AUTO_BUY';
  const isAutoSell = config.strategyMode === 'AUTO_SELL';

  if (isAutoBuy && Number.isFinite(targetPrice) && targetPrice > 0 && priceAInB >= targetPrice) {
    return {
      skipped: true,
      stopStrategy: true,
      reason: `自动买入策略已达成目标价格（当前 ${priceAInB.toFixed(6)} >= 目标 ${targetPrice}）`,
    };
  }

  if (isAutoSell && Number.isFinite(targetPrice) && targetPrice > 0 && priceAInB <= targetPrice) {
    return {
      skipped: true,
      stopStrategy: true,
      reason: `自动卖出策略已达成目标价格（当前 ${priceAInB.toFixed(6)} <= 目标 ${targetPrice}）`,
    };
  }

  // 1. 计算宏观买卖概率（自动买/卖模式单向执行；动态平衡模式结合时间周期净流向 + 池价锚定）
  let buyProbability = 0.5;
  let macroTag: string | undefined;

  const windowBuyA = windowStats ? Number(windowStats.buyTokenA) : 0;
  const windowSellA = windowStats ? Number(windowStats.sellTokenA) : 0;
  const netA = windowBuyA - windowSellA; // >0 代表周期内净买入 A 过多，需要多卖 A

  if (isAutoBuy) {
    buyProbability = 1;
    macroTag =
      targetPrice > 0
        ? `自动买入策略 (目标价 ${targetPrice})`
        : '自动买入策略 (限时随机买入)';
  } else if (isAutoSell) {
    buyProbability = 0;
    macroTag =
      targetPrice > 0
        ? `自动卖出策略 (目标价 ${targetPrice})`
        : '自动卖出策略 (限时随机卖出)';
  } else {
    if (Math.abs(netA) > avgTokenA * 0.15 && config.windowBalanceStrengthPct > 0) {
      const strength = config.windowBalanceStrengthPct / 100;
      const scaleRef = Math.max(avgTokenA * 2.5, (windowBuyA + windowSellA) * 0.25);
      const normImbalance = Math.max(-1, Math.min(1, netA / scaleRef));
      // buyProbability 平滑落在 [0.08, 0.92] 之间，保证“有买有卖”且周期内净差收敛
      buyProbability = Math.max(0.08, Math.min(0.92, 0.5 - normImbalance * strength * 0.42));
      if (normImbalance > 0.25) {
        macroTag = `${config.balanceWindowMinutes}m窗口净买A +${netA.toFixed(2)}，倾向卖出平衡`;
      } else if (normImbalance < -0.25) {
        macroTag = `${config.balanceWindowMinutes}m窗口净卖A ${netA.toFixed(2)}，倾向买入平衡`;
      }
    }

    // 池价锚定修正（柔和/强修正结合）
    const refPrice = Number(config.referencePriceAInB);
    if (config.priceAnchorEnabled && refPrice > 0) {
      const deviationPct = ((priceAInB - refPrice) / refPrice) * 100;
      if (deviationPct >= config.maxPriceDeviationPct * 1.5) {
        buyProbability = 0.05;
        macroTag = `池价偏高 +${deviationPct.toFixed(2)}% 强回归卖A`;
      } else if (deviationPct >= config.maxPriceDeviationPct) {
        buyProbability = Math.min(buyProbability, 0.2);
        macroTag = `池价偏高 +${deviationPct.toFixed(2)}% 偏置卖A`;
      } else if (deviationPct <= -config.maxPriceDeviationPct * 1.5) {
        buyProbability = 0.95;
        macroTag = `池价偏低 ${deviationPct.toFixed(2)}% 强回归买A`;
      } else if (deviationPct <= -config.maxPriceDeviationPct) {
        buyProbability = Math.max(buyProbability, 0.8);
        macroTag = `池价偏低 ${deviationPct.toFixed(2)}% 偏置买A`;
      }
    }
  }

  const primarySide: TradeSide =
    isAutoBuy ? 'BUY_A' : isAutoSell ? 'SELL_A' : rng() < buyProbability ? 'BUY_A' : 'SELL_A';
  const fallbackSide: TradeSide = primarySide === 'BUY_A' ? 'SELL_A' : 'BUY_A';

  const pickPlanForSide = (side: TradeSide, tag?: string): TradePlan | null => {
    const reserveIn = side === 'SELL_A' ? reserveA : reserveB;
    const maxImpactInput = (reserveIn * config.maxPoolImpactBps) / 10000;
    const desiredMinInput = quoteToInputAmount(minQuote, side, config.volumeQuote, priceAInB);
    const desiredMaxInput = quoteToInputAmount(maxQuote, side, config.volumeQuote, priceAInB);
    const minViableInput = Math.min(desiredMinInput, maxImpactInput) * 0.2;

    // 过滤出该方向上有足够余额的钱包
    const candidates = eligible.filter(
      (w) => getAvailableInput(w, side) * 0.98 >= Math.max(1e-8, minViableInput)
    );
    if (candidates.length === 0) return null;

    // 按当前输入代币占比从高到低排序，从前一半富余钱包中随机抽取，同时实现单钱包平衡与多钱包分散
    const sorted = [...candidates].sort((a, b) => {
      const shareA = side === 'SELL_A' ? a.shareAPct : a.shareBPct;
      const shareB = side === 'SELL_A' ? b.shareAPct : b.shareBPct;
      return shareB - shareA;
    });
    const topPoolSize = Math.max(1, Math.ceil(sorted.length * 0.6));
    const chosen = sorted[Math.floor(rng() * topPoolSize)];

    const available = getAvailableInput(chosen, side) * 0.98;
    const effectiveMax = Math.min(desiredMaxInput, maxImpactInput, available);
    if (!Number.isFinite(effectiveMax) || effectiveMax <= 0) return null;

    // 关键：先裁剪上下界再做随机采样，防止所有金额都卡死在 maxImpactInput 上！
    const effectiveMin =
      desiredMinInput <= effectiveMax ? desiredMinInput : effectiveMax * 0.35;

    let amountInNum = effectiveMin + rng() * Math.max(0, effectiveMax - effectiveMin);

    // 若当前属于动态平衡的反向平衡交易且窗口净偏离较大，轻微靠拢偏离缺口（同时保持随机区间内）
    const isCorrective =
      !isAutoBuy &&
      !isAutoSell &&
      ((side === 'SELL_A' && netA > 0) || (side === 'BUY_A' && netA < 0));
    if (isCorrective && Math.abs(netA) > 0) {
      const targetCorrectionIn =
        side === 'SELL_A' ? Math.abs(netA) : Math.abs(netA) * priceAInB;
      if (targetCorrectionIn >= effectiveMin && targetCorrectionIn <= effectiveMax) {
        const jitterFactor = 0.8 + rng() * 0.4; // ±20% 随机抖动，防止金额固定
        amountInNum = Math.max(
          effectiveMin,
          Math.min(effectiveMax, targetCorrectionIn * jitterFactor)
        );
      }
    }

    let finalTag = tag;
    if (
      !finalTag &&
      !isAutoBuy &&
      !isAutoSell &&
      config.walletRebalanceThresholdPct > 0 &&
      ((side === 'BUY_A' && chosen.shareAPct < config.walletRebalanceThresholdPct) ||
        (side === 'SELL_A' && chosen.shareBPct < config.walletRebalanceThresholdPct))
    ) {
      finalTag = `钱包#${chosen.index} 仓位顺向均衡`;
    }

    const quoteEst = inputToQuoteAmount(amountInNum, side, config.volumeQuote, priceAInB);
    return {
      walletIndex: chosen.index,
      walletAddress: chosen.address,
      side,
      amountIn: amountInNum.toFixed(6),
      quoteVolumeEstimate: quoteEst.toFixed(4),
      rebalanceTag: finalTag,
    };
  };

  const plan = pickPlanForSide(primarySide, macroTag);
  if (plan) {
    return { skipped: false, ...plan };
  }

  if (isAutoBuy) {
    return {
      skipped: true,
      reason: `所有活跃钱包 ${pool.tokenB.symbol} 余额均不足以执行自动买入`,
    };
  }
  if (isAutoSell) {
    return {
      skipped: true,
      reason: `所有活跃钱包 ${pool.tokenA.symbol} 余额均不足以执行自动卖出`,
    };
  }

  const fallbackPlan = pickPlanForSide(
    fallbackSide,
    `当前可用钱包仅支持${fallbackSide === 'BUY_A' ? '买入A' : '卖出A'}方向`
  );
  if (fallbackPlan) {
    return { skipped: false, ...fallbackPlan };
  }

  return {
    skipped: true,
    reason: '所有活跃钱包当前 A/B 余额均不足以执行最小交易',
  };
}
