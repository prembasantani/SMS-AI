/** Field-by-field accuracy of analyze() against generator labels. CLI: tools/eval-cli.ts */
import { analyze, buildAccounts, resolveHint } from '../src/core';
import type { Analysis, RawSms } from '../src/core';
import type { Label } from './gen/corpus';

export interface FieldScore {
  ok: number;
  n: number;
}
export interface Report {
  fields: Record<string, FieldScore>;
  confusion: Record<string, Record<string, number>>;
  errors: Record<string, Array<{ id: string; address: string; body: string; want: unknown; got: unknown }>>;
  ledger: { missing: string[]; extra: string[]; wrongBalance: Array<{ key: string; want: number | null; got: number | null }>; n: number };
  /** completed transactions analyze() could not tie to an account (the app's "Needs review") */
  needsReview: Array<{ id: string; address: string; body: string; labelled: string | null }>;
  /** of needsReview: still without an account after the final pass (issuer / kind / digits, one candidate) */
  unassignedAfterPass: number;
  /** labelled transactions by how they were parsed: template / generic */
  parsedBy: { template: number; generic: number; other: number };
  msPerMessage: number;
}

export interface EvalOptions {
  /** false: generic extractor only */
  templates?: boolean;
}

export function evaluate(
  sms: RawSms[],
  labels: Record<string, Label>,
  expectedLedger?: Record<string, { balancePaise: number | null; availableLimitPaise: number | null }>,
  opts: EvalOptions = {},
): Report {
  const fields: Record<string, FieldScore> = {};
  const errors: Report['errors'] = {};
  const confusion: Report['confusion'] = {};
  const score = (f: string, ok: boolean, m: RawSms, want: unknown, got: unknown) => {
    const s = (fields[f] ??= { ok: 0, n: 0 });
    s.n++;
    if (ok) s.ok++;
    else (errors[f] ??= []).push({ id: m.id, address: m.address, body: m.body, want, got });
  };
  const t0 = performance.now();
  const results: Analysis[] = sms.map((m) => analyze(m, undefined, { templates: opts.templates !== false }));
  const ms = (performance.now() - t0) / Math.max(1, sms.length);

  sms.forEach((m, i) => {
    const a = results[i];
    const l = labels[m.id];
    if (!l) return;
    (confusion[l.type] ??= {})[a.type] = (confusion[l.type][a.type] ?? 0) + 1;
    score('type', a.type === l.type, m, l.type, a.type);
    score('bucket', a.bucket === l.bucket, m, l.bucket, a.bucket);
    if (l.type === 'otp') score('otp', a.otp === l.otp, m, l.otp, a.otp);
    if (l.txn) {
      const t = a.txn;
      score('txn.detected', !!t, m, 'txn', a.type);
      if (t) {
        score('txn.direction', t.direction === l.txn.direction, m, l.txn.direction, t.direction);
        score('txn.amount', t.amountPaise === l.txn.amountPaise, m, l.txn.amountPaise, t.amountPaise);
        score('txn.account', (t.account?.key ?? null) === l.txn.accountKey, m, l.txn.accountKey, t.account?.key ?? null);
        score('txn.category', t.categoryId === l.txn.categoryId, m, l.txn.categoryId, t.categoryId);
        if (l.txn.categoryInferable) score('txn.category.named', t.categoryId === l.txn.categoryId, m, l.txn.categoryId, t.categoryId);
        score('txn.isTransfer', t.isTransfer === l.txn.isTransfer, m, l.txn.isTransfer, t.isTransfer);
        score('txn.balance', t.balancePaise === l.txn.balancePaise, m, l.txn.balancePaise, t.balancePaise);
        score('txn.limit', t.availableLimitPaise === l.txn.availableLimitPaise, m, l.txn.availableLimitPaise, t.availableLimitPaise);
      }
    } else {
      score('no_false_txn', !a.txn, m, null, a.txn);
    }
    if (l.reminder) {
      const r = a.reminder;
      score('reminder.detected', !!r, m, l.reminder.kind, a.type);
      if (r) {
        score('reminder.kind', r.kind === l.reminder.kind, m, l.reminder.kind, r.kind);
        score('reminder.dueAt', r.dueAt === l.reminder.dueAt, m, l.reminder.dueAt && new Date(l.reminder.dueAt).toISOString(), r.dueAt && new Date(r.dueAt).toISOString());
        if (l.reminder.amountPaise !== null) score('reminder.amount', r.amountPaise === l.reminder.amountPaise, m, l.reminder.amountPaise, r.amountPaise);
        score('reminder.account', (r.account?.key ?? null) === l.reminder.accountKey, m, l.reminder.accountKey, r.account?.key ?? null);
      }
    }
    if (l.balance) score('balance', a.balance?.account.key === l.balance.accountKey && a.balance.balancePaise === l.balance.balancePaise, m, l.balance, a.balance);
    // accounts may only come from completed transactions and balance messages
    if (!l.txn && !l.balance) score('no_false_account', !a.txn?.account && !a.balance, m, null, a.txn?.account ?? a.balance);
  });

  const needsReview: Report['needsReview'] = [];
  sms.forEach((m, i) => {
    const t = results[i].txn;
    if (t && !t.account && !labels[m.id]?.duplicateOf) needsReview.push({ id: m.id, address: m.address, body: m.body, labelled: labels[m.id]?.txn?.accountKey ?? null });
  });
  const parsedBy = { template: 0, generic: 0, other: 0 };
  sms.forEach((m, i) => {
    if (!labels[m.id]?.txn) return;
    const p = results[i].parsedBy ?? '';
    if (p.startsWith('template:')) parsedBy.template++;
    else if (p === 'generic') parsedBy.generic++;
    else parsedBy.other++;
  });
  const known = new Set<string>();
  results.forEach((r) => {
    if (r.txn?.account) known.add(r.txn.account.key);
    if (r.balance) known.add(r.balance.account.key);
  });
  const unassignedAfterPass = needsReview.filter((n) => {
    const t = results[sms.findIndex((m) => m.id === n.id)].txn!;
    return !resolveHint(t.accountHint ?? null, [...known], new Map()).key;
  }).length;
  const ledger: Report['ledger'] = { missing: [], extra: [], wrongBalance: [], n: 0 };
  if (expectedLedger) {
    const accs = buildAccounts(sms.map((m, i) => ({ analysis: results[i], date: m.date })));
    const got = new Map<string, (typeof accs)[number]>();
    for (const a of accs) {
      got.set(a.ref.key, a);
      for (const al of a.aliases) got.set(al, a);
    }
    for (const [k, v] of Object.entries(expectedLedger)) {
      ledger.n++;
      const g = got.get(k);
      if (!g) ledger.missing.push(k);
      else {
        const want = v.balancePaise ?? v.availableLimitPaise;
        const have = v.balancePaise !== null ? g.balancePaise : g.availableLimitPaise;
        if (want !== have) ledger.wrongBalance.push({ key: k, want, got: have });
      }
    }
    for (const a of accs) if (!(a.ref.key in expectedLedger) && !a.aliases.some((x) => x in expectedLedger)) ledger.extra.push(a.ref.key);
  }
  return { fields, confusion, errors, ledger, needsReview, unassignedAfterPass, parsedBy, msPerMessage: ms };
}

export function pct(s: FieldScore): string {
  return s.n ? `${((100 * s.ok) / s.n).toFixed(1)}%` : '-';
}

