import { ethers } from 'ethers';
import {
  ERC20_ABI,
  MULTICALL3_ABI,
  MULTICALL3_ADDRESS,
  PANCAKE_V2_FACTORY_ABI,
  PANCAKE_V2_PAIR_ABI,
  PANCAKE_V2_ROUTER_ABI,
  TAX_PROBE_ABI,
} from './abis.js';
import { RpcManager } from './rpcClient.js';
import type { LoadedEnv } from '../config/env.js';
import type { WalletIdentity, WalletStore } from '../store/walletStore.js';
import type {
  EnvValidationResult,
  FunderSnapshot,
  PoolSnapshot,
  TokenMeta,
  TradeSide,
  TradingConfig,
  WalletSnapshot,
} from '../types.js';

export interface SwapExecutionResult {
  amountInFormatted: string;
  amountOutFormatted: string;
  gasUsed: string;
  gasCostBnb: string;
  txHash: string;
  priceAInB: string;
}

export type TransferAsset = 'BNB' | 'TOKEN_A' | 'TOKEN_B';

export interface BatchTxItemResult {
  walletIndex: number;
  address: string;
  status: 'SUCCESS' | 'SKIPPED' | 'FAILED';
  txHash?: string;
  amount?: string;
  reason?: string;
}

export interface DetectedTaxResult {
  tokenABuyTaxBps: number | null;
  tokenASellTaxBps: number | null;
  tokenBBuyTaxBps: number | null;
  tokenBSellTaxBps: number | null;
  method: string;
  notes: string[];
}

export class PancakeService {
  private env: LoadedEnv;
  private rpc: RpcManager;
  private readonly walletStore: WalletStore;
  private tokenAMeta: TokenMeta | null = null;
  private tokenBMeta: TokenMeta | null = null;
  private resolvedPairAddress: string | null = null;

  constructor(env: LoadedEnv, walletStore: WalletStore) {
    this.env = env;
    this.walletStore = walletStore;
    this.rpc = new RpcManager(env.rpcUrl, env.fallbackRpcUrl, env.chainId);
  }

  reloadEnv(nextEnv: LoadedEnv): void {
    this.env = nextEnv;
    this.rpc = new RpcManager(nextEnv.rpcUrl, nextEnv.fallbackRpcUrl, nextEnv.chainId);
    this.tokenAMeta = null;
    this.tokenBMeta = null;
    this.resolvedPairAddress = null;
  }

  getEnvValidation(): EnvValidationResult {
    const wallets = this.walletStore.getWallets();
    const missingItems = [...this.env.validation.missingItems];
    const funderConfigured = this.walletStore.getFunderPrivateKey() !== null;
    if (wallets.length === 0) {
      missingItems.push('尚未导入交易钱包（请在“钱包资产”导入 1–200 个钱包）');
    }
    if (this.env.profile === 'instance' && !funderConfigured) {
      missingItems.push('尚未配置主钱包（请在“钱包资产”导入）');
    }
    return {
      ...this.env.validation,
      configured: missingItems.length === 0,
      missingItems,
      walletCount: wallets.length,
      funderConfigured,
    };
  }

  isConfigured(): boolean {
    return this.getEnvValidation().configured;
  }

  areContractsConfigured(): boolean {
    return this.env.validation.missingItems.length === 0;
  }

  getWalletsMeta(): WalletIdentity[] {
    return this.walletStore.getWallets();
  }

  getFunderAddress(): string | null {
    return this.walletStore.getFunderAddress();
  }

  private getSigner(privateKey: string, provider: ethers.JsonRpcProvider): ethers.Wallet {
    return new ethers.Wallet(privateKey, provider);
  }

  async ensureTokenMetadata(): Promise<{ tokenA: TokenMeta; tokenB: TokenMeta }> {
    if (this.tokenAMeta && this.tokenBMeta) {
      return { tokenA: this.tokenAMeta, tokenB: this.tokenBMeta };
    }
    return this.rpc.withReadProvider(async (provider) => {
      const cA = new ethers.Contract(this.env.tokenAAddress, ERC20_ABI, provider);
      const cB = new ethers.Contract(this.env.tokenBAddress, ERC20_ABI, provider);
      const [symA, decA, symB, decB] = await Promise.all([
        cA.symbol() as Promise<string>,
        cA.decimals() as Promise<bigint | number>,
        cB.symbol() as Promise<string>,
        cB.decimals() as Promise<bigint | number>,
      ]);
      this.tokenAMeta = {
        address: this.env.tokenAAddress,
        symbol: symA,
        decimals: Number(decA),
      };
      this.tokenBMeta = {
        address: this.env.tokenBAddress,
        symbol: symB,
        decimals: Number(decB),
      };
      return { tokenA: this.tokenAMeta, tokenB: this.tokenBMeta };
    });
  }

