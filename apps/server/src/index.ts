import fs from 'node:fs';
import path from 'node:path';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import { loadEnvConfig, REPO_ROOT } from './config/env.js';
import { LocalStore } from './store/storage.js';
import { PancakeService } from './chain/pancakeService.js';
import { TradingEngine } from './engine/tradingEngine.js';
import { registerApiRoutes } from './api/routes.js';

async function bootstrap(): Promise<void> {
  const env = loadEnvConfig();
  const store = new LocalStore();
  const pancake = new PancakeService(env);
  const engine = new TradingEngine(env, store, pancake);

  const app = Fastify({ logger: false });

  app.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, done) => {
    const text = typeof body === 'string' ? body.trim() : '';
    if (!text) {
      done(null, {});
      return;
    }
    try {
      done(null, JSON.parse(text));
    } catch (err) {
      done(err as Error, undefined);
    }
  });

  await app.register(cors, { origin: true });
  registerApiRoutes(app, engine, store);

  const webDistDir = path.join(REPO_ROOT, 'apps', 'web', 'dist');
  if (fs.existsSync(webDistDir)) {
    await app.register(fastifyStatic, {
      root: webDistDir,
      prefix: '/',
    });

    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/')) {
        return reply.status(404).send({ error: 'API 路由不存在' });
      }
      return reply.sendFile('index.html');
    });
  }

  // 启动时尝试刷新一次链上快照（若尚未配置 .env 也不会阻塞服务启动）
  if (pancake.isConfigured()) {
    engine.refreshChainState().catch((err) => {
      console.warn('[初始化链上查询警告]', err instanceof Error ? err.message : String(err));
    });
  } else {
    // 填充占位钱包列表（如已配置部分私钥）
    engine.refreshChainState().catch(() => undefined);
  }

  const shutdown = async () => {
    engine.stop('进程退出');
    await app.close();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());

  await app.listen({ port: env.port, host: env.host });
  console.log(`后端服务已启动: http://${env.host}:${env.port}`);
}

bootstrap().catch((err) => {
  console.error('服务启动失败:', err);
  process.exit(1);
});
