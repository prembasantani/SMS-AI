/**
 * Pure presentation helpers for outgoing SMS status, waiting-for-network timeout, and callback
 * diagnostics shown in chat bubbles and the Message details sheet.
 */

export const PENDING_TIMEOUT_MS = 2 * 60_000;

export interface DeliveryDiag {
  messageId?: number;
  subId?: number;
  attempt?: number;
  totalParts?: number;
  startedAt?: number;
  sentResultCode?: number;
  sentErrorCode?: number;
  sentReason?: string;
  sentAt?: number;
  deliveryResultCode?: number;
  reportFormat?: string;
  rawStatus?: number;
  isStatusReport?: boolean;
  pduPresent?: boolean;
  verified?: boolean;
  deliveryCallbackAt?: number;
  deliveredAt?: number;
}

export function parseDeliveryDiag(raw: string | null | undefined): DeliveryDiag | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as DeliveryDiag) : null;
  } catch {
    return null;
  }
}

export interface MessageStatusInput {
  isMine: boolean;
  box: string;
  date: number;
  delivery_status: string | null;
  delivery_time?: number | null;
  delivery_diag?: string | null;
}

export type MessageStatusKind = 'received' | 'sending' | 'waiting' | 'sent' | 'delivered' | 'failed';

export interface MessageStatusView {
  kind: MessageStatusKind;
  /** Label shown on the chat bubble and in Message details. */
  label: string;
  /** Optional short failure reason from carrier/Android. */
  reason: string | null;
  /** Compact bubble text combining label and reason when failed. */
  bubbleText: string | null;
  icon: 'alert-circle-outline' | 'time-outline' | 'checkmark-done' | 'checkmark' | null;
  canRetry: boolean;
  isPending: boolean;
}

export function messageStatusView(m: MessageStatusInput, nowMs: number = Date.now()): MessageStatusView {
  if (!m.isMine) {
    return { kind: 'received', label: 'Received', reason: null, bubbleText: null, icon: null, canRetry: false, isPending: false };
  }
  const diag = parseDeliveryDiag(m.delivery_diag);
  if (m.box === 'failed') {
    const reason = diag?.sentReason && diag.sentReason !== 'OK' ? diag.sentReason : null;
    return {
      kind: 'failed',
      label: 'Not sent',
      reason,
      bubbleText: reason ? `Not sent · ${reason}` : 'Not sent',
      icon: 'alert-circle-outline',
      canRetry: true,
      isPending: false,
    };
  }
  if (m.box === 'outbox' || m.box === 'queued') {
    const waiting = nowMs - m.date >= PENDING_TIMEOUT_MS;
    const label = waiting ? 'Waiting for network' : 'Sending…';
    return {
      kind: waiting ? 'waiting' : 'sending',
      label,
      reason: null,
      bubbleText: label,
      icon: 'time-outline',
      canRetry: true,
      isPending: true,
    };
  }
  if (m.delivery_status === 'delivered') {
    return {
      kind: 'delivered',
      label: 'Delivered to phone',
      reason: null,
      bubbleText: 'Delivered to phone',
      icon: 'checkmark-done',
      canRetry: false,
      isPending: false,
    };
  }
  return {
    kind: 'sent',
    label: 'Sent',
    reason: null,
    bubbleText: 'Sent',
    icon: 'checkmark',
    canRetry: false,
    isPending: false,
  };
}

/** Formats a date/time stamp for Message details (e.g. "2 Jan 2027, 7:45 PM"). */
export function formatDateTime(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms) || ms <= 0) return 'Not available';
  const d = new Date(ms);
  const datePart = d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  const timePart = d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true });
  return `${datePart}, ${timePart}`;
}
