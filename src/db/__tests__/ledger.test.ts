import { describe, expect, it } from 'vitest';

import { decryptBackup, encryptBackup, fromBase64, toBase64, utf8Decode, utf8Encode, WrongPassphraseError } from '../backupCrypto';
import { fingerprint, threadKeyFor } from '../keys';
import {
  alertsToFire,
  budgetLevel,
  budgetProgress,
  formatPaise,
  monthRange,
  newerBalance,
  parseRupees,
  reminderKey,
  reminderNotifyAt,
  summarize,
  type LedgerTxn,
} from '../ledger';

function t(p: Partial<LedgerTxn>): LedgerTxn {
  return {
    id: Math.random().toString(36),
    source: 'device',
    direction: 'debit',
    amountPaise: 10000,
    categoryId: 'food',
    isTransfer: false,
    excluded: false,
    duplicateOf: null,
    accountKey: 'hdfc:bank:1234',
    occurredAt: new Date(2025, 0, 15).getTime(),
    counterparty: null,
    ...p,
  };
}

describe('money formatting', () => {
  it('groups in the Indian style', () => {
    expect(formatPaise(0)).toBe('₹0.00');
    expect(formatPaise(8327)).toBe('₹83.27');
    expect(formatPaise(1543707)).toBe('₹15,437.07');
    expect(formatPaise(1234567890)).toBe('₹1,23,45,678.90');
    expect(formatPaise(-50000, { decimals: false })).toBe('-₹500');
  });
  it('parses rupees to integer paise', () => {
    expect(parseRupees('83.27')).toBe(8327);
    expect(parseRupees('1,500')).toBe(150000);
    expect(parseRupees('₹ 2.5')).toBe(250);
    expect(parseRupees('0.1')).toBe(10);
    expect(parseRupees('1.234')).toBeNull();
    expect(parseRupees('-5')).toBeNull();
    expect(parseRupees('abc')).toBeNull();
  });
});

describe('summarize', () => {
  it('counts spend once, leaves out transfers, duplicates, exclusions and ATM cash', () => {
    const s = summarize([
      t({ amountPaise: 10000, categoryId: 'food' }),
      t({ amountPaise: 10000, categoryId: 'food', duplicateOf: 'x' }),
      t({ amountPaise: 5000, categoryId: 'shopping' }),
      t({ amountPaise: 99999, categoryId: 'transfer', isTransfer: true }),
      t({ amountPaise: 20000, categoryId: 'shopping', excluded: true }),
      t({ amountPaise: 300000, categoryId: 'cash_withdrawal' }),
      t({ amountPaise: 2000, categoryId: 'food', source: 'manual', accountKey: 'cash' }),
      t({ amountPaise: 5000000, direction: 'credit', categoryId: 'salary' }),
      t({ amountPaise: 700000, direction: 'credit', categoryId: 'transfer', isTransfer: true }),
    ]);
    expect(s.spentPaise).toBe(17000);
    expect(s.incomePaise).toBe(5000000);
    expect(s.cashWithdrawnPaise).toBe(300000);
    expect(s.byCategory).toEqual([
      { categoryId: 'food', paise: 12000, count: 2 },
      { categoryId: 'shopping', paise: 5000, count: 1 },
    ]);
  });
  it('respects the month range', () => {
    const jan = monthRange(new Date(2025, 0, 20).getTime());
    const s = summarize([t({ occurredAt: new Date(2025, 0, 31, 23, 59).getTime() }), t({ occurredAt: new Date(2025, 1, 1).getTime() })], jan);
    expect(s.spentPaise).toBe(10000);
    expect(jan.key).toBe('2025-01');
    expect(monthRange(new Date(2025, 0, 20).getTime(), -1).key).toBe('2024-12');
  });
});

describe('budgets', () => {
  it('levels at 80% and 100% with integer maths', () => {
    expect(budgetLevel(79_99, 100_00)).toBe(0);
    expect(budgetLevel(80_00, 100_00)).toBe(80);
    expect(budgetLevel(100_00, 100_00)).toBe(100);
    expect(budgetLevel(1, 0)).toBe(0);
  });
  it('fires each level once a month, and only the top level when both are crossed', () => {
    const summary = summarize([t({ amountPaise: 9000, categoryId: 'food' }), t({ amountPaise: 20000, categoryId: 'shopping' })]);
    const progress = budgetProgress(
      [
        { id: 'overall', limitPaise: 100000 },
        { id: 'food', limitPaise: 10000 },
        { id: 'shopping', limitPaise: 15000 },
      ],
      summary,
    );
    const fire = alertsToFire(progress, new Set());
    expect(fire.map((f) => [f.budgetId, f.level, f.record])).toEqual([
      ['food', 80, [80]],
      ['shopping', 100, [80, 100]],
    ]);
    expect(alertsToFire(progress, new Set(['food:80', 'shopping:80', 'shopping:100']))).toEqual([]);
  });
});

