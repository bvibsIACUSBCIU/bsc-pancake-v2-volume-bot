import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { PancakeService } from '../chain/pancakeService.js';
import { buildLoadedEnv, DATA_DIR } from '../config/env.js';
import { EnvOverrideStore } from '../store/envOverrideStore.js';
import { LocalStore } from '../store/storage.js';
import { WalletStore } from '../store/walletStore.js';
import { writePrivateText } from '../store/privateData.js';
import { TradingEngine } from './tradingEngine.js';

const defaultInstance = { id: 'default', name: '默认实例' };

export const instanceNameSchema = z.string().trim().min(1, '请输入实例名称').max(40, '实例名称最多 40 个字符');

const savedInstancesSchema = z.array(z.object({
  id: z.string().uuid(),
  name: instanceNameSchema,
}));

type InstanceInfo = z.infer<typeof savedInstancesSchema>[number];

export interface TradingInstance {
  engine: TradingEngine;
  store: LocalStore;
}

export class TradingInstances {
  private readonly registryPath: string;
  private readonly instancesDir: string;
  private readonly instances = new Map<string, TradingInstance>();
  private savedInstances: InstanceInfo[];
  readonly defaultInstance: TradingInstance;

  constructor(dataDir = DATA_DIR) {
    this.registryPath = path.join(dataDir, 'instances.json');
    this.instancesDir = path.join(dataDir, 'instances');
    this.savedInstances = fs.existsSync(this.registryPath)
      ? savedInstancesSchema.parse(JSON.parse(fs.readFileSync(this.registryPath, 'utf8')))
      : [];
    this.defaultInstance = this.openInstance(dataDir, 'default');
    this.instances.set(defaultInstance.id, this.defaultInstance);
    for (const { id } of this.savedInstances) {
      this.instances.set(id, this.openInstance(path.join(this.instancesDir, id), 'instance'));
    }
  }

  private openInstance(dataDir: string, profile: 'default' | 'instance'): TradingInstance {
    const envOverrideStore = new EnvOverrideStore(dataDir);
    const env = buildLoadedEnv(envOverrideStore.load(), profile);
    const store = new LocalStore(dataDir);
    const walletStore = new WalletStore(env, dataDir);
    const pancake = new PancakeService(env, walletStore);
    const engine = new TradingEngine(env, store, walletStore, envOverrideStore, pancake);
    return { engine, store };
  }

  list(): InstanceInfo[] {
    return [defaultInstance, ...this.savedInstances];
  }

  get(id: string): TradingInstance | undefined {
    return this.instances.get(id);
  }

  create(name: string): InstanceInfo {
    const info = { id: randomUUID(), name: instanceNameSchema.parse(name) };
    const dataDir = path.join(this.instancesDir, info.id);
    const next = [...this.savedInstances, info];
    try {
      const instance = this.openInstance(dataDir, 'instance');
      writePrivateText(this.registryPath, JSON.stringify(next, null, 2));
      this.instances.set(info.id, instance);
      this.savedInstances = next;
      return info;
    } catch (error) {
      fs.rmSync(dataDir, { recursive: true, force: true });
      throw error;
    }
  }

  stopAll(): void {
    for (const { engine } of this.instances.values()) engine.stop('进程退出');
  }

  async refreshSnapshots(): Promise<void> {
    const pending = this.instances.entries();
    async function refreshNext() {
      for (const [id, { engine }] of pending) {
        await engine.refreshChainState().catch(() => console.warn(`实例 ${id} 的链上快照暂不可用`));
      }
    }
    await Promise.all(Array.from({ length: Math.min(this.instances.size, 4) }, refreshNext));
  }
}
