import { describe, expect, it, vi } from 'vitest';

import { SQLiteDatabase } from './shims/expo-sqlite';
import { threadKeyFor } from '../src/db/keys';
import { __setDbForTests, migrate, type Db } from '../src/db/database';
import * as repo from '../src/db/repo';
import { importMessages } from '../src/db/sync';
import {
  aggregateSpendSeries,
  comparePeriods,
  computeCashFlow,
  previousBucketRange,
  topMerchants,
  type LedgerTxn,
} from '../src/db/ledger';

vi.mock('../src/ui/themes/fonts', () => ({
  FONTS: { grotesk: 'SpaceGrotesk-Bold', mono: 'SpaceMono-Bold' },
  FONT_FILES: {},
}));
vi.mock('../src/ui/themes/art', () => ({
  CatEars: () => null,
  CatMascot: () => null,
  Paw: () => null,
  WaveEdge: () => null,
  WaveOrnament: () => null,
  DoubleRule: () => null,
}));
vi.mock('../src/ui/themes/dogs', () => ({
  GoldenMascot: () => null,
  HuskyMascot: () => null,
  ShepherdMascot: () => null,
  PugMascot: () => null,
  BeagleMascot: () => null,
  ShihTzuMascot: () => null,
  Bone: () => null,
  DogEarsPointy: () => null,
  DogEarsFloppy: () => null,
  ShihTzuBow: () => null,
}));

function makeTxn(overrides: Partial<LedgerTxn> = {}): LedgerTxn {
  return {
    id: overrides.id ?? 't1',
    source: overrides.source ?? 'device',
    direction: overrides.direction ?? 'debit',
    amountPaise: overrides.amountPaise ?? 10000,
    categoryId: overrides.categoryId ?? 'food',
    isTransfer: overrides.isTransfer ?? false,
    excluded: overrides.excluded ?? false,
    duplicateOf: overrides.duplicateOf ?? null,
    accountKey: overrides.accountKey ?? 'hdfc:bank:1111',
    occurredAt: overrides.occurredAt ?? new Date(2027, 0, 2, 12, 0).getTime(),
    counterparty: overrides.counterparty ?? 'Swiggy',
  };
}

