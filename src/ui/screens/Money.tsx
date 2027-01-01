import { useNavigation } from '@react-navigation/native';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useLive } from '../../db/events';
import { CASH_ACCOUNT_KEY, monthRange, spendByAccount, summarize } from '../../db/ledger';
import { latestTxnAt, ledgerBetween, listAccounts, needsReviewCount, type AccountRow } from '../../db/repo';
import { AccountCard } from '../AccountCard';
import { categoryOf, CategoryIcon, Empty, IconButton, Ionicons, ProgressBar, SectionTitle, TopBar } from '../components';
import { formatPaise, monthLabel } from '../format';
import { SyncBanner } from '../SyncBanner';
import { useTheme } from '../theme';

export function MonthSwitcher({ offset, setOffset, testID }: { offset: number; setOffset: (n: number) => void; testID?: string }) {
  const { colors } = useTheme();
  const range = monthRange(Date.now(), offset);
  return (
    <View style={styles.month} testID={testID}>
      <IconButton icon="chevron-back" label="Previous month" onPress={() => setOffset(offset - 1)} testID={`${testID}-prev`} />
      <Text style={{ color: colors.text, fontWeight: '700', fontSize: 15, minWidth: 130, textAlign: 'center' }} accessibilityLiveRegion="polite">
        {monthLabel(range.start)}
      </Text>
      <IconButton icon="chevron-forward" label="Next month" onPress={() => setOffset(offset + 1)} disabled={offset >= 0} testID={`${testID}-next`} />
    </View>
  );
}

