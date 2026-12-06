import { ArrowUpRight, Inbox, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

export function EmptyState({
  title,
  detail,
  icon: Icon = Inbox,
}: {
  title: string;
  detail?: string;
  icon?: LucideIcon;
}) {
  return (
    <div className="empty-state">
      <span className="empty-icon">
        <Icon size={20} />
      </span>
      <strong>{title}</strong>
      {detail && <span>{detail}</span>}
    </div>
  );
}

export function ExplorerLink({
  value,
  kind = 'address',
  children,
}: {
  value: string;
  kind?: 'address' | 'tx';
  children: ReactNode;
}) {
  return (
    <a
      className="explorer-link"
      href={'https://bscscan.com/' + kind + '/' + value}
      title={value}
      target="_blank"
      rel="noreferrer"
    >
      {children}
      <ArrowUpRight size={13} aria-hidden="true" />
    </a>
  );
}

export function Pill({
  tone = 'neutral',
  children,
}: {
  tone?: 'neutral' | 'green' | 'amber' | 'red';
  children: ReactNode;
}) {
  return <span className={'pill ' + tone}>{children}</span>;
}
