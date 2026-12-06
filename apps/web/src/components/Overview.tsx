import {
  Activity,
  ArrowLeftRight,
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  CalendarCheck2,
  Coins,
  Cpu,
  Fuel,
  ListFilter,
  Repeat2,
  Wallet,
} from 'lucide-react';
import type { ReactNode } from 'react';
import type { OverviewResponse, TradeRecord } from '../types';
import { numberText, percent, timeText } from '../lib/format';
import { engineLabel, STRATEGY_LABEL } from '../lib/overview';
import { ActivityChart } from './ActivityChart';
import { CoinEngraving } from './CoinEngraving';
import { EmptyState, ExplorerLink, Pill } from './Shared';

function Metric({
  label,
  value,
  unit,
  icon,
  children,
}: {
  label: string;
  value: string;
  unit?: string;
  icon: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="panel metric">
      <div className="metric-label">
        <span className="metric-icon">{icon}</span>
        <h2>{label}</h2>
      </div>
      <div className="metric-value number" title={value}>
        {value}
        {unit && <small>{unit}</small>}
      </div>
      <div className="metric-foot">{children}</div>
    </section>
  );
}

function RecentTrades({ trades }: { trades: TradeRecord[] | null }) {
  return (
    <section className="panel recent-trades" aria-labelledby="recent-title">
      <div className="panel-heading">
        <h2 id="recent-title">近期交易</h2>
        <a className="text-link" href="#activity">
          查看全部 <ArrowRight size={14} />
        </a>
      </div>
      {trades?.length ? (
        <ul className="recent-list">
          {trades.slice(0, 4).map((t) => {
            const buy = t.side === 'BUY_A';
            return (
              <li key={t.id}>
                <span className={'direction-icon ' + (buy ? 'buy' : 'sell')}>
                  {buy ? <ArrowDownLeft size={17} /> : <ArrowUpRight size={17} />}
                </span>
                <div>
                  <strong>{buy ? '买入 ' + t.symbolOut : '卖出 ' + t.symbolIn}</strong>
                  <small>
                    钱包 #{t.walletIndex} · {t.dryRun ? '模拟' : '实盘'}
                  </small>
                </div>
                <div className="align-end">
                  <strong className="number">{numberText(buy ? t.amountOut : t.amountIn)}</strong>
                  <small>{timeText(t.timestamp)}</small>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <EmptyState
          icon={ListFilter}
          title={trades ? '暂无交易记录' : '等待交易记录'}
          detail={trades ? '新成交会实时出现在这里' : undefined}
        />
      )}
    </section>
  );
}

export function Overview({
  overview,
  trades,
}: {
  overview: OverviewResponse | null;
  trades: TradeRecord[] | null;
}) {
  const stats = overview?.dailyStats;
  const config = overview?.config;
  const pool = overview?.pool;
  const windowStats = overview?.windowStats;
  const symA = pool?.tokenA.symbol || 'Token A';
  const symB = pool?.tokenB.symbol || 'Token B';
  const quote = config?.volumeQuote === 'TOKEN_A' ? symA : symB;
  const volumePct = percent(Number(stats?.completedVolume), Number(config?.dailyTargetVolume));
  const tradePct = percent(stats?.completedTrades ?? 0, config?.dailyMaxTrades ?? 0);
  return (
    <div className="page-stack">
      <div className="overview-primary">
        <section className="volume-card" aria-labelledby="volume-title">
          <CoinEngraving />
          <div className="volume-content">
            <div className="volume-label">
              <span className="volume-icon">
                <Activity size={17} />
              </span>
              <h2 id="volume-title">今日交易量</h2>
            </div>
            <div className="volume-value number" title={stats?.completedVolume}>
              {numberText(stats?.completedVolume, 2, 2)}
              {config && <span>{quote}</span>}
            </div>
            <div className="volume-progress">
              <div className="progress-caption">
                <span>
                  每日目标 <b className="number">{numberText(config?.dailyTargetVolume, 4)}</b>
                </span>
                <span className="number">{config ? volumePct.toFixed(1) + '%' : '—'}</span>
              </div>
              <div
                className="progress-track"
                role="progressbar"
                aria-label="每日交易量目标完成率"
                aria-valuenow={config ? Math.round(volumePct) : undefined}
                aria-valuemax={100}
                aria-valuemin={0}
              >
                <i style={{ width: volumePct + '%' }} />
              </div>
            </div>
          </div>
        </section>
        <section className="panel engine-card" aria-labelledby="engine-title">
          <div className="panel-heading">
            <div className="icon-heading">
              <Cpu size={17} />
              <h2 id="engine-title">交易引擎</h2>
            </div>
            {config && (
              <Pill tone={config.dryRun ? 'neutral' : 'amber'}>
                {config.dryRun ? 'Dry-Run 模拟' : '实盘上链'}
              </Pill>
            )}
          </div>
          <strong className="engine-value">
            <i className={'status-dot ' + (overview?.engine.running ? 'green' : '')} />
            {engineLabel(overview?.engine)}
          </strong>
          <dl className="engine-details">
            <div>
              <dt>
                <Repeat2 size={14} />
                当前策略
              </dt>
              <dd>{config ? STRATEGY_LABEL[config.strategyMode] : '—'}</dd>
            </div>
            <div>
              <dt>
                <CalendarCheck2 size={14} />
                {config && config.strategyMode !== 'DYNAMIC_BALANCE' && overview?.engine.strategyEndsAt
                  ? '策略截止'
                  : '下次执行'}
              </dt>
              <dd className="number">
                {config && config.strategyMode !== 'DYNAMIC_BALANCE' && overview?.engine.strategyEndsAt
                  ? timeText(overview.engine.strategyEndsAt)
                  : timeText(overview?.engine.nextRunAt)}
              </dd>
            </div>
            <div>
              <dt>
                <Wallet size={14} />
                已加载钱包
              </dt>
              <dd>
                {overview ? (
                  <>
                    <b className="number">{overview.env.walletCount}</b> 个
                  </>
                ) : (
                  '—'
                )}
              </dd>
            </div>
            {config && config.strategyMode !== 'DYNAMIC_BALANCE' && (
              <div>
                <dt>
                  <Coins size={14} />
                  目标价格
                </dt>
                <dd className="number">
                  {Number(config.targetPriceAInB) > 0
                    ? `${config.targetPriceAInB} ${symB}`
                    : `${config.strategyDurationMinutes} 分钟限时`}
                </dd>
              </div>
            )}
          </dl>
        </section>
      </div>
      <div className="metrics-grid">
        <Metric
          label="今日成交"
          value={numberText(stats?.completedTrades, 0)}
          unit="笔"
          icon={<Repeat2 size={16} />}
        >
          <span>
            买入 <b>{stats?.buyACount ?? '—'}</b> · 卖出 <b>{stats?.sellACount ?? '—'}</b> · 失败{' '}
            <b>{stats?.failedTrades ?? '—'}</b>
          </span>
          <div className="metric-target">
            <span>每日上限 {numberText(config?.dailyMaxTrades, 0)}</span>
            <span className="micro-track" title={tradePct.toFixed(1) + '%'}>
              <i style={{ width: tradePct + '%' }} />
            </span>
          </div>
        </Metric>
        {windowStats && (
          <Metric
            label={windowStats.windowMinutes + ' 分钟内 ' + symA + ' 买卖平衡'}
            value={
              (Number(windowStats.netTokenA) > 0 ? '+' : '') + numberText(windowStats.netTokenA)
            }
            unit={symA}
            icon={<ArrowLeftRight size={16} />}
          >
            <span>
              买入 <b>{numberText(windowStats.buyTokenA)}</b>
            </span>
            <span>
              卖出 <b>{numberText(windowStats.sellTokenA)}</b>
            </span>
          </Metric>
        )}
        <Metric
          label="流动池价格"
          value={numberText(pool?.priceAInB, 6)}
          unit={pool ? symB + ' / ' + symA : undefined}
          icon={<Coins size={16} />}
        >
          <span>
            {pool ? '储备 ' + symA + ' · ' + numberText(pool.reserveA) : '等待流动池快照'}
          </span>
          {pool && (
            <div className="metric-detail">
              <span>
                储备 {symB} · {numberText(pool.reserveB)}
              </span>
              <ExplorerLink value={pool.pairAddress}>Pair</ExplorerLink>
            </div>
          )}
        </Metric>
        <Metric
          label="今日 Gas 消耗"
          value={numberText(stats?.totalGasBnb, 8)}
          unit="BNB"
          icon={<Fuel size={16} />}
        >
          <span>
            Gas 价格上限 <b>{numberText(config?.maxGasPriceGwei)} Gwei</b>
          </span>
          <span>
            钱包最低保留 <b>{numberText(config?.minWalletGasBnb, 8)} BNB</b>
          </span>
        </Metric>
      </div>
      <div className="overview-secondary">
        <ActivityChart trades={trades} />
        <RecentTrades trades={trades} />
      </div>
    </div>
  );
}
