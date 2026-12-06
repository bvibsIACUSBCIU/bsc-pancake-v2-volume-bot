import React from 'react';
import { RotateCcw, Save, Server, ArrowRight } from 'lucide-react';
import type { EnvEditableConfig, OverviewResponse } from '../types';

interface EnvPanelProps {
  env: OverviewResponse['env'];
  pool: OverviewResponse['pool'];
  draft: EnvEditableConfig;
  dirty: boolean;
  saving: boolean;
  engineRunning: boolean;
  onChange: (next: EnvEditableConfig) => void;
  onSave: () => void;
  onDiscardDraft: () => void;
  onReset: () => void;
}

const OFFICIAL_PANCAKE_V2_ROUTER = '0x10ED43C718714eb63d5aA57B78B54704E256024E';

export const EnvPanel: React.FC<EnvPanelProps> = ({
  env,
  pool,
  draft,
  dirty,
  saving,
  engineRunning,
  onChange,
  onSave,
  onDiscardDraft,
  onReset,
}) => {
  const defaultSource = '实例默认值';
  const setField = <K extends keyof EnvEditableConfig>(key: K, value: EnvEditableConfig[K]) => {
    onChange({ ...draft, [key]: value });
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold text-slate-100">
                链上节点与合约环境配置
              </h2>
              <span
                className={`rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                  env.overridesActive
                    ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                    : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                }`}
              >
                {env.overridesActive ? '已保存实例配置' : `使用${defaultSource}`}
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              保存后立即生效。节点和代币合约地址保存在服务端，下次启动会自动加载。
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {env.overridesActive && (
              <button
                type="button"
                disabled={saving || engineRunning}
                onClick={onReset}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-700 disabled:opacity-40"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                恢复{defaultSource}
              </button>
            )}
            {dirty && (
              <button
                type="button"
                disabled={saving}
                onClick={onDiscardDraft}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-700"
              >
                撤销编辑
              </button>
            )}
            <button
              type="button"
              disabled={saving || engineRunning || (!dirty && !env.overridesActive && env.configured)}
              onClick={onSave}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Save className="h-3.5 w-3.5" />
              {saving ? '保存并热重载中...' : '保存并热重载'}
            </button>
          </div>
        </div>

        {engineRunning && (
          <div className="mb-4 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200">
            交易引擎正在运行中。如需更改 RPC 节点、Router 或代币合约地址，请先点击右上角“停止交易引擎”。
          </div>
        )}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* RPC 与链配置 */}
          <section className="space-y-4 rounded-lg border border-slate-800/80 bg-slate-950/50 p-4">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
              <Server className="h-3.5 w-3.5" />
              1. RPC 节点与网络参数
            </div>

            <div>
              <label htmlFor="env-rpc-url" className="mb-1 block text-xs text-slate-400">
                主 RPC 节点地址 (BSC_RPC_URL)
              </label>
              <input
                id="env-rpc-url"
                type="text"
                disabled={engineRunning}
                value={draft.rpcUrl}
                onChange={(e) => setField('rpcUrl', e.target.value)}
                placeholder="https://bsc-dataseed.binance.org/"
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none disabled:opacity-50"
              />
              <p className="mt-1 text-[11px] text-slate-500">
                {defaultSource}：{env.envDefaults.rpcUrl || '未配置'}
              </p>
            </div>

            <div>
              <label htmlFor="env-fallback-rpc" className="mb-1 block text-xs text-slate-400">
                备用 RPC 节点列表 (BSC_RPC_FALLBACK_URL，多个用英文逗号分隔)
              </label>
              <input
                id="env-fallback-rpc"
                type="text"
                disabled={engineRunning}
                value={draft.fallbackRpcUrl}
                onChange={(e) => setField('fallbackRpcUrl', e.target.value)}
                placeholder="https://bsc-rpc.publicnode.com, https://bsc.drpc.org"
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none disabled:opacity-50"
              />
              <p className="mt-1 text-[11px] text-slate-500">
                {defaultSource}：{env.envDefaults.fallbackRpcUrl || '留空（使用内置备用节点）'}
              </p>
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="text-xs text-slate-400">Chain ID</label>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={engineRunning}
                    onClick={() => setField('chainId', 56)}
                    className="rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-[11px] text-slate-300 hover:bg-slate-700 disabled:opacity-40"
                  >
                    BSC 主网 (56)
                  </button>
                  <button
                    type="button"
                    disabled={engineRunning}
                    onClick={() => setField('chainId', 97)}
                    className="rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-[11px] text-slate-300 hover:bg-slate-700 disabled:opacity-40"
                  >
                    BSC 测试网 (97)
                  </button>
                </div>
              </div>
              <input
                type="number"
                min={1}
                disabled={engineRunning}
                value={draft.chainId}
                onChange={(e) => setField('chainId', Number(e.target.value))}
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm tabular-nums text-slate-100 focus:border-emerald-500 focus:outline-none disabled:opacity-50"
              />
            </div>
          </section>

          {/* 合约地址配置 */}
          <section className="space-y-4 rounded-lg border border-slate-800/80 bg-slate-950/50 p-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              2. V2 Router、代币与池子合约地址
            </h3>

            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="text-xs text-slate-400">V2 Router 地址 (PANCAKE_V2_ROUTER)</label>
                <button
                  type="button"
                  disabled={engineRunning}
                  onClick={() => setField('routerAddress', OFFICIAL_PANCAKE_V2_ROUTER)}
                  className="rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-[11px] text-slate-300 hover:bg-slate-700 disabled:opacity-40"
                >
                  填入 Pancake 官方 Router
                </button>
              </div>
              <input
                type="text"
                disabled={engineRunning}
                value={draft.routerAddress}
                onChange={(e) => setField('routerAddress', e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none disabled:opacity-50"
              />
              <p className="mt-1 text-[11px] text-slate-500">
                {defaultSource}：{env.envDefaults.routerAddress}
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="env-token-a" className="mb-1 block text-xs text-slate-400">
                  Token A 地址 {pool ? `(${pool.tokenA.symbol})` : ''}
                </label>
                <input
                  id="env-token-a"
                  type="text"
                  disabled={engineRunning}
                  value={draft.tokenAAddress}
                  onChange={(e) => setField('tokenAAddress', e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none disabled:opacity-50"
                />
              </div>
              <div>
                <label htmlFor="env-token-b" className="mb-1 block text-xs text-slate-400">
                  Token B 地址 {pool ? `(${pool.tokenB.symbol})` : ''}
                </label>
                <input
                  id="env-token-b"
                  type="text"
                  disabled={engineRunning}
                  value={draft.tokenBAddress}
                  onChange={(e) => setField('tokenBAddress', e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none disabled:opacity-50"
                />
              </div>
            </div>

            <div>
              <label htmlFor="env-pair-address" className="mb-1 block text-xs text-slate-400">
                V2 Pair 池子地址 (PAIR_ADDRESS，选填)
              </label>
              <input
                id="env-pair-address"
                type="text"
                disabled={engineRunning}
                value={draft.pairAddress}
                onChange={(e) => setField('pairAddress', e.target.value)}
                placeholder="留空则自动通过 Router -> Factory.getPair 查询"
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none disabled:opacity-50"
              />
              <p className="mt-1 text-[11px] text-slate-500">
                当前生效 Pair：{pool?.pairAddress || env.pairAddress || '自动推导'}
              </p>
            </div>
          </section>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-800 bg-slate-950/60 px-4 py-3 text-xs text-slate-400">
          <span>
            在“钱包资产”页面导入当前实例的交易钱包和主钱包。
          </span>
          <a
            href="#wallets"
            className="inline-flex items-center gap-1 font-medium text-emerald-400 hover:underline"
          >
            前往管理钱包 ({env.walletCount} 个)
            <ArrowRight className="h-3.5 w-3.5" />
          </a>
        </div>
      </div>
    </div>
  );
};