  async resolvePairAddress(): Promise<string> {
    if (this.resolvedPairAddress) return this.resolvedPairAddress;
    if (this.env.pairAddress) {
      this.resolvedPairAddress = this.env.pairAddress;
      return this.resolvedPairAddress;
    }
    return this.rpc.withReadProvider(async (provider) => {
      const router = new ethers.Contract(this.env.routerAddress, PANCAKE_V2_ROUTER_ABI, provider);
      const factoryAddr = (await router.factory()) as string;
      const factory = new ethers.Contract(factoryAddr, PANCAKE_V2_FACTORY_ABI, provider);
      const pairAddr = (await factory.getPair(
        this.env.tokenAAddress,
        this.env.tokenBAddress
      )) as string;
      if (!pairAddr || pairAddr === ethers.ZeroAddress) {
        throw new Error('未在 Factory 中找到 TokenA-TokenB 的 V2 流动性池，请检查地址');
      }
      this.resolvedPairAddress = ethers.getAddress(pairAddr);
      return this.resolvedPairAddress;
    });
  }

  async getPoolSnapshot(): Promise<PoolSnapshot> {
    const [{ tokenA, tokenB }, pairAddress] = await Promise.all([
      this.ensureTokenMetadata(),
      this.resolvePairAddress(),
    ]);

    return this.rpc.withReadProvider(async (provider) => {
      const pair = new ethers.Contract(pairAddress, PANCAKE_V2_PAIR_ABI, provider);
      const [token0, reserves] = await Promise.all([
        pair.token0() as Promise<string>,
        pair.getReserves() as Promise<[bigint, bigint, number]>,
      ]);
      const isTokenAToken0 = token0.toLowerCase() === tokenA.address.toLowerCase();
      const rawReserveA = isTokenAToken0 ? reserves[0] : reserves[1];
      const rawReserveB = isTokenAToken0 ? reserves[1] : reserves[0];

      const reserveA = Number(ethers.formatUnits(rawReserveA, tokenA.decimals));
      const reserveB = Number(ethers.formatUnits(rawReserveB, tokenB.decimals));

      if (reserveA <= 0 || reserveB <= 0) {
        throw new Error('当前池子储备量为 0，无法计算价格');
      }

      const priceAInB = reserveB / reserveA;
      const priceBInA = reserveA / reserveB;

      return {
        pairAddress,
        tokenA,
        tokenB,
        reserveA: reserveA.toFixed(6),
        reserveB: reserveB.toFixed(6),
        priceAInB: priceAInB.toFixed(8),
        priceBInA: priceBInA.toFixed(8),
        updatedAt: new Date().toISOString(),
      };
    });
  }

  private buildWalletSnapshot(
    w: WalletIdentity,
    raw: { bnbWei: bigint; balA: bigint; balB: bigint; allowA: bigint; allowB: bigint },
    config: TradingConfig,
    pool: PoolSnapshot,
    walletStats: Record<string, { tradeCount: number; lastTradeAt: string | null }>
  ): WalletSnapshot {
    const priceAInB = Number(pool.priceAInB);
    const minGas = Number(config.minWalletGasBnb);

    const bnb = Number(ethers.formatEther(raw.bnbWei));
    const numA = Number(ethers.formatUnits(raw.balA, pool.tokenA.decimals));
    const numB = Number(ethers.formatUnits(raw.balB, pool.tokenB.decimals));
    const valAInB = numA * priceAInB;
    const totalVal = valAInB + numB;
    const shareAPct = totalVal > 0 ? Math.round((valAInB / totalVal) * 1000) / 10 : 0;
    const shareBPct = totalVal > 0 ? Math.round((100 - shareAPct) * 10) / 10 : 0;

    const lowGas = bnb < minGas;
    const needsApprove = raw.allowA === 0n || raw.allowB === 0n;
    const emptyTokens = totalVal <= 0;

    let status: WalletSnapshot['status'] = 'READY';
    if (lowGas) status = 'LOW_GAS';
    else if (needsApprove) status = 'NEEDS_APPROVE';
    else if (emptyTokens) status = 'EMPTY_TOKENS';

    const stat = walletStats[w.address.toLowerCase()];

    return {
      index: w.index,
      address: w.address,
      bnbBalance: bnb.toFixed(5),
      tokenABalance: numA.toFixed(4),
      tokenBBalance: numB.toFixed(4),
      allowanceA: ethers.formatUnits(raw.allowA, pool.tokenA.decimals),
      allowanceB: ethers.formatUnits(raw.allowB, pool.tokenB.decimals),
      shareAPct,
      shareBPct,
      lowGas,
      needsApprove,
      tradeCount: stat?.tradeCount ?? 0,
      lastTradeAt: stat?.lastTradeAt ?? null,
      status,
    };
  }

