import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { ethers } from 'ethers';
import { userDataDirectory } from '../store/privateData.js';
import type { EnvEditableConfig, EnvValidationResult } from '../types.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const REPO_ROOT = path.resolve(__dirname, '../../../../');
const dataDirOverride = process.env.TRADING_DATA_DIR?.trim();
export const DATA_DIR = dataDirOverride ? path.resolve(REPO_ROOT, dataDirOverride) : userDataDirectory(REPO_ROOT);
export const LEGACY_DATA_DIR = dataDirOverride ? undefined : path.join(REPO_ROOT, 'data');

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';
const DEFAULT_ROUTER = '0x10ED43C718714eb63d5aA57B78B54704E256024E';

export interface LoadedEnv {
  profile: 'default' | 'instance';
  port: number;
  host: string;
  rpcUrl: string;
  fallbackRpcUrl: string | null;
  chainId: number;
  routerAddress: string;
  tokenAAddress: string;
  tokenBAddress: string;
  pairAddress: string | null;
  walletPrivateKeys: string[];
  funderPrivateKey: string | null;
  overridesActive: boolean;
  envDefaults: EnvEditableConfig;
  validation: EnvValidationResult;
}

function isValidNonZeroAddress(addr: string | undefined): addr is string {
  if (!addr) return false;
  const trimmed = addr.trim();
  return ethers.isAddress(trimmed) && trimmed.toLowerCase() !== ZERO_ADDRESS;
}

function normalizePrivateKey(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const prefixed = trimmed.startsWith('0x') ? trimmed : `0x${trimmed}`;
  if (!/^0x[0-9a-fA-F]{64}$/.test(prefixed)) {
    return null;
  }
  return prefixed;
}

