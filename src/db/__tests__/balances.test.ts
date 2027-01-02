/** computeBalance(): the balance maths of docs/V2.md "Balance logic", integer paise. */
import { describe, expect, it } from 'vitest';
import { aggregateSpendSeries, computeBalance, computePortfolioSummary, type BalanceInput, type BalanceTxn, type LedgerTxn } from '../ledger';

const DAY = 86_400_000;
const T = Date.UTC(2027, 0, 10);
const month = { start: Date.UTC(2027, 0, 1), end: Date.UTC(2027, 1, 1) };

let n = 0;
function tx(p: Partial<BalanceTxn> & { direction: 'debit' | 'credit'; amountPaise: number; occurredAt: number }): BalanceTxn {
  return { id: `t${++n}`, counts: true, spend: p.direction === 'debit', balancePaise: null, availableLimitPaise: null, ...p };
}
const input = (p: Partial<BalanceInput>): BalanceInput => ({ isCard: false, txns: [], stated: [], user: null, month, ...p });



describe('aggregateSpendSeries', () => {
  const now = new Date(2027, 0, 15, 12, 0, 0).getTime();
  const mk = (p: Partial<LedgerTxn>): LedgerTxn => ({
    id: `l${++n}`,
    source: 'device',
    direction: 'debit',
    amountPaise: 100_00,
    categoryId: 'food',
    isTransfer: false,
    excluded: false,
    duplicateOf: null,
    accountKey: 'hdfc:bank:1234',
    occurredAt: now,
    counterparty: 'Test',
    ...p,
  });

  it('groups spend by day, week, and month while skipping transfers, duplicates, excluded, and ATM withdrawals', () => {
    const txns: LedgerTxn[] = [
      mk({ amountPaise: 200_00, categoryId: 'food', occurredAt: now }),
      mk({ amountPaise: 300_00, categoryId: 'travel', occurredAt: new Date(2027, 0, 14, 9).getTime() }),
      mk({ amountPaise: 500_00, categoryId: 'shopping', occurredAt: new Date(2027, 0, 15, 10).getTime(), source: 'manual', accountKey: 'cash' }),
      mk({ amountPaise: 999_00, isTransfer: true, occurredAt: now }),
      mk({ amountPaise: 999_00, excluded: true, occurredAt: now }),
      mk({ amountPaise: 999_00, duplicateOf: 'x', occurredAt: now }),
      mk({ amountPaise: 999_00, categoryId: 'cash_withdrawal', occurredAt: now }),
      mk({ amountPaise: 999_00, direction: 'credit', occurredAt: now }),
    ];

    const days = aggregateSpendSeries(txns, 'day', now, 7);
    expect(days).toHaveLength(7);
    expect(days[6].totalPaise).toBe(700_00);
    expect(days[5].totalPaise).toBe(300_00);
    expect(days[6].byCategory.map((c) => c.categoryId)).toEqual(['shopping', 'food']);

    const weeks = aggregateSpendSeries(txns, 'week', now, 4);
    expect(weeks).toHaveLength(4);
    expect(weeks[3].totalPaise).toBe(1_000_00);

    const months = aggregateSpendSeries(txns, 'month', now, 6);
    expect(months).toHaveLength(6);
    expect(months[5].totalPaise).toBe(1_000_00);
  });
});
