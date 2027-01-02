import { beforeEach, describe, expect, it } from 'vitest';

import {
  consumePendingBackExit,
  handleAppStateTransition,
  isBackExitPending,
  markBackExit,
  resetStartupSplashForTests,
  shouldShowSplashOnBoot,
} from '../src/ui/startupSplash';

describe('startup splash lifecycle', () => {
  beforeEach(() => {
    resetStartupSplashForTests();
  });

  it('plays on fresh boot unless opened from a notification or sms link', () => {
    expect(shouldShowSplashOnBoot({ hasLaunchTarget: false })).toBe(true);
    expect(shouldShowSplashOnBoot({ hasLaunchTarget: true })).toBe(false);
    // Fresh boot clears any stale Back exit flag.
    markBackExit();
    expect(shouldShowSplashOnBoot({ hasLaunchTarget: true })).toBe(false);
    expect(isBackExitPending()).toBe(false);
  });

  it('replays once when reopening after a Back exit, even with the process alive', () => {
    markBackExit();
    expect(isBackExitPending()).toBe(true);

    // Going to background does not trigger or clear it.
    expect(handleAppStateTransition('active', 'background', { hasLaunchTarget: false })).toBe('none');
    expect(isBackExitPending()).toBe(true);

    // Reopening from background replays once and clears the flag.
    expect(handleAppStateTransition('background', 'active', { hasLaunchTarget: false })).toBe('replay');
    expect(isBackExitPending()).toBe(false);

    // Subsequent app switch and return does NOT replay.
    expect(handleAppStateTransition('active', 'background', { hasLaunchTarget: false })).toBe('none');
    expect(handleAppStateTransition('background', 'active', { hasLaunchTarget: false })).toBe('none');
  });

  it('never plays on app switch, lock/unlock, system dialog, file picker or Settings return', () => {
    expect(handleAppStateTransition('active', 'inactive', { hasLaunchTarget: false })).toBe('none');
    expect(handleAppStateTransition('inactive', 'active', { hasLaunchTarget: false })).toBe('none');
    expect(handleAppStateTransition('active', 'background', { hasLaunchTarget: false })).toBe('none');
    expect(handleAppStateTransition('background', 'active', { hasLaunchTarget: false })).toBe('none');
  });

  it('skips animation and clears pending Back exit when opened from a notification or link', () => {
    markBackExit();
    expect(handleAppStateTransition('background', 'active', { hasLaunchTarget: true })).toBe('none');
    expect(isBackExitPending()).toBe(false);
    // Next plain resume also stays calm (no stale replay).
    expect(handleAppStateTransition('background', 'active', { hasLaunchTarget: false })).toBe('none');
  });

  it('does not replay on a brief inactive flicker even if Back exit was marked', () => {
    markBackExit();
    expect(handleAppStateTransition('inactive', 'active', { hasLaunchTarget: false })).toBe('none');
    expect(consumePendingBackExit()).toBe(true);
    expect(consumePendingBackExit()).toBe(false);
  });
});
