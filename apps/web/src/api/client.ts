import type { EngineLog, OverviewResponse, TradeRecord, TradingConfig, WalletSnapshot } from '../types';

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
  getOverview: (refresh = false) =>
    requestJson<OverviewResponse>(`/api/overview${refresh ? '?refresh=1' : ''}`),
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
  getWallets: () => requestJson<WalletSnapshot[]>('/api/wallets'),
  refreshWallets: () =>
    requestJson<{ overview: OverviewResponse; wallets: WalletSnapshot[] }>('/api/wallets/refresh', {
      method: 'POST',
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
  getTrades: (limit = 100) => requestJson<TradeRecord[]>(`/api/trades?limit=${limit}`),
  getLogs: (limit = 100) => requestJson<EngineLog[]>(`/api/logs?limit=${limit}`),
};
