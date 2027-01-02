/**
 * Single source of truth for Pawket's Back button behavior (hardware Back, gesture Back, and
 * header Back arrow). Pure decision helpers are exported so unit tests exercise every path.
 */

export const EXIT_CONFIRM_WINDOW_MS = 2000;

export type BackOverlayCloser = () => boolean | void;

const overlayStack: Array<{ id: number; close: BackOverlayCloser }> = [];
let nextOverlayId = 1;

/** Registers a topmost overlay (sheet, menu, dialog, search bar). Returns an unsubscribe function. */
export function registerBackOverlay(close: BackOverlayCloser): () => void {
  const id = nextOverlayId++;
  overlayStack.push({ id, close });
  return () => {
    const idx = overlayStack.findIndex((o) => o.id === id);
    if (idx >= 0) overlayStack.splice(idx, 1);
  };
}

/** Attempts to close the topmost registered overlay. Returns true if one was closed. */
export function closeTopBackOverlay(): boolean {
  for (let i = overlayStack.length - 1; i >= 0; i--) {
    const entry = overlayStack[i];
    const handled = entry.close();
    if (handled !== false) return true;
  }
  return false;
}

export function resetBackOverlaysForTests(): void {
  overlayStack.length = 0;
}

// ---------- Inbox tab back handler (registered by MessagesScreen) ----------

let inboxTabBackHandler: (() => boolean) | null = null;

export function setInboxTabBackHandler(fn: (() => boolean) | null): void {
  inboxTabBackHandler = fn;
}

export function runInboxTabBackHandler(): boolean {
  return inboxTabBackHandler ? inboxTabBackHandler() : false;
}

// ---------- Double-back exit gate ----------

let lastHomeBackAt = 0;

export function handleHomeBack(nowMs: number = Date.now()): 'warn' | 'exit' {
  if (lastHomeBackAt > 0 && nowMs - lastHomeBackAt <= EXIT_CONFIRM_WINDOW_MS) {
    lastHomeBackAt = 0;
    return 'exit';
  }
  lastHomeBackAt = nowMs;
  return 'warn';
}

export function resetHomeBackTimer(): void {
  lastHomeBackAt = 0;
}

// ---------- Pure navigation history decision ----------

export interface BackContext {
  keyboardVisible: boolean;
  hasOverlay: boolean;
  canGoBackInStack: boolean;
  activeTab: string;
  tabHistoryCount: number;
  inboxTab: string;
  inboxHistoryCount: number;
  openedFromNotification?: boolean;
}

export type BackAction =
  | 'dismiss_keyboard'
  | 'close_overlay'
  | 'pop_stack'
  | 'go_home_from_notification'
  | 'pop_tab'
  | 'pop_inbox_tab'
  | 'warn_exit'
  | 'exit';

/**
 * Pure priority resolver for Android Back / gesture Back:
 * 1. Dismiss keyboard
 * 2. Close topmost overlay (sheet, dialog, menu, search)
 * 3. If opened from a notification/link at root of stack -> Home (Messages, Personal)
 * 4. Pop visited stack screen (preserving scroll, month, tab, filters, search)
 * 5. Pop visited bottom tab (backBehavior="history") until Messages
 * 6. Pop visited inbox tab until Personal
 * 7. On Home (Messages, Personal) -> warn first, exit on second press within 2 seconds
 */
export function resolveBackAction(ctx: BackContext, nowMs: number = Date.now()): BackAction {
  if (ctx.keyboardVisible) return 'dismiss_keyboard';
  if (ctx.hasOverlay) return 'close_overlay';
  if (ctx.canGoBackInStack) return 'pop_stack';
  if (ctx.openedFromNotification && ctx.activeTab !== 'Messages') return 'go_home_from_notification';
  if (ctx.activeTab !== 'Messages') {
    return ctx.tabHistoryCount > 1 ? 'pop_tab' : 'go_home_from_notification';
  }
  if (ctx.inboxTab !== 'personal' || ctx.inboxHistoryCount > 1) return 'pop_inbox_tab';
  return handleHomeBack(nowMs) === 'exit' ? 'exit' : 'warn_exit';
}

/** Pushes an inbox tab onto a bounded visited-history stack without consecutive duplicates. */
export function pushInboxTabHistory(history: string[], next: string, maxLen = 12): string[] {
  if (history[history.length - 1] === next) return history;
  if (next === 'personal' && history.length === 0) return ['personal'];
  const out = [...history, next];
  return out.length > maxLen ? out.slice(out.length - maxLen) : out;
}

/** Pops one inbox tab step toward Home ('personal'). Returns next tab and updated history. */
export function popInboxTabHistory(history: string[]): { tab: string; history: string[] } {
  if (history.length <= 1) return { tab: 'personal', history: ['personal'] };
  const nextHist = history.slice(0, -1);
  return { tab: nextHist[nextHist.length - 1] || 'personal', history: nextHist };
}
