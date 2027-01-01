/**
 * Issuer templates: per-issuer message formats as regular expressions with named groups. They run before the
 * generic extractor (src/core/txn.ts + accounts.ts). A template states the structure of one alert type:
 * where the amount, the user's account digits, the kind of account, the merchant and the balance are.
 *
 * Named groups: amount, last, kind, merchant, balance, limit, date, direction, ref, bank.
 * Fields a template leaves out (reference, balance, limit) are filled by the generic finders.
 *
 * Writing a template: literal spaces mean "one or more spaces", `~` means "optional spaces". Interpolated
 * tokens (AMT, MASK, ...) are inserted as they are. Each named group may appear once per template.
 */
import type { AccountHintKind } from './types';

export type TemplateEvent =
  | 'debit' | 'credit' | 'card_spend' | 'card_payment' | 'refund' | 'atm' | 'wallet_topup' | 'balance' | 'declined';

export interface Template {
  /** unique, "<issuer>.<name>" or "shared.<name>" */
  id: string;
  event: TemplateEvent;
  /** account kind the format implies; otherwise read from the `kind` group, else bank */
  kind?: AccountHintKind | 'wallet';
  re: RegExp;
}

// ---------------------------------------------------------------- building blocks

const CUR = String.raw`(?:rs\.?|inr|₹)`;
const N = String.raw`\d[\d,]*(?:\.\d{1,2})?`;
const AMT = String.raw`${CUR}\s*:?\s*(?<amount>${N})(?:\s*\/-)?`;
/** SBI writes "debited by 85.0" without a currency */
const AMTO = String.raw`(?:${CUR}\s*:?\s*)?(?<amount>${N})`;
const BAL = String.raw`(?:${CUR}\s*:?\s*)?(?<balance>-?${N})`;
const LIM = String.raw`(?:${CUR}\s*[:\-]?\s*)?(?<limit>${N})`;
/** XX1234, **1234, X1234, 2XXXXXX3456, 4xxx8831, ...8812, ** 21009, (4723), or plain 7788 */
const MASK = String.raw`\(?(?<last>(?:\d{0,6}[x*#•.]+\s?)?\d{3,6})\)?(?![\d,]*\d)`;
const END = String.raw`(?=\s*[(;]|\.(?:\s|$)|,\s|\s+(?:on|ref|upi|avl|avbl|bal|info|via|not|by|with|using|is|has|was|thru|txn|trxn|dt|vpa)\b|\s*$)`;
/** merchant or payee; stops before the next field */
const MERCH = String.raw`(?<merchant>[^\s;].{0,48}?)${END}`;
/** merchant delimited by the template itself */
const MERCHX = String.raw`(?<merchant>[^\s;].{0,48}?)`;
const REF = String.raw`(?<ref>[a-z0-9]*\d[a-z0-9]{5,22})\b`;
const MON = String.raw`(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]{0,6}`;
const TIME = String.raw`(?:(?:,|\s)\s*(?:at\s+)?\d{1,2}:\d{2}(?::\d{2})?(?:\s*[ap]\.?m\.?)?(?:\s*ist)?)?`;
const DATE = String.raw`(?<date>(?:\d{4}[-:]\d{2}[-:]\d{2}(?::\d{2}:\d{2}:\d{2})?|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}|\d{1,2}[-\s]?${MON}[-\s,]?(?:\d{4}|\d{2}(?!\d))?|${MON}\s+\d{1,2},?\s+\d{4})${TIME})`;
const CARDK = String.raw`(?<kind>credit~card|debit~card|card)\b`;
const DIR = String.raw`(?<direction>debited|credited)`;
/** a bank named by a UPI app ("from your HDFC Bank account") */
const BANK = String.raw`(?<bank>[a-z][a-z&.]*(?:\s+[a-z][a-z&.]*){0,4}?)`;
const AC = String.raw`(?:a\/?c|acct|account)\.?~(?:no\.?~)?`;

const ws = (s: string) => s.replace(/ /g, String.raw`\s+`).replace(/~/g, String.raw`\s*`);

/** Tokens and name patterns contain no literal spaces inside character classes, so both get the same rewrite. */
function rx(strings: TemplateStringsArray, ...vals: string[]): RegExp {
  let src = '';
  strings.raw.forEach((s, i) => {
    src += ws(s);
    if (i < vals.length) src += ws(vals[i]);
  });
  return new RegExp(src, 'i');
}

