export function money(cents: number | null | undefined, currency = 'usd'): string {
  if (cents == null) return '—';
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: currency.toUpperCase(),
    maximumFractionDigits: cents % 100 === 0 ? 0 : 2,
  }).format(cents / 100);
}

export function pct(v: number | null | undefined, digits = 1): string {
  if (v == null || !isFinite(v)) return '—';
  const s = (v * 100).toFixed(digits);
  return (v > 0 ? '+' : '') + s + '%';
}

export function date(d: Date | string): string {
  const x = typeof d === 'string' ? new Date(d) : d;
  return x.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
}

export const CATEGORY_LABEL: Record<string, string> = {
  vintage: 'Vintage',
  art: 'Art',
  collab: 'Collaboration',
};

export function parseMoney(input: FormDataEntryValue | null): number {
  const n = Number(String(input ?? '').replace(/[^0-9.]/g, ''));
  return Math.round(n * 100);
}
