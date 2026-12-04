import React from 'react';
import { ArrowDownLeft, ArrowUpRight, ExternalLink } from 'lucide-react';
import type { EngineLog, TradeRecord } from '../types';

interface TradesAndLogsProps {
  trades: TradeRecord[];
  logs: EngineLog[];
}

function formatTime(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleTimeString('zh-CN', { hour12: false });
}

export const TradesAndLogs: React.FC<TradesAndLogsProps> = ({ trades, logs }) => {
  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
      {/* 交易流水 */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5 xl:col-span-2">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-100">最近交易流水</h2>
          <span className="text-xs text-slate-400">展示最近 {trades.length} 笔</span>
        </div>

        {trades.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-800 py-10 text-center text-sm text-slate-400">
            暂无成交记录，启动交易引擎后将在此实时显示。
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400">
                  <th className="py-2 pr-3 font-medium">时间</th>
                  <th className="py-2 pr-3 font-medium">钱包</th>
                  <th className="py-2 pr-3 font-medium">方向</th>
                  <th className="py-2 pr-3 font-medium">成交明细</th>
                  <th className="py-2 pr-3 font-medium text-right">计价交易量</th>
                  <th className="py-2 pr-3 font-medium">策略/平衡备注</th>
                  <th className="py-2 font-medium text-right">TxHash</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {trades.map((t) => (
                  <tr key={t.id} className="hover:bg-slate-800/30">
                    <td className="py-2.5 pr-3 tabular-nums text-slate-400">
                      {formatTime(t.timestamp)}
                    </td>
                    <td className="py-2.5 pr-3 text-slate-300">
                      #{t.walletIndex}{' '}
                      <span className="ml-1 rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-400">
                        {t.dryRun ? '模拟' : '实盘'}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3">
                      {t.side === 'BUY_A' ? (
                        <span className="inline-flex items-center gap-1 font-medium text-emerald-400">
                          <ArrowDownLeft className="h-3.5 w-3.5" />
                          买入
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 font-medium text-rose-400">
                          <ArrowUpRight className="h-3.5 w-3.5" />
                          卖出
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 pr-3 tabular-nums text-slate-200">
                      {t.amountIn} {t.symbolIn} {'->'} {t.amountOut} {t.symbolOut}
                    </td>
                    <td className="py-2.5 pr-3 text-right tabular-nums text-slate-200">
                      {t.quoteVolume}
                    </td>
                    <td className="py-2.5 pr-3 text-slate-400">
                      {t.rebalanceTag || '随机均衡'}
                    </td>
                    <td className="py-2.5 text-right font-mono">
                      {t.txHash ? (
                        <a
                          href={`https://bscscan.com/tx/${t.txHash}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-sky-400 hover:underline"
                        >
                          {t.txHash.slice(0, 8)}...
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      ) : (
                        <span className="text-slate-500">Dry-Run</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 实时日志 */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-100">实时运行日志</h2>
          <span className="text-xs text-slate-400">SSE 实时推送</span>
        </div>

        <div className="max-h-96 space-y-2 overflow-y-auto pr-1 font-mono text-xs">
          {logs.length === 0 ? (
            <div className="py-8 text-center text-slate-500">暂无运行日志</div>
          ) : (
            logs.map((l) => {
              const color =
                l.level === 'ERROR'
                  ? 'border-rose-500/40 bg-rose-500/10 text-rose-300'
                  : l.level === 'WARN'
                    ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                    : l.level === 'TRADE'
                      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                      : 'border-slate-800 bg-slate-950/60 text-slate-300';
              return (
                <div key={l.id} className={`rounded-lg border px-2.5 py-2 ${color}`}>
                  <div className="mb-0.5 flex items-center justify-between text-[10px] opacity-75">
                    <span>{l.level}</span>
                    <span>{formatTime(l.timestamp)}</span>
                  </div>
                  <div className="break-all leading-relaxed">{l.message}</div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
