/**
 * The naive Bayes tie-breaker: TS inference matches the Python trainer, and it only ever picks "soft" types
 * for messages the rules cannot place. Cases are from senders and wording absent from the generator.
 */
import { describe, expect, it } from 'vitest';
import { analyze } from '../src/core';
import { predictType } from '../src/core/model';
import report from '../tools/model-report.json';
import { sms } from './helpers';

describe('model weights', () => {
  it('TS inference reproduces the Python predictions', () => {
    expect(report.checks.length).toBeGreaterThan(10);
    for (const c of report.checks) {
      const p = predictType(c.x)!;
      expect(p.type).toBe(c.pred);
      expect(p.confidence).toBeCloseTo(c.conf, 3);
    }
  });
});

describe('messages the rules alone cannot place', () => {
  const cases: Array<[string, string, string]> = [
    ['AD-FITPSS', 'Big savings this weekend only at FitPass: 3 months for the price of 1', 'promotional'],
    ['VM-CLBMHD', 'Your Club Mahindra membership renewal is pending. Renew to keep enjoying holidays', 'reminder'],
    ['JD-UPGRAD', 'Upskill with a PG program in Data Science from IIIT. Batch starts soon, seats filling fast', 'promotional'],
    ['VK-MYGATE', 'Your guest Ramesh has been approved for entry at Tower B', 'service'],
    ['AD-PORTER', 'Your Porter driver Suresh is arriving at the pickup point in 5 mins', 'delivery'],
    ['VM-DUNZOO', 'Your Dunzo package has reached the drop location', 'delivery'],
    ['AX-URBNCO', 'Your Urban Company professional will arrive tomorrow at 10 AM for AC service', 'reminder'],
    ['VM-LENSKT', 'Eye test at home now available in your city. Book a slot today', 'promotional'],
    ['JM-TSTBKS', 'Your gas cylinder refill booking no 123456 is registered', 'service'],
    ['VM-NEWSPR', 'Subscribe to ePaper at 50% off for a year', 'promotional'],
  ];
  it.each(cases)('%s: %s', (address, body, want) => {
    const a = analyze(sms(address, body));
    expect(a.type).toBe(want);
    expect(a.txn).toBeNull();
  });

  it('never turns a message into a transaction or an OTP', () => {
    // the model alone scores this as a transaction; without amount + account evidence it must not be one
    const a = analyze(sms('JD-UPGRAD', 'Upskill with a PG program in Data Science from IIIT. Batch starts soon'));
    expect(['transaction', 'otp']).not.toContain(a.type);
  });

  it('runs fast enough for a 20k-message inbox', () => {
    const msgs = Array.from({ length: 2000 }, (_, i) =>
      sms(i % 2 ? 'VM-HDFCBK' : 'AD-RANDOM', i % 2 ? `Rs ${i}.00 debited from a/c **4821 to SWIGGY. Ref 6348${String(i).padStart(8, '0')}` : `Hello offer number ${i} for you`),
    );
    const t0 = performance.now();
    for (const m of msgs) analyze(m);
    const perMsg = (performance.now() - t0) / msgs.length;
    expect(perMsg).toBeLessThan(2); // 20k messages in < 40 s even on a slow phone; ~0.1-0.5 ms on a laptop
  });
});
