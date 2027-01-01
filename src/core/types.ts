/** Shared contract between the classifier/ledger (src/core) and the app (src/db, src/ui). */

export interface RawSms {
  id: string;
  address: string; // sender id ("VM-HDFCBK") or phone number
  body: string;
  date: number; // epoch ms
}

export type Bucket = 'important' | 'promotional';
export type MessageType =
  | 'personal' | 'unknown' | 'otp' | 'transaction' | 'reminder'
  | 'delivery' | 'promotional' | 'spam' | 'service';

export type AccountKind = 'bank' | 'credit_card' | 'wallet';

export interface AccountRef {
  /** stable id: `${issuerId}:${kind}:${last}` e.g. "hdfc:bank:1234" */
  key: string;
  issuerId: string;
  issuerName: string;
  kind: AccountKind;
  last: string; // "" only for wallets without a number
  /**
   * A bank debit card known only by its card number. kind stays 'bank' (shown in the bank section), and the
   * key is `${issuerId}:debit_card:${last}`, so it never collides with a bank account with the same digits.
   */
  isDebitCard?: boolean;
}

export type Direction = 'debit' | 'credit';

export interface ParsedTxn {
  direction: Direction;
  amountPaise: number;
  /** null => "Needs review"; never guess and never use cash */
  account: AccountRef | null;
  counterparty: string | null; // cleaned merchant or person
  categoryId: string;
  isTransfer: boolean; // card bill payment / own transfer: excluded from spend and income
  reference: string | null; // UPI ref / UTR
  balancePaise: number | null; // available balance stated in the SMS
  availableLimitPaise: number | null; // credit cards
  occurredAt: number;
}

export type ReminderKind =
  | 'card_bill' | 'utility_bill' | 'emi' | 'mandate' | 'insurance' | 'recharge'
  | 'flight' | 'train' | 'bus' | 'appointment' | 'other';

export interface ParsedReminder {
  kind: ReminderKind;
  title: string;
  dueAt: number | null;
  amountPaise: number | null;
  account: AccountRef | null;
}

export interface Analysis {
  bucket: Bucket;
  type: MessageType;
  senderName: string; // "HDFC Bank", or the raw address
  otp: string | null;
  txn: ParsedTxn | null;
  reminder: ParsedReminder | null;
  /** account whose stated balance this message reports without a transaction */
  balance: { account: AccountRef; balancePaise: number } | null;
}

export interface Category {
  id: string; // e.g. "food"
  name: string;
  icon: string; // Ionicons name
  color: string;
}

/** User corrections: counterparty (normalised) -> category. */
export type CategoryOverrides = Record<string, string>;

/*
 * src/core/index.ts must export:
 *   analyze(sms: RawSms, overrides?: CategoryOverrides): Analysis   // pure, synchronous
 *   dedupeKeyMatches(a: ParsedTxn, b: ParsedTxn): boolean
 *   normalizeCounterparty(name: string): string
 *   CATEGORIES: Category[]                                          // includes "other", "cash_withdrawal", "transfer"
 */
