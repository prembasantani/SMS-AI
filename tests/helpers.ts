import type { RawSms } from '../src/core/types';

/** 15 Dec 2026, 10:00 IST */
export const T0 = Date.UTC(2026, 11, 15, 4, 30);

let n = 0;
export function sms(address: string, body: string, date = T0): RawSms {
  return { id: `t${++n}`, address, body, date };
}

/** rupees -> paise */
export const rs = (r: number) => Math.round(r * 100);

/** 00:00 IST of a calendar day (+ optional hh:mm) as epoch ms */
export function ist(y: number, m: number, d: number, hh = 0, mm = 0): number {
  return Date.UTC(y, m - 1, d, hh, mm) - 330 * 60_000;
}
