export const CURRENCY = 'USD';

export function formatCents(cents: number): string {
  return (cents / 100).toFixed(2);
}

export function parsePrice(value: number): number {
  return Math.round(value * 100);
}
