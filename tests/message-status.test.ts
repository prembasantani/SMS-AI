import { describe, expect, it } from 'vitest';

import { formatDateTime, messageStatusView, parseDeliveryDiag, PENDING_TIMEOUT_MS } from '../src/ui/messageStatus';

describe('message status presentation', () => {
  const base = 1_798_890_000_000;

  it('shows Sending… under 2 minutes and Waiting for network at/over 2 minutes', () => {
    const young = messageStatusView({ isMine: true, box: 'outbox', date: base, delivery_status: 'pending' }, base + 60_000);
    expect(young.label).toBe('Sending…');
    expect(young.canRetry).toBe(true);
    expect(young.isPending).toBe(true);

    const old = messageStatusView(
      { isMine: true, box: 'outbox', date: base, delivery_status: 'pending' },
      base + PENDING_TIMEOUT_MS,
    );
    expect(old.label).toBe('Waiting for network');
    expect(old.canRetry).toBe(true);
    expect(old.isPending).toBe(true);
  });

  it('shows "Delivered to phone" only when delivery_status is delivered', () => {
    const sent = messageStatusView({ isMine: true, box: 'sent', date: base, delivery_status: 'pending' }, base + 5_000);
    expect(sent.label).toBe('Sent');
    expect(sent.canRetry).toBe(false);

    const sentUnknown = messageStatusView({ isMine: true, box: 'sent', date: base, delivery_status: null }, base + 5_000);
    expect(sentUnknown.label).toBe('Sent');

    const delivered = messageStatusView({ isMine: true, box: 'sent', date: base, delivery_status: 'delivered' }, base + 5_000);
    expect(delivered.label).toBe('Delivered to phone');
    expect(delivered.canRetry).toBe(false);
  });

  it('shows "Not sent" with the recorded carrier reason when failed', () => {
    const diag = JSON.stringify({ messageId: 12, subId: 2, attempt: 99, sentResultCode: 4, sentReason: 'No mobile network' });
    const failed = messageStatusView(
      { isMine: true, box: 'failed', date: base, delivery_status: 'failed', delivery_diag: diag },
      base + 1_000,
    );
    expect(failed.label).toBe('Not sent');
    expect(failed.reason).toBe('No mobile network');
    expect(failed.bubbleText).toBe('Not sent · No mobile network');
    expect(failed.canRetry).toBe(true);
    expect(failed.isPending).toBe(false);
  });

  it('parses valid diagnostics safely and returns Not available for missing delivery timestamps', () => {
    expect(parseDeliveryDiag(null)).toBeNull();
    expect(parseDeliveryDiag('{bad json')).toBeNull();
    expect(parseDeliveryDiag('{"messageId":5,"rawStatus":0,"verified":true}')).toEqual({
      messageId: 5,
      rawStatus: 0,
      verified: true,
    });
    expect(formatDateTime(null)).toBe('Not available');
    expect(formatDateTime(0)).toBe('Not available');
    expect(formatDateTime(base)).toMatch(/202\d/);
  });
});
