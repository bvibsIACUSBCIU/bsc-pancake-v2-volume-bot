import type { EngineLog, OverviewResponse, TradeRecord, TradingConfig, WalletSnapshot } from '../types';

export interface BatchTxItemResult {
  walletIndex: number;
  address: string;
  status: 'SUCCESS' | 'SKIPPED' | 'FAILED';
  txHash?: string;
  amount?: string;
  reason?: string;
}

export interface DetectedTaxResult {
  tokenABuyTaxBps: number | null;
  tokenASellTaxBps: number | null;
  tokenBBuyTaxBps: number | null;
  tokenBSellTaxBps: number | null;
  method: string;
  notes: string[];
}

async function requestJson<T>(url: string, options?: RequestInit): Promise<T> {
  const headers = new Headers(options?.headers);
  if (options?.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, {
    ...options,
    headers,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const details = Array.isArray(data.details) ? ` (${data.details.join('; ')})` : '';
    const msg =
      data.message && data.error && data.message !== data.error
        ? `${data.error}: ${data.message}`
        : data.message || data.error || `请求失败 (${res.status})`;
    throw new Error(msg + details);
  }
  return data as T;
}

export const api = {
  getOverview: (refresh = false, signal?: AbortSignal) =>
    requestJson<OverviewResponse>(`/api/overview${refresh ? '?refresh=1' : ''}`, { signal }),
  saveConfig: (config: TradingConfig) =>
    requestJson<TradingConfig>('/api/config', {
      method: 'PUT',
      body: JSON.stringify(config),
    }),
  startEngine: () => requestJson<OverviewResponse>('/api/engine/start', { method: 'POST' }),
  stopEngine: () => requestJson<OverviewResponse>('/api/engine/stop', { method: 'POST' }),
  lockPoolPrice: () =>
    requestJson<{ priceAInB: string; config: TradingConfig }>('/api/pool/lock-price', {
      method: 'POST',
    }),
  detectPoolTaxes: () =>
    requestJson<DetectedTaxResult>('/api/pool/detect-tax', { method: 'POST' }),
  getWallets: (signal?: AbortSignal) => requestJson<WalletSnapshot[]>('/api/wallets', { signal }),
  refreshWallets: () =>
    requestJson<{ overview: OverviewResponse; wallets: WalletSnapshot[] }>('/api/wallets/refresh', {
      method: 'POST',
    }),
  importWallets: (keysText: string, mode: 'append' | 'replace') =>
    requestJson<{
      importedCount: number;
      skippedInvalid: number;
      duplicates: number;
      totalCount: number;
    }>('/api/wallets/import', {
      method: 'POST',
      body: JSON.stringify({ keysText, mode }),
    }),
  removeWallets: (addresses: string[]) =>
    requestJson<{ removed: number; totalCount: number }>('/api/wallets/remove', {
      method: 'POST',
      body: JSON.stringify({ addresses }),
    }),
  setFunderKey: (privateKey: string | null) =>
    requestJson<{ address: string | null }>('/api/wallets/funder', {
      method: 'POST',
      body: JSON.stringify({ privateKey }),
    }),
  approveWallets: () =>
    requestJson<{ approvedWallets: number; txHashes: string[] }>('/api/wallets/approve', {
      method: 'POST',
    }),
  fundWallets: () =>
    requestJson<{ fundedCount: number; txHashes: string[] }>('/api/wallets/fund', {
      method: 'POST',
    }),
  fundTokenWallets: () =>
    requestJson<{ fundedCount: number; txHashes: string[] }>('/api/wallets/fund-tokens', {
      method: 'POST',
    }),
  transferFromFunder: (payload: {
    walletIndices: number[];
    asset: 'BNB' | 'TOKEN_A' | 'TOKEN_B';
    amount: string;
    mode: 'FIXED' | 'TOP_UP_TO';
  }) =>
    requestJson<{ results: BatchTxItemResult[] }>('/api/wallets/transfer', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  collectToFunder: (payload: {
    walletIndices: number[];
    asset: 'BNB' | 'TOKEN_A' | 'TOKEN_B';
    leaveAmount: string;
  }) =>
    requestJson<{ results: BatchTxItemResult[] }>('/api/wallets/collect', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getTrades: (limit = 100, signal?: AbortSignal) =>
    requestJson<TradeRecord[]>(`/api/trades?limit=${limit}`, { signal }),
  getLogs: (limit = 100, signal?: AbortSignal) =>
    requestJson<EngineLog[]>(`/api/logs?limit=${limit}`, { signal }),
};
