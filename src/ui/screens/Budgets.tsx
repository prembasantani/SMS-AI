import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { CATEGORIES } from '../../core';
import { useLive } from '../../db/events';
import { budgetProgress, monthRange, OVERALL_BUDGET, parseRupees, summarize, type BudgetProgress } from '../../db/ledger';
import { smsAvailable } from '../../db/native';
import { ledgerBetween, listBudgets, setBudget } from '../../db/repo';
import { Button, categoryOf, CategoryIcon, Chip, Empty, Ionicons, Notice, ProgressBar, SectionTitle, Sheet, TopBar, type IconName } from '../components';
import { errorText, info, toast } from '../dialogs';
import { formatPaise, monthLabel } from '../format';
import { useTheme } from '../theme';

const NON_BUDGET = new Set(['transfer', 'cash_withdrawal', 'salary', 'refund']);

function levelColor(p: BudgetProgress, colors: ReturnType<typeof useTheme>['colors']): string {
  return p.level === 100 ? colors.danger : p.level === 80 ? colors.warning : colors.success;
}

function BudgetCard({ p, onPress, big }: { p: BudgetProgress; onPress: () => void; big?: boolean }) {
  const { colors } = useTheme();
  const isOverall = p.id === OVERALL_BUDGET;
  const cat = categoryOf(p.id);
  const name = isOverall ? 'All spending' : cat.name;
  const left = p.limitPaise - p.spentPaise;
  const tint = levelColor(p, colors);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${name}: spent ${formatPaise(p.spentPaise)} of ${formatPaise(p.limitPaise)}, ${Math.round(p.ratio * 100)} percent. Edit limit`}
      testID={`budget-${p.id}`}
      style={({ pressed }) => [styles.card, { backgroundColor: colors.surface, opacity: pressed ? 0.85 : 1 }]}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 10 }}>
        {isOverall ? (
          <View style={[styles.overallIcon, { backgroundColor: colors.primarySoft }]}>
            <Ionicons name="pie-chart-outline" size={20} color={colors.primary} />
          </View>
        ) : (
          <CategoryIcon id={p.id} size={36} />
        )}
        <View style={{ flex: 1, marginLeft: 12 }}>
          <Text style={{ color: colors.text, fontWeight: '700', fontSize: big ? 17 : 15 }}>{name}</Text>
          <Text style={{ color: colors.textMuted, fontSize: 12 }}>Limit {formatPaise(p.limitPaise, { decimals: false })} a month</Text>
        </View>
        <Text style={{ color: tint, fontWeight: '800', fontSize: big ? 20 : 16 }}>{Math.round(p.ratio * 100)}%</Text>
      </View>
      <ProgressBar ratio={p.ratio} color={tint} testID={`budget-${p.id}-progress`} />
      <View style={{ flexDirection: 'row', marginTop: 8 }}>
        <Text style={{ flex: 1, color: colors.text }}>Spent {formatPaise(p.spentPaise, { decimals: false })}</Text>
        <Text style={{ color: left >= 0 ? colors.textMuted : colors.danger, fontWeight: left >= 0 ? '400' : '700' }}>
          {left >= 0 ? `${formatPaise(left, { decimals: false })} left` : `${formatPaise(-left, { decimals: false })} over`}
        </Text>
      </View>
    </Pressable>
  );
}

export function BudgetsScreen() {
  const { colors } = useTheme();
  const range = monthRange(Date.now());
  const { data: budgets } = useLive(listBudgets, [], ['budgets']);
  const { data: ledger } = useLive(() => ledgerBetween(range.start, range.end), [range.start], ['money', 'budgets']);
  const summary = useMemo(() => summarize(ledger ?? []), [ledger]);
  const progress = useMemo(() => budgetProgress(budgets ?? [], summary), [budgets, summary]);
  const overall = progress.find((p) => p.id === OVERALL_BUDGET);
  const perCat = progress.filter((p) => p.id !== OVERALL_BUDGET);

  const [editing, setEditing] = useState<string | null>(null); // budget id, or '' to pick a category
  const [pick, setPick] = useState<string>(OVERALL_BUDGET);
  const [amount, setAmount] = useState('');

  const openEdit = (id: string | null) => {
    const existing = budgets?.find((b) => b.id === id);
    setPick(id ?? '');
    setAmount(existing ? String(Math.round(existing.limitPaise / 100)) : '');
    setEditing(id ?? '');
  };

  const paise = parseRupees(amount);
  const save = async (remove = false) => {
    try {
      if (!pick) return;
      await setBudget(pick, remove ? null : paise);
      toast(remove ? 'Limit removed' : 'Limit saved');
      setEditing(null);
    } catch (e) {
      info('Could not save', errorText(e));
    }
  };
  const available = CATEGORIES.filter((c) => !NON_BUDGET.has(c.id) && !budgets?.some((b) => b.id === c.id));

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }} testID="screen-budgets">
      <TopBar title="Budgets" />
      <ScrollView contentContainerStyle={{ paddingBottom: 32 }}>
        <Text style={{ color: colors.textMuted, marginHorizontal: 16, marginTop: 12 }}>
          {monthLabel(range.start)} · spent {formatPaise(summary.spentPaise, { decimals: false })}
        </Text>
        {!smsAvailable() ? <Notice icon="logo-android" text="Alerts at 80% and 100% are sent as notifications in the Android app only." testID="budgets-android-only" /> : null}

        <SectionTitle>Monthly limit</SectionTitle>
        {overall ? (
          <BudgetCard p={overall} big onPress={() => openEdit(OVERALL_BUDGET)} />
        ) : (
          <Pressable
            onPress={() => openEdit(OVERALL_BUDGET)}
            accessibilityRole="button"
            accessibilityLabel="Set a monthly spending limit"
            testID="budget-set-overall"
            style={({ pressed }) => [styles.card, styles.addCard, { borderColor: colors.primary, opacity: pressed ? 0.8 : 1 }]}
          >
            <Ionicons name="add-circle-outline" size={22} color={colors.primary} />
            <Text style={{ color: colors.primary, fontWeight: '700', marginLeft: 8 }}>Set a monthly spending limit</Text>
          </Pressable>
        )}

        <SectionTitle>Category limits</SectionTitle>
        {perCat.length === 0 ? (
          <Empty icon="pricetags-outline" title="No category limits" body="Say “do not spend more than ₹5,000 on food” and get an alert at 80% and 100%." />
        ) : (
          perCat.map((p) => <BudgetCard key={p.id} p={p} onPress={() => openEdit(p.id)} />)
        )}
        <Button title="Add category limit" icon="add" variant="outline" onPress={() => openEdit(null)} style={{ marginHorizontal: 16, marginTop: 8 }} testID="budget-add-category" />
        <Text style={{ color: colors.textMuted, fontSize: 12, marginHorizontal: 16, marginTop: 16, lineHeight: 18 }}>
          Spend counts debits from your accounts and cash entries. Transfers, card bill payments and ATM withdrawals are not spend.
          Each limit alerts once at 80% and once at 100% per month.
        </Text>
      </ScrollView>

      <Sheet
        visible={editing != null}
        onClose={() => setEditing(null)}
        title={pick === OVERALL_BUDGET ? 'Monthly limit' : pick ? `${categoryOf(pick).name} limit` : 'Add category limit'}
        testID="budget-sheet"
      >
        <View style={{ paddingHorizontal: 20, paddingBottom: 12 }}>
          {editing === '' ? (
            <>
              <SectionTitle style={{ marginHorizontal: 0 }}>Category</SectionTitle>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
                {available.map((c) => (
                  <Chip key={c.id} label={c.name} icon={c.icon as IconName} color={c.color} selected={pick === c.id} onPress={() => setPick(c.id)} testID={`budget-pick-${c.id}`} />
                ))}
              </View>
            </>
          ) : null}
          <SectionTitle style={{ marginHorizontal: 0 }}>Do not spend more than</SectionTitle>
          <View style={[styles.amountRow, { borderColor: colors.border, backgroundColor: colors.surfaceAlt }]}>
            <Text style={{ color: colors.textMuted, fontSize: 22 }}>₹</Text>
            <TextInput
              value={amount}
              onChangeText={setAmount}
              keyboardType="number-pad"
              placeholder="0"
              placeholderTextColor={colors.textMuted}
              style={[styles.amountInput, { color: colors.text }]}
              accessibilityLabel="Limit in rupees"
              testID="budget-amount"
            />
            <Text style={{ color: colors.textMuted, flexShrink: 0 }} numberOfLines={1}>/ month</Text>
          </View>
          <Button title="Save limit" icon="checkmark" onPress={() => void save()} disabled={!pick || paise == null || paise <= 0} style={{ marginTop: 16 }} testID="budget-save" />
          {editing && budgets?.some((b) => b.id === editing) ? (
            <Button title="Remove limit" variant="text" icon="trash-outline" onPress={() => void save(true)} style={{ marginTop: 4 }} testID="budget-remove" />
          ) : null}
        </View>
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { marginHorizontal: 12, marginBottom: 10, padding: 14, borderRadius: 10 },
  addCard: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderStyle: 'dashed', minHeight: 56 },
  overallIcon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  amountRow: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 10, paddingHorizontal: 14 },
  amountInput: { flex: 1, minWidth: 0, fontSize: 24, fontWeight: '700', minHeight: 52, marginLeft: 8 },
});
