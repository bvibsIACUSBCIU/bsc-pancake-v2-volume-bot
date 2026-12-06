import type {
  EngineLog,
  EnvEditableConfig,
  OverviewResponse,
  TradeRecord,
  TradingConfig,
  TradingInstanceInfo,
  WalletSnapshot,
} from '../types';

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

export const instancesApi = {
  list: (signal?: AbortSignal) => requestJson<TradingInstanceInfo[]>('/api/instances', { signal }),
  create: (name: string) => requestJson<TradingInstanceInfo>('/api/instances', {
    method: 'POST',
    body: JSON.stringify({ name }),
  }),
};

export function createInstanceApi(instanceId: string) {
  const base = `/api/instances/${encodeURIComponent(instanceId)}`;
  const request = <T>(path: string, options?: RequestInit) => requestJson<T>(base + path, options);
  return {
    eventsUrl: `${base}/events`,
    getOverview: (refresh = false, signal?: AbortSignal) =>
      request<OverviewResponse>(`/overview${refresh ? '?refresh=1' : ''}`, { signal }),
    saveConfig: (config: TradingConfig) =>
      request<TradingConfig>('/config', {
        method: 'PUT',
        body: JSON.stringify(config),
      }),
    saveEnvConfig: (config: EnvEditableConfig) =>
      request<OverviewResponse>('/env', {
        method: 'PUT',
        body: JSON.stringify(config),
      }),
    resetEnvConfig: () =>
      request<OverviewResponse>('/env', {
        method: 'DELETE',
      }),
    startEngine: () => request<OverviewResponse>('/engine/start', { method: 'POST' }),
    stopEngine: () => request<OverviewResponse>('/engine/stop', { method: 'POST' }),
    lockPoolPrice: () =>
      request<{ priceAInB: string; config: TradingConfig }>('/pool/lock-price', {
        method: 'POST',
      }),
    detectPoolTaxes: () =>
      request<DetectedTaxResult>('/pool/detect-tax', { method: 'POST' }),
    getWallets: (signal?: AbortSignal) => request<WalletSnapshot[]>('/wallets', { signal }),
    refreshWallets: () =>
      request<{ overview: OverviewResponse; wallets: WalletSnapshot[] }>('/wallets/refresh', {
        method: 'POST',
      }),
    importWallets: (keysText: string, mode: 'append' | 'replace') =>
      request<{
        importedCount: number;
        skippedInvalid: number;
        duplicates: number;
        totalCount: number;
      }>('/wallets/import', {
        method: 'POST',
        body: JSON.stringify({ keysText, mode }),
      }),
    removeWallets: (addresses: string[]) =>
      request<{ removed: number; totalCount: number }>('/wallets/remove', {
        method: 'POST',
        body: JSON.stringify({ addresses }),
      }),
    setFunderKey: (privateKey: string | null) =>
      request<{ address: string | null }>('/wallets/funder', {
        method: 'POST',
        body: JSON.stringify({ privateKey }),
      }),
    approveWallets: () =>
      request<{ approvedWallets: number; txHashes: string[] }>('/wallets/approve', {
        method: 'POST',
      }),
    fundWallets: () =>
      request<{ fundedCount: number; txHashes: string[] }>('/wallets/fund', {
        method: 'POST',
      }),
    fundTokenWallets: () =>
      request<{ fundedCount: number; txHashes: string[] }>('/wallets/fund-tokens', {
        method: 'POST',
      }),
    transferFromFunder: (payload: {
      walletIndices: number[];
      asset: 'BNB' | 'TOKEN_A' | 'TOKEN_B';
      amount: string;
      mode: 'FIXED' | 'TOP_UP_TO';
    }) =>
      request<{ results: BatchTxItemResult[] }>('/wallets/transfer', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    collectToFunder: (payload: {
      walletIndices: number[];
      asset: 'BNB' | 'TOKEN_A' | 'TOKEN_B';
      leaveAmount: string;
    }) =>
      request<{ results: BatchTxItemResult[] }>('/wallets/collect', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    getTrades: (limit = 100, signal?: AbortSignal) =>
      request<TradeRecord[]>(`/trades?limit=${limit}`, { signal }),
    getLogs: (limit = 100, signal?: AbortSignal) =>
      request<EngineLog[]>(`/logs?limit=${limit}`, { signal }),
  };
}
