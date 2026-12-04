# BSC 主网 PancakeSwap V2 自动交易与平衡系统

基于 TypeScript + Fastify + ethers.js v6 + React + Vite 构建的全栈自动化交易与资产平衡控制台，支持 10 钱包调度、每日目标自动控制、三层平衡策略、Dry-Run 模拟与前后端一键启动。

## 目录结构

- `apps/server`：后端交易引擎、BSC 链上交互、本地持久化与 REST/SSE 接口
- `apps/web`：前端可视化控制台（参数配置、10 钱包监控矩阵、实时成交与日志）
- `start.sh`：前后端一键检查、构建与启动脚本
- `.env.example`：外部环境与私钥配置模板

## 快速启动（一键启动）

```bash
chmod +x start.sh
./start.sh
```

启动后浏览器访问：`http://127.0.0.1:3001`

### 开发模式（热更新）

```bash
npm install
npm run dev
```

开发模式前端运行在 `http://127.0.0.1:5173`，后端运行在 `http://127.0.0.1:3001`。

## 外部配置说明（`.env`）

1. 复制 `.env.example` 为 `.env`（首次执行 `./start.sh` 也会自动生成）。
2. 填入以下参数：
   - `BSC_RPC_URL` / `BSC_RPC_FALLBACK_URL`：BSC 主网主备 RPC 节点
   - `PANCAKE_V2_ROUTER`：V2 Router 合约地址（官方默认或自建地址）
   - `TOKEN_A_ADDRESS` / `TOKEN_B_ADDRESS`：标准 ERC-20 代币地址
   - `PAIR_ADDRESS`：A-B V2 Pair 地址（可留空，启动时自动查询）
   - `WALLET_PRIVATE_KEYS`：10 个交易钱包私钥，英文逗号分隔
   - `FUNDER_PRIVATE_KEY`（选填）：用于自动或手动给低 Gas 钱包补充 BNB 的主钱包私钥

## 安全建议

- 首次运行请保持控制台的 `Dry-Run 模拟模式` 开启，确认余额、价格与平衡逻辑正常后再关闭模拟模式。
- 切勿将 `.env` 提交至任何代码仓库或对外分享。
