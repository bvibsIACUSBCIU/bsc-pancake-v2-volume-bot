import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import {
  PancakeService,
  type BatchTxItemResult,
  type DetectedTaxResult,
  type TransferAsset,
} from '../chain/pancakeService.js';
import { isDeterministicRevertError } from '../chain/rpcClient.js';
import { createEmptyDailyStats, getLocalDateKey, LocalStore } from '../store/storage.js';
import type { WalletStore } from '../store/walletStore.js';
import type {
  DailyStats,
  EngineLog,
  FunderSnapshot,
  OverviewResponse,
  PoolSnapshot,
  TradeRecord,
  TradingConfig,
  WalletSnapshot,
  WindowBalanceStats,
} from '../types.js';
import type { LoadedEnv } from '../config/env.js';
import { decideTradePlan, needsTokenTopUp } from './strategy.js';

interface WindowTradePoint {
  ts: number;
  side: 'BUY_A' | 'SELL_A';
  tokenAAmount: number;
}

export class TradingEngine extends EventEmitter {
  private readonly env: LoadedEnv;
  private readonly store: LocalStore;
  private readonly walletStore: WalletStore;
  private readonly pancake: PancakeService;

  private config: TradingConfig;
  private dailyStats: DailyStats;
  private walletStats: Record<string, { tradeCount: number; lastTradeAt: string | null }>;
  private recentWindowTrades: WindowTradePoint[] = [];

  private running = false;
  private busy = false;
  private startedAt: string | null = null;
  private nextRunAt: string | null = null;
  private timer: NodeJS.Timeout | null = null;
  private consecutiveFailures = 0;
  private lastError: string | null = null;

  private poolSnapshot: PoolSnapshot | null = null;
  private walletsSnapshot: WalletSnapshot[] = [];
  private funderSnapshot: FunderSnapshot = {
    configured: false,
    address: null,
    bnbBalance: '0',
    tokenABalance: '0',
    tokenBBalance: '0',
  };

  constructor(
    env: LoadedEnv,
    store: LocalStore,
    walletStore: WalletStore,
    pancake: PancakeService
  ) {
    super();
    this.env = env;
    this.store = store;
    this.walletStore = walletStore;
    this.pancake = pancake;
    this.config = store.loadConfig();
    const state = store.loadState();
    this.dailyStats = state.dailyStats;
    this.walletStats = state.walletStats;
    this.seedWindowTradesFromDisk();
  }

  private seedWindowTradesFromDisk(): void {
    const recent = this.store.readRecentTrades(500);
    const points: WindowTradePoint[] = [];
    for (const t of recent) {
      if (t.status !== 'SUCCESS') continue;
      const ts = Date.parse(t.timestamp);
      if (!Number.isFinite(ts)) continue;
      const tokenAAmount = t.side === 'SELL_A' ? Number(t.amountIn) : Number(t.amountOut);
      if (Number.isFinite(tokenAAmount) && tokenAAmount > 0) {
        points.push({ ts, side: t.side, tokenAAmount });
      }
    }
    this.recentWindowTrades = points.sort((a, b) => a.ts - b.ts);
  }

  getWindowStats(): WindowBalanceStats {
    const windowMs = Math.max(1, this.config.balanceWindowMinutes) * 60_000;
    const cutoff = Date.now() - windowMs;
    // 清理过旧数据（保留最多 24 小时以免周期调大后丢失）
    const maxRetainCutoff = Date.now() - 24 * 60 * 60_000;
    if (this.recentWindowTrades.length > 0 && this.recentWindowTrades[0].ts < maxRetainCutoff) {
      this.recentWindowTrades = this.recentWindowTrades.filter((p) => p.ts >= maxRetainCutoff);
    }

    let buyTokenA = 0;
    let sellTokenA = 0;
    let tradeCount = 0;
    for (const p of this.recentWindowTrades) {
      if (p.ts < cutoff) continue;
      tradeCount += 1;
      if (p.side === 'BUY_A') buyTokenA += p.tokenAAmount;
      else sellTokenA += p.tokenAAmount;
    }

    return {
      windowMinutes: this.config.balanceWindowMinutes,
      buyTokenA: buyTokenA.toFixed(4),
      sellTokenA: sellTokenA.toFixed(4),
      netTokenA: (buyTokenA - sellTokenA).toFixed(4),
      tradeCount,
    };
  }

