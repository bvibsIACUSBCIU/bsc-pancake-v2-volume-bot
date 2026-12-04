import type { FastifyInstance } from 'fastify';
import { ZodError } from 'zod';
import { tradingConfigSchema, LocalStore } from '../store/storage.js';
import { TradingEngine } from '../engine/tradingEngine.js';

export function registerApiRoutes(
  app: FastifyInstance,
  engine: TradingEngine,
  store: LocalStore
): void {
  app.get('/api/health', async () => {
    return { ok: true, timestamp: new Date().toISOString() };
  });

  app.get('/api/overview', async (req) => {
    const query = req.query as { refresh?: string };
    if (query.refresh === '1') {
      await engine.refreshChainState().catch(() => undefined);
    }
    return engine.getOverview();
  });

  app.get('/api/config', async () => {
    return engine.getConfig();
  });

  app.put('/api/config', async (req, reply) => {
    try {
      const parsed = tradingConfigSchema.parse(req.body);
      const saved = engine.updateConfig(parsed);
      return saved;
    } catch (err) {
      if (err instanceof ZodError) {
        return reply.status(400).send({
          error: '参数校验失败',
          details: err.errors.map((e) => `${e.path.join('.')}: ${e.message}`),
        });
      }
      return reply.status(400).send({
        error: err instanceof Error ? err.message : '保存配置失败',
      });
    }
  });

  app.post('/api/engine/start', async (_req, reply) => {
    try {
      await engine.start();
      return engine.getOverview();
    } catch (err) {
      return reply.status(400).send({
        error: err instanceof Error ? err.message : '启动引擎失败',
      });
    }
  });

  app.post('/api/engine/stop', async () => {
    engine.stop('控制台手动停止');
    return engine.getOverview();
  });

  app.post('/api/pool/lock-price', async (_req, reply) => {
    try {
      const { pool } = await engine.refreshChainState();
      if (!pool) {
        return reply.status(400).send({ error: '尚未获取到池子价格，请先完成环境配置' });
      }
      const next = engine.updateConfig({
        ...engine.getConfig(),
        priceAnchorEnabled: true,
        referencePriceAInB: pool.priceAInB,
      });
      return { priceAInB: pool.priceAInB, config: next };
    } catch (err) {
      return reply.status(400).send({
        error: err instanceof Error ? err.message : '锁定参考价失败',
      });
    }
  });

  app.get('/api/wallets', async () => {
    return engine.getWalletsCached();
  });

  app.post('/api/wallets/refresh', async (_req, reply) => {
    try {
      const result = await engine.refreshChainState();
      return {
        overview: engine.getOverview(),
        wallets: result.wallets,
      };
    } catch (err) {
      return reply.status(400).send({
        error: err instanceof Error ? err.message : '刷新链上资产失败',
      });
    }
  });

  app.post('/api/wallets/approve', async (_req, reply) => {
    try {
      const res = await engine.approveAllWallets();
      return res;
    } catch (err) {
      return reply.status(400).send({
        error: err instanceof Error ? err.message : '批量授权失败',
      });
    }
  });

  app.post('/api/wallets/fund', async (_req, reply) => {
    try {
      const res = await engine.fundLowGasWallets();
      return res;
    } catch (err) {
      return reply.status(400).send({
        error: err instanceof Error ? err.message : 'Gas 补给失败',
      });
    }
  });

  app.post('/api/wallets/fund-tokens', async (_req, reply) => {
    try {
      const res = await engine.fundLowTokenWallets();
      return res;
    } catch (err) {
      return reply.status(400).send({
        error: err instanceof Error ? err.message : 'AB 代币补给失败',
      });
    }
  });

  app.get('/api/trades', async (req) => {
    const query = req.query as { limit?: string };
    const limit = Math.min(Math.max(Number(query.limit || 100), 1), 500);
    return store.readRecentTrades(limit);
  });

  app.get('/api/logs', async (req) => {
    const query = req.query as { limit?: string };
    const limit = Math.min(Math.max(Number(query.limit || 120), 1), 500);
    return store.readRecentLogs(limit);
  });

  app.get('/api/events', async (req, reply) => {
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });

    const sendEvent = (event: string, data: unknown): void => {
      reply.raw.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    sendEvent('overview', engine.getOverview());
    sendEvent('wallets', engine.getWalletsCached());

    const onOverview = (data: unknown) => sendEvent('overview', data);
    const onWallets = (data: unknown) => sendEvent('wallets', data);
    const onTrade = (data: unknown) => sendEvent('trade', data);
    const onLog = (data: unknown) => sendEvent('log', data);

    engine.on('overview', onOverview);
    engine.on('wallets', onWallets);
    engine.on('trade', onTrade);
    engine.on('log', onLog);

    const heartbeat = setInterval(() => {
      reply.raw.write(': heartbeat\n\n');
    }, 15_000);

    req.raw.on('close', () => {
      clearInterval(heartbeat);
      engine.off('overview', onOverview);
      engine.off('wallets', onWallets);
      engine.off('trade', onTrade);
      engine.off('log', onLog);
    });

    return reply;
  });
}
