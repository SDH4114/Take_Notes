// Days as strings (`2026-12-30`): no time zone, and they sort as text.
import { uiLang } from '@/src/core/i18n';

const DAY_MS = 86_400_000;
const at = (day: string) => new Date(`${day}T00:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);

export const today = (): string => new Date().toLocaleDateString('sv');
export const shift = (day: string, days: number): string => iso(new Date(at(day).getTime() + days * DAY_MS));
/** The first day of another month. */
export function monthStart(day: string, months = 0): string {
  const d = at(day);
  return iso(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, 1)));
}
/** Six weeks from a Monday, always: the grid keeps its height from month to month. */
export function monthGrid(day: string): string[] {
  const first = monthStart(day);
  const from = shift(first, -((at(first).getUTCDay() + 6) % 7));
  return Array.from({ length: 42 }, (_, i) => shift(from, i));
}
const say = (day: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(uiLang(), { ...o, timeZone: 'UTC' }).format(at(day));
export const monthName = (day: string) => say(day, { month: 'long', year: 'numeric' });
export const weekdayName = (day: string) => say(day, { weekday: 'short' });
export const dayName = (day: string) => say(day, { weekday: 'long', day: 'numeric', month: 'long' });
export const shortDay = (day: string) => say(day, { day: 'numeric', month: 'short' });
