import { useNavigation } from '@react-navigation/native';
import React, { useState } from 'react';
import { StyleSheet, Switch, Text, View } from 'react-native';

import { CATEGORIES } from '../core';
import { useLive } from '../db/events';
import { CASH_ACCOUNT_KEY } from '../db/ledger';
import { deleteCash, getTxn, listAccounts, setTxnAccount, setTxnCategory, setTxnExcluded } from '../db/repo';
import { Button, categoryOf, Chip, SectionTitle, Sheet, type IconName } from './components';
import { confirm, errorText, info, toast } from './dialogs';
import { debitCardTitle } from './AccountCard';
import { formatPaise, masked, stamp } from './format';
import { isAutoMatched } from './data';
import { useTheme } from './theme';

/** Transaction details: change category (optionally for the merchant), assign account, exclude. */
export function TxnSheet({ txnId, onClose }: { txnId: string | null; onClose: () => void }) {
  const { colors } = useTheme();
  const nav = useNavigation();
  const [always, setAlways] = useState(false);
  const { data: t } = useLive(() => (txnId ? getTxn(txnId) : Promise.resolve(null)), [txnId], ['money']);
  const { data: accounts } = useLive(listAccounts, [], ['money']);
  const visible = !!txnId;
  if (!visible) return <Sheet visible={false} onClose={onClose}>{null}</Sheet>;

  const manual = t?.source === 'manual';
  const demo = t?.source === 'demo';
  const sameSource = (accounts ?? []).filter((a) => (demo ? a.source === 'demo' : a.source === 'device'));
  const acct = accounts?.find((a) => a.key === t?.acct);
  const cat = categoryOf(t?.cat);

  const run = async (fn: () => Promise<void>, done?: string) => {
    try {
      await fn();
      if (done) toast(done);
    } catch (e) {
      info('Could not save', errorText(e));
    }
  };

  return (
    <Sheet visible={visible} onClose={onClose} testID="txn-sheet">
      {t ? (
        <View style={{ paddingHorizontal: 20, paddingBottom: 8 }}>
          <Text
            style={[styles.amount, { color: t.direction === 'debit' ? colors.danger : colors.success }]}
            accessibilityLabel={`${t.direction === 'debit' ? 'Debit' : 'Credit'} ${formatPaise(t.amount_paise)}`}
          >
            {t.direction === 'debit' ? '−' : '+'}
            {formatPaise(t.amount_paise)}
          </Text>
          <Text style={{ color: colors.text, fontSize: 16, fontWeight: '600' }}>{t.counterparty ?? (t.direction === 'debit' ? 'Payment' : 'Received')}</Text>
          <Text style={{ color: colors.textMuted, marginTop: 2 }}>
            {stamp(t.occurred_at)}
            {manual ? ' · Cash' : acct ? ` · ${debitCardTitle(acct) ?? `${masked(acct.last)} ${acct.issuer_name}`}` : ' · No account'}
            {t.duplicate_of ? ' · duplicate alert, counted once' : ''}
          </Text>
          {t.body ? (
            <Text style={[styles.body, { color: colors.textMuted, backgroundColor: colors.surfaceAlt }]} numberOfLines={5} selectable>
              {t.body}
            </Text>
          ) : t.note ? (
            <Text style={[styles.body, { color: colors.textMuted, backgroundColor: colors.surfaceAlt }]}>{t.note}</Text>
          ) : null}

          <SectionTitle style={{ marginHorizontal: 0 }}>Category · {cat.name}</SectionTitle>
          <View style={styles.wrap}>
            {CATEGORIES.map((c) => (
              <Chip
                key={c.id}
                label={c.name}
                icon={c.icon as IconName}
                color={c.color}
                selected={c.id === t.cat}
                testID={`txn-category-${c.id}`}
                onPress={() => void run(() => setTxnCategory(t.id, c.id, always), always && t.counterparty ? `Always ${c.name} for ${t.counterparty}` : 'Category changed')}
              />
            ))}
          </View>
          {t.counterparty ? (
            <View style={styles.switchRow}>
              <Text style={{ flex: 1, color: colors.text }}>Always use this category for {t.counterparty}</Text>
              <Switch
                value={always}
                onValueChange={setAlways}
                accessibilityLabel={`Always use this category for ${t.counterparty}`}
                testID="txn-always"
                trackColor={{ true: colors.primary, false: colors.border }}
              />
            </View>
          ) : null}

          {!manual ? (
            <>
              <SectionTitle style={{ marginHorizontal: 0 }}>Account</SectionTitle>
              {isAutoMatched(t) ? (
                <Text style={{ color: colors.textMuted, fontSize: 13, marginBottom: 8 }} testID="txn-auto-note">
                  Picked automatically: the message gives only part of the number, or this is your only account of that kind there. Tap another to change it.
                </Text>
              ) : null}
              {sameSource.length === 0 ? (
                <Text style={{ color: colors.textMuted }}>No accounts found yet. Accounts appear from bank, card and wallet messages.</Text>
              ) : (
                <View style={styles.wrap}>
                  {sameSource
                    .filter((a) => a.key !== CASH_ACCOUNT_KEY)
                    .map((a) => (
                      <Chip
                        key={a.key}
                        label={debitCardTitle(a) ?? `${a.issuer_name} ${masked(a.last)}`.trim()}
                        icon={a.kind === 'credit_card' ? 'card-outline' : a.kind === 'wallet' ? 'wallet-outline' : 'business-outline'}
                        selected={a.key === t.acct}
                        testID={`txn-account-${a.key}`}
                        onPress={() => void run(() => setTxnAccount(t.id, a.key), 'Account assigned')}
                      />
                    ))}
                </View>
              )}
              <View style={styles.switchRow}>
                <Text style={{ flex: 1, color: colors.text }}>Not a transaction (leave out of totals)</Text>
                <Switch
                  value={t.excluded === 1}
                  onValueChange={(v) => void run(() => setTxnExcluded(t.id, v))}
                  accessibilityLabel="Not a transaction"
                  testID="txn-exclude"
                  trackColor={{ true: colors.primary, false: colors.border }}
                />
              </View>
              {t.thread_key ? (
                <Button
                  title="Open message"
                  variant="text"
                  icon="chatbubble-outline"
                  testID="txn-open-message"
                  onPress={() => {
                    onClose();
                    nav.navigate('Thread', { key: t.thread_key! });
                  }}
                />
              ) : null}
            </>
          ) : (
            <View style={{ flexDirection: 'row', gap: 12, marginTop: 16 }}>
              <Button
                title="Edit"
                variant="outline"
                icon="create-outline"
                style={{ flex: 1 }}
                testID="txn-edit-cash"
                onPress={() => {
                  onClose();
                  nav.navigate('Cash', { id: t.id });
                }}
              />
              <Button
                title="Delete"
                variant="danger"
                icon="trash-outline"
                style={{ flex: 1 }}
                testID="txn-delete-cash"
                onPress={async () => {
                  if (await confirm('Delete cash entry?', formatPaise(t.amount_paise), 'Delete', true)) {
                    onClose();
                    await run(() => deleteCash(t.id), 'Deleted');
                  }
                }}
              />
            </View>
          )}
        </View>
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  amount: { fontSize: 28, fontWeight: '800', marginTop: 4 },
  body: { marginTop: 12, padding: 10, borderRadius: 8, fontSize: 13, lineHeight: 18 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap' },
  switchRow: { flexDirection: 'row', alignItems: 'center', minHeight: 48, marginTop: 4 },
});
