/**
 * Encrypted backup of the user's own data. SMS are not included: the system SMS store is the source of
 * truth and "Rebuild from SMS" re-reads it. What is saved is everything the user typed or decided:
 * category corrections, learned merchant categories, account assignments, cash entries, budgets,
 * reminder states, blocked senders and the theme.
 */
import * as Crypto from 'expo-crypto';
import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

import { decryptBackup, encryptBackup } from './backupCrypto';
import { db, write } from './database';
import { emit } from './events';
import { pushBlockedToNative } from './repo';
import { reanalyzeAll } from './sync';

interface BackupPayload {
  app: 'pawket';
  v: 1;
  createdAt: number;
  tables: Record<string, Record<string, unknown>[]>;
}

/** table -> WHERE clause selecting user data (demo rows are left out). */
const TABLES: Record<string, string> = {
  txn_edits: `fp NOT LIKE 'demo:%'`,
  category_overrides: '1 = 1',
  txns: `source = 'manual'`,
  budgets: '1 = 1',
  budget_alerts: '1 = 1',
  reminder_state: `key NOT LIKE 'demo:%'`,
  blocked: `key NOT LIKE 'demo:%'`,
  settings: `key IN ('theme') OR key LIKE 'ui.%'`,
  // v2 (absent from v1 backups; restore skips tables a backup does not have)
  account_state: `key NOT LIKE 'demo:%'`,
  account_rules: `source <> 'demo'`,
  message_groups: '1 = 1',
};

const COLUMNS: Record<string, string[]> = {
  txn_edits: ['fp', 'category_id', 'account_key', 'excluded', 'updated_at'],
  category_overrides: ['counterparty', 'category_id'],
  txns: [
    'id', 'source', 'message_id', 'account_key', 'direction', 'amount_paise', 'counterparty', 'counterparty_norm',
    'category_id', 'is_transfer', 'reference', 'balance_paise', 'avail_limit_paise', 'occurred_at', 'duplicate_of', 'note',
  ],
  budgets: ['id', 'limit_paise'],
  budget_alerts: ['budget_id', 'month', 'level'],
  reminder_state: ['key', 'status', 'notify_at'],
  blocked: ['key', 'created_at'],
  settings: ['key', 'value'],
  account_state: ['key', 'link_set', 'linked_to', 'user_balance_paise', 'user_balance_at'],
  account_rules: ['id', 'source', 'issuer_id', 'kind', 'last', 'account_key', 'created_at'],
  message_groups: ['id', 'name', 'icon', 'color', 'rules', 'ord'],
};

export async function collectBackup(): Promise<BackupPayload> {
  const tables: BackupPayload['tables'] = {};
  for (const [table, where] of Object.entries(TABLES)) {
    tables[table] = await db().getAllAsync<Record<string, unknown>>(
      `SELECT ${COLUMNS[table].join(', ')} FROM ${table} WHERE ${where}`,
    );
  }
  return { app: 'pawket', v: 1, createdAt: Date.now(), tables };
}

export async function restorePayload(p: BackupPayload): Promise<void> {
  if (p?.app !== 'pawket' || p.v !== 1 || typeof p.tables !== 'object') throw new Error('Unsupported backup contents');
  await write(async (d) => {
    for (const [table, where] of Object.entries(TABLES)) {
      const rows = p.tables[table];
      if (!Array.isArray(rows)) continue;
      await d.runAsync(`DELETE FROM ${table} WHERE ${where}`);
      const cols = COLUMNS[table];
      for (const row of rows) {
        const values = cols.map((c) => {
          const v = row[c];
          return v === undefined ? null : (v as string | number | null);
        });
        await d.runAsync(
          `INSERT OR REPLACE INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`,
          ...values,
        );
      }
    }
  });
  emit('settings', 'blocked', 'budgets', 'money', 'reminders', 'messages');
  // re-derive so learned categories apply to already stored messages
  await reanalyzeAll();
  await pushBlockedToNative();
}

const randomBytes = (n: number) => Crypto.getRandomBytes(n);

function fileName(now = new Date()): string {
  const pad = (x: number) => String(x).padStart(2, '0');
  return `pawket-backup-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}.pawket`;
}

/** Encrypts and hands the file to the share sheet (Android: choose Drive, Files, etc). Web: downloads it. */
export async function exportBackup(passphrase: string, onProgress?: (f: number) => void): Promise<void> {
  const payload = await collectBackup();
  const text = await encryptBackup(JSON.stringify(payload), passphrase, randomBytes, { onProgress });
  const name = fileName();
  if (Platform.OS === 'web') {
    const blob = new Blob([text], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    return;
  }
  const file = new File(Paths.cache, name);
  if (file.exists) file.delete();
  file.create();
  await file.write(text);
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available on this device');
  await Sharing.shareAsync(file.uri, { mimeType: 'application/octet-stream', dialogTitle: 'Save Pawket backup' });
}

/** Lets the user pick a backup file. Returns its text or null if cancelled. */
export async function pickBackupFile(): Promise<string | null> {
  const res = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true, multiple: false });
  if (res.canceled || res.assets.length === 0) return null;
  const asset = res.assets[0];
  if (Platform.OS === 'web') {
    if (asset.file) return asset.file.text();
    const r = await fetch(asset.uri);
    return r.text();
  }
  return new File(asset.uri).text();
}

export async function importBackup(text: string, passphrase: string, onProgress?: (f: number) => void): Promise<void> {
  const plain = await decryptBackup(text, passphrase, { onProgress });
  let payload: BackupPayload;
  try {
    payload = JSON.parse(plain);
  } catch {
    throw new Error('Backup contents are damaged');
  }
  await restorePayload(payload);
}
