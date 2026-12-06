import { useEffect, useState, type ReactNode } from 'react';
import {
  Activity,
  ChartCandlestick,
  ChevronRight,
  LayoutGrid,
  ListOrdered,
  PanelsTopLeft,
  Route,
  ServerCog,
  Settings2,
  SlidersHorizontal,
  WalletCards,
} from 'lucide-react';
import { shortAddress } from '../lib/format';
import { ExplorerLink } from './Shared';

const pages = {
  instances: { label: '实例总览', icon: LayoutGrid },
  overview: { label: '运行总览', icon: Activity },
  strategy: { label: '策略配置', icon: SlidersHorizontal },
  general: { label: '通用配置', icon: Settings2 },
  wallets: { label: '钱包资产', icon: WalletCards },
  env: { label: '环境配置', icon: ServerCog },
  activity: { label: '交易与日志', icon: ListOrdered },
};
const connectionLabels = {
  live: '实时已连接',
  connecting: '正在连接',
  reconnecting: '实时重连中',
  offline: '服务未连接',
};
export type Page = keyof typeof pages;
export const pageTitle = (page: Page) => pages[page].label;
function currentPage(): Page | null {
  const key = window.location.hash.slice(1);
  return Object.hasOwn(pages, key) ? (key as Page) : null;
}
export function usePage(defaultPage: Page = 'overview') {
  const [route, setRoute] = useState(currentPage);
  const page = route ?? defaultPage;
  useEffect(() => {
    function navigate() {
      setRoute(currentPage());
      window.scrollTo(0, 0);
    }
    window.addEventListener('hashchange', navigate);
    return () => window.removeEventListener('hashchange', navigate);
  }, []);
  useEffect(() => {
    document.title = pageTitle(page) + ' · PancakeSwap V2 交易工作台';
  }, [page]);
  return page;
}

export function Workspace({
  page,
  connection,
  chainId,
  router,
  strategyDirty,
  generalDirty,
  envDirty,
  instanceControls,
  children,
}: {
  page: Page;
  connection?: keyof typeof connectionLabels;
  chainId?: number;
  router?: string;
  strategyDirty: boolean;
  generalDirty: boolean;
  envDirty?: boolean;
  instanceControls?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="workspace">
      <a
        className="skip-link"
        href="#main-content"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById('main-content')?.focus();
        }}
      >
        跳至主要内容
      </a>
      <aside className="sidebar">
        <a className="brand" href="#instances">
          <span className="brand-mark">
            <ChartCandlestick size={25} strokeWidth={2.25} />
          </span>
          <span>
            <strong>PancakeSwap</strong>
            <small>V2 交易工作台</small>
          </span>
        </a>
        {router && (
          <div className="mobile-router">
            <ExplorerLink value={router}>Router 合约</ExplorerLink>
          </div>
        )}
        <nav className="navigation" aria-label="主导航">
          {(Object.keys(pages) as Page[]).map((key) => {
            const { label, icon: Icon } = pages[key];
            const hasDraft =
              (key === 'strategy' && strategyDirty) ||
              (key === 'general' && generalDirty) ||
              (key === 'env' && envDirty);
            return (
              <a
                key={key}
                href={'#' + key}
                aria-current={page === key ? 'page' : undefined}
                aria-description={hasDraft ? '有未保存的修改' : undefined}
              >
                <Icon size={18} />
                <span>{label}</span>
                {hasDraft && <i className="draft-dot" aria-hidden="true" />}
              </a>
            );
          })}
        </nav>
        {page !== 'instances' && <div className="router-info">
          <span className="router-icon">
            <Route size={17} />
          </span>
          <div>
            <strong>Router 合约</strong>
            {router ? (
              <ExplorerLink value={router}>{shortAddress(router)}</ExplorerLink>
            ) : (
              <small>等待读取地址</small>
            )}
          </div>
        </div>}
      </aside>
      <div className="workspace-body">
        <header className="topbar">
          <div className="topbar-context">
            <div className="breadcrumb">
              <PanelsTopLeft size={17} />
              <span>工作台</span>
              <ChevronRight size={13} />
              <strong>{pageTitle(page)}</strong>
            </div>
            {instanceControls}
          </div>
          {connection && <div className="topbar-status">
            <span className="network" title={chainId ? 'Chain ID ' + chainId : 'BNB Smart Chain'}>
              <i className="chain-symbol" />
              {chainId && chainId !== 56 ? 'Chain ' + chainId : 'BSC 主网'}
            </span>
            <span className="connection" role="status">
              <i className={'status-dot ' + (connection === 'live' ? 'green' : 'amber')} />
              {connectionLabels[connection]}
            </span>
          </div>}
        </header>
        <main id="main-content" className="main-content" tabIndex={-1}>
          {children}
        </main>
      </div>
    </div>
  );
}
