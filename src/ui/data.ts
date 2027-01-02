/**
 * Typed adapters between the screens and the v2 contracts in docs/V2.md (src/db by the Data agent,
 * modules/sms by the Native agent). Each call uses the real function when it exists and otherwise falls back
 * to v1 behaviour, so the UI works while the other parts land. `supports()` lets a screen hide an action
 * that has no implementation yet.
 */
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Linking, Platform } from 'react-native';

import Sms from '../../modules/sms';
import type { DefaultSmsResult, RestrictedSettingsState, RuntimePermissionsResult } from '../../modules/sms';
import type { MessageType } from '../core/types';
import { monthRange, spendByAccount } from '../db/ledger';
import * as repo from '../db/repo';
import type { AccountRow, MessageRow, ThreadRow, TxnRow } from '../db/repo';
import { native, smsAvailable } from '../db/native';

// ---------- contract types (mirrors docs/V2.md) ----------

export type InboxTab = 'personal' | 'transactions' | 'updates' | 'promotions' | 'spam' | `group:${string}`;
export interface GroupRules {
  senders?: string[];
  keywords?: string[];
  types?: MessageType[];
}
export interface MessageGroup {
  id: string;
  name: string;
  icon: string;
  color: string;
  rules: GroupRules;
  order: number;
}
export interface TabInfo {
  tab: InboxTab;
  label: string;
  unread: number;
}
export interface AccountBalance {
  accountKey: string;
  balancePaise: number | null;
  source: 'bank' | 'user' | 'txns' | null;
  anchorAt: number | null;
  estimated: boolean;
  stale?: boolean;
  availableLimitPaise?: number | null;
  outstandingPaise?: number | null;
  liabilityKind?: 'user' | 'limit' | 'statement_due' | 'unknown' | null;
  userOutstandingAt?: number | null;
  spentThisMonthPaise: number;
  derivedFromTxns?: boolean;
  statementDuePaise?: number | null;
  statementDueAt?: number | null;
}
export interface AccountRule {
  id: string;
  description: string;
  accountKey: string;
}
export type AccountMatch = 'exact' | 'suffix' | 'only-candidate';
export type SwipeAction = 'delete' | 'read' | 'archive' | 'block' | 'none';

/** v2/v4 fields that may not exist on rows yet */
export type AccountRowV2 = AccountRow & {
  linkedTo?: string | null;
  linkAuto?: boolean | number;
  displayName?: string | null;
  mergedSources?: Array<{ key: string; issuerName: string; last: string }>;
  mergedKeys?: string[];
};
export type TxnRowV2 = TxnRow & { accountMatch?: string | null; account_match?: string | null; acct_edited?: number | null };
export type ThreadRowV2 = ThreadRow & { tab?: InboxTab };
export type MessageRowV2 = MessageRow & { isMine?: boolean | number; is_mine?: number };

type AnyFn = (...args: never[]) => unknown;
const db = repo as unknown as Record<string, AnyFn | undefined>;

function fn<T extends AnyFn>(name: string): T | null {
  const f = db[name];
  return typeof f === 'function' ? (f as T) : null;
}

/** Whether the Data agent's function `name` is available in src/db. */
export function supports(name: string): boolean {
  return fn(name) != null;
}

// ---------- messages ----------

export function isMine(m: MessageRowV2): boolean {
  if (m.isMine != null) return !!m.isMine;
  if (m.is_mine != null) return !!m.is_mine;
  return m.box !== 'inbox';
}

export function accountMatchOf(t: TxnRowV2 | null | undefined): AccountMatch | null {
  const m = t?.accountMatch ?? t?.account_match ?? null;
  return m === 'exact' || m === 'suffix' || m === 'only-candidate' ? m : null;
}

/** 'auto' mark: the account was chosen by the parser's resolution pass, not stated exactly. */
export function isAutoMatched(t: TxnRowV2 | null | undefined): boolean {
  // the user picked the account himself: no mark
  if (!t || t.acct_edited) return false;
  const m = accountMatchOf(t);
  return m === 'suffix' || m === 'only-candidate';
}

// ---------- tabs and groups ----------

export const BUILTIN_TABS: Array<{ tab: InboxTab; label: string }> = [
  { tab: 'personal', label: 'Personal' },
  { tab: 'transactions', label: 'Transactions' },
  { tab: 'updates', label: 'Updates' },
  { tab: 'promotions', label: 'Promotions' },
];

const GROUPS_FALLBACK_KEY = 'ui.groups.local';

async function localGroups(): Promise<MessageGroup[]> {
  try {
    const raw = await repo.getSetting(GROUPS_FALLBACK_KEY);
    return raw ? (JSON.parse(raw) as MessageGroup[]) : [];
  } catch {
    return [];
  }
}

