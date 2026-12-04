import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { ethers } from 'ethers';
import type { EnvValidationResult } from '../types.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const REPO_ROOT = path.resolve(__dirname, '../../../../');
export const DATA_DIR = path.join(REPO_ROOT, 'data');

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';
const DEFAULT_ROUTER = '0x10ED43C718714eb63d5aA57B78B54704E256024E';

export interface LoadedEnv {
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

export function loadEnvConfig(): LoadedEnv {
  const envPath = path.join(REPO_ROOT, '.env');
  if (fs.existsSync(envPath)) {
    dotenv.config({ path: envPath });
  }

  const port = Number(process.env.PORT || 3001);
  const host = process.env.HOST?.trim() || '127.0.0.1';
  const rpcUrl = process.env.BSC_RPC_URL?.trim() || 'https://bsc-dataseed.binance.org/';
  const fallbackRpcUrl = process.env.BSC_RPC_FALLBACK_URL?.trim() || null;
  const chainId = Number(process.env.CHAIN_ID || 56);

  const routerRaw = process.env.PANCAKE_V2_ROUTER?.trim() || DEFAULT_ROUTER;
  const tokenARaw = process.env.TOKEN_A_ADDRESS?.trim() || ZERO_ADDRESS;
  const tokenBRaw = process.env.TOKEN_B_ADDRESS?.trim() || ZERO_ADDRESS;
  const pairRaw = process.env.PAIR_ADDRESS?.trim() || '';

  const rawKeys = (process.env.WALLET_PRIVATE_KEYS || '')
    .split(',')
    .map((item) => normalizePrivateKey(item))
    .filter((item): item is string => item !== null);

  const funderKey = process.env.FUNDER_PRIVATE_KEY
    ? normalizePrivateKey(process.env.FUNDER_PRIVATE_KEY)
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
  if (rawKeys.length === 0) {
    missingItems.push('WALLET_PRIVATE_KEYS 尚未配置有效私钥（建议配置 10 个钱包）');
  }

  const configured = missingItems.length === 0;

  return {
    port: Number.isFinite(port) && port > 0 ? port : 3001,
    host,
    rpcUrl,
    fallbackRpcUrl,
    chainId: Number.isFinite(chainId) && chainId > 0 ? chainId : 56,
    routerAddress: isValidNonZeroAddress(routerRaw) ? ethers.getAddress(routerRaw) : routerRaw,
    tokenAAddress: isValidNonZeroAddress(tokenARaw) ? ethers.getAddress(tokenARaw) : tokenARaw,
    tokenBAddress: isValidNonZeroAddress(tokenBRaw) ? ethers.getAddress(tokenBRaw) : tokenBRaw,
    pairAddress: isValidNonZeroAddress(pairRaw) ? ethers.getAddress(pairRaw) : null,
    walletPrivateKeys: rawKeys,
    funderPrivateKey: funderKey,
    validation: {
      configured,
      missingItems,
      rpcUrl,
      fallbackRpcUrl,
      chainId: Number.isFinite(chainId) && chainId > 0 ? chainId : 56,
      routerAddress: isValidNonZeroAddress(routerRaw) ? ethers.getAddress(routerRaw) : routerRaw,
      tokenAAddress: isValidNonZeroAddress(tokenARaw) ? ethers.getAddress(tokenARaw) : tokenARaw,
      tokenBAddress: isValidNonZeroAddress(tokenBRaw) ? ethers.getAddress(tokenBRaw) : tokenBRaw,
      pairAddress: isValidNonZeroAddress(pairRaw) ? ethers.getAddress(pairRaw) : null,
      walletCount: rawKeys.length,
      funderConfigured: funderKey !== null,
    },
  };
}
