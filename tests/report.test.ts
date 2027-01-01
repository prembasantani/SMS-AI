/** maskForReport(): what may leave the phone in a shared parser report. */
import { describe, expect, it } from 'vitest';
import { analyze, maskForReport } from '../src/core';
import { sms } from './helpers';

const mask = (address: string, body: string) => maskForReport(body, analyze(sms(address, body)));

describe('parser report masking', () => {
  it('keeps amounts and the last 4 of account masks, hides every other digit', () => {
    const out = mask('VM-SBIINB', 'Your A/C XXXXX7012 Debited INR 5,000.00 on 14/12/26 -Transferred to Mr. RAMESH KUMAR. Avl Balance INR 12,345.67 Ref 700312345678-SBI');
    expect(out).toContain('XXXXX7012');
    expect(out).toContain('INR 5,000.00');
    expect(out).toContain('INR 12,345.67');
    expect(out).toContain('##/##/##');
    expect(out).toContain('Ref ############');
    expect(out).not.toMatch(/RAMESH|KUMAR/);
  });
  it('an unmasked long account number keeps only its last 4', () => {
    expect(mask('VM-MHURBN', 'Rs 750.00 debited from your A/c 00112233441290 on 14-12-26. -Mahesh Urban Bank')).toContain('##########1290');
  });
  it('replaces person names in UPI paths and VPAs, keeps merchant gateways', () => {
    const out = mask('AX-AXISBK', 'INR 5,000.00 credited\nA/c no. XX6612\n14-12-26, 11:02:45 IST\nUPI/P2A/634800001111/PRIYA SHARMA\n- Axis Bank');
    expect(out).toContain('UPI/P2A/############/NAME');
    expect(out).not.toMatch(/PRIYA/);
    expect(maskForReport('Rs 10 sent to anita.k@okaxis and zomato.payu@hdfcbank', null)).toBe('Rs 10 sent to NAME@okaxis and zomato.payu@hdfcbank');
    expect(maskForReport('paid 9876543210@ybl', null)).toBe('paid ##########@ybl');
  });
});