export async function listGroups(): Promise<MessageGroup[]> {
  const f = fn<() => Promise<MessageGroup[]>>('listGroups');
  return f ? f() : localGroups();
}

export async function saveGroup(g: Omit<MessageGroup, 'id'> & { id?: string }): Promise<string> {
  const f = fn<(g: Omit<MessageGroup, 'id'> & { id?: string }) => Promise<string>>('saveGroup');
  if (f) return f(g);
  const all = await localGroups();
  const id = g.id ?? `g${Date.now().toString(36)}`;
  const next = [...all.filter((x) => x.id !== id), { ...g, id }].sort((a, b) => a.order - b.order);
  await repo.setSetting(GROUPS_FALLBACK_KEY, JSON.stringify(next));
  return id;
}

export async function deleteGroup(id: string): Promise<void> {
  const f = fn<(id: string) => Promise<void>>('deleteGroup');
  if (f) return f(id);
  const all = await localGroups();
  await repo.setSetting(GROUPS_FALLBACK_KEY, JSON.stringify(all.filter((x) => x.id !== id)));
}

function matchesGroup(t: ThreadRow, r: GroupRules): boolean {
  const name = `${t.name} ${t.address}`.toLowerCase();
  if (r.senders?.some((s) => s.trim() && name.includes(s.trim().toLowerCase()))) return true;
  const body = t.last_body.toLowerCase();
  if (r.keywords?.some((k) => k.trim() && body.includes(k.trim().toLowerCase()))) return true;
  if (r.types?.includes(t.last_type)) return true;
  return false;
}

/** v1 fallback: derive the v2 tabs from buckets and filters. */
async function fallbackThreads(tab: InboxTab): Promise<ThreadRow[]> {
  if (tab === 'personal') return repo.listThreads('important', 'personal');
  if (tab === 'transactions') return repo.listThreads('important', 'transaction');
  if (tab === 'promotions') return repo.listThreads('promotional', 'all');
  if (tab === 'spam') return repo.listThreads('important', 'spam');
  if (tab === 'updates') {
    const [all, personal, txn] = await Promise.all([
      repo.listThreads('important', 'all'),
      repo.listThreads('important', 'personal'),
      repo.listThreads('important', 'transaction'),
    ]);
    const skip = new Set([...personal, ...txn].map((t) => t.key));
    return all.filter((t) => !skip.has(t.key));
  }
  const id = tab.slice('group:'.length);
  const g = (await localGroups()).find((x) => x.id === id);
  if (!g) return [];
  const [a, b] = await Promise.all([repo.listThreads('important', 'all'), repo.listThreads('promotional', 'all')]);
  return [...a, ...b].filter((t) => matchesGroup(t, g.rules)).sort((x, y) => y.last_date - x.last_date);
}

export async function listThreadsForTab(tab: InboxTab, opts?: { unreadOnly?: boolean }): Promise<ThreadRowV2[]> {
  const f = fn<(tab: InboxTab, opts?: { unreadOnly?: boolean }) => Promise<ThreadRowV2[]>>('listThreadsForTab');
  if (f) return f(tab, opts);
  const rows = await fallbackThreads(tab);
  return opts?.unreadOnly ? rows.filter((t) => t.unread > 0) : rows;
}

export async function listAllThreadsByTab(): Promise<{ byTab: Record<string, ThreadRowV2[]>; groups: MessageGroup[]; tabs: TabInfo[]; spamUnread: number }> {
  const f = fn<() => Promise<{ byTab: Record<string, ThreadRowV2[]>; groups: MessageGroup[]; tabs: TabInfo[]; spamUnread: number }>>('listAllThreadsByTab');
  if (f) return f();
  const [groups, personal, transactions, updates, promotions, spam] = await Promise.all([
    localGroups(),
    fallbackThreads('personal'),
    fallbackThreads('transactions'),
    fallbackThreads('updates'),
    fallbackThreads('promotions'),
    fallbackThreads('spam'),
  ]);
  const byTab: Record<string, ThreadRowV2[]> = { personal, transactions, updates, promotions, spam };
  const tabs: TabInfo[] = BUILTIN_TABS.map((b) => ({ ...b, unread: (byTab[b.tab] ?? []).filter((t) => t.unread > 0).length }));
  for (const g of groups) {
    const rows = await fallbackThreads(`group:${g.id}`);
    byTab[`group:${g.id}`] = rows;
    tabs.push({ tab: `group:${g.id}`, label: g.name, unread: rows.filter((t) => t.unread > 0).length });
  }
  return { byTab, groups, tabs, spamUnread: spam.filter((t) => t.unread > 0).length };
}

