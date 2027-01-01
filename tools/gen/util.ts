/** Seeded randomness and Indian formatting helpers for the synthetic SMS generator. */

export type Rng = () => number;

export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class R {
  constructor(public rnd: Rng) {}
  f(): number {
    return this.rnd();
  }
  int(lo: number, hi: number): number {
    return lo + Math.floor(this.rnd() * (hi - lo + 1));
  }
  pick<T>(xs: readonly T[]): T {
    return xs[Math.floor(this.rnd() * xs.length)];
  }
  chance(p: number): boolean {
    return this.rnd() < p;
  }
  weighted<T>(xs: ReadonlyArray<readonly [T, number]>): T {
    const tot = xs.reduce((s, x) => s + x[1], 0);
    let r = this.rnd() * tot;
    for (const [v, w] of xs) {
      r -= w;
      if (r <= 0) return v;
    }
    return xs[xs.length - 1][0];
  }
  digits(n: number, first = '123456789'): string {
    let s = first[Math.floor(this.rnd() * first.length)];
    for (let i = 1; i < n; i++) s += String(Math.floor(this.rnd() * 10));
    return s;
  }
  upper(n: number): string {
    const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
    let s = '';
    for (let i = 0; i < n; i++) s += A[Math.floor(this.rnd() * A.length)];
    return s;
  }
  alnum(n: number): string {
    const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let s = '';
    for (let i = 0; i < n; i++) s += A[Math.floor(this.rnd() * A.length)];
    return s;
  }
  /** amount in paise, log-uniform between lo and hi rupees, rounded like real prices */
  amount(lo: number, hi: number, round: 'any' | 'whole' | 'ten' | 'hundred' = 'any'): number {
    const r = Math.exp(Math.log(lo) + this.rnd() * (Math.log(hi) - Math.log(lo)));
    if (round === 'hundred') return Math.max(100, Math.round(r / 100) * 100) * 100;
    if (round === 'ten') return Math.max(10, Math.round(r / 10) * 10) * 100;
    if (round === 'whole') return Math.round(r) * 100;
    return this.chance(0.5) ? Math.round(r) * 100 : Math.round(r * 100);
  }
}

export const IST = 330 * 60_000;
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function parts(at: number) {
  const d = new Date(at + IST);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate(), hh: d.getUTCHours(), mi: d.getUTCMinutes(), ss: d.getUTCSeconds(), dow: d.getUTCDay() };
}
export function istMidnight(at: number): number {
  const p = parts(at);
  return Date.UTC(p.y, p.m, p.d) - IST;
}
const p2 = (n: number) => String(n).padStart(2, '0');

export type DateStyle = 'dd-mm-yy' | 'dd/mm/yy' | 'dd-mm-yyyy' | 'dd/mm/yyyy' | 'ddMonyy' | 'dd-Mon-yy' | 'dd-MON-yy' | 'dd Mon yyyy' | 'yyyy-mm-dd' | 'dd Month yyyy' | 'Mon dd' | 'dow, dd Mon' | 'dd.mm.yyyy' | 'ddMONyyyy';

export function fmtDate(at: number, style: DateStyle): string {
  const p = parts(at);
  const yy = p2(p.y % 100);
  switch (style) {
    case 'dd-mm-yy': return `${p2(p.d)}-${p2(p.m + 1)}-${yy}`;
    case 'dd/mm/yy': return `${p2(p.d)}/${p2(p.m + 1)}/${yy}`;
    case 'dd-mm-yyyy': return `${p2(p.d)}-${p2(p.m + 1)}-${p.y}`;
    case 'dd/mm/yyyy': return `${p2(p.d)}/${p2(p.m + 1)}/${p.y}`;
    case 'dd.mm.yyyy': return `${p2(p.d)}.${p2(p.m + 1)}.${p.y}`;
    case 'ddMonyy': return `${p2(p.d)}${MON[p.m]}${yy}`;
    case 'ddMONyyyy': return `${p2(p.d)}${MON[p.m].toUpperCase()}${p.y}`;
    case 'dd-Mon-yy': return `${p2(p.d)}-${MON[p.m]}-${yy}`;
    case 'dd-MON-yy': return `${p2(p.d)}-${MON[p.m].toUpperCase()}-${yy}`;
    case 'dd Mon yyyy': return `${p2(p.d)} ${MON[p.m]} ${p.y}`;
    case 'dd Month yyyy': return `${p.d} ${MONTH[p.m]} ${p.y}`;
    case 'yyyy-mm-dd': return `${p.y}-${p2(p.m + 1)}-${p2(p.d)}`;
    case 'Mon dd': return `${MON[p.m]} ${p.d}`;
    case 'dow, dd Mon': return `${DOW[p.dow]}, ${p.d} ${MON[p.m]}`;
  }
}
export function fmtTime(at: number, style: '24' | '24s' | '12'): string {
  const p = parts(at);
  if (style === '24') return `${p2(p.hh)}:${p2(p.mi)}`;
  if (style === '24s') return `${p2(p.hh)}:${p2(p.mi)}:${p2(p.ss)}`;
  const h = p.hh % 12 === 0 ? 12 : p.hh % 12;
  return `${p2(h)}:${p2(p.mi)} ${p.hh < 12 ? 'AM' : 'PM'}`;
}

function groupIndian(n: number): string {
  const s = String(n);
  if (s.length <= 3) return s;
  const last3 = s.slice(-3);
  const rest = s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${rest},${last3}`;
}

export type AmtStyle = 'Rs.' | 'Rs ' | 'INR ' | '₹' | 'Rs' | 'Rs:' | 'INR' | 'bare' | 'Rs.nogroup' | 'Rs0';

export function fmtAmt(paise: number, style: AmtStyle): string {
  const rupees = Math.floor(paise / 100);
  const frac = p2(paise % 100);
  const g = `${groupIndian(rupees)}.${frac}`;
  switch (style) {
    case 'Rs.': return `Rs.${g}`;
    case 'Rs ': return `Rs ${g}`;
    case 'INR ': return `INR ${g}`;
    case 'INR': return `INR${g}`;
    case '₹': return `₹${g}`;
    case 'Rs': return `Rs${rupees}${paise % 100 ? '.' + frac : ''}`;
    case 'Rs:': return `Rs:${g}`;
    case 'bare': return `${rupees}.${paise % 100 ? frac : '0'}`;
    case 'Rs.nogroup': return `Rs.${rupees}.${frac}`;
    case 'Rs0': return paise % 100 ? `Rs ${groupIndian(rupees)}.${frac}` : `Rs ${groupIndian(rupees)}`;
  }
}