  private emitLog(level: EngineLog['level'], message: string): void {
    const entry: EngineLog = {
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
      level,
      message,
    };
    this.store.appendLog(entry);
    this.emit('log', entry);
  }

  private rollDailyStatsIfNeeded(): void {
    const today = getLocalDateKey();
    if (this.dailyStats.dateKey !== today) {
      this.dailyStats = createEmptyDailyStats(today);
      this.store.saveState({
        dailyStats: this.dailyStats,
        walletStats: this.walletStats,
      });
      this.emitLog('INFO', `已跨天至 ${today}，当日交易量与笔数统计已自动重置`);
      this.emit('overview', this.getOverview());
    }
  }

  getConfig(): TradingConfig {
    return this.config;
  }

  updateConfig(next: TradingConfig): TradingConfig {
    this.config = this.store.saveConfig(next);
    this.emitLog(
      'INFO',
      `策略参数已更新（模式: ${this.config.dryRun ? 'Dry-Run模拟' : '实盘上链'}，平衡周期: ${this.config.balanceWindowMinutes} 分钟）`
    );
    this.emit('overview', this.getOverview());
    return this.config;
  }

  getOverview(): OverviewResponse {
    this.rollDailyStatsIfNeeded();
    return {
      env: this.pancake.getEnvValidation(),
      engine: {
        running: this.running,
        busy: this.busy,
        startedAt: this.startedAt,
        nextRunAt: this.nextRunAt,
        consecutiveFailures: this.consecutiveFailures,
        lastError: this.lastError,
      },
      config: this.config,
      dailyStats: this.dailyStats,
      windowStats: this.getWindowStats(),
      pool: this.poolSnapshot,
      funder: this.funderSnapshot,
    };
  }

  getWalletsCached(): WalletSnapshot[] {
    return this.walletsSnapshot;
  }

  async refreshChainState(): Promise<{
    pool: PoolSnapshot | null;
    wallets: WalletSnapshot[];
    funder: FunderSnapshot;
  }> {
    if (!this.pancake.areContractsConfigured()) {
      this.walletsSnapshot = this.pancake.getWalletsMeta().map((w) => ({
        index: w.index,
        address: w.address,
        bnbBalance: '0',
        tokenABalance: '0',
        tokenBBalance: '0',
        allowanceA: '0',
        allowanceB: '0',
        shareAPct: 0,
        shareBPct: 0,
        lowGas: true,
        needsApprove: true,
        tradeCount: this.walletStats[w.address.toLowerCase()]?.tradeCount ?? 0,
        lastTradeAt: this.walletStats[w.address.toLowerCase()]?.lastTradeAt ?? null,
        status: 'LOW_GAS',
      }));
      this.emit('overview', this.getOverview());
      this.emit('wallets', this.walletsSnapshot);
      return {
        pool: null,
        wallets: this.walletsSnapshot,
        funder: this.funderSnapshot,
      };
    }

    const pool = await this.pancake.getPoolSnapshot();
    const wallets = await this.pancake.getWalletsSnapshot(this.config, pool, this.walletStats);
    const funder = await this.pancake.getFunderSnapshot();

    this.poolSnapshot = pool;
    this.walletsSnapshot = wallets;
    this.funderSnapshot = funder;
    this.lastError = null;

    if (this.config.priceAnchorEnabled && !this.config.referencePriceAInB) {
      this.config = this.store.saveConfig({
        ...this.config,
        referencePriceAInB: pool.priceAInB,
      });
      this.emitLog('INFO', `已自动锁定当前池子价格 ${pool.priceAInB} 作为基准参考价`);
    }

    this.emit('overview', this.getOverview());
    this.emit('wallets', this.walletsSnapshot);
    return { pool, wallets, funder };
  }