  async getWalletsSnapshot(
    config: TradingConfig,
    pool: PoolSnapshot,
    walletStats: Record<string, { tradeCount: number; lastTradeAt: string | null }>
  ): Promise<WalletSnapshot[]> {
    const wallets = this.walletStore.getWallets();
    if (wallets.length === 0) return [];

    const { tokenA, tokenB } = pool;
    const erc20Iface = new ethers.Interface(ERC20_ABI);
    const mcIface = new ethers.Interface(MULTICALL3_ABI);

    try {
      return await this.rpc.withReadProvider(async (provider) => {
        const mc = new ethers.Contract(MULTICALL3_ADDRESS, MULTICALL3_ABI, provider);
        const results: WalletSnapshot[] = [];
        const chunkSize = 40;

        for (let offset = 0; offset < wallets.length; offset += chunkSize) {
          const chunk = wallets.slice(offset, offset + chunkSize);
          const calls: { target: string; allowFailure: boolean; callData: string }[] = [];

          for (const w of chunk) {
            calls.push({
              target: MULTICALL3_ADDRESS,
              allowFailure: false,
              callData: mcIface.encodeFunctionData('getEthBalance', [w.address]),
            });
            calls.push({
              target: tokenA.address,
              allowFailure: false,
              callData: erc20Iface.encodeFunctionData('balanceOf', [w.address]),
            });
            calls.push({
              target: tokenB.address,
              allowFailure: false,
              callData: erc20Iface.encodeFunctionData('balanceOf', [w.address]),
            });
            calls.push({
              target: tokenA.address,
              allowFailure: false,
              callData: erc20Iface.encodeFunctionData('allowance', [
                w.address,
                this.env.routerAddress,
              ]),
            });
            calls.push({
              target: tokenB.address,
              allowFailure: false,
              callData: erc20Iface.encodeFunctionData('allowance', [
                w.address,
                this.env.routerAddress,
              ]),
            });
          }

          const rawResults = (await mc.aggregate3.staticCall(calls)) as {
            success: boolean;
            returnData: string;
          }[];

          for (let i = 0; i < chunk.length; i++) {
            const base = i * 5;
            const bnbWei = BigInt(
              mcIface.decodeFunctionResult('getEthBalance', rawResults[base].returnData)[0]
            );
            const balA = BigInt(
              erc20Iface.decodeFunctionResult('balanceOf', rawResults[base + 1].returnData)[0]
            );
            const balB = BigInt(
              erc20Iface.decodeFunctionResult('balanceOf', rawResults[base + 2].returnData)[0]
            );
            const allowA = BigInt(
              erc20Iface.decodeFunctionResult('allowance', rawResults[base + 3].returnData)[0]
            );
            const allowB = BigInt(
              erc20Iface.decodeFunctionResult('allowance', rawResults[base + 4].returnData)[0]
            );

            results.push(
              this.buildWalletSnapshot(
                chunk[i],
                { bnbWei, balA, balB, allowA, allowB },
                config,
                pool,
                walletStats
              )
            );
          }
        }
        return results;
      });
    } catch {
      // 回退到限流分块查询，兼容无 Multicall3 的私有链
      return this.rpc.withReadProvider(async (provider) => {
        const cA = new ethers.Contract(tokenA.address, ERC20_ABI, provider);
        const cB = new ethers.Contract(tokenB.address, ERC20_ABI, provider);
        const results: WalletSnapshot[] = [];
        const batchSize = 2;

        for (let offset = 0; offset < wallets.length; offset += batchSize) {
          const chunk = wallets.slice(offset, offset + batchSize);
          const part = await Promise.all(
            chunk.map(async (w) => {
              const [bnbWei, balA, balB, allowA, allowB] = await Promise.all([
                provider.getBalance(w.address),
                cA.balanceOf(w.address) as Promise<bigint>,
                cB.balanceOf(w.address) as Promise<bigint>,
                cA.allowance(w.address, this.env.routerAddress) as Promise<bigint>,
                cB.allowance(w.address, this.env.routerAddress) as Promise<bigint>,
              ]);
              return this.buildWalletSnapshot(
                w,
                { bnbWei, balA, balB, allowA, allowB },
                config,
                pool,
                walletStats
              );
            })
          );
          results.push(...part);
        }
        return results;
      });
    }
  }

  async getFunderSnapshot(): Promise<FunderSnapshot> {
    const funderAddress = this.walletStore.getFunderAddress();
    if (!funderAddress) {
      return {
        configured: false,
        address: null,
        bnbBalance: '0',
        tokenABalance: '0',
        tokenBBalance: '0',
      };
    }
    const { tokenA, tokenB } = await this.ensureTokenMetadata();
    const mcIface = new ethers.Interface(MULTICALL3_ABI);
    const erc20Iface = new ethers.Interface(ERC20_ABI);

    try {
      return await this.rpc.withReadProvider(async (provider) => {
        const mc = new ethers.Contract(MULTICALL3_ADDRESS, MULTICALL3_ABI, provider);
        const rawResults = (await mc.aggregate3.staticCall([
          {
            target: MULTICALL3_ADDRESS,
            allowFailure: false,
            callData: mcIface.encodeFunctionData('getEthBalance', [funderAddress]),
          },
          {
            target: tokenA.address,
            allowFailure: false,
            callData: erc20Iface.encodeFunctionData('balanceOf', [funderAddress]),
          },
          {
            target: tokenB.address,
            allowFailure: false,
            callData: erc20Iface.encodeFunctionData('balanceOf', [funderAddress]),
          },
        ])) as { success: boolean; returnData: string }[];

        const bnbWei = BigInt(
          mcIface.decodeFunctionResult('getEthBalance', rawResults[0].returnData)[0]
        );
        const balA = BigInt(
          erc20Iface.decodeFunctionResult('balanceOf', rawResults[1].returnData)[0]
        );
        const balB = BigInt(
          erc20Iface.decodeFunctionResult('balanceOf', rawResults[2].returnData)[0]
        );
        return {
          configured: true,
          address: funderAddress,
          bnbBalance: Number(ethers.formatEther(bnbWei)).toFixed(5),
          tokenABalance: Number(ethers.formatUnits(balA, tokenA.decimals)).toFixed(4),
          tokenBBalance: Number(ethers.formatUnits(balB, tokenB.decimals)).toFixed(4),
        };
      });
    } catch {
      return this.rpc.withReadProvider(async (provider) => {
        const cA = new ethers.Contract(tokenA.address, ERC20_ABI, provider);
        const cB = new ethers.Contract(tokenB.address, ERC20_ABI, provider);
        const bnbWei = await provider.getBalance(funderAddress);
        const balA = (await cA.balanceOf(funderAddress)) as bigint;
        const balB = (await cB.balanceOf(funderAddress)) as bigint;
        return {
          configured: true,
          address: funderAddress,
          bnbBalance: Number(ethers.formatEther(bnbWei)).toFixed(5),
          tokenABalance: Number(ethers.formatUnits(balA, tokenA.decimals)).toFixed(4),
          tokenBBalance: Number(ethers.formatUnits(balB, tokenB.decimals)).toFixed(4),
        };
      });
    }
  }

