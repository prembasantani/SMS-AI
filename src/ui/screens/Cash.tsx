import React, { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useHeaderHeight } from '@react-navigation/elements';

import { CATEGORIES } from '../../core';
import { isDebitCardKey } from '../../core/accounts';
import type { Direction } from '../../core/types';
import { useLive } from '../../db/events';
import { CASH_ACCOUNT_KEY, hasAccountActivity, parseRupees } from '../../db/ledger';
import { deleteCash, getTxn, listAccounts, saveCash } from '../../db/repo';
import { displayAccountIssuer } from '../AccountCard';
import { accountBalances, type AccountRowV2 } from '../data';
import { Button, Chip, Ionicons, SectionTitle, useBottomInset, type IconName } from '../components';
import { CalendarPickerSheet, TimePickerSheet } from '../DateTimePickers';
import { confirm, errorText, info, toast } from '../dialogs';
import { dueLabel, time12 } from '../format';
import type { RootProps } from '../navTypes';
import { useTheme } from '../theme';

const EXCLUDED = new Set(['cash_withdrawal', 'transfer']);

/** Add or edit a manual entry on Cash, a bank account, a credit card or a wallet. */
export function CashScreen({ route, navigation }: RootProps<'Cash'>) {
  const id = route.params?.id;
  const initialAccountKey = route.params?.accountKey ?? CASH_ACCOUNT_KEY;
  const { colors, radii } = useTheme();
  const headerHeight = useHeaderHeight();
  const bottomPad = useBottomInset(28);
  const [direction, setDirection] = useState<Direction>('debit');
  const [accountKey, setAccountKey] = useState<string>(initialAccountKey);
  const [amount, setAmount] = useState('');
  const [categoryId, setCategoryId] = useState('food');
  const [note, setNote] = useState('');
  const [when, setWhen] = useState(() => Date.now());
  const [calOpen, setCalOpen] = useState(false);
  const [timeOpen, setTimeOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const { data: accounts } = useLive(() => listAccounts() as Promise<AccountRowV2[]>, [], ['money']);
  const { data: balances } = useLive(() => accountBalances(), [], ['money', 'settings']);

  // Only main accounts: Cash, clubbed parents and unclubbed bank/card/wallet accounts with activity.
  // Never clubbed-inside children, linked debit cards or empty hidden accounts.
  const selectableAccounts = useMemo(() => {
    const raw = accounts ?? [];
    const balMap = balances ?? new Map();
    const list: Array<{ key: string; label: string; kind: 'cash' | 'bank' | 'credit_card' | 'wallet'; icon: IconName }> = [
      { key: CASH_ACCOUNT_KEY, label: 'Cash', kind: 'cash', icon: 'cash-outline' },
    ];
    for (const a of raw) {
      if (a.key === CASH_ACCOUNT_KEY) continue;
      if (a.kind !== 'bank' && a.kind !== 'credit_card' && a.kind !== 'wallet') continue;
      if (a.linkedTo || isDebitCardKey(a.key)) continue;
      if (!hasAccountActivity(a, raw, balMap.get(a.key)) && a.key !== accountKey) continue;
      const base = displayAccountIssuer(a);
      const label = a.last && a.last !== '0000' ? `${base} ••${a.last}` : base;
      const icon: IconName = a.kind === 'credit_card' ? 'card-outline' : a.kind === 'wallet' ? 'wallet-outline' : 'business-outline';
      list.push({ key: a.key, label, kind: a.kind, icon });
    }
    return list;
  }, [accounts, balances, accountKey]);

  const activeAcct = selectableAccounts.find((a) => a.key === accountKey);
  const isCard = activeAcct?.kind === 'credit_card';

  useLayoutEffect(() => {
    navigation.setOptions({ title: id ? 'Edit entry' : 'Add entry' });
  }, [navigation, id]);

  useEffect(() => {
    if (!id) return;
    void getTxn(id).then((t) => {
      if (!t) return;
      setDirection(t.direction);
      setAccountKey(t.acct ?? t.account_key ?? CASH_ACCOUNT_KEY);
      setAmount((t.amount_paise / 100).toFixed(2).replace(/\.00$/, ''));
      setCategoryId(t.cat);
      setNote(t.note ?? '');
      setWhen(t.occurred_at);
    });
  }, [id]);

  const paise = parseRupees(amount);
  const isFuture = when > Date.now() + 60_000;
  const valid = paise != null && paise > 0 && !isFuture;

  const save = async () => {
    if (!valid) return;
    setSaving(true);
    try {
      await saveCash({ accountKey, direction, amountPaise: paise!, categoryId, note, occurredAt: Math.min(Date.now(), when) }, id);
      toast('Saved');
      navigation.goBack();
    } catch (e) {
      info('Could not save', errorText(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={headerHeight} style={{ flex: 1, backgroundColor: colors.bg }} testID="screen-cash">
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: bottomPad }} keyboardShouldPersistTaps="handled">
        <View style={[styles.segment, { borderColor: colors.border }]} accessibilityRole="radiogroup">
          {(['debit', 'credit'] as Direction[]).map((d) => {
            const label = isCard ? (d === 'debit' ? 'Spend' : 'Payment / refund') : d === 'debit' ? 'Money out' : 'Money in';
            return (
              <Pressable
                key={d}
                onPress={() => setDirection(d)}
                accessibilityRole="radio"
                accessibilityState={{ selected: direction === d }}
                accessibilityLabel={label}
                testID={`cash-${d}`}
                style={[styles.segBtn, direction === d && { backgroundColor: d === 'debit' ? colors.danger : colors.success }]}
              >
                <Text style={{ color: direction === d ? (d === 'debit' ? colors.onDanger : colors.onSuccess) : colors.text, fontWeight: '700' }}>
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <SectionTitle style={{ marginHorizontal: 0 }}>Amount</SectionTitle>
        <View style={[styles.amountRow, { backgroundColor: colors.surface, borderColor: valid || !amount ? colors.border : colors.danger }]}>
          <Text style={{ fontSize: 24, color: colors.textMuted }}>₹</Text>
          <TextInput
            value={amount}
            onChangeText={setAmount}
            keyboardType="decimal-pad"
            placeholder="0"
            placeholderTextColor={colors.textMuted}
            style={[styles.amountInput, { color: colors.text }]}
            accessibilityLabel="Amount in rupees"
            testID="cash-amount"
            autoFocus={!id}
          />
        </View>

        <SectionTitle style={{ marginHorizontal: 0 }}>Account</SectionTitle>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap' }} testID="entry-account-picker">
          {selectableAccounts.map((a) => (
            <Chip
              key={a.key}
              label={a.label}
              icon={a.icon}
              neutral
              selected={a.key === accountKey}
              onPress={() => setAccountKey(a.key)}
              testID={`entry-acct-${a.key}`}
            />
          ))}
        </View>

        <SectionTitle style={{ marginHorizontal: 0 }}>Category</SectionTitle>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
          {CATEGORIES.filter((c) => !EXCLUDED.has(c.id)).map((c) => (
            <Chip key={c.id} label={c.name} icon={c.icon as IconName} color={c.color} selected={c.id === categoryId} onPress={() => setCategoryId(c.id)} testID={`cash-category-${c.id}`} />
          ))}
        </View>

        <SectionTitle style={{ marginHorizontal: 0 }}>Date & time</SectionTitle>
        <View style={styles.dtRow}>
          <Pressable
            onPress={() => setCalOpen(true)}
            accessibilityRole="button"
            accessibilityLabel={`Date: ${dueLabel(when)}. Tap to open calendar`}
            testID="entry-date-btn"
            style={[styles.dtBtn, { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.chip }]}
          >
            <Ionicons name="calendar-outline" size={18} color={colors.primary} />
            <Text style={{ color: colors.text, fontWeight: '600', marginLeft: 8, flexShrink: 1 }} numberOfLines={1}>
              {dueLabel(when)}
            </Text>
          </Pressable>
          <Pressable
            onPress={() => setTimeOpen(true)}
            accessibilityRole="button"
            accessibilityLabel={`Time: ${time12(when)}. Tap to pick time`}
            testID="entry-time-btn"
            style={[styles.dtBtn, { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.chip }]}
          >
            <Ionicons name="time-outline" size={18} color={colors.primary} />
            <Text style={{ color: colors.text, fontWeight: '600', marginLeft: 8 }}>
              {time12(when)}
            </Text>
          </Pressable>
        </View>

        <SectionTitle style={{ marginHorizontal: 0 }}>Note</SectionTitle>
        <TextInput
          value={note}
          onChangeText={setNote}
          placeholder="e.g. Vegetables, auto fare, paid to Ramesh"
          placeholderTextColor={colors.textMuted}
          style={[styles.note, { color: colors.text, backgroundColor: colors.surface, borderColor: colors.border }]}
          accessibilityLabel="Note"
          testID="cash-note"
        />

        <Button title="Save" icon="checkmark" onPress={() => void save()} disabled={!valid} busy={saving} style={{ marginTop: 24 }} testID="cash-save" />
        {id ? (
          <Button
            title="Delete entry"
            variant="text"
            icon="trash-outline"
            style={{ marginTop: 8 }}
            testID="cash-delete"
            onPress={async () => {
              if (await confirm('Delete entry?', 'This removes your manual entry and updates the account balance.', 'Delete', true)) {
                await deleteCash(id);
                navigation.goBack();
              }
            }}
          />
        ) : null}
      </ScrollView>

      <CalendarPickerSheet visible={calOpen} value={when} onSelect={setWhen} onClose={() => setCalOpen(false)} />
      <TimePickerSheet visible={timeOpen} value={when} onSelect={setWhen} onClose={() => setTimeOpen(false)} />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  segment: { flexDirection: 'row', borderWidth: 1, borderRadius: 24, overflow: 'hidden' },
  segBtn: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  amountRow: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 10, paddingHorizontal: 14 },
  amountInput: { flex: 1, minWidth: 0, fontSize: 28, fontWeight: '700', minHeight: 56, marginLeft: 8 },
  dtRow: { flexDirection: 'row', gap: 10 },
  dtBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', borderWidth: 1, minHeight: 48, paddingHorizontal: 12 },
  note: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 14, minHeight: 48, fontSize: 15 },
});
