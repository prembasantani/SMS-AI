import { useNavigation } from '@react-navigation/native';
import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { CATEGORIES } from '../../core';
import { useLive } from '../../db/events';
import {
  budgetProgress,
  CASH_ACCOUNT_KEY,
  filterPickerAccounts,
  makeBudgetId,
  monthRange,
  OVERALL_BUDGET,
  parseBudgetId,
  parseRupees,
  summarize,
  type BudgetProgress,
} from '../../db/ledger';
import { smsAvailable } from '../../db/native';
import { ledgerBetween, listAccounts, listBudgets, setBudget, type AccountRow } from '../../db/repo';
import { displayAccountIssuer } from '../AccountCard';
import {
  Button,
  categoryOf,
  CategoryIcon,
  Chip,
  Empty,
  Ionicons,
  Notice,
  ProgressBar,
  SectionTitle,
  Sheet,
  TopBar,
  useCardStyle,
  type IconName,
} from '../components';
import { errorText, info, toast } from '../dialogs';
import { formatPaise, monthLabel } from '../format';
import { PressableScale } from '../motion';
import { useTheme } from '../theme';

const NON_BUDGET = new Set(['transfer', 'cash_withdrawal', 'salary', 'refund']);

function levelColor(p: BudgetProgress, colors: ReturnType<typeof useTheme>['colors']): string {
  return p.level === 100 ? colors.danger : p.level === 80 ? colors.warning : colors.success;
}

function accountDisplayLabel(key: string, accounts: AccountRow[]): string {
  if (key === CASH_ACCOUNT_KEY) return 'Cash';
  const a = accounts.find((x) => x.key === key);
  if (!a) return key;
  const base = displayAccountIssuer(a);
  return a.last && a.last !== '0000' ? `${base} ••${a.last}` : base;
}

function budgetTitle(id: string, accounts: AccountRow[]): { name: string; subtitle: string | null; categoryId: string | null; isOverall: boolean; hasAccounts: boolean } {
  const parsed = parseBudgetId(id);
  if (parsed.isOverall) return { name: 'All spending', subtitle: 'All accounts & cards', categoryId: null, isOverall: true, hasAccounts: false };
  const cat = parsed.categoryId ? categoryOf(parsed.categoryId) : null;
  if (parsed.accountKeys.length === 0) {
    return { name: cat?.name ?? id, subtitle: 'All accounts & cards', categoryId: parsed.categoryId, isOverall: false, hasAccounts: false };
  }
  const names = parsed.accountKeys.map((k) => accountDisplayLabel(k, accounts));
  return {
    name: names.join(', '),
    subtitle: cat ? `${cat.name} only` : 'All categories',
    categoryId: parsed.categoryId,
    isOverall: false,
    hasAccounts: true,
  };
}

