import { beforeEach, describe, expect, it } from 'vitest';

import {
  executeRootBack,
  EXIT_CONFIRM_WINDOW_MS,
  EXIT_TOAST_MESSAGE,
  getTabHistory,
  recordTabVisit,
  registerBackOverlay,
  resetBackOverlaysForTests,
  resetHomeBackTimer,
  resetTabHistory,
  type NavStateLike,
  type RootBackAdapter,
} from '../src/ui/backControl';

/** Realistic navigator simulator mirroring RootNavigator (Stack[Tabs(TabNavigator), ...]) */
function createNavSim() {
  const tabs = ['Messages', 'Money', 'Analytics', 'Reminders', 'Budgets'];
  let activeTab = 'Messages';
  let stack: string[] = ['Tabs'];
  let keyboardVisible = false;
  const toasts: string[] = [];
  let exits = 0;

  const getState = (): NavStateLike => ({
    index: stack.length - 1,
    routes: stack.map((name) =>
      name === 'Tabs'
        ? {
            name: 'Tabs',
            state: {
              index: tabs.indexOf(activeTab),
              routes: tabs.map((t) => ({ name: t })),
            },
          }
        : { name },
    ),
  });

  const adapter: RootBackAdapter = {
    getState,
    goBack: () => {
      if (stack.length > 1) stack = stack.slice(0, -1);
    },
    navigateToTab: (t) => {
      activeTab = t;
      recordTabVisit(t);
    },
    isKeyboardVisible: () => keyboardVisible,
    dismissKeyboard: () => {
      keyboardVisible = false;
    },
    showToast: (m) => toasts.push(m),
    exitApp: () => {
      exits += 1;
    },
  };

  return {
    adapter,
    push: (screen: string) => {
      stack = [...stack, screen];
    },
    switchTab: (t: string) => {
      activeTab = t;
      recordTabVisit(t);
    },
    openFromNotification: (screen: string) => {
      // Mirrors App.tsx openLaunchTarget(): resets root onto Tabs/Messages + target screen
      activeTab = 'Messages';
      stack = ['Tabs', screen];
      recordTabVisit('Messages');
    },
    setKeyboard: (v: boolean) => {
      keyboardVisible = v;
    },
    get activeTab() {
      return activeTab;
    },
    get stack() {
      return stack;
    },
    get toasts() {
      return toasts;
    },
    get exits() {
      return exits;
    },
  };
}

beforeEach(() => {
  resetBackOverlaysForTests();
  resetHomeBackTimer();
  resetTabHistory();
});

describe('Back button loop fix & real navigator flows', () => {
  it('Messages -> Analytics -> Messages -> Back NEVER loops back to Analytics and exits on 2nd press', () => {
    const sim = createNavSim();
    sim.switchTab('Analytics');
    expect(getTabHistory()).toEqual(['Messages', 'Analytics']);

    // Returning to Home (Messages) MUST clear back history!
    sim.switchTab('Messages');
    expect(getTabHistory()).toEqual(['Messages']);

    // First Back on Home warns once (does NOT bounce to Analytics)
    expect(executeRootBack(sim.adapter, 1000)).toBe('warn_exit');
    expect(sim.activeTab).toBe('Messages');
    expect(sim.toasts).toEqual([EXIT_TOAST_MESSAGE]);
    expect(sim.exits).toBe(0);

    // Second Back within 2s exits
    expect(executeRootBack(sim.adapter, 2500)).toBe('exit');
    expect(sim.exits).toBe(1);
  });

  it('Home on ANY inbox tab (e.g. Transactions/Updates) warns and exits instead of stepping to Personal', () => {
    const sim = createNavSim();
    // Inbox sub-tab is internal to MessagesScreen; root navigator is on Messages tab.
    sim.switchTab('Messages');
    expect(executeRootBack(sim.adapter, 5000)).toBe('warn_exit');
    expect(sim.toasts[0]).toBe('Press back once more to close the app');
    // Wait > 2s -> starts over (does NOT exit)
    expect(executeRootBack(sim.adapter, 5000 + EXIT_CONFIRM_WINDOW_MS + 100)).toBe('warn_exit');
    expect(sim.exits).toBe(0);
    // Second press within 2s exits
    expect(executeRootBack(sim.adapter, 5000 + EXIT_CONFIRM_WINDOW_MS + 900)).toBe('exit');
    expect(sim.exits).toBe(1);
  });

  it('walks back through every visited bottom tab one step at a time and clears history on Home', () => {
    const sim = createNavSim();
    sim.switchTab('Money');
    sim.switchTab('Analytics');
    sim.switchTab('Reminders');
    sim.switchTab('Budgets');
    expect(getTabHistory()).toEqual(['Messages', 'Money', 'Analytics', 'Reminders', 'Budgets']);

    expect(executeRootBack(sim.adapter, 1000)).toBe('pop_tab');
    expect(sim.activeTab).toBe('Reminders');
    expect(executeRootBack(sim.adapter, 1100)).toBe('pop_tab');
    expect(sim.activeTab).toBe('Analytics');
    expect(executeRootBack(sim.adapter, 1200)).toBe('pop_tab');
    expect(sim.activeTab).toBe('Money');
    expect(executeRootBack(sim.adapter, 1300)).toBe('pop_tab');
    expect(sim.activeTab).toBe('Messages');
    expect(getTabHistory()).toEqual(['Messages']);

    expect(executeRootBack(sim.adapter, 1400)).toBe('warn_exit');
    expect(sim.exits).toBe(0);
    expect(executeRootBack(sim.adapter, 2000)).toBe('exit');
    expect(sim.exits).toBe(1);
  });

  it('handles 3+ stack screens deep, keyboard, overlays, and opening from a notification', () => {
    const sim = createNavSim();
    sim.switchTab('Money');
    sim.push('Statement');
    sim.push('Activity');
    sim.push('Settings');
    sim.setKeyboard(true);
    let closedSheet = false;
    const offSheet = registerBackOverlay(() => {
      closedSheet = true;
    });

    // 1. Keyboard first
    expect(executeRootBack(sim.adapter, 1000)).toBe('dismiss_keyboard');
    expect(sim.stack).toEqual(['Tabs', 'Statement', 'Activity', 'Settings']);
    // 2. Sheet next
    expect(executeRootBack(sim.adapter, 1100)).toBe('close_overlay');
    expect(closedSheet).toBe(true);
    offSheet();
    // 3. Pop stack screens one by one
    expect(executeRootBack(sim.adapter, 1200)).toBe('pop_stack');
    expect(sim.stack).toEqual(['Tabs', 'Statement', 'Activity']);
    expect(executeRootBack(sim.adapter, 1300)).toBe('pop_stack');
    expect(sim.stack).toEqual(['Tabs', 'Statement']);
    expect(executeRootBack(sim.adapter, 1400)).toBe('pop_stack');
    expect(sim.stack).toEqual(['Tabs']);
    expect(sim.activeTab).toBe('Money');
    // 4. Pop tab back to Home
    expect(executeRootBack(sim.adapter, 1500)).toBe('pop_tab');
    expect(sim.activeTab).toBe('Messages');

    // Notification launch -> Back goes to Home, then warns & exits
    sim.openFromNotification('Thread');
    expect(executeRootBack(sim.adapter, 3000)).toBe('pop_stack');
    expect(sim.stack).toEqual(['Tabs']);
    expect(sim.activeTab).toBe('Messages');
    expect(executeRootBack(sim.adapter, 3100)).toBe('warn_exit');
    expect(executeRootBack(sim.adapter, 3500)).toBe('exit');
    expect(sim.exits).toBe(1);
  });
});
