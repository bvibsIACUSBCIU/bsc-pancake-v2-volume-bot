import React, { useEffect, useState } from 'react';
import { AlertTriangle, CalendarDays, Play, RefreshCw, Square, Unplug } from 'lucide-react';
import { api } from './api/client';
import { ConfigPanel } from './components/ConfigPanel';
import { Overview } from './components/Overview';
import { EmptyState, Pill } from './components/Shared';
import { pageTitle, usePage, Workspace } from './components/Workspace';
import { WalletsTable } from './components/WalletsTable';
import { TradesAndLogs } from './components/TradesAndLogs';
import type {
  EngineLog,
  OverviewResponse,
  TradeRecord,
  TradingConfig,
  WalletSnapshot,
} from './types';

export function App(): React.ReactElement {
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [wallets, setWallets] = useState<WalletSnapshot[]>([]);
  const [trades, setTrades] = useState<TradeRecord[]>([]);
  const [logs, setLogs] = useState<EngineLog[]>([]);
  const [draftConfig, setDraftConfig] = useState<TradingConfig | null>(null);
  const [dirty, setDirty] = useState(false);
  const page = usePage();
  const [connection, setConnection] = useState<'connecting' | 'live' | 'reconnecting'>(
    'connecting'
  );
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const showToast = (type: 'ok' | 'err', text: string) => {
    setBanner({ type, text });
    setTimeout(() => {
      setBanner((prev) => (prev?.text === text ? null : prev));
    }, 6000);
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
    es.onopen = () => setConnection('live');
    es.onerror = () => setConnection('reconnecting');
    es.addEventListener('overview', (evt) => {
      const next = JSON.parse((evt as MessageEvent).data) as OverviewResponse;
      setOverview(next);
      setDraftConfig((prev) => (!prev ? next.config : prev));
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
      const next = overview.engine.running ? await api.stopEngine() : await api.startEngine();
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

  const handleDetectTax = async () => {
    if (!draftConfig) return;
    setBusyAction('detectTax');
    try {
      const res = await api.detectPoolTaxes();
      setDraftConfig({
        ...draftConfig,
        tokenABuyTaxBps: res.tokenABuyTaxBps ?? draftConfig.tokenABuyTaxBps,
        tokenASellTaxBps: res.tokenASellTaxBps ?? draftConfig.tokenASellTaxBps,
        tokenBBuyTaxBps: res.tokenBBuyTaxBps ?? draftConfig.tokenBBuyTaxBps,
        tokenBSellTaxBps: res.tokenBSellTaxBps ?? draftConfig.tokenBSellTaxBps,
      });
      setDirty(true);
      showToast('ok', `税率探测完成：${res.notes.join('；')}（请核对后点击“保存配置”）`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : '税率探测失败');
    } finally {
      setBusyAction(null);
    }
  };

  const handleImportWallets = async (keysText: string, mode: 'append' | 'replace') => {
    setBusyAction('import');
    try {
      const res = await api.importWallets(keysText, mode);
      showToast(
        'ok',
        `导入完成：新增 ${res.importedCount} 个，重复 ${res.duplicates} 个，无效 ${res.skippedInvalid} 条，共 ${res.totalCount} 个`
      );
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : '导入钱包失败');
    } finally {
      setBusyAction(null);
    }
  };

  const handleRemoveWallets = async (addresses: string[]) => {
    setBusyAction('remove');
    try {
      const res = await api.removeWallets(addresses);
      showToast('ok', `已移除 ${res.removed} 个钱包，当前剩余 ${res.totalCount} 个`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : '移除钱包失败');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSetFunderKey = async (privateKey: string) => {
    setBusyAction('setFunder');
    try {
      const res = await api.setFunderKey(privateKey.trim() || null);
      showToast('ok', res.address ? `主钱包已设置：${res.address}` : '已清除主钱包配置');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : '设置主钱包失败');
    } finally {
      setBusyAction(null);
    }
  };

  const handleTransferFromFunder = async (payload: {
    walletIndices: number[];
    asset: 'BNB' | 'TOKEN_A' | 'TOKEN_B';
    amount: string;
    mode: 'FIXED' | 'TOP_UP_TO';
  }) => {
    setBusyAction('transfer');
    try {
      const res = await api.transferFromFunder(payload);
      const ok = res.results.filter((r) => r.status === 'SUCCESS').length;
      const fail = res.results.filter((r) => r.status === 'FAILED').length;
      const skip = res.results.filter((r) => r.status === 'SKIPPED').length;
      showToast(fail > 0 ? 'err' : 'ok', `主动转账完成：成功 ${ok}，跳过 ${skip}，失败 ${fail}`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : '主动转账失败');
    } finally {
      setBusyAction(null);
    }
  };

  const handleCollectToFunder = async (payload: {
    walletIndices: number[];
    asset: 'BNB' | 'TOKEN_A' | 'TOKEN_B';
    leaveAmount: string;
  }) => {
    setBusyAction('collect');
    try {
      const res = await api.collectToFunder(payload);
      const ok = res.results.filter((r) => r.status === 'SUCCESS').length;
      const fail = res.results.filter((r) => r.status === 'FAILED').length;
      const skip = res.results.filter((r) => r.status === 'SKIPPED').length;
      showToast(fail > 0 ? 'err' : 'ok', `钱包归集完成：成功 ${ok}，跳过 ${skip}，失败 ${fail}`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : '钱包归集失败');
    } finally {
      setBusyAction(null);
    }
  };

  const engine = overview?.engine;
  const dateKey = overview?.dailyStats.dateKey;
  const date = dateKey ? new Date(dateKey + 'T12:00:00') : new Date();
  const subtitle = {
    overview: date.toLocaleDateString('zh-CN', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      weekday: 'long',
    }),
    wallets: '交易钱包、主钱包与转账归集',
    strategy: '交易执行、风控、税率与资产补给',
    activity: '查看近期成交与运行日志',
  };

  return (
    <Workspace
      page={page}
      connection={!overview && connection === 'reconnecting' ? 'offline' : connection}
      chainId={overview?.env.chainId}
      router={overview?.env.routerAddress}
      dirty={dirty}
    >
      <div className="page-heading">
        <div>
          <h1>{pageTitle(page)}</h1>
          <p>
            {page === 'overview' && <CalendarDays size={14} />}
            {subtitle[page]}
          </p>
        </div>
        <div className="page-actions">
          {overview && page !== 'overview' && (
            <Pill tone={overview.config.dryRun ? 'neutral' : 'amber'}>
              {overview.config.dryRun ? 'Dry-Run 模拟' : '实盘上链'}
            </Pill>
          )}
          <button
            type="button"
            className="button secondary"
            onClick={handleRefreshChain}
            disabled={!overview || busyAction !== null}
          >
            <RefreshCw size={15} className={busyAction === 'refresh' ? 'spin' : undefined} />
            刷新链上状态
          </button>
          <button
            type="button"
            className={'button ' + (engine?.running ? 'stop' : 'primary')}
            onClick={handleToggleEngine}
            disabled={
              !overview || busyAction === 'engine' || (!engine?.running && !overview.env.configured)
            }
          >
            {engine?.running ? <Square size={13} /> : <Play size={14} />}
            {engine?.running ? '停止交易引擎' : '启动交易引擎'}
          </button>
        </div>
      </div>

      {banner && (
        <div
          className={'inline-notice' + (banner.type === 'err' ? ' error' : ' success')}
          role={banner.type === 'err' ? 'alert' : 'status'}
        >
          <span>{banner.text}</span>
        </div>
      )}

      {overview && !overview.env.configured && (
        <div className="inline-notice" role="status">
          <AlertTriangle size={16} />
          <div>
            <strong>交易环境待配置</strong>
            <ul>
              {overview.env.missingItems.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {engine?.lastError && (
        <div className="inline-notice error" role="alert">
          <AlertTriangle size={16} />
          <span>最近引擎异常 · {engine.lastError}</span>
        </div>
      )}

      {page === 'overview' && <Overview overview={overview} trades={trades} />}

      {!overview && (page === 'strategy' || page === 'wallets') && (
        <div className="panel">
          <EmptyState
            icon={Unplug}
            title={connection === 'reconnecting' ? '正在重连后端服务' : '正在读取工作台数据'}
          />
        </div>
      )}

      {page === 'strategy' && overview && draftConfig && (
        <ConfigPanel
          draft={draftConfig}
          dirty={dirty}
          saving={busyAction === 'save'}
          detectingTax={busyAction === 'detectTax'}
          funderConfigured={overview.env.funderConfigured}
          pool={overview.pool}
          onChange={(next) => {
            setDraftConfig(next);
            setDirty(true);
          }}
          onSave={handleSaveConfig}
          onReset={handleResetDraft}
          onLockPrice={handleLockPrice}
          onDetectTax={handleDetectTax}
        />
      )}

      {page === 'wallets' && overview && (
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
          onImportWallets={handleImportWallets}
          onRemoveWallets={handleRemoveWallets}
          onSetFunderKey={handleSetFunderKey}
          onTransferFromFunder={handleTransferFromFunder}
          onCollectToFunder={handleCollectToFunder}
        />
      )}

      {page === 'activity' && <TradesAndLogs trades={trades} logs={logs} />}
    </Workspace>
  );
}

export default App;
