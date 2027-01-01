/** Pure helpers for stable keys. No React Native or Expo imports: safe to unit test in Node. */

export type Source = 'device' | 'demo' | 'manual';

export const DEMO_PREFIX = 'demo:';

/** FNV-1a 32-bit, base36. Only used to shorten message bodies inside keys. */
export function hash32(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

export function isPhoneAddress(address: string): boolean {
  const a = address.trim();
  if (!/^\+?[\d\s().-]+$/.test(a)) return false;
  return a.replace(/\D/g, '').length >= 7;
}

/**
 * Groups SMS from one sender into one thread.
 * Phone numbers: last 10 digits (Indian mobile numbers with or without +91 / 0 prefix).
 * Sender ids: "VM-HDFCBK", "AX-HDFCBK-S" and "HDFCBK" all map to "HDFCBK".
 */
export function threadKeyFor(address: string): { key: string; isPhone: boolean } {
  const a = address.trim();
  if (isPhoneAddress(a)) {
    const digits = a.replace(/\D/g, '');
    return { key: digits.length > 10 ? digits.slice(-10) : digits, isPhone: true };
  }
  let s = a.toUpperCase().replace(/\s+/g, '');
  s = s.replace(/^[A-Z0-9]{2}-(?=[A-Z0-9]{3,})/, '');
  s = s.replace(/-[SPTGO]$/, '');
  return { key: s || a, isPhone: false };
}

export function prefixFor(source: Source): string {
  return source === 'demo' ? DEMO_PREFIX : '';
}

/**
 * Content fingerprint of a message. Stable across re-imports and across devices (unlike the provider
 * _id), so user edits keyed by it survive "Rebuild from SMS" and backup/restore onto a new phone.
 */
export function fingerprint(source: Source, box: string, address: string, date: number, body: string): string {
  const { key } = threadKeyFor(address);
  return `${prefixFor(source)}${box === 'inbox' ? 'i' : 'o'}|${key}|${date}|${hash32(body)}`;
}
