import type { OverviewResponse, StrategyMode } from '../types';

export const STRATEGY_LABEL: Record<StrategyMode, string> = {
  DYNAMIC_BALANCE: '动态平衡交易策略',
  AUTO_BUY: '自动买入策略',
  AUTO_SELL: '自动卖出策略',
};

export function engineLabel(engine: OverviewResponse['engine'] | undefined) {
  if (!engine) return '等待连接';
  return engine.running ? (engine.busy ? '执行交易中' : '运行待命中') : '已停止';
}
