/**
 * Parser report: masked text of the messages the parser was unsure about, for the owner to share so that
 * templates for his banks can be added. Built on the phone; nothing leaves it unless he shares the file.
 */
import { analyze, maskForReport } from '../core';
import type { Analysis } from '../core/types';
import { db } from './database';
import { isPhoneAddress } from './keys';

const BATCH = 400;
const MAX_ENTRIES = 300;

/** Why a message belongs in the report, or null. */
export function reportReason(a: Analysis): string | null {
  if (a.txn && !a.txn.account) return a.txn.unresolvedReason ?? a.reason ?? 'no account';
  if (a.confidence === 'low') return a.reason ?? 'low confidence';
  if ((a.txn || a.balance) && a.parsedBy === 'generic') return a.reason ?? 'no template matched';
  return null;
}

function day(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export async function buildParserReport(now = Date.now()): Promise<string> {
  const entries: string[] = [];
  const seen = new Set<string>();
  let scanned = 0;
  let cursor: { date: number; id: string } | null = null;
  outer: for (;;) {
    const rows: Array<{ id: string; address: string; body: string; date: number }> = cursor
      ? await db().getAllAsync(
          `SELECT id, address, body, date FROM messages
           WHERE box = 'inbox' AND type IN ('transaction', 'service', 'unknown', 'reminder')
             AND (date < ? OR (date = ? AND id < ?)) ORDER BY date DESC, id DESC LIMIT ?`,
          cursor.date,
          cursor.date,
          cursor.id,
          BATCH,
        )
      : await db().getAllAsync(
          `SELECT id, address, body, date FROM messages
           WHERE box = 'inbox' AND type IN ('transaction', 'service', 'unknown', 'reminder')
           ORDER BY date DESC, id DESC LIMIT ?`,
          BATCH,
        );
    if (rows.length === 0) break;
    for (const r of rows) {
      scanned++;
      if (isPhoneAddress(r.address)) continue; // people's messages never go in the report
      let a: Analysis;
      try {
        a = analyze({ id: r.id, address: r.address, body: r.body, date: r.date });
      } catch {
        continue;
      }
      const reason = reportReason(a);
      if (!reason) continue;
      const masked = maskForReport(r.body.replace(/\s+/g, ' ').trim(), a);
      const sender = r.address.replace(/\d/g, '#');
      const dedupe = `${sender}|${masked}`;
      if (seen.has(dedupe)) continue;
      seen.add(dedupe);
      entries.push(
        `#${entries.length + 1} · ${sender} · ${a.type} · ${a.parsedBy ?? 'generic'} · ${a.confidence ?? 'medium'}\n` +
          `Reason: ${reason}\n${masked}`,
      );
      if (entries.length >= MAX_ENTRIES) break outer;
    }
    const last = rows[rows.length - 1];
    cursor = { date: last.date, id: last.id };
    await new Promise<void>((res) => setTimeout(res, 0));
  }
  const head = [
    'SMS AI parser report',
    `Created ${day(now)} · ${entries.length} messages (of ${scanned} checked)`,
    'Digits are replaced by #, except amounts and the last 4 digits of account and card numbers.',
    'Person names are replaced by NAME. Messages from phone numbers are never included.',
    '',
  ];
  return head.join('\n') + '\n' + (entries.length ? entries.join('\n\n') : 'Nothing to report: every message was parsed by a template.') + '\n';
}
