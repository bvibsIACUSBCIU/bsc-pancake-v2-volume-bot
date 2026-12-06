import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CalendarDays, Play, RefreshCw, Square, Unplug } from 'lucide-react';
import { createInstanceApi, instancesApi } from './api/client';
import { ConfigPanel } from './components/ConfigPanel';
import { EnvPanel } from './components/EnvPanel';
import { GeneralConfigPanel } from './components/GeneralConfigPanel';
import { InstanceSwitcher } from './components/InstanceSwitcher';
import { InstancesOverview } from './components/InstancesOverview';
import { Overview } from './components/Overview';
import { EmptyState, Pill } from './components/Shared';
import { pageTitle, usePage, Workspace, type Page } from './components/Workspace';
import { WalletsTable } from './components/WalletsTable';
import { TradesAndLogs } from './components/TradesAndLogs';
import { useConsoleData } from './hooks/useConsoleData';
import { STRATEGY_LABEL } from './lib/overview';
import {
  editsForSection,
  toConfig,
  toForm,
  validateForm,
  type ConfigForm,
  type ConfigSection,
  type FormChange,
} from './lib/configForm';
import type {
  EnvEditableConfig,
  OverviewResponse,
  TradingInstanceInfo,
} from './types';

const INSTANCE_STORAGE_KEY = 'trading-workspace-active-instance';

interface InstanceDraft {
  configEdits: Partial<ConfigForm>;
  env: EnvEditableConfig | null;
}

const EMPTY_DRAFT: InstanceDraft = { configEdits: {}, env: null };

function envToEditable(env: OverviewResponse['env']): EnvEditableConfig {
  return {
    rpcUrl: env.rpcUrl,
    fallbackRpcUrl: env.fallbackRpcUrl ?? '',
    chainId: env.chainId,
    routerAddress: env.routerAddress,
    tokenAAddress: env.tokenAAddress,
    tokenBAddress: env.tokenBAddress,
    pairAddress: env.pairAddress ?? '',
  };
}

export function App(): React.ReactElement {
  const [instances, setInstances] = useState<TradingInstanceInfo[]>([]);
  const page = usePage(instances.length > 1 ? 'instances' : 'overview');
  const [preferredId, setPreferredId] = useState(() => {
    try {
      return localStorage.getItem(INSTANCE_STORAGE_KEY);
    } catch {
      return null;
    }
  });
  const [drafts, setDrafts] = useState<Record<string, InstanceDraft>>({});
  const [listError, setListError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    instancesApi.list(controller.signal).then((items) => {
      if (!controller.signal.aborted) setInstances(items);
    }).catch((error) => {
      if (!controller.signal.aborted) setListError(error instanceof Error ? error.message : '读取实例失败');
    });
    return () => controller.abort();
  }, [attempt]);

  function selectInstance(id: string) {
    setPreferredId(id);
    window.scrollTo(0, 0);
    try {
      localStorage.setItem(INSTANCE_STORAGE_KEY, id);
    } catch {
      // Instance switching works even when browser storage is disabled.
    }
  }

  const active = instances.find(({ id }) => id === preferredId) ?? instances[0];
  if (!active) {
    return (
      <Workspace page={page} connection={listError ? 'offline' : 'connecting'} strategyDirty={false} generalDirty={false}>
        <div className="panel">
          <EmptyState icon={Unplug} title={listError || '正在读取交易实例'} />
          {listError && (
            <button type="button" className="button secondary" onClick={() => {
              setListError('');
              setAttempt((previous) => previous + 1);
            }}>重试</button>
          )}
        </div>
      </Workspace>
    );
  }

  const instanceControls = (
    <InstanceSwitcher instances={instances} activeId={active.id} onSwitch={(id) => {
      selectInstance(id);
      if (page === 'instances') window.location.hash = 'overview';
    }} onCreate={(instance) => {
      setInstances((previous) => [...previous, instance]);
      selectInstance(instance.id);
      window.location.hash = 'env';
    }} />
  );

  if (page === 'instances') {
    return (
      <Workspace page={page} strategyDirty={false} generalDirty={false} instanceControls={instanceControls}>
        <InstancesOverview instances={instances} onOpen={selectInstance} />
      </Workspace>
    );
  }

  return (
    <InstanceWorkspace
      key={active.id}
      instance={active}
      page={page}
      draft={drafts[active.id] ?? EMPTY_DRAFT}
      updateDraft={(update) => setDrafts((previous) => ({
        ...previous,
        [active.id]: update(previous[active.id] ?? EMPTY_DRAFT),
      }))}
      instanceControls={instanceControls}
    />
  );
}

