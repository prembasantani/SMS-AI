import { performance } from 'node:perf_hooks';

import { describe, expect, it, vi } from 'vitest';

import * as core from '../src/core';
import { __setDbForTests, migrate, type Db } from '../src/db/database';
import * as repo from '../src/db/repo';
import { importMessages, reconcileDeviceBatch, recordSent } from '../src/db/sync';
import { SQLiteDatabase } from './shims/expo-sqlite';

async function freshDb(): Promise<void> {
  const d = new SQLiteDatabase();
  await migrate(d as unknown as Db);
  __setDbForTests(d as unknown as Db);
}

function makeBatch(count: number, startDate: number) {
  const out: Array<{
    id: string;
    threadId: string;
    address: string;
    body: string;
    date: number;
    read: boolean;
    box: 'inbox';
    deliveryStatus?: 'none' | 'pending' | 'delivered' | 'failed';
  }> = [];
  for (let i = 0; i < count; i++) {
    const kind = i % 3;
    if (kind === 0) {
      out.push({
        id: String(i + 1),
        threadId: '10',
        address: 'AD-HDFCBK',
        body: `Rs.${100 + i}.00 debited from a/c **1234 on 01-01-27 to UPI/SWIGGY/ref${1000 + i}. Avl bal Rs.${50000 - i}.00.`,
        date: startDate + i * 1000,
        read: true,
        box: 'inbox' as const,
      });
    } else if (kind === 1) {
      out.push({
        id: String(i + 1),
        threadId: '11',
        address: 'VM-OTPSMS',
        body: `${String(100000 + i)} is your One Time Password for login. Do not share it with anyone.`,
        date: startDate + i * 1000,
        read: true,
        box: 'inbox' as const,
      });
    } else {
      out.push({
        id: String(i + 1),
        threadId: '12',
        address: '+919876543210',
        body: `Hey message number ${i}, see you soon!`,
        date: startDate + i * 1000,
        read: true,
        box: 'inbox' as const,
      });
    }
  }
  return out;
}

describe('sync speed: process only the new message', () => {
  it('skips analysing already-stored messages during reconcile', async () => {
    await freshDb();
    const base = Date.UTC(2027, 0, 1, 0, 0, 0);
    const batch = makeBatch(300, base);

    const t0 = performance.now();
    const added = await importMessages(batch, 'device');
    const importMs = performance.now() - t0;
    expect(added).toBe(300);

    const spy = vi.spyOn(core, 'analyze');

    // Reconcile the same 300 messages with 2 read flips and 1 status change (0 new messages)
    const updated = batch.map((m, idx) =>
      idx === 0
        ? { ...m, read: false }
        : idx === 1
          ? { ...m, read: false }
          : idx === 2
            ? { ...m, deliveryStatus: 'delivered' as const }
            : m,
    );
    const t1 = performance.now();
    const result = await reconcileDeviceBatch(
      updated.map((m) => ({
        id: m.id,
        threadId: m.threadId,
        address: m.address,
        body: m.body,
        date: m.date,
        read: m.read,
        type: m.box,
        subId: -1,
        deliveryStatus: m.deliveryStatus,
      })),
    );
    const reconcileMs = performance.now() - t1;
    const callsNoNew = spy.mock.calls.length;

    expect(result.inserted).toBe(0);
    expect(callsNoNew).toBe(0);
    const msgs = await repo.listMessages('HDFCBK', 200);
    expect(msgs.find((m) => m.device_id === '1')?.read).toBe(0);

    // Now arrive 1 brand-new message alongside the 299 existing ones
    spy.mockClear();
    const withOneNew = [
      {
        id: '301',
        threadId: '10',
        address: 'AD-HDFCBK',
        body: 'Rs.250.00 debited from a/c **1234 on 02-01-27 to UPI/ZOMATO/ref9999. Avl bal Rs.49000.00.',
        date: base + 301_000,
        read: false,
        type: 'inbox' as const,
        subId: -1,
      },
      ...updated.slice(1).map((m) => ({
        id: m.id,
        threadId: m.threadId,
        address: m.address,
        body: m.body,
        date: m.date,
        read: m.read,
        type: m.box,
        subId: -1,
        deliveryStatus: m.deliveryStatus,
      })),
    ];
    const t2 = performance.now();
    const res2 = await reconcileDeviceBatch(withOneNew);
    const oneNewMs = performance.now() - t2;
    const callsOneNew = spy.mock.calls.length;

    expect(res2.inserted).toBe(1);
    expect(callsOneNew).toBe(1);
    // recordSent skips analysis for outgoing messages (0 calls)
    spy.mockClear();
    const t3 = performance.now();
    await recordSent({ id: '302', threadId: '12', address: '+919876543210', date: base + 302_000, subId: 1 }, 'On my way');
    const sentMs = performance.now() - t3;
    expect(spy.mock.calls.length).toBe(0);
    spy.mockRestore();

    console.info(
      `[sync-speed] import300=${importMs.toFixed(1)}ms reconcile300=${reconcileMs.toFixed(1)}ms(calls=${callsNoNew}) oneNew+299=${oneNewMs.toFixed(1)}ms(calls=${callsOneNew}) recordSent=${sentMs.toFixed(1)}ms`,
    );
  });
});