describe('v6 analytics helpers', () => {
  const jan2 = new Date(2027, 0, 2, 12, 0).getTime();
  const jan2Range = {
    start: new Date(2027, 0, 2, 0, 0).getTime(),
    end: new Date(2027, 0, 3, 0, 0).getTime(),
  };

  it('computes cash flow excluding transfers, card bill payments, duplicates, excluded, and ATM withdrawals', () => {
    const txns: LedgerTxn[] = [
      makeTxn({ id: 'spend1', direction: 'debit', amountPaise: 50000, categoryId: 'food' }),
      makeTxn({ id: 'inc1', direction: 'credit', amountPaise: 200000, categoryId: 'salary', counterparty: 'Employer' }),
      makeTxn({ id: 'xfer1', direction: 'debit', amountPaise: 40000, categoryId: 'transfer', isTransfer: true }),
      makeTxn({ id: 'xfer2', direction: 'credit', amountPaise: 40000, categoryId: 'transfer', isTransfer: true }),
      makeTxn({ id: 'atm', direction: 'debit', amountPaise: 100000, categoryId: 'cash_withdrawal' }),
      makeTxn({ id: 'dup', direction: 'debit', amountPaise: 50000, duplicateOf: 'spend1' }),
      makeTxn({ id: 'exc', direction: 'debit', amountPaise: 30000, excluded: true }),
    ];

    const cf = computeCashFlow(txns, jan2Range);
    expect(cf.spentPaise).toBe(50000);
    expect(cf.receivedPaise).toBe(200000);
    expect(cf.netPaise).toBe(150000);
    expect(cf.spendCount).toBe(1);
    expect(cf.incomeCount).toBe(1);
  });

  it('compares periods safely including zero previous spend', () => {
    expect(comparePeriods(15000, 10000)).toEqual({ currentPaise: 15000, previousPaise: 10000, deltaPaise: 5000, pctChange: 50 });
    expect(comparePeriods(5000, 10000)).toEqual({ currentPaise: 5000, previousPaise: 10000, deltaPaise: -5000, pctChange: -50 });
    expect(comparePeriods(8000, 0)).toEqual({ currentPaise: 8000, previousPaise: 0, deltaPaise: 8000, pctChange: null });
    expect(comparePeriods(0, 0)).toEqual({ currentPaise: 0, previousPaise: 0, deltaPaise: 0, pctChange: null });
  });

  it('computes previous bucket ranges for day, week, and month', () => {
    const prevDay = previousBucketRange('day', jan2Range);
    expect(prevDay).toEqual({
      start: new Date(2027, 0, 1, 0, 0).getTime(),
      end: jan2Range.start,
    });
    const prevMonth = previousBucketRange('month', {
      start: new Date(2027, 0, 1, 0, 0).getTime(),
      end: new Date(2027, 1, 1, 0, 0).getTime(),
    });
    expect(prevMonth).toEqual({
      start: new Date(2026, 11, 1, 0, 0).getTime(),
      end: new Date(2027, 0, 1, 0, 0).getTime(),
    });
  });

  it('ranks normalised merchants and obeys account + category filters', () => {
    const txns: LedgerTxn[] = [
      makeTxn({ id: '1', accountKey: 'a1', categoryId: 'food', amountPaise: 30000, counterparty: 'ZOMATO LTD' }),
      makeTxn({ id: '2', accountKey: 'a1', categoryId: 'food', amountPaise: 25000, counterparty: 'zomato@hdfcbank' }),
      makeTxn({ id: '3', accountKey: 'a2', categoryId: 'entertainment', amountPaise: 90000, counterparty: 'BookMyShow' }),
      makeTxn({ id: '4', accountKey: 'a1', categoryId: 'transfer', isTransfer: true, amountPaise: 500000, counterparty: 'Self' }),
      makeTxn({ id: '5', accountKey: 'a1', categoryId: 'food', duplicateOf: '1', amountPaise: 30000, counterparty: 'Zomato' }),
    ];

    const all = topMerchants(txns, jan2Range);
    expect(all.map((m) => [m.key, m.paise, m.count])).toEqual([
      ['bookmyshow', 90000, 1],
      ['zomato', 55000, 2],
    ]);

    const onlyA1 = topMerchants(txns, jan2Range, { accountKeys: new Set(['a1']) });
    expect(onlyA1.map((m) => [m.key, m.paise, m.count])).toEqual([['zomato', 55000, 2]]);

    const onlyEnt = topMerchants(txns, jan2Range, { categoryId: 'entertainment' });
    expect(onlyEnt.map((m) => [m.key, m.paise, m.count])).toEqual([['bookmyshow', 90000, 1]]);
  });

  it('filters spend series uniformly by merged account key sets', () => {
    const txns: LedgerTxn[] = [
      makeTxn({ id: '1', accountKey: 'icici:bank:0417', amountPaise: 12000, occurredAt: jan2 }),
      makeTxn({ id: '2', accountKey: 'icici:debit_card:8417', amountPaise: 8000, occurredAt: jan2 }),
      makeTxn({ id: '3', accountKey: 'other:bank:9999', amountPaise: 50000, occurredAt: jan2 }),
    ];
    const allBuckets = aggregateSpendSeries(txns, 'day', jan2, 3);
    expect(allBuckets[allBuckets.length - 1].totalPaise).toBe(70000);

    const mergedBuckets = aggregateSpendSeries(txns, 'day', jan2, 3, new Set(['icici:bank:0417', 'icici:debit_card:8417']));
    expect(mergedBuckets[mergedBuckets.length - 1].totalPaise).toBe(20000);
  });
});

