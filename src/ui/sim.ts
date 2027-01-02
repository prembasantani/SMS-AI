import type { SimInfo } from '../db/native';

/**
 * Picks the initial SIM for the composer and New message:
 * 1. Phone's default SMS SIM (`isDefaultSms`)
 * 2. Mobile data SIM (`isDefaultData`, used when SMS default is "Ask every time")
 * 3. First active SIM
 * 4. -1 (let Android decide)
 * Never uses the chat's last-used or incoming SIM.
 */
export function pickDefaultSim(sims: SimInfo[]): number {
  if (sims.length === 0) return -1;
  const sms = sims.find((s) => s.isDefaultSms);
  if (sms) return sms.subId;
  const data = sims.find((s) => s.isDefaultData);
  if (data) return data.subId;
  return sims[0]?.subId ?? -1;
}

/** Human-readable SIM name for a subId, falling back to "SIM <slot+1>" or null if unknown. */
export function simLabelFor(sims: SimInfo[], subId: number): string | null {
  if (subId < 0) return null;
  const s = sims.find((x) => x.subId === subId);
  if (!s) return null;
  return s.label?.trim() || `SIM ${s.slot + 1}`;
}