function InstanceWorkspace({ instance, page, draft, updateDraft, instanceControls }: {
  instance: TradingInstanceInfo;
  page: Exclude<Page, 'instances'>;
  draft: InstanceDraft;
  updateDraft: (update: (current: InstanceDraft) => InstanceDraft) => void;
  instanceControls: React.ReactNode;
}) {
  const api = useMemo(() => createInstanceApi(instance.id), [instance.id]);
  const { overview, wallets, trades, logs, connection, errors, beginSnapshot, retry, reloadCached } = useConsoleData(api);
  const [checkedSection, setCheckedSection] = useState<ConfigSection | null>(null);
  const configEdits = draft.configEdits;
  const draftEnv = draft.env ?? (overview && envToEditable(overview.env));
  const envDirty = draft.env !== null;
  const setConfigEdits = (update: (current: Partial<ConfigForm>) => Partial<ConfigForm>) => {
    updateDraft((current) => ({ ...current, configEdits: update(current.configEdits) }));
  };
  const setDraftEnv = (env: EnvEditableConfig | null) => updateDraft((current) => ({ ...current, env }));
  const clearSubmittedEnv = () => {
    updateDraft((current) => current.env === draft.env ? { ...current, env: null } : current);
  };
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = (type: 'ok' | 'err', text: string) => {
    setBanner({ type, text });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setBanner(null), 6000);
  };

  useEffect(() => () => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
  }, []);

  const savedForm = overview && toForm(overview.config);
  const strategyEdits = editsForSection(configEdits, 'strategy', savedForm);
  const generalEdits = editsForSection(configEdits, 'general', savedForm);
  const strategyDirty = Object.keys(strategyEdits).length > 0;
  const generalDirty = Object.keys(generalEdits).length > 0;
  const configSection = page === 'strategy' || page === 'general' ? page : null;
  const pageEdits = configSection === 'strategy' ? strategyEdits : generalEdits;
  const draftConfig = savedForm && configSection && { ...savedForm, ...pageEdits };
  const configErrors =
    draftConfig && checkedSection === configSection ? validateForm(draftConfig) : {};

  const changeConfig: FormChange = (key, value) => {
    setConfigEdits((previous) => {
      const next = { ...previous };
      if (value === savedForm?.[key]) delete next[key];
      else next[key] = value;
      return next;
    });
  };

  const handleSaveConfig = async () => {
    if (!draftConfig || !configSection || busyAction !== null || !Object.keys(pageEdits).length)
      return;
    if (Object.keys(validateForm(draftConfig)).length) {
      setCheckedSection(configSection);
      return;
    }
    setBusyAction('save');
    const snapshot = beginSnapshot();
    try {
      const saved = await api.saveConfig(toConfig(draftConfig));
      snapshot.config(saved);
      setConfigEdits((previous) => {
        const next = { ...previous };
        for (const key of Object.keys(pageEdits) as (keyof ConfigForm)[]) {
          if (previous[key] === pageEdits[key]) delete next[key];
        }
        return next;
      });
      setCheckedSection(null);
      showToast('ok', configSection === 'strategy' ? '策略配置已保存' : '通用配置已保存');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : '保存失败');
    } finally {
      setBusyAction(null);
    }
  };

  function handleResetDraft(section: ConfigSection) {
    setConfigEdits((previous) =>
      editsForSection(previous, section === 'strategy' ? 'general' : 'strategy')
    );
    setCheckedSection(null);
  }

  const handleSaveEnv = async () => {
    if (!draftEnv) return;
    setBusyAction('saveEnv');
    const snapshot = beginSnapshot();
    try {
      const nextOverview = await api.saveEnvConfig(draftEnv);
      snapshot.overview(nextOverview);
      clearSubmittedEnv();
      showToast('ok', '环境参数已保存并热重载完成');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : '保存环境参数失败');
    } finally {
      setBusyAction(null);
    }
  };

  const handleResetEnv = async () => {
    setBusyAction('saveEnv');
    const snapshot = beginSnapshot();
    try {
      const nextOverview = await api.resetEnvConfig();
      snapshot.overview(nextOverview);
      clearSubmittedEnv();
      showToast('ok', '已恢复当前实例的默认环境参数');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : '恢复默认环境参数失败');
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleEngine = async () => {
    if (!overview) return;
    setBusyAction('engine');
    const snapshot = beginSnapshot();
    try {
      const next = overview.engine.running ? await api.stopEngine() : await api.startEngine();
      snapshot.overview(next);
      showToast('ok', next.engine.running ? '自动化交易引擎已启动' : '自动化交易引擎已停止');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : '操作引擎失败');
    } finally {
      setBusyAction(null);
    }
  };

  const handleRefreshChain = async () => {
    setBusyAction('refresh');
    const snapshot = beginSnapshot();
    try {
      const res = await api.refreshWallets();
      snapshot.overview(res.overview);
      snapshot.wallets(res.wallets);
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
        `代币补给完成：共补给 ${res.fundedCount} 个钱包（${res.txHashes.length} 笔转账）`
      );
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : '代币补给失败');
    } finally {
      setBusyAction(null);
    }
  };

  const handleLockPrice = async () => {
    if (busyAction !== null) return;
    setBusyAction('lockPrice');
    const snapshot = beginSnapshot();
    try {
      const res = await api.lockPoolPrice();
      snapshot.config(res.config);
      setConfigEdits((previous) => {
        const next = { ...previous };
        delete next.priceAnchorEnabled;
        delete next.referencePriceAInB;
        return next;
      });
      showToast('ok', `已锁定当前池价 ${res.priceAInB} 作为参考基准价`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : '锁定价格失败');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDetectTax = async () => {
    if (busyAction !== null) return;
    setBusyAction('detectTax');
    try {
      const res = await api.detectPoolTaxes();
      for (const key of [
        'tokenABuyTaxBps',
        'tokenASellTaxBps',
        'tokenBBuyTaxBps',
        'tokenBSellTaxBps',
      ] as const) {
        const value = res[key];
        if (value !== null) changeConfig(key, String(value));
      }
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
      reloadCached();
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
      reloadCached();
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
      reloadCached();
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
    strategy: '动态平衡、自动买入与自动卖出的专属参数',
    general: '运行模式、下单参数、税率、风控与钱包补给',
    env: '当前实例的 RPC 节点、Router 与代币合约参数',
    activity: '查看近期成交与运行日志',
  };
  const configPanelProps = configSection &&
    overview &&
    draftConfig && {
      form: { draft: draftConfig, errors: configErrors, onChange: changeConfig },
      pool: overview.pool,
      dirty: configSection === 'strategy' ? strategyDirty : generalDirty,
      saving: busyAction === 'save',
      busy: busyAction !== null,
      onSave: handleSaveConfig,
      onReset: () => handleResetDraft(configSection),
    };

  return (
    <Workspace
      page={page}
      connection={!overview && connection === 'reconnecting' ? 'offline' : connection}
      chainId={overview?.env.chainId}
      router={overview?.env.routerAddress}
      strategyDirty={strategyDirty}
      generalDirty={generalDirty}
      envDirty={envDirty}
      instanceControls={instanceControls}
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
            <>
              <Pill tone="green">{STRATEGY_LABEL[overview.config.strategyMode]}</Pill>
              <Pill tone={overview.config.dryRun ? 'neutral' : 'amber'}>
                {overview.config.dryRun ? 'Dry-Run 模拟' : '实盘上链'}
              </Pill>
            </>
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

      {(errors.overview || (page === 'wallets' && errors.wallets) ||
        (page === 'activity' && (errors.trades || errors.logs))) && (
        <div className="inline-notice error" role="alert">
          <AlertTriangle size={16} />
          <span>{errors.overview ?? (page === 'wallets' ? errors.wallets : errors.trades ?? errors.logs)}</span>
          <button type="button" onClick={retry}>重试</button>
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
            <div style={{ marginTop: 8, display: 'flex', gap: 12 }}>
              <a className="text-link" href="#env">
                前往环境配置
              </a>
              <a className="text-link" href="#wallets">
                前往导入钱包
              </a>
            </div>
          </div>
        </div>
      )}

      {engine?.lastError && (
        <div className="inline-notice error" role="alert">
          <AlertTriangle size={16} />
          <span>最近引擎异常 · {engine.lastError}</span>
        </div>
      )}

      {page === 'overview' && <Overview overview={overview} trades={trades ?? []} />}

      {!overview && (configSection || page === 'wallets' || page === 'env') && (
        <div className="panel">
          <EmptyState
            icon={Unplug}
            title={connection === 'reconnecting' ? '正在重连后端服务' : '正在读取工作台数据'}
          />
        </div>
      )}

      {configPanelProps &&
        (configSection === 'strategy' ? (
          <ConfigPanel
            {...configPanelProps}
            locking={busyAction === 'lockPrice'}
            onLockPrice={handleLockPrice}
          />
        ) : (
          <GeneralConfigPanel
            {...configPanelProps}
            detectingTax={busyAction === 'detectTax'}
            funderConfigured={overview?.env.funderConfigured ?? false}
            onDetectTax={handleDetectTax}
          />
        ))}

      {page === 'wallets' && overview && (
        <WalletsTable
          wallets={wallets ?? []}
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

      {page === 'env' && overview && draftEnv && (
        <EnvPanel
          env={overview.env}
          pool={overview.pool}
          draft={draftEnv}
          dirty={envDirty}
          saving={busyAction === 'saveEnv'}
          engineRunning={overview.engine.running}
          onChange={setDraftEnv}
          onSave={handleSaveEnv}
          onDiscardDraft={() => setDraftEnv(null)}
          onReset={handleResetEnv}
        />
      )}

      {page === 'activity' && <TradesAndLogs trades={trades ?? []} logs={logs ?? []} />}
    </Workspace>
  );
}

export default App;