  async approveWalletIfNeeded(walletIndex: number): Promise<string[]> {
    const wallet = this.walletStore.getWallets().find((w) => w.index === walletIndex);
    if (!wallet) throw new Error(`未找到钱包 #${walletIndex}`);
    const { tokenA, tokenB } = await this.ensureTokenMetadata();

    return this.rpc.runWalletExclusive(wallet.address, async (provider) => {
      const signer = this.getSigner(wallet.privateKey, provider);
      const cA = new ethers.Contract(tokenA.address, ERC20_ABI, signer);
      const cB = new ethers.Contract(tokenB.address, ERC20_ABI, signer);

      const [allowA, allowB] = await Promise.all([
        cA.allowance(wallet.address, this.env.routerAddress) as Promise<bigint>,
        cB.allowance(wallet.address, this.env.routerAddress) as Promise<bigint>,
      ]);

      const txHashes: string[] = [];
      const minThreshold = ethers.parseUnits('1000000', 18);

      if (allowA < minThreshold) {
        const txA = await cA.approve(this.env.routerAddress, ethers.MaxUint256);
        await txA.wait(1, 45_000);
        txHashes.push(txA.hash);
      }
      if (allowB < minThreshold) {
        const txB = await cB.approve(this.env.routerAddress, ethers.MaxUint256);
        await txB.wait(1, 45_000);
        txHashes.push(txB.hash);
      }
      return txHashes;
    });
  }

  async quoteSwap(
    side: TradeSide,
    amountInDecimal: string,
    pool: PoolSnapshot,
    config?: TradingConfig
  ): Promise<{ amountInWei: bigint; expectedOutWei: bigint; expectedOutFormatted: string }> {
    const tokenIn = side === 'SELL_A' ? pool.tokenA : pool.tokenB;
    const tokenOut = side === 'SELL_A' ? pool.tokenB : pool.tokenA;
    const amountInWei = ethers.parseUnits(
      Number(amountInDecimal).toFixed(Math.min(tokenIn.decimals, 8)),
      tokenIn.decimals
    );

    if (amountInWei <= 0n) {
      throw new Error('交易输入金额必须大于 0');
    }

    const amounts = await this.rpc.withReadProvider(async (provider) => {
      const router = new ethers.Contract(this.env.routerAddress, PANCAKE_V2_ROUTER_ABI, provider);
      return (await router.getAmountsOut(amountInWei, [
        tokenIn.address,
        tokenOut.address,
      ])) as bigint[];
    });

    const rawOutWei = amounts[1];
    let effectiveTaxBps = 0;
    if (config) {
      effectiveTaxBps =
        side === 'BUY_A'
          ? config.tokenBSellTaxBps + config.tokenABuyTaxBps
          : config.tokenASellTaxBps + config.tokenBBuyTaxBps;
    }
    const netOutWei =
      (rawOutWei * BigInt(Math.max(100, 10000 - effectiveTaxBps))) / 10000n;
    const expectedOutFormatted = Number(
      ethers.formatUnits(netOutWei, tokenOut.decimals)
    ).toFixed(6);

    return { amountInWei, expectedOutWei: rawOutWei, expectedOutFormatted };
  }

