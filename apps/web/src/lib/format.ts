export function numberText(value: string | number | undefined, digits = 4, minimum = 0): string {
  if (value === undefined || value === '' || !Number.isFinite(Number(value))) return '—';
  const n = Number(value);
  if (n !== 0 && Math.abs(n) < 10 ** -digits) {
    return n.toLocaleString('en-US', { maximumSignificantDigits: 3 });
  }
  return n.toLocaleString('en-US', {
    minimumFractionDigits: minimum,
    maximumFractionDigits: digits,
  });
}

export function timeText(iso: string | null | undefined, withSeconds = true): string {
  if (!iso || !Number.isFinite(Date.parse(iso))) return '—';
  return new Date(iso).toLocaleTimeString('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
    second: withSeconds ? '2-digit' : undefined,
    hour12: false,
  });
}

export function shortAddress(address: string): string {
  return address.length > 15 ? address.slice(0, 7) + '…' + address.slice(-5) : address;
}

export function percent(part: number, total: number): number {
  return total > 0 ? Math.max(0, Math.min(100, (100 * part) / total)) : 0;
}
