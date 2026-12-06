import { useState } from 'react';
import { ArrowDownLeft, ArrowRight, ArrowUpRight, ListOrdered, Terminal } from 'lucide-react';
import type { EngineLog, TradeRecord } from '../types';
import { numberText, shortAddress, timeText } from '../lib/format';
import { EmptyState, ExplorerLink, Pill } from './Shared';

type RecordsView = 'trades' | 'logs';
export function TradesAndLogs({
  trades,
  logs,
}: {
  trades: TradeRecord[] | null;
  logs: EngineLog[] | null;
}) {
  const [view, setView] = useState<RecordsView>('trades');
  const [side, setSide] = useState('all');
  const [level, setLevel] = useState('all');
  const filteredTrades = trades?.filter((t) => side === 'all' || side === t.side);
  const filteredLogs = logs?.filter((l) => level === 'all' || level === l.level);
  return (
    <section className="panel records-panel">
      <div className="panel-heading">
        <div className="record-tabs" role="group" aria-label="记录类型">
          <button type="button" aria-pressed={view === 'trades'} onClick={() => setView('trades')}>
            <ListOrdered size={16} />
            交易流水 <span className="count">{trades?.length ?? '—'}</span>
          </button>
          <button type="button" aria-pressed={view === 'logs'} onClick={() => setView('logs')}>
            <Terminal size={16} />
            运行日志 <span className="count">{logs?.length ?? '—'}</span>
          </button>
        </div>
        {view === 'trades' ? (
          <select aria-label="筛选交易方向" value={side} onChange={(e) => setSide(e.target.value)}>
            <option value="all">全部方向</option>
            <option value="BUY_A">买入</option>
            <option value="SELL_A">卖出</option>
          </select>
        ) : (
          <select
            aria-label="筛选日志级别"
            value={level}
            onChange={(e) => setLevel(e.target.value)}
          >
            <option value="all">全部级别</option>
            {['INFO', 'TRADE', 'WARN', 'ERROR'].map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        )}
      </div>
      {view === 'trades' &&
        (filteredTrades?.length ? (
          <div className="table-scroll" tabIndex={0} role="region" aria-label="交易流水明细">
            <table className="data-table trades-table">
              <thead>
                <tr>
                  <th>成交时间</th>
                  <th>钱包 / 模式</th>
                  <th>方向</th>
                  <th>成交明细</th>
                  <th className="numeric">计价交易量</th>
                  <th>策略备注</th>
                  <th>交易哈希</th>
                </tr>
              </thead>
              <tbody>
                {filteredTrades.map((t) => (
                  <tr key={t.id}>
                    <td>
                      <time className="time-cell" dateTime={t.timestamp}>
                        <strong>{timeText(t.timestamp)}</strong>
                        <small>{t.dateKey}</small>
                      </time>
                    </td>
                    <td>
                      <div className="table-stack">
                        <strong>钱包 #{t.walletIndex}</strong>
                        <small>{t.dryRun ? '模拟' : '实盘'}</small>
                      </div>
                    </td>
                    <td>
                      <span className={'side-label ' + (t.side === 'BUY_A' ? 'buy' : 'sell')}>
                        {t.side === 'BUY_A' ? (
                          <>
                            <ArrowDownLeft size={14} />
                            买入
                          </>
                        ) : (
                          <>
                            <ArrowUpRight size={14} />
                            卖出
                          </>
                        )}
                      </span>
                      {t.status === 'FAILED' && <Pill tone="red">失败</Pill>}
                    </td>
                    <td>
                      <div className="trade-amounts">
                        <span title={t.amountIn}>
                          {numberText(t.amountIn, 8)} {t.symbolIn}
                        </span>
                        <small title={t.amountOut}>
                          <ArrowRight size={11} />
                          {numberText(t.amountOut, 8)} {t.symbolOut}
                        </small>
                      </div>
                    </td>
                    <td className="numeric" title={t.quoteVolume}>
                      {numberText(t.quoteVolume, 8)}
                    </td>
                    <td className="note-cell">{t.reason || t.rebalanceTag || '随机均衡'}</td>
                    <td>
                      {t.txHash ? (
                        <ExplorerLink value={t.txHash} kind="tx">
                          {shortAddress(t.txHash)}
                        </ExplorerLink>
                      ) : (
                        <small>{t.dryRun ? 'Dry-Run' : '—'}</small>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState
            icon={ListOrdered}
            title={
              !trades ? '等待读取交易流水' : trades.length ? '没有此方向的交易' : '暂无成交记录'
            }
            detail={trades?.length === 0 ? '新成交会实时出现在这里' : undefined}
          />
        ))}
      {view === 'logs' &&
        (filteredLogs?.length ? (
          <ul className="log-list">
            {filteredLogs.map((l) => (
              <li key={l.id}>
                <time dateTime={l.timestamp} title={l.timestamp}>
                  {timeText(l.timestamp)}
                </time>
                <Pill
                  tone={
                    l.level === 'ERROR'
                      ? 'red'
                      : l.level === 'WARN'
                        ? 'amber'
                        : l.level === 'TRADE'
                          ? 'green'
                          : 'neutral'
                  }
                >
                  {l.level}
                </Pill>
                <span>{l.message}</span>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState
            icon={Terminal}
            title={!logs ? '等待读取运行日志' : logs.length ? '没有此级别的日志' : '暂无运行日志'}
          />
        ))}
    </section>
  );
}
