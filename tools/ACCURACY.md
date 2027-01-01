# Classifier accuracy

Regenerate: `npx tsx tools/generate-sms.ts && npx tsx tools/featurize.ts && python3 tools/train.py`,
then `npx tsx tools/eval-cli.ts` (corpus) and `npx tsx tools/eval-cli.ts --heldout` (held-out).

## Data

- **Corpus** (`data/sample-sms.json`, 1980 messages, seed 20270101, 12 months to 1 Jan 2027): both template
  groups. Group A covers HDFC (incl. a debit card), SBI, ICICI, Axis, Kotak, SBI Card, Amex, Paytm, Amazon Pay and Cosmos. Group B
  covers PNB, BoB, Canara, Union, IDFC FIRST, IndusInd, Yes, RBL, Federal, IDBI, AU, MobiKwik, Saraswat, an SBI debit card ••6634 and a separate SBI a/c ••6634.
  Non-bank families (OTP, promos, spam, chats, delivery, reminders, service) also have separate A and B
  wording and senders.
- **Held-out** (`tools/.work/heldout-corpus.json`, 2603 messages, seed 202): group B only.
- The model trains on 7870 group-A messages (seed 101) and never sees group B.

## Full pipeline (rules + model), per field

| Field | Corpus (A+B) | Held-out (B) |
|---|---|---|
| type | 100.0% | 100.0% |
| bucket | 100.0% | 100.0% |
| otp code | 100.0% | 100.0% (279) |
| txn detected | 100.0% (878) | 100.0% (1060) |
| txn direction / amount / account / isTransfer | 100.0% | 100.0% |
| txn balance / available limit | 100.0% | 100.0% |
| txn category, all | 96.6% | 92.9% |
| txn category, payee named in text | 100.0% | 100.0% (985) |
| reminder kind / due date / amount / account | 100.0% | 100.0% |
| balance-only messages | 100.0% (12) | 100.0% (6) |
| no transaction from non-transaction messages | 100.0% | 100.0% (1543) |
| no account from non-transaction messages | 100.0% | 100.0% (1537) |
| ledger: accounts found / invented / wrong balance | 30 / 0 / 0 | 16 / 0 / 0 |
| completed transactions left in Needs review | 0 | 0 |

"Category, all" includes alerts that never name the payee (Union Bank "Mob Bk ref", SBI "credited by (Ref
no ...)"). The label carries the true category, but the text cannot reveal it.

**Read these numbers with care.** The rules and the generator templates were written by the same author, and
the group-B bank formats resemble the formats in the hand-written tests. So these 100% figures show that the
rules are consistent with the formats they were written for. They do not show how the rules do on real
inboxes.

## Model alone (naive Bayes, `tools/model-report.json`)

| Measure | Value |
|---|---|
| train accuracy (group A) | 100.0% |
| template-grouped validation inside A (1/3 of templates held out) | 73.5% |
| held-out B accuracy | 91.3% |
| held-out B accuracy, excluding transactions | 85.3% |
| held-out B macro recall | 80.3% |
| weakest classes on B (recall) | spam 31.9%, unknown 41.9% |

The model only breaks ties. In the pipeline it is consulted on 124 corpus messages and 183 held-out
messages, and it changed the rules' answer 0 times on both. It may only pick service, promotional,
reminder, delivery or unknown. It never picks transaction, OTP, spam or personal, because those need the
rules' evidence. On the 10 hand-written "rules unsure" cases in `tests/model.test.ts`, it places 4 messages
the rules would have left as "unknown".

## Fresh hand-written set (`tests/fresh.test.ts`)

44 messages in wording not used anywhere else. First run, before any rule change: **39/44 (88.6%)**.
The failures were an HDFC card alert starting "Txn Rs.", a multi-line Axis "Spent / Card no." alert (it took
the card digits as the amount), an Amex "A charge of" alert, an "own A/c" destination picked as the source
account, and an SBI Card "has been reversed" alert read as a debit. All 44 pass after the fixes. Expect a
similar first-run rate (about 85-90%) on wording that nobody has seen yet.

## Needs review

Debit-card alerts from a recognised bank go to their own bank-kind account, keyed
`<issuer>:debit_card:<last>`, so they never merge with a bank account that has the same digits. The registry
also covers the common co-operative, regional and small-finance banks. A completed transaction still goes to
Needs review when:
- the bank is not in the registry (for example "Mahesh Urban Co-op Bank" with an unknown header);
- no account digits are given ("Dear BOB UPI User: Your account is credited ...");
- the only account named is the payee's;
- a "card" from a bank that also issues credit cards cannot be identified as credit or debit.

None of these occur in the sample corpus, so its Needs-review count is 0. Real inboxes will have some.
