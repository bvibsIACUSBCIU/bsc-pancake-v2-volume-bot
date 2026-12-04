import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Play,
  Square,
  RefreshCw,
  Sliders,
  Wallet,
  ListOrdered,
  ExternalLink,
} from 'lucide-react';
import { api } from './api/client';
import { ConfigPanel } from './components/ConfigPanel';
import { WalletsTable } from './components/WalletsTable';
import { TradesAndLogs } from './components/TradesAndLogs';
import type {
  EngineLog,
  OverviewResponse,
  TradeRecord,
  TradingConfig,
  WalletSnapshot,
} from './types';

type TabKey = 'config' | 'wallets' | 'trades';

export function App(): React.ReactElement {
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [wallets, setWallets] = useState<WalletSnapshot[]>([]);
  const [trades, setTrades] = useState<TradeRecord[]>([]);
  const [logs, setLogs] = useState<EngineLog[]>([]);
  const [draftConfig, setDraftConfig] = useState<TradingConfig | null>(null);
  const [dirty, setDirty] = useState(false);
  const [activeTab, setActiveTab] = useState<TabKey>('config');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const showToast = (type: 'ok' | 'err', text: string) => {
    setBanner({ type, text });
    setTimeout(() => {
      setBanner((prev) => (prev?.text === text ? null : prev));
    }, 5000);
  };

  useEffect(() => {
    let mounted = true;

    async function loadInitial() {
      try {
        const [ov, wList, tList, lList] = await Promise.all([
          api.getOverview(true),
          api.getWallets(),
          api.getTrades(100),
          api.getLogs(120),
        ]);
        if (!mounted) return;
        setOverview(ov);
        setDraftConfig(ov.config);
        setWallets(wList);
        setTrades(tList);
        setLogs(lList);
      } catch (err) {
        if (!mounted) return;
        showToast('err', err instanceof Error ? err.message : '加载初始状态失败');
      }
    }

    void loadInitial();

    const es = new EventSource('/api/events');
    es.addEventListener('overview', (evt) => {
      const next = JSON.parse((evt as MessageEvent).data) as OverviewResponse;
      setOverview(next);
      setDraftConfig((prev) => {
        if (!prev) return next.config;
        return prev;
      });
    });
    es.addEventListener('wallets', (evt) => {
      const next = JSON.parse((evt as MessageEvent).data) as WalletSnapshot[];
      setWallets(next);
    });
    es.addEventListener('trade', (evt) => {
      const record = JSON.parse((evt as MessageEvent).data) as TradeRecord;
      setTrades((prev) => [record, ...prev].slice(0, 150));
    });
    es.addEventListener('log', (evt) => {
      const entry = JSON.parse((evt as MessageEvent).data) as EngineLog;
      setLogs((prev) => [entry, ...prev].slice(0, 150));
    });

    return () => {
      mounted = false;
      es.close();
    };
  }, []);

  const handleSaveConfig = async () => {
    if (!draftConfig) return;
    setBusyAction('save');
    try {
      const saved = await api.saveConfig(draftConfig);
      setDraftConfig(saved);
      setDirty(false);
      showToast('ok', '交易与平衡参数已保存');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : '保存失败');
    } finally {
      setBusyAction(null);
    }
  };

  const handleResetDraft = () => {
    if (!overview) return;
    setDraftConfig(overview.config);
    setDirty(false);
  };

  const handleToggleEngine = async () => {
    if (!overview) return;
    setBusyAction('engine');
    try {
      const next = overview.engine.running
        ? await api.stopEngine()
        : await api.startEngine();
      setOverview(next);
      showToast('ok', next.engine.running ? '自动化交易引擎已启动' : '自动化交易引擎已停止');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : '操作引擎失败');
    } finally {
      setBusyAction(null);
    }
  };

  const handleRefreshChain = async () => {
    setBusyAction('refresh');
    try {
      const res = await api.refreshWallets();
      setOverview(res.overview);
      setWallets(res.wallets);
      showToast('ok', '链上池子与钱包资产已刷新');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : '刷新失败');
    } finally {
      setBusyAction(null);
    }
  };

  const handleApproveAll = async () => {
    setBusyAction('approve');
    try {
      const res = await api.approveWallets();
      showToast('ok', `批量授权完成：新授权 ${res.approvedWallets} 个钱包`);
      await handleRefreshChain();
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : '批量授权失败');
      setBusyAction(null);
    }
  };

  const handleFundLowGas = async () => {
    setBusyAction('fund');
    try {
      const res = await api.fundWallets();
      showToast('ok', `Gas 补给完成：共补给 ${res.fundedCount} 个钱包`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Gas 补给失败');
    } finally {
      setBusyAction(null);
    }
  };

  const handleFundTokens = async () => {
    setBusyAction('fundTokens');
    try {
      const res = await api.fundTokenWallets();
      showToast(
        'ok',
        `AB 代币补给完成：共补给 ${res.fundedCount} 个钱包（${res.txHashes.length} 笔转账）`
      );
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'AB 代币补给失败');
    } finally {
      setBusyAction(null);
    }
  };

  const handleLockPrice = async () => {
    setBusyAction('lockPrice');
    try {
      const res = await api.lockPoolPrice();
      setDraftConfig(res.config);
      setDirty(false);
      showToast('ok', `已锁定当前池价 ${res.priceAInB} 作为参考基准价`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : '锁定价格失败');
    } finally {
      setBusyAction(null);
    }
  };

  if (!overview || !draftConfig) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 text-sm text-slate-400">
        正在连接交易控制台后端服务...
      </div>
    );
  }

  const targetVolume = Number(overview.config.dailyTargetVolume) || 1;
  const completedVolume = Number(overview.dailyStats.completedVolume) || 0;
  const volumePct = Math.min(100, (completedVolume / targetVolume) * 100);
  const tradesPct = Math.min(
    100,
    (overview.dailyStats.completedTrades / Math.max(1, overview.config.dailyMaxTrades)) * 100
  );
  const symA = overview.pool?.tokenA.symbol || 'Token A';
  const symB = overview.pool?.tokenB.symbol || 'Token B';
  const quoteSym = overview.config.volumeQuote === 'TOKEN_A' ? symA : symB;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      {/* 顶部栏 */}
      <header className="sticky top-0 z-20 border-b border-slate-800 bg-slate-950/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400">
              <Activity className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-base font-bold text-slate-100">
                  PancakeSwap V2 自动交易与平衡控制台
                </h1>
                <span className="rounded-md border border-slate-700 bg-slate-900 px-2 py-0.5 text-[11px] text-slate-300">
                  BSC 主网 · Chain {overview.env.chainId}
                </span>
                <span
                  className={`rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                    overview.config.dryRun
                      ? 'border-sky-500/40 bg-sky-500/15 text-sky-300'
                      : 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                  }`}
                >
                  {overview.config.dryRun ? 'Dry-Run 模拟' : '实盘上链'}
                </span>
              </div>
              <div className="mt-0.5 text-xs text-slate-400">
                Router: {overview.env.routerAddress.slice(0, 10)}... · 已加载钱包:{' '}
                {overview.env.walletCount} 个
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={handleRefreshChain}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-40"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${busyAction === 'refresh' ? 'animate-spin' : ''}`} />
              刷新链上状态
            </button>
            <button
              type="button"
              disabled={busyAction === 'engine' || (!overview.env.configured && !overview.engine.running)}
              onClick={handleToggleEngine}
              className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-white transition disabled:cursor-not-allowed disabled:opacity-40 ${
                overview.engine.running
                  ? 'bg-rose-600 hover:bg-rose-500'
                  : 'bg-emerald-600 hover:bg-emerald-500'
              }`}
            >
              {overview.engine.running ? (
                <>
                  <Square className="h-3.5 w-3.5 fill-current" />
                  停止交易引擎
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5 fill-current" />
                  启动交易引擎
                </>
              )}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6">
        {/* 操作提示 */}
        {banner && (
          <div
            className={`rounded-lg border px-4 py-2.5 text-xs font-medium ${
              banner.type === 'ok'
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
                : 'border-rose-500/40 bg-rose-500/15 text-rose-200'
            }`}
          >
            {banner.text}
          </div>
        )}

        {/* .env 缺失提示 */}
        {!overview.env.configured && (
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
              <div className="space-y-1 text-xs text-amber-100">
                <div className="font-semibold text-amber-300">
                  当前尚未完成 `.env` 外部参数配置，交易引擎暂不可启动
                </div>
                <p className="text-amber-200/80">
                  请在项目根目录 `.env` 中补全以下必填项后重启服务：
                </p>
                <ul className="list-disc space-y-0.5 pl-4 text-amber-200/90">
                  {overview.env.missingItems.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        )}

        {/* 引擎错误告警 */}
        {overview.engine.lastError && (
          <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
            最近异常：{overview.engine.lastError}
          </div>
        )}

        {/* 4 格核心 KPI */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="text-xs text-slate-400">今日交易量 ({quoteSym})</div>
            <div className="mt-1.5 flex items-baseline justify-between">
              <span className="text-xl font-bold tabular-nums text-slate-100">
                {completedVolume.toFixed(2)}
              </span>
              <span className="text-xs tabular-nums text-slate-400">
                目标 {overview.config.dailyTargetVolume}
              </span>
            </div>
            <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full bg-emerald-500 transition-all"
                style={{ width: `${volumePct}%` }}
              />
            </div>
            <div className="mt-1.5 text-right text-[11px] tabular-nums text-slate-400">
              {volumePct.toFixed(1)}%
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="text-xs text-slate-400">今日成交笔数 ({overview.dailyStats.dateKey})</div>
            <div className="mt-1.5 flex items-baseline justify-between">
              <span className="text-xl font-bold tabular-nums text-slate-100">
                {overview.dailyStats.completedTrades}
              </span>
              <span className="text-xs tabular-nums text-slate-400">
                上限 {overview.config.dailyMaxTrades}
              </span>
            </div>
            <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full bg-sky-500 transition-all"
                style={{ width: `${tradesPct}%` }}
              />
            </div>
            <div className="mt-1.5 flex justify-between text-[11px] tabular-nums text-slate-400">
              <span>买 {overview.dailyStats.buyACount} / 卖 {overview.dailyStats.sellACount}</span>
              <span>失败 {overview.dailyStats.failedTrades}</span>
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>V2 池子实时价格</span>
              {overview.pool && (
                <a
                  href={`https://bscscan.com/address/${overview.pool.pairAddress}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-0.5 text-sky-400 hover:underline"
                >
                  Pair <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
            {overview.pool ? (
              <>
                <div className="mt-1.5 text-lg font-bold tabular-nums text-slate-100">
                  1 {symA} = {Number(overview.pool.priceAInB).toFixed(6)} {symB}
                </div>
                <div className="mt-2 space-y-0.5 text-[11px] tabular-nums text-slate-400">
                  <div>
                    储备 {symA}: {Number(overview.pool.reserveA).toLocaleString()}
                  </div>
                  <div>
                    储备 {symB}: {Number(overview.pool.reserveB).toLocaleString()}
                  </div>
                </div>
              </>
            ) : (
              <div className="mt-3 text-xs text-slate-500">等待池子数据加载</div>
            )}
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="text-xs text-slate-400">引擎状态与累计 Gas</div>
            <div className="mt-1.5 flex items-center gap-2">
              <span
                className={`inline-block h-2.5 w-2.5 rounded-full ${
                  overview.engine.running ? 'animate-pulse bg-emerald-400' : 'bg-slate-600'
                }`}
              />
              <span className="text-lg font-bold text-slate-100">
                {overview.engine.running
                  ? overview.engine.busy
                    ? '执行交易中'
                    : '运行待命中'
                  : '已停止'}
              </span>
            </div>
            <div className="mt-2 space-y-0.5 text-[11px] tabular-nums text-slate-400">
              <div>今日 Gas: {overview.dailyStats.totalGasBnb} BNB</div>
              <div>
                下次执行:{' '}
                {overview.engine.nextRunAt
                  ? new Date(overview.engine.nextRunAt).toLocaleTimeString('zh-CN', {
                      hour12: false,
                    })
                  : '--'}
              </div>
            </div>
          </div>
        </div>

        {/* 导航标签 */}
        <div className="flex flex-wrap gap-2 border-b border-slate-800 pb-3">
          <button
            type="button"
            onClick={() => setActiveTab('config')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium transition ${
              activeTab === 'config'
                ? 'bg-slate-800 text-emerald-400'
                : 'text-slate-400 hover:bg-slate-900 hover:text-slate-200'
            }`}
          >
            <Sliders className="h-3.5 w-3.5" />
            参数配置与平衡策略
            {dirty && <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('wallets')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium transition ${
              activeTab === 'wallets'
                ? 'bg-slate-800 text-emerald-400'
                : 'text-slate-400 hover:bg-slate-900 hover:text-slate-200'
            }`}
          >
            <Wallet className="h-3.5 w-3.5" />
            钱包资产监控 ({wallets.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('trades')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium transition ${
              activeTab === 'trades'
                ? 'bg-slate-800 text-emerald-400'
                : 'text-slate-400 hover:bg-slate-900 hover:text-slate-200'
            }`}
          >
            <ListOrdered className="h-3.5 w-3.5" />
            交易流水与实时日志 ({trades.length})
          </button>
        </div>

        {/* 视图切换 */}
        {activeTab === 'config' && (
          <ConfigPanel
            draft={draftConfig}
            dirty={dirty}
            saving={busyAction === 'save'}
            funderConfigured={overview.env.funderConfigured}
            pool={overview.pool}
            onChange={(next) => {
              setDraftConfig(next);
              setDirty(true);
            }}
            onSave={handleSaveConfig}
            onReset={handleResetDraft}
            onLockPrice={handleLockPrice}
          />
        )}

        {activeTab === 'wallets' && (
          <WalletsTable
            wallets={wallets}
            pool={overview.pool}
            funder={overview.funder}
            config={overview.config}
            busyAction={busyAction}
            onRefresh={handleRefreshChain}
            onApproveAll={handleApproveAll}
            onFundLowGas={handleFundLowGas}
            onFundTokens={handleFundTokens}
          />
        )}

        {activeTab === 'trades' && <TradesAndLogs trades={trades} logs={logs} />}
      </main>
    </div>
  );
}

export default App;
