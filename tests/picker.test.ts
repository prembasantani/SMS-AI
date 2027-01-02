import { describe, expect, it } from 'vitest';

import { filterPickerAccounts, hasAccountActivity } from '../src/db/ledger';

describe('account picker & ghost zero-transaction filtering', () => {
  it('hides linked debit cards and pure zero-transaction ghost shells in TxnSheet picker', () => {
    const accounts = [
      { key: 'icici:bank:417', txn_count: 12, linkedTo: null, linkedCards: [], balance_paise: 20365, avail_limit_paise: null },
      { key: 'kotak:bank:6574', txn_count: 4, linkedTo: null, linkedCards: ['kotak:debit_card:7868'], balance_paise: null, avail_limit_paise: null },
      { key: 'kotak:debit_card:7868', txn_count: 2, linkedTo: 'kotak:bank:6574', linkedCards: [], balance_paise: null, avail_limit_paise: null },
      { key: 'ghost:bank:0000', txn_count: 0, linkedTo: null, linkedCards: [], balance_paise: null, avail_limit_paise: null },
      { key: 'bank_via_card:bank:1111', txn_count: 0, linkedTo: null, linkedCards: ['bank_via_card:debit_card:2222'], balance_paise: null, avail_limit_paise: null },
      { key: 'bank_via_card:debit_card:2222', txn_count: 3, linkedTo: 'bank_via_card:bank:1111', linkedCards: [], balance_paise: null, avail_limit_paise: null },
      { key: 'cash', txn_count: 5, linkedTo: null, linkedCards: [], balance_paise: null, avail_limit_paise: null },
    ];

    const shown = filterPickerAccounts(accounts, null).map((a) => a.key);
    expect(shown).toEqual(['icici:bank:417', 'kotak:bank:6574', 'bank_via_card:bank:1111']);
    expect(shown).not.toContain('kotak:debit_card:7868');
    expect(shown).not.toContain('ghost:bank:0000');
    expect(shown).not.toContain('cash');

    // Keeps the currently selected account even if it is an empty shell or linked card
    expect(filterPickerAccounts(accounts, 'ghost:bank:0000').map((a) => a.key)).toContain('ghost:bank:0000');
  });

  it('hasAccountActivity keeps accounts with transactions, linked-card txns or a user entry', () => {
    const empty = { key: 'a:bank:1', txn_count: 0, linkedCards: [], balance_paise: null, avail_limit_paise: null };
    expect(hasAccountActivity(empty, [empty], null)).toBe(false);
    // a balance, limit or due stated for a number with no transactions does not make a ledger
    expect(hasAccountActivity(empty, [empty], { balancePaise: 1000, source: 'bank' })).toBe(false);
    expect(hasAccountActivity(empty, [empty], { availableLimitPaise: 50000, statementDuePaise: 12000 })).toBe(false);
    expect(hasAccountActivity(empty, [empty], { balancePaise: 1000, source: 'user' })).toBe(true);
    expect(hasAccountActivity({ ...empty, txn_count: 1 }, [empty], null)).toBe(true);
  });
});
