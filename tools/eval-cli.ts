/**
 * Corpus accuracy report.
 *   npx tsx tools/eval-cli.ts [--heldout] [--no-templates] [--group A|B] [--errors type|txn.account|...] [--limit N]
 */
import { readFileSync } from 'node:fs';
import type { RawSms } from '../src/core';
import type { Label } from './gen/corpus';
import { evaluate, pct } from './evaluate';
import { setModelTracer } from '../src/core/model';

async function main() {
  const arg = (k: string) => {
    const i = process.argv.indexOf(k);
    return i > 0 ? process.argv[i + 1] : undefined;
  };
  const heldout = process.argv.includes('--heldout');
  const file = heldout
    ? JSON.parse(readFileSync('tools/.work/heldout-corpus.json', 'utf8'))
    : { ...JSON.parse(readFileSync('data/labels.json', 'utf8')), sms: JSON.parse(readFileSync('data/sample-sms.json', 'utf8')) };
  const sms: RawSms[] = file.sms;
  const labels: Record<string, Label> = file.labels;
  let consulted = 0, changed = 0, changedRight = 0, changedWrong = 0;
  let current = '';
  setModelTracer((p, fallback, used) => {
    consulted++;
    if (used !== fallback) {
      changed++;
      if (labels[current]?.type === used) changedRight++;
      else if (labels[current]?.type === fallback) changedWrong++;
    }
  });
  const templates = !process.argv.includes('--no-templates');
  const { analyze } = await import('../src/core');
  for (const m of sms) { current = m.id; analyze(m, undefined, { templates }); }
  console.log(`model consulted on ${consulted} messages; changed the rules' answer ${changed} times (${changedRight} to the right type, ${changedWrong} away from a right one)`);
  const group = arg('--group');
  const subset = group ? sms.filter((m) => labels[m.id]?.group === group) : sms;
  const rep = evaluate(subset, labels, group ? undefined : file.ledger, { templates });
  console.log(`templates ${templates ? 'on' : 'off'}; labelled transactions parsed by template ${rep.parsedBy.template}, generic ${rep.parsedBy.generic}, other ${rep.parsedBy.other}`);
  console.log(`messages: ${subset.length}, ${rep.msPerMessage.toFixed(3)} ms/message`);
  for (const [f, s] of Object.entries(rep.fields)) console.log(`${f.padEnd(20)} ${pct(s).padStart(7)}  (${s.ok}/${s.n})`);
  console.log('confusion (label -> predicted):');
  for (const [k, v] of Object.entries(rep.confusion)) console.log(`  ${k.padEnd(12)} ${JSON.stringify(v)}`);
  if (!group) console.log('ledger:', JSON.stringify(rep.ledger));
  console.log(`no account at parse time: ${rep.needsReview.length}; unassigned after the final pass: ${rep.unassignedAfterPass}`);
  for (const n of rep.needsReview.slice(0, 10)) console.log(`  [${n.id}] ${n.address}: ${n.body.slice(0, 110)}`);
  const show = arg('--errors');
  if (show) {
    const lim = Number(arg('--limit') ?? 15);
    for (const e of (rep.errors[show] ?? []).slice(0, lim)) console.log(`\n[${e.id}] ${e.address}: ${e.body}\n   want=${JSON.stringify(e.want)} got=${JSON.stringify(e.got)}`);
  }
}
main();
