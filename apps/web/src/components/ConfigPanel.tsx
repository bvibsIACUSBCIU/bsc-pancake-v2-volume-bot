import { ArrowLeftRight, Crosshair, Lock, Timer, TrendingDown, TrendingUp } from 'lucide-react';
import type { PoolSnapshot, StrategyMode } from '../types';
import { numberText } from '../lib/format';
import {
  ConfigCard,
  ConfigInput,
  ConfigPage,
  ConfigToggle,
  type ConfigEditor,
  type ConfigPanelActions,
} from './ConfigControls';

const strategies = [
  {
    mode: 'DYNAMIC_BALANCE',
    title: '动态平衡交易策略',
    detail: '在设定窗口内平衡买入与卖出量。',
    icon: ArrowLeftRight,
  },
  {
    mode: 'AUTO_BUY',
    title: '自动买入策略',
    detail: '持续买入，达到目标价或执行时间后停止。',
    icon: TrendingUp,
  },
  {
    mode: 'AUTO_SELL',
    title: '自动卖出策略',
    detail: '持续卖出，降至目标价或达到执行时间后停止。',
    icon: TrendingDown,
  },
] as const satisfies ReadonlyArray<{
  mode: StrategyMode;
  title: string;
  detail: string;
  icon: typeof ArrowLeftRight;
}>;

export function ConfigPanel({
  form,
  pool,
  locking,
  onLockPrice,
  ...actions
}: ConfigPanelActions & {
  form: ConfigEditor;
  pool: PoolSnapshot | null;
  locking: boolean;
  onLockPrice: () => void;
}) {
  const { draft, onChange } = form;
  const symA = pool?.tokenA.symbol || 'Token A';
  const symB = pool?.tokenB.symbol || 'Token B';
  const quote = draft.volumeQuote === 'TOKEN_A' ? symA : symB;
  const priceUnit = symB + ' / ' + symA;
  const currentPrice = Number(pool?.priceAInB);
  const validPrice = Number.isFinite(currentPrice) && currentPrice > 0;
  const dynamic = draft.strategyMode === 'DYNAMIC_BALANCE';
  const buying = draft.strategyMode === 'AUTO_BUY';

  return (
    <ConfigPage
      {...actions}
      title="交易策略"
      description="本页保存策略模式与专属参数。"
      related={{ href: '#general', label: '通用配置' }}
      invalid={Object.keys(form.errors).length > 0}
    >
      <div
        className="config-strategy-options"
        role="radiogroup"
        aria-labelledby="strategy-mode-title"
      >
        <h3 id="strategy-mode-title">选择交易策略</h3>
        <div className="config-strategy-grid">
          {strategies.map(({ mode, title, detail, icon: Icon }) => (
            <label key={mode} className="strategy-option">
              <span className="strategy-option-title">
                <Icon size={17} />
                <strong id={mode + '-label'}>{title}</strong>
                <input
                  type="radio"
                  className="strategy-radio"
                  name="strategyMode"
                  value={mode}
                  checked={draft.strategyMode === mode}
                  aria-labelledby={mode + '-label'}
                  aria-describedby={mode + '-detail'}
                  onChange={() => onChange('strategyMode', mode)}
                />
              </span>
              <small id={mode + '-detail'}>{detail}</small>
            </label>
          ))}
        </div>
      </div>

      {dynamic ? (
        <div className="config-sections">
          <ConfigCard title="每日目标与窗口平衡" icon={Timer}>
            <div className="config-input-grid">
              <ConfigInput
                form={form}
                name="dailyTargetVolume"
                label="每日目标交易量"
                unit={quote}
              />
              <ConfigInput
                form={form}
                name="balanceWindowMinutes"
                label="动态平衡时间周期"
                unit="分钟"
              />
              <ConfigInput
                form={form}
                name="windowBalanceStrengthPct"
                label="窗口平衡纠偏强度"
                unit="%"
                hint="数值越高，对窗口内净买卖差的纠偏越强。"
              />
              <ConfigInput
                form={form}
                name="walletRebalanceThresholdPct"
                label="单钱包单边顺向偏好阈值"
                unit="%"
              />
            </div>
          </ConfigCard>
          <ConfigCard title="池价锚定" icon={Crosshair}>
            <ConfigToggle form={form} name="priceAnchorEnabled" label="启用池价锚定回归" />
            <div className="config-input-grid">
              <ConfigInput
                form={form}
                name="referencePriceAInB"
                label="参考基准价"
                unit={priceUnit}
                placeholder="留空自动锁定"
              />
              <ConfigInput
                form={form}
                name="maxPriceDeviationPct"
                label="池价偏离回归阈值"
                unit="%"
              />
            </div>
            <div className="config-card-actions">
              <p>锁价后立即启用锚定并更新参考价。</p>
              <button
                className="button secondary"
                type="button"
                disabled={!pool || actions.busy}
                onClick={onLockPrice}
              >
                <Lock size={14} />
                {locking ? '锁定中…' : '锁定当前池价'}
              </button>
            </div>
          </ConfigCard>
        </div>
      ) : (
        <div className="config-sections">
          <ConfigCard title="目标价格" icon={Crosshair}>
            <ConfigInput
              form={form}
              name="targetPriceAInB"
              label="目标价格"
              unit={priceUnit}
              hint={
                buying
                  ? '池价达到或高于目标价时停止。留空或填 0 则不设目标价。'
                  : '池价达到或低于目标价时停止。留空或填 0 则不设目标价。'
              }
            />
            {validPrice && (
              <div className="config-presets" role="group" aria-label="目标价格快捷填入">
                {[0, 5, 10].map((step) => {
                  const offset = buying ? step : -step;
                  return (
                    <button
                      type="button"
                      className="button secondary"
                      key={step}
                      onClick={() =>
                        onChange('targetPriceAInB', (currentPrice * (1 + offset / 100)).toFixed(6))
                      }
                    >
                      {step === 0
                        ? '当前价 ' + numberText(currentPrice, 6)
                        : (buying ? '+' : '-') + step + '%'}
                    </button>
                  );
                })}
              </div>
            )}
          </ConfigCard>
          <ConfigCard title="执行时间" icon={Timer}>
            <ConfigInput
              form={form}
              name="strategyDurationMinutes"
              label="指定执行时间"
              unit="分钟"
              hint="从启动当前策略开始计时。"
            />
            <div className="config-presets" role="group" aria-label="执行时间快捷填入">
              {[15, 30, 60, 120].map((minutes) => (
                <button
                  className="button secondary"
                  type="button"
                  key={minutes}
                  onClick={() => onChange('strategyDurationMinutes', String(minutes))}
                >
                  {minutes} 分钟
                </button>
              ))}
            </div>
          </ConfigCard>
        </div>
      )}
    </ConfigPage>
  );
}