  async importWallets(
    rawKeys: string[],
    mode: 'append' | 'replace'
  ): Promise<{ importedCount: number; skippedInvalid: number; duplicates: number; totalCount: number }> {
    const res = this.walletStore.importPrivateKeys(rawKeys, mode);
    this.emitLog(
      'INFO',
      `钱包导入完成：新增 ${res.importedCount} 个，重复跳过 ${res.duplicates} 个，无效 ${res.skippedInvalid} 条，当前共 ${res.totalCount} 个交易钱包`
    );
    await this.refreshChainState().catch(() => undefined);
    return res;
  }

  async removeWallets(addresses: string[]): Promise<{ removed: number; totalCount: number }> {
    const removed = this.walletStore.removeWallets(addresses);
    const totalCount = this.walletStore.getWallets().length;
    if (removed > 0) {
      this.emitLog('INFO', `已移除 ${removed} 个交易钱包，当前剩余 ${totalCount} 个`);
      await this.refreshChainState().catch(() => undefined);
    }
    return { removed, totalCount };
  }

  async setFunderPrivateKey(privateKey: string | null): Promise<{ address: string | null }> {
    const addr = this.walletStore.setFunderPrivateKey(privateKey);
    this.emitLog(
      'INFO',
      addr ? `补给主钱包已更新为 ${addr}` : '已清除本地配置的补给主钱包私钥'
    );
    await this.refreshChainState().catch(() => undefined);
    return { address: addr };
  }

  async approveAllWallets(): Promise<{ approvedWallets: number; txHashes: string[] }> {
    if (!this.pancake.isConfigured()) {
      throw new Error('环境尚未完成配置，无法执行链上授权');
    }
    const txHashes: string[] = [];
    let approvedWallets = 0;

    for (const w of this.pancake.getWalletsMeta()) {
      const hashes = await this.pancake.approveWalletIfNeeded(w.index);
      if (hashes.length > 0) {
        approvedWallets += 1;
        txHashes.push(...hashes);
        this.emitLog('INFO', `钱包 #${w.index} (${w.address.slice(0, 8)}...) 已完成 Router 授权`);
      }
    }

    await this.refreshChainState();
    return { approvedWallets, txHashes };
  }

  async fundLowGasWallets(): Promise<{ fundedCount: number; txHashes: string[] }> {
    if (!this.pancake.isConfigured()) {
      throw new Error('环境尚未完成配置');
    }
    if (!this.pancake.getFunderAddress()) {
      throw new Error('未配置补给主钱包私钥，无法执行自动补给');
    }
    const { wallets } = await this.refreshChainState();
    const lowGasWallets = wallets.filter((w) => w.lowGas);
    const txHashes: string[] = [];

    for (const w of lowGasWallets) {
      const hash = await this.pancake.topUpWalletGas(w.address, this.config.autoFundGasTargetBnb);
      if (hash) {
        txHashes.push(hash);
        this.emitLog(
          'INFO',
          `已从补给主钱包向钱包 #${w.index} 补充 BNB 至 ${this.config.autoFundGasTargetBnb} (Tx: ${hash.slice(0, 12)}...)`
        );
      }
    }

    if (txHashes.length > 0) {
      await this.refreshChainState();
    }
    return { fundedCount: txHashes.length, txHashes };
  }

