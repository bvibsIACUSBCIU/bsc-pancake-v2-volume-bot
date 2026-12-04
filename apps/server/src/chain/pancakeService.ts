import { ethers } from 'ethers';
import {
  ERC20_ABI,
  PANCAKE_V2_FACTORY_ABI,
  PANCAKE_V2_PAIR_ABI,
  PANCAKE_V2_ROUTER_ABI,
} from './abis.js';
import { RpcManager } from './rpcClient.js';
import type { LoadedEnv } from '../config/env.js';
import type {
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

export interface WalletRecord {
  index: number;
  address: string;
  privateKey: string;
}

export class PancakeService {
  private readonly env: LoadedEnv;
  private readonly rpc: RpcManager;
  private readonly wallets: WalletRecord[];
  private readonly funderAddress: string | null;
  private tokenAMeta: TokenMeta | null = null;
  private tokenBMeta: TokenMeta | null = null;
  private resolvedPairAddress: string | null = null;

  constructor(env: LoadedEnv) {
    this.env = env;
    this.rpc = new RpcManager(env.rpcUrl, env.fallbackRpcUrl, env.chainId);
    this.wallets = env.walletPrivateKeys.map((pk, idx) => ({
      index: idx + 1,
      address: new ethers.Wallet(pk).address,
      privateKey: pk,
    }));
    this.funderAddress = env.funderPrivateKey
      ? new ethers.Wallet(env.funderPrivateKey).address
      : null;
  }

  isConfigured(): boolean {
    return this.env.validation.configured;
  }

  getWalletsMeta(): WalletRecord[] {
    return this.wallets;
  }

  getFunderAddress(): string | null {
    return this.funderAddress;
  }

  private getSigner(privateKey: string, provider: ethers.JsonRpcProvider): ethers.Wallet {
    return new ethers.Wallet(privateKey, provider);
  }

  async ensureTokenMetadata(): Promise<{ tokenA: TokenMeta; tokenB: TokenMeta }> {
    if (this.tokenAMeta && this.tokenBMeta) {
      return { tokenA: this.tokenAMeta, tokenB: this.tokenBMeta };
    }
    return this.rpc.withProvider(async (provider) => {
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
    return this.rpc.withProvider(async (provider) => {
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

    return this.rpc.withProvider(async (provider) => {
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

  async getWalletsSnapshot(
    config: TradingConfig,
    pool: PoolSnapshot,
    walletStats: Record<string, { tradeCount: number; lastTradeAt: string | null }>
  ): Promise<WalletSnapshot[]> {
    const { tokenA, tokenB } = pool;
    const priceAInB = Number(pool.priceAInB);
    const minGas = Number(config.minWalletGasBnb);

    return this.rpc.withProvider(async (provider) => {
      const cA = new ethers.Contract(tokenA.address, ERC20_ABI, provider);
      const cB = new ethers.Contract(tokenB.address, ERC20_ABI, provider);

      const snapshots = await Promise.all(
        this.wallets.map(async (w) => {
          const [bnbWei, balA, balB, allowA, allowB] = await Promise.all([
            provider.getBalance(w.address),
            cA.balanceOf(w.address) as Promise<bigint>,
            cB.balanceOf(w.address) as Promise<bigint>,
            cA.allowance(w.address, this.env.routerAddress) as Promise<bigint>,
            cB.allowance(w.address, this.env.routerAddress) as Promise<bigint>,
          ]);

          const bnb = Number(ethers.formatEther(bnbWei));
          const numA = Number(ethers.formatUnits(balA, tokenA.decimals));
          const numB = Number(ethers.formatUnits(balB, tokenB.decimals));
          const valAInB = numA * priceAInB;
          const totalVal = valAInB + numB;
          const shareAPct = totalVal > 0 ? Math.round((valAInB / totalVal) * 1000) / 10 : 0;
          const shareBPct = totalVal > 0 ? Math.round((100 - shareAPct) * 10) / 10 : 0;

          const lowGas = bnb < minGas;
          const needsApprove = allowA === 0n || allowB === 0n;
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
            allowanceA: ethers.formatUnits(allowA, tokenA.decimals),
            allowanceB: ethers.formatUnits(allowB, tokenB.decimals),
            shareAPct,
            shareBPct,
            lowGas,
            needsApprove,
            tradeCount: stat?.tradeCount ?? 0,
            lastTradeAt: stat?.lastTradeAt ?? null,
            status,
          };
        })
      );

      return snapshots;
    });
  }

  async getFunderSnapshot(): Promise<FunderSnapshot> {
    if (!this.funderAddress) {
      return {
        configured: false,
        address: null,
        bnbBalance: '0',
        tokenABalance: '0',
        tokenBBalance: '0',
      };
    }
    const { tokenA, tokenB } = await this.ensureTokenMetadata();
    return this.rpc.withProvider(async (provider) => {
      const cA = new ethers.Contract(tokenA.address, ERC20_ABI, provider);
      const cB = new ethers.Contract(tokenB.address, ERC20_ABI, provider);
      const [bnbWei, balA, balB] = await Promise.all([
        provider.getBalance(this.funderAddress!),
        cA.balanceOf(this.funderAddress!) as Promise<bigint>,
        cB.balanceOf(this.funderAddress!) as Promise<bigint>,
      ]);
      return {
        configured: true,
        address: this.funderAddress,
        bnbBalance: Number(ethers.formatEther(bnbWei)).toFixed(5),
        tokenABalance: Number(ethers.formatUnits(balA, tokenA.decimals)).toFixed(4),
        tokenBBalance: Number(ethers.formatUnits(balB, tokenB.decimals)).toFixed(4),
      };
    });
  }

  async approveWalletIfNeeded(walletIndex: number): Promise<string[]> {
    const wallet = this.wallets.find((w) => w.index === walletIndex);
    if (!wallet) throw new Error(`未找到钱包 #${walletIndex}`);
    const { tokenA, tokenB } = await this.ensureTokenMetadata();

    return this.rpc.runWalletExclusive(wallet.address, async () => {
      return this.rpc.withProvider(async (provider) => {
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
          await txA.wait();
          txHashes.push(txA.hash);
        }
        if (allowB < minThreshold) {
          const txB = await cB.approve(this.env.routerAddress, ethers.MaxUint256);
          await txB.wait();
          txHashes.push(txB.hash);
        }
        return txHashes;
      });
    });
  }

  async quoteSwap(
    side: TradeSide,
    amountInDecimal: string,
    pool: PoolSnapshot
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

    const amounts = await this.rpc.withProvider(async (provider) => {
      const router = new ethers.Contract(this.env.routerAddress, PANCAKE_V2_ROUTER_ABI, provider);
      return (await router.getAmountsOut(amountInWei, [
        tokenIn.address,
        tokenOut.address,
      ])) as bigint[];
    });

    const expectedOutWei = amounts[1];
    const expectedOutFormatted = Number(
      ethers.formatUnits(expectedOutWei, tokenOut.decimals)
    ).toFixed(6);

    return { amountInWei, expectedOutWei, expectedOutFormatted };
  }

  async executeSwap(
    walletIndex: number,
    side: TradeSide,
    amountInDecimal: string,
    config: TradingConfig,
    pool: PoolSnapshot
  ): Promise<SwapExecutionResult> {
    const wallet = this.wallets.find((w) => w.index === walletIndex);
    if (!wallet) throw new Error(`未找到钱包 #${walletIndex}`);

    const tokenIn = side === 'SELL_A' ? pool.tokenA : pool.tokenB;
    const tokenOut = side === 'SELL_A' ? pool.tokenB : pool.tokenA;
    const { amountInWei, expectedOutWei } = await this.quoteSwap(side, amountInDecimal, pool);

    const slippageBps = BigInt(config.maxSlippageBps);
    const amountOutMin = (expectedOutWei * (10000n - slippageBps)) / 10000n;

    return this.rpc.runWalletExclusive(wallet.address, async () => {
      return this.rpc.withProvider(async (provider) => {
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
        const currentAllowance = (await tokenInContract.allowance(
          wallet.address,
          this.env.routerAddress
        )) as bigint;

        if (currentAllowance < amountInWei) {
          const approveTx = await tokenInContract.approve(
            this.env.routerAddress,
            ethers.MaxUint256,
            { gasPrice }
          );
          await approveTx.wait();
        }

        const router = new ethers.Contract(this.env.routerAddress, PANCAKE_V2_ROUTER_ABI, signer);
        const deadline = Math.floor(Date.now() / 1000) + 180;
        const tx = await router.swapExactTokensForTokens(
          amountInWei,
          amountOutMin,
          [tokenIn.address, tokenOut.address],
          wallet.address,
          deadline,
          { gasPrice }
        );
        const receipt = await tx.wait();
        if (!receipt || receipt.status !== 1) {
          throw new Error(`交易回执状态异常: ${tx.hash}`);
        }

        const gasUsed = receipt.gasUsed ?? 0n;
        const effectiveGasPrice = receipt.gasPrice ?? gasPrice;
        const gasCostWei = gasUsed * effectiveGasPrice;

        return {
          amountInFormatted: Number(ethers.formatUnits(amountInWei, tokenIn.decimals)).toFixed(6),
          amountOutFormatted: Number(
            ethers.formatUnits(expectedOutWei, tokenOut.decimals)
          ).toFixed(6),
          gasUsed: gasUsed.toString(),
          gasCostBnb: Number(ethers.formatEther(gasCostWei)).toFixed(6),
          txHash: tx.hash,
          priceAInB: pool.priceAInB,
        };
      });
    });
  }

  async topUpWalletGas(targetAddress: string, targetBnbStr: string): Promise<string | null> {
    if (!this.env.funderPrivateKey || !this.funderAddress) {
      return null;
    }
    const targetWei = ethers.parseEther(targetBnbStr);
    return this.rpc.runWalletExclusive(this.funderAddress, async () => {
      return this.rpc.withProvider(async (provider) => {
        const currentBal = await provider.getBalance(targetAddress);
        if (currentBal >= targetWei) {
          return null;
        }
        const delta = targetWei - currentBal;
        const funderBal = await provider.getBalance(this.funderAddress!);
        if (funderBal <= delta + ethers.parseEther('0.002')) {
          throw new Error('补给主钱包 BNB 余额不足，无法分发 Gas');
        }
        const signer = this.getSigner(this.env.funderPrivateKey!, provider);
        const tx = await signer.sendTransaction({
          to: targetAddress,
          value: delta,
        });
        await tx.wait();
        return tx.hash;
      });
    });
  }

  async topUpWalletToken(
    targetAddress: string,
    tokenMeta: TokenMeta,
    minBalanceStr: string,
    targetBalanceStr: string
  ): Promise<{ txHash: string; amountTransferred: string } | null> {
    if (!this.env.funderPrivateKey || !this.funderAddress) {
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

    return this.rpc.runWalletExclusive(this.funderAddress, async () => {
      return this.rpc.withProvider(async (provider) => {
        const signer = this.getSigner(this.env.funderPrivateKey!, provider);
        const token = new ethers.Contract(tokenMeta.address, ERC20_ABI, signer);
        const currentBal = (await token.balanceOf(targetAddress)) as bigint;

        const shouldTopUp =
          minWei === 0n ? currentBal === 0n : currentBal < minWei;
        if (!shouldTopUp || currentBal >= targetWei) {
          return null;
        }

        const delta = targetWei - currentBal;
        const [funderTokenBal, funderBnbBal] = await Promise.all([
          token.balanceOf(this.funderAddress!) as Promise<bigint>,
          provider.getBalance(this.funderAddress!),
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
        await tx.wait();
        return {
          txHash: tx.hash,
          amountTransferred: Number(ethers.formatUnits(delta, tokenMeta.decimals)).toFixed(4),
        };
      });
    });
  }
}
