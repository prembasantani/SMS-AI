import { useNavigation } from '@react-navigation/native';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Switch, Text, View } from 'react-native';

import { CATEGORIES } from '../core';
import { useLive } from '../db/events';
import { CASH_ACCOUNT_KEY, filterPickerAccounts } from '../db/ledger';
import { deleteCash, getTxn, listAccounts, saveTxnEdits } from '../db/repo';
import { Button, categoryOf, Chip, Ionicons, SectionTitle, Sheet, type IconName } from './components';
import { confirm, errorText, info, toast } from './dialogs';
import { accountName, debitCardTitle } from './AccountCard';
import { formatPaise, stamp } from './format';
import { isAutoMatched } from './data';
import { PressableScale } from './motion';
import { useTheme } from './theme';
import { readable } from './themes';

/**
 * Transaction details: draft changes locally (0 ms taps) with clean neutral category blocks,
 * then persist everything in one SQLite transaction when the user taps Save.
 */
export function TxnSheet({ txnId, onClose }: { txnId: string | null; onClose: () => void }) {
  const { colors, radii, fonts } = useTheme();
  const nav = useNavigation();
  const [draftCat, setDraftCat] = useState<string | null>(null);
  const [draftAcct, setDraftAcct] = useState<string | null | undefined>(undefined);
  const [draftAlways, setDraftAlways] = useState(false);
  const [draftExcluded, setDraftExcluded] = useState(false);
  const [saving, setSaving] = useState(false);

  const { data: t } = useLive(() => (txnId ? getTxn(txnId) : Promise.resolve(null)), [txnId], ['money']);
  const { data: accounts } = useLive(listAccounts, [], ['money']);

  useEffect(() => {
    if (!txnId || !t || t.id !== txnId) {
      setDraftCat(null);
      setDraftAcct(undefined);
      setDraftAlways(false);
      setDraftExcluded(false);
      return;
    }
    setDraftCat(t.cat);
    setDraftAcct(t.acct ?? null);
    setDraftAlways(false);
    setDraftExcluded(t.excluded === 1);
  }, [txnId, t]);

  const visible = !!txnId;
  if (!visible) return <Sheet visible={false} onClose={onClose}>{null}</Sheet>;

  const manual = t?.source === 'manual';
  const demo = t?.source === 'demo';
  const sameSource = (accounts ?? []).filter((a) => (demo ? a.source === 'demo' : a.source === 'device'));
  const currentCat = draftCat ?? t?.cat ?? 'other';
  const currentAcct = draftAcct !== undefined ? draftAcct : t?.acct ?? null;
  const acct = accounts?.find((a) => a.key === currentAcct);
  const cat = categoryOf(currentCat);

  const catChanged = !!t && currentCat !== t.cat;
  const acctChanged = !!t && !manual && currentAcct !== (t.acct ?? null);
  const excludedChanged = !!t && !manual && draftExcluded !== (t.excluded === 1);
  const alwaysApply = !!t && draftAlways && !!t.counterparty;
  const dirty = catChanged || acctChanged || excludedChanged || alwaysApply;

  const save = async () => {
    if (!t || !dirty) return;
    setSaving(true);
    try {
      await saveTxnEdits(t.id, {
        categoryId: catChanged || alwaysApply ? currentCat : undefined,
        always: draftAlways,
        accountKey: currentAcct,
        accountChanged: acctChanged,
        excluded: excludedChanged ? draftExcluded : undefined,
      });
      if (draftAlways && t.counterparty) toast(`Always ${cat.name} for ${t.counterparty}`);
      else toast('Saved');
      onClose();
    } catch (e) {
      info('Could not save', errorText(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet visible={visible} onClose={onClose} testID="txn-sheet">
      {t ? (
        <View style={{ paddingHorizontal: 20, paddingBottom: 12 }}>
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
            {manual ? ` · ${currentAcct === CASH_ACCOUNT_KEY ? 'Cash' : acct ? accountName(acct) : 'Cash'} · Added by you` : acct ? ` · ${accountName(acct)}` : ' · No account'}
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
                neutral
                selected={c.id === currentCat}
                testID={`txn-category-${c.id}`}
                onPress={() => setDraftCat(c.id)}
              />
            ))}
          </View>
          {t.counterparty ? (
            <View style={styles.switchRow}>
              <Text style={{ flex: 1, color: colors.text }}>Always use this category for {t.counterparty}</Text>
              <Switch
                value={draftAlways}
                onValueChange={setDraftAlways}
                accessibilityLabel={`Always use this category for ${t.counterparty}`}
                testID="txn-always"
                trackColor={{ true: colors.primary, false: colors.border }}
              />
            </View>
          ) : null}

          {!manual ? (
            <>
              <SectionTitle style={{ marginHorizontal: 0 }}>Account</SectionTitle>
              {isAutoMatched(t) && !acctChanged ? (
                <Text style={{ color: colors.textMuted, fontSize: 13, marginBottom: 8 }} testID="txn-auto-note">
                  Picked automatically: the message gives only part of the number, or this is your only account of that kind there. Tap another to change it.
                </Text>
              ) : null}
              {sameSource.length === 0 ? (
                <Text style={{ color: colors.textMuted }}>No accounts found yet. Accounts appear from bank, card and wallet messages.</Text>
              ) : (
                <View style={styles.wrap}>
                  {filterPickerAccounts(sameSource, currentAcct).map((a) => (
                    <Chip
                      key={a.key}
                      label={debitCardTitle(a) ?? accountName(a)}
                      icon={a.kind === 'credit_card' ? 'card-outline' : a.kind === 'wallet' ? 'wallet-outline' : a.kind === 'loan' ? 'document-text-outline' : 'business-outline'}
                      neutral
                      selected={a.key === currentAcct}
                      testID={`txn-account-${a.key}`}
                      onPress={() => setDraftAcct(a.key)}
                    />
                  ))}
                </View>
              )}
              <View style={styles.switchRow}>
                <Text style={{ flex: 1, color: colors.text }}>Not a transaction (leave out of totals)</Text>
                <Switch
                  value={draftExcluded}
                  onValueChange={setDraftExcluded}
                  accessibilityLabel="Not a transaction"
                  testID="txn-exclude"
                  trackColor={{ true: colors.primary, false: colors.border }}
                />
              </View>
            </>
          ) : null}

          <PressableScale
            onPress={() => void save()}
            disabled={!dirty || saving}
            accessibilityRole="button"
            accessibilityLabel={saving ? 'Saving changes' : dirty ? 'Save changes' : 'No changes to save'}
            accessibilityState={{ disabled: !dirty || saving, busy: saving }}
            testID="txn-save"
            scaleTo={0.97}
            pressedStyle={{ backgroundColor: colors.accent }}
            style={[
              styles.saveBtn,
              {
                borderRadius: radii.button,
                backgroundColor: dirty || saving ? colors.primary : colors.surfaceAlt,
                borderColor: dirty || saving ? colors.primary : colors.border,
              },
            ]}
          >
            {saving ? (
              <ActivityIndicator color={colors.onPrimary} size="small" style={{ marginRight: 8 }} />
            ) : (
              <Ionicons
                name={dirty ? 'checkmark-circle' : 'checkmark'}
                size={18}
                color={dirty ? colors.onPrimary : readable(colors.textMuted, colors.surfaceAlt)}
                style={{ marginRight: 8 }}
              />
            )}
            <Text
              style={[
                fonts.heading,
                {
                  color: dirty || saving ? colors.onPrimary : readable(colors.textMuted, colors.surfaceAlt),
                  fontSize: 15,
                  letterSpacing: 0.2,
                },
              ]}
            >
              {saving ? 'Saving…' : dirty ? 'Save changes' : 'Save'}
            </Text>
          </PressableScale>

          {!manual && t.thread_key ? (
            <Button
              title="Open message"
              variant="text"
              icon="chatbubble-outline"
              style={{ marginTop: 4 }}
              testID="txn-open-message"
              onPress={() => {
                onClose();
                nav.navigate('Thread', {
                  key: t.thread_key!,
                  highlightMessageId: t.message_id ?? undefined,
                });
              }}
            />
          ) : null}

          {manual ? (
            <View style={{ flexDirection: 'row', gap: 12, marginTop: 12 }}>
              <Button
                title="Edit entry"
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
                  if (await confirm('Delete manual entry?', `${formatPaise(t.amount_paise)} — removes it from balances and totals.`, 'Delete', true)) {
                    onClose();
                    try {
                      await deleteCash(t.id);
                      toast('Deleted');
                    } catch (e) {
                      info('Could not delete', errorText(e));
                    }
                  }
                }}
              />
            </View>
          ) : null}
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
  saveBtn: { minHeight: 50, paddingHorizontal: 20, marginTop: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', borderWidth: 1.5 },
});
