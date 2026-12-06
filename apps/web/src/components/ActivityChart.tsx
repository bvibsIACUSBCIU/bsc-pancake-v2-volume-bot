import { useEffect, useMemo, useState } from 'react';
import { ChartColumnIncreasing } from 'lucide-react';
import type { TradeRecord } from '../types';

const HOUR = 3600000;
const ranges = [6, 12, 24] as const;
const hourLabel = (t: number) =>
  new Date(t).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false });

export function ActivityChart({ trades }: { trades: TradeRecord[] | null }) {
  const [hours, setHours] = useState<number>(12);
  const [now, setNow] = useState(Date.now);
  const [selected, setSelected] = useState<number | null>(null);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60000);
    return () => window.clearInterval(timer);
  }, []);
  const buckets = useMemo(() => {
    const currentHour = new Date(now);
    currentHour.setMinutes(0, 0, 0);
    const first = currentHour.getTime() - (hours - 1) * HOUR;
    const bins = Array.from({ length: hours }, (_, i) => ({
      time: first + i * HOUR,
      buy: 0,
      sell: 0,
    }));
    for (const trade of trades ?? []) {
      if (trade.status !== 'SUCCESS') continue;
      const bin = bins[Math.floor((Date.parse(trade.timestamp) - first) / HOUR)];
      if (bin) bin[trade.side === 'BUY_A' ? 'buy' : 'sell']++;
    }
    return bins;
  }, [trades, hours, now]);
  const highest = Math.max(0, ...buckets.map((bin) => bin.buy + bin.sell));
  const max = Math.max(3, Math.ceil(highest / 3) * 3);
  const active = selected === null ? null : buckets[selected];
  return (
    <section className="panel activity-chart" aria-labelledby="chart-title">
      <div className="panel-heading">
        <div>
          <h2 id="chart-title">成交活动</h2>
          <p>按小时统计最近 150 条记录中的成交</p>
        </div>
        <div className="segment" role="group" aria-label="成交图表时段">
          {ranges.map((range) => (
            <button
              key={range}
              type="button"
              aria-pressed={hours === range}
              onClick={() => {
                setHours(range);
                setSelected(null);
              }}
            >
              {range}h
            </button>
          ))}
        </div>
      </div>
      <div className="chart-legend">
        <span>
          <i className="buy-key" />
          买入
        </span>
        <span>
          <i className="sell-key" />
          卖出
        </span>
        <small>单位 · 笔</small>
      </div>
      <div className="chart-frame">
        <div className="chart-scale" aria-hidden="true">
          {[3, 2, 1, 0].map((tick) => (
            <span key={tick}>{(max * tick) / 3}</span>
          ))}
        </div>
        <div className="chart-area">
          <div className="chart-grid" aria-hidden="true">
            <i />
            <i />
            <i />
            <i />
          </div>
          <div className="chart-bars" onMouseLeave={() => setSelected(null)}>
            {buckets.map((bin, i) => (
              <button
                key={bin.time}
                type="button"
                className={'chart-bin' + (i === selected ? ' selected' : '')}
                tabIndex={highest ? 0 : -1}
                disabled={!highest}
                aria-label={
                  hourLabel(bin.time) + '，买入 ' + bin.buy + ' 笔，卖出 ' + bin.sell + ' 笔'
                }
                onFocus={() => setSelected(i)}
                onBlur={() => setSelected(null)}
                onMouseEnter={() => setSelected(i)}
                onClick={() => setSelected(i)}
              >
                <i className="buy-bar" style={{ height: (100 * bin.buy) / max + '%' }} />
                <i className="sell-bar" style={{ height: (100 * bin.sell) / max + '%' }} />
              </button>
            ))}
          </div>
          {!highest && (
            <div className="chart-empty">
              <ChartColumnIncreasing size={17} />
              {trades ? '此时段暂无成交' : '等待读取成交记录'}
            </div>
          )}
          {active && (
            <div className="chart-tooltip" role="status">
              {hourLabel(active.time)} · 买 {active.buy} / 卖 {active.sell}
            </div>
          )}
        </div>
        <div
          className="chart-ticks"
          aria-hidden="true"
          style={{ gridTemplateColumns: 'repeat(' + hours + ', 1fr)' }}
        >
          {buckets.map((bin, i) => (
            <span key={bin.time}>
              {i % Math.ceil(hours / 5) === 0 || i === hours - 1 ? hourLabel(bin.time) : ''}
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}