  async executeSwap(
    walletIndex: number,
    side: TradeSide,
    amountInDecimal: string,
    config: TradingConfig,
    pool: PoolSnapshot
  ): Promise<SwapExecutionResult> {
    const wallet = this.walletStore.getWallets().find((w) => w.index === walletIndex);
    if (!wallet) throw new Error(`未找到钱包 #${walletIndex}`);

    const tokenIn = side === 'SELL_A' ? pool.tokenA : pool.tokenB;
    const tokenOut = side === 'SELL_A' ? pool.tokenB : pool.tokenA;
    const { amountInWei, expectedOutWei } = await this.quoteSwap(side, amountInDecimal, pool, config);

    const effectiveTaxBps =
      side === 'BUY_A'
        ? config.tokenBSellTaxBps + config.tokenABuyTaxBps
        : config.tokenASellTaxBps + config.tokenBBuyTaxBps;

    const totalDeductionBps = Math.min(4900, effectiveTaxBps + config.maxSlippageBps);
    const amountOutMin =
      (expectedOutWei * BigInt(10000 - totalDeductionBps)) / 10000n;
    const safeAmountOutMin = amountOutMin > 0n ? amountOutMin : 1n;

    return this.rpc.runWalletExclusive(wallet.address, async (provider) => {
      const feeData = await provider.getFeeData();
      const gasPrice = feeData.gasPrice ?? ethers.parseUnits('1', 'gwei');
      const gasPriceGwei = Number(ethers.formatUnits(gasPrice, 'gwei'));
      if (gasPriceGwei > config.maxGasPriceGwei) {
        throw new Error(
          `当前链上 Gas (${gasPriceGwei.toFixed(2)} Gwei) 超过上限 ${config.maxGasPriceGwei} Gwei`
        );
      }

      const signer = this.getSigner(wallet.privateKey, provider);
      const tokenInContract = new ethers.Contract(tokenIn.address, ERC20_ABI, signer);
      const tokenOutContract = new ethers.Contract(tokenOut.address, ERC20_ABI, provider);

      const [currentAllowance, balOutBefore] = await Promise.all([
        tokenInContract.allowance(wallet.address, this.env.routerAddress) as Promise<bigint>,
        tokenOutContract.balanceOf(wallet.address) as Promise<bigint>,
      ]);

      if (currentAllowance < amountInWei) {
        const approveTx = await tokenInContract.approve(
          this.env.routerAddress,
          ethers.MaxUint256,
          { gasPrice }
        );
        await approveTx.wait(1, 45_000);
      }

      const router = new ethers.Contract(this.env.routerAddress, PANCAKE_V2_ROUTER_ABI, signer);
      const deadline = Math.floor(Date.now() / 1000) + 180;

      let tx: ethers.ContractTransactionResponse;
      try {
        if (config.useFeeOnTransferRouter) {
          tx = await router.swapExactTokensForTokensSupportingFeeOnTransferTokens(
            amountInWei,
            safeAmountOutMin,
            [tokenIn.address, tokenOut.address],
            wallet.address,
            deadline,
            { gasPrice }
          );
        } else {
          tx = await router.swapExactTokensForTokens(
            amountInWei,
            safeAmountOutMin,
            [tokenIn.address, tokenOut.address],
            wallet.address,
            deadline,
            { gasPrice }
          );
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('INSUFFICIENT_OUTPUT_AMOUNT')) {
          throw new Error(
            `兑换输出不足 (INSUFFICIENT_OUTPUT_AMOUNT)：当前预扣税率 ${(effectiveTaxBps / 100).toFixed(2)}% + 滑点 ${(config.maxSlippageBps / 100).toFixed(2)}%，请开启“兼容转账税路由”或点击“探测税率”校准`
          );
        }
        throw err;
      }

      const receipt = await tx.wait(1, 45_000);
      if (!receipt || receipt.status !== 1) {
        throw new Error(`交易回执状态异常: ${tx.hash}`);
      }

      const balOutAfter = (await tokenOutContract.balanceOf(wallet.address)) as bigint;
      const actualReceived =
        balOutAfter > balOutBefore ? balOutAfter - balOutBefore : expectedOutWei;

      const gasUsed = receipt.gasUsed ?? 0n;
      const effectiveGasPrice = receipt.gasPrice ?? gasPrice;
      const gasCostWei = gasUsed * effectiveGasPrice;

      return {
        amountInFormatted: Number(ethers.formatUnits(amountInWei, tokenIn.decimals)).toFixed(6),
        amountOutFormatted: Number(
          ethers.formatUnits(actualReceived, tokenOut.decimals)
        ).toFixed(6),
        gasUsed: gasUsed.toString(),
        gasCostBnb: Number(ethers.formatEther(gasCostWei)).toFixed(6),
        txHash: tx.hash,
        priceAInB: pool.priceAInB,
      };
    });
  }

  private async probeDirectionalTaxBps(
    side: TradeSide,
    wallet: WalletIdentity,
    amountInDecimal: string,
    pool: PoolSnapshot
  ): Promise<number | null> {
    const tokenIn = side === 'SELL_A' ? pool.tokenA : pool.tokenB;
    const tokenOut = side === 'SELL_A' ? pool.tokenB : pool.tokenA;
    const amountInWei = ethers.parseUnits(
      Number(amountInDecimal).toFixed(Math.min(tokenIn.decimals, 8)),
      tokenIn.decimals
    );
    if (amountInWei <= 0n) return null;

    return this.rpc.withReadProvider(async (provider) => {
      const router = new ethers.Contract(this.env.routerAddress, PANCAKE_V2_ROUTER_ABI, provider);
      const amounts = (await router.getAmountsOut(amountInWei, [
        tokenIn.address,
        tokenOut.address,
      ])) as bigint[];
      const expectedOutWei = amounts[1];
      if (expectedOutWei <= 0n) return null;

      const signer = this.getSigner(wallet.privateKey, provider);
      const routerWithSigner = new ethers.Contract(
        this.env.routerAddress,
        PANCAKE_V2_ROUTER_ABI,
        signer
      );
      const deadline = Math.floor(Date.now() / 1000) + 180;

      const canPass = async (deductBps: number): Promise<boolean> => {
        const minOut = (expectedOutWei * BigInt(10000 - deductBps)) / 10000n;
        try {
          await routerWithSigner.swapExactTokensForTokensSupportingFeeOnTransferTokens.staticCall(
            amountInWei,
            minOut > 0n ? minOut : 1n,
            [tokenIn.address, tokenOut.address],
            wallet.address,
            deadline
          );
          return true;
        } catch {
          return false;
        }
      };

      // 先测试 0 税率是否能直接过
      if (await canPass(10)) return 0;
      if (!(await canPass(3000))) return null;

      let low = 10;
      let high = 3000;
      for (let i = 0; i < 8; i++) {
        const mid = Math.floor((low + high) / 2);
        if (await canPass(mid)) {
          high = mid;
        } else {
          low = mid + 1;
        }
      }
      // 四舍五入到最接近的 25 bps
      return Math.ceil(high / 25) * 25;
    });
  }

