# Classifier accuracy

Regenerate: `npx tsx tools/generate-sms.ts && npx tsx tools/featurize.ts && python3 tools/train.py`,
then `npx tsx tools/eval-cli.ts` (corpus) and `npx tsx tools/eval-cli.ts --heldout` (held-out). Add
`--no-templates` to measure the generic extractor alone. Prefix node commands with
`NODE_OPTIONS=--max-old-space-size=1024`.

## v2: issuer templates (measured 2027-01)

v2 adds per-issuer templates (`src/core/templates.ts`) that run before the generic extractor. The data in
`data/` is unchanged (templates do not change labels; `npx tsx tools/generate-sms.ts --check` passes).

| Set | Generic only (`--no-templates`) | Templates + generic | Parsed by a template |
|---|---|---|---|
| Corpus, money fields (878 txns) | 100.0% | 100.0% | 805 / 878 |
| Held-out B, money fields (1060 txns) | 100.0% | 100.0% | 940 / 1060 |
| New issuer set, `tests/issuers.test.ts` (76) | 70 / 76 | 76 / 76 | 76 / 76 |
| Owner samples, `data/owner-samples/` (5) | 4 / 5 parse to an account | 5 / 5 after the final pass | 5 / 5 |

How to read it:
- **The held-out number is not a test of the templates.** The templates were written after reading the
  generator's group-B formats, so on held-out B they show consistency with those formats only. The
  generic-only column is the honest held-out figure for the fallback path, and it is unchanged from v1.
- **New issuer set.** 76 hand-written phrasing variants for 24 issuers, not copied from the generator, written
  before the templates. First run against the unchanged v1 parser: **69/76 (90.8%)**. The failures were an
  SBI debit-card ATM alert, an HDFC "Thank you for using your Credit Card" alert, an ICICI card limit written
  as "Available Credit Limit on your card is", two multi-line Axis alerts starting "Debit"/"Credit", a BoB
  mask written "...8812", and the owner's RBL "XXXX4723 RBL Bank credit card" (read as a bank account).
  After the generic fix (kind words after the number) it is 70/76. The templates were then written with
  these cases in view, so 76/76 is not an independent figure either. Expect the first run on formats
  nobody has seen to be near the v1 figure (85-90%); the parser report exists to collect those formats.
- **Owner samples** are real messages. On the tree before v2, 4 of 5 resolved to no account. Now all 5
  parse; two of them need the final resolution pass (ICICI "XX417" joins the account ending 6417; the SBI
  Card payment without digits joins the only SBI card).
- Templates also set `parsedBy` and `confidence`. On the corpus import: 826 messages parsed by a template
  with high confidence, 769 generic medium, 24 generic low (unknown type), 1 template low (the digit-less
  SBI Card payment, which the final pass then attaches).

## v2: account identity and the final pass

Accounts are resolved after parsing (`src/core/identity.ts`, run in the database by
`src/db/identity.ts`): a 3-digit mask joins the one 4-digit account of the same issuer and kind that ends
with it; two candidates make it ambiguous; different digits are always different accounts. Then each
transaction without an account is attached when the learned mappings, or exactly one account of its issuer
and kind (partial digits: one account ending with them), allow it (`accountMatch` 'suffix' /
'only-candidate'). The rest are **Unassigned**; there is no Needs review section any more.

On the corpus and held-out sets no transaction is left without an account, before or after the pass
(`eval-cli` prints both counts).

## v2: balances

`accountBalances()` estimates from the latest stated balance. On the synthetic corpus the estimate equals
the generator's final balance wherever the bank stated the balance in its latest alert. Where later alerts
state none, the estimate can drift from the generator's truth, because the generator adds unseen top-ups to
keep its simulated balance positive (for example ICICI ••902, whose alerts rarely state a balance, ends
negative). Real inboxes will drift the same way when money moves without an SMS; the UI marks these as
`estimated`.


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

## Needs review (v1; in v2 these are "Unassigned" unless the final pass attaches them)

Debit-card alerts from a recognised bank go to their own bank-kind account, keyed
`<issuer>:debit_card:<last>`, so they never merge with a bank account that has the same digits. The registry
also covers the common co-operative, regional and small-finance banks. A completed transaction still goes to
Needs review when:
- the bank is not in the registry (for example "Mahesh Urban Co-op Bank" with an unknown header);
- no account digits are given ("Dear BOB UPI User: Your account is credited ...");
- the only account named is the payee's;
- a "card" from a bank that also issues credit cards cannot be identified as credit or debit.

None of these occur in the sample corpus, so its Needs-review count is 0. Real inboxes will have some.