type Row = [name: string, event: TemplateEvent, re: RegExp, kind?: Template['kind']];

/** Formats many banks share. `name` is the bank's name pattern as written in its own alerts. */
function sharedBank(name: string): Row[] {
  const NAME = `(?:${name})`;
  return [
    ['balance_in', 'balance', rx`(?:available|avl\.?|avbl\.?|clear|total|closing|net|updated) bal(?:ance)?\.? (?:in|of|for) (?:your )?(?:${NAME} )?${AC}${MASK} (?:(?:as on|as of|on) ${DATE} )?(?:is|:)~${BAL}`],
    ['balance_of', 'balance', rx`your (?:${NAME} )?${AC}${MASK} (?:has (?:an? )?(?:available |avl\.? |clear |total )?balance of|(?:available |clear |total |closing )?balance is) ${BAL}`],
    ['amt_dir_acct', 'debit', rx`${AMT} (?:has been |is )?${DIR} (?:from|to|in|into) (?:your )?(?:${NAME} )?${AC}${MASK}`],
    ['acct_dir_amt', 'debit', rx`(?:your )?(?:${NAME} )?${AC}${MASK} (?:is |has been )?${DIR} (?:for|with|by)?~:?~${AMT}`],
    ['declined', 'declined', rx`(?:txn|transaction) (?:of )?${AMT}.{0,80}?\b(?:declined|failed|unsuccessful)\b`],
  ];
}

const SBI = String.raw`sbi|state bank of india`;
const HDFC = String.raw`hdfc~bank`;
const ICICI = String.raw`icici~bank`;
const AXIS = String.raw`axis~bank`;
const KOTAK = String.raw`kotak(?: mahindra)?~bank`;
const RBL = String.raw`rbl~bank`;
const INDUS = String.raw`indusind(?:~bank)?`;
const YES = String.raw`yes~bank`;
const IDFC = String.raw`idfc~first(?:~bank)?`;
const AU = String.raw`au~(?:small~finance~)?bank`;
const FED = String.raw`federal~bank`;
const PNB = String.raw`pnb|punjab national bank`;
const BOB = String.raw`bob|bank of baroda`;
const CAN = String.raw`canara~bank`;
const UNION = String.raw`union~bank(?: of india)?`;

