import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_TRADING_CONFIG, LocalStore, tradingConfigSchema } from './storage.js';

describe('LocalStore 与参数校验', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
    tempDirs.length = 0;
  });

  it('能够持久化读写配置并校验上下限', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bot-store-'));
    tempDirs.push(dir);
    const store = new LocalStore(dir);

    const initial = store.loadConfig();
    expect(initial.dryRun).toBe(true);

    const updated = store.saveConfig({
      ...DEFAULT_TRADING_CONFIG,
      dailyTargetVolume: '8800',
      minTradeAmount: '20',
      maxTradeAmount: '80',
    });
    expect(updated.dailyTargetVolume).toBe('8800');
    expect(store.loadConfig().maxTradeAmount).toBe('80');
  });

  it('minTradeAmount 大于 maxTradeAmount 时校验失败', () => {
    const invalid = {
      ...DEFAULT_TRADING_CONFIG,
      minTradeAmount: '100',
      maxTradeAmount: '50',
    };
    const parsed = tradingConfigSchema.safeParse(invalid);
    expect(parsed.success).toBe(false);
  });

  it('AB 代币补给目标小于触发下限时校验失败', () => {
    const invalidA = {
      ...DEFAULT_TRADING_CONFIG,
      autoFundMinTokenA: '50',
      autoFundTargetTokenA: '20',
    };
    expect(tradingConfigSchema.safeParse(invalidA).success).toBe(false);

    const valid = {
      ...DEFAULT_TRADING_CONFIG,
      autoFundTokensEnabled: true,
      autoFundMinTokenA: '10',
      autoFundTargetTokenA: '50',
      autoFundMinTokenB: '20',
      autoFundTargetTokenB: '100',
    };
    expect(tradingConfigSchema.safeParse(valid).success).toBe(true);
  });
});