export async function listTabs(): Promise<TabInfo[]> {
  const f = fn<() => Promise<TabInfo[]>>('listTabs');
  if (f) return f();
  const groups = await localGroups();
  const tabs: TabInfo[] = [];
  for (const b of BUILTIN_TABS) {
    const rows = await fallbackThreads(b.tab);
    tabs.push({ ...b, unread: rows.filter((t) => t.unread > 0).length });
  }
  for (const g of groups) {
    const rows = await fallbackThreads(`group:${g.id}`);
    tabs.push({ tab: `group:${g.id}`, label: g.name, unread: rows.filter((t) => t.unread > 0).length });
  }
  return tabs;
}

/** Archive is in the swipe contract but has no function yet in every build; hide it until there is one. */
/** Unread spam threads, for the overflow menu. */
export async function spamUnreadCount(): Promise<number> {
  const f = fn<() => Promise<number>>('spamUnreadCount');
  return f ? f() : 0;
}

export async function archiveThread(key: string): Promise<boolean> {
  const f = fn<(key: string) => Promise<void>>('archiveThread') ?? fn<(key: string, v: boolean) => Promise<void>>('setArchived');
  if (!f) return false;
  await (f as (key: string, v?: boolean) => Promise<void>)(key, true);
  return true;
}

export const SWIPE_KEYS = { left: 'ui.swipeLeft', right: 'ui.swipeRight' } as const;
export const SWIPE_DEFAULTS: Record<'left' | 'right', SwipeAction> = { left: 'delete', right: 'read' };

export async function swipePrefs(): Promise<Record<'left' | 'right', SwipeAction>> {
  const [l, r] = await Promise.all([repo.getSetting(SWIPE_KEYS.left), repo.getSetting(SWIPE_KEYS.right)]);
  const ok = (v: string | null): v is SwipeAction => v === 'delete' || v === 'read' || v === 'archive' || v === 'block' || v === 'none';
  return { left: ok(l) ? l : SWIPE_DEFAULTS.left, right: ok(r) ? r : SWIPE_DEFAULTS.right };
}

// ---------- money ----------

/** v1 fallback: the last stated balance, no estimate; spend from this month's ledger. */
async function fallbackBalances(now: number): Promise<AccountBalance[]> {
  const range = monthRange(now, 0);
  const [accounts, ledger] = await Promise.all([repo.listAccounts(), repo.ledgerBetween(range.start, range.end)]);
  const spent = spendByAccount(ledger, range);
  return accounts.map((a) => {
    const card = a.kind === 'credit_card';
    return {
      accountKey: a.key,
      balancePaise: card ? null : a.balance_paise,
      source: !card && a.balance_paise != null ? 'bank' : null,
      anchorAt: card ? a.limit_at : a.balance_at,
      estimated: false,
      stale: false,
      availableLimitPaise: card ? a.avail_limit_paise : undefined,
      outstandingPaise: null,
      spentThisMonthPaise: spent.get(a.key) ?? 0,
    };
  });
}

export async function accountBalances(now = Date.now()): Promise<Map<string, AccountBalance>> {
  const f = fn<(now?: number) => Promise<AccountBalance[]>>('accountBalances');
  const list = f ? await f(now) : await fallbackBalances(now);
  return new Map(list.map((b) => [b.accountKey, b]));
}

export async function setUserBalance(accountKey: string, balancePaise: number): Promise<boolean> {
  const f = fn<(k: string, p: number, at?: number) => Promise<void>>('setUserBalance');
  if (!f) return false;
  await f(accountKey, balancePaise, Date.now());
  return true;
}

export async function clearUserBalance(accountKey: string): Promise<boolean> {
  const f = fn<(k: string) => Promise<void>>('clearUserBalance');
  if (!f) return false;
  await f(accountKey);
  return true;
}

export async function linkCard(cardKey: string, bankKey: string | null): Promise<boolean> {
  const f = fn<(c: string, b: string | null) => Promise<void>>('linkCard');
  if (!f) return false;
  await f(cardKey, bankKey);
  return true;
}

export async function mergeAccounts(sourceKey: string, targetKey: string, displayName?: string | null): Promise<boolean> {
  const f = fn<(s: string, t: string, name?: string | null) => Promise<void>>('mergeAccounts');
  if (!f) return false;
  await f(sourceKey, targetKey, displayName);
  return true;
}

export async function unmergeAccount(sourceKey: string): Promise<boolean> {
  const f = fn<(s: string) => Promise<void>>('unmergeAccount');
  if (!f) return false;
  await f(sourceKey);
  return true;
}

