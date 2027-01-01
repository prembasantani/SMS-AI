/** computeBalance(): the balance maths of docs/V2.md "Balance logic", integer paise. */
import { describe, expect, it } from 'vitest';
import { computeBalance, type BalanceInput, type BalanceTxn } from '../ledger';

const DAY = 86_400_000;
const T = Date.UTC(2027, 0, 10);
const month = { start: Date.UTC(2027, 0, 1), end: Date.UTC(2027, 1, 1) };

let n = 0;
function tx(p: Partial<BalanceTxn> & { direction: 'debit' | 'credit'; amountPaise: number; occurredAt: number }): BalanceTxn {
  return { id: `t${++n}`, counts: true, spend: p.direction === 'debit', balancePaise: null, availableLimitPaise: null, ...p };
}
const input = (p: Partial<BalanceInput>): BalanceInput => ({ isCard: false, txns: [], stated: [], user: null, totalLimitPaise: null, month, ...p });

describe('computeBalance', () => {
  it('anchor, then later transactions: estimated', () => {
    const r = computeBalance(input({
      txns: [
        tx({ direction: 'debit', amountPaise: 500_00, occurredAt: T, balancePaise: 10_000_00 }),
        tx({ direction: 'debit', amountPaise: 250_00, occurredAt: T + DAY }),
        tx({ direction: 'credit', amountPaise: 1_000_00, occurredAt: T + 2 * DAY }),
      ],
    }));
    expect(r).toMatchObject({ balancePaise: 10_750_00, source: 'bank', anchorAt: T, estimated: true });
  });

  it('the anchor transaction itself and earlier ones are not added again', () => {
    const r = computeBalance(input({
      txns: [
        tx({ direction: 'debit', amountPaise: 100_00, occurredAt: T - DAY }),
        tx({ direction: 'debit', amountPaise: 500_00, occurredAt: T, balancePaise: 10_000_00 }),
      ],
    }));
    expect(r).toMatchObject({ balancePaise: 10_000_00, estimated: false });
  });

  it('the latest stated balance wins, from a transaction or a balance-only message', () => {
    const r = computeBalance(input({
      txns: [tx({ direction: 'debit', amountPaise: 500_00, occurredAt: T, balancePaise: 10_000_00 })],
      stated: [{ kind: 'balance', paise: 9_000_00, at: T + DAY }, { kind: 'limit', paise: 1, at: T + 5 * DAY }],
    }));
    expect(r).toMatchObject({ balancePaise: 9_000_00, anchorAt: T + DAY, estimated: false });
  });

  it('duplicates and excluded transactions are skipped; transfers count', () => {
    const r = computeBalance(input({
      txns: [
        tx({ direction: 'credit', amountPaise: 1_000_00, occurredAt: T, balancePaise: 5_000_00 }),
        tx({ direction: 'debit', amountPaise: 300_00, occurredAt: T + DAY, counts: false }), // duplicate
        tx({ direction: 'debit', amountPaise: 2_000_00, occurredAt: T + DAY, spend: false }), // transfer to own card
      ],
    }));
    expect(r.balancePaise).toBe(3_000_00);
    expect(r.estimated).toBe(true);
    expect(r.spentThisMonthPaise).toBe(0);
  });

  it("uses the user's balance only when the bank stated none", () => {
    const txns = [tx({ direction: 'debit', amountPaise: 100_00, occurredAt: T + DAY })];
    expect(computeBalance(input({ txns, user: { paise: 2_000_00, at: T } }))).toMatchObject({ balancePaise: 1_900_00, source: 'user', anchorAt: T, estimated: true });
    // a newer user entry replaces an older bank statement ("Update" on a stale balance) ...
    const userNewer = computeBalance(input({ txns, user: { paise: 2_000_00, at: T }, stated: [{ kind: 'balance', paise: 50_00, at: T - DAY }] }));
    expect(userNewer).toMatchObject({ source: 'user', balancePaise: 1_900_00 });
    // ... and a newer bank statement replaces the user's entry
    const bankNewer = computeBalance(input({ txns, user: { paise: 2_000_00, at: T - DAY }, stated: [{ kind: 'balance', paise: 5_000_00, at: T }] }));
    expect(bankNewer).toMatchObject({ source: 'bank', balancePaise: 4_900_00 });
  });

  it('an estimate below zero means alerts are missing: keep the last stated balance and flag it stale', () => {
    const r = computeBalance(input({
      txns: [
        tx({ direction: 'debit', amountPaise: 100_00, occurredAt: T, balancePaise: 1_000_00 }),
        tx({ direction: 'debit', amountPaise: 5_000_00, occurredAt: T + DAY }), // salary credit never arrived as SMS
      ],
    }));
    expect(r).toMatchObject({ balancePaise: 1_000_00, source: 'bank', anchorAt: T, estimated: false, stale: true });
  });

  it('an anchor more than 45 days older than the latest alert is stale', () => {
    const r = computeBalance(input({
      txns: [
        tx({ direction: 'debit', amountPaise: 100_00, occurredAt: T, balancePaise: 90_000_00 }),
        tx({ direction: 'debit', amountPaise: 50_00, occurredAt: T + 46 * DAY }),
      ],
    }));
    expect(r).toMatchObject({ balancePaise: 90_000_00, estimated: false, stale: true });
    const fresh = computeBalance(input({
      txns: [
        tx({ direction: 'debit', amountPaise: 100_00, occurredAt: T, balancePaise: 90_000_00 }),
        tx({ direction: 'debit', amountPaise: 50_00, occurredAt: T + 10 * DAY }),
      ],
    }));
    expect(fresh).toMatchObject({ balancePaise: 89_950_00, estimated: true, stale: false });
  });

  it('no anchor: no number, but spent this month', () => {
    const r = computeBalance(input({
      txns: [
        tx({ direction: 'debit', amountPaise: 120_00, occurredAt: T }),
        tx({ direction: 'debit', amountPaise: 80_00, occurredAt: month.start - DAY }),
      ],
    }));
    expect(r).toEqual({ balancePaise: null, source: null, anchorAt: null, estimated: false, stale: false, availableLimitPaise: null, outstandingPaise: null, spentThisMonthPaise: 120_00 });
  });

  it('credit card: available limit minus spends plus payments since the stated limit; outstanding from the total', () => {
    const r = computeBalance(input({
      isCard: true,
      totalLimitPaise: 1_00_000_00,
      txns: [
        tx({ direction: 'debit', amountPaise: 1_000_00, occurredAt: T, availableLimitPaise: 60_000_00 }),
        tx({ direction: 'debit', amountPaise: 2_000_00, occurredAt: T + DAY }),
        tx({ direction: 'credit', amountPaise: 5_000_00, occurredAt: T + 2 * DAY, spend: false }), // card payment
      ],
      stated: [{ kind: 'balance', paise: 1, at: T + 3 * DAY }], // a bank balance never anchors a card
    }));
    expect(r).toMatchObject({ balancePaise: 63_000_00, availableLimitPaise: 63_000_00, outstandingPaise: 37_000_00, estimated: true, spentThisMonthPaise: 3_000_00 });
  });

  it('credit card without a total limit has no outstanding', () => {
    const r = computeBalance(input({ isCard: true, stated: [{ kind: 'limit', paise: 20_965_44, at: T }] }));
    expect(r).toMatchObject({ availableLimitPaise: 20_965_44, outstandingPaise: null, estimated: false, source: 'bank' });
  });
});
