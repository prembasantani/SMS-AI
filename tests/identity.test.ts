/** Account identity (docs/V2.md): suffix matching, ambiguity, the final pass, learned mappings, generic fixes. */
import { describe, expect, it } from 'vitest';
import { analyze, buildAccounts, canonicalize, canonicalKeys, resolveHint, resolveTxnAccount, ruleId } from '../src/core';
import { sms } from './helpers';

describe('suffix matching', () => {
  it('a 3-digit mask joins the one 4-digit account of the same issuer and kind', () => {
    const c = canonicalize(['sbi:bank:712', 'sbi:bank:6712', 'sbi:bank:6112']);
    expect(c.get('sbi:bank:712')).toEqual({ key: 'sbi:bank:6712', match: 'suffix' });
    expect(c.get('sbi:bank:6712')).toEqual({ key: 'sbi:bank:6712', match: 'exact' });
    // different digits are always different accounts
    expect(c.get('sbi:bank:6112')).toEqual({ key: 'sbi:bank:6112', match: 'exact' });
  });

  it('is ambiguous when two accounts end with the mask', () => {
    const c = canonicalize(['sbi:bank:712', 'sbi:bank:6712', 'sbi:bank:1712']);
    expect(c.get('sbi:bank:712')).toEqual({ key: null, match: null });
    expect(canonicalKeys(c).sort()).toEqual(['sbi:bank:1712', 'sbi:bank:6712']);
  });

  it('stays within issuer and kind', () => {
    const c = canonicalize(['icici:bank:417', 'icici:credit_card:6417', 'hdfc:bank:6417', 'icici:debit_card:6417']);
    expect(c.get('icici:bank:417')).toEqual({ key: 'icici:bank:417', match: 'exact' });
  });

  it('a short mask with no longer account is its own account', () => {
    const c = canonicalize(['canara:bank:456']);
    expect(canonicalKeys(c)).toEqual(['canara:bank:456']);
  });

  it('the ledger drops an ambiguous short mask instead of guessing', () => {
    const accs = buildAccounts(
      [
        sms('VM-SBIINB', 'Your A/C XXXXX6712 Credited INR 100.00 on 01/01/27. Avl Balance INR 1,000.00-SBI'),
        sms('VM-SBIINB', 'Your A/C XXXXX1712 Credited INR 100.00 on 01/01/27. Avl Balance INR 2,000.00-SBI'),
        sms('VM-SBIINB', 'Your A/C XX712 Debited INR 50.00 on 02/01/27. Avl Balance INR 950.00-SBI'),
      ].map((m) => ({ analysis: analyze(m), date: m.date })),
    );
    expect(accs.map((a) => a.ref.key).sort()).toEqual(['sbi:bank:1712', 'sbi:bank:6712']);
  });
});

describe('final pass', () => {
  const accounts = ['sbicard:credit_card:0921', 'hdfc:bank:3021', 'hdfc:credit_card:8842', 'hdfc:debit_card:6190'];
  it('attaches a digit-less transaction to the only account of that issuer and kind', () => {
    expect(resolveHint({ issuerId: 'sbicard', kind: 'credit_card', last: '' }, accounts, new Map())).toMatchObject({ key: 'sbicard:credit_card:0921', match: 'only-candidate' });
  });
  it('attaches partial digits to the one matching account', () => {
    expect(resolveHint({ issuerId: 'hdfc', kind: 'card', last: '842' }, accounts, new Map())).toMatchObject({ key: 'hdfc:credit_card:8842', match: 'suffix' });
  });
  it('leaves it unassigned when several accounts qualify or none has the digits', () => {
    expect(resolveHint({ issuerId: 'hdfc', kind: 'card', last: '' }, accounts, new Map()).key).toBeNull();
    expect(resolveHint({ issuerId: 'hdfc', kind: 'bank', last: '9999' }, accounts, new Map()).key).toBeNull();
    expect(resolveHint(null, accounts, new Map()).key).toBeNull();
  });
  it('a learned mapping wins (the owner chose it, so it is exact)', () => {
    const rules = new Map([[ruleId({ issuerId: 'hdfc', kind: 'card', last: '' }), 'hdfc:debit_card:6190']]);
    expect(resolveHint({ issuerId: 'hdfc', kind: 'card', last: '' }, accounts, rules)).toMatchObject({ key: 'hdfc:debit_card:6190', match: 'exact', learned: true });
  });
  it('an ambiguous raw mask can be placed by a learned mapping', () => {
    const canon = canonicalize(['sbi:bank:712', 'sbi:bank:6712', 'sbi:bank:1712']);
    const keys = canonicalKeys(canon);
    expect(resolveTxnAccount('sbi:bank:712', null, canon, keys, new Map()).key).toBeNull();
    const rules = new Map([[ruleId({ issuerId: 'sbi', kind: 'bank', last: '712' }), 'sbi:bank:1712']]);
    expect(resolveTxnAccount('sbi:bank:712', null, canon, keys, rules)).toMatchObject({ key: 'sbi:bank:1712', match: 'exact', learned: true });
  });
});