export function MoneyScreen() {
  const nav = useNavigation();
  const { colors } = useTheme();
  const [offset, setOffset] = useState(0);
  const range = monthRange(Date.now(), offset);

  const { data: accounts } = useLive(listAccounts, [], ['money']);
  const { data: ledger } = useLive(() => ledgerBetween(range.start, range.end), [range.start], ['money']);
  const { data: reviewCount } = useLive(needsReviewCount, [], ['money']);

  // Open on the latest month with activity when the current month has none (e.g. early in a month, or sample data).
  const pickedStart = useRef(false);
  useEffect(() => {
    if (pickedStart.current || ledger === undefined) return;
    pickedStart.current = true;
    if (offset !== 0 || ledger.length > 0) return;
    void latestTxnAt().then((t) => {
      if (t == null) return;
      const now = new Date();
      const d = new Date(t);
      const diff = (d.getFullYear() - now.getFullYear()) * 12 + d.getMonth() - now.getMonth();
      if (diff < 0) setOffset(diff);
    });
  }, [ledger, offset]);

  const summary = useMemo(() => summarize(ledger ?? []), [ledger]);
  const perAccount = useMemo(() => spendByAccount(ledger ?? [], range), [ledger, range.start]); // eslint-disable-line react-hooks/exhaustive-deps
  const cashSpent = perAccount.get(CASH_ACCOUNT_KEY) ?? 0;

  const groups: { title: string; items: AccountRow[] }[] = [
    { title: 'Bank accounts', items: (accounts ?? []).filter((a) => a.kind === 'bank') },
    { title: 'Wallets', items: (accounts ?? []).filter((a) => a.kind === 'wallet') },
    { title: 'Credit cards', items: (accounts ?? []).filter((a) => a.kind === 'credit_card') },
  ];

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }} testID="screen-money">
      <TopBar
        title="Money"
        right={<IconButton icon="add-circle-outline" label="Add cash entry" onPress={() => nav.navigate('Cash')} testID="add-cash" />}
      />
      <SyncBanner />
      <ScrollView contentContainerStyle={{ paddingBottom: 32 }}>
        <MonthSwitcher offset={offset} setOffset={setOffset} testID="money-month" />
        <View style={[styles.summary, { backgroundColor: colors.surface }]} testID="money-summary">
          <View style={{ flex: 1 }}>
            <Text style={{ color: colors.textMuted, fontSize: 12 }}>Spent</Text>
            <Text style={[styles.big, { color: colors.danger }]} testID="money-spent">{formatPaise(summary.spentPaise)}</Text>
          </View>
          <View style={{ flex: 1, alignItems: 'flex-end' }}>
            <Text style={{ color: colors.textMuted, fontSize: 12 }}>Received</Text>
            <Text style={[styles.big, { color: colors.success }]} testID="money-income">{formatPaise(summary.incomePaise)}</Text>
          </View>
        </View>
        {summary.cashWithdrawnPaise > 0 ? (
          <Text style={{ color: colors.textMuted, fontSize: 12, marginHorizontal: 16, marginTop: 6 }}>
            Cash withdrawn {formatPaise(summary.cashWithdrawnPaise)} (not counted as spend; add cash spends as cash entries)
          </Text>
        ) : null}

        {reviewCount ? (
          <Pressable
            onPress={() => nav.navigate('NeedsReview')}
            accessibilityRole="button"
            accessibilityLabel={`Needs review: ${reviewCount} transactions without an account`}
            testID="needs-review"
            style={({ pressed }) => [styles.review, { backgroundColor: `${colors.warning}22`, opacity: pressed ? 0.8 : 1 }]}
          >
            <Ionicons name="help-buoy-outline" size={22} color={colors.warning} />
            <View style={{ flex: 1, marginLeft: 10 }}>
              <Text style={{ color: colors.text, fontWeight: '700' }}>Needs review · {reviewCount}</Text>
              <Text style={{ color: colors.textMuted, fontSize: 12 }}>Transactions that could not be tied to an account</Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />
          </Pressable>
        ) : null}

        {accounts && accounts.length === 0 ? (
          <Empty icon="wallet-outline" title="No accounts yet" body="Accounts appear from bank, card and wallet messages once they are imported." />
        ) : null}

        {groups.map((g) =>
          g.items.length ? (
            <View key={g.title}>
              <SectionTitle>{g.title}</SectionTitle>
              {g.items.map((a) => (
                <AccountCard key={a.key} a={a} spentPaise={perAccount.get(a.key)} onPress={() => nav.navigate('Statement', { accountKey: a.key })} />
              ))}
            </View>
          ) : null,
        )}

        <SectionTitle>Cash</SectionTitle>
        <Pressable
          onPress={() => nav.navigate('Statement', { accountKey: CASH_ACCOUNT_KEY })}
          accessibilityRole="button"
          accessibilityLabel={`Cash entries. Spent ${formatPaise(cashSpent)} this month`}
          testID="account-cash"
          style={({ pressed }) => [styles.cash, { backgroundColor: colors.surface, borderColor: colors.border, opacity: pressed ? 0.85 : 1 }]}
        >
          <CategoryIcon id="cash_withdrawal" size={36} />
          <View style={{ flex: 1, marginLeft: 12 }}>
            <Text style={{ color: colors.text, fontWeight: '700' }}>Cash</Text>
            <Text style={{ color: colors.textMuted, fontSize: 12 }}>Entered by you · spent {formatPaise(cashSpent)} this month</Text>
          </View>
          <IconButton icon="add" label="Add cash entry" onPress={() => nav.navigate('Cash')} testID="add-cash-inline" />
        </Pressable>

        <SectionTitle>Spending by category</SectionTitle>
        {summary.byCategory.length === 0 ? (
          <Text style={{ color: colors.textMuted, marginHorizontal: 16 }}>No spending in {monthLabel(range.start)}.</Text>
        ) : (
          <View style={[styles.cats, { backgroundColor: colors.surface }]}>
            {summary.byCategory.map((c) => {
              const cat = categoryOf(c.categoryId);
              const share = summary.spentPaise > 0 ? c.paise / summary.spentPaise : 0;
              return (
                <Pressable
                  key={c.categoryId}
                  onPress={() => nav.navigate('Category', { categoryId: c.categoryId, monthStart: range.start })}
                  accessibilityRole="button"
                  accessibilityLabel={`${cat.name}: ${formatPaise(c.paise)}, ${Math.round(share * 100)} percent, ${c.count} transactions`}
                  testID={`category-${c.categoryId}`}
                  style={({ pressed }) => [styles.catRow, pressed && { backgroundColor: colors.surfaceAlt }]}
                >
                  <CategoryIcon id={c.categoryId} size={36} />
                  <View style={{ flex: 1, marginLeft: 12 }}>
                    <View style={{ flexDirection: 'row', marginBottom: 6 }}>
                      <Text style={{ flex: 1, color: colors.text, fontWeight: '600' }}>{cat.name}</Text>
                      <Text style={{ color: colors.text, fontWeight: '700' }}>{formatPaise(c.paise, { decimals: false })}</Text>
                    </View>
                    <ProgressBar ratio={share} color={cat.color} />
                  </View>
                </Pressable>
              );
            })}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  month: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  summary: { flexDirection: 'row', marginHorizontal: 12, padding: 16, borderRadius: 10 },
  big: { fontSize: 22, fontWeight: '800', marginTop: 2 },
  review: { flexDirection: 'row', alignItems: 'center', marginHorizontal: 12, marginTop: 12, padding: 12, borderRadius: 10, minHeight: 56 },
  cash: { flexDirection: 'row', alignItems: 'center', marginHorizontal: 12, paddingLeft: 14, paddingVertical: 8, borderRadius: 6, borderWidth: StyleSheet.hairlineWidth },
  cats: { marginHorizontal: 12, borderRadius: 10, paddingVertical: 4 },
  catRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 10, minHeight: 56 },
});
