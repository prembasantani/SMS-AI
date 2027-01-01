/**
 * Real messages from the owner's phone (data/owner-samples/*.json). Every sample is a test case: it must
 * parse to its `expect`, and where the expected account depends on the other accounts ("the only SBI credit
 * card", "merge with ICICI ...6417") the final resolution pass must attach it.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { analyze, buildAccounts, canonicalize, canonicalKeys, resolveTxnAccount } from '../src/core';
import type { Analysis } from '../src/core';
import { rs, sms } from './helpers';

interface Sample {
  address: string;
  body: string;
  expect: {
    type: string;
    direction?: 'debit' | 'credit';
    amount?: number;
    account?: string;
    counterparty?: string;
    category?: string;
    availableLimit?: number;
    isTransfer?: boolean;
  };
}

const dir = join(__dirname, '../data/owner-samples');
const SAMPLES: Array<[string, Sample]> = readdirSync(dir)
  .filter((f) => f.endsWith('.json'))
  .flatMap((f) => (JSON.parse(readFileSync(join(dir, f), 'utf8')) as Sample[]).map((s, i) => [`${f}#${i + 1} ${s.address}`, s] as [string, Sample]));

/** Other accounts the owner has, as messages, so the final pass has something to attach to. */
const CONTEXT: Record<string, string[][]> = {
  icici: [['AX-ICICIT', 'ICICI Bank Acct XX6417 debited for Rs 250.00 on 28-Dec-26; SWIGGY credited. UPI:636400001111.']],
  sbicard: [['VM-SBICRD', 'Rs.1,499.00 spent on your SBI Credit Card ending 0921 at AMAZON on 12/12/26. Available limit Rs.23,000.00']],
};

function expectedKey(account: string): { raw: string | null; final: string } {
  // "icici:bank:417 (must merge with the ICICI savings account ending 6417 ...)"
  const first = account.split(/\s+/)[0];
  if (/ending (\d{4})/.test(account)) return { raw: first, final: first.replace(/:\d+$/, `:${/ending (\d{4})/.exec(account)![1]}`) };
  if (first.includes('<')) return { raw: null, final: first.replace(/<.*$/, '') };
  return { raw: first, final: first };
}

describe('owner samples', () => {
  it('there are samples', () => expect(SAMPLES.length).toBeGreaterThanOrEqual(5));

  it.each(SAMPLES)('%s', (_name, s) => {
    const a = analyze(sms(s.address, s.body));
    const e = s.expect;
    expect(a.type).toBe(e.type);
    if (e.type !== 'transaction') return;
    const t = a.txn!;
    expect(t.direction).toBe(e.direction);
    expect(t.amountPaise).toBe(rs(e.amount!));
    if (e.availableLimit !== undefined) expect(t.availableLimitPaise).toBe(rs(e.availableLimit));
    if (e.isTransfer !== undefined) expect(t.isTransfer).toBe(e.isTransfer);
    if (e.category) expect(t.categoryId).toBe(e.category);
    if (e.counterparty) expect((t.counterparty ?? '').toUpperCase()).toBe(e.counterparty.toUpperCase());
    if (!e.account) return;
    const { raw, final } = expectedKey(e.account);
    expect(t.account?.key ?? null).toBe(raw);

    // final resolution pass against the owner's other accounts of that issuer
    const issuer = (raw ?? final).split(':')[0];
    const ctx: Analysis[] = (CONTEXT[issuer] ?? []).map(([addr, body]) => analyze(sms(addr, body)));
    const rawKeys = [...ctx.map((c) => c.txn?.account?.key), t.account?.key].filter((k): k is string => !!k);
    const canon = canonicalize(rawKeys);
    const r = resolveTxnAccount(t.account?.key ?? null, t.accountHint ?? null, canon, canonicalKeys(canon), new Map());
    if (final.endsWith(':')) expect(r.key).toMatch(new RegExp(`^${final}\\d+$`));
    else expect(r.key).toBe(final);
    expect(r.match).toBe(raw === final ? 'exact' : raw ? 'suffix' : 'only-candidate');
  });

  it('counterparty keeps the VPA out when a name exists, shows it when it is all there is', () => {
    const named = analyze(sms(SAMPLES[0][1].address, SAMPLES[0][1].body)).txn!;
    expect(named.counterparty).not.toMatch(/@/);
    const vpaOnly = SAMPLES.map(([, s]) => s).find((s) => /for linked/.test(s.body))!;
    expect(analyze(sms(vpaOnly.address, vpaOnly.body)).txn!.counterparty).toMatch(/@/);
  });

  it('"for linked <vpa>" payments are person-like', () => {
    for (const [, s] of SAMPLES.filter(([, x]) => /for linked/.test(x.body))) {
      expect(analyze(sms(s.address, s.body)).txn!.categoryId).toBe('person');
    }
  });

  it('the ledger attaches the digit-less SBI Card payment to the only SBI card', () => {
    const msgs = [...CONTEXT.sbicard, ...SAMPLES.filter(([, s]) => s.address.endsWith('SBICRD')).map(([, s]) => [s.address, s.body])];
    const accs = buildAccounts(msgs.map(([addr, body], i) => ({ analysis: analyze(sms(addr, body, Date.UTC(2026, 11, 12 + i))), date: Date.UTC(2026, 11, 12 + i) })));
    expect(accs.map((x) => x.ref.key)).toEqual(['sbicard:credit_card:0921']);
    expect(accs[0].txnCount).toBe(2);
    expect(accs[0].availableLimitPaise).toBe(rs(20965.44));
  });
});