describe('generic extractor (templates off)', () => {
  const generic = (address: string, body: string) => analyze(sms(address, body), undefined, { templates: false });

  it('reads the kind word after the number (owner RBL case)', () => {
    const a = generic('VM-RBLBNK', 'XXXX4723 RBL Bank credit card: Rs 300 debited at UBER INDIA on 02 Jan');
    expect(a.txn?.account?.key).toBe('rbl:credit_card:4723');
    expect(a.parsedBy).toBe('generic');
  });
  it('the template path gives the same account, with high confidence', () => {
    const a = analyze(sms('VM-RBLBNK', 'XXXX4723 RBL Bank credit card: Rs 300 debited at UBER INDIA on 02 Jan'));
    expect(a.txn?.account?.key).toBe('rbl:credit_card:4723');
    expect(a.parsedBy).toBe('template:rbl.card_mask_first');
    expect(a.confidence).toBe('high');
  });
  it('an issuer named only in the signature counts for an unknown header', () => {
    const a = generic('JM-NSDLPX', 'A/c XX9925 debited Rs 177.00 on 30-Nov-26 for linked someone@okaxis. UPI Ref 633425451389 - NSDLPB');
    expect(a.txn?.account?.key).toBe('nsdlpb:bank:9925');
  });
  it('recognises a parenthesised card number', () => {
    const a = generic('VM-RBLCRD', 'INR966.00 spent at GREMY on RBL Bank credit card (4723) on 17-11-2026.AVL limit- INR51,440.26.');
    expect(a.txn?.account?.key).toBe('rbl:credit_card:4723');
  });
  it('keeps an account hint when there are no digits', () => {
    const a = generic('VM-SBICRD', 'We have received payment of Rs.2,023.80 via BBPS & the same has been credited to your SBI Credit Card.');
    expect(a.txn?.account).toBeNull();
    expect(a.txn?.accountHint).toEqual({ issuerId: 'sbicard', kind: 'credit_card', last: '' });
  });
  it('an unregistered header keeps a header-based hint', () => {
    const a = generic('VM-MHURBN', 'Dear Customer, Rs 750.00 debited from your A/c XX1290 on 14-12-26 to ZEPTO. Ref 634834343435. -Mahesh Urban Co-op Bank');
    expect(a.txn?.account).toBeNull();
    expect(a.txn?.accountHint).toEqual({ issuerId: 'hdr:MHURBN', kind: 'account', last: '1290' });
    expect(a.confidence).toBe('low');
  });
});

describe('parsedBy and confidence on every result', () => {
  it.each([
    ['AX-MYNTRA', '7731 is your Myntra login OTP. Valid for 10 min.', 'high'],
    ['+917012345678', 'Papa, I reached the hostel.', 'high'],
    ['VM-HDFCBK', 'Your request for Debit Card PIN change has been processed.', 'medium'],
  ])('%s', (address, body, conf) => {
    const a = analyze(sms(address, body));
    expect(a.parsedBy).toBeTruthy();
    expect(a.confidence).toBe(conf);
  });
});