describe('balances', () => {
  it('keeps the latest stated balance', () => {
    const newer = { paise: 500, at: 2000 };
    expect(newerBalance(newer, { paise: 100, at: 1000 })).toBe(newer);
    expect(newerBalance(newer, { paise: 900, at: 3000 }).paise).toBe(900);
    expect(newerBalance(null, { paise: 1, at: 1 }).paise).toBe(1);
  });
});

describe('reminders', () => {
  it('collapses repeated notices of the same bill', () => {
    const due = new Date(2025, 0, 20, 0, 0).getTime();
    const a = reminderKey({ prefix: '', kind: 'card_bill', title: 'HDFC card bill', accountKey: 'hdfc:credit_card:1', dueAt: due, messageDate: 1 });
    const b = reminderKey({ prefix: '', kind: 'card_bill', title: 'Card bill due tomorrow', accountKey: 'hdfc:credit_card:1', dueAt: due + 3600_000, messageDate: 2 });
    expect(a).toBe(b);
    expect(reminderKey({ prefix: 'demo:', kind: 'card_bill', title: 'x', accountKey: 'k', dueAt: due, messageDate: 1 })).not.toBe(a);
  });
  it('notifies bills the day before at 9:00 and travel 3 hours before', () => {
    const now = new Date(2025, 0, 10, 12, 0).getTime();
    const due = new Date(2025, 0, 20, 18, 0).getTime();
    expect(reminderNotifyAt('card_bill', due, now)).toBe(new Date(2025, 0, 19, 9, 0).getTime());
    expect(reminderNotifyAt('flight', due, now)).toBe(new Date(2025, 0, 20, 15, 0).getTime());
    expect(reminderNotifyAt('card_bill', now - 1, now)).toBeNull();
    const soon = now + 3600_000;
    expect(reminderNotifyAt('card_bill', soon, now)).toBe(now + 60_000);
  });
});

describe('keys', () => {
  it('groups sender ids and phone numbers', () => {
    expect(threadKeyFor('VM-HDFCBK').key).toBe('HDFCBK');
    expect(threadKeyFor('AX-HDFCBK-S').key).toBe('HDFCBK');
    expect(threadKeyFor('HDFCBK').key).toBe('HDFCBK');
    expect(threadKeyFor('+91 98765 43210')).toEqual({ key: '9876543210', isPhone: true });
    expect(threadKeyFor('09876543210').key).toBe('9876543210');
    expect(threadKeyFor('56767').isPhone).toBe(false);
  });
  it('fingerprints are stable and source-separated', () => {
    const a = fingerprint('device', 'inbox', 'VM-HDFCBK', 1, 'hello');
    expect(fingerprint('device', 'inbox', 'AD-HDFCBK', 1, 'hello')).toBe(a);
    expect(fingerprint('demo', 'inbox', 'VM-HDFCBK', 1, 'hello')).toBe(`demo:${a}`);
    expect(fingerprint('device', 'inbox', 'VM-HDFCBK', 1, 'hello!')).not.toBe(a);
  });
});

describe('backup crypto', () => {
  const rnd = (n: number) => {
    const b = new Uint8Array(n);
    for (let i = 0; i < n; i++) b[i] = (i * 37 + n) & 255;
    return b;
  };
  it('round-trips UTF-8 and base64', () => {
    const s = 'Pawket ₹ 1,23,456 — नमस्ते 😀';
    expect(utf8Decode(utf8Encode(s))).toBe(s);
    expect(utf8Encode(s)).toEqual(new TextEncoder().encode(s));
    for (const n of [0, 1, 2, 3, 4, 5, 31]) {
      const b = rnd(n);
      expect(fromBase64(toBase64(b))).toEqual(b);
      expect(toBase64(b)).toBe(Buffer.from(b).toString('base64'));
    }
  });
  it('encrypts with AES-GCM and rejects a wrong passphrase', async () => {
    const text = JSON.stringify({ hello: 'दुनिया', n: 42 });
    const env = await encryptBackup(text, 'correct horse', rnd, { N: 1024 });
    expect(env).not.toContain('दुनिया');
    expect(JSON.parse(env).kdf.N).toBe(1024);
    expect(await decryptBackup(env, 'correct horse')).toBe(text);
    await expect(decryptBackup(env, 'wrong horse!')).rejects.toBeInstanceOf(WrongPassphraseError);
    const tampered = JSON.parse(env);
    tampered.ct = toBase64(fromBase64(tampered.ct).map((x, i) => (i === 0 ? x ^ 1 : x)));
    await expect(decryptBackup(JSON.stringify(tampered), 'correct horse')).rejects.toBeInstanceOf(WrongPassphraseError);
    await expect(encryptBackup(text, 'short', rnd)).rejects.toThrow();
  });
});