  async fundLowTokenWallets(): Promise<{ fundedCount: number; txHashes: string[] }> {
    if (!this.pancake.isConfigured()) {
      throw new Error('环境尚未完成配置');
    }
    if (!this.pancake.getFunderAddress()) {
      throw new Error('未配置补给主钱包私钥，无法执行自动补给');
    }
    const { pool, wallets } = await this.refreshChainState();
    if (!pool) {
      throw new Error('尚未获取到池子与代币信息');
    }

    const txHashes: string[] = [];
    const fundedWallets = new Set<number>();

    for (const w of wallets) {
      const checks = [
        {
          meta: pool.tokenA,
          bal: Number(w.tokenABalance),
          minStr: this.config.autoFundMinTokenA,
          targetStr: this.config.autoFundTargetTokenA,
        },
        {
          meta: pool.tokenB,
          bal: Number(w.tokenBBalance),
          minStr: this.config.autoFundMinTokenB,
          targetStr: this.config.autoFundTargetTokenB,
        },
      ];

      for (const item of checks) {
        if (!needsTokenTopUp(item.bal, Number(item.minStr), Number(item.targetStr))) {
          continue;
        }
        const res = await this.pancake.topUpWalletToken(
          w.address,
          item.meta,
          item.minStr,
          item.targetStr
        );
        if (res) {
          txHashes.push(res.txHash);
          fundedWallets.add(w.index);
          this.emitLog(
            'INFO',
            `已从补给主钱包向钱包 #${w.index} 补充 ${res.amountTransferred} ${item.meta.symbol} 至目标 ${item.targetStr} (Tx: ${res.txHash.slice(0, 12)}...)`
          );
        }
      }
    }

    if (txHashes.length > 0) {
      await this.refreshChainState();
    }
    return { fundedCount: fundedWallets.size, txHashes };
  }

  async transferFromFunder(params: {
    walletIndices: number[];
    asset: TransferAsset;
    amount: string;
    mode: 'FIXED' | 'TOP_UP_TO';
  }): Promise<BatchTxItemResult[]> {
    const results = await this.pancake.transferFromFunder({
      walletIndices: params.walletIndices,
      asset: params.asset,
      amountStr: params.amount,
      mode: params.mode,
    });
    const okCount = results.filter((r) => r.status === 'SUCCESS').length;
    this.emitLog(
      'INFO',
      `主钱包主动转账完成（资产: ${params.asset}，目标数: ${params.walletIndices.length}，成功: ${okCount}）`
    );
    await this.refreshChainState().catch(() => undefined);
    return results;
  }

  async collectToFunder(params: {
    walletIndices: number[];
    asset: TransferAsset;
    leaveAmount: string;
  }): Promise<BatchTxItemResult[]> {
    const results = await this.pancake.collectToFunder({
      walletIndices: params.walletIndices,
      asset: params.asset,
      leaveAmountStr: params.leaveAmount,
    });
    const okCount = results.filter((r) => r.status === 'SUCCESS').length;
    this.emitLog(
      'INFO',
      `钱包归集至主钱包完成（资产: ${params.asset}，选中: ${params.walletIndices.length}，成功: ${okCount}）`
    );
    await this.refreshChainState().catch(() => undefined);
    return results;
  }

  async detectPoolTaxes(): Promise<DetectedTaxResult> {
    if (!this.pancake.areContractsConfigured()) {
      throw new Error('合约地址尚未完成配置');
    }
    const { pool, wallets } = await this.refreshChainState();
    if (!pool) {
      throw new Error('无法读取池子快照');
    }
    const res = await this.pancake.detectPoolTaxes(wallets, pool);
    this.emitLog('INFO', `税率探测完成：${res.notes.join('；')}`);
    return res;
  }

