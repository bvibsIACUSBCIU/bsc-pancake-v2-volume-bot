import { useCallback, useEffect, useRef, useState } from 'react';
import type { createInstanceApi } from '../api/client';
import type {
  EngineLog,
  OverviewResponse,
  TradeRecord,
  TradingConfig,
  WalletSnapshot,
} from '../types';

const HISTORY_LIMIT = 150;
type Resource = 'overview' | 'wallets' | 'trades' | 'logs';
type Connection = 'connecting' | 'live' | 'reconnecting';

function mergeHistory<T extends { id: string; timestamp: string }>(
  current: T[] | null,
  incoming: T[]
): T[] {
  const byId = new Map((current ?? []).map((item) => [item.id, item]));
  for (const item of incoming) byId.set(item.id, item);
  return Array.from(byId.values())
    .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))
    .slice(0, HISTORY_LIMIT);
}

export function useConsoleData(api: ReturnType<typeof createInstanceApi>) {
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [wallets, setWallets] = useState<WalletSnapshot[] | null>(null);
  const [trades, setTrades] = useState<TradeRecord[] | null>(null);
  const [logs, setLogs] = useState<EngineLog[] | null>(null);
  const [connection, setConnection] = useState<Connection>('connecting');
  const [errors, setErrors] = useState<Partial<Record<Resource, string>>>({});
  const [attempt, setAttempt] = useState(0);
  const refreshCached = useRef<() => void>(() => {});
  const version = useRef({ overview: 0, wallets: 0 });

  const acceptOverview = useCallback((value: OverviewResponse) => {
    version.current.overview++;
    setOverview(value);
  }, []);
  const acceptWallets = useCallback((value: WalletSnapshot[]) => {
    version.current.wallets++;
    setWallets(value);
  }, []);
  const acceptConfig = (config: TradingConfig) => {
    version.current.overview++;
    setOverview((current) => current && { ...current, config });
  };
  // A slow command response can arrive after a newer stream event or another command.
  const beginSnapshot = () => {
    const start = { ...version.current };
    return {
      overview: (value: OverviewResponse) => {
        if (start.overview === version.current.overview) acceptOverview(value);
        else refreshCached.current();
      },
      wallets: (value: WalletSnapshot[]) => {
        if (start.wallets === version.current.wallets) acceptWallets(value);
      },
      config: (value: TradingConfig) => {
        if (start.overview === version.current.overview) acceptConfig(value);
        else refreshCached.current();
      },
    };
  };

  useEffect(() => {
    let active = true;
    let interrupted = false;
    let source: EventSource | undefined;
    let request: AbortController | undefined;
    setConnection('connecting');

    function clearError(key: Resource) {
      setErrors((previous) => {
        if (!(key in previous)) return previous;
        const next = { ...previous };
        delete next[key];
        return next;
      });
    }

    function load(refreshChain: boolean) {
      request?.abort();
      request = new AbortController();
      const { signal } = request;
      const start = { ...version.current };
      async function read<T>(key: Resource, promise: Promise<T>, apply: (data: T) => void) {
        try {
          const value = await promise;
          if (!active || signal.aborted) return;
          if ((key === 'overview' || key === 'wallets') && start[key] !== version.current[key])
            return;
          apply(value);
          clearError(key);
        } catch (error) {
          if (!active || signal.aborted) return;
          if ((key === 'overview' || key === 'wallets') && start[key] !== version.current[key])
            return;
          const message = error instanceof Error ? error.message : '读取失败';
          setErrors((previous) => ({ ...previous, [key]: message }));
        }
      }
      void read('overview', api.getOverview(refreshChain, signal), acceptOverview);
      void read('wallets', api.getWallets(signal), acceptWallets);
      void read('trades', api.getTrades(HISTORY_LIMIT, signal), (items) =>
        setTrades((prev) => mergeHistory(prev, items))
      );
      void read('logs', api.getLogs(HISTORY_LIMIT, signal), (items) =>
        setLogs((prev) => mergeHistory(prev, items))
      );
    }

    // Defer opening the stream so StrictMode's discarded mount makes no requests.
    const timer = window.setTimeout(() => {
      load(true);
      refreshCached.current = () => load(false);
      source = new EventSource(api.eventsUrl);
      source.onopen = () => {
        if (!active) return;
        setConnection('live');
        if (interrupted) load(false);
        interrupted = false;
      };
      source.onerror = () => {
        if (!active) return;
        interrupted = true;
        setConnection('reconnecting');
      };
      function listen<T>(event: string, key: Resource, apply: (value: T) => void) {
        source?.addEventListener(event, (message) => {
          if (!active) return;
          try {
            const value = JSON.parse((message as MessageEvent<string>).data) as T;
            apply(value);
            if (key === 'overview' || key === 'wallets') clearError(key);
          } catch {
            setErrors((previous) => ({ ...previous, [key]: '实时数据格式异常' }));
          }
        });
      }
      listen('overview', 'overview', acceptOverview);
      listen('wallets', 'wallets', acceptWallets);
      listen<TradeRecord>('trade', 'trades', (item) =>
        setTrades((prev) => mergeHistory(prev, [item]))
      );
      listen<EngineLog>('log', 'logs', (item) => setLogs((prev) => mergeHistory(prev, [item])));
    }, 0);

    return () => {
      active = false;
      window.clearTimeout(timer);
      request?.abort();
      source?.close();
      refreshCached.current = () => {};
    };
  }, [api, attempt, acceptOverview, acceptWallets]);

  return {
    overview,
    wallets,
    trades,
    logs,
    connection,
    errors,
    beginSnapshot,
    retry: () => setAttempt((n) => n + 1),
    reloadCached: () => refreshCached.current(),
  };
}