const TABLE: Record<string, Row[]> = {
  sbi: [
    ['upi_debit', 'debit', rx`dear (?:sbi )?upi user,? (?:ur )?a\/c~${MASK} debited by ${AMTO} on (?:date )?${DATE} trf to ${MERCHX} ref~no~${REF}`],
    ['upi_credit', 'credit', rx`dear (?:sbi )?upi user,? (?:ur )?a\/c~${MASK} credited by ${AMTO} on (?:date )?${DATE}`],
    ['debit_by_transfer', 'debit', rx`your a\/c~(?:no\.? )?${MASK} has a debit by (?:transfer|\w+) of ${AMT}`],
    ['credit_by_transfer', 'credit', rx`your a\/c~(?:no\.? )?${MASK} has a credit by (?:transfer|\w+) of ${AMT}`],
    ['acct_debited', 'debit', rx`your a\/c~(?:no\.? )?${MASK} (?:is |has been )?debited (?:by |for |with )?${AMT}`],
    ['acct_credited', 'credit', rx`your a\/c~(?:no\.? )?${MASK} (?:is |has been )?credited (?:by |for |with )?${AMT}`],
    ['credited_to', 'credit', rx`${AMT} credited to your a\/c~(?:no\.? )?${MASK} on ${DATE}`],
    ['atm_withdrawn', 'atm', rx`${AMT} withdrawn at (?:sbi )?atm \S+ from a\/c~${MASK}`],
    ['debit_card_txn', 'debit', rx`for ${AMT} by sbi debit card ${MASK} at ${MERCH} on ${DATE}`, 'debit_card'],
    ['debit_card_used', 'debit', rx`sbi debit card (?:ending )?${MASK} (?:was|has been|is) used for ${AMT} at ${MERCH} on ${DATE}`, 'debit_card'],
    ['debit_card_spent', 'debit', rx`${AMT} spent on (?:your )?sbi debit card (?:ending )?${MASK} at ${MERCH} on ${DATE}`, 'debit_card'],
  ],
  hdfc: [
    ['upi_sent', 'debit', rx`^sent ${AMT} from ${HDFC} a\/c~${MASK} to ${MERCHX} on ${DATE} ref~(?:no\.?~)?${REF}`],
    ['money_sent', 'debit', rx`money sent!? ${AMT} from ${HDFC} a\/c~${MASK} to (?:vpa )?${MERCH}`],
    ['debited_from', 'debit', rx`${AMT} (?:has been )?(?:debited|transferred|sent) from (?:your )?(?:${HDFC} )?a\/c~${MASK}`],
    ['credited_to', 'credit', rx`${AMT} (?:has been )?(?:credited|deposited) (?:to|in|into) (?:your )?${HDFC} a\/c~${MASK}`],
    ['received', 'credit', rx`(?:money )?received~-?~${AMT} in (?:your )?${HDFC} a\/c~${MASK}`],
    ['card_spent', 'card_spend', rx`^(?:spent|txn) ${AMT} on ${HDFC} ${CARDK} ${MASK} at ${MERCH}`],
    ['card_thanks', 'card_spend', rx`thank you for using (?:your )?${HDFC} ${CARDK} (?:ending|no\.?)?~${MASK} for ${AMT} at ${MERCH} on ${DATE}`],
    ['card_payment', 'card_payment', rx`payment of ${AMT} (?:has been )?(?:received|credited) (?:towards|to|on) your (?:${HDFC} )?credit~card (?:ending(?: with)? )?${MASK}`, 'credit_card'],
    ['card_refund', 'refund', rx`refund of ${AMT} from ${MERCHX} credited to (?:your )?${HDFC} credit~card ${MASK}`, 'credit_card'],
    ['debit_card', 'debit', rx`${AMT} (?:debited|spent|withdrawn) (?:from|on|using) (?:your )?${HDFC} debit~card ${MASK} at ${MERCH}`, 'debit_card'],
    ['atm', 'atm', rx`${AMT} withdrawn from ${HDFC} a\/c~${MASK} at atm`],
  ],
  icici: [
    ['acct_debited_payee', 'debit', rx`${ICICI} acct~${MASK} debited (?:for|with) ${AMT} on ${DATE}; ${MERCHX} credited`],
    ['savings_payment_to', 'debit', rx`${ICICI} (?:savings |current )?acc(?:oun)?t~${MASK} is debited for ${AMT} on ${DATE} for payment to (?:(?:mr|ms|mrs|m\/s)\.? )?${MERCHX} from`],
    ['acct_debited', 'debit', rx`(?:your )?(?:${ICICI} )?(?:savings |current )?acc(?:oun)?t~${MASK} (?:is |has been )?debited (?:for|with) ${AMT}`],
    ['acct_credited', 'credit', rx`(?:${ICICI} )?(?:savings |current )?acc(?:oun)?t~${MASK} (?:is |has been )?credited(?: with| for| by)?~:?~${AMT}`],
    ['card_spent', 'card_spend', rx`${AMT} spent (?:using|on) ${ICICI} ${CARDK} ${MASK} on ${DATE} (?:on|at) ${MERCH}`],
    ['card_used', 'card_spend', rx`${ICICI} ${CARDK} ${MASK} has been used for a transaction of ${AMT} on ${DATE} at ${MERCH}(?:.*?\bavailable credit limit (?:on your card )?is ${LIM})?`],
    ['card_payment', 'card_payment', rx`payment of ${AMT} (?:has been )?received (?:on|towards|for) your ${ICICI} credit~card(?: account)? ${MASK}`, 'credit_card'],
    ['balance_has', 'balance', rx`your ${ICICI} acc(?:oun)?t~${MASK} has a balance of ${BAL}`],
  ],
  axis: [
    ['ml_debited', 'debit', rx`^${AMT} debited a\/c~(?:no\.? )?${MASK} ${DATE}`],
    ['ml_debit', 'debit', rx`^debit ${AMT} ${AXIS} a\/c~(?:no\.? )?${MASK} ${DATE}`],
    ['ml_credited', 'credit', rx`^${AMT} credited a\/c~(?:no\.? )?${MASK} ${DATE}`],
    ['ml_credit', 'credit', rx`^credit ${AMT} ${AXIS} a\/c~(?:no\.? )?${MASK} ${DATE}`],
    ['credited_to', 'credit', rx`${AMT} credited to a\/c~(?:no\.? )?${MASK} on ${DATE}`],
    ['ml_spent_card_first', 'card_spend', rx`^spent card~no\.? ${MASK} ${AMT} ${DATE} ${MERCHX} avl\.?~(?:limit|lmt):?~${LIM}`, 'card'],
    ['ml_spent_amount_first', 'card_spend', rx`^spent ${AMT} ${AXIS} card~no\.? ${MASK} ${DATE} ${MERCHX} avl\.?~(?:limit|lmt):?~${LIM}`, 'card'],
    ['card_spent', 'card_spend', rx`(?:transaction alert:? )?${AMT} spent on ${AXIS} ${CARDK} (?:no\.? )?${MASK} at ${MERCH}`],
    ['card_payment', 'card_payment', rx`payment of ${AMT} received (?:on|towards|for) your ${AXIS} credit~card (?:no\.? )?${MASK}`, 'credit_card'],
    ['debit_card', 'debit', rx`${AMT} (?:withdrawn|spent|debited) (?:from|on|using) (?:your )?${AXIS} debit~card (?:no\.? )?${MASK} at ${MERCH}`, 'debit_card'],
  ],
  kotak: [
    ['sent', 'debit', rx`sent ${AMT} from ${KOTAK} a\/?c~${MASK} to ${MERCH}`],
    ['debited_from', 'debit', rx`${AMT} (?:is )?debited from (?:your )?${KOTAK} a\/?c~${MASK}`],
    ['received', 'credit', rx`received ${AMT} in your ${KOTAK} a\/?c~${MASK} from ${MERCH}`],
    ['credited_to', 'credit', rx`${AMT} (?:is )?credited to (?:your )?${KOTAK} a\/?c~${MASK}`],
    ['acct_is', 'debit', rx`your ${KOTAK} a\/?c~${MASK} is ${DIR} (?:for|with|by) ${AMT}`],
    ['card_spent', 'card_spend', rx`kotak~(?:mahindra )?(?:bank )?credit~card ${MASK}:? ${AMT} spent at ${MERCH}`, 'credit_card'],
    ['card_txn', 'card_spend', rx`transaction of ${AMT} done on kotak~(?:bank )?credit~card ${MASK} at ${MERCH}`, 'credit_card'],
    ['balance', 'balance', rx`(?:available|avl\.?) bal(?:ance)? in (?:your )?(?:${KOTAK} )?a\/?c~${MASK} is ${BAL}`],
  ],
  rbl: [
    ['card_mask_first', 'card_spend', rx`^${MASK} ${RBL} credit~card:? ${AMT} (?:debited|spent) at ${MERCH}`, 'credit_card'],
    ['card_spent_at_first', 'card_spend', rx`${AMT} spent at ${MERCHX} on (?:your )?${RBL} credit~card (?:ending )?${MASK}(?:.*?\bavl\.? limit~-?~${LIM})?`, 'credit_card'],
    ['card_spent', 'card_spend', rx`${AMT} spent on (?:your )?${RBL} credit~card (?:ending )?${MASK} at ${MERCH}`, 'credit_card'],
    ['card_used', 'card_spend', rx`${RBL} credit~card (?:ending )?${MASK} has been used for ${AMT} at ${MERCH}`, 'credit_card'],
    ['card_payment', 'card_payment', rx`payment of ${AMT} (?:has been )?(?:received )?(?:on|towards|for) your ${RBL} credit~card (?:ending )?${MASK}`, 'credit_card'],
    ['card_payment_we', 'card_payment', rx`received your payment of ${AMT} towards (?:your )?(?:${RBL} )?credit~card (?:ending )?${MASK}`, 'credit_card'],
    ['acct_is', 'debit', rx`your ${RBL} a\/c~${MASK} is ${DIR} (?:with|for|by) ${AMT}`],
  ],
  indusind: [
    ['card_txn', 'card_spend', rx`transaction of ${AMT} (?:done )?on your ${INDUS} credit~card ${MASK} at ${MERCH}`, 'credit_card'],
    ['card_used', 'card_spend', rx`your ${INDUS} credit~card ${MASK} has been used for ${AMT} at ${MERCH}`, 'credit_card'],
    ['card_payment', 'card_payment', rx`payment of ${AMT} (?:is received )?(?:towards|for) your ${INDUS} credit~card ${MASK}`, 'credit_card'],
    ['acct_towards', 'debit', rx`${INDUS}:? ${AMT} debited from a\/c~${MASK} towards ${MERCH}`],
  ],
  yes: [
    ['card_spent', 'card_spend', rx`${AMT} spent on (?:your )?${YES} credit~card ${MASK} at ${MERCH}`, 'credit_card'],
  ],
  idfc: [
    ['acct_has_been', 'debit', rx`your a\/c~${MASK} has been ${DIR} (?:by|with) ${AMT}`],
    ['card_spent', 'card_spend', rx`${AMT} spent on (?:your )?${IDFC} credit~card (?:ending )?${MASK} at ${MERCH}`, 'credit_card'],
  ],
  au: [
    ['debit_of', 'debit', rx`debit of ${AMT} from a\/c~${MASK} on ${DATE}`],
    ['credit_of', 'credit', rx`credit of ${AMT} to a\/c~${MASK} on ${DATE}`],
    ['card_spent', 'card_spend', rx`${AMT} spent on (?:your )?${AU} credit~card ${MASK} at ${MERCH}`, 'credit_card'],
  ],
  federal: [
    ['atm', 'atm', rx`${AMT} withdrawn from (?:your )?a\/c~${MASK} (?:using debit card )?at atm`],
  ],
  pnb: [
    ['acct_first', 'debit', rx`^a\/c~${MASK} ${DIR} ${AMT}`],
    ['atm', 'atm', rx`${AMT} withdrawn from a\/c~${MASK} at (?:pnb )?atm`],
  ],
  bob: [
    ['dr_cr', 'debit', rx`${AMT} dr\.? from a\/c~${MASK} and cr\.? to ${MERCH}`],
    ['dr', 'debit', rx`${AMT} dr\.? from a\/c~${MASK}`],
    ['cr', 'credit', rx`${AMT} cr\.? to a\/c~${MASK} from ${MERCH}`],
  ],
  canara: [
    ['amount_of', 'debit', rx`an amount of ${AMT} has been ${DIR} (?:to|from) your account~${MASK}`],
    ['has_been', 'debit', rx`${AMT} has been ${DIR} (?:to|from) your account~${MASK}`],
  ],
  union: [],
  nsdlpb: [
    ['acct_for_linked', 'debit', rx`^a\/c~${MASK} ${DIR} ${AMT} on ${DATE} for linked ${MERCH}`],
  ],
  sbicard: [
    ['reversed', 'refund', rx`transaction of ${AMT} on your sbi~(?:credit~)?card (?:ending )?${MASK} at ${MERCHX} has been reversed`, 'credit_card'],
    ['spent', 'card_spend', rx`${AMT} spent on your sbi~(?:credit~)?card ending~(?:with~)?${MASK} at ${MERCH}`, 'credit_card'],
    ['txn_made', 'card_spend', rx`transaction of ${AMT} (?:made )?on your sbi~(?:credit~)?card (?:ending )?${MASK} at ${MERCH} on ${DATE}`, 'credit_card'],
    ['payment', 'card_payment', rx`received (?:your )?payment of ${AMT} (?:towards|for) your sbi~(?:credit~)?card ending~(?:with~)?${MASK}`, 'credit_card'],
    ['payment_no_digits', 'card_payment', rx`received (?:your )?payment of ${AMT} (?:via \w+ )?(?:& |and )?the same has been credited to your sbi~(?:credit~)?card\b(?:.*?\bavailable limit is ${LIM})?`, 'credit_card'],
  ],
  amex: [
    ['spent', 'card_spend', rx`you'?ve spent ${AMT} on your amex card ${MASK} at ${MERCH}`, 'credit_card'],
    ['charged', 'card_spend', rx`${AMT} charged on your (?:american express|amex) card ending ${MASK} at ${MERCH}`, 'credit_card'],
    ['a_charge', 'card_spend', rx`a charge of ${AMT} at ${MERCHX} (?:was|has been) made on your (?:amex )?card ending ${MASK}`, 'credit_card'],
    ['payment', 'card_payment', rx`(?:received your payment|thank you for your payment) of ${AMT} towards your (?:american express|amex) card ending ${MASK}`, 'credit_card'],
  ],
  paytm: [
    ['wallet_paid', 'debit', rx`^paid ${AMT} to ${MERCHX} from (?:your )?paytm wallet`, 'wallet'],
    ['wallet_paid_amt', 'debit', rx`${AMT} paid to ${MERCHX} from your paytm wallet`, 'wallet'],
    ['wallet_added', 'wallet_topup', rx`${AMT} added to (?:your )?paytm wallet`, 'wallet'],
    ['wallet_cashback', 'credit', rx`cashback of ${AMT} (?:credited|added) to your paytm wallet`, 'wallet'],
    ['bank_sent', 'debit', rx`${AMT} sent to ${MERCHX} from (?:your )?(?:paytm payments bank|ppbl) a\/c~${MASK}`, 'bank'],
    ['bank_received', 'credit', rx`received ${AMT} in your (?:paytm payments bank|ppbl) a\/c~${MASK} from ${MERCH}`, 'bank'],
  ],
  amazonpay: [
    ['paid_using', 'debit', rx`payment of ${AMT} to ${MERCHX} using amazon~pay balance`, 'wallet'],
    ['paid_from', 'debit', rx`${AMT} paid from (?:your )?amazon~pay balance to ${MERCH}`, 'wallet'],
    ['added', 'wallet_topup', rx`${AMT} added to your amazon~pay balance`, 'wallet'],
    ['you_added', 'wallet_topup', rx`you have added ${AMT} to your amazon~pay balance`, 'wallet'],
    ['cashback', 'credit', rx`cashback of ${AMT} (?:credited|added) to your amazon~pay balance`, 'wallet'],
  ],
  phonepe: [
    ['paid_from_bank', 'debit', rx`${AMT} paid to ${MERCHX} from your ${BANK} (?:a\/c|account)~${MASK}`, 'bank'],
    ['paid_to_from_bank', 'debit', rx`^paid ${AMT} to ${MERCHX} from ${BANK} (?:a\/c|account)~${MASK}`, 'bank'],
    ['received_in_bank', 'credit', rx`received ${AMT} from ${MERCHX} in your ${BANK} (?:a\/c|account)~${MASK}`, 'bank'],
    ['wallet_paid', 'debit', rx`paid ${AMT} to ${MERCHX} from your phonepe wallet`, 'wallet'],
  ],
  mobikwik: [
    ['payment', 'debit', rx`payment of ${AMT} to ${MERCHX} successful via mobikwik wallet`, 'wallet'],
    ['paid', 'debit', rx`${AMT} paid to ${MERCHX} from your mobikwik wallet`, 'wallet'],
    ['added', 'wallet_topup', rx`${AMT} added to your mobikwik wallet`, 'wallet'],
    ['cashback', 'credit', rx`${AMT} cashback credited to your mobikwik wallet`, 'wallet'],
  ],
};

