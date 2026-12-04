#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

echo "[1/4] 检查 Node.js 环境..."
if ! command -v node >/dev/null 2>&1; then
  echo "错误：未检测到 Node.js，请先安装 Node.js >= 20。"
  exit 1
fi

if [ ! -f ".env" ]; then
  echo "[2/4] 未找到 .env，正在从 .env.example 生成..."
  cp .env.example .env
  echo "提示：已生成 .env 模板。服务可先启动查看控制台，实盘交易前请在 .env 中填入真实合约地址与钱包私钥。"
else
  echo "[2/4] 检测到 .env 配置文件。"
fi

if [ ! -d "node_modules" ] || [ ! -d "apps/server/node_modules" ] && [ ! -d "node_modules/fastify" ]; then
  echo "[3/4] 正在安装依赖..."
  npm install
else
  echo "[3/4] 依赖已就绪。"
fi

echo "[4/4] 正在构建前端与后端并启动服务..."
npm run build
echo "服务启动中，请访问控制台地址: http://127.0.0.1:${PORT:-3001}"
exec npm start
