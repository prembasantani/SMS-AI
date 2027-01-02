/** Recipient search over the phone book and existing chats. Pure: no React Native imports. */
import { isPhoneAddress, threadKeyFor } from './keys';

export interface Recipient {
  /** thread key, also the de-duplication key: one row per number */
  key: string;
  name: string;
  address: string;
}

/** One row per phone number. Phone-book names win over chat names. Sorted by name; bare numbers last. */
export function buildRecipients(contacts: Array<{ name: string; number: string }>, chats: Array<{ name: string; address: string }>): Recipient[] {
  const byKey = new Map<string, Recipient>();
  const add = (name: string, raw: string) => {
    const address = raw.replace(/[\s().-]/g, '');
    if (!/^\+?\d{3,}$/.test(address)) return;
    const { key } = threadKeyFor(address);
    if (!byKey.has(key)) byKey.set(key, { key, name: name.trim() || address, address });
  };
  for (const c of contacts) add(c.name, c.number);
  for (const c of chats) add(c.name, c.address);
  const bare = (r: Recipient) => (/^\+?\d+$/.test(r.name) ? 1 : 0);
  return [...byKey.values()].sort((a, b) => bare(a) - bare(b) || a.name.localeCompare(b.name));
}

/** Matches every typed word against the name, or the typed digits against the number. */
export function searchRecipients(list: Recipient[], query: string): Recipient[] {
  const q = query.trim().toLowerCase();
  if (!q) return list;
  const words = q.split(/\s+/);
  const digits = /^[+\d\s().-]+$/.test(q) ? q.replace(/\D/g, '') : '';
  return list.filter((r) => words.every((w) => r.name.toLowerCase().includes(w)) || (digits !== '' && r.address.replace(/\D/g, '').includes(digits)));
}

/** A typed number that is not in the list yet can still be messaged. */
export function typedNumber(query: string, list: Recipient[]): string | null {
  const q = query.trim();
  if (!isPhoneAddress(q)) return null;
  const address = q.replace(/[\s().-]/g, '');
  return list.some((r) => r.key === threadKeyFor(address).key) ? null : address;
}