  async detectPoolTaxes(wallets: WalletSnapshot[], pool: PoolSnapshot): Promise<DetectedTaxResult> {
    const notes: string[] = [];
    let tokenABuyTaxBps: number | null = null;
    let tokenASellTaxBps: number | null = null;
    let tokenBBuyTaxBps: number | null = null;
    let tokenBSellTaxBps: number | null = null;

    // 1. 尝试读取代币合约公开税率 getter（最佳努力）
    const probeTokenGetters = async (tokenAddr: string, symbol: string) => {
      return this.rpc.withReadProvider(async (provider) => {
        const c = new ethers.Contract(tokenAddr, TAX_PROBE_ABI, provider);
        const tryCall = async (fn: string): Promise<number | null> => {
          try {
            const val = (await c[fn]()) as bigint;
            return Number(val);
          } catch {
            return null;
          }
        };
        const [buyTax, sellTax, buyFee, sellFee, totalFee, taxFee, denom] = await Promise.all([
          tryCall('buyTax'),
          tryCall('sellTax'),
          tryCall('buyFee'),
          tryCall('sellFee'),
          tryCall('totalFee'),
          tryCall('_taxFee'),
          tryCall('feeDenominator'),
        ]);
        const divisor = denom && denom >= 100 ? denom : 100;
        const toBps = (raw: number | null) => {
          if (raw === null || raw < 0) return null;
          if (divisor === 10000) return raw;
          if (divisor === 1000) return raw * 10;
          if (raw <= 30 && divisor === 100) return raw * 100;
          if (raw <= 3000) return raw;
          return null;
        };
        const b = toBps(buyTax ?? buyFee ?? totalFee ?? taxFee);
        const s = toBps(sellTax ?? sellFee ?? totalFee ?? taxFee);
        if (b !== null || s !== null) {
          notes.push(`${symbol} 合约公开函数读取成功`);
        }
        return { buyBps: b, sellBps: s };
      });
    };

    const [probeA, probeB] = await Promise.all([
      probeTokenGetters(pool.tokenA.address, pool.tokenA.symbol),
      probeTokenGetters(pool.tokenB.address, pool.tokenB.symbol),
    ]);
    tokenABuyTaxBps = probeA.buyBps;
    tokenASellTaxBps = probeA.sellBps;
    tokenBBuyTaxBps = probeB.buyBps;
    tokenBSellTaxBps = probeB.sellBps;

    // 2. 通过 staticCall 二分模拟实测路径总损耗（最准确）
    const identities = this.walletStore.getWallets();
    const buyCandidate = wallets.find((w) => !w.needsApprove && Number(w.tokenBBalance) > 0.01);
    if (buyCandidate) {
      const id = identities.find((x) => x.index === buyCandidate.index);
      if (id) {
        const testAmt = Math.min(Number(buyCandidate.tokenBBalance) * 0.2, 5).toFixed(4);
        const buyPathBps = await this.probeDirectionalTaxBps('BUY_A', id, testAmt, pool).catch(
          () => null
        );
        if (buyPathBps !== null) {
          tokenABuyTaxBps = Math.max(0, buyPathBps - (tokenBSellTaxBps ?? 0));
          notes.push(`买入 ${pool.tokenA.symbol} 路径实测税率约 ${(buyPathBps / 100).toFixed(2)}%`);
        }
      }
    } else {
      notes.push(`暂无已授权且持有 ${pool.tokenB.symbol} 的钱包用于模拟买入测税`);
    }

    const sellCandidate = wallets.find((w) => !w.needsApprove && Number(w.tokenABalance) > 0.01);
    if (sellCandidate) {
      const id = identities.find((x) => x.index === sellCandidate.index);
      if (id) {
        const testAmt = Math.min(Number(sellCandidate.tokenABalance) * 0.2, 5).toFixed(4);
        const sellPathBps = await this.probeDirectionalTaxBps('SELL_A', id, testAmt, pool).catch(
          () => null
        );
        if (sellPathBps !== null) {
          tokenASellTaxBps = Math.max(0, sellPathBps - (tokenBBuyTaxBps ?? 0));
          notes.push(`卖出 ${pool.tokenA.symbol} 路径实测税率约 ${(sellPathBps / 100).toFixed(2)}%`);
        }
      }
    } else {
      notes.push(`暂无已授权且持有 ${pool.tokenA.symbol} 的钱包用于模拟卖出测税`);
    }

    return {
      tokenABuyTaxBps,
      tokenASellTaxBps,
      tokenBBuyTaxBps,
      tokenBSellTaxBps,
      method: 'contract_probe + staticCall_binary_search',
      notes,
    };
  }