export function buildLoadedEnv(
  overrides?: Partial<EnvEditableConfig> | null,
  profile: LoadedEnv['profile'] = 'default'
): LoadedEnv {
  const envPath = path.join(REPO_ROOT, '.env');
  if (profile === 'default' && fs.existsSync(envPath)) {
    dotenv.config({ path: envPath });
  }

  const port = Number(process.env.PORT || 3001);
  const host = process.env.HOST?.trim() || '127.0.0.1';

  const defaults: NodeJS.ProcessEnv = profile === 'default' ? process.env : {};
  const baseRpcUrl = defaults.BSC_RPC_URL?.trim() || 'https://bsc-dataseed.binance.org/';
  const baseFallbackRpcUrl = defaults.BSC_RPC_FALLBACK_URL?.trim() || '';
  const baseChainId = Number(defaults.CHAIN_ID || 56);
  const baseRouter = defaults.PANCAKE_V2_ROUTER?.trim() || DEFAULT_ROUTER;
  const baseTokenA = defaults.TOKEN_A_ADDRESS?.trim() || ZERO_ADDRESS;
  const baseTokenB = defaults.TOKEN_B_ADDRESS?.trim() || ZERO_ADDRESS;
  const basePair = defaults.PAIR_ADDRESS?.trim() || '';

  const envDefaults: EnvEditableConfig = {
    rpcUrl: baseRpcUrl,
    fallbackRpcUrl: baseFallbackRpcUrl,
    chainId: Number.isFinite(baseChainId) && baseChainId > 0 ? baseChainId : 56,
    routerAddress: isValidNonZeroAddress(baseRouter) ? ethers.getAddress(baseRouter) : baseRouter,
    tokenAAddress: isValidNonZeroAddress(baseTokenA) ? ethers.getAddress(baseTokenA) : baseTokenA,
    tokenBAddress: isValidNonZeroAddress(baseTokenB) ? ethers.getAddress(baseTokenB) : baseTokenB,
    pairAddress: isValidNonZeroAddress(basePair) ? ethers.getAddress(basePair) : basePair,
  };

  const overridesActive = Boolean(overrides);
  const rpcUrl = overrides?.rpcUrl?.trim() || envDefaults.rpcUrl;
  const fallbackRaw =
    overrides?.fallbackRpcUrl !== undefined ? overrides.fallbackRpcUrl : envDefaults.fallbackRpcUrl;
  const fallbackRpcUrl = fallbackRaw.trim() || null;
  const chainId = overrides?.chainId ?? envDefaults.chainId;
  const routerRaw = overrides?.routerAddress?.trim() || envDefaults.routerAddress;
  const tokenARaw = overrides?.tokenAAddress?.trim() || envDefaults.tokenAAddress;
  const tokenBRaw = overrides?.tokenBAddress?.trim() || envDefaults.tokenBAddress;
  const pairRaw =
    overrides?.pairAddress !== undefined ? overrides.pairAddress.trim() : envDefaults.pairAddress;

  const rawKeys = (defaults.WALLET_PRIVATE_KEYS || '')
    .split(',')
    .map((item) => normalizePrivateKey(item))
    .filter((item): item is string => item !== null);

  const funderKey = defaults.FUNDER_PRIVATE_KEY
    ? normalizePrivateKey(defaults.FUNDER_PRIVATE_KEY)
    : null;

  const missingItems: string[] = [];

  if (!rpcUrl) {
    missingItems.push('BSC_RPC_URL 未配置');
  }
  if (!isValidNonZeroAddress(routerRaw)) {
    missingItems.push('PANCAKE_V2_ROUTER 地址无效');
  }
  if (!isValidNonZeroAddress(tokenARaw)) {
    missingItems.push('TOKEN_A_ADDRESS 尚未填入有效的 ERC-20 合约地址');
  }
  if (!isValidNonZeroAddress(tokenBRaw)) {
    missingItems.push('TOKEN_B_ADDRESS 尚未填入有效的 ERC-20 合约地址');
  }
  if (
    isValidNonZeroAddress(tokenARaw) &&
    isValidNonZeroAddress(tokenBRaw) &&
    tokenARaw.toLowerCase() === tokenBRaw.toLowerCase()
  ) {
    missingItems.push('TOKEN_A_ADDRESS 与 TOKEN_B_ADDRESS 不能相同');
  }
  if (pairRaw && !isValidNonZeroAddress(pairRaw)) {
    missingItems.push('PAIR_ADDRESS 格式无效（可留空自动推导）');
  }

  const configured = missingItems.length === 0;
  const routerAddress = isValidNonZeroAddress(routerRaw) ? ethers.getAddress(routerRaw) : routerRaw;
  const tokenAAddress = isValidNonZeroAddress(tokenARaw) ? ethers.getAddress(tokenARaw) : tokenARaw;
  const tokenBAddress = isValidNonZeroAddress(tokenBRaw) ? ethers.getAddress(tokenBRaw) : tokenBRaw;
  const pairAddress = isValidNonZeroAddress(pairRaw) ? ethers.getAddress(pairRaw) : null;

  return {
    profile,
    port: Number.isFinite(port) && port > 0 ? port : 3001,
    host,
    rpcUrl,
    fallbackRpcUrl,
    chainId: Number.isFinite(chainId) && chainId > 0 ? chainId : 56,
    routerAddress,
    tokenAAddress,
    tokenBAddress,
    pairAddress,
    walletPrivateKeys: rawKeys,
    funderPrivateKey: funderKey,
    overridesActive,
    envDefaults,
    validation: {
      configured,
      missingItems,
      rpcUrl,
      fallbackRpcUrl,
      chainId: Number.isFinite(chainId) && chainId > 0 ? chainId : 56,
      routerAddress,
      tokenAAddress,
      tokenBAddress,
      pairAddress,
      walletCount: rawKeys.length,
      funderConfigured: funderKey !== null,
      overridesActive,
      envDefaults,
    },
  };
}

export function loadEnvConfig(): LoadedEnv {
  return buildLoadedEnv(null);
}
