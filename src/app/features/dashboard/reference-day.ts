/**
 * The dashboard's reference day — a local calendar day as `yyyy-MM-dd`, the
 * format of the API's `referenceDate` and of `<input type="date">`.
 */

const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;

const pad = (n: number) => String(n).padStart(2, '0');

export function toDayKey(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function todayKey(): string {
  return toDayKey(new Date());
}

/** `null` unless `value` is a real calendar day (rejects e.g. `2026-02-31`). */
export function parseDayKey(value: string | null | undefined): string | null {
  const v = value?.trim();
  if (!v || !DAY_KEY.test(v)) return null;
  return toDayKey(dayKeyToDate(v)) === v ? v : null;
}

/** Local midnight of the day — never `new Date(key)`, which reads it as UTC. */
export function dayKeyToDate(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}
