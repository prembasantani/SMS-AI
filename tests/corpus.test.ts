/**
 * Accuracy on the synthetic corpus (data/sample-sms.json + data/labels.json). The hard ledger rules must
 * hold on every message; the softer fields have floors a little under the measured values so a regression
 * fails the build.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { RawSms } from '../src/core';
import { generate, type Label } from '../tools/gen/corpus';
import { evaluate } from '../tools/evaluate';

const root = join(__dirname, '..');
const sms: RawSms[] = JSON.parse(readFileSync(join(root, 'data/sample-sms.json'), 'utf8'));
const file = JSON.parse(readFileSync(join(root, 'data/labels.json'), 'utf8'));
const labels: Record<string, Label> = file.labels;
const rep = evaluate(sms, labels, file.ledger);
const acc = (f: string) => rep.fields[f].ok / rep.fields[f].n;

describe('corpus', () => {
  it('is about 2000 messages over 12 months, under 2 MB', () => {
    expect(sms.length).toBeGreaterThan(1800);
    const span = sms[sms.length - 1].date - sms[0].date;
    expect(span).toBeGreaterThan(330 * 86_400_000);
    expect(span).toBeLessThanOrEqual(366 * 86_400_000);
    expect(readFileSync(join(root, 'data/sample-sms.json')).length).toBeLessThan(2 * 1024 * 1024);
    expect(Object.keys(labels)).toHaveLength(sms.length);
  });

  it('matches the seeded generator', () => {
    const g = generate({ seed: file.seed, count: 2000, ref: file.referenceDate, groups: ['A', 'B'] });
    expect(g.sms).toEqual(sms);
  });

  it('never creates a transaction or an account from the wrong kind of message', () => {
    expect(rep.errors.no_false_txn ?? []).toEqual([]);
    expect(rep.errors.no_false_account ?? []).toEqual([]);
  });

  it('finds every account, invents none, and shows the latest stated balance', () => {
    expect(rep.ledger.missing).toEqual([]);
    expect(rep.ledger.extra).toEqual([]);
    expect(rep.ledger.wrongBalance).toEqual([]);
  });

  it('money fields are exact', () => {
    for (const f of ['txn.detected', 'txn.direction', 'txn.amount', 'txn.account', 'txn.isTransfer', 'txn.balance', 'txn.limit'])
      expect(acc(f), f).toBeGreaterThanOrEqual(0.99);
  });

  it('types, OTPs, reminders and categories stay above their floors', () => {
    expect(acc('type')).toBeGreaterThanOrEqual(0.98);
    expect(acc('bucket')).toBeGreaterThanOrEqual(0.98);
    expect(acc('otp')).toBeGreaterThanOrEqual(0.98);
    expect(acc('reminder.kind')).toBeGreaterThanOrEqual(0.97);
    expect(acc('reminder.dueAt')).toBeGreaterThanOrEqual(0.97);
    expect(acc('txn.category.named')).toBeGreaterThanOrEqual(0.97);
    expect(acc('txn.category')).toBeGreaterThanOrEqual(0.93);
  });
});
