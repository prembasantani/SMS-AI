/** analyze(): one SMS in, one Analysis out. Rules first, the small model only breaks ties. */
import type {
  AccountHint, AccountRef, Analysis, CategoryOverrides, Confidence, Direction, MessageType, ParsedBy, ParsedReminder, ParsedTxn, RawSms,
} from './types';
import { collapse, findAmounts, stripFooter, toPaise } from './text';
import { type Issuer, type KnownSender, type SenderInfo, issuerFromSender, issuersInText, knownSender, parseSender } from './senders';
import { extractOtp } from './otp';
import { resolveAccount, findMentions, hintFromRef, lastDigits, makeDebitCardRef, makeRef, signatureBankIssuer, signatureIssuer } from './accounts';
import {
  ATM_RE, CARD_BILL_PAID_RE, CARD_PAYMENT_RE, OWN_TRANSFER_RE, REFUND_WORD_RE, TOTAL_LIMIT_BEFORE_RE, cleanCounterparty, extractCounterparty,
  isPending, parseTxnCore,
} from './txn';
import { type TemplateHit, TEMPLATE_ISSUERS, matchTemplate } from './templates';
import { categorize } from './categories';
import { pickDueDate, pickReminderAmount, reminderKind, reminderTitle } from './reminder';
import { featurize, predictType, traceModel } from './model';

// ---------------------------------------------------------------- signals

const URL_RE = /\bhttps?:\/\/\S+|\bwww\.\S+|\b[a-z0-9-]+\.(?:com|in|co\.in|ly|me|io|xyz|top|link|app|info|org|net|site|online|live|club|buzz|icu|shop|page)(?:\/\S*)?/i;
const SHADY_URL_RE =
  /\b(?:bit\.ly|tinyurl|cutt\.ly|rb\.gy|is\.gd|t\.ly|shorturl|tiny\.cc|goo\.gl|ow\.ly|rebrand\.ly|shrtco|v\.gd|s\.id)\b|\.(?:xyz|top|club|buzz|icu|live|site|online|info|click|work|rest|monster)\b|\b\d{1,3}(?:\.\d{1,3}){3}\b|\.apk\b|wa\.me|t\.me\//i;
const PHONE_IN_BODY_RE = /(?<!\d)(?:\+91[\s-]?)?[6-9]\d{9}(?!\d)/;

const PHISH_RE =
  /\b(?:(?:kyc|pan|aadhaa?r|account|a\/c|card|netbanking|yono|sim)\b.{0,50}\b(?:expired|suspend\w*|block\w*|deactivat\w*|freez\w*|closed|will\s+be\s+(?:blocked|closed|suspended|deactivated)|update\s+(?:now|immediately|today))|update\s+(?:your\s+)?(?:kyc|pan)\b|electricity\b.{0,60}\b(?:disconnect\w*|cut)\b|(?:won|winner|lottery|lucky\s+draw|prize|jackpot|kbc)\b|reward\s+points?\b.{0,60}\b(?:redeem|expir\w*)\b|(?:part[- ]time|work\s+from\s+home)\s+job|earn\s+(?:rs\.?|inr|₹)?\s*\d|daily\s+(?:income|earning)|customs\s+(?:duty|fee)|parcel\b.{0,40}\b(?:held|pending|returned)\b|income\s+tax\s+refund\b.{0,60}\b(?:click|link|claim)|claim\s+(?:now|your))/i;
const LOAN_SPAM_RE =
  /\b(?:loan|credit|cash)\b.{0,80}\b(?:instant(?:ly)?|approved|sanctioned|within\s+\d+\s+(?:min|mins|minutes|hours)|no\s+(?:documents?|cibil|income\s+proof|paperwork)|low\s+cibil|bad\s+cibil|without\s+cibil|whatsapp|\bcall\b|disburs\w*)|\b(?:instant|quick|urgent|easy)\s+(?:personal\s+)?loan\b/i;

