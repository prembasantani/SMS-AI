import { describe, expect, it } from 'vitest';

import { buildRecipients, searchRecipients, typedNumber } from '../src/db/contacts';
import { __setDbForTests, migrate, type Db } from '../src/db/database';
import * as repo from '../src/db/repo';
import { importMessages, rebuildFromSms, recordSent } from '../src/db/sync';
import { SQLiteDatabase } from './shims/expo-sqlite';

async function freshDb(): Promise<void> {
  const d = new SQLiteDatabase();
  await migrate(d as unknown as Db);
  __setDbForTests(d as unknown as Db);
}

const list = buildRecipients(
  [
    { name: 'Papa', number: '+91 91092 47110' },
    { name: 'Papa', number: '022 2345 6789' },
    { name: 'Sohan New Number', number: '918262981848' },
    { name: 'Papa again', number: '09109247110' },
  ],
  [
    { name: '+919059636372', address: '+919059636372' },
    { name: 'Papa', address: '919109247110' },
  ],
);

describe('recipient search', () => {
  it('has one row per number, every number of a contact, names before bare numbers', () => {
    expect(list.map((r) => r.name)).toEqual(['Papa', 'Papa', 'Sohan New Number', '+919059636372']);
  });
  it('finds by name words or by digits', () => {
    expect(searchRecipients(list, 'pap')).toHaveLength(2);
    expect(searchRecipients(list, 'number sohan')).toHaveLength(1);
    expect(searchRecipients(list, '91092 47')).toHaveLength(1);
    expect(searchRecipients(list, 'zzz')).toHaveLength(0);
  });
  it('offers a typed number only when nobody has it', () => {
    expect(typedNumber('98765 43210', list)).toBe('9876543210');
    expect(typedNumber('9109247110', list)).toBeNull();
    expect(typedNumber('papa', list)).toBeNull();
  });
});

describe('a sent message', () => {
  it('appears in the chat at once and is not duplicated by the next sync', async () => {
    await freshDb();
    const date = Date.now();
    await recordSent({ id: '77', threadId: '5', address: '+919109247110', date, subId: 1 }, 'hi');
    let msgs = await repo.listMessages('9109247110', 10);
    expect(msgs).toHaveLength(1);
    expect(msgs[0]).toMatchObject({ body: 'hi', isMine: true, box: 'outbox' });
    await importMessages([{ id: '77', address: '+919109247110', body: 'hi', date, box: 'sent', threadId: '5' }], 'device');
    msgs = await repo.listMessages('9109247110', 10);
    expect(msgs).toHaveLength(1);
    expect(msgs[0].box).toBe('sent');
  });

  it('stays in the chat when the phone did not save it, and is replaced if the phone did', async () => {
    await freshDb();
    const date = Date.now();
    await recordSent({ id: 'local-1', threadId: '', address: '+919109247110', date, subId: 1 }, 'hi');
    expect((await repo.listMessages('9109247110', 10)).map((m) => [m.body, m.box])).toEqual([['hi', 'sent']]);
    await importMessages([{ id: '88', address: '+919109247110', body: 'hi', date: date + 1000, box: 'sent' }], 'device');
    expect(await repo.listMessages('9109247110', 10)).toHaveLength(1);
  });

  it('keeps app-only local-* messages across Rebuild from SMS', async () => {
    await freshDb();
    const date = Date.now();
    await recordSent({ id: 'local-42', threadId: '', address: '+919109247110', date, subId: 1 }, 'saved only here');
    await importMessages([{ id: '90', address: '+919109247110', body: 'from phone', date: date + 500, box: 'inbox' }], 'device');
    expect(await repo.listMessages('9109247110', 10)).toHaveLength(2);
    await rebuildFromSms();
    const after = await repo.listMessages('9109247110', 10);
    expect(after.map((m) => m.body)).toEqual(['saved only here']);
    expect(await repo.getThread('9109247110')).toBeTruthy();
  });
});
