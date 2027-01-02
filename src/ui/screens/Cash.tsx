import React, { useEffect, useLayoutEffect, useState } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useHeaderHeight } from '@react-navigation/elements';

import { CATEGORIES } from '../../core';
import type { Direction } from '../../core/types';
import { parseRupees } from '../../db/ledger';
import { deleteCash, getTxn, saveCash } from '../../db/repo';
import { Button, Chip, IconButton, SectionTitle, useBottomInset, type IconName } from '../components';
import { confirm, errorText, info, toast } from '../dialogs';
import { dueLabel, time12 } from '../format';
import type { RootProps } from '../navTypes';
import { useTheme } from '../theme';

const DAY = 86_400_000;
const EXCLUDED = new Set(['cash_withdrawal', 'transfer']);

/** Manual cash entry (Ledger rule 1: cash is only ever changed by the user). */
export function CashScreen({ route, navigation }: RootProps<'Cash'>) {
  const id = route.params?.id;
  const { colors } = useTheme();
  const headerHeight = useHeaderHeight();
  const bottomPad = useBottomInset(24);
  const [direction, setDirection] = useState<Direction>('debit');
  const [amount, setAmount] = useState('');
  const [categoryId, setCategoryId] = useState('food');
  const [note, setNote] = useState('');
  const [when, setWhen] = useState(Date.now());
  const [saving, setSaving] = useState(false);

  useLayoutEffect(() => {
    navigation.setOptions({ title: id ? 'Edit cash entry' : 'Add cash entry' });
  }, [navigation, id]);

  useEffect(() => {
    if (!id) return;
    void getTxn(id).then((t) => {
      if (!t) return;
      setDirection(t.direction);
      setAmount((t.amount_paise / 100).toFixed(2).replace(/\.00$/, ''));
      setCategoryId(t.cat);
      setNote(t.note ?? '');
      setWhen(t.occurred_at);
    });
  }, [id]);

  const paise = parseRupees(amount);
  const valid = paise != null && paise > 0;

  const save = async () => {
    if (!valid) return;
    setSaving(true);
    try {
      await saveCash({ direction, amountPaise: paise!, categoryId, note, occurredAt: when }, id);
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
          {(['debit', 'credit'] as Direction[]).map((d) => (
            <Pressable
              key={d}
              onPress={() => setDirection(d)}
              accessibilityRole="radio"
              accessibilityState={{ selected: direction === d }}
              accessibilityLabel={d === 'debit' ? 'Spent' : 'Received'}
              testID={`cash-${d}`}
              style={[styles.segBtn, direction === d && { backgroundColor: d === 'debit' ? colors.danger : colors.success }]}
            >
              <Text style={{ color: direction === d ? (d === 'debit' ? colors.onDanger : colors.onSuccess) : colors.text, fontWeight: '700' }}>{d === 'debit' ? 'Spent' : 'Received'}</Text>
            </Pressable>
          ))}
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

        <SectionTitle style={{ marginHorizontal: 0 }}>Category</SectionTitle>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
          {CATEGORIES.filter((c) => !EXCLUDED.has(c.id)).map((c) => (
            <Chip key={c.id} label={c.name} icon={c.icon as IconName} color={c.color} selected={c.id === categoryId} onPress={() => setCategoryId(c.id)} testID={`cash-category-${c.id}`} />
          ))}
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

        <SectionTitle style={{ marginHorizontal: 0 }}>Date</SectionTitle>
        <View style={[styles.dateRow, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <IconButton icon="chevron-back" label="Previous day" onPress={() => setWhen((w) => w - DAY)} testID="cash-date-prev" />
          <Text style={{ flex: 1, textAlign: 'center', color: colors.text, fontWeight: '600' }} accessibilityLiveRegion="polite">
            {dueLabel(when)} · {time12(when)}
          </Text>
          <IconButton icon="chevron-forward" label="Next day" onPress={() => setWhen((w) => Math.min(Date.now(), w + DAY))} disabled={when + DAY > Date.now() + 60_000} testID="cash-date-next" />
        </View>

        <Button title="Save" icon="checkmark" onPress={() => void save()} disabled={!valid} busy={saving} style={{ marginTop: 24 }} testID="cash-save" />
        {id ? (
          <Button
            title="Delete entry"
            variant="text"
            icon="trash-outline"
            style={{ marginTop: 8 }}
            testID="cash-delete"
            onPress={async () => {
              if (await confirm('Delete cash entry?', 'This cannot be undone.', 'Delete', true)) {
                await deleteCash(id);
                navigation.goBack();
              }
            }}
          />
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  segment: { flexDirection: 'row', borderWidth: 1, borderRadius: 24, overflow: 'hidden' },
  segBtn: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  amountRow: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 10, paddingHorizontal: 14 },
  amountInput: { flex: 1, minWidth: 0, fontSize: 28, fontWeight: '700', minHeight: 56, marginLeft: 8 },
  note: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 14, minHeight: 48, fontSize: 15 },
  dateRow: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 10 },
});
