import { useNavigation } from '@react-navigation/native';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { isDebitCardKey } from '../../core/accounts';
import { useLive } from '../../db/events';
import { CASH_ACCOUNT_KEY, monthRange, spendByAccount, summarize } from '../../db/ledger';
import { latestTxnAt, ledgerBetween, listAccounts } from '../../db/repo';
import { AccountCard } from '../AccountCard';
import { BalanceSheet, LinkSheet } from '../AccountSheets';
import { categoryOf, CategoryIcon, Empty, IconButton, Ionicons, ProgressBar, SectionTitle, TopBar, useCardStyle } from '../components';
import { accountBalances, unassignedCount, type AccountRowV2 } from '../data';
import { formatPaise, monthLabel } from '../format';
import { EnterView, PressableScale } from '../motion';
import { SyncBanner } from '../SyncBanner';
import { useTheme } from '../theme';

export function MonthSwitcher({ offset, setOffset, testID }: { offset: number; setOffset: (n: number) => void; testID?: string }) {
  const { colors, fonts } = useTheme();
  const range = monthRange(Date.now(), offset);
  return (
    <View style={styles.month} testID={testID}>
      <IconButton icon="chevron-back" label="Previous month" onPress={() => setOffset(offset - 1)} testID={`${testID}-prev`} />
      <Text style={[fonts.heading, { color: colors.text, fontSize: 15, minWidth: 140, textAlign: 'center', letterSpacing: 0 }]} accessibilityLiveRegion="polite">
        {monthLabel(range.start)}
      </Text>
      <IconButton icon="chevron-forward" label="Next month" onPress={() => setOffset(offset + 1)} disabled={offset >= 0} testID={`${testID}-next`} />
    </View>
  );
}

