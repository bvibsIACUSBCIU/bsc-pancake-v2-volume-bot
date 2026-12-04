import React from 'react';
import { Lock, Save, RotateCcw } from 'lucide-react';
import type { PoolSnapshot, TradingConfig } from '../types';

interface ConfigPanelProps {
  draft: TradingConfig;
  dirty: boolean;
  saving: boolean;
  funderConfigured: boolean;
  pool: PoolSnapshot | null;
  onChange: (next: TradingConfig) => void;
  onSave: () => void;
  onReset: () => void;
  onLockPrice: () => void;
}

export const ConfigPanel: React.FC<ConfigPanelProps> = ({
  draft,
  dirty,
  saving,
  funderConfigured,
  pool,
  onChange,
  onSave,
  onReset,
  onLockPrice,
}) => {
  const symA = pool?.tokenA.symbol || 'Token A';
  const symB = pool?.tokenB.symbol || 'Token B';

  const setField = <K extends keyof TradingConfig>(key: K, value: TradingConfig[K]) => {
    onChange({ ...draft, [key]: value });
  };

  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
        <div>
          <h2 className="text-base font-semibold text-slate-100">交易与自动平衡策略参数</h2>
          <p className="mt-0.5 text-xs text-slate-400">
            修改并保存后将立即应用到下一笔交易；首次验证建议保持 Dry-Run 模拟模式开启。
          </p>
        </div>
        <div className="flex items-center gap-2">
          {dirty && (
            <button
              type="button"
              onClick={onReset}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-700"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              撤销修改
            </button>
          )}
          <button
            type="button"
            disabled={saving || !dirty}
            onClick={onSave}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? '保存中...' : '保存配置'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* 分组1：运行模式与每日目标 */}
        <section className="space-y-4 rounded-lg border border-slate-800/80 bg-slate-950/50 p-4">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            1. 运行模式与每日目标
          </h3>

          <label className="flex cursor-pointer items-center justify-between rounded-lg border border-slate-800 bg-slate-900/70 px-3 py-2.5">
            <div>
              <div className="text-sm font-medium text-slate-200">Dry-Run 模拟模式</div>
              <div className="text-xs text-slate-400">
                仅从链上询价并模拟记录成交，不发送真实交易也不消耗 Gas
              </div>
            </div>
            <input
              type="checkbox"
              checked={draft.dryRun}
              onChange={(e) => setField('dryRun', e.target.checked)}
              className="h-4 w-4 accent-emerald-500"
            />
          </label>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs text-slate-400">成交量统计口径</label>
              <select
                value={draft.volumeQuote}
                onChange={(e) => setField('volumeQuote', e.target.value as TradingConfig['volumeQuote'])}
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
              >
                <option value="TOKEN_B">{symB} (Token B)</option>
                <option value="TOKEN_A">{symA} (Token A)</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-400">每日目标交易量</label>
              <input
                type="text"
                value={draft.dailyTargetVolume}
                onChange={(e) => setField('dailyTargetVolume', e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm tabular-nums text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-400">每日最大笔数</label>
              <input
                type="number"
                min={1}
                value={draft.dailyMaxTrades}
                onChange={(e) => setField('dailyMaxTrades', Number(e.target.value))}
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm tabular-nums text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>
          </div>
        </section>

        {/* 分组2：单笔金额与执行频率 */}
        <section className="space-y-4 rounded-lg border border-slate-800/80 bg-slate-950/50 p-4">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            2. 单笔金额与执行频率
          </h3>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs text-slate-400">
                单笔最小金额 ({draft.volumeQuote === 'TOKEN_A' ? symA : symB})
              </label>
              <input
                type="text"
                value={draft.minTradeAmount}
                onChange={(e) => setField('minTradeAmount', e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm tabular-nums text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-400">
                单笔最大金额 ({draft.volumeQuote === 'TOKEN_A' ? symA : symB})
              </label>
              <input
                type="text"
                value={draft.maxTradeAmount}
                onChange={(e) => setField('maxTradeAmount', e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm tabular-nums text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-400">最小下单间隔 (秒)</label>
              <input
                type="number"
                min={2}
                value={draft.minIntervalSec}
                onChange={(e) => setField('minIntervalSec', Number(e.target.value))}
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm tabular-nums text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-400">最大下单间隔 (秒)</label>
              <input
                type="number"
                min={2}
                value={draft.maxIntervalSec}
                onChange={(e) => setField('maxIntervalSec', Number(e.target.value))}
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm tabular-nums text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>
          </div>
        </section>

        {/* 分组3：滑点、冲击与 Gas 风控 */}
        <section className="space-y-4 rounded-lg border border-slate-800/80 bg-slate-950/50 p-4">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            3. 滑点、冲击与 Gas 风控
          </h3>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs text-slate-400">
                最大滑点 (bps，当前 {(draft.maxSlippageBps / 100).toFixed(2)}%)
              </label>
              <input
                type="number"
                min={1}
                max={4900}
                value={draft.maxSlippageBps}
                onChange={(e) => setField('maxSlippageBps', Number(e.target.value))}
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm tabular-nums text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-400">
                单笔最大池子冲击 (bps，当前 {(draft.maxPoolImpactBps / 100).toFixed(2)}%)
              </label>
              <input
                type="number"
                min={1}
                max={5000}
                value={draft.maxPoolImpactBps}
                onChange={(e) => setField('maxPoolImpactBps', Number(e.target.value))}
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm tabular-nums text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-400">Gas Price 上限 (Gwei)</label>
              <input
                type="number"
                step="0.1"
                min={0.1}
                value={draft.maxGasPriceGwei}
                onChange={(e) => setField('maxGasPriceGwei', Number(e.target.value))}
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm tabular-nums text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-400">单钱包最低保留 BNB</label>
              <input
                type="text"
                value={draft.minWalletGasBnb}
                onChange={(e) => setField('minWalletGasBnb', e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm tabular-nums text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>
          </div>

          <label className="flex cursor-pointer items-center justify-between rounded-lg border border-slate-800 bg-slate-900/70 px-3 py-2">
            <span className="text-xs text-slate-300">实盘启动时自动检查并授权未授权钱包</span>
            <input
              type="checkbox"
              checked={draft.autoApproveOnStart}
              onChange={(e) => setField('autoApproveOnStart', e.target.checked)}
              className="h-4 w-4 accent-emerald-500"
            />
          </label>
        </section>

        {/* 分组4：三层自动平衡策略 */}
        <section className="space-y-4 rounded-lg border border-slate-800/80 bg-slate-950/50 p-4">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            4. 自动平衡策略
          </h3>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs text-slate-400">
                单钱包单边最低占比 (%)
              </label>
              <input
                type="number"
                min={0}
                max={49}
                value={draft.walletRebalanceThresholdPct}
                onChange={(e) => setField('walletRebalanceThresholdPct', Number(e.target.value))}
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm tabular-nums text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-400">
                池价偏离回归阈值 (%)
              </label>
              <input
                type="number"
                step="0.5"
                min={0.1}
                max={90}
                value={draft.maxPriceDeviationPct}
                onChange={(e) => setField('maxPriceDeviationPct', Number(e.target.value))}
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm tabular-nums text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="space-y-2 rounded-lg border border-slate-800 bg-slate-900/60 p-3">
            <label className="flex cursor-pointer items-center justify-between">
              <span className="text-xs font-medium text-slate-200">
                开启池子价格锚定回归（1 {symA} 对 {symB}）
              </span>
              <input
                type="checkbox"
                checked={draft.priceAnchorEnabled}
                onChange={(e) => setField('priceAnchorEnabled', e.target.checked)}
                className="h-4 w-4 accent-emerald-500"
              />
            </label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                placeholder="留空则在首次读取池子时自动锁定"
                value={draft.referencePriceAInB}
                onChange={(e) => setField('referencePriceAInB', e.target.value)}
                className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs tabular-nums text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={onLockPrice}
                disabled={!pool}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-700 disabled:opacity-40"
              >
                <Lock className="h-3 w-3" />
                锁定当前池价
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="flex cursor-pointer items-center justify-between rounded-lg border border-slate-800 bg-slate-900/60 px-3 py-2">
              <div>
                <div className="text-xs font-medium text-slate-200">自动补给低 Gas 钱包</div>
                <div className="text-[11px] text-slate-400">
                  {funderConfigured ? '已配置补给主钱包' : '未配置 FUNDER_PRIVATE_KEY'}
                </div>
              </div>
              <input
                type="checkbox"
                disabled={!funderConfigured}
                checked={draft.autoFundEnabled}
                onChange={(e) => setField('autoFundEnabled', e.target.checked)}
                className="h-4 w-4 accent-emerald-500 disabled:opacity-40"
              />
            </label>
            <div>
              <label className="mb-1 block text-xs text-slate-400">补给目标 Gas (BNB)</label>
              <input
                type="text"
                disabled={!funderConfigured}
                value={draft.autoFundGasTargetBnb}
                onChange={(e) => setField('autoFundGasTargetBnb', e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-sm tabular-nums text-slate-100 focus:border-emerald-500 focus:outline-none disabled:opacity-40"
              />
            </div>
          </div>

          <div className="space-y-3 rounded-lg border border-slate-800 bg-slate-900/60 p-3">
            <label className="flex cursor-pointer items-center justify-between">
              <div>
                <div className="text-xs font-medium text-slate-200">
                  自动补给 AB 代币给缺口钱包
                </div>
                <div className="text-[11px] text-slate-400">
                  {funderConfigured
                    ? '实盘轮询时自动检测并由补给主钱包转入缺失代币'
                    : '未配置 FUNDER_PRIVATE_KEY'}
                </div>
              </div>
              <input
                type="checkbox"
                disabled={!funderConfigured}
                checked={draft.autoFundTokensEnabled}
                onChange={(e) => setField('autoFundTokensEnabled', e.target.checked)}
                className="h-4 w-4 accent-emerald-500 disabled:opacity-40"
              />
            </label>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs text-slate-400">
                  {symA} 触发补给下限
                </label>
                <input
                  type="text"
                  disabled={!funderConfigured}
                  value={draft.autoFundMinTokenA}
                  onChange={(e) => setField('autoFundMinTokenA', e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs tabular-nums text-slate-100 focus:border-emerald-500 focus:outline-none disabled:opacity-40"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-400">
                  {symA} 补给目标余额
                </label>
                <input
                  type="text"
                  disabled={!funderConfigured}
                  value={draft.autoFundTargetTokenA}
                  onChange={(e) => setField('autoFundTargetTokenA', e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs tabular-nums text-slate-100 focus:border-emerald-500 focus:outline-none disabled:opacity-40"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-400">
                  {symB} 触发补给下限
                </label>
                <input
                  type="text"
                  disabled={!funderConfigured}
                  value={draft.autoFundMinTokenB}
                  onChange={(e) => setField('autoFundMinTokenB', e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs tabular-nums text-slate-100 focus:border-emerald-500 focus:outline-none disabled:opacity-40"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-400">
                  {symB} 补给目标余额
                </label>
                <input
                  type="text"
                  disabled={!funderConfigured}
                  value={draft.autoFundTargetTokenB}
                  onChange={(e) => setField('autoFundTargetTokenB', e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs tabular-nums text-slate-100 focus:border-emerald-500 focus:outline-none disabled:opacity-40"
                />
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
