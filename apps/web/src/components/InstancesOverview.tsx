import { ArrowUpRight, CircleAlert, RefreshCw } from 'lucide-react';
import { useId } from 'react';
import { useInstanceSnapshots, type InstanceSnapshot } from '../hooks/useInstanceSnapshots';
import { numberText, percent, shortAddress, timeText } from '../lib/format';
import { engineLabel, STRATEGY_LABEL } from '../lib/overview';
import type { TradingInstanceInfo } from '../types';
import { Pill } from './Shared';

function isSetAddress(address: string | undefined): address is string {
  return Boolean(address && !/^0x0{40}$/i.test(address));
}

function InstanceCard({
  instance,
  snapshot,
  onOpen,
}: {
  instance: TradingInstanceInfo;
  snapshot?: InstanceSnapshot;
  onOpen: (id: string) => void;
}) {
  const titleId = useId();
  const overview = snapshot?.overview;
  const { config, dailyStats, engine, env, pool } = overview ?? {};
  const base = pool?.tokenA.symbol || 'Token A';
  const counter = pool?.tokenB.symbol || 'Token B';
  const tokenA = env?.tokenAAddress;
  const tokenB = env?.tokenBAddress;
  const configuredPair = isSetAddress(tokenA) && isSetAddress(tokenB);
  const pairLabel = pool
    ? `${base} / ${counter}`
    : configuredPair ? `${shortAddress(tokenA)} / ${shortAddress(tokenB)}` : '币对待配置';
  const quote = config?.volumeQuote === 'TOKEN_A' ? base : counter;
  const volume = dailyStats?.completedVolume;
  const target = config?.dailyTargetVolume;
  const progress = percent(Number(volume), Number(target));
  const state = engine?.running
    ? engineLabel(engine)
    : env && !env.configured
      ? '等待配置'
      : engineLabel(engine);

  return (
    <article className="panel instance-card" aria-labelledby={titleId}>
      <header className="instance-card-heading">
        <div>
          <h2 id={titleId}>{instance.name}</h2>
          <p title={configuredPair ? `${tokenA} / ${tokenB}` : undefined}>{pairLabel}</p>
        </div>
        {overview && (
          <Pill tone={engine?.running ? 'green' : env?.configured ? 'neutral' : 'amber'}>
            {state}
          </Pill>
        )}
      </header>
      {overview && (
        <>
          <div className="instance-card-mode">
            <span>{STRATEGY_LABEL[overview.config.strategyMode]}</span>
            <Pill tone={overview.config.dryRun ? 'neutral' : 'amber'}>
              {overview.config.dryRun ? 'Dry-Run 模拟' : '实盘上链'}
            </Pill>
          </div>
          <div className="instance-volume">
            <span>今日交易量</span>
            <div>
              <strong>{numberText(volume, 2, 2)}</strong> {quote}
            </div>
            <div className="instance-target">
              <span>
                每日目标 {numberText(target, 2)} {quote}
              </span>
              <span>{numberText(progress, 1)}%</span>
            </div>
            <progress aria-label="每日交易量目标完成率" max={100} value={progress} />
          </div>
          <dl className="instance-metrics">
            <div>
              <dt>今日成交</dt>
              <dd>{numberText(dailyStats?.completedTrades, 0)} 笔</dd>
            </div>
            <div>
              <dt>交易钱包</dt>
              <dd>{numberText(env?.walletCount, 0)} 个</dd>
            </div>
            <div>
              <dt>
                池价 <span>{pool && counter + ' / ' + base}</span>
              </dt>
              <dd>{numberText(pool?.priceAInB, 6)}</dd>
            </div>
            <div>
              <dt>下次执行</dt>
              <dd>{timeText(engine?.nextRunAt)}</dd>
            </div>
          </dl>
        </>
      )}
      {snapshot?.error || engine?.lastError ? (
        <p className="instance-card-error">
          <CircleAlert size={14} />
          <span>
            {snapshot?.error && overview ? '快照更新失败 · ' : ''}
            {snapshot?.error ?? engine?.lastError}
          </span>
        </p>
      ) : (
        !overview && <p className="instance-card-loading">正在读取运行快照…</p>
      )}
      <footer className="instance-card-footer">
        <small>{snapshot?.readAt ? '读取于 ' + timeText(snapshot.readAt) : '等待运行数据'}</small>
        <a className="text-link" href="#overview" onClick={() => onOpen(instance.id)}>
          查看详情 <span className="sr-only">（{instance.name}）</span>
          <ArrowUpRight size={15} aria-hidden="true" />
        </a>
      </footer>
    </article>
  );
}

export function InstancesOverview({
  instances,
  onOpen,
}: {
  instances: TradingInstanceInfo[];
  onOpen: (id: string) => void;
}) {
  const { snapshots, reading, refresh } = useInstanceSnapshots(instances);
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>实例总览</h1>
          <p>{instances.length} 个交易实例 · 每 10 秒读取运行快照</p>
        </div>
        <div className="page-actions">
          <button type="button" className="button secondary" onClick={refresh} disabled={reading}>
            <RefreshCw size={15} className={reading ? 'spin' : undefined} />
            {reading ? '读取中…' : '刷新实例状态'}
          </button>
        </div>
      </div>
      <section className="instances-grid" aria-label="交易实例">
        {instances.map((instance) => (
          <InstanceCard
            key={instance.id}
            instance={instance}
            snapshot={snapshots.get(instance.id)}
            onOpen={onOpen}
          />
        ))}
      </section>
    </>
  );
}
