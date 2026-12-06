import { useEffect, useState } from 'react';
import { createInstanceApi } from '../api/client';
import type { OverviewResponse, TradingInstanceInfo } from '../types';

const REFRESH_INTERVAL = 10_000;
const REQUEST_TIMEOUT = 8_000;
const MAX_CONCURRENT_REQUESTS = 4;

export interface InstanceSnapshot {
  overview?: OverviewResponse;
  readAt?: string;
  error?: string;
}

export function useInstanceSnapshots(instances: TradingInstanceInfo[]) {
  const [snapshots, setSnapshots] = useState(() => new Map<string, InstanceSnapshot>());
  const [reading, setReading] = useState(true);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const lifecycle = new AbortController();
    let timer: ReturnType<typeof setTimeout>;

    async function read(id: string) {
      const request = new AbortController();
      const cancel = () => request.abort();
      lifecycle.signal.addEventListener('abort', cancel, { once: true });
      const timeout = setTimeout(cancel, REQUEST_TIMEOUT);
      let snapshot: InstanceSnapshot;
      try {
        const overview = await createInstanceApi(id).getOverview(false, request.signal);
        if (!overview?.env || !overview.engine || !overview.config || !overview.dailyStats) {
          throw new Error('实例快照格式异常');
        }
        snapshot = { overview, readAt: new Date().toISOString(), error: undefined };
      } catch (error) {
        snapshot = {
          error: request.signal.aborted
            ? '读取超时'
            : error instanceof Error
              ? error.message
              : '读取实例失败',
        };
      } finally {
        clearTimeout(timeout);
        lifecycle.signal.removeEventListener('abort', cancel);
      }
      if (!lifecycle.signal.aborted) {
        setSnapshots((previous) => new Map(previous).set(id, { ...previous.get(id), ...snapshot }));
      }
    }

    async function refresh() {
      setReading(true);
      const pending = instances.values();
      async function readNext() {
        for (const { id } of pending) {
          if (lifecycle.signal.aborted) return;
          await read(id);
        }
      }
      await Promise.all(
        Array.from({ length: Math.min(instances.length, MAX_CONCURRENT_REQUESTS) }, readNext)
      );
      if (lifecycle.signal.aborted) return;
      setReading(false);
      timer = setTimeout(refresh, REFRESH_INTERVAL);
    }

    timer = setTimeout(refresh, 0);
    return () => {
      clearTimeout(timer);
      lifecycle.abort();
    };
  }, [instances, attempt]);

  return {
    snapshots,
    reading,
    refresh: () => {
      setReading(true);
      setAttempt((previous) => previous + 1);
    },
  };
}