  async topUpWalletGas(targetAddress: string, targetBnbStr: string): Promise<string | null> {
    const funderKey = this.walletStore.getFunderPrivateKey();
    const funderAddress = this.walletStore.getFunderAddress();
    if (!funderKey || !funderAddress) {
      return null;
    }
    const targetWei = ethers.parseEther(targetBnbStr);
    return this.rpc.runWalletExclusive(funderAddress, async (provider) => {
      const currentBal = await provider.getBalance(targetAddress);
      if (currentBal >= targetWei) {
        return null;
      }
      const delta = targetWei - currentBal;
      const funderBal = await provider.getBalance(funderAddress);
      if (funderBal <= delta + ethers.parseEther('0.002')) {
        throw new Error('补给主钱包 BNB 余额不足，无法分发 Gas');
      }
      const signer = this.getSigner(funderKey, provider);
      const tx = await signer.sendTransaction({
        to: targetAddress,
        value: delta,
      });
      await tx.wait(1, 45_000);
      return tx.hash;
    });
  }

  async topUpWalletToken(
    targetAddress: string,
    tokenMeta: TokenMeta,
    minBalanceStr: string,
    targetBalanceStr: string
  ): Promise<{ txHash: string; amountTransferred: string } | null> {
    const funderKey = this.walletStore.getFunderPrivateKey();
    const funderAddress = this.walletStore.getFunderAddress();
    if (!funderKey || !funderAddress) {
      return null;
    }

    const scale = Math.min(tokenMeta.decimals, 8);
    const minWei = ethers.parseUnits(Number(minBalanceStr).toFixed(scale), tokenMeta.decimals);
    const targetWei = ethers.parseUnits(
      Number(targetBalanceStr).toFixed(scale),
      tokenMeta.decimals
    );

    if (targetWei <= 0n || targetWei < minWei) {
      return null;
    }

    return this.rpc.runWalletExclusive(funderAddress, async (provider) => {
      const signer = this.getSigner(funderKey, provider);
      const token = new ethers.Contract(tokenMeta.address, ERC20_ABI, signer);
      const currentBal = (await token.balanceOf(targetAddress)) as bigint;

      const shouldTopUp = minWei === 0n ? currentBal === 0n : currentBal < minWei;
      if (!shouldTopUp || currentBal >= targetWei) {
        return null;
      }

      const delta = targetWei - currentBal;
      const [funderTokenBal, funderBnbBal] = await Promise.all([
        token.balanceOf(funderAddress) as Promise<bigint>,
        provider.getBalance(funderAddress),
      ]);

      if (funderBnbBal < ethers.parseEther('0.0005')) {
        throw new Error('补给主钱包 BNB 不足，无法支付代币转账 Gas');
      }
      if (funderTokenBal < delta) {
        throw new Error(
          `补给主钱包 ${tokenMeta.symbol} 余额不足（需要 ${ethers.formatUnits(delta, tokenMeta.decimals)}，当前 ${ethers.formatUnits(funderTokenBal, tokenMeta.decimals)}）`
        );
      }

      const tx = await token.transfer(targetAddress, delta);
      await tx.wait(1, 45_000);
      return {
        txHash: tx.hash,
        amountTransferred: Number(ethers.formatUnits(delta, tokenMeta.decimals)).toFixed(4),
      };
    });
  }

  /**
   * 补给主钱包主动向指定钱包批量转账 BNB / Token A / Token B
   */
  async transferFromFunder(params: {
    walletIndices: number[];
    asset: TransferAsset;
    amountStr: string;
    mode: 'FIXED' | 'TOP_UP_TO';
  }): Promise<BatchTxItemResult[]> {
    const funderKey = this.walletStore.getFunderPrivateKey();
    const funderAddress = this.walletStore.getFunderAddress();
    if (!funderKey || !funderAddress) {
      throw new Error('未配置补给主钱包私钥，无法发起主动转账');
    }

    const { tokenA, tokenB } = await this.ensureTokenMetadata();
    const wallets = this.walletStore.getWallets();
    const targets = wallets.filter((w) => params.walletIndices.includes(w.index));
    if (targets.length === 0) {
      throw new Error('未选择任何有效目标钱包');
    }

    const results: BatchTxItemResult[] = [];
    const tokenMeta = params.asset === 'TOKEN_A' ? tokenA : params.asset === 'TOKEN_B' ? tokenB : null;
    const decimals = tokenMeta ? tokenMeta.decimals : 18;
    const targetWei = ethers.parseUnits(
      Number(params.amountStr).toFixed(Math.min(decimals, 8)),
      decimals
    );

    if (targetWei <= 0n) {
      throw new Error('转账数量必须大于 0');
    }

    await this.rpc.runWalletExclusive(funderAddress, async (provider) => {
      const signer = this.getSigner(funderKey, provider);
      const tokenContract = tokenMeta
        ? new ethers.Contract(tokenMeta.address, ERC20_ABI, signer)
        : null;

      for (const w of targets) {
        try {
          let sendWei = targetWei;
          if (params.mode === 'TOP_UP_TO') {
            const current = tokenContract
              ? ((await tokenContract.balanceOf(w.address)) as bigint)
              : await provider.getBalance(w.address);
            if (current >= targetWei) {
              results.push({
                walletIndex: w.index,
                address: w.address,
                status: 'SKIPPED',
                reason: '当前余额已达到或超过目标值',
              });
              continue;
            }
            sendWei = targetWei - current;
          }

          if (tokenContract) {
            const tx = await tokenContract.transfer(w.address, sendWei);
            await tx.wait(1, 45_000);
            results.push({
              walletIndex: w.index,
              address: w.address,
              status: 'SUCCESS',
              txHash: tx.hash,
              amount: Number(ethers.formatUnits(sendWei, decimals)).toFixed(4),
            });
          } else {
            const tx = await signer.sendTransaction({ to: w.address, value: sendWei });
            await tx.wait(1, 45_000);
            results.push({
              walletIndex: w.index,
              address: w.address,
              status: 'SUCCESS',
              txHash: tx.hash,
              amount: Number(ethers.formatEther(sendWei)).toFixed(5),
            });
          }
        } catch (err) {
          results.push({
            walletIndex: w.index,
            address: w.address,
            status: 'FAILED',
            reason: err instanceof Error ? err.message : String(err),
          });
        }
      }
    });

    return results;
  }

