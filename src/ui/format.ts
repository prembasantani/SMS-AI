/** Date and label formatting without Intl (Hermes builds may ship without full locale data). */
import type { ReminderKind } from '../core/types';

export { formatPaise } from '../db/ledger';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function startOfDay(ts: number): number {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function time12(ts: number): string {
  const d = new Date(ts);
  let h = d.getHours();
  const am = h < 12;
  h = h % 12 || 12;
  return `${h}:${String(d.getMinutes()).padStart(2, '0')} ${am ? 'AM' : 'PM'}`;
}

export function dayMonth(ts: number): string {
  const d = new Date(ts);
  return `${String(d.getDate()).padStart(2, '0')} ${MONTHS[d.getMonth()]}`;
}

export function dayMonthYear(ts: number): string {
  const d = new Date(ts);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

export function weekdayDayMonth(ts: number): string {
  const d = new Date(ts);
  return `${DAYS[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

export function monthLabel(ts: number): string {
  const d = new Date(ts);
  return `${MONTHS_LONG[d.getMonth()]} ${d.getFullYear()}`;
}

/** Message list time: "34 mins", "5:08 PM", "Mon", "12 Nov", "12/11/23". */
export function listTime(ts: number, now = Date.now()): string {
  const diff = now - ts;
  if (diff >= 0 && diff < 60_000) return 'Now';
  if (diff >= 0 && diff < 3_600_000) {
    const m = Math.floor(diff / 60_000);
    return `${m} min${m === 1 ? '' : 's'}`;
  }
  const today = startOfDay(now);
  if (ts >= today) return time12(ts);
  if (ts >= today - 6 * 86_400_000) return DAYS[new Date(ts).getDay()];
  const d = new Date(ts);
  if (d.getFullYear() === new Date(now).getFullYear()) return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getFullYear()).slice(2)}`;
}

/** "05 Oct, 10:34 pm" as on statement cards. */
export function stamp(ts: number): string {
  return `${dayMonth(ts)}, ${time12(ts).toLowerCase()}`;
}

export function dayHeader(ts: number, now = Date.now()): string {
  const today = startOfDay(now);
  if (ts >= today) return 'Today';
  if (ts >= today - 86_400_000) return 'Yesterday';
  const d = new Date(ts);
  return d.getFullYear() === new Date(now).getFullYear() ? weekdayDayMonth(ts) : dayMonthYear(ts);
}

/** "Today", "Tomorrow", or "Fri, 29 Nov". */
export function dueLabel(ts: number, now = Date.now()): string {
  const today = startOfDay(now);
  const day = startOfDay(ts);
  if (day === today) return 'Today';
  if (day === today + 86_400_000) return 'Tomorrow';
  if (day === today - 86_400_000) return 'Yesterday';
  const d = new Date(ts);
  return d.getFullYear() === new Date(now).getFullYear() ? weekdayDayMonth(ts) : dayMonthYear(ts);
}

export function isSameDay(a: number, b: number): boolean {
  return startOfDay(a) === startOfDay(b);
}

export function masked(last: string): string {
  return last ? `xxxx${last}` : '';
}

export const REMINDER_LABELS: Record<ReminderKind, string> = {
  card_bill: 'Credit Card Bill',
  utility_bill: 'Utility Bill',
  emi: 'EMI',
  mandate: 'Auto-debit',
  insurance: 'Insurance',
  recharge: 'Recharge',
  flight: 'Flight',
  train: 'Train',
  bus: 'Bus',
  appointment: 'Appointment',
  other: 'Reminder',
};

export const REMINDER_ICONS: Record<ReminderKind, string> = {
  card_bill: 'card-outline',
  utility_bill: 'flash-outline',
  emi: 'calendar-outline',
  mandate: 'repeat-outline',
  insurance: 'shield-checkmark-outline',
  recharge: 'phone-portrait-outline',
  flight: 'airplane-outline',
  train: 'train-outline',
  bus: 'bus-outline',
  appointment: 'medkit-outline',
  other: 'notifications-outline',
};

export const REMINDER_COLORS: Record<ReminderKind, string> = {
  card_bill: '#2A7DB5',
  utility_bill: '#C2453D',
  emi: '#8C3A62',
  mandate: '#6A4C9C',
  insurance: '#1D7A6B',
  recharge: '#2F6690',
  flight: '#3A59A3',
  train: '#7A5A1C',
  bus: '#B0522A',
  appointment: '#8E44AD',
  other: '#5E6A75',
};

export const TRAVEL_KINDS: ReminderKind[] = ['flight', 'train', 'bus'];

export function initials(name: string): string {
  const clean = name.replace(/[^A-Za-z0-9 ]/g, ' ').trim();
  if (!clean) return '#';
  const parts = clean.split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 1).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

/** Splits a body around an OTP so the code can be highlighted. */
export function splitOtp(body: string, otp: string | null): { before: string; code: string; after: string } | null {
  if (!otp) return null;
  const i = body.indexOf(otp);
  if (i < 0) return null;
  return { before: body.slice(0, i), code: otp, after: body.slice(i + otp.length) };
}
