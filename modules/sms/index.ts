/**
 * Pawket SMS module. Android: native Kotlin module "PawketSms". Web / iOS / Expo Go / tests: a
 * stub where isAvailable() is false, reads return empty and writes are no-ops. Nothing here
 * throws at import time.
 */
import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

import type {
  Contact,
  DefaultSmsResult,
  DeviceSms,
  RuntimePermissionsResult,
  SentRow,
  SimInfo,
  SmsModule,
} from './src/types';

export * from './src/types';

/** Where the app should open: from another app's "send SMS", a share, or our notification tap. */
export interface LaunchTarget {
  addresses: string[];
  /** Draft text to pre-fill. Never send it without the user pressing Send. */
  body: string | null;
  threadId: string | null;
}

/** Android-only additions beyond the SmsModule contract. Safe no-ops elsewhere. */
export interface SmsModuleExtras {
  /** Returns and clears the pending launch target. Call on startup and on onLaunchTarget. */
  hasLaunchTarget(): boolean;
  consumeLaunchTarget(): LaunchTarget | null;
  /** Fired when a launch target is waiting (app already running). Returns unsubscribe. */
  onLaunchTarget(listener: () => void): () => void;
  /** Fired on native-side changes: send status, OTP Copy/Delete, Mark read. Returns unsubscribe. */
  onMessagesChanged(listener: () => void): () => void;
  /** Opens system Default apps settings (use when the role prompt no longer appears). */
  openDefaultAppsSettings(): Promise<void>;
}

type Subscription = { remove(): void };

interface NativePawketSms {
  isDefaultSmsApp(): Promise<boolean>;
  requestDefaultSmsApp(): Promise<boolean>;
  requestDefaultSmsAppDetailed(): Promise<DefaultSmsResult>;
  openDefaultAppsSettings(): Promise<void>;
  openAppDetails(): Promise<void>;
  requestPermissions(): Promise<boolean>;
  requestRuntimePermissions(): Promise<RuntimePermissionsResult>;
  hasPermissions(): Promise<boolean>;
  getMessages(options: { sinceDate: number; beforeDate: number; limit: number }): Promise<DeviceSms[]>;
  sendSms(address: string, body: string, subId: number): Promise<SentRow | null>;
  listContacts(): Promise<Contact[]>;
  retrySms(messageId: string, subId: number): Promise<boolean>;
  markThreadRead(threadId: string): Promise<void>;
  deleteMessages(ids: string[]): Promise<number>;
  getSims(): Promise<SimInfo[]>;
  lookupContacts(addresses: string[]): Promise<Record<string, string>>;
  setBlockedSenders(addresses: string[]): Promise<void>;
  setMutedSenders(addresses: string[]): Promise<void>;
  markMessageUnread(messageId: string): Promise<void>;
  scheduleNotification(id: string, atMillis: number, title: string, body: string): Promise<void>;
  cancelNotification(id: string): Promise<void>;
  hasLaunchTarget(): boolean;
  consumeLaunchTarget(): LaunchTarget | null;
  addListener(event: string, listener: (payload: unknown) => void): Subscription;
}

function loadNative(): NativePawketSms | null {
  if (Platform.OS !== 'android') return null;
  try {
    return requireOptionalNativeModule<NativePawketSms>('PawketSms');
  } catch {
    return null;
  }
}

const native = loadNative();

const noop = () => {};

/** Web / iOS / tests: nothing is granted, and the dialogs cannot be shown. */
const NO_PERMISSIONS: RuntimePermissionsResult = {
  sms: 'denied',
  contacts: 'denied',
  phone: 'denied',
  notifications: 'denied',
};

function subscribe(event: string, listener: () => void): () => void {
  if (!native) return noop;
  const sub = native.addListener(event, () => listener());
  return () => sub.remove();
}

const Sms: SmsModule & SmsModuleExtras = {
  isAvailable: () => native != null,

  isDefaultSmsApp: async () => (native ? native.isDefaultSmsApp() : false),
  requestDefaultSmsApp: async () => (native ? native.requestDefaultSmsApp() : false),
  requestDefaultSmsAppDetailed: async () => (native ? native.requestDefaultSmsAppDetailed() : 'unavailable'),
  requestPermissions: async () => (native ? native.requestPermissions() : false),
  requestRuntimePermissions: async () => (native ? native.requestRuntimePermissions() : { ...NO_PERMISSIONS }),
  hasPermissions: async () => (native ? native.hasPermissions() : false),
  openAppDetails: async () => {
    if (native) await native.openAppDetails();
  },

  getMessages: async (options) => {
    if (!native) return [];
    return native.getMessages({
      sinceDate: Math.max(0, Math.floor(options.sinceDate || 0)),
      beforeDate: Math.max(0, Math.floor(options.beforeDate || 0)),
      limit: Math.max(1, Math.floor(options.limit || 500)),
    });
  },

  sendSms: async (address, body, subId) => {
    if (!native) throw new Error('SMS is not available on this platform');
    return native.sendSms(address, body, Number.isInteger(subId) ? subId : -1);
  },
  listContacts: async () => (native ? native.listContacts() : []),
  retrySms: async (messageId, subId = -1) => {
    if (!native) throw new Error('SMS is not available on this platform');
    return native.retrySms(String(messageId), Number.isInteger(subId) ? subId : -1);
  },

  markThreadRead: async (threadId) => {
    if (native) await native.markThreadRead(String(threadId));
  },
  deleteMessages: async (ids) => (native && ids.length ? native.deleteMessages(ids.map(String)) : 0),
  getSims: async () => (native ? native.getSims() : []),
  lookupContacts: async (addresses) => (native && addresses.length ? native.lookupContacts(addresses) : {}),
  setBlockedSenders: async (addresses) => {
    if (native) await native.setBlockedSenders(addresses);
  },
  setMutedSenders: async (addresses) => {
    if (native) await native.setMutedSenders(addresses);
  },
  markMessageUnread: async (messageId) => {
    if (native) await native.markMessageUnread(String(messageId));
  },
  scheduleNotification: async (id, atMillis, title, body) => {
    if (native) await native.scheduleNotification(id, Math.floor(atMillis), title, body);
  },
  cancelNotification: async (id) => {
    if (native) await native.cancelNotification(id);
  },

  onSmsReceived: (listener) => subscribe('onSmsReceived', listener),

  hasLaunchTarget: () => (native ? native.hasLaunchTarget() : false),
  consumeLaunchTarget: () => (native ? native.consumeLaunchTarget() : null),
  onLaunchTarget: (listener) => subscribe('onLaunchTarget', listener),
  onMessagesChanged: (listener) => subscribe('onMessagesChanged', listener),
  openDefaultAppsSettings: async () => {
    if (native) await native.openDefaultAppsSettings();
  },
};

export default Sms;
