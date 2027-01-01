# Khata: offline SMS app and expense tracker

Working name "Khata", package `com.prem.khata`. For personal and family use, sideloaded.

## Goals
- Default SMS app on Android: receive, read, reply, delete, notify.
- Organise messages: Important / Promotional, with filters (Personal, Unknown, OTP, Delivery, Transaction, Spam, Unread).
- Build bank, card and wallet accounts from transaction SMS, shown statement-style.
- Categorise spends, learn from corrections (per merchant or person).
- Reminders (bills, EMI, mandates, travel, appointments).
- Budgets and "do not spend more than X" limits with alerts.
- OTP notification with Copy and Delete.
- Search, dark theme, dual SIM, encrypted backup/restore.
- Fully offline. The release APK has no INTERNET permission.

## Stack
Expo / React Native, TypeScript, expo-sqlite. One local Expo module in Kotlin (Android's default-SMS
APIs are not reachable from JS).

## Classification
On-device. Rules first (sender id + text). A small model trained in Python on synthetic data
(`tools/train.py`) breaks ties for messages the rules cannot place; its weights ship as JSON and run in TS.
User corrections override both.

## Ledger rules (fixes the money-plus problems)
1. SMS never creates or touches a cash account. Cash entries are manual only.
2. ATM withdrawal is a bank debit with category "Cash withdrawal".
3. An account is identified by issuer + last digits + kind (bank / card / wallet). Issuer comes from the
   sender id first, body second. Merchant or payee bank names never create accounts.
4. An account is created only from a completed transaction or balance message from a recognised issuer.
5. A transaction that cannot be tied to an account goes to "Needs review"; it is never guessed.
6. Promotions, offers, loan ads, OTPs, mandates, "will be debited" and due notices never create transactions.
7. Card bill payment and own-account transfers are transfers, not spend/income.
8. Duplicate alerts (same reference, or same account+amount+direction within 2 minutes) count once.
9. Money is stored as integer paise.
10. Balance shown is the latest balance stated by the bank; never a running sum presented as a balance.

## Native safety rule
On `SMS_DELIVER` Kotlin writes the message to the system SMS store before any JS runs. The system store is
the source of truth; the app database is a rebuildable index plus the user's edits.

## Limits of v1
- MMS (pictures, group MMS) is not downloaded.
- RCS chats are not available to third-party apps; turn RCS off in Google Messages before switching.
- Backup goes through the Android share sheet / file picker (choose Drive there). No Google sign-in.

## Scope
Written from scratch. Replicates the Mezo SMS features, layout and flow (no Mezo code, name or assets),
plus the owner's additions: account statements built from SMS, learned categories, budgets/limits with alerts.

## Testing
- Unit: `npm test` (vitest) for classifier, ledger and aggregation.
- Browser: `npx expo start --web`, tested in a desktop browser with mobile emulation (~390x844). Web runs in
  demo mode on data/sample-sms.json; Android-only features show an "Android only" state.
- Android: release APK installed on an x86_64 emulator, then on the owner's phone.

## Work split
| Stream | Owns | 
|---|---|
| Core | `src/core/**`, `tools/**`, `tests/**`, `data/**` |
| Native | `modules/sms/**`, `plugins/**`, `.github/**`, `app.json` |
| App | `App.tsx`, `index.ts`, `src/db/**`, `src/ui/**` |
| QA (after integration) | review, tests, emulator run |

Interfaces: [`src/core/types.ts`](../src/core/types.ts) and [`modules/sms/src/types.ts`](../modules/sms/src/types.ts).
Do not edit another stream's files.
