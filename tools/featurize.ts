/**
 * Writes model training / held-out feature files for tools/train.py, using the same featurize() the app
 * runs. Training uses template group A only; the held-out set uses group B (different banks, wording and
 * senders) from a different seed.
 *
 *   npx tsx tools/featurize.ts   -> tools/.work/train.jsonl, tools/.work/heldout.jsonl
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { featurize } from '../src/core/model';
import { issuerFromSender, knownSender, parseSender } from '../src/core/senders';
import type { RawSms } from '../src/core/types';
import { generate, type Label } from './gen/corpus';

const REF = Date.UTC(2026, 11, 31, 18, 30);
const root = join(dirname(fileURLToPath(import.meta.url)), '..');

export function features(m: RawSms): string[] {
  const sender = parseSender(m.address);
  const issuer = issuerFromSender(sender);
  const known = issuer ? null : knownSender(sender);
  return featurize(m.body.replace(/\s+/g, ' ').trim(), { sender, issuer: !!issuer, knownRole: known?.role ?? null });
}

function dump(file: string, sms: RawSms[], labels: Record<string, Label>) {
  const lines = sms.map((m) => JSON.stringify({ y: labels[m.id].type, t: labels[m.id].template, x: features(m) }));
  writeFileSync(file, lines.join('\n') + '\n');
  return lines.length;
}

mkdirSync(join(root, 'tools/.work'), { recursive: true });
const train = generate({ seed: 101, count: 8000, ref: REF, groups: ['A'], idPrefix: 'a' });
const held = generate({ seed: 202, count: 3000, ref: REF, groups: ['B'], idPrefix: 'b' });
console.log('train', dump(join(root, 'tools/.work/train.jsonl'), train.sms, train.labels));
console.log('heldout', dump(join(root, 'tools/.work/heldout.jsonl'), held.sms, held.labels));
writeFileSync(join(root, 'tools/.work/heldout-corpus.json'), JSON.stringify(held));