describe('v6 themes (dune & midnight)', () => {
  it('registers dune and midnight with distinct palettes, radii, and valid tokens', async () => {
    const { listThemes, getTheme, buildColors, contrast } = await import('../src/ui/themes/index');
    const ids = listThemes().map((t) => t.id);
    expect(ids).toContain('dune');
    expect(ids).toContain('midnight');

    const dune = getTheme('dune');
    const midnight = getTheme('midnight');
    expect(dune.name).toBe('Dune');
    expect(midnight.name).toBe('Midnight');
    expect(dune.radii.card).not.toBe(midnight.radii.card);
    expect(dune.deco.rowStyle).not.toBe(midnight.deco.rowStyle);
    expect(dune.light.bg).not.toBe(midnight.light.bg);
    expect(dune.dark.bg).not.toBe(midnight.dark.bg);

    const duneLight = buildColors(dune, 'light', dune.accents[0]);
    const midnightDark = buildColors(midnight, 'dark', midnight.accents[0]);
    expect(contrast(duneLight.onAccent, duneLight.accent)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(midnightDark.onAccent, midnightDark.accent)).toBeGreaterThanOrEqual(4.5);
  });
});

describe('v6 search pagination, filters & exact-message jump', () => {
  it('paginates beyond 200 hits, applies unread/thread/date filters, and computes window for old messages', async () => {
    const d = new SQLiteDatabase();
    await migrate(d as unknown as Db);
    __setDbForTests(d as unknown as Db);

    const DAY = 86_400_000;
    const base = Date.UTC(2027, 0, 2, 10, 0);
    const keyA = threadKeyFor('+919876543210').key;
    const keyB = threadKeyFor('+919876500000').key;
    const batch = [];
    for (let i = 0; i < 235; i++) {
      batch.push({
        id: `s${i}`,
        address: i % 5 === 0 ? '+919876543210' : '+919876500000',
        body: `v6token message number ${i}`,
        date: base - i * 3_600_000,
        box: 'inbox' as const,
        read: i % 3 !== 0,
      });
    }
    await importMessages(batch, 'device');

    const p1 = await repo.searchMessagesPaged('v6token', { limit: 100, offset: 0 });
    const p2 = await repo.searchMessagesPaged('v6token', { limit: 100, offset: 100 });
    const p3 = await repo.searchMessagesPaged('v6token', { limit: 100, offset: 200 });
    expect(p1.total).toBe(235);
    expect(p1.items.length).toBe(100);
    expect(p1.hasMore).toBe(true);
    expect(p2.items.length).toBe(100);
    expect(p2.hasMore).toBe(true);
    expect(p3.items.length).toBe(35);
    expect(p3.hasMore).toBe(false);

    // Unread filter with empty query
    const unreadPage = await repo.searchMessagesPaged('', { unreadOnly: true, limit: 200 });
    expect(unreadPage.total).toBe(79); // indices 0,3,6,...,234

    // Thread filter
    const threadPage = await repo.searchMessagesPaged('v6token', { threadKey: keyA, limit: 100 });
    expect(threadPage.total).toBe(47); // indices 0,5,...,230

    // Date filter (last ~2 days)
    const recent = await repo.searchMessagesPaged('v6token', { fromDate: base - 2 * DAY + 1, limit: 100 });
    expect(recent.total).toBe(48);

    // Exact match list & window sizing for a message far older than page 1 (limit 100)
    const matches = await repo.searchThreadMatches(keyB, 'v6token');
    expect(matches.length).toBe(188);
    const oldestMatch = matches[matches.length - 1];
    const windowSize = await repo.messageWindowForTarget(keyB, oldestMatch, 100);
    expect(windowSize).toBeGreaterThanOrEqual(188);
    const loaded = await repo.listMessages(keyB, windowSize);
    expect(loaded.some((m) => m.id === oldestMatch)).toBe(true);
  });
});
