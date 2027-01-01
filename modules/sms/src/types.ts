/** Contract for the local Expo module (modules/sms). JS entry: modules/sms/index.ts */

export interface DeviceSms {
  id: string;
  threadId: string;
  address: string;
  body: string;
  date: number;
  read: boolean;
  type: 'inbox' | 'sent' | 'outbox' | 'failed' | 'draft';
  subId: number; // -1 if unknown
}

export interface SimInfo {
  subId: number;
  slot: number;
  label: string;
}

export interface SmsModule {
  isAvailable(): boolean;
  isDefaultSmsApp(): Promise<boolean>;
  requestDefaultSmsApp(): Promise<boolean>;
  /** READ/RECEIVE/SEND SMS, contacts, phone state, notifications */
  requestPermissions(): Promise<boolean>;
  hasPermissions(): Promise<boolean>;
  /** newest first; sinceDate exclusive (0 = all); paginate with beforeDate (0 = none) */
  getMessages(options: { sinceDate: number; beforeDate: number; limit: number }): Promise<DeviceSms[]>;
  sendSms(address: string, body: string, subId: number): Promise<void>;
  markThreadRead(threadId: string): Promise<void>;
  /** only works while default app; returns count deleted */
  deleteMessages(ids: string[]): Promise<number>;
  getSims(): Promise<SimInfo[]>;
  lookupContacts(addresses: string[]): Promise<Record<string, string>>;
  /** Addresses whose incoming messages are stored but do not notify. Persisted natively. */
  setBlockedSenders(addresses: string[]): Promise<void>;
  /** Local notification at a time (reminders, budget alerts). atMillis <= now fires immediately. */
  scheduleNotification(id: string, atMillis: number, title: string, body: string): Promise<void>;
  cancelNotification(id: string): Promise<void>;
  /** Fired while JS is alive when a new SMS is stored. Returns unsubscribe. */
  onSmsReceived(listener: () => void): () => void;
}

/* modules/sms/index.ts must `export default` an SmsModule and re-export these types.
 * When the native module is absent, isAvailable() is false and reads return empty. */
