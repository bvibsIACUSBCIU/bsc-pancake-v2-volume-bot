import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { DATA_DIR } from '../config/env.js';
import type { DailyStats, EngineLog, TradeRecord, TradingConfig } from '../types.js';
import { ensurePrivateDirectory, writePrivateText } from './privateData.js';

export const DEFAULT_TRADING_CONFIG: TradingConfig = {
  strategyMode: 'DYNAMIC_BALANCE',
  targetPriceAInB: '',
  strategyDurationMinutes: 60,
  dryRun: true,
  volumeQuote: 'TOKEN_B',
  dailyTargetVolume: '5000',
  dailyMaxTrades: 200,
  minTradeAmount: '10',
  maxTradeAmount: '50',
  minIntervalSec: 15,
  maxIntervalSec: 60,
  maxSlippageBps: 100,
  maxGasPriceGwei: 5,
  maxPoolImpactBps: 150,
  minWalletGasBnb: '0.005',
  walletRebalanceThresholdPct: 20,
  priceAnchorEnabled: true,
  referencePriceAInB: '',
  maxPriceDeviationPct: 5,
  autoApproveOnStart: true,
  autoFundEnabled: false,
  autoFundGasTargetBnb: '0.02',
  autoFundTokensEnabled: false,
  autoFundMinTokenA: '10',
  autoFundTargetTokenA: '50',
  autoFundMinTokenB: '10',
  autoFundTargetTokenB: '50',
  balanceWindowMinutes: 60,
  windowBalanceStrengthPct: 80,
  useFeeOnTransferRouter: true,
  tokenABuyTaxBps: 100,
  tokenASellTaxBps: 100,
  tokenBBuyTaxBps: 0,
  tokenBSellTaxBps: 0,
};

const positiveDecimalString = z.string().refine(
  (val) => {
    const n = Number(val);
    return Number.isFinite(n) && n > 0;
  },
  { message: '必须为大于 0 的数字字符串' }
);

const nonNegativeDecimalString = z.string().refine(
  (val) => {
    if (val.trim() === '') return false;
    const n = Number(val);
    return Number.isFinite(n) && n >= 0;
  },
  { message: '必须为大于等于 0 的数字字符串' }
);

const nonNegativeDecimalOrEmpty = z.string().refine(
  (val) => {
    if (val === '') return true;
    const n = Number(val);
    return Number.isFinite(n) && n >= 0;
  },
  { message: '必须为非负数字或空字符串' }
);

export const tradingConfigSchema = z
  .object({
    strategyMode: z.enum(['DYNAMIC_BALANCE', 'AUTO_BUY', 'AUTO_SELL']),
    targetPriceAInB: nonNegativeDecimalOrEmpty,
    strategyDurationMinutes: z.number().int().min(1).max(10080),
    dryRun: z.boolean(),
    volumeQuote: z.enum(['TOKEN_A', 'TOKEN_B']),
    dailyTargetVolume: positiveDecimalString,
    dailyMaxTrades: z.number().int().min(1).max(100000),
    minTradeAmount: positiveDecimalString,
    maxTradeAmount: positiveDecimalString,
    minIntervalSec: z.number().int().min(2).max(86400),
    maxIntervalSec: z.number().int().min(2).max(86400),
    maxSlippageBps: z.number().int().min(1).max(4900),
    maxGasPriceGwei: z.number().min(0.1).max(500),
    maxPoolImpactBps: z.number().int().min(1).max(5000),
    minWalletGasBnb: positiveDecimalString,
    walletRebalanceThresholdPct: z.number().min(0).max(49),
    priceAnchorEnabled: z.boolean(),
    referencePriceAInB: nonNegativeDecimalOrEmpty,
    maxPriceDeviationPct: z.number().min(0.1).max(90),
    autoApproveOnStart: z.boolean(),
    autoFundEnabled: z.boolean(),
    autoFundGasTargetBnb: positiveDecimalString,
    autoFundTokensEnabled: z.boolean(),
    autoFundMinTokenA: nonNegativeDecimalString,
    autoFundTargetTokenA: nonNegativeDecimalString,
    autoFundMinTokenB: nonNegativeDecimalString,
    autoFundTargetTokenB: nonNegativeDecimalString,
    balanceWindowMinutes: z.number().int().min(1).max(1440),
    windowBalanceStrengthPct: z.number().min(0).max(100),
    useFeeOnTransferRouter: z.boolean(),
    tokenABuyTaxBps: z.number().int().min(0).max(3000),
    tokenASellTaxBps: z.number().int().min(0).max(3000),
    tokenBBuyTaxBps: z.number().int().min(0).max(3000),
    tokenBSellTaxBps: z.number().int().min(0).max(3000),
  })
  .refine((cfg) => Number(cfg.minTradeAmount) <= Number(cfg.maxTradeAmount), {
    message: '单笔最小金额不能大于单笔最大金额',
    path: ['minTradeAmount'],
  })
  .refine((cfg) => cfg.minIntervalSec <= cfg.maxIntervalSec, {
    message: '最小交易间隔不能大于最大交易间隔',
    path: ['minIntervalSec'],
  })
  .refine((cfg) => Number(cfg.autoFundTargetTokenA) >= Number(cfg.autoFundMinTokenA), {
    message: 'Token A 补给目标余额不能小于触发下限',
    path: ['autoFundTargetTokenA'],
  })
  .refine((cfg) => Number(cfg.autoFundTargetTokenB) >= Number(cfg.autoFundMinTokenB), {
    message: 'Token B 补给目标余额不能小于触发下限',
    path: ['autoFundTargetTokenB'],
  });

