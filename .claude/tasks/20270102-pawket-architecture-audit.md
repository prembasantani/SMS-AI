# Pawket architecture and correctness audit

- **Created:** 2027-01-02
- **Base:** `d5490a4` (v8)
- **Status:** analyzing
- **Cycle:** 1
- **Lane:** Full pipeline (multi-layer behavioural and architecture audit)
- **What:** Audit Pawket's SMS fundamentals, account/transaction parsing, balance and liability ledger, notifications, categories, UI flows and test coverage section by section.
- **Why:** Repeated releases added features while basic account identity and card-outstanding behaviour remain unreliable. v8 exposed the regression of showing statement due instead of the running ledger outstanding.
- **Done (audit stage):** Evidence-backed findings with file references, reproducible failing cases, simplification priorities, and an ordered repair plan. No broad feature additions.
- **Done (eventual fix):** SMS basics pass regression checks; account identity is correct; every card/account uses transparent signed ledger arithmetic; bank balance/limit/statement values are shown separately and never substituted for ledger movement; notifications and categories are deterministic and tested; UI verified before APK.
- **Rules:** No hardcoded personal data. Preserve `.gitignore` and `AGENTS.md` unstaged edits. No MMS/RCS/backup scope. No local Gradle. Track all stages here.

## Stage log

- 2027-01-02 Intake: User provided v8 screenshots. SBI Card shows statement due `-₹1,002` while December net movement is `-₹24,210`; user requires total ledger outstanding. User also asked for whole-repository audit, SMS basics first, then reliable account identification, notifications and categorization.
- 2027-01-02 Note: v8 (`d5490a4`) is committed, superseding the old v7 baseline in the previous handoff. v8's statement-due fallback is a design mismatch with the clarified requirement.
- Stage 1 started: parallel read-only audits of financial ledger, SMS/native fundamentals, parsing/account identity/notifications/categories, UI/data architecture/test gaps.

## Acceptance criteria to validate during audit

1. Card spends increase outstanding; refunds/payments reduce it. The signed running amount is visible as negative liability. Statement due is informational and never replaces running outstanding.
2. Available limit is not used as outstanding. If an opening/outstanding anchor is required, the UI says what is missing and offers a simple direct correction; no fabricated precision.
3. Account identity uses sender/account/last digits/account type, not payee name or VPA. Masked suffix matching is deliberate and tested.
4. Core SMS send/receive, multipart, retry/delivery, notification actions, read/unread, delete/undo/archive, unread filter and notification reply remain intact.
5. Notification content uses parsed transaction type/amount/account and retains full message context.
6. Categories use deterministic merchant/context rules with conservative fallback and correction learning.
7. Tests reproduce the user's two-month SBI example and distinguish statement due, available limit, monthly movement and total outstanding.

## Open questions

- Should running card outstanding include the complete SMS history from ₹0, with user-set opening outstanding for pre-SMS debt, or only the current statement cycle unless a statement anchor exists? Audit must show what current data can support and recommend the least confusing presentation.
- Does the user want statement due shown as secondary information or removed entirely? Current request says "I don't want that" about replacing total outstanding; audit will preserve it only as separately labelled information unless a later explicit decision removes it.

## Remaining follow-ups

- Implement approved repair plan after audit and architecture stages.

## Cycle 1 outcome (v2.0.0)

- One running-ledger rule (`balanceAt`): credits add, debits subtract, stated/user balances reset the value. Card outstanding = spends − payments/refunds, never negative; statement due is shown separately.
- Corrections can be dated at the opening of the viewed month; unchanged amounts are not saved.
- "Payee credited from your a/c" is parsed as a debit. Bus operators are Travel.
- Archive, Deleted (with undo/restore), mute, mark unread; full-width swipe; money notification headlines.
- Renamed to Pawket, package `com.prem.pawket`; restricted-settings screens removed; USE_EXACT_ALARM dropped.
- Verified: 393 tests, tsc, web export, browser (Money totals, dated correction, swipe/undo/restore). Native code compiles only in CI; phone checks pending.
