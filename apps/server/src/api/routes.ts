import type { ServerResponse } from 'node:http';
import type { FastifyInstance } from 'fastify';
import { z, ZodError } from 'zod';
import { tradingConfigSchema } from '../store/storage.js';
import { envEditableSchema } from '../store/envOverrideStore.js';
import { instanceNameSchema, type TradingInstance, type TradingInstances } from '../engine/tradingInstances.js';

declare module 'fastify' {
  interface FastifyRequest {
    tradingInstance: TradingInstance;
  }
}

const importWalletsSchema = z.object({
  keysText: z.string().min(1, '请填入至少一个私钥'),
  mode: z.enum(['append', 'replace']).default('append'),
});

const removeWalletsSchema = z.object({
  addresses: z.array(z.string()).min(1, '请选择要移除的钱包'),
});

const setFunderSchema = z.object({
  privateKey: z.string().nullable(),
});

const transferSchema = z.object({
  walletIndices: z.array(z.number().int().positive()).min(1, '请选择至少一个目标钱包'),
  asset: z.enum(['BNB', 'TOKEN_A', 'TOKEN_B']),
  amount: z.string().refine((v) => Number(v) > 0, '数量必须大于 0'),
  mode: z.enum(['FIXED', 'TOP_UP_TO']).default('FIXED'),
});

const collectSchema = z.object({
  walletIndices: z.array(z.number().int().positive()).min(1, '请选择至少一个待归集钱包'),
  asset: z.enum(['BNB', 'TOKEN_A', 'TOKEN_B']),
  leaveAmount: z.string().refine((v) => Number(v) >= 0, '保留数量不能为负数'),
});

export function registerApiRoutes(app: FastifyInstance, getInstances: () => TradingInstances | undefined): void {
  function instances() {
    const ready = getInstances();
    if (!ready) throw Object.assign(new Error('交易工作台正在初始化'), { statusCode: 503 });
    return ready;
  }

  app.addHook('onRequest', async (req, reply) => {
    if (!req.url.startsWith('/api/')) return;
    reply.header('Cache-Control', 'no-store');
    if (req.headers.origin && req.headers.origin !== `${req.protocol}://${req.host}`) {
      return reply.status(403).send({ error: '请从交易工作台访问此接口' });
    }
  });
  app.get('/api/health', async () => {
    instances();
    return { ok: true, timestamp: new Date().toISOString() };
  });

  app.get('/api/instances', async () => instances().list());
  app.post('/api/instances', async (req, reply) => {
    const body = z.object({ name: instanceNameSchema }).safeParse(req.body);
    if (!body.success) {
      return reply.status(400).send({ error: body.error.issues[0]?.message ?? '实例名称无效' });
    }
    return reply.status(201).send(instances().create(body.data.name));
  });

  const streams = new Set<ServerResponse>();
  app.decorateRequest('tradingInstance');
  app.addHook('preClose', async () => {
    getInstances()?.stopAll();
    for (const stream of streams) stream.end();
  });

  app.register(async (scope) => {
    scope.addHook('onRequest', async (req) => {
      req.tradingInstance = instances().defaultInstance;
    });
    registerTradingRoutes(scope, streams);
  }, { prefix: '/api' });

  app.register(async (scope) => {
    scope.addHook('onRequest', async (req, reply) => {
      const { instanceId } = req.params as { instanceId: string };
      const instance = instances().get(instanceId);
      if (!instance) return reply.status(404).send({ error: '交易实例不存在' });
      req.tradingInstance = instance;
    });
    registerTradingRoutes(scope, streams);
  }, { prefix: '/api/instances/:instanceId' });
}

