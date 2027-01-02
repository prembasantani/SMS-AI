/**
 * Safe wrapper around the local SMS module. Every call degrades to a no-op / empty result when the native
 * module is absent (web, Expo Go, tests), so screens never crash; callers check `smsAvailable()` to show an
 * "Android only" state.
 */
import { Platform } from 'react-native';

import Sms from '../../modules/sms';
import type { LaunchTarget } from '../../modules/sms';
import type { DeviceSms, SimInfo } from '../../modules/sms/src/types';

export type { DeviceSms, LaunchTarget, SimInfo };

export class AndroidOnlyError extends Error {
  constructor(what: string) {
    super(`${what} is available only in the Android app`);
    this.name = 'AndroidOnlyError';
  }
}

let cachedAvailable: boolean | null = null;

export function smsAvailable(): boolean {
  if (cachedAvailable == null) {
    try {
      cachedAvailable = Platform.OS === 'android' && !!Sms && Sms.isAvailable();
    } catch {
      cachedAvailable = false;
    }
  }
  return cachedAvailable;
}

async function guard<T>(fallback: T, fn: () => Promise<T>): Promise<T> {
  if (!smsAvailable()) return fallback;
  try {
    return await fn();
  } catch (e) {
    console.warn('[pawket] native call failed', e);
    return fallback;
  }
}

export const native = {
  isDefaultSmsApp: () => guard(false, () => Sms.isDefaultSmsApp()),
  requestDefaultSmsApp: () => guard(false, () => Sms.requestDefaultSmsApp()),
  requestPermissions: () => guard(false, () => Sms.requestPermissions()),
  hasPermissions: () => guard(false, () => Sms.hasPermissions()),
  getSims: () => guard<SimInfo[]>([], () => Sms.getSims()),
  lookupContacts: (addresses: string[]) => guard<Record<string, string>>({}, () => Sms.lookupContacts(addresses)),
  setBlockedSenders: (addresses: string[]) => guard<void>(undefined, () => Sms.setBlockedSenders(addresses)),
  setMutedSenders: (addresses: string[]) => guard<void>(undefined, () => Sms.setMutedSenders(addresses)),
  markMessageUnread: (messageId: string) => guard<void>(undefined, () => Sms.markMessageUnread(messageId)),
  markThreadRead: (threadId: string) => guard<void>(undefined, () => Sms.markThreadRead(threadId)),
  scheduleNotification: (id: string, at: number, title: string, body: string) =>
    guard<void>(undefined, () => Sms.scheduleNotification(id, at, title, body)),
  cancelNotification: (id: string) => guard<void>(undefined, () => Sms.cancelNotification(id)),

  /** Throws on failure: the caller must tell the user. */
  getMessages(options: { sinceDate: number; beforeDate: number; limit: number }): Promise<DeviceSms[]> {
    if (!smsAvailable()) return Promise.resolve([]);
    return Sms.getMessages(options);
  },
  /** Throws on failure or when unavailable. */
  async sendSms(address: string, body: string, subId: number) {
    if (!smsAvailable()) throw new AndroidOnlyError('Sending SMS');
    return Sms.sendSms(address, body, subId);
  },
  listContacts: () => guard<Array<{ name: string; number: string }>>([], () => Sms.listContacts()),
  /** Safely retries a failed or pending outgoing SMS row (reuses the same system row). */
  async retrySms(messageId: string, subId = -1): Promise<boolean> {
    if (!smsAvailable()) throw new AndroidOnlyError('Retrying SMS');
    if (typeof Sms.retrySms !== 'function') throw new Error('Retry is not available in this build');
    return Sms.retrySms(messageId, subId);
  },
  /** Throws when unavailable. Returns the number deleted from the system store. */
  async deleteMessages(ids: string[]): Promise<number> {
    if (!smsAvailable()) throw new AndroidOnlyError('Deleting SMS');
    return Sms.deleteMessages(ids);
  },
  openDefaultAppsSettings: () => guard<void>(undefined, () => Sms.openDefaultAppsSettings()),
  hasLaunchTarget(): boolean {
    if (!smsAvailable()) return false;
    try {
      return typeof Sms.hasLaunchTarget === 'function' ? Sms.hasLaunchTarget() : false;
    } catch {
      return false;
    }
  },
  consumeLaunchTarget(): LaunchTarget | null {
    if (!smsAvailable()) return null;
    try {
      return Sms.consumeLaunchTarget();
    } catch {
      return null;
    }
  },
  onSmsReceived: (listener: () => void) => listen(() => Sms.onSmsReceived(listener)),
  onLaunchTarget: (listener: () => void) => listen(() => Sms.onLaunchTarget(listener)),
  /** Native-side changes (send status, OTP Copy/Delete from the notification, mark read). */
  onMessagesChanged: (listener: () => void) => listen(() => Sms.onMessagesChanged(listener)),
};

function listen(fn: () => () => void): () => void {
  if (!smsAvailable()) return () => undefined;
  try {
    return fn();
  } catch {
    return () => undefined;
  }
}
