import { CircleGauge, Fuel, Percent, SearchCheck, ShieldCheck } from 'lucide-react';
import type { PoolSnapshot, VolumeQuote } from '../types';
import {
  ConfigCard,
  ConfigInput,
  ConfigPage,
  ConfigToggle,
  type ConfigEditor,
  type ConfigPanelActions,
} from './ConfigControls';

export function GeneralConfigPanel({
  form,
  pool,
  funderConfigured,
  detectingTax,
  onDetectTax,
  ...actions
}: ConfigPanelActions & {
  form: ConfigEditor;
  pool: PoolSnapshot | null;
  funderConfigured: boolean;
  detectingTax: boolean;
  onDetectTax: () => void;
}) {
  const { draft, onChange } = form;
  const symA = pool?.tokenA.symbol || 'Token A';
  const symB = pool?.tokenB.symbol || 'Token B';
  const quote = draft.volumeQuote === 'TOKEN_A' ? symA : symB;

  return (
    <ConfigPage
      {...actions}
      title="所有策略共用的参数"
      description="这里的设置会应用于三种交易策略。"
      related={{ href: '#strategy', label: '策略配置' }}
      invalid={Object.keys(form.errors).length > 0}
    >
      <div className="config-sections">
        <ConfigCard title="运行与下单" icon={CircleGauge}>
          <ConfigToggle
            form={form}
            name="dryRun"
            label="Dry-Run 模拟模式"
            hint="开启后仅询价和模拟成交，不发起链上交易。"
          />
          <div className="config-input-grid">
            <div className="form-field">
              <label htmlFor="volumeQuote">成交量统计口径</label>
              <select
                id="volumeQuote"
                value={draft.volumeQuote}
                onChange={(e) => onChange('volumeQuote', e.target.value as VolumeQuote)}
              >
                <option value="TOKEN_B">
                  {symB}
                  {pool ? ' (Token B)' : ''}
                </option>
                <option value="TOKEN_A">
                  {symA}
                  {pool ? ' (Token A)' : ''}
                </option>
              </select>
            </div>
            <ConfigInput form={form} name="dailyMaxTrades" label="每日最大笔数" unit="笔" />
            <ConfigInput form={form} name="minTradeAmount" label="单笔最小金额" unit={quote} />
            <ConfigInput form={form} name="maxTradeAmount" label="单笔最大金额" unit={quote} />
            <ConfigInput form={form} name="minIntervalSec" label="最小下单间隔" unit="秒" />
            <ConfigInput form={form} name="maxIntervalSec" label="最大下单间隔" unit="秒" />
          </div>
        </ConfigCard>
        <ConfigCard title="风控与授权" icon={ShieldCheck}>
          <div className="config-input-grid">
            <ConfigInput form={form} name="maxSlippageBps" label="额外滑点容忍" unit="bps" />
            <ConfigInput form={form} name="maxPoolImpactBps" label="单笔最大池子冲击" unit="bps" />
            <ConfigInput form={form} name="maxGasPriceGwei" label="Gas 价格上限" unit="Gwei" />
            <ConfigInput form={form} name="minWalletGasBnb" label="单钱包最低保留余额" unit="BNB" />
          </div>
          <ConfigToggle
            form={form}
            name="autoApproveOnStart"
            label="实盘启动时自动授权"
            hint="检查交易钱包并补齐 Router 授权。"
          />
        </ConfigCard>
        <ConfigCard title="代币交易税" icon={Percent}>
          <ConfigToggle form={form} name="useFeeOnTransferRouter" label="启用兼容转账税路由" />
          <div className="config-input-grid">
            <ConfigInput form={form} name="tokenABuyTaxBps" label={symA + ' 买税'} unit="bps" />
            <ConfigInput form={form} name="tokenASellTaxBps" label={symA + ' 卖税'} unit="bps" />
            <ConfigInput form={form} name="tokenBBuyTaxBps" label={symB + ' 买税'} unit="bps" />
            <ConfigInput form={form} name="tokenBSellTaxBps" label={symB + ' 卖税'} unit="bps" />
          </div>
          <div className="config-card-actions">
            <p>100 bps = 1%。探测结果需保存后生效。</p>
            <button
              type="button"
              className="button secondary"
              disabled={!pool || actions.busy}
              onClick={onDetectTax}
            >
              <SearchCheck size={14} />
              {detectingTax ? '探测中…' : '自动探测税率'}
            </button>
          </div>
        </ConfigCard>
        <ConfigCard title="主钱包自动补给" icon={Fuel}>
          {!funderConfigured && (
            <p className="config-funder-note">
              请先在{' '}
              <a className="text-link" href="#wallets">
                钱包资产
              </a>{' '}
              中配置补给主钱包。
            </p>
          )}
          <ConfigToggle
            form={form}
            name="autoFundEnabled"
            label="自动补给低 Gas 钱包"
            disabled={!funderConfigured}
          />
          <div className="config-input-grid">
            <ConfigInput
              form={form}
              name="autoFundGasTargetBnb"
              label="补给目标 Gas"
              unit="BNB"
              disabled={!funderConfigured}
            />
          </div>
          <ConfigToggle
            form={form}
            name="autoFundTokensEnabled"
            label="自动补给 A / B 代币"
            disabled={!funderConfigured}
          />
          <div className="config-input-grid">
            <ConfigInput
              form={form}
              name="autoFundMinTokenA"
              label={symA + ' 触发补给下限'}
              disabled={!funderConfigured}
            />
            <ConfigInput
              form={form}
              name="autoFundTargetTokenA"
              label={symA + ' 补给目标余额'}
              disabled={!funderConfigured}
            />
            <ConfigInput
              form={form}
              name="autoFundMinTokenB"
              label={symB + ' 触发补给下限'}
              disabled={!funderConfigured}
            />
            <ConfigInput
              form={form}
              name="autoFundTargetTokenB"
              label={symB + ' 补给目标余额'}
              disabled={!funderConfigured}
            />
          </div>
        </ConfigCard>
      </div>
    </ConfigPage>
  );
}