function BudgetCard({
  p,
  accounts,
  onPress,
  big,
}: {
  p: BudgetProgress;
  accounts: AccountRow[];
  onPress: () => void;
  big?: boolean;
}) {
  const { colors } = useTheme();
  const cardStyle = useCardStyle();
  const meta = budgetTitle(p.id, accounts);
  const left = p.limitPaise - p.spentPaise;
  const tint = levelColor(p, colors);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${meta.name}: spent ${formatPaise(p.spentPaise)} of ${formatPaise(p.limitPaise)}, ${Math.round(p.ratio * 100)} percent. Edit limit`}
      testID={`budget-${p.id}`}
      style={({ pressed }) => [styles.card, cardStyle, { opacity: pressed ? 0.85 : 1 }]}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 10 }}>
        {meta.isOverall ? (
          <View style={[styles.overallIcon, { backgroundColor: colors.primarySoft }]}>
            <Ionicons name="pie-chart-outline" size={20} color={colors.onPrimarySoft} />
          </View>
        ) : meta.categoryId ? (
          <CategoryIcon id={meta.categoryId} size={36} />
        ) : (
          <View style={[styles.overallIcon, { backgroundColor: colors.primarySoft }]}>
            <Ionicons name="card-outline" size={20} color={colors.onPrimarySoft} />
          </View>
        )}
        <View style={{ flex: 1, marginLeft: 12, marginRight: 8 }}>
          <Text style={{ color: colors.text, fontWeight: '700', fontSize: big ? 17 : 15 }} numberOfLines={2}>
            {meta.name}
          </Text>
          <Text style={{ color: colors.textMuted, fontSize: 12 }} numberOfLines={1}>
            {meta.subtitle ? `${meta.subtitle} · ` : ''}Limit {formatPaise(p.limitPaise, { decimals: false })} / mo
          </Text>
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
  const nav = useNavigation();
  const { colors, fonts } = useTheme();
  const cardStyle = useCardStyle();
  const range = monthRange(Date.now());
  const { data: budgets } = useLive(listBudgets, [], ['budgets']);
  const { data: accounts } = useLive(listAccounts, [], ['money', 'settings']);
  const { data: ledger } = useLive(() => ledgerBetween(range.start, range.end), [range.start], ['money', 'budgets']);
  const summary = useMemo(() => summarize(ledger ?? []), [ledger]);

  const acctList = useMemo(() => accounts ?? [], [accounts]);
  const pickerAccounts = useMemo(() => filterPickerAccounts(acctList), [acctList]);

  const expandAccount = useMemo(() => {
    return (k: string) => {
      if (k === CASH_ACCOUNT_KEY) return [CASH_ACCOUNT_KEY];
      const a = acctList.find((x) => x.key === k);
      if (!a) return [k];
      return [...new Set([a.key, ...a.mergedKeys, ...a.linkedCards])];
    };
  }, [acctList]);

  const progress = useMemo(
    () => budgetProgress(budgets ?? [], summary, ledger ?? [], expandAccount),
    [budgets, summary, ledger, expandAccount],
  );
  const overall = progress.find((p) => p.id === OVERALL_BUDGET);
  const perAccount = progress.filter((p) => parseBudgetId(p.id).accountKeys.length > 0);
  const perCat = progress.filter((p) => p.id !== OVERALL_BUDGET && parseBudgetId(p.id).accountKeys.length === 0);

  // Total budget: overall limit when set, otherwise the sum of all configured limits.
  const totalBudgetPaise = useMemo(() => {
    const list = budgets ?? [];
    if (list.length === 0) return 0;
    return overall ? overall.limitPaise : list.reduce((s, b) => s + b.limitPaise, 0);
  }, [budgets, overall]);

  const [sheetOpen, setSheetOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [scopeAll, setScopeAll] = useState(true);
  const [selectedAccounts, setSelectedAccounts] = useState<string[]>([]);
  const [selectedCat, setSelectedCat] = useState<string | null>(null);
  const [amount, setAmount] = useState('');

  const openAdd = () => {
    setEditingId(null);
    setScopeAll(true);
    setSelectedAccounts([]);
    setSelectedCat(null);
    setAmount('');
    setSheetOpen(true);
  };

  const openEdit = (id: string) => {
    const existing = budgets?.find((b) => b.id === id);
    const parsed = parseBudgetId(id);
    setEditingId(id);
    setScopeAll(parsed.accountKeys.length === 0);
    setSelectedAccounts(parsed.accountKeys);
    setSelectedCat(parsed.categoryId);
    setAmount(existing ? String(Math.round(existing.limitPaise / 100)) : '');
    setSheetOpen(true);
  };

  const toggleAccount = (key: string) => {
    setScopeAll(false);
    setSelectedAccounts((cur) => (cur.includes(key) ? cur.filter((k) => k !== key) : [...cur, key]));
  };

  const targetId = useMemo(
    () => makeBudgetId(scopeAll ? [] : selectedAccounts, selectedCat),
    [scopeAll, selectedAccounts, selectedCat],
  );
  const paise = parseRupees(amount);
  const canSave = (scopeAll || selectedAccounts.length > 0) && paise != null && paise > 0;

  const save = async (remove = false) => {
    try {
      if (remove) {
        if (editingId) await setBudget(editingId, null);
        toast('Limit removed');
      } else {
        if (!canSave) return;
        if (editingId && editingId !== targetId) await setBudget(editingId, null);
        await setBudget(targetId, paise);
        toast('Limit saved');
      }
      setSheetOpen(false);
    } catch (e) {
      info('Could not save', errorText(e));
    }
  };

  const budgetableCats = CATEGORIES.filter((c) => !NON_BUDGET.has(c.id));

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }} testID="screen-budgets">
      <TopBar title="Budgets" />
      <ScrollView contentContainerStyle={{ paddingBottom: 32 }}>
        <PressableScale
          onPress={() => nav.navigate('Analytics', { granularity: 'month', monthStart: range.start, showPayments: true })}
          accessibilityRole="button"
          accessibilityLabel={`${monthLabel(range.start)} spent ${formatPaise(summary.spentPaise, { decimals: false })}. Tap to view every payment in Analytics`}
          testID="budgets-month-spent"
          style={[styles.summaryStrip, cardStyle]}
        >
          <View style={{ flex: 1 }}>
            <Text style={{ color: colors.textMuted, fontSize: 12, fontWeight: '600' }}>
              {monthLabel(range.start)} · spent
            </Text>
            <Text style={[fonts.display, { color: colors.text, fontSize: 22, marginTop: 2 }]}>
              {formatPaise(summary.spentPaise, { decimals: false })}
            </Text>
            {totalBudgetPaise > 0 ? (
              <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 2 }} testID="budgets-total-limit">
                Total budget {formatPaise(totalBudgetPaise, { decimals: false })} / month
              </Text>
            ) : null}
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Text style={{ color: colors.primary, fontSize: 12, fontWeight: '700', marginRight: 4 }}>Payments</Text>
            <Ionicons name="chevron-forward" size={16} color={colors.primary} />
          </View>
        </PressableScale>

        {!smsAvailable() ? <Notice icon="logo-android" text="Alerts at 80% and 100% are sent as notifications in the Android app only." testID="budgets-android-only" /> : null}

        <SectionTitle>Monthly limit</SectionTitle>
        {overall ? (
          <BudgetCard p={overall} accounts={acctList} big onPress={() => openEdit(OVERALL_BUDGET)} />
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

        {perAccount.length > 0 ? (
          <>
            <SectionTitle>Accounts & cards</SectionTitle>
            {perAccount.map((p) => (
              <BudgetCard key={p.id} p={p} accounts={acctList} onPress={() => openEdit(p.id)} />
            ))}
          </>
        ) : null}

        <SectionTitle>Category limits</SectionTitle>
        {perCat.length === 0 ? (
          <Empty icon="pricetags-outline" title="No category limits" body="Say “do not spend more than ₹5,000 on food” and get an alert at 80% and 100%." />
        ) : (
          perCat.map((p) => <BudgetCard key={p.id} p={p} accounts={acctList} onPress={() => openEdit(p.id)} />)
        )}

        <Button
          title="Add budget"
          icon="add"
          onPress={openAdd}
          style={{ marginHorizontal: 16, marginTop: 10 }}
          testID="budget-add"
        />
        <Text style={{ color: colors.textMuted, fontSize: 12, marginHorizontal: 16, marginTop: 16, lineHeight: 18 }}>
          Spend counts debits from your accounts, cards and cash entries. Transfers, card bill payments and ATM withdrawals are excluded.
          Each limit alerts once at 80% and once at 100% per month.
        </Text>
      </ScrollView>

      <Sheet
        visible={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title={editingId ? 'Edit budget' : 'Add budget'}
        testID="budget-sheet"
      >
        <ScrollView style={{ maxHeight: 520 }} contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 16 }}>
          <SectionTitle style={{ marginHorizontal: 0 }}>Accounts & cards</SectionTitle>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            <Chip
              label="All"
              icon="layers-outline"
              selected={scopeAll}
              onPress={() => {
                setScopeAll(true);
                setSelectedAccounts([]);
              }}
              testID="budget-scope-all"
            />
            {pickerAccounts.map((a) => {
              const sel = !scopeAll && selectedAccounts.includes(a.key);
              return (
                <Chip
                  key={a.key}
                  label={accountDisplayLabel(a.key, acctList)}
                  icon={a.kind === 'credit_card' ? 'card-outline' : 'business-outline'}
                  selected={sel}
                  onPress={() => toggleAccount(a.key)}
                  testID={`budget-acct-${a.key}`}
                />
              );
            })}
            <Chip
              label="Cash"
              icon="cash-outline"
              selected={!scopeAll && selectedAccounts.includes(CASH_ACCOUNT_KEY)}
              onPress={() => toggleAccount(CASH_ACCOUNT_KEY)}
              testID="budget-acct-cash"
            />
          </View>

          <SectionTitle style={{ marginHorizontal: 0 }}>Category (optional)</SectionTitle>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            <Chip
              label="All categories"
              icon="apps-outline"
              selected={selectedCat == null}
              onPress={() => setSelectedCat(null)}
              testID="budget-cat-all"
            />
            {budgetableCats.map((c) => (
              <Chip
                key={c.id}
                label={c.name}
                icon={c.icon as IconName}
                color={c.color}
                selected={selectedCat === c.id}
                onPress={() => setSelectedCat(c.id)}
                testID={`budget-pick-${c.id}`}
              />
            ))}
          </View>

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
          <Button
            title="Save budget"
            icon="checkmark"
            onPress={() => void save()}
            disabled={!canSave}
            style={{ marginTop: 16 }}
            testID="budget-save"
          />
          {editingId && budgets?.some((b) => b.id === editingId) ? (
            <Button
              title="Remove budget"
              variant="text"
              icon="trash-outline"
              onPress={() => void save(true)}
              style={{ marginTop: 4 }}
              testID="budget-remove"
            />
          ) : null}
        </ScrollView>
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  summaryStrip: { flexDirection: 'row', alignItems: 'center', marginHorizontal: 12, marginTop: 12, paddingHorizontal: 16, paddingVertical: 14 },
  card: { marginHorizontal: 12, marginBottom: 10, padding: 14, borderRadius: 12 },
  addCard: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderStyle: 'dashed', minHeight: 56 },
  overallIcon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  amountRow: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 10, paddingHorizontal: 14 },
  amountInput: { flex: 1, minWidth: 0, fontSize: 24, fontWeight: '700', minHeight: 52, marginLeft: 8 },
});
