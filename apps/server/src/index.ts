import fs from 'node:fs';
import path from 'node:path';
import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import { buildLoadedEnv, DATA_DIR, LEGACY_DATA_DIR, REPO_ROOT } from './config/env.js';
import { TradingInstances } from './engine/tradingInstances.js';
import { registerApiRoutes } from './api/routes.js';
import { prepareDataDirectory } from './store/privateData.js';

async function bootstrap(): Promise<void> {
  const { host, port } = buildLoadedEnv();
  let instances: TradingInstances | undefined;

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

  registerApiRoutes(app, () => instances);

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

  let closing = false;
  const shutdown = async () => {
    if (closing) return;
    closing = true;
    await app.close();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());

  await app.listen({ port, host });
  try {
    prepareDataDirectory(DATA_DIR, LEGACY_DATA_DIR);
    instances = new TradingInstances();
  } catch (error) {
    await app.close();
    throw error;
  }
  console.log(`后端服务已启动: http://${host}:${port}`);
  void instances.refreshSnapshots();
}

bootstrap().catch((err) => {
  console.error('服务启动失败:', err);
  process.exit(1);
});
