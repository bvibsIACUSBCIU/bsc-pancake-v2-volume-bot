import React from 'react';
import { Lock, Save, RotateCcw, SearchCheck } from 'lucide-react';
import type { PoolSnapshot, TradingConfig } from '../types';

interface ConfigPanelProps {
  draft: TradingConfig;
  dirty: boolean;
  saving: boolean;
  detectingTax: boolean;
  funderConfigured: boolean;
  pool: PoolSnapshot | null;
  onChange: (next: TradingConfig) => void;
  onSave: () => void;
  onReset: () => void;
  onLockPrice: () => void;
  onDetectTax: () => void;
}

export const ConfigPanel: React.FC<ConfigPanelProps> = ({
  draft,
  dirty,
  saving,
  detectingTax,
  funderConfigured,
  pool,
  onChange,
  onSave,
  onReset,
  onLockPrice,
  onDetectTax,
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
            修改并保存后立即生效；含买卖税代币（如 1%）请确保开启“兼容转账税路由”并填好对应税率。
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
                onChange={(e) =>
                  setField('volumeQuote', e.target.value as TradingConfig['volumeQuote'])
                }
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

          {/* 周期内 A 买入卖出动态平衡 */}
          <div className="grid grid-cols-1 gap-3 rounded-lg border border-slate-800 bg-slate-900/60 p-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs text-slate-400">
                动态平衡时间周期 (分钟)
              </label>
              <input
                type="number"
                min={1}
                max={1440}
                value={draft.balanceWindowMinutes}
                onChange={(e) => setField('balanceWindowMinutes', Number(e.target.value))}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm tabular-nums text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
              <p className="mt-1 text-[11px] text-slate-500">
                在该窗口内使 {symA} 买入量与卖出量动态近似相等
              </p>
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-400">
                窗口平衡纠偏强度 ({draft.windowBalanceStrengthPct}%)
              </label>
              <input
                type="number"
                min={0}
                max={100}
                value={draft.windowBalanceStrengthPct}
                onChange={(e) => setField('windowBalanceStrengthPct', Number(e.target.value))}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm tabular-nums text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
              <p className="mt-1 text-[11px] text-slate-500">
                越高则越强力拉平周期内净买卖差，同时保持有买有卖
              </p>
            </div>
          </div>
        </section>

        {/* 分组2：单笔金额与执行频率 */}
        <section className="space-y-4 rounded-lg border border-slate-800/80 bg-slate-950/50 p-4">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            2. 单笔金额、频率与代币税率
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

          <div className="space-y-3 rounded-lg border border-slate-800 bg-slate-900/60 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={draft.useFeeOnTransferRouter}
                  onChange={(e) => setField('useFeeOnTransferRouter', e.target.checked)}
                  className="h-4 w-4 accent-emerald-500"
                />
                <span className="text-xs font-medium text-slate-200">
                  启用兼容转账税路由 (SupportingFeeOnTransfer)
                </span>
              </label>
              <button
                type="button"
                disabled={detectingTax || !pool}
                onClick={onDetectTax}
                className="inline-flex items-center gap-1 rounded-md border border-sky-500/40 bg-sky-500/15 px-2.5 py-1 text-[11px] font-medium text-sky-200 hover:bg-sky-500/25 disabled:opacity-40"
              >
                <SearchCheck className="h-3.5 w-3.5" />
                {detectingTax ? '探测中...' : '自动探测税率'}
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">
                  {symA} 买税 ({(draft.tokenABuyTaxBps / 100).toFixed(2)}%)
                </label>
                <input
                  type="number"
                  min={0}
                  max={3000}
                  value={draft.tokenABuyTaxBps}
                  onChange={(e) => setField('tokenABuyTaxBps', Number(e.target.value))}
                  className="w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs tabular-nums text-slate-100 focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">
                  {symA} 卖税 ({(draft.tokenASellTaxBps / 100).toFixed(2)}%)
                </label>
                <input
                  type="number"
                  min={0}
                  max={3000}
                  value={draft.tokenASellTaxBps}
                  onChange={(e) => setField('tokenASellTaxBps', Number(e.target.value))}
                  className="w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs tabular-nums text-slate-100 focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">
                  {symB} 买税 ({(draft.tokenBBuyTaxBps / 100).toFixed(2)}%)
                </label>
                <input
                  type="number"
                  min={0}
                  max={3000}
                  value={draft.tokenBBuyTaxBps}
                  onChange={(e) => setField('tokenBBuyTaxBps', Number(e.target.value))}
                  className="w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs tabular-nums text-slate-100 focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">
                  {symB} 卖税 ({(draft.tokenBSellTaxBps / 100).toFixed(2)}%)
                </label>
                <input
                  type="number"
                  min={0}
                  max={3000}
                  value={draft.tokenBSellTaxBps}
                  onChange={(e) => setField('tokenBSellTaxBps', Number(e.target.value))}
                  className="w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs tabular-nums text-slate-100 focus:border-emerald-500 focus:outline-none"
                />
              </div>
            </div>
            <p className="text-[11px] text-slate-500">
              单位为 bps（100 bps = 1%）。系统将在计算最小成交量时自动扣除「买卖税 + 滑点」。
            </p>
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
                额外滑点容忍 (bps，当前 {(draft.maxSlippageBps / 100).toFixed(2)}%)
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

        {/* 分组4：三层自动平衡与补给策略 */}
        <section className="space-y-4 rounded-lg border border-slate-800/80 bg-slate-950/50 p-4">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            4. 池价锚定与主钱包自动补给
          </h3>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs text-slate-400">
                单钱包单边顺向偏好阈值 (%)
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
            <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center">
              <input
                type="text"
                placeholder="留空则在首次读取池子时自动锁定"
                value={draft.referencePriceAInB}
                onChange={(e) => setField('referencePriceAInB', e.target.value)}
                className="w-full min-w-0 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs tabular-nums text-slate-100 focus:border-emerald-500 focus:outline-none sm:flex-1"
              />
              <button
                type="button"
                onClick={onLockPrice}
                disabled={!pool}
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-700 disabled:opacity-40"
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
                  {funderConfigured ? '已配置补给主钱包' : '请先在钱包页面配置主钱包'}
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
                    : '请先配置补给主钱包'}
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
                <label className="mb-1 block text-xs text-slate-400">{symA} 触发补给下限</label>
                <input
                  type="text"
                  disabled={!funderConfigured}
                  value={draft.autoFundMinTokenA}
                  onChange={(e) => setField('autoFundMinTokenA', e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs tabular-nums text-slate-100 focus:border-emerald-500 focus:outline-none disabled:opacity-40"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-400">{symA} 补给目标余额</label>
                <input
                  type="text"
                  disabled={!funderConfigured}
                  value={draft.autoFundTargetTokenA}
                  onChange={(e) => setField('autoFundTargetTokenA', e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs tabular-nums text-slate-100 focus:border-emerald-500 focus:outline-none disabled:opacity-40"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-400">{symB} 触发补给下限</label>
                <input
                  type="text"
                  disabled={!funderConfigured}
                  value={draft.autoFundMinTokenB}
                  onChange={(e) => setField('autoFundMinTokenB', e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs tabular-nums text-slate-100 focus:border-emerald-500 focus:outline-none disabled:opacity-40"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-400">{symB} 补给目标余额</label>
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