  /**
   * 从选定钱包反向归集 BNB / Token A / Token B 至补给主钱包
   */
  async collectToFunder(params: {
    walletIndices: number[];
    asset: TransferAsset;
    leaveAmountStr: string;
  }): Promise<BatchTxItemResult[]> {
    const funderAddress = this.walletStore.getFunderAddress();
    if (!funderAddress) {
      throw new Error('未配置补给主钱包地址，无法归集');
    }

    const { tokenA, tokenB } = await this.ensureTokenMetadata();
    const wallets = this.walletStore.getWallets();
    const targets = wallets.filter((w) => params.walletIndices.includes(w.index));
    if (targets.length === 0) {
      throw new Error('未选择任何待归集钱包');
    }

    const tokenMeta = params.asset === 'TOKEN_A' ? tokenA : params.asset === 'TOKEN_B' ? tokenB : null;
    const decimals = tokenMeta ? tokenMeta.decimals : 18;
    const leaveNum = Math.max(0, Number(params.leaveAmountStr) || 0);
    const leaveWei = ethers.parseUnits(leaveNum.toFixed(Math.min(decimals, 8)), decimals);

    const results: BatchTxItemResult[] = [];
    const concurrency = 4;

    const processOne = async (w: WalletIdentity): Promise<BatchTxItemResult> => {
      return this.rpc.runWalletExclusive(w.address, async (provider) => {
        try {
          const signer = this.getSigner(w.privateKey, provider);
          const feeData = await provider.getFeeData();
          const gasPrice = feeData.gasPrice ?? ethers.parseUnits('1', 'gwei');

          if (tokenMeta) {
            const token = new ethers.Contract(tokenMeta.address, ERC20_ABI, signer);
            const [bal, bnbBal] = await Promise.all([
              token.balanceOf(w.address) as Promise<bigint>,
              provider.getBalance(w.address),
            ]);
            if (bal <= leaveWei) {
              return {
                walletIndex: w.index,
                address: w.address,
                status: 'SKIPPED',
                reason: '代币余额未超过保留阈值',
              };
            }
            if (bnbBal < ethers.parseEther('0.0002')) {
              return {
                walletIndex: w.index,
                address: w.address,
                status: 'FAILED',
                reason: 'BNB Gas 不足，无法发送代币归集交易',
              };
            }
            const sendWei = bal - leaveWei;
            const tx = await token.transfer(funderAddress, sendWei, { gasPrice });
            await tx.wait(1, 45_000);
            return {
              walletIndex: w.index,
              address: w.address,
              status: 'SUCCESS',
              txHash: tx.hash,
              amount: Number(ethers.formatUnits(sendWei, decimals)).toFixed(4),
            };
          } else {
            const bnbBal = await provider.getBalance(w.address);
            const gasCostBuffer = 21000n * gasPrice * 13n / 10n;
            const reserveTotal = leaveWei + gasCostBuffer;
            if (bnbBal <= reserveTotal) {
              return {
                walletIndex: w.index,
                address: w.address,
                status: 'SKIPPED',
                reason: 'BNB 余额扣除预留及 Gas 费后无可归集余额',
              };
            }
            const sendWei = bnbBal - reserveTotal;
            const tx = await signer.sendTransaction({
              to: funderAddress,
              value: sendWei,
              gasLimit: 21000n,
              gasPrice,
            });
            await tx.wait(1, 45_000);
            return {
              walletIndex: w.index,
              address: w.address,
              status: 'SUCCESS',
              txHash: tx.hash,
              amount: Number(ethers.formatEther(sendWei)).toFixed(5),
            };
          }
        } catch (err) {
          return {
            walletIndex: w.index,
            address: w.address,
            status: 'FAILED',
            reason: err instanceof Error ? err.message : String(err),
          };
        }
      });
    };

    for (let i = 0; i < targets.length; i += concurrency) {
      const batch = targets.slice(i, i + concurrency);
      const part = await Promise.all(batch.map((w) => processOne(w)));
      results.push(...part);
    }

    return results;
  }
}
