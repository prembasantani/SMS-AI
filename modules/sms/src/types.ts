/** Contract for the local Expo module (modules/sms). JS entry: modules/sms/index.ts */

export type DeliveryStatus = 'none' | 'pending' | 'delivered' | 'failed';

export interface DeviceSms {
  id: string;
  threadId: string;
  address: string;
  body: string;
  date: number;
  read: boolean;
  type: 'inbox' | 'sent' | 'outbox' | 'failed' | 'draft';
  subId: number; // -1 if unknown
  deliveryStatus?: DeliveryStatus;
  /** Epoch millis when a verified carrier status report confirmed delivery to phone. */
  deliveryTime?: number | null;
  /** JSON/compact callback diagnostic recorded per send/delivery attempt. */
  deliveryDiag?: string | null;
}

export interface SimInfo {
  subId: number;
  slot: number;
  label: string;
  /** True when this subscription is the phone's default SMS SIM. */
  isDefaultSms?: boolean;
  /** True when this subscription is the phone's mobile data SIM. */
  isDefaultData?: boolean;
}

/** Runtime permission groups asked for together by requestRuntimePermissions(). */
export type PermissionGroup = 'sms' | 'contacts' | 'phone' | 'notifications';

/**
 * 'granted'; 'denied' = can be asked again; 'blocked' = Android will not show the dialog again
 * ("Don't allow" twice / don't ask again) or the system restricts it (Android 15+ restricted
 * settings for SMS). For 'blocked', send the user to openAppDetails().
 */
export type PermissionState = 'granted' | 'denied' | 'blocked';

export type RuntimePermissionsResult = Record<PermissionGroup, PermissionState>;

/**
 * Result of requestDefaultSmsAppDetailed():
 * - 'granted': this app is now the default SMS app
 * - 'denied': the user declined, or Android no longer shows the prompt (offer openDefaultAppsSettings())
 * - 'unavailable': this device cannot have a default SMS app (no telephony), or not Android
 */
export type DefaultSmsResult = 'granted' | 'denied' | 'unavailable';

export interface Contact {
  name: string;
  number: string;
}

/** The row the system store created for a sent message. */
export interface SentRow {
  id: string;
  threadId: string;
  address: string;
  date: number;
  subId: number;
  /** Exact native failure diagnostic when the SMS was sent but the phone store did not save or read it back. */
  saveError?: string;
}

export interface SmsModule {
  listContacts(): Promise<Contact[]>;
  isAvailable(): boolean;
  isDefaultSmsApp(): Promise<boolean>;
  /** Older form of requestDefaultSmsAppDetailed(): true only when granted. */
  requestDefaultSmsApp(): Promise<boolean>;
  /** Shows the system "Set as default SMS app" prompt and explains a refusal. */
  requestDefaultSmsAppDetailed(): Promise<DefaultSmsResult>;
  /** READ/RECEIVE/SEND SMS, contacts, phone state, notifications */
  requestPermissions(): Promise<boolean>;
  hasPermissions(): Promise<boolean>;
  /**
   * One system dialog batch: SMS (read/receive/send SMS, receive MMS), contacts, phone state and,
   * on Android 13+, notifications. Never rejects for a denial; rejects only if another permission
   * request is already running (code E_PERMISSIONS_BUSY).
   */
  requestRuntimePermissions(): Promise<RuntimePermissionsResult>;
  /** Opens Settings > Apps > this app (App info: Permissions, and ⋮ > Allow restricted settings). */
  openAppDetails(): Promise<void>;
  /** newest first; sinceDate exclusive (0 = all); paginate with beforeDate (0 = none) */
  getMessages(options: { sinceDate: number; beforeDate: number; limit: number }): Promise<DeviceSms[]>;
  sendSms(address: string, body: string, subId: number): Promise<SentRow | null>;
  /** Safely retries a failed or pending outgoing SMS row (reuses the same row, no duplicates). */
  retrySms?(messageId: string, subId?: number): Promise<boolean>;
  markThreadRead(threadId: string): Promise<void>;
  /** only works while default app; returns count deleted */
  deleteMessages(ids: string[]): Promise<number>;
  getSims(): Promise<SimInfo[]>;
  lookupContacts(addresses: string[]): Promise<Record<string, string>>;
  /** Addresses whose incoming messages are stored but do not notify. Persisted natively. */
  setMutedSenders(addresses: string[]): Promise<void>;
  markMessageUnread(messageId: string): Promise<void>;
  setBlockedSenders(addresses: string[]): Promise<void>;
  /** Local notification at a time (reminders, budget alerts). atMillis <= now fires immediately. */
  scheduleNotification(id: string, atMillis: number, title: string, body: string): Promise<void>;
  cancelNotification(id: string): Promise<void>;
  /** Fired while JS is alive when a new SMS is stored. Returns unsubscribe. */
  onSmsReceived(listener: () => void): () => void;
}

/* modules/sms/index.ts must `export default` an SmsModule and re-export these types.
 * When the native module is absent, isAvailable() is false and reads return empty. */