export function getLocalDateKey(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function createEmptyDailyStats(dateKey = getLocalDateKey()): DailyStats {
  return {
    dateKey,
    completedVolume: '0',
    completedTrades: 0,
    successTrades: 0,
    failedTrades: 0,
    buyACount: 0,
    sellACount: 0,
    totalGasBnb: '0',
  };
}

interface PersistedState {
  dailyStats: DailyStats;
  walletStats: Record<string, { tradeCount: number; lastTradeAt: string | null }>;
}

export class LocalStore {
  private readonly dataDir: string;
  private readonly configPath: string;
  private readonly statePath: string;
  private readonly tradesPath: string;
  private readonly logsPath: string;

  constructor(dataDir = DATA_DIR) {
    this.dataDir = dataDir;
    this.configPath = path.join(dataDir, 'config.json');
    this.statePath = path.join(dataDir, 'state.json');
    this.tradesPath = path.join(dataDir, 'trades.jsonl');
    this.logsPath = path.join(dataDir, 'logs.jsonl');
    ensurePrivateDirectory(this.dataDir);
  }

  private writeAtomicJson(targetPath: string, data: unknown): void {
    writePrivateText(targetPath, JSON.stringify(data, null, 2));
  }

  loadConfig(): TradingConfig {
    if (!fs.existsSync(this.configPath)) {
      this.writeAtomicJson(this.configPath, DEFAULT_TRADING_CONFIG);
      return { ...DEFAULT_TRADING_CONFIG };
    }
    try {
      const raw = JSON.parse(fs.readFileSync(this.configPath, 'utf8'));
      const merged = { ...DEFAULT_TRADING_CONFIG, ...raw };
      const parsed = tradingConfigSchema.safeParse(merged);
      if (parsed.success) {
        return parsed.data;
      }
      return { ...DEFAULT_TRADING_CONFIG };
    } catch {
      return { ...DEFAULT_TRADING_CONFIG };
    }
  }

  saveConfig(nextConfig: TradingConfig): TradingConfig {
    const validated = tradingConfigSchema.parse(nextConfig);
    this.writeAtomicJson(this.configPath, validated);
    return validated;
  }

  loadState(): PersistedState {
    const today = getLocalDateKey();
    if (!fs.existsSync(this.statePath)) {
      const initial: PersistedState = {
        dailyStats: createEmptyDailyStats(today),
        walletStats: {},
      };
      this.writeAtomicJson(this.statePath, initial);
      return initial;
    }
    try {
      const raw = JSON.parse(fs.readFileSync(this.statePath, 'utf8')) as PersistedState;
      if (!raw.dailyStats || raw.dailyStats.dateKey !== today) {
        const rolled: PersistedState = {
          dailyStats: createEmptyDailyStats(today),
          walletStats: raw.walletStats || {},
        };
        this.writeAtomicJson(this.statePath, rolled);
        return rolled;
      }
      return {
        dailyStats: raw.dailyStats,
        walletStats: raw.walletStats || {},
      };
    } catch {
      const fallback: PersistedState = {
        dailyStats: createEmptyDailyStats(today),
        walletStats: {},
      };
      this.writeAtomicJson(this.statePath, fallback);
      return fallback;
    }
  }

  saveState(state: PersistedState): void {
    this.writeAtomicJson(this.statePath, state);
  }

  appendTrade(record: TradeRecord): void {
    fs.appendFileSync(this.tradesPath, `${JSON.stringify(record)}\n`, { encoding: 'utf8', mode: 0o600 });
  }

  readRecentTrades(limit = 100): TradeRecord[] {
    if (!fs.existsSync(this.tradesPath)) return [];
    const lines = fs
      .readFileSync(this.tradesPath, 'utf8')
      .split('\n')
      .filter((line) => line.trim().length > 0);
    const slice = lines.slice(-limit).reverse();
    const parsed: TradeRecord[] = [];
    for (const line of slice) {
      try {
        parsed.push(JSON.parse(line) as TradeRecord);
      } catch {
        // 忽略损坏的末尾行
      }
    }
    return parsed;
  }

  appendLog(entry: EngineLog): void {
    fs.appendFileSync(this.logsPath, `${JSON.stringify(entry)}\n`, { encoding: 'utf8', mode: 0o600 });
  }

  readRecentLogs(limit = 120): EngineLog[] {
    if (!fs.existsSync(this.logsPath)) return [];
    const lines = fs
      .readFileSync(this.logsPath, 'utf8')
      .split('\n')
      .filter((line) => line.trim().length > 0);
    const slice = lines.slice(-limit).reverse();
    const parsed: EngineLog[] = [];
    for (const line of slice) {
      try {
        parsed.push(JSON.parse(line) as EngineLog);
      } catch {
        // 忽略损坏行
      }
    }
    return parsed;
  }
}