/** Quiet row at the end of the accounts: transactions no account could be picked for. */
function UnassignedRow({ count, onPress }: { count: number; onPress: () => void }) {
  const { colors } = useTheme();
  const card = useCardStyle();
  return (
    <PressableScale
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Unassigned: ${count} transactions without an account. Opens the list`}
      testID="unassigned"
      style={[styles.quiet, card, { backgroundColor: colors.bg, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, elevation: 0, shadowOpacity: 0 }]}
    >
      <Ionicons name="file-tray-outline" size={20} color={colors.textMuted} />
      <Text style={{ color: colors.textMuted, marginLeft: 10, flex: 1 }}>
        Unassigned <Text style={{ color: colors.text }}>· {count}</Text>
      </Text>
      <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
    </PressableScale>
  );
}

export function MoneyScreen() {
  const nav = useNavigation();
  const { colors, fonts, radii } = useTheme();
  const cardStyle = useCardStyle();
  const [offset, setOffset] = useState(0);
  const [balanceFor, setBalanceFor] = useState<AccountRowV2 | null>(null);
  const [linkFor, setLinkFor] = useState<AccountRowV2 | null>(null);
  const range = monthRange(Date.now(), offset);

  const { data: accounts } = useLive(() => listAccounts() as Promise<AccountRowV2[]>, [], ['money']);
  const { data: balances } = useLive(() => accountBalances(), [], ['money', 'settings']);
  const { data: ledger } = useLive(() => ledgerBetween(range.start, range.end), [range.start], ['money']);
  const { data: unassigned } = useLive(unassignedCount, [], ['money']);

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

  const all = accounts ?? [];
  const banks = all.filter((a) => a.kind === 'bank' && !isDebitCardKey(a.key));
  const bankKeys = new Set(banks.map((b) => b.key));
  const debitCards = all.filter((a) => isDebitCardKey(a.key));
  // debit cards linked to a known bank account nest under it; the rest stand alone
  const nested = new Map<string, AccountRowV2[]>();
  for (const c of debitCards) if (c.linkedTo && bankKeys.has(c.linkedTo)) nested.set(c.linkedTo, [...(nested.get(c.linkedTo) ?? []), c]);
  const loose = debitCards.filter((c) => !(c.linkedTo && bankKeys.has(c.linkedTo)));

  const groups: { title: string; items: AccountRowV2[] }[] = [
    { title: 'Bank accounts', items: [...banks, ...loose] },
    { title: 'Credit cards', items: all.filter((a) => a.kind === 'credit_card') },
    { title: 'Wallets', items: all.filter((a) => a.kind === 'wallet') },
  ];

  const spent = summary.spentPaise;
  const income = summary.incomePaise;
  const ratio = spent + income > 0 ? spent / (spent + income) : 0;
  let enterIndex = 0;

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }} testID="screen-money">
      <TopBar title="Money" right={<IconButton icon="add-circle-outline" label="Add cash entry" onPress={() => nav.navigate('Cash')} testID="add-cash" />} />
      <SyncBanner />
      <ScrollView contentContainerStyle={{ paddingBottom: 36 }}>
        <MonthSwitcher offset={offset} setOffset={setOffset} testID="money-month" />
        <EnterView style={[styles.hero, { backgroundColor: colors.accent, borderRadius: radii.card + 4 }]} testID="money-summary">
          <Text style={[styles.heroLabel, { color: colors.onAccent }]}>Spent in {monthLabel(range.start).split(' ')[0]}</Text>
          <Text style={[fonts.display, styles.heroBig, { color: colors.onAccent }]} testID="money-spent">
            {formatPaise(spent, { decimals: false })}
          </Text>
          <View style={[styles.split, { backgroundColor: `${colors.onAccent}33` }]}>
            <View style={{ width: `${Math.round(ratio * 100)}%`, backgroundColor: colors.onAccent, borderRadius: 3 }} />
          </View>
          <View style={{ flexDirection: 'row', marginTop: 10 }}>
            <Text style={{ color: colors.onAccent, opacity: 0.85, flex: 1, fontSize: 13 }}>Received</Text>
            <Text style={[fonts.heading, { color: colors.onAccent, fontSize: 15, letterSpacing: 0 }]} testID="money-income">
              {formatPaise(income, { decimals: false })}
            </Text>
          </View>
          {summary.cashWithdrawnPaise > 0 ? (
            <Text style={{ color: colors.onAccent, opacity: 0.8, fontSize: 12, marginTop: 6 }}>
              Cash withdrawn {formatPaise(summary.cashWithdrawnPaise, { decimals: false })}, not counted as spend
            </Text>
          ) : null}
        </EnterView>

        {accounts && accounts.length === 0 ? (
          <Empty icon="wallet-outline" title="No accounts yet" body="Accounts appear from bank, card and wallet messages once they are imported." />
        ) : null}

        {groups.map((g) =>
          g.items.length ? (
            <View key={g.title}>
              <SectionTitle>{g.title}</SectionTitle>
              {g.items.map((a) => (
                <EnterView key={a.key} index={enterIndex++}>
                  <AccountCard
                    a={a}
                    balance={balances?.get(a.key)}
                    cards={nested.get(a.key)}
                    onPress={() => nav.navigate('Statement', { accountKey: a.key })}
                    onSetBalance={() => setBalanceFor(a)}
                    onLink={setLinkFor}
                  />
                </EnterView>
              ))}
            </View>
          ) : null,
        )}

        <SectionTitle>Cash</SectionTitle>
        <PressableScale
          onPress={() => nav.navigate('Statement', { accountKey: CASH_ACCOUNT_KEY })}
          accessibilityRole="button"
          accessibilityLabel={`Cash entries. Spent ${formatPaise(cashSpent)} this month`}
          testID="account-cash"
          style={[styles.cash, cardStyle]}
        >
          <CategoryIcon id="cash_withdrawal" size={40} />
          <View style={{ flex: 1, marginLeft: 12 }}>
            <Text style={[fonts.heading, { color: colors.text, fontSize: 16, letterSpacing: 0 }]}>Cash</Text>
            <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 2 }}>Entered by you · spent {formatPaise(cashSpent, { decimals: false })} this month</Text>
          </View>
          <IconButton icon="add" label="Add cash entry" onPress={() => nav.navigate('Cash')} testID="add-cash-inline" color={colors.primary} />
        </PressableScale>

        {unassigned ? <UnassignedRow count={unassigned} onPress={() => nav.navigate('NeedsReview')} /> : null}

        <SectionTitle>Spending by category</SectionTitle>
        {summary.byCategory.length === 0 ? (
          <Text style={{ color: colors.textMuted, marginHorizontal: 16 }}>No spending in {monthLabel(range.start)}.</Text>
        ) : (
          <View style={[styles.cats, cardStyle]}>
            {summary.byCategory.map((c) => {
              const cat = categoryOf(c.categoryId);
              const share = spent > 0 ? c.paise / spent : 0;
              return (
                <PressableScale
                  key={c.categoryId}
                  onPress={() => nav.navigate('Category', { categoryId: c.categoryId, monthStart: range.start })}
                  accessibilityRole="button"
                  accessibilityLabel={`${cat.name}: ${formatPaise(c.paise)}, ${Math.round(share * 100)} percent, ${c.count} transactions`}
                  testID={`category-${c.categoryId}`}
                  scaleTo={0.985}
                  pressedStyle={{ backgroundColor: colors.surfaceAlt }}
                  style={styles.catRow}
                >
                  <CategoryIcon id={c.categoryId} size={38} />
                  <View style={{ flex: 1, marginLeft: 12 }}>
                    <View style={{ flexDirection: 'row', marginBottom: 7 }}>
                      <Text style={{ flex: 1, color: colors.text, fontWeight: '600' }}>{cat.name}</Text>
                      <Text style={{ color: colors.text, fontWeight: '800' }}>{formatPaise(c.paise, { decimals: false })}</Text>
                    </View>
                    <ProgressBar ratio={share} color={cat.color} height={6} />
                  </View>
                </PressableScale>
              );
            })}
          </View>
        )}
      </ScrollView>
      <BalanceSheet account={balanceFor} balance={balanceFor ? balances?.get(balanceFor.key) : undefined} onClose={() => setBalanceFor(null)} />
      <LinkSheet card={linkFor} banks={banks} onClose={() => setLinkFor(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  month: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  hero: { marginHorizontal: 12, padding: 18 },
  heroLabel: { fontSize: 13, opacity: 0.85, fontWeight: '600' },
  heroBig: { fontSize: 36, marginTop: 2 },
  split: { height: 6, borderRadius: 3, marginTop: 14, overflow: 'hidden', flexDirection: 'row' },
  quiet: { flexDirection: 'row', alignItems: 'center', marginHorizontal: 12, marginTop: 12, paddingHorizontal: 14, minHeight: 52 },
  cash: { flexDirection: 'row', alignItems: 'center', marginHorizontal: 12, paddingLeft: 14, paddingVertical: 10 },
  cats: { marginHorizontal: 12, paddingVertical: 4, overflow: 'hidden' },
  catRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 10, minHeight: 58 },
});