export async function renameAccount(accountKey: string, displayName: string | null): Promise<boolean> {
  const f = fn<(k: string, name: string | null) => Promise<void>>('renameAccount');
  if (!f) return false;
  await f(accountKey, displayName);
  return true;
}

export async function setUserOutstanding(accountKey: string, outstandingPaise: number, at?: number): Promise<boolean> {
  const f = fn<(k: string, paise: number, at?: number) => Promise<void>>('setUserOutstanding');
  if (!f) return false;
  await f(accountKey, outstandingPaise, at);
  return true;
}

export async function clearUserOutstanding(accountKey: string): Promise<void> {
  const f = fn<(k: string) => Promise<void>>('clearUserOutstanding');
  if (f) await f(accountKey);
}

export async function listAccountRules(): Promise<AccountRule[]> {
  const f = fn<() => Promise<AccountRule[]>>('listAccountRules');
  return f ? f() : [];
}

export async function removeAccountRule(id: string): Promise<void> {
  const f = fn<(id: string) => Promise<void>>('removeAccountRule');
  if (f) await f(id);
}

export async function buildParserReport(): Promise<string | null> {
  const f = fn<() => Promise<string>>('buildParserReport');
  return f ? f() : null;
}

/** Writes the masked parser report to a file and opens the share sheet (web: downloads it). */
export async function shareParserReport(): Promise<boolean> {
  const text = await buildParserReport();
  if (text == null) return false;
  const d = new Date();
  const name = `smsai-parser-report-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}.txt`;
  if (Platform.OS === 'web') {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    return true;
  }
  const file = new File(Paths.cache, name);
  if (file.exists) file.delete();
  file.create();
  await file.write(text);
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available on this device');
  await Sharing.shareAsync(file.uri, { mimeType: 'text/plain', dialogTitle: 'Share parser report' });
  return true;
}

/** Transactions with no account (the quiet "Unassigned" row). Falls back to v1's needsReview(). */
export async function unassigned(): Promise<TxnRowV2[]> {
  const f = fn<() => Promise<TxnRowV2[]>>('unassigned') ?? fn<() => Promise<TxnRowV2[]>>('needsReview');
  return f ? f() : [];
}

export async function unassignedCount(): Promise<number> {
  const f = fn<() => Promise<number>>('unassignedCount') ?? fn<() => Promise<number>>('needsReviewCount');
  return f ? f() : 0;
}

// ---------- native: permissions and the default SMS role (modules/sms, Native agent) ----------

export type { DefaultSmsResult, PermissionState, RestrictedSettingsState, RuntimePermissionsResult as PermissionsResult } from '../../modules/sms';

const ALL_GRANTED: RuntimePermissionsResult = { sms: 'granted', contacts: 'granted', phone: 'granted', notifications: 'granted' };

/**
 * Shows the system permission dialogs (only those not decided yet) and reports each group. Outside the
 * Android app there is nothing to ask, so everything counts as granted and the demo runs.
 */
export async function requestRuntimePermissions(): Promise<RuntimePermissionsResult> {
  if (!smsAvailable()) return ALL_GRANTED;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await Sms.requestRuntimePermissions();
    } catch (e) {
      // E_PERMISSIONS_BUSY: a request is already on screen (e.g. the app resumed mid-dialog); wait and retry
      if (String((e as { code?: string })?.code ?? e).includes('E_PERMISSIONS_BUSY')) {
        await new Promise((r) => setTimeout(r, 700));
        continue;
      }
      console.warn('[smsai] requestRuntimePermissions failed', e);
      break;
    }
  }
  const ok = await native.hasPermissions();
  const st = ok ? 'granted' : 'denied';
  return { sms: st, contacts: st, phone: st, notifications: st };
}

export async function restrictedSettingsState(): Promise<RestrictedSettingsState> {
  if (!smsAvailable()) return 'not_applicable';
  try {
    return await Sms.getRestrictedSettingsState();
  } catch {
    return 'unknown';
  }
}

/** Settings > Apps > SMS AI. */
export async function openAppDetails(): Promise<void> {
  try {
    if (smsAvailable()) return await Sms.openAppDetails();
  } catch (e) {
    console.warn('[smsai] openAppDetails failed', e);
  }
  if (Platform.OS !== 'web') await Linking.openSettings();
}

export async function requestDefaultSmsAppDetailed(): Promise<DefaultSmsResult> {
  if (!smsAvailable()) return 'unavailable';
  try {
    return await Sms.requestDefaultSmsAppDetailed();
  } catch (e) {
    // E_NO_ACTIVITY: no screen to show the prompt on; treat as not granted, the user can retry
    console.warn('[smsai] requestDefaultSmsAppDetailed failed', e);
    return 'denied';
  }
}