/** Bank name patterns for the shared formats. */
const SHARED_NAMES: Record<string, string> = {
  sbi: SBI, hdfc: HDFC, icici: ICICI, axis: AXIS, kotak: KOTAK, rbl: RBL, indusind: INDUS, yes: YES, idfc: IDFC,
  au: AU, federal: FED, pnb: PNB, bob: BOB, canara: CAN, union: UNION, nsdlpb: String.raw`nsdl~payments?~bank`,
};

const REGISTRY = new Map<string, Template[]>();
for (const [issuer, rows] of Object.entries(TABLE)) {
  const list: Template[] = rows.map(([name, event, re, kind]) => ({ id: `${issuer}.${name}`, event, re, kind }));
  const shared = SHARED_NAMES[issuer];
  const rowsShared = shared !== undefined ? sharedBank(shared) : sharedBank('(?!)').filter(([name]) => name === 'declined');
  for (const [name, event, re, kind] of rowsShared) list.push({ id: `shared.${name}`, event, re, kind });
  REGISTRY.set(issuer, list);
}

/** Issuer ids that have their own templates. */
export const TEMPLATE_ISSUERS: ReadonlySet<string> = new Set(REGISTRY.keys());

export function templatesFor(issuerId: string): readonly Template[] {
  return REGISTRY.get(issuerId) ?? [];
}

export interface TemplateHit {
  template: Template;
  groups: Partial<Record<'amount' | 'last' | 'kind' | 'merchant' | 'balance' | 'limit' | 'date' | 'direction' | 'ref' | 'bank', string>>;
  index: number;
}

/** First template of the issuer that matches the (footer-stripped, collapsed) text. */
export function matchTemplate(issuerId: string, text: string): TemplateHit | null {
  for (const t of templatesFor(issuerId)) {
    const m = t.re.exec(text);
    if (m) return { template: t, groups: { ...(m.groups ?? {}) }, index: m.index };
  }
  return null;
}
