import { beforeEach, describe, expect, it } from 'vitest';

import {
  closeTopBackOverlay,
  EXIT_CONFIRM_WINDOW_MS,
  handleHomeBack,
  popInboxTabHistory,
  pushInboxTabHistory,
  registerBackOverlay,
  resetBackOverlaysForTests,
  resetHomeBackTimer,
  resolveBackAction,
} from '../src/ui/backControl';

beforeEach(() => {
  resetBackOverlaysForTests();
  resetHomeBackTimer();
});

describe('unified back button controller', () => {
  it('closes keyboard first, then topmost overlay, then pops stack', () => {
    expect(
      resolveBackAction({
        keyboardVisible: true,
        hasOverlay: true,
        canGoBackInStack: true,
        activeTab: 'Money',
        tabHistoryCount: 2,
        inboxTab: 'transactions',
        inboxHistoryCount: 2,
      }),
    ).toBe('dismiss_keyboard');

    expect(
      resolveBackAction({
        keyboardVisible: false,
        hasOverlay: true,
        canGoBackInStack: true,
        activeTab: 'Money',
        tabHistoryCount: 2,
        inboxTab: 'transactions',
        inboxHistoryCount: 2,
      }),
    ).toBe('close_overlay');

    expect(
      resolveBackAction({
        keyboardVisible: false,
        hasOverlay: false,
        canGoBackInStack: true,
        activeTab: 'Money',
        tabHistoryCount: 2,
        inboxTab: 'transactions',
        inboxHistoryCount: 2,
      }),
    ).toBe('pop_stack');
  });

  it('closes registered overlays in LIFO order (dialog on top of sheet on top of menu)', () => {
    const closed: string[] = [];
    const offMenu = registerBackOverlay(() => {
      closed.push('menu');
    });
    const offSheet = registerBackOverlay(() => {
      closed.push('sheet');
    });
    expect(closeTopBackOverlay()).toBe(true);
    expect(closed).toEqual(['sheet']);
    offSheet();
    expect(closeTopBackOverlay()).toBe(true);
    expect(closed).toEqual(['sheet', 'menu']);
    offMenu();
    expect(closeTopBackOverlay()).toBe(false);
  });

  it('walks back through visited bottom tabs and inbox tabs before reaching Home', () => {
    expect(
      resolveBackAction({
        keyboardVisible: false,
        hasOverlay: false,
        canGoBackInStack: false,
        activeTab: 'Budgets',
        tabHistoryCount: 3,
        inboxTab: 'personal',
        inboxHistoryCount: 1,
      }),
    ).toBe('pop_tab');

    expect(
      resolveBackAction({
        keyboardVisible: false,
        hasOverlay: false,
        canGoBackInStack: false,
        activeTab: 'Analytics',
        tabHistoryCount: 1,
        inboxTab: 'personal',
        inboxHistoryCount: 1,
        openedFromNotification: true,
      }),
    ).toBe('go_home_from_notification');

    expect(
      resolveBackAction({
        keyboardVisible: false,
        hasOverlay: false,
        canGoBackInStack: false,
        activeTab: 'Messages',
        tabHistoryCount: 1,
        inboxTab: 'updates',
        inboxHistoryCount: 3,
      }),
    ).toBe('pop_inbox_tab');
  });

  it('tracks visited inbox tab history step by step back to Personal', () => {
    let h = ['personal'];
    h = pushInboxTabHistory(h, 'transactions');
    h = pushInboxTabHistory(h, 'transactions'); // no consecutive duplicate
    h = pushInboxTabHistory(h, 'updates');
    h = pushInboxTabHistory(h, 'promotions');
    expect(h).toEqual(['personal', 'transactions', 'updates', 'promotions']);

    let p = popInboxTabHistory(h);
    expect(p.tab).toBe('updates');
    p = popInboxTabHistory(p.history);
    expect(p.tab).toBe('transactions');
    p = popInboxTabHistory(p.history);
    expect(p.tab).toBe('personal');
    expect(p.history).toEqual(['personal']);
  });

  it('warns once on Home and exits only on second Back within 2 seconds', () => {
    const t0 = 1_000_000;
    const homeCtx = {
      keyboardVisible: false,
      hasOverlay: false,
      canGoBackInStack: false,
      activeTab: 'Messages',
      tabHistoryCount: 1,
      inboxTab: 'personal',
      inboxHistoryCount: 1,
    };
    expect(resolveBackAction(homeCtx, t0)).toBe('warn_exit');
    // Second press within 2 seconds exits
    expect(resolveBackAction(homeCtx, t0 + 1500)).toBe('exit');
    // After exit resets, warns again
    expect(resolveBackAction(homeCtx, t0 + 1600)).toBe('warn_exit');
    // After > 2 seconds, resets and warns again instead of exiting
    expect(handleHomeBack(t0 + 1600 + EXIT_CONFIRM_WINDOW_MS + 100)).toBe('warn');
  });
});
