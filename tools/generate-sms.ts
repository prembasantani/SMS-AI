/**
 * Writes data/sample-sms.json (RawSms[]) and data/labels.json (ground truth) from a fixed seed and a fixed
 * reference date, so the output is identical on every run.
 *
 *   npx tsx tools/generate-sms.ts            # default corpus, ~2000 messages, both template groups
 *   npx tsx tools/generate-sms.ts --check    # regenerate in memory and fail if data/ differs
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generate } from './gen/corpus';

/** 1 Jan 2027 00:00 IST: end of the 12-month window. */
export const REFERENCE_DATE = Date.UTC(2026, 11, 31, 18, 30);
export const SEED = 20270101;
export const COUNT = 2000;

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const corpus = generate({ seed: SEED, count: COUNT, ref: REFERENCE_DATE, groups: ['A', 'B'] });
const smsJson = JSON.stringify(corpus.sms, null, 0).replace(/\},\{/g, '},\n{') + '\n';
const labelsJson = JSON.stringify(
  { seed: SEED, referenceDate: REFERENCE_DATE, ledger: corpus.ledger, labels: corpus.labels },
  null,
  0,
).replace(/\},"s/g, '},\n"s') + '\n';

const smsPath = join(root, 'data/sample-sms.json');
const labelsPath = join(root, 'data/labels.json');
if (process.argv.includes('--check')) {
  const same = readFileSync(smsPath, 'utf8') === smsJson && readFileSync(labelsPath, 'utf8') === labelsJson;
  console.log(same ? 'data/ is up to date' : 'data/ differs from the generator output');
  process.exit(same ? 0 : 1);
}
mkdirSync(join(root, 'data'), { recursive: true });
writeFileSync(smsPath, smsJson);
writeFileSync(labelsPath, labelsJson);
const types: Record<string, number> = {};
for (const l of Object.values(corpus.labels)) types[l.type] = (types[l.type] ?? 0) + 1;
console.log(`wrote ${corpus.sms.length} messages (${(smsJson.length / 1024).toFixed(0)} KB), accounts: ${Object.keys(corpus.ledger).length}`);
console.log(types);
