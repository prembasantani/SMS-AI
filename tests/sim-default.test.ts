import { describe, expect, it } from 'vitest';

import { pickDefaultSim, simLabelFor } from '../src/ui/sim';

describe('default SMS SIM selection', () => {
  it('prefers the phone default SMS SIM regardless of list order', () => {
    const sims = [
      { subId: 1, slot: 0, label: 'SIM 1', isDefaultSms: false, isDefaultData: true },
      { subId: 2, slot: 1, label: 'SIM 2', isDefaultSms: true, isDefaultData: false },
    ];
    expect(pickDefaultSim(sims)).toBe(2);
  });

  it('falls back to the mobile data SIM when default SMS is unset ("Ask every time")', () => {
    const sims = [
      { subId: 1, slot: 0, label: 'SIM 1', isDefaultSms: false, isDefaultData: false },
      { subId: 2, slot: 1, label: 'SIM 2', isDefaultSms: false, isDefaultData: true },
    ];
    expect(pickDefaultSim(sims)).toBe(2);
  });

  it('falls back to the first active SIM when neither flag is set, and -1 when empty', () => {
    expect(pickDefaultSim([{ subId: 7, slot: 0, label: 'Airtel' }])).toBe(7);
    expect(pickDefaultSim([])).toBe(-1);
  });

  it('formats SIM label cleanly and returns null for unknown subId', () => {
    const sims = [
      { subId: 1, slot: 0, label: 'Jio' },
      { subId: 2, slot: 1, label: '' },
    ];
    expect(simLabelFor(sims, 1)).toBe('Jio');
    expect(simLabelFor(sims, 2)).toBe('SIM 2');
    expect(simLabelFor(sims, 99)).toBeNull();
    expect(simLabelFor(sims, -1)).toBeNull();
  });
});
