import type { TradingConfig } from '../types';

type NumericKey = {
  [K in keyof TradingConfig]: TradingConfig[K] extends number ? K : never;
}[keyof TradingConfig];
export type ConfigForm = Omit<TradingConfig, NumericKey> & Record<NumericKey, string>;
export type FormErrors = Partial<Record<keyof ConfigForm, string>>;
export type FormChange = <K extends keyof ConfigForm>(key: K, value: ConfigForm[K]) => void;
export type ConfigSection = 'strategy' | 'general';
const strategyConfigKeys = new Set<keyof ConfigForm>([
  'strategyMode',
  'targetPriceAInB',
  'strategyDurationMinutes',
  'dailyTargetVolume',
  'balanceWindowMinutes',
  'windowBalanceStrengthPct',
  'walletRebalanceThresholdPct',
  'priceAnchorEnabled',
  'referencePriceAInB',
  'maxPriceDeviationPct',
]);

export function editsForSection(
  edits: Partial<ConfigForm>,
  section: ConfigSection,
  saved?: ConfigForm | null
) {
  return Object.fromEntries(
    (Object.keys(edits) as (keyof ConfigForm)[])
      .filter(
        (key) =>
          strategyConfigKeys.has(key) === (section === 'strategy') && edits[key] !== saved?.[key]
      )
      .map((key) => [key, edits[key]])
  ) as Partial<ConfigForm>;
}

const limits = {
  strategyDurationMinutes: [1, 10080, true],
  dailyMaxTrades: [1, 100000, true],
  minIntervalSec: [2, 86400, true],
  maxIntervalSec: [2, 86400, true],
  maxSlippageBps: [1, 4900, true],
  maxPoolImpactBps: [1, 5000, true],
  maxGasPriceGwei: [0.1, 500, false],
  walletRebalanceThresholdPct: [0, 49, false],
  maxPriceDeviationPct: [0.1, 90, false],
  balanceWindowMinutes: [1, 1440, true],
  windowBalanceStrengthPct: [0, 100, false],
  tokenABuyTaxBps: [0, 3000, true],
  tokenASellTaxBps: [0, 3000, true],
  tokenBBuyTaxBps: [0, 3000, true],
  tokenBSellTaxBps: [0, 3000, true],
} satisfies Record<NumericKey, [number, number, boolean]>;

const numericKeys = Object.keys(limits) as NumericKey[];

function numericFields<T extends string | number>(
  source: ConfigForm | TradingConfig,
  convert: (value: string | number) => T
) {
  return Object.fromEntries(numericKeys.map((key) => [key, convert(source[key])])) as Record<
    NumericKey,
    T
  >;
}

export function toForm(config: TradingConfig): ConfigForm {
  return { ...config, ...numericFields(config, String) };
}

export function toConfig(form: ConfigForm): TradingConfig {
  return { ...form, ...numericFields(form, Number) };
}

export function validateForm(form: ConfigForm): FormErrors {
  const errors: FormErrors = {};
  for (const key of numericKeys) {
    const [min, max, integer] = limits[key];
    const n = Number(form[key]);
    if (
      !form[key].trim() ||
      !Number.isFinite(n) ||
      n < min ||
      n > max ||
      (integer && !Number.isInteger(n))
    ) {
      errors[key] = `请输入 ${min} 至 ${max} 之间的${integer ? '整数' : '数值'}`;
    }
  }
  const positive = [
    'dailyTargetVolume',
    'minTradeAmount',
    'maxTradeAmount',
    'minWalletGasBnb',
    'autoFundGasTargetBnb',
  ] as const;
  const nonNegative = [
    'autoFundMinTokenA',
    'autoFundTargetTokenA',
    'autoFundMinTokenB',
    'autoFundTargetTokenB',
    'referencePriceAInB',
    'targetPriceAInB',
  ] as const;
  for (const key of positive) {
    if (!Number.isFinite(Number(form[key])) || Number(form[key]) <= 0)
      errors[key] = '请输入大于 0 的数值';
  }
  for (const key of nonNegative) {
    if ((key === 'referencePriceAInB' || key === 'targetPriceAInB') && form[key] === '') continue;
    if (!form[key].trim() || !Number.isFinite(Number(form[key])) || Number(form[key]) < 0)
      errors[key] = '请输入非负数值';
  }
  if (Number(form.minTradeAmount) > Number(form.maxTradeAmount))
    errors.maxTradeAmount = '最大金额应大于或等于最小金额';
  if (Number(form.minIntervalSec) > Number(form.maxIntervalSec))
    errors.maxIntervalSec = '最大间隔应大于或等于最小间隔';
  if (Number(form.autoFundMinTokenA) > Number(form.autoFundTargetTokenA))
    errors.autoFundTargetTokenA = '目标余额应大于或等于触发下限';
  if (Number(form.autoFundMinTokenB) > Number(form.autoFundTargetTokenB))
    errors.autoFundTargetTokenB = '目标余额应大于或等于触发下限';
  return errors;
}