const PROMO_RES: RegExp[] = [
  /\b(?:offers?|sale)\b/i,
  /\b\d{1,2}\s?%\s*(?:off|cashback|discount)|\bflat\s+(?:rs\.?|₹|inr)?\s*\d+|\bupto\b|\bup\s*to\s+(?:rs\.?|₹|inr|\d)|\bget\s+up\s*to\b|\bworth\s+(?:rs\.?|₹)/i,
  /\b(?:shop|buy|order|book|apply|claim|grab|download|install|upgrade|subscribe|recharge|invest|explore|visit|check\s+out|watch|stream|listen|join|try|start|enjoy|save|register|switch|avail)\s+(?:it\s+)?now\b|\bclick\s+(?:here|now|to|on)\b|\btap\s+(?:here|to)\b/i,
  /\b(?:(?:book|order|shop|apply|buy|enrol|enroll|register|upgrade|grab)\s+(?:\w+\s+){0,2}(?:today|now)|big\s+savings|save\s+(?:up\s*to|big|more)|for\s+the\s+price\s+of|filling\s+fast|seats?\s+left|now\s+available\s+(?:in|at|on)|batch\s+starts)\b/i,
  /\b(?:hurry|limited\s+(?:period|time|stock)|last\s+(?:day|chance|few)|ends\s+(?:today|tonight|soon)|only\s+(?:today|till)|don'?t\s+miss)\b/i,
  /\b(?:exclusive|special\s+(?:price|offer)|lowest\s+price|best\s+price|deals?|bonanza|mega|bumper|festive|festival|new\s+arrivals?|collection|launch(?:ed)?|introducing|starting\s+(?:at|from)|just\s+(?:rs|₹)|only\s+(?:rs|₹))\b/i,
  /\b(?:free|coupon|voucher|promo\s*code|use\s+code|code\s+[A-Z0-9]{4,}|gift)\b/i,
  /\b(?:pre-?approved|eligible\s+for|personal\s+loan|instant\s+loan|loan\s+(?:of|up\s*to|offer)|credit\s+limit\s+(?:increase|enhancement|upgrade)|lifetime\s+free|no[- ]cost\s+emi|zero\s+(?:joining|annual)\s+fee|apply\s+for)\b/i,
  /\b(?:congratulations|congrats|you\s+have\s+been\s+selected|lucky|win\s+(?:a|an|rs|₹)|chance\s+to\s+win)\b/i,
  /\b(?:unlimited\s+(?:calls|data|5g)|\d+(?:\.\d)?\s?gb\s*\/\s*day|data\s+(?:booster|offer)|\bp\.a\.|interest\s+rate\s+of|earn\s+(?:up\s*to|more|interest))\b/i,
  /\bT\s?&\s?C\s*(?:apply|a)?\b|\btnc\b|\bopt[- ]?out\b|\bto\s+unsubscribe\b|\bstop\s+to\s+\d+/i,
];

const DELIVERY_RE =
  /\b(?:out\s+for\s+delivery|(?:has\s+been|was|is|been)\s+delivered|delivered\s+(?:to|successfully|today)|shipped|dispatched|in\s+transit|arriving\s+(?:today|tomorrow|by|on)|will\s+be\s+delivered|delivery\s+(?:by|today|tomorrow|attempt|partner|executive|agent|boy|scheduled|expected|failed|address)|expected\s+delivery|track(?:ing)?\s+(?:your|id|link|order|number|no)|\bawb\b|courier|consignment|shipment|\bparcel\b|package\s+(?:is|has|will)|order\b.{0,50}\b(?:placed|confirmed|packed|on\s+the\s+way|picked\s+up|ready\s+for\s+pickup|reached|out\s+for)|picked\s+up|pickup\s+(?:scheduled|request))/i;

const SERVICE_RE =
  /\b(?:successful(?:ly)?|success|confirmed|registered|activated|deactivated|updated|linked|de-?linked|generated|issued|processed|reset|changed|blocked|unblocked|closed|opened|login|logged\s+in|password|m?pin\b|statement|e-?statement|cheque|chq|beneficiary|payee|kyc|request|complaint|ticket|declined|failed|unsuccessful|insufficient|thank\s+you|thanks|welcome|allotted|units|nav\b|contract\s+note|trade|executed|folio|sip\b|policy|premium|received|receipt|invoice|paid|recharge|refund|cancel(?:l)?ed|alert|info|update|balance|limit|dear\s+(?:customer|user|member|sir|madam|investor|policyholder|consumer)|visit|branch|toll\s+free|customer\s+care|helpline|otp)\b/i;

/** for unrecognised senders: words that show an actual account/service event, not greetings */
const SERVICE_STRONG_RE =
  /\b(?:successful(?:ly)?|confirmed|registered|activated|deactivated|updated|linked|generated|issued|processed|reset|changed|blocked|unblocked|password|m?pin|statement|cheque|beneficiary|kyc|complaint|ticket|declined|failed|insufficient|allotted|units|folio|policy|premium|receipt|invoice|paid|recharge|refund|cancel(?:l)?ed|balance|otp)\b/i;

const CHAT_RE = /\b(?:hi|hello|hey|bro|bhai|yaar|ok|okay|pls|please|call\s+me|where|when|what|why|how|are\s+you|reached|coming|tomorrow|tonight|today|dinner|lunch|meeting|thanks|thank\s+u|love|miss|happy|birthday|congrats|ji|beta|mummy|papa|didi|bhaiya|haan|nahi|kya|kab|kahan|acha|theek)\b|[?!]|[\u{1F300}-\u{1FAFF}]/iu;

function promoScore(text: string): number {
  let n = 0;
  for (const re of PROMO_RES) if (re.test(text)) n++;
  return n;
}

const TELECOM_RE = /\b(?:jio|airtel|vi\b|vodafone|bsnl|prepaid|postpaid)\b/i;
const TRAVEL_HINT: Record<string, string> = { IndiGo: 'flight', 'Air India': 'flight', 'Akasa Air': 'flight', SpiceJet: 'flight' };

// ---------------------------------------------------------------- pieces

interface Ctx {
  sms: RawSms;
  sender: SenderInfo;
  issuer: Issuer | null;
  known: KnownSender | null;
  senderUnknown: boolean;
  body: string;
  core: string;
  overrides?: CategoryOverrides;
}

/** Direction, amount and account of a money message, before transfer / category / counterparty. */
interface MoneyCore {
  direction: Direction;
  amountPaise: number;
  balancePaise: number | null;
  availableLimitPaise: number | null;
  totalLimitPaise: number | null;
  reference: string | null;
  account: AccountRef | null;
  hint: AccountHint | null;
  unresolvedReason: string | null;
  /** merchant / payee captured by a template */
  merchant: string | null;
  atm: boolean;
  cardPaymentWording: boolean;
}

interface MoneyResult {
  txn: ParsedTxn;
  parsedBy: ParsedBy;
  confidence: Confidence;
  reason: string | null;
}

function withHeaderHint(ctx: Ctx, hint: AccountHint | null): AccountHint | null {
  if (!hint) return null;
  if (hint.issuerId) return hint;
  return ctx.sender.header ? { ...hint, issuerId: `hdr:${ctx.sender.header}` } : null;
}

function finishTxn(ctx: Ctx, c: MoneyCore): ParsedTxn {
  const { core } = ctx;
  const account = c.account;
  const isAtm = c.direction === 'debit' && (c.atm || ATM_RE.test(core));
  const refund = c.direction === 'credit' && REFUND_WORD_RE.test(core);
  let isTransfer = false;
  if (!refund && !isAtm) {
    const cardAcct = account ? account.kind === 'credit_card' : c.hint?.kind === 'credit_card';
    if (cardAcct && c.direction === 'credit' && (c.cardPaymentWording || CARD_PAYMENT_RE.test(core))) isTransfer = true;
    else if (c.direction === 'debit' && account?.kind !== 'credit_card' && CARD_BILL_PAID_RE.test(core)) isTransfer = true;
    else if (OWN_TRANSFER_RE.test(core)) isTransfer = true;
    else if (account?.kind === 'wallet' && c.direction === 'credit' && /\b(?:added|loaded|top\s*-?\s*up)\b/i.test(core) && !/\bcashback\b/i.test(core)) isTransfer = true;
  }
  const cp = isAtm ? { name: null, vpa: null, personHint: false, merchantHint: false } : extractCounterparty(core, c.direction);
  let name = cp.name;
  let merchantHint = cp.merchantHint;
  if (!isAtm && c.merchant) {
    const m = /^(?:upi|imps|neft|rtgs)[\/:\-]/i.test(c.merchant) ? null : cleanCounterparty(c.merchant);
    if (m && !(m.includes('@') && cp.name && !cp.name.includes('@'))) {
      name = m;
      if (!m.includes('@') && !cp.personHint) merchantHint ||= c.direction === 'debit' && /\bat\s*$/i.test(core.slice(0, core.indexOf(c.merchant)));
    }
  }
  const counterparty = isTransfer && c.cardPaymentWording ? null : name;
  const categoryId = categorize(
    {
      direction: c.direction,
      counterparty,
      coreText: core,
      isAtm,
      isTransfer,
      personHint: cp.personHint,
      merchantHint: merchantHint || (account?.kind === 'credit_card' && c.direction === 'debit'),
    },
    ctx.overrides,
  );
  return {
    direction: c.direction,
    amountPaise: c.amountPaise,
    account,
    counterparty,
    categoryId,
    isTransfer,
    reference: c.reference,
    balancePaise: account?.kind === 'credit_card' ? null : c.balancePaise,
    availableLimitPaise: account?.kind === 'credit_card' || (account === null && c.availableLimitPaise !== null) ? c.availableLimitPaise : null,
    totalLimitPaise: account?.kind === 'credit_card' || account === null ? c.totalLimitPaise : null,
    occurredAt: ctx.sms.date,
    accountHint: withHeaderHint(ctx, c.hint),
    unresolvedReason: account ? null : c.unresolvedReason,
  };
}

const DEBIT_WORD_RE = /^(?:debit|dr|withdrawn|deducted|sent|transferred|paid|spent)/i;

function templateDirection(hit: TemplateHit): Direction {
  const d = hit.groups.direction;
  if (d) return DEBIT_WORD_RE.test(d) ? 'debit' : 'credit';
  const e = hit.template.event;
  return e === 'credit' || e === 'card_payment' || e === 'refund' || e === 'wallet_topup' ? 'credit' : 'debit';
}

/** Account of a template match. Kind comes from the template, then its `kind` group; never guessed. */
function templateAccount(ctx: Ctx, hit: TemplateHit, limitStated: boolean): { account: AccountRef | null; hint: AccountHint | null; reason: string | null } {
  const g = hit.groups;
  let issuer: Issuer | null = ctx.issuer;
  const last = g.last ? lastDigits(g.last) : '';
  const word = (g.kind ?? '').toLowerCase().replace(/\s+/g, ' ');
  let kind = hit.template.kind ?? (word.startsWith('credit') ? 'credit_card' : word.startsWith('debit') ? 'debit_card' : word === 'card' ? 'card' : 'bank');
  if (kind === 'account') kind = 'bank';
  if (g.bank !== undefined) {
    const h = issuersInText(g.bank);
    issuer = h.length ? h[0].issuer : null;
  }
  const hint: AccountHint = { issuerId: issuer?.id ?? '', kind: kind === 'wallet' ? 'wallet' : kind, last };
  const fail = (reason: string) => ({ account: null, hint, reason });
  if (!issuer) return fail('bank not recognised');
  if (kind === 'wallet') return issuer.kinds.includes('wallet') ? { account: makeRef(issuer, 'wallet', ''), hint, reason: null } : fail('issuer has no wallet');
  if (issuer.upiApp) return fail('no issuer for account');
  if (!last) return fail('no account number');
  let ref: AccountRef | null = null;
  if (kind === 'debit_card') {
    if (!issuer.kinds.includes('bank')) return fail('debit card from a non-bank issuer');
    ref = makeDebitCardRef(issuer, last);
  } else if (kind === 'card') {
    const e = hit.template.event;
    if (issuer.kinds.length === 1 && issuer.kinds[0] === 'credit_card') ref = makeRef(issuer, 'credit_card', last);
    else if (issuer.kinds.includes('credit_card') && (limitStated || e === 'card_spend' || e === 'card_payment' || e === 'refund')) ref = makeRef(issuer, 'credit_card', last);
    else if (issuer.kinds.includes('bank') && !issuer.kinds.includes('credit_card')) ref = makeDebitCardRef(issuer, last);
    else return fail('card type unclear');
  } else if (kind === 'credit_card') {
    if (!issuer.kinds.includes('credit_card')) return fail('issuer does not offer this kind');
    ref = makeRef(issuer, 'credit_card', last);
  } else {
    if (!issuer.kinds.includes('bank')) return fail('issuer does not offer this kind');
    ref = makeRef(issuer, 'bank', last);
  }
  return { account: ref, hint: hintFromRef(ref), reason: null };
}

function amountOf(s: string | undefined): number | null {
  if (!s) return null;
  const neg = s.startsWith('-');
  const p = toPaise(s.replace(/^-/, ''));
  return p === null ? null : neg ? -p : p;
}

type TemplateOutcome =
  | { kind: 'txn'; money: MoneyResult }
  | { kind: 'balance'; balance: NonNullable<Analysis['balance']>; parsedBy: ParsedBy }
  | { kind: 'declined'; parsedBy: ParsedBy }
  | null;

function tryTemplates(ctx: Ctx): TemplateOutcome {
  const { core, issuer } = ctx;
  if (!issuer || !TEMPLATE_ISSUERS.has(issuer.id)) return null;
  const hit = matchTemplate(issuer.id, core);
  if (!hit) return null;
  const parsedBy: ParsedBy = `template:${hit.template.id}`;
  const e = hit.template.event;
  if (e === 'declined') return { kind: 'declined', parsedBy };
  if (e === 'balance') {
    const bal = amountOf(hit.groups.balance);
    const r = templateAccount(ctx, hit, false);
    if (bal === null || !r.account || r.account.kind === 'credit_card') return null;
    return { kind: 'balance', balance: { account: r.account, balancePaise: bal }, parsedBy };
  }
  if (isPending(core)) return null;
  const amountPaise = amountOf(hit.groups.amount);
  if (!amountPaise || amountPaise <= 0) return null;
  // generic finders fill what the template leaves out
  const generic = parseTxnCore(core, true);
  const amounts = findAmounts(core);
  const limFromText = amounts.find((a) => a.role === 'limit' && !TOTAL_LIMIT_BEFORE_RE.test(core.slice(Math.max(0, a.index - 40), a.index)));
  const availableLimitPaise = amountOf(hit.groups.limit) ?? limFromText?.paise ?? null;
  const limitStated = availableLimitPaise !== null || /\b(?:avl|available|avail|avbl)\.?\s*(?:credit\s+)?(?:limit|lmt)\b/i.test(core);
  const balancePaise = amountOf(hit.groups.balance) ?? amounts.find((a) => a.role === 'balance')?.paise ?? null;
  const r = templateAccount(ctx, hit, limitStated);
  const direction = templateDirection(hit);
  const txn = finishTxn(ctx, {
    direction,
    amountPaise,
    balancePaise,
    availableLimitPaise,
    totalLimitPaise: generic?.totalLimitPaise ?? null,
    reference: hit.groups.ref ? hit.groups.ref.toUpperCase() : generic?.reference ?? null,
    account: r.account,
    hint: r.hint,
    unresolvedReason: r.reason,
    merchant: hit.groups.merchant ?? null,
    atm: e === 'atm',
    cardPaymentWording: e === 'card_payment',
  });
  return {
    kind: 'txn',
    money: { txn, parsedBy, confidence: r.account ? 'high' : 'low', reason: r.account ? null : r.reason },
  };
}

function buildTxn(ctx: Ctx, promo: number): MoneyResult | null {
  const { core, issuer, senderUnknown } = ctx;
  const cardIssuer = !!issuer && issuer.kinds.includes('credit_card');
  const mentionsCard = /\bcard\b|\bcc\b/i.test(core);
  const cardPaymentWording = cardIssuer && mentionsCard && CARD_PAYMENT_RE.test(core) && !/\b(?:spent|debited|withdrawn)\b/i.test(core);
  const t = parseTxnCore(core, cardPaymentWording || /\b(?:has\s+been|is|was)\s+reversed\b/i.test(core));
  if (!t) return null;

  const hasMask = findMentions(core, t.direction, issuer).some((m) => m.score >= 0);
  const sigIssuer = senderUnknown ? signatureIssuer(core) ?? signatureBankIssuer(core) : null;
  if (senderUnknown && !(hasMask && (issuersInText(core).length > 0 || sigIssuer || /\b(?:a\/c|acct|account|card)\b/i.test(core)))) return null;
  if (promo >= 2 && !t.reference && t.balancePaise === null) return null;

  const limitStated = t.availableLimitPaise !== null || /\b(?:avl|available|avail)\.?\s*(?:credit\s+)?(?:limit|lmt)\b/i.test(core);
  const spentWord = /^txn\b|\bspent\b|\bused\s+for\b|\bpurchase\b|\btxn\s+of\b|\btransaction\s+of\b/i.test(core);
  const resolved = resolveAccount({
    text: core,
    direction: t.direction,
    senderIssuer: issuer,
    senderUnknown,
    creditCardHints: limitStated || cardPaymentWording || (spentWord && !/\bdebit\s+card\b/i.test(core)),
  });
  const txn = finishTxn(ctx, {
    direction: t.direction,
    amountPaise: t.amountPaise,
    balancePaise: t.balancePaise,
    availableLimitPaise: t.availableLimitPaise,
    totalLimitPaise: t.totalLimitPaise,
    reference: t.reference,
    account: resolved.account,
    hint: resolved.hint,
    unresolvedReason: resolved.unresolvedReason,
    merchant: null,
    atm: false,
    cardPaymentWording,
  });
  const templated = !!issuer && TEMPLATE_ISSUERS.has(issuer.id);
  return {
    txn,
    parsedBy: 'generic',
    confidence: txn.account ? 'medium' : 'low',
    reason: txn.account ? (templated ? 'no template matched' : 'no templates for this issuer') : txn.unresolvedReason ?? 'no account',
  };
}

function buildBalance(ctx: Ctx): Analysis['balance'] {
  const { core, issuer, senderUnknown } = ctx;
  if (!issuer && !senderUnknown) return null;
  if (!/\bbal(?:ance)?\b|\bbal\./i.test(core)) return null;
  const bal = findAmounts(core).find((a) => a.role === 'balance');
  if (!bal) return null;
  const r = resolveAccount({ text: core, direction: null, senderIssuer: issuer, senderUnknown, creditCardHints: false });
  if (!r.account || r.account.kind === 'credit_card') return null;
  return { account: r.account, balancePaise: bal.paise };
}

function buildReminder(ctx: Ctx, allowGeneric: boolean): ParsedReminder | null {
  const { core, issuer, known } = ctx;
  const kind = reminderKind(core, {
    cardIssuer: !!issuer && issuer.kinds.includes('credit_card'),
    telecom: known?.role === 'telecom' || (!issuer && TELECOM_RE.test(ctx.sender.header ?? '')),
    insurer: known?.role === 'insurer',
    travel: known ? TRAVEL_HINT[known.name] ?? (known.role === 'travel' ? 'travel' : null) : null,
  });
  if (!kind || (kind === 'other' && !allowGeneric)) return null;
  let account = null;
  if (issuer && (kind === 'card_bill' || kind === 'mandate' || kind === 'emi' || kind === 'insurance' || kind === 'utility_bill')) {
    account = resolveAccount({ text: core, direction: 'debit', senderIssuer: issuer, senderUnknown: false, creditCardHints: kind === 'card_bill' }).account;
  }
  const who = known?.name ?? issuer?.name ?? null;
  return {
    kind,
    title: reminderTitle(kind, core, who),
    dueAt: pickDueDate(core, ctx.sms.date),
    amountPaise: pickReminderAmount(core, kind),
    account,
  };
}

function bucketOf(type: MessageType): Analysis['bucket'] {
  return type === 'promotional' || type === 'spam' ? 'promotional' : 'important';
}

function result(ctx: Ctx, type: MessageType, extra: Partial<Analysis> = {}): Analysis {
  return {
    bucket: bucketOf(type),
    type,
    senderName: ctx.issuer?.name ?? ctx.known?.name ?? ctx.sms.address,
    otp: null,
    txn: null,
    reminder: null,
    balance: null,
    parsedBy: 'generic',
    confidence: type === 'unknown' ? 'low' : 'medium',
    reason: type === 'unknown' ? 'type unknown' : null,
    ...extra,
  };
}

/** Rules first; the model may switch between soft types. Records when the model made the call. */
function decide(ctx: Ctx, fallback: MessageType, minConfidence: number): Analysis {
  const type = modelOr(ctx, fallback, minConfidence);
  if (type !== fallback) return result(ctx, type, { parsedBy: 'model', confidence: 'low', reason: 'type chosen by the model' });
  return result(ctx, type);
}

function modelOr(ctx: Ctx, fallback: MessageType, minConfidence: number): MessageType {
  const p = predictType(
    featurize(ctx.body, { sender: ctx.sender, issuer: !!ctx.issuer, knownRole: ctx.known?.role ?? null }),
  );
  let used = fallback;
  // The model only chooses between "soft" types. Transactions and OTPs need the rules' evidence, spam hides a
  // message so it also needs rule evidence, and only phone numbers are personal.
  const soft = p?.type === 'service' || p?.type === 'promotional' || p?.type === 'reminder' || p?.type === 'delivery' || p?.type === 'unknown';
  if (p && soft && p.confidence >= minConfidence && !(p.type === 'unknown' && fallback !== 'unknown')) {
    used = p.type;
  }
  traceModel(p, fallback, used);
  return used;
}

// ---------------------------------------------------------------- analyze

export interface AnalyzeOptions {
  /** false: skip issuer templates (tests and evaluation of the generic extractor) */
  templates?: boolean;
}

export function analyze(sms: RawSms, overrides?: CategoryOverrides, opts: AnalyzeOptions = {}): Analysis {
  const sender = parseSender(sms.address ?? '');
  const issuer = issuerFromSender(sender);
  const known = issuer ? null : knownSender(sender);
  const body = collapse(sms.body ?? '');
  // "A/C. 1150/XXXXX735": the leading number is a scheme or branch code, the masked one is the account
  const core = stripFooter(body).replace(/\b(a\/c\.?|acct\.?|account)\s*\d{2,6}\/(?=[Xx*#•]+\d{3,6})/gi, '$1 ');
  const senderUnknown = !sender.isPhone && !sender.isShortCode && !issuer && !known;
  const ctx: Ctx = { sms, sender, issuer, known, senderUnknown, body, core, overrides };

  if (!body) return result(ctx, sender.isPhone ? 'personal' : 'unknown');
  const high = { confidence: 'high' as const };

  // 1. OTP
  let otp = extractOtp(core);
  if (!otp && !/\b(?:debited|credited|spent|withdrawn)\b/i.test(core)) otp = extractOtp(body);
  if (otp && !(/\b(?:debited|credited|spent|withdrawn)\b/i.test(core) && !/\b(?:otp|one\s+time)\b/i.test(core.slice(0, 120)))) {
    return result(ctx, 'otp', { otp, ...high });
  }

  const url = URL_RE.test(body);
  const shady = SHADY_URL_RE.test(body);
  const promo = promoScore(body);
  const phish = PHISH_RE.test(body);
  const loanSpam = LOAN_SPAM_RE.test(body);

  // 2. phone numbers: people, or spam. Never money.
  if (sender.isPhone) {
    if ((phish && (url || PHONE_IN_BODY_RE.test(body) || /\b(?:call|contact|whatsapp)\b/i.test(body))) || shady) return result(ctx, 'spam');
    if (loanSpam || promo >= 2 || (url && promo >= 1)) return result(ctx, 'spam');
    if (/\b(?:debited|credited)\b.{0,60}\b(?:a\/c|account)\b/i.test(body) && url) return result(ctx, 'spam');
    return result(ctx, 'personal', high);
  }

  // 3. scams from headers
  const trustedSender = !!issuer || (known !== null && known.role !== 'other');
  if (!trustedSender && ((phish && (url || PHONE_IN_BODY_RE.test(body))) || (shady && (phish || loanSpam || promo >= 1)) || (loanSpam && PHONE_IN_BODY_RE.test(body)))) {
    return result(ctx, 'spam');
  }
  if (trustedSender && shady && phish) return result(ctx, 'spam');

  // 4. TRAI "-P" suffix means the sender registered the template as promotional
  if (sender.suffix === 'P') return result(ctx, 'promotional', high);

  // 5. money
  const canTransact = !!issuer || senderUnknown;
  if (canTransact) {
    if (opts.templates !== false) {
      const tpl = tryTemplates(ctx);
      if (tpl?.kind === 'txn') {
        const m = tpl.money;
        return result(ctx, 'transaction', { txn: m.txn, parsedBy: m.parsedBy, confidence: m.confidence, reason: m.reason });
      }
      if (tpl?.kind === 'balance') return result(ctx, 'service', { balance: tpl.balance, parsedBy: tpl.parsedBy, ...high });
      if (tpl?.kind === 'declined') return result(ctx, 'service', { parsedBy: tpl.parsedBy, ...high });
    }
    const money = buildTxn(ctx, promo);
    if (money) return result(ctx, 'transaction', { txn: money.txn, parsedBy: 'generic', confidence: money.confidence, reason: money.reason });
    const bal = buildBalance(ctx);
    if (bal && !isPending(core)) {
      const templated = !!issuer && TEMPLATE_ISSUERS.has(issuer.id) && opts.templates !== false;
      return result(ctx, 'service', { balance: bal, reason: templated ? 'no template matched' : null });
    }
  }

  // 6. due notices, mandates, bookings, deliveries
  if (promo >= 2 && !/\b(?:due\s+(?:on|date|by)|is\s+due|will\s+be\s+debited|pnr|booking\s+(?:is\s+)?confirmed|appointment)\b/i.test(core)) {
    return result(ctx, 'promotional');
  }
  const reminder = buildReminder(ctx, true);
  const delivery = DELIVERY_RE.test(core) && (!issuer || /\b(?:awb|tracking|track|courier|speed\s*post|shipment|out\s+for\s+delivery)\b/i.test(core));
  if (reminder && !(delivery && (reminder.kind === 'other' || known?.role === 'courier' || known?.role === 'merchant'))) {
    if (!(reminder.kind === 'other' && promo >= 1)) return result(ctx, 'reminder', { reminder });
  }
  if (delivery && !(promo >= 1 && !/\b(?:order|awb|tracking|shipment|parcel)\b/i.test(core))) return result(ctx, 'delivery');
  if (promo >= 2 || (promo >= 1 && (url || !!known) && !SERVICE_RE.test(core))) return result(ctx, 'promotional');
  if (loanSpam && !trustedSender) return result(ctx, 'spam');

  // 7. everything else from a recognised sender is a service message; the model gets a say when unsure
  if (issuer || known) {
    const s: MessageType = SERVICE_RE.test(core) ? 'service' : promo >= 1 ? 'promotional' : 'service';
    return decide(ctx, s, SERVICE_RE.test(core) ? 0.9 : 0.6);
  }
  if (sender.isShortCode && CHAT_RE.test(body) && !url && promo === 0) return decide(ctx, 'unknown', 0.9);
  if (SERVICE_STRONG_RE.test(core) && promo === 0) return decide(ctx, 'service', 0.8);
  if (promo >= 1) return decide(ctx, 'promotional', 0.8);
  return decide(ctx, 'unknown', 0.6);
}