function registerTradingRoutes(app: FastifyInstance, streams: Set<ServerResponse>): void {
  app.get('/overview', async (req) => {
    const { engine } = req.tradingInstance;
    const query = req.query as { refresh?: string };
    if (query.refresh === '1') {
      await engine.refreshChainState().catch(() => undefined);
    }
    return engine.getOverview();
  });

  app.get('/config', async (req) => {
    const { engine } = req.tradingInstance;
    return engine.getConfig();
  });

  app.get('/env', async (req) => {
    const { engine } = req.tradingInstance;
    return engine.getOverview().env;
  });

  app.put('/env', async (req, reply) => {
    const { engine } = req.tradingInstance;
    try {
      const parsed = envEditableSchema.parse(req.body);
      return await engine.updateEnvOverrides(parsed);
    } catch (err) {
      if (err instanceof ZodError) {
        return reply.status(400).send({
          error: '环境参数校验失败',
          details: err.errors.map((e) => `${e.path.join('.')}: ${e.message}`),
        });
      }
      return reply.status(400).send({
        error: err instanceof Error ? err.message : '保存环境覆盖失败',
      });
    }
  });

  app.delete('/env', async (req, reply) => {
    const { engine } = req.tradingInstance;
    try {
      return await engine.resetEnvOverrides();
    } catch (err) {
      return reply.status(400).send({
        error: err instanceof Error ? err.message : '恢复默认环境参数失败',
      });
    }
  });

  app.put('/config', async (req, reply) => {
    const { engine } = req.tradingInstance;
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

  app.post('/engine/start', async (req, reply) => {
    const { engine } = req.tradingInstance;
    try {
      await engine.start();
      return engine.getOverview();
    } catch (err) {
      return reply.status(400).send({
        error: err instanceof Error ? err.message : '启动引擎失败',
      });
    }
  });

  app.post('/engine/stop', async (req) => {
    const { engine } = req.tradingInstance;
    engine.stop('控制台手动停止');
    return engine.getOverview();
  });

  app.post('/pool/lock-price', async (req, reply) => {
    const { engine } = req.tradingInstance;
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

  app.post('/pool/detect-tax', async (req, reply) => {
    const { engine } = req.tradingInstance;
    try {
      return await engine.detectPoolTaxes();
    } catch (err) {
      return reply.status(400).send({
        error: err instanceof Error ? err.message : '探测税率失败',
      });
    }
  });

  app.get('/wallets', async (req) => {
    const { engine } = req.tradingInstance;
    return engine.getWalletsCached();
  });

  app.post('/wallets/refresh', async (req, reply) => {
    const { engine } = req.tradingInstance;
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

  app.post('/wallets/import', async (req, reply) => {
    const { engine } = req.tradingInstance;
    try {
      const body = importWalletsSchema.parse(req.body);
      const rawKeys = body.keysText
        .split(/[\s,;]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      return await engine.importWallets(rawKeys, body.mode);
    } catch (err) {
      return reply.status(400).send({
        error: err instanceof Error ? err.message : '导入钱包失败',
      });
    }
  });

  app.post('/wallets/remove', async (req, reply) => {
    const { engine } = req.tradingInstance;
    try {
      const body = removeWalletsSchema.parse(req.body);
      return await engine.removeWallets(body.addresses);
    } catch (err) {
      return reply.status(400).send({
        error: err instanceof Error ? err.message : '移除钱包失败',
      });
    }
  });

  app.post('/wallets/funder', async (req, reply) => {
    const { engine } = req.tradingInstance;
    try {
      const body = setFunderSchema.parse(req.body);
      return await engine.setFunderPrivateKey(body.privateKey);
    } catch (err) {
      return reply.status(400).send({
        error: err instanceof Error ? err.message : '设置补给主钱包失败',
      });
    }
  });

  app.post('/wallets/approve', async (req, reply) => {
    const { engine } = req.tradingInstance;
    try {
      return await engine.approveAllWallets();
    } catch (err) {
      return reply.status(400).send({
        error: err instanceof Error ? err.message : '批量授权失败',
      });
    }
  });

  app.post('/wallets/fund', async (req, reply) => {
    const { engine } = req.tradingInstance;
    try {
      return await engine.fundLowGasWallets();
    } catch (err) {
      return reply.status(400).send({
        error: err instanceof Error ? err.message : 'Gas 补给失败',
      });
    }
  });

  app.post('/wallets/fund-tokens', async (req, reply) => {
    const { engine } = req.tradingInstance;
    try {
      return await engine.fundLowTokenWallets();
    } catch (err) {
      return reply.status(400).send({
        error: err instanceof Error ? err.message : 'AB 代币补给失败',
      });
    }
  });

  app.post('/wallets/transfer', async (req, reply) => {
    const { engine } = req.tradingInstance;
    try {
      const body = transferSchema.parse(req.body);
      const results = await engine.transferFromFunder(body);
      return { results };
    } catch (err) {
      return reply.status(400).send({
        error: err instanceof Error ? err.message : '主动转账失败',
      });
    }
  });

  app.post('/wallets/collect', async (req, reply) => {
    const { engine } = req.tradingInstance;
    try {
      const body = collectSchema.parse(req.body);
      const results = await engine.collectToFunder(body);
      return { results };
    } catch (err) {
      return reply.status(400).send({
        error: err instanceof Error ? err.message : '钱包归集失败',
      });
    }
  });

  app.get('/trades', async (req) => {
    const { store } = req.tradingInstance;
    const query = req.query as { limit?: string };
    const limit = Math.min(Math.max(Number(query.limit || 100), 1), 500);
    return store.readRecentTrades(limit);
  });

  app.get('/logs', async (req) => {
    const { store } = req.tradingInstance;
    const query = req.query as { limit?: string };
    const limit = Math.min(Math.max(Number(query.limit || 120), 1), 500);
    return store.readRecentLogs(limit);
  });

  app.get('/events', async (req, reply) => {
    const { engine } = req.tradingInstance;
    reply.hijack();
    streams.add(reply.raw);
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-store',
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

    reply.raw.once('close', () => {
      streams.delete(reply.raw);
      clearInterval(heartbeat);
      engine.off('overview', onOverview);
      engine.off('wallets', onWallets);
      engine.off('trade', onTrade);
      engine.off('log', onLog);
    });
  });
}
