#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

echo "[1/3] 检查 Node.js 环境..."
if ! command -v node >/dev/null 2>&1; then
  echo "错误：未检测到 Node.js，请先安装 Node.js >= 20。"
  exit 1
fi

if [ ! -d "node_modules" ] || [ ! -d "apps/server/node_modules" ] && [ ! -d "node_modules/fastify" ]; then
  echo "[2/3] 正在安装依赖..."
  npm install
else
  echo "[2/3] 依赖已就绪。"
fi

echo "[3/3] 正在构建前端与后端并启动服务..."
npm run build
echo "首次使用可在工作台填写环境参数并导入钱包。"
exec npm start