  async start(): Promise<void> {
    if (this.running) return;
    const validation = this.pancake.getEnvValidation();
    if (!validation.configured) {
      throw new Error(`无法启动：${validation.missingItems.join('；')}`);
    }

    this.running = true;
    this.startedAt = new Date().toISOString();
    this.consecutiveFailures = 0;
    this.lastError = null;
    this.emitLog(
      'INFO',
      `交易引擎已启动（${this.config.dryRun ? 'Dry-Run 模拟模式' : 'BSC 主网实盘模式'}）`
    );

    try {
      await this.refreshChainState();
      if (this.config.autoApproveOnStart && !this.config.dryRun) {
        await this.approveAllWallets();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.lastError = msg;
      this.emitLog('WARN', `启动初始化链上状态警告: ${msg}`);
    }

    this.emit('overview', this.getOverview());
    this.scheduleNextTick(1500);
  }

  stop(reason = '用户手动停止'): void {
    if (!this.running && !this.timer) return;
    this.running = false;
    this.nextRunAt = null;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.emitLog('INFO', `交易引擎已停止（原因: ${reason}）`);
    this.emit('overview', this.getOverview());
  }

  private scheduleNextTick(delayMs?: number): void {
    if (!this.running) return;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    const minMs = this.config.minIntervalSec * 1000;
    const maxMs = this.config.maxIntervalSec * 1000;
    const computedMs =
      delayMs ?? Math.floor(minMs + Math.random() * Math.max(1000, maxMs - minMs));

    this.nextRunAt = new Date(Date.now() + computedMs).toISOString();
    this.emit('overview', this.getOverview());

    this.timer = setTimeout(() => {
      void this.executeTick();
    }, computedMs);
  }

  private async executeTick(): Promise<void> {
    if (!this.running || this.busy) return;
    this.busy = true;
    this.nextRunAt = null;
    this.emit('overview', this.getOverview());

    try {
      this.rollDailyStatsIfNeeded();

      const targetVol = Number(this.config.dailyTargetVolume);
      const currentVol = Number(this.dailyStats.completedVolume);

      if (currentVol >= targetVol || this.dailyStats.completedTrades >= this.config.dailyMaxTrades) {
        this.emitLog(
          'INFO',
          `今日目标已达成（成交量 ${currentVol.toFixed(2)}/${targetVol}，笔数 ${this.dailyStats.completedTrades}/${this.config.dailyMaxTrades}），进入跨天待机轮询`
        );
        this.busy = false;
        this.scheduleNextTick(60_000);
        return;
      }

      if (this.config.autoFundEnabled && !this.config.dryRun && this.pancake.getFunderAddress()) {
        try {
          await this.fundLowGasWallets();
        } catch (fundErr) {
          this.emitLog(
            'WARN',
            `自动补给 Gas 失败: ${fundErr instanceof Error ? fundErr.message : String(fundErr)}`
          );
        }
      }

      if (
        this.config.autoFundTokensEnabled &&
        !this.config.dryRun &&
        this.pancake.getFunderAddress()
      ) {
        try {
          await this.fundLowTokenWallets();
        } catch (fundErr) {
          this.emitLog(
            'WARN',
            `自动补给 AB 代币失败: ${fundErr instanceof Error ? fundErr.message : String(fundErr)}`
          );
        }
      }

      const { pool, wallets } = await this.refreshChainState();
      if (!pool) {
        throw new Error('无法获取池子实时状态');
      }

      const windowStats = this.getWindowStats();
      const decision = decideTradePlan({
        config: this.config,
        pool,
        wallets,
        windowStats,
      });

      if (decision.skipped) {
        this.emitLog('WARN', `本轮跳过: ${decision.reason}`);
        this.busy = false;
        this.scheduleNextTick();
        return;
      }

      const tokenIn = decision.side === 'SELL_A' ? pool.tokenA : pool.tokenB;
      const tokenOut = decision.side === 'SELL_A' ? pool.tokenB : pool.tokenA;

      let record: TradeRecord;

      if (this.config.dryRun) {
        const quote = await this.pancake.quoteSwap(
          decision.side,
          decision.amountIn,
          pool,
          this.config
        );
        record = {
          id: crypto.randomUUID(),
          timestamp: new Date().toISOString(),
          dateKey: this.dailyStats.dateKey,
          walletIndex: decision.walletIndex,
          walletAddress: decision.walletAddress,
          side: decision.side,
          amountIn: decision.amountIn,
          symbolIn: tokenIn.symbol,
          amountOut: quote.expectedOutFormatted,
          symbolOut: tokenOut.symbol,
          quoteVolume: decision.quoteVolumeEstimate,
          priceAInB: pool.priceAInB,
          gasUsed: '0',
          gasCostBnb: '0',
          txHash: null,
          dryRun: true,
          status: 'SUCCESS',
          rebalanceTag: decision.rebalanceTag,
        };
      } else {
        const execResult = await this.pancake.executeSwap(
          decision.walletIndex,
          decision.side,
          decision.amountIn,
          this.config,
          pool
        );
        const actualQuoteVol =
          this.config.volumeQuote === 'TOKEN_A'
            ? decision.side === 'SELL_A'
              ? execResult.amountInFormatted
              : execResult.amountOutFormatted
            : decision.side === 'SELL_A'
              ? execResult.amountOutFormatted
              : execResult.amountInFormatted;

        record = {
          id: crypto.randomUUID(),
          timestamp: new Date().toISOString(),
          dateKey: this.dailyStats.dateKey,
          walletIndex: decision.walletIndex,
          walletAddress: decision.walletAddress,
          side: decision.side,
          amountIn: execResult.amountInFormatted,
          symbolIn: tokenIn.symbol,
          amountOut: execResult.amountOutFormatted,
          symbolOut: tokenOut.symbol,
          quoteVolume: Number(actualQuoteVol).toFixed(4),
          priceAInB: execResult.priceAInB,
          gasUsed: execResult.gasUsed,
          gasCostBnb: execResult.gasCostBnb,
          txHash: execResult.txHash,
          dryRun: false,
          status: 'SUCCESS',
          rebalanceTag: decision.rebalanceTag,
        };
      }

      this.recordTradeSuccess(record);
      this.consecutiveFailures = 0;
      this.lastError = null;
      await this.refreshChainState().catch(() => undefined);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.lastError = message;

      if (isDeterministicRevertError(err)) {
        this.consecutiveFailures += 1;
        this.dailyStats.failedTrades += 1;
        this.store.saveState({
          dailyStats: this.dailyStats,
          walletStats: this.walletStats,
        });
        this.emitLog(
          'ERROR',
          `链上交易回滚 (连续失败 ${this.consecutiveFailures} 次): ${message}`
        );

        if (this.consecutiveFailures >= 5) {
          this.busy = false;
          this.stop('连续合约失败达到 5 次，触发熔断保护自动暂停');
          return;
        }
      } else {
        // RPC 临时抖动或网络超时，不计入合约熔断次数，等待下轮自动恢复
        this.emitLog('WARN', `网络/RPC 波动（引擎保持运行，稍后自动重试）: ${message}`);
      }
    } finally {
      this.busy = false;
      if (this.running) {
        this.scheduleNextTick();
      }
    }
  }

  private recordTradeSuccess(record: TradeRecord): void {
    this.dailyStats.completedTrades += 1;
    this.dailyStats.successTrades += 1;
    if (record.side === 'BUY_A') this.dailyStats.buyACount += 1;
    else this.dailyStats.sellACount += 1;

    this.dailyStats.completedVolume = (
      Number(this.dailyStats.completedVolume) + Number(record.quoteVolume)
    ).toFixed(4);
    this.dailyStats.totalGasBnb = (
      Number(this.dailyStats.totalGasBnb) + Number(record.gasCostBnb)
    ).toFixed(6);

    const tokenAAmount =
      record.side === 'SELL_A' ? Number(record.amountIn) : Number(record.amountOut);
    if (Number.isFinite(tokenAAmount) && tokenAAmount > 0) {
      this.recentWindowTrades.push({
        ts: Date.parse(record.timestamp) || Date.now(),
        side: record.side,
        tokenAAmount,
      });
    }

    const addrKey = record.walletAddress.toLowerCase();
    const prevWallet = this.walletStats[addrKey] ?? { tradeCount: 0, lastTradeAt: null };
    this.walletStats[addrKey] = {
      tradeCount: prevWallet.tradeCount + 1,
      lastTradeAt: record.timestamp,
    };

    this.store.saveState({
      dailyStats: this.dailyStats,
      walletStats: this.walletStats,
    });
    this.store.appendTrade(record);

    const modeTag = record.dryRun ? '[模拟]' : '[实盘]';
    const tagSuffix = record.rebalanceTag ? ` (${record.rebalanceTag})` : '';
    this.emitLog(
      'TRADE',
      `${modeTag} 钱包#${record.walletIndex} ${record.side === 'BUY_A' ? '买入' : '卖出'} ${record.amountIn} ${record.symbolIn} -> ${record.amountOut} ${record.symbolOut}${tagSuffix}`
    );
    this.emit('trade', record);
    this.emit('overview', this.getOverview());
  }
}
