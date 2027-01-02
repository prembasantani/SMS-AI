/**
 * Pure state machine deciding when the startup animal splash animation plays.
 *
 * Rules:
 * - Plays on fresh boot (including after removal from recents) unless opened from a notification/link.
 * - Plays on reopen after a real Back exit ("press once more to close"), even if Android kept the
 *   JS process alive.
 * - Does NOT play after app switch, screen lock/unlock, system dialog, file picker, or Settings.
 * - Opening from a notification or external link always skips the animation and clears pending exit.
 */

export type AppStateValue = 'active' | 'background' | 'inactive' | 'unknown' | 'extension';

let exitedByBack = false;

export function markBackExit(): void {
  exitedByBack = true;
}

export function isBackExitPending(): boolean {
  return exitedByBack;
}

export function consumePendingBackExit(): boolean {
  const was = exitedByBack;
  exitedByBack = false;
  return was;
}

export function shouldShowSplashOnBoot(opts: { hasLaunchTarget: boolean }): boolean {
  // Always clear any stale exit marker on a fresh boot decision.
  exitedByBack = false;
  return !opts.hasLaunchTarget;
}

export function handleAppStateTransition(
  prevState: AppStateValue,
  nextState: AppStateValue,
  opts: { hasLaunchTarget: boolean },
): 'replay' | 'none' {
  if (nextState !== 'active' || prevState === 'active') return 'none';
  if (opts.hasLaunchTarget) {
    exitedByBack = false;
    return 'none';
  }
  // Only a return from true background after an explicit Back exit replays the startup animation.
  if (prevState === 'background' && exitedByBack) {
    exitedByBack = false;
    return 'replay';
  }
  return 'none';
}

export function resetStartupSplashForTests(): void {
  exitedByBack = false;
}
