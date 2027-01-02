import { describe, expect, it } from 'vitest';

import { SQLiteDatabase } from './shims/expo-sqlite';
import { __setDbForTests, migrate, type Db } from '../src/db/database';
import {
  buildAccountTimeline,
  computeBalance,
  computeMonthNet,
  computePortfolioSummary,
  computeSectionTotals,
  summarize,
  type BalanceTxn,
} from '../src/db/ledger';
import * as repo from '../src/db/repo';
import { MIGRATIONS } from '../src/db/schema';
import { importMessages } from '../src/db/sync';

const DAY = 86_400_000;
const T0 = Date.UTC(2027, 0, 2, 10, 0);
const month = { start: Date.UTC(2027, 0, 1), end: Date.UTC(2027, 1, 1) };

let seq = 0;
const cardTx = (direction: 'debit' | 'credit', amountPaise: number, occurredAt: number, availableLimitPaise: number | null = null): BalanceTxn => ({
  id: `ct${++seq}`,
  direction,
  amountPaise,
  occurredAt,
  counts: true,
  spend: direction === 'debit',
  balancePaise: null,
  availableLimitPaise,
});

async function freshDb(): Promise<SQLiteDatabase> {
  const d = new SQLiteDatabase();
  await migrate(d as unknown as Db);
  __setDbForTests(d as unknown as Db);
  return d;
}


describe('v8 inline account timeline (transactions + audit entries)', () => {
  it('orders transactions and audit entries chronologically without double-counting totals', async () => {
    await freshDb();
    const past = Date.now() - 120_000;
    await importMessages(
      [
        {
          id: 'b1',
          address: 'VK-HDFCBK',
          body: 'Rs.100.00 debited from A/c XX4321 on 02-01-27 to CAFE (UPI Ref 123456789111). Avl Bal Rs.200.00',
          date: past,
          box: 'inbox',
          read: true,
        },
        {
          id: 'b2',
          address: 'VK-HDFCBK',
          body: 'Rs.50.00 debited from A/c XX4321 on 02-01-27 to BAKERY (UPI Ref 123456789112).',
          date: past + 20_000,
          box: 'inbox',
          read: true,
        },
      ],
      'device',
    );
    const key = (await repo.listAccounts())[0].key;
    // User corrects balance from 200 -> 500 (+300) between b1 and b2
    await repo.setUserBalance(key, 500_00, past + 10_000);
    const rows = await repo.statementBetween(key, past - DAY, past + DAY, 50);
    const cafe = rows.find((r) => r.amount_paise === 100_00)!;
    await repo.saveTxnEdits(cafe.id, { categoryId: 'entertainment' });

    const audits = await repo.listAuditForAccount(key, 50);
    const timeline = buildAccountTimeline(rows, audits);
    expect(timeline.filter((e) => e.kind === 'txn')).toHaveLength(2);
    expect(timeline.filter((e) => e.kind === 'audit')).toHaveLength(2);

    // Newest-first check: category edit (now) -> b2 (past+20s) -> balance edit (past+10s) -> b1 (past)
    expect(timeline.map((e) => e.kind)).toEqual(['audit', 'txn', 'audit', 'txn']);

    // Balance correction never inflates Spent/Received/Net
    const ledger = await repo.ledgerBetween(past - DAY, past + DAY);
    const sum = summarize(ledger);
    expect(sum.spentPaise).toBe(150_00);
    expect(sum.incomePaise).toBe(0);

    const net = computeMonthNet(200_00, 450_00, 150_00, 0);
    expect(net).toEqual({ netPaise: -150_00, reconciled: false, adjustmentPaise: 400_00 });
  });
});
