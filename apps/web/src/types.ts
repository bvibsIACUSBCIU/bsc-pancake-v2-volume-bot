export type VolumeQuote = 'TOKEN_A' | 'TOKEN_B';
export type TradeSide = 'BUY_A' | 'SELL_A';
export type StrategyMode = 'DYNAMIC_BALANCE' | 'AUTO_BUY' | 'AUTO_SELL';

export interface TradingInstanceInfo {
  id: string;
  name: string;
}

export interface TradingConfig {
  strategyMode: StrategyMode;
  targetPriceAInB: string;
  strategyDurationMinutes: number;
  dryRun: boolean;
  volumeQuote: VolumeQuote;
  dailyTargetVolume: string;
  dailyMaxTrades: number;
  minTradeAmount: string;
  maxTradeAmount: string;
  minIntervalSec: number;
  maxIntervalSec: number;
  maxSlippageBps: number;
  maxGasPriceGwei: number;
  maxPoolImpactBps: number;
  minWalletGasBnb: string;
  walletRebalanceThresholdPct: number;
  priceAnchorEnabled: boolean;
  referencePriceAInB: string;
  maxPriceDeviationPct: number;
  autoApproveOnStart: boolean;
  autoFundEnabled: boolean;
  autoFundGasTargetBnb: string;
  autoFundTokensEnabled: boolean;
  autoFundMinTokenA: string;
  autoFundTargetTokenA: string;
  autoFundMinTokenB: string;
  autoFundTargetTokenB: string;
  balanceWindowMinutes: number;
  windowBalanceStrengthPct: number;
  useFeeOnTransferRouter: boolean;
  tokenABuyTaxBps: number;
  tokenASellTaxBps: number;
  tokenBBuyTaxBps: number;
  tokenBSellTaxBps: number;
}

export interface TokenMeta {
  address: string;
  symbol: string;
  decimals: number;
}

export interface PoolSnapshot {
  pairAddress: string;
  tokenA: TokenMeta;
  tokenB: TokenMeta;
  reserveA: string;
  reserveB: string;
  priceAInB: string;
  priceBInA: string;
  updatedAt: string;
}

export interface WalletSnapshot {
  index: number;
  address: string;
  bnbBalance: string;
  tokenABalance: string;
  tokenBBalance: string;
  allowanceA: string;
  allowanceB: string;
  shareAPct: number;
  shareBPct: number;
  lowGas: boolean;
  needsApprove: boolean;
  tradeCount: number;
  lastTradeAt: string | null;
  status: 'READY' | 'LOW_GAS' | 'NEEDS_APPROVE' | 'EMPTY_TOKENS';
}

export interface FunderSnapshot {
  configured: boolean;
  address: string | null;
  bnbBalance: string;
  tokenABalance: string;
  tokenBBalance: string;
}

export interface TradeRecord {
  id: string;
  timestamp: string;
  dateKey: string;
  walletIndex: number;
  walletAddress: string;
  side: TradeSide;
  amountIn: string;
  symbolIn: string;
  amountOut: string;
  symbolOut: string;
  quoteVolume: string;
  priceAInB: string;
  gasUsed: string;
  gasCostBnb: string;
  txHash: string | null;
  dryRun: boolean;
  status: 'SUCCESS' | 'FAILED';
  reason?: string;
  rebalanceTag?: string;
}

export interface DailyStats {
  dateKey: string;
  completedVolume: string;
  completedTrades: number;
  successTrades: number;
  failedTrades: number;
  buyACount: number;
  sellACount: number;
  totalGasBnb: string;
}

export interface EngineLog {
  id: string;
  timestamp: string;
  level: 'INFO' | 'WARN' | 'ERROR' | 'TRADE';
  message: string;
}

export interface WindowBalanceStats {
  windowMinutes: number;
  buyTokenA: string;
  sellTokenA: string;
  netTokenA: string;
  tradeCount: number;
}

export interface EnvEditableConfig {
  rpcUrl: string;
  fallbackRpcUrl: string;
  chainId: number;
  routerAddress: string;
  tokenAAddress: string;
  tokenBAddress: string;
  pairAddress: string;
}

export interface OverviewResponse {
  env: {
    configured: boolean;
    missingItems: string[];
    rpcUrl: string;
    fallbackRpcUrl: string | null;
    chainId: number;
    routerAddress: string;
    tokenAAddress: string;
    tokenBAddress: string;
    pairAddress: string | null;
    walletCount: number;
    funderConfigured: boolean;
    overridesActive: boolean;
    envDefaults: EnvEditableConfig;
  };
  engine: {
    running: boolean;
    busy: boolean;
    startedAt: string | null;
    strategyEndsAt: string | null;
    nextRunAt: string | null;
    consecutiveFailures: number;
    lastError: string | null;
  };
  config: TradingConfig;
  dailyStats: DailyStats;
  windowStats: WindowBalanceStats;
  pool: PoolSnapshot | null;
  funder: FunderSnapshot;
}
