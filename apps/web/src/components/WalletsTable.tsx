import React from 'react';
import { CheckCircle2, ShieldAlert, Fuel, Coins, ExternalLink, RefreshCw } from 'lucide-react';
import type { FunderSnapshot, PoolSnapshot, TradingConfig, WalletSnapshot } from '../types';

interface WalletsTableProps {
  wallets: WalletSnapshot[];
  pool: PoolSnapshot | null;
  funder: FunderSnapshot;
  config: TradingConfig;
  busyAction: string | null;
  onRefresh: () => void;
  onApproveAll: () => void;
  onFundLowGas: () => void;
  onFundTokens: () => void;
}

function needsTopUp(balanceStr: string, minStr: string, targetStr: string): boolean {
  const bal = Number(balanceStr);
  const min = Number(minStr);
  const target = Number(targetStr);
  if (!Number.isFinite(target) || target <= 0 || target < min) return false;
  if (min <= 0) return bal <= 0;
  return bal < min;
}

const STATUS_BADGE: Record<WalletSnapshot['status'], { label: string; cls: string }> = {
  READY: { label: '就绪', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  LOW_GAS: { label: 'Gas 不足', cls: 'bg-rose-500/15 text-rose-300 border-rose-500/30' },
  NEEDS_APPROVE: { label: '待授权', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
  EMPTY_TOKENS: { label: '无代币', cls: 'bg-slate-700/40 text-slate-300 border-slate-600' },
};

export const WalletsTable: React.FC<WalletsTableProps> = ({
  wallets,
  pool,
  funder,
  config,
  busyAction,
  onRefresh,
  onApproveAll,
  onFundLowGas,
  onFundTokens,
}) => {
  const symA = pool?.tokenA.symbol || 'Token A';
  const symB = pool?.tokenB.symbol || 'Token B';
  const needsApproveCount = wallets.filter((w) => w.needsApprove).length;
  const lowGasCount = wallets.filter((w) => w.lowGas).length;
  const lowTokenCount = wallets.filter(
    (w) =>
      needsTopUp(w.tokenABalance, config.autoFundMinTokenA, config.autoFundTargetTokenA) ||
      needsTopUp(w.tokenBBalance, config.autoFundMinTokenB, config.autoFundTargetTokenB)
  ).length;

  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-100">
            交易钱包矩阵 ({wallets.length} 个)
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">
            {funder.configured && funder.address
              ? `补给主钱包 ${funder.address.slice(0, 8)}...${funder.address.slice(-4)}：${funder.bnbBalance} BNB / ${funder.tokenABalance} ${symA} / ${funder.tokenBBalance} ${symB}`
              : '未配置补给主钱包；请提前向各交易钱包转入 BNB 与 A/B 代币'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-40"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${busyAction === 'refresh' ? 'animate-spin' : ''}`} />
            刷新余额
          </button>
          <button
            type="button"
            disabled={busyAction !== null || wallets.length === 0}
            onClick={onApproveAll}
            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-medium text-amber-200 hover:bg-amber-500/25 disabled:opacity-40"
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            {busyAction === 'approve'
              ? '授权执行中...'
              : `一键批量授权 (${needsApproveCount})`}
          </button>
          {funder.configured && (
            <>
              <button
                type="button"
                disabled={busyAction !== null || lowGasCount === 0}
                onClick={onFundLowGas}
                className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 text-xs font-medium text-sky-200 hover:bg-sky-500/25 disabled:opacity-40"
              >
                <Fuel className="h-3.5 w-3.5" />
                {busyAction === 'fund' ? '补给发送中...' : `补给低 Gas 钱包 (${lowGasCount})`}
              </button>
              <button
                type="button"
                disabled={busyAction !== null || lowTokenCount === 0}
                onClick={onFundTokens}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-medium text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-40"
              >
                <Coins className="h-3.5 w-3.5" />
                {busyAction === 'fundTokens'
                  ? 'AB 补给发送中...'
                  : `一键补给 AB 代币 (${lowTokenCount})`}
              </button>
            </>
          )}
        </div>
      </div>

      {wallets.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-800 py-10 text-center text-sm text-slate-400">
          尚未检测到钱包私钥。请在根目录 `.env` 的 `WALLET_PRIVATE_KEYS` 中填入最多 10 个私钥（英文逗号分隔）并重启服务。
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400">
                <th className="py-2.5 pr-3 font-medium">#</th>
                <th className="py-2.5 pr-3 font-medium">地址</th>
                <th className="py-2.5 pr-3 font-medium text-right">BNB (Gas)</th>
                <th className="py-2.5 pr-3 font-medium text-right">{symA}</th>
                <th className="py-2.5 pr-3 font-medium text-right">{symB}</th>
                <th className="py-2.5 px-3 font-medium">A / B 仓位比例</th>
                <th className="py-2.5 pr-3 font-medium text-center">授权</th>
                <th className="py-2.5 pr-3 font-medium text-right">成交次数</th>
                <th className="py-2.5 font-medium text-right">状态</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {wallets.map((w) => {
                const badge = STATUS_BADGE[w.status];
                const lowA = needsTopUp(
                  w.tokenABalance,
                  config.autoFundMinTokenA,
                  config.autoFundTargetTokenA
                );
                const lowB = needsTopUp(
                  w.tokenBBalance,
                  config.autoFundMinTokenB,
                  config.autoFundTargetTokenB
                );
                return (
                  <tr key={w.address} className="hover:bg-slate-800/30">
                    <td className="py-2.5 pr-3 font-medium text-slate-400">#{w.index}</td>
                    <td className="py-2.5 pr-3 font-mono text-slate-200">
                      <a
                        href={`https://bscscan.com/address/${w.address}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 hover:text-emerald-400"
                      >
                        {w.address.slice(0, 8)}...{w.address.slice(-6)}
                        <ExternalLink className="h-3 w-3 opacity-60" />
                      </a>
                    </td>
                    <td
                      className={`py-2.5 pr-3 text-right tabular-nums ${
                        w.lowGas ? 'font-semibold text-rose-400' : 'text-slate-200'
                      }`}
                    >
                      {w.bnbBalance}
                    </td>
                    <td
                      className={`py-2.5 pr-3 text-right tabular-nums ${
                        lowA ? 'font-semibold text-amber-300' : 'text-slate-200'
                      }`}
                    >
                      {w.tokenABalance}
                    </td>
                    <td
                      className={`py-2.5 pr-3 text-right tabular-nums ${
                        lowB ? 'font-semibold text-amber-300' : 'text-slate-200'
                      }`}
                    >
                      {w.tokenBBalance}
                    </td>
                    <td className="w-44 py-2.5 px-3">
                      <div className="flex items-center justify-between text-[11px] tabular-nums text-slate-400">
                        <span>A {w.shareAPct}%</span>
                        <span>B {w.shareBPct}%</span>
                      </div>
                      <div className="mt-1 flex h-1.5 overflow-hidden rounded-full bg-slate-800">
                        <div
                          className="bg-emerald-500"
                          style={{ width: `${w.shareAPct}%` }}
                        />
                        <div
                          className="bg-sky-500"
                          style={{ width: `${w.shareBPct}%` }}
                        />
                      </div>
                    </td>
                    <td className="py-2.5 pr-3 text-center">
                      {w.needsApprove ? (
                        <span className="inline-flex items-center gap-1 text-amber-300">
                          <ShieldAlert className="h-3.5 w-3.5" />
                          未完成
                        </span>
                      ) : (
                        <span className="text-emerald-400">已授权</span>
                      )}
                    </td>
                    <td className="py-2.5 pr-3 text-right tabular-nums text-slate-300">
                      {w.tradeCount}
                    </td>
                    <td className="py-2.5 text-right">
                      <span
                        className={`inline-block rounded-md border px-2 py-0.5 text-[11px] font-medium ${badge.cls}`}
                      >
                        {badge.label}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
