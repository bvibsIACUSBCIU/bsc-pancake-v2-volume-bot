import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ShieldAlert,
  Fuel,
  Coins,
  ExternalLink,
  RefreshCw,
  Upload,
  Trash2,
  Send,
  ArrowDownToLine,
  KeyRound,
} from 'lucide-react';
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
  onImportWallets: (keysText: string, mode: 'append' | 'replace') => Promise<void>;
  onRemoveWallets: (addresses: string[]) => Promise<void>;
  onSetFunderKey: (privateKey: string) => Promise<void>;
  onTransferFromFunder: (payload: {
    walletIndices: number[];
    asset: 'BNB' | 'TOKEN_A' | 'TOKEN_B';
    amount: string;
    mode: 'FIXED' | 'TOP_UP_TO';
  }) => Promise<void>;
  onCollectToFunder: (payload: {
    walletIndices: number[];
    asset: 'BNB' | 'TOKEN_A' | 'TOKEN_B';
    leaveAmount: string;
  }) => Promise<void>;
}

const STATUS_BADGE: Record<WalletSnapshot['status'], { label: string; cls: string }> = {
  READY: { label: '就绪', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  LOW_GAS: { label: 'Gas 不足', cls: 'bg-rose-500/15 text-rose-300 border-rose-500/30' },
  NEEDS_APPROVE: { label: '待授权', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
  EMPTY_TOKENS: { label: '无代币', cls: 'bg-slate-700/40 text-slate-300 border-slate-600' },
};

function needsTopUp(balanceStr: string, minStr: string, targetStr: string): boolean {
  const bal = Number(balanceStr);
  const min = Number(minStr);
  const target = Number(targetStr);
  if (!Number.isFinite(target) || target <= 0 || target < min) return false;
  if (min <= 0) return bal <= 0;
  return bal < min;
}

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
  onImportWallets,
  onRemoveWallets,
  onSetFunderKey,
  onTransferFromFunder,
  onCollectToFunder,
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

  const [selectedIndices, setSelectedIndices] = useState<number[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [showImportPanel, setShowImportPanel] = useState(false);
  const [importKeysText, setImportKeysText] = useState('');
  const [importMode, setImportMode] = useState<'append' | 'replace'>('append');

  const [showFunderPanel, setShowFunderPanel] = useState(false);
  const [funderKeyInput, setFunderKeyInput] = useState('');

  const [transferAsset, setTransferAsset] = useState<'BNB' | 'TOKEN_A' | 'TOKEN_B'>('TOKEN_A');
  const [transferMode, setTransferMode] = useState<'FIXED' | 'TOP_UP_TO'>('FIXED');
  const [transferAmount, setTransferAmount] = useState('10');

  const [collectAsset, setCollectAsset] = useState<'BNB' | 'TOKEN_A' | 'TOKEN_B'>('TOKEN_A');
  const [collectLeaveAmount, setCollectLeaveAmount] = useState('0');

  const filteredWallets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return wallets;
    return wallets.filter(
      (w) => w.address.toLowerCase().includes(q) || `#${w.index}`.includes(q)
    );
  }, [wallets, searchQuery]);

  const selectedSet = useMemo(() => new Set(selectedIndices), [selectedIndices]);

  const toggleWallet = (idx: number) => {
    setSelectedIndices((prev) =>
      prev.includes(idx) ? prev.filter((x) => x !== idx) : [...prev, idx]
    );
  };

  const selectAllFiltered = () => {
    setSelectedIndices(filteredWallets.map((w) => w.index));
  };

  const selectLowGas = () => {
    setSelectedIndices(wallets.filter((w) => w.lowGas).map((w) => w.index));
  };

  const clearSelection = () => {
    setSelectedIndices([]);
  };

  const handleConfirmImport = async () => {
    if (!importKeysText.trim()) return;
    await onImportWallets(importKeysText, importMode);
    setImportKeysText('');
    setShowImportPanel(false);
  };

  const handleConfirmFunder = async () => {
    await onSetFunderKey(funderKeyInput);
    setFunderKeyInput('');
    setShowFunderPanel(false);
  };

  const handleRemoveSelected = async () => {
    const addrs = wallets
      .filter((w) => selectedSet.has(w.index))
      .map((w) => w.address);
    if (addrs.length === 0) return;
    await onRemoveWallets(addrs);
    setSelectedIndices([]);
  };

  return (
    <div className="space-y-4">
      {/* 顶部主钱包信息与批量工具栏 */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              钱包管理与资产矩阵 ({wallets.length} / 200 个交易钱包)
            </h2>
            <p className="mt-0.5 break-all text-xs text-slate-400">
              {funder.configured && funder.address
                ? `主钱包 ${funder.address}：${funder.bnbBalance} BNB / ${funder.tokenABalance} ${symA} / ${funder.tokenBBalance} ${symB}`
                : '尚未配置主钱包（1 个主钱包可用于自动/主动分发 BNB 与 A/B 代币及反向归集）'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowImportPanel((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/40 bg-indigo-500/15 px-3 py-1.5 text-xs font-medium text-indigo-200 hover:bg-indigo-500/25"
            >
              <Upload className="h-3.5 w-3.5" />
              批量导入钱包 (1-200)
            </button>
            <button
              type="button"
              onClick={() => setShowFunderPanel((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
            >
              <KeyRound className="h-3.5 w-3.5" />
              {funder.configured ? '更换主钱包' : '配置主钱包'}
            </button>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={onRefresh}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-40"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${busyAction === 'refresh' ? 'animate-spin' : ''}`}
              />
              刷新余额
            </button>
            <button
              type="button"
              disabled={busyAction !== null || wallets.length === 0}
              onClick={onApproveAll}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-medium text-amber-200 hover:bg-amber-500/25 disabled:opacity-40"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              {busyAction === 'approve' ? '授权执行中...' : `一键批量授权 (${needsApproveCount})`}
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
                  {busyAction === 'fund' ? 'Gas 补给中...' : `自动补给低 Gas (${lowGasCount})`}
                </button>
                <button
                  type="button"
                  disabled={busyAction !== null || lowTokenCount === 0}
                  onClick={onFundTokens}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-medium text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-40"
                >
                  <Coins className="h-3.5 w-3.5" />
                  {busyAction === 'fundTokens'
                    ? '代币补给中...'
                    : `自动补给 ${symA}/${symB} (${lowTokenCount})`}
                </button>
              </>
            )}
          </div>
        </div>

        {/* 批量导入钱包面板 */}
        {showImportPanel && (
          <div className="mt-4 space-y-3 rounded-lg border border-indigo-500/30 bg-slate-950/70 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-indigo-200">
                粘贴 1–200 个交易钱包私钥，支持换行、英文逗号或空格分隔。导入后保存在服务端的当前实例数据目录。
              </div>
              <div className="flex items-center gap-3 text-xs text-slate-300">
                <label className="flex cursor-pointer items-center gap-1.5">
                  <input
                    type="radio"
                    checked={importMode === 'append'}
                    onChange={() => setImportMode('append')}
                  />
                  追加去重
                </label>
                <label className="flex cursor-pointer items-center gap-1.5">
                  <input
                    type="radio"
                    checked={importMode === 'replace'}
                    onChange={() => setImportMode('replace')}
                  />
                  替换全部
                </label>
              </div>
            </div>
            <textarea
              rows={5}
              value={importKeysText}
              onChange={(e) => setImportKeysText(e.target.value)}
              placeholder="每行一个私钥，例如：&#10;0xabc123...&#10;0xdef456..."
              className="w-full rounded-lg border border-slate-700 bg-slate-900 p-3 font-mono text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowImportPanel(false)}
                className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
              >
                取消
              </button>
              <button
                type="button"
                disabled={busyAction !== null || !importKeysText.trim()}
                onClick={handleConfirmImport}
                className="rounded-lg bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-40"
              >
                {busyAction === 'import' ? '导入中...' : '确认导入'}
              </button>
            </div>
          </div>
        )}

        {/* 配置主钱包面板 */}
        {showFunderPanel && (
          <div className="mt-4 flex flex-wrap items-center gap-2 rounded-lg border border-slate-700 bg-slate-950/70 p-4">
            <input
              type="password"
              value={funderKeyInput}
              onChange={(e) => setFunderKeyInput(e.target.value)}
              placeholder="输入补给主钱包私钥（64 位十六进制），留空确认则清除"
              className="w-full min-w-0 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none sm:flex-1"
            />
            <button
              type="button"
              onClick={() => setShowFunderPanel(false)}
              className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
            >
              取消
            </button>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={handleConfirmFunder}
              className="rounded-lg bg-emerald-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-40"
            >
              保存主钱包
            </button>
          </div>
        )}

        {/* 选中钱包的批量转账 & 反向归集操作区 */}
        <div className="mt-4 grid grid-cols-1 gap-3 rounded-lg border border-slate-800 bg-slate-950/60 p-3.5 lg:grid-cols-2">
          {/* 主动转账：主钱包 -> 选中钱包 */}
          <div className="space-y-2">
            <div className="text-xs font-semibold text-slate-200">
              主钱包主动向选中钱包转账（已选 {selectedIndices.length} 个）
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={transferAsset}
                onChange={(e) => setTransferAsset(e.target.value as 'BNB' | 'TOKEN_A' | 'TOKEN_B')}
                className="rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100"
              >
                <option value="TOKEN_A">{symA}</option>
                <option value="TOKEN_B">{symB}</option>
                <option value="BNB">BNB (Gas)</option>
              </select>
              <select
                value={transferMode}
                onChange={(e) => setTransferMode(e.target.value as 'FIXED' | 'TOP_UP_TO')}
                className="rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100"
              >
                <option value="FIXED">每钱包固定转入</option>
                <option value="TOP_UP_TO">补齐至目标余额</option>
              </select>
              <input
                type="text"
                value={transferAmount}
                onChange={(e) => setTransferAmount(e.target.value)}
                placeholder="数量"
                className="w-24 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs tabular-nums text-slate-100"
              />
              <button
                type="button"
                disabled={
                  busyAction !== null || !funder.configured || selectedIndices.length === 0
                }
                onClick={() =>
                  onTransferFromFunder({
                    walletIndices: selectedIndices,
                    asset: transferAsset,
                    amount: transferAmount,
                    mode: transferMode,
                  })
                }
                className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-40"
              >
                <Send className="h-3.5 w-3.5" />
                {busyAction === 'transfer' ? '转账中...' : '执行转账'}
              </button>
            </div>
          </div>

          {/* 反向归集：选中钱包 -> 主钱包 */}
          <div className="space-y-2">
            <div className="text-xs font-semibold text-slate-200">
              从选中钱包反向归集到主钱包（已选 {selectedIndices.length} 个）
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={collectAsset}
                onChange={(e) => {
                  const val = e.target.value as 'BNB' | 'TOKEN_A' | 'TOKEN_B';
                  setCollectAsset(val);
                  setCollectLeaveAmount(val === 'BNB' ? '0.001' : '0');
                }}
                className="rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100"
              >
                <option value="TOKEN_A">{symA}</option>
                <option value="TOKEN_B">{symB}</option>
                <option value="BNB">BNB (自动扣 Gas)</option>
              </select>
              <span className="text-xs text-slate-400">每钱包保留:</span>
              <input
                type="text"
                value={collectLeaveAmount}
                onChange={(e) => setCollectLeaveAmount(e.target.value)}
                placeholder="保留数量"
                className="w-24 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs tabular-nums text-slate-100"
              />
              <button
                type="button"
                disabled={
                  busyAction !== null || !funder.configured || selectedIndices.length === 0
                }
                onClick={() =>
                  onCollectToFunder({
                    walletIndices: selectedIndices,
                    asset: collectAsset,
                    leaveAmount: collectLeaveAmount,
                  })
                }
                className="inline-flex items-center gap-1 rounded-md bg-amber-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-amber-500 disabled:opacity-40"
              >
                <ArrowDownToLine className="h-3.5 w-3.5" />
                {busyAction === 'collect' ? '归集中...' : '归集到主钱包'}
              </button>
            </div>
          </div>
        </div>

        {/* 筛选与多选快捷条 */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              onClick={selectAllFiltered}
              className="rounded border border-slate-700 bg-slate-800 px-2.5 py-1 text-slate-200 hover:bg-slate-700"
            >
              全选 ({filteredWallets.length})
            </button>
            <button
              type="button"
              onClick={selectLowGas}
              className="rounded border border-slate-700 bg-slate-800 px-2.5 py-1 text-slate-200 hover:bg-slate-700"
            >
              选低 Gas ({lowGasCount})
            </button>
            <button
              type="button"
              onClick={clearSelection}
              className="rounded border border-slate-700 bg-slate-800 px-2.5 py-1 text-slate-300 hover:bg-slate-700"
            >
              清空选择
            </button>
            {selectedIndices.length > 0 && (
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={handleRemoveSelected}
                className="inline-flex items-center gap-1 rounded border border-rose-500/40 bg-rose-500/15 px-2.5 py-1 text-rose-200 hover:bg-rose-500/25 disabled:opacity-40"
              >
                <Trash2 className="h-3 w-3" />
                移除选中 ({selectedIndices.length})
              </button>
            )}
          </div>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="按序号 (#1) 或地址搜索..."
            className="w-56 max-w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
          />
        </div>

        {/* 钱包表格 */}
        {wallets.length === 0 ? (
          <div className="mt-4 rounded-lg border border-dashed border-slate-800 py-10 text-center text-sm text-slate-400">
            尚未导入交易钱包。点击上方“批量导入钱包 (1-200)”即可直接导入，无需重启服务。
          </div>
        ) : (
          <div className="mt-3 max-h-[540px] overflow-auto">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 z-10 bg-slate-900">
                <tr className="border-b border-slate-800 text-slate-400">
                  <th className="py-2.5 pr-2">
                    <input
                      type="checkbox"
                      checked={
                        filteredWallets.length > 0 &&
                        filteredWallets.every((w) => selectedSet.has(w.index))
                      }
                      onChange={(e) =>
                        e.target.checked ? selectAllFiltered() : clearSelection()
                      }
                      className="h-3.5 w-3.5 accent-emerald-500"
                    />
                  </th>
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
                {filteredWallets.map((w) => {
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
                      <td className="py-2 pr-2">
                        <input
                          type="checkbox"
                          checked={selectedSet.has(w.index)}
                          onChange={() => toggleWallet(w.index)}
                          className="h-3.5 w-3.5 accent-emerald-500"
                        />
                      </td>
                      <td className="py-2 pr-3 font-medium text-slate-400">#{w.index}</td>
                      <td className="py-2 pr-3 font-mono text-slate-200">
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
                        className={`py-2 pr-3 text-right tabular-nums ${
                          w.lowGas ? 'font-semibold text-rose-400' : 'text-slate-200'
                        }`}
                      >
                        {w.bnbBalance}
                      </td>
                      <td
                        className={`py-2 pr-3 text-right tabular-nums ${
                          lowA ? 'font-semibold text-amber-300' : 'text-slate-200'
                        }`}
                      >
                        {w.tokenABalance}
                      </td>
                      <td
                        className={`py-2 pr-3 text-right tabular-nums ${
                          lowB ? 'font-semibold text-amber-300' : 'text-slate-200'
                        }`}
                      >
                        {w.tokenBBalance}
                      </td>
                      <td className="w-40 py-2 px-3">
                        <div className="flex items-center justify-between text-[11px] tabular-nums text-slate-400">
                          <span>A {w.shareAPct}%</span>
                          <span>B {w.shareBPct}%</span>
                        </div>
                        <div className="mt-1 flex h-1.5 overflow-hidden rounded-full bg-slate-800">
                          <div className="bg-emerald-500" style={{ width: `${w.shareAPct}%` }} />
                          <div className="bg-sky-500" style={{ width: `${w.shareBPct}%` }} />
                        </div>
                      </td>
                      <td className="py-2 pr-3 text-center">
                        {w.needsApprove ? (
                          <span className="inline-flex items-center gap-1 text-amber-300">
                            <ShieldAlert className="h-3.5 w-3.5" />
                            未完成
                          </span>
                        ) : (
                          <span className="text-emerald-400">已授权</span>
                        )}
                      </td>
                      <td className="py-2 pr-3 text-right tabular-nums text-slate-300">
                        {w.tradeCount}
                      </td>
                      <td className="py-2 text-right">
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
    </div>
  );
};
