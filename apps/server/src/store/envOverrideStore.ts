import fs from 'node:fs';
import path from 'node:path';
import { ethers } from 'ethers';
import { z } from 'zod';
import { DATA_DIR } from '../config/env.js';
import type { EnvEditableConfig } from '../types.js';
import { ensurePrivateDirectory, writePrivateText } from './privateData.js';

const zeroAddress = '0x0000000000000000000000000000000000000000';

const evmAddressOrZero = z
  .string()
  .trim()
  .refine((val) => ethers.isAddress(val), { message: '合约地址格式无效' });

const optionalAddress = z
  .string()
  .trim()
  .refine((val) => val === '' || ethers.isAddress(val), { message: 'Pair 地址格式无效' });

export const envEditableSchema = z
  .object({
    rpcUrl: z
      .string()
      .trim()
      .refine((val) => /^https?:\/\/.+/i.test(val), { message: '主 RPC 地址必须以 http(s):// 开头' }),
    fallbackRpcUrl: z.string().trim(),
    chainId: z.number().int().min(1).max(10_000_000),
    routerAddress: evmAddressOrZero,
    tokenAAddress: evmAddressOrZero,
    tokenBAddress: evmAddressOrZero,
    pairAddress: optionalAddress,
  })
  .refine(
    (cfg) => cfg.tokenAAddress === zeroAddress || cfg.tokenAAddress.toLowerCase() !== cfg.tokenBAddress.toLowerCase(),
    { message: 'Token A 与 Token B 合约地址不能相同', path: ['tokenBAddress'] }
  );

export class EnvOverrideStore {
  private readonly filePath: string;

  constructor(dataDir = DATA_DIR) {
    this.filePath = path.join(dataDir, 'env-overrides.json');
    ensurePrivateDirectory(dataDir);
  }

  load(): Partial<EnvEditableConfig> | null {
    if (!fs.existsSync(this.filePath)) return null;
    try {
      const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as EnvEditableConfig;
      const parsed = envEditableSchema.safeParse(raw);
      return parsed.success ? parsed.data : null;
    } catch {
      return null;
    }
  }

  save(config: EnvEditableConfig): EnvEditableConfig {
    const validated = envEditableSchema.parse(config);
    const normalized: EnvEditableConfig = {
      ...validated,
      routerAddress: ethers.getAddress(validated.routerAddress),
      tokenAAddress: ethers.getAddress(validated.tokenAAddress),
      tokenBAddress: ethers.getAddress(validated.tokenBAddress),
      pairAddress: validated.pairAddress ? ethers.getAddress(validated.pairAddress) : '',
    };
    writePrivateText(this.filePath, JSON.stringify(normalized, null, 2));
    return normalized;
  }

  clear(): void {
    if (fs.existsSync(this.filePath)) {
      fs.unlinkSync(this.filePath);
    }
  }
}
