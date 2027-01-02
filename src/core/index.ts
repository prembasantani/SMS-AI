export * from './types';
export { analyze } from './analyze';
export type { AnalyzeOptions } from './analyze';
export { matchTemplate, templatesFor, TEMPLATE_ISSUERS } from './templates';
export type { Template, TemplateEvent, TemplateHit } from './templates';

/** Bump when parsing changes in a way that should re-run analysis over stored messages. */
export const PARSER_VERSION = 4;
export { CATEGORIES, normalizeCounterparty } from './categories';
export { dedupeKeyMatches, dedupeTransactions, buildAccounts } from './ledger';
export type { LedgerAccount, LedgerInput } from './ledger';
export { isDebitCardKey } from './accounts';
export { parseSender, ISSUERS, ISSUER_BY_ID, KNOWN_SENDERS } from './senders';
export type { SenderInfo, Issuer, KnownSender } from './senders';
export {
  canonicalize, canonicalKeys, hintOfKey, parseKey, resolveHint, resolveTxnAccount, ruleId,
} from './identity';
export type { AccountMatch, Canonical, HintResolution, KeyKind, KeyParts, LearnedRule } from './identity';
export { maskForReport } from './report';
