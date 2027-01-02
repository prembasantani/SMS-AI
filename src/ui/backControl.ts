/**
 * Single source of truth for Pawket's Back button behavior (hardware Back, gesture Back, and
 * header Back arrow).
 *
 * Rules:
 * 1. Close what is on top first: keyboard -> topmost overlay (sheet, menu, dialog, search).
 * 2. If a stack screen is open (stackState.index > 0), pop one stack screen.
 * 3. Home is the Messages bottom tab with no stack screen open, on ANY inbox tab.
 * 4. Once Home is reached, clear bottom-tab history so Back NEVER leaves Home for an earlier tab.
 * 5. Outside Home on a bottom tab, walk back through visited tab history one step at a time.
 * 6. On Home, first Back shows "Press back once more to close the app"; a second within 2s exits.
 */

export const EXIT_CONFIRM_WINDOW_MS = 2000;
export const EXIT_TOAST_MESSAGE = 'Press back once more to close the app';
export const HOME_TAB = 'Messages';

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

// ---------- Explicit bottom-tab visited history (replaces RN backBehavior="history") ----------

let tabHistory: string[] = [HOME_TAB];

export function getTabHistory(): readonly string[] {
  return tabHistory;
}

/** Updates visited tab history whenever the active bottom tab changes. Reaching Home clears history. */
export function recordTabVisit(tabName: string, maxLen = 16): string[] {
  if (!tabName || tabName === HOME_TAB) {
    tabHistory = [HOME_TAB];
    resetHomeBackTimer();
    return tabHistory;
  }
  if (tabHistory[tabHistory.length - 1] === tabName) return tabHistory;
  // Remove an earlier duplicate so popping never bounces back and forth across the same tab.
  const withoutDup = tabHistory.filter((t) => t !== tabName);
  const next = [...withoutDup, tabName];
  tabHistory = next.length > maxLen ? next.slice(next.length - maxLen) : next;
  return tabHistory;
}

/** Pops one step back from the current bottom tab. Always lands on Home when history runs dry. */
export function popTabVisit(): string {
  if (tabHistory.length <= 1) {
    tabHistory = [HOME_TAB];
    return HOME_TAB;
  }
  tabHistory = tabHistory.slice(0, -1);
  const target = tabHistory[tabHistory.length - 1] || HOME_TAB;
  if (target === HOME_TAB) tabHistory = [HOME_TAB];
  return target;
}

export function resetTabHistory(): void {
  tabHistory = [HOME_TAB];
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

// ---------- Root navigator back execution (used directly by GlobalBackHandler & tests) ----------

export interface NavStateLike {
  index?: number;
  routes?: Array<{ name: string; state?: NavStateLike }>;
}

export interface RootBackAdapter {
  getState: () => NavStateLike | undefined;
  goBack: () => void;
  navigateToTab: (tabName: string) => void;
  isKeyboardVisible: () => boolean;
  dismissKeyboard: () => void;
  showToast: (msg: string) => void;
  exitApp: () => void;
}

export type BackOutcome =
  | 'dismiss_keyboard'
  | 'close_overlay'
  | 'pop_stack'
  | 'pop_tab'
  | 'warn_exit'
  | 'exit';

/** Reads the active bottom-tab name from a root stack state object. */
export function getActiveTabName(rootState: NavStateLike | undefined): string {
  const top = rootState?.routes?.[rootState.index ?? 0];
  if (!top || top.name !== 'Tabs') return HOME_TAB;
  const tabState = top.state;
  return tabState?.routes?.[tabState.index ?? 0]?.name ?? HOME_TAB;
}

/**
 * Handles one hardware/gesture Back press on the root navigator.
 * Checks `rootState.index > 0` directly instead of `nav.canGoBack()` so tab history can never trap
 * the user in a loop on Home.
 */
export function executeRootBack(adapter: RootBackAdapter, nowMs: number = Date.now()): BackOutcome {
  if (adapter.isKeyboardVisible()) {
    adapter.dismissKeyboard();
    return 'dismiss_keyboard';
  }
  if (closeTopBackOverlay()) return 'close_overlay';

  const rootState = adapter.getState();
  const stackIndex = rootState?.index ?? 0;
  if (stackIndex > 0) {
    adapter.goBack();
    return 'pop_stack';
  }

  const activeTab = getActiveTabName(rootState);
  if (activeTab !== HOME_TAB) {
    const target = popTabVisit();
    adapter.navigateToTab(target);
    return 'pop_tab';
  }

  // Already on Home (Messages bottom tab, ANY inbox tab, no stack screen open): keep history clear.
  if (tabHistory.length > 1 || tabHistory[0] !== HOME_TAB) tabHistory = [HOME_TAB];

  if (handleHomeBack(nowMs) === 'exit') {
    adapter.exitApp();
    return 'exit';
  }
  adapter.showToast(EXIT_TOAST_MESSAGE);
  return 'warn_exit';
}
