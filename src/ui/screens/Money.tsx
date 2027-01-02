import { useNavigation } from '@react-navigation/native';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { isDebitCardKey } from '../../core/accounts';
import { useLive } from '../../db/events';
import { CASH_ACCOUNT_KEY, computePortfolioSummary, computeSectionTotals, hasAccountActivity, monthRange, spendByAccount } from '../../db/ledger';
import { latestTxnAt, ledgerBetween, listAccounts, listPendingManualMatches, resolveManualMatch } from '../../db/repo';
import { AccountCard } from '../AccountCard';
import { ClubAccountsSheet, LinkSheet } from '../AccountSheets';
import { Button, CategoryIcon, Empty, IconButton, Ionicons, SectionTitle, TopBar, useCardStyle } from '../components';
import { accountBalances, unassignedCount, type AccountRowV2 } from '../data';
import { formatPaise, monthLabel } from '../format';
import { EnterView, PressableScale } from '../motion';
import { SyncBanner } from '../SyncBanner';
import { RecalculateSheet } from '../RecalculateSheet';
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
  const [linkFor, setLinkFor] = useState<AccountRowV2 | null>(null);
  const [clubFor, setClubFor] = useState<AccountRowV2 | null>(null);
  const [recalcOpen, setRecalcOpen] = useState(false);
  const range = monthRange(Date.now(), offset);

  const { data: accounts } = useLive(() => listAccounts() as Promise<AccountRowV2[]>, [], ['money']);
  const { data: balances } = useLive(() => accountBalances(), [], ['money', 'settings']);
  const { data: ledger } = useLive(() => ledgerBetween(range.start, range.end), [range.start], ['money']);
  const { data: unassigned } = useLive(unassignedCount, [], ['money']);
  const { data: manualMatches } = useLive(listPendingManualMatches, [], ['money', 'settings']);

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

  const perAccount = useMemo(() => spendByAccount(ledger ?? [], range), [ledger, range.start]); // eslint-disable-line react-hooks/exhaustive-deps
  const cashSpent = perAccount.get(CASH_ACCOUNT_KEY) ?? 0;

  const rawAll = accounts ?? [];
  const all = rawAll.filter((a) => a.linkedTo || hasAccountActivity(a, rawAll, balances?.get(a.key)));
  const banks = all.filter((a) => a.kind === 'bank' && !isDebitCardKey(a.key));
  const bankKeys = new Set(banks.map((b) => b.key));
  const debitCards = all.filter((a) => isDebitCardKey(a.key));
  // debit cards linked to a known bank account nest under it; the rest stand alone
  const nested = new Map<string, AccountRowV2[]>();
  for (const c of debitCards) if (c.linkedTo && bankKeys.has(c.linkedTo)) nested.set(c.linkedTo, [...(nested.get(c.linkedTo) ?? []), c]);
  const loose = debitCards.filter((c) => !(c.linkedTo && bankKeys.has(c.linkedTo)));
  const loans = all.filter((a) => a.kind === 'loan');
  const cards = all.filter((a) => a.kind === 'credit_card');
  const wallets = all.filter((a) => a.kind === 'wallet');

  const portfolioInputs = useMemo(
    () =>
      all.map((a) => {
        const b = balances?.get(a.key);
        return {
          kind: a.kind,
          linkedTo: a.linkedTo && bankKeys.has(a.linkedTo) ? a.linkedTo : null,
          balancePaise: b?.balancePaise ?? null,
          outstandingPaise: b?.outstandingPaise ?? null,
        };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [all, balances],
  );
  const portfolio = useMemo(() => computePortfolioSummary(portfolioInputs), [portfolioInputs]);
  const sectionTotals = useMemo(() => computeSectionTotals(portfolioInputs), [portfolioInputs]);

  const fmtSectionTotal = (kind: 'bank' | 'credit_card' | 'loan' | 'wallet'): React.ReactNode => {
    if (kind === 'bank' && sectionTotals.bankPaise != null) {
      const v = sectionTotals.bankPaise;
      return (
        <Text style={[fonts.heading, { color: v < 0 ? colors.danger : colors.text, fontSize: 13, letterSpacing: 0, marginTop: 14, marginRight: 8 }]} testID="section-total-bank">
          {formatPaise(v, { decimals: false })}
        </Text>
      );
    }
    if (kind === 'credit_card') {
      const owed = sectionTotals.cardOwedPaise;
      if (owed == null) return null;
      const text = `${owed > 0 ? '−' : ''}${formatPaise(owed, { decimals: false })}`;
      return (
        <Text
          style={[fonts.heading, { color: owed != null && owed > 0 ? colors.danger : colors.textMuted, fontSize: 13, letterSpacing: 0, marginTop: 14, marginRight: 8 }]}
          testID="section-total-credit_card"
        >
          {text}
        </Text>
      );
    }
    if (kind === 'loan' && sectionTotals.loanOwedPaise != null) {
      const v = sectionTotals.loanOwedPaise;
      return (
        <Text style={[fonts.heading, { color: v > 0 ? colors.danger : colors.text, fontSize: 13, letterSpacing: 0, marginTop: 14, marginRight: 8 }]} testID="section-total-loan">
          {v > 0 ? `−${formatPaise(v, { decimals: false })}` : formatPaise(0, { decimals: false })}
        </Text>
      );
    }
    if (kind === 'wallet' && sectionTotals.walletPaise != null) {
      const v = sectionTotals.walletPaise;
      return (
        <Text style={[fonts.heading, { color: v < 0 ? colors.danger : colors.text, fontSize: 13, letterSpacing: 0, marginTop: 14, marginRight: 8 }]} testID="section-total-wallet">
          {formatPaise(v, { decimals: false })}
        </Text>
      );
    }
    return null;
  };

  const groups: { kind: 'bank' | 'credit_card' | 'loan' | 'wallet'; title: string; items: AccountRowV2[] }[] = [
    { kind: 'bank', title: 'Savings & Debit Accounts', items: [...banks, ...loose] },
    { kind: 'credit_card', title: 'Credit Cards', items: cards },
    { kind: 'loan', title: 'Loan Accounts', items: loans },
    { kind: 'wallet', title: 'Wallets', items: wallets },
  ];

  const netNeg = portfolio.netWorthPaise < 0;
  let enterIndex = 0;

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }} testID="screen-money">
      <TopBar title="Money" right={<IconButton icon="add-circle-outline" label="Add entry" onPress={() => nav.navigate('Cash')} testID="add-cash" />} />
      <SyncBanner />
      <ScrollView contentContainerStyle={{ paddingTop: 10, paddingBottom: 36 }}>
        {(manualMatches ?? []).map((mm) => (
          <View
            key={`${mm.smsTxnId}:${mm.manualTxnId}`}
            style={[cardStyle, { marginHorizontal: 12, marginBottom: 10, padding: 12, borderColor: colors.warning, borderWidth: 1 }]}
            testID={`manual-match-${mm.manualTxnId}`}
          >
            <Text style={{ color: colors.text, fontSize: 13, fontWeight: '700' }}>
              SMS matches your manual entry ({formatPaise(mm.amountPaise)})
            </Text>
            <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 2 }}>
              Same account, amount and direction within 1 day. Keep both entries or remove the manual one?
            </Text>
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
              <Button
                title="Keep both"
                variant="tonal"
                compact
                style={{ flex: 1 }}
                onPress={() => void resolveManualMatch(mm.smsTxnId, mm.manualTxnId, 'keep_both')}
                testID={`manual-match-keep-${mm.manualTxnId}`}
              />
              <Button
                title="Remove manual"
                variant="outline"
                compact
                style={{ flex: 1 }}
                onPress={() => void resolveManualMatch(mm.smsTxnId, mm.manualTxnId, 'remove_manual')}
                testID={`manual-match-remove-${mm.manualTxnId}`}
              />
            </View>
          </View>
        ))}
        <EnterView style={[styles.hero, cardStyle, { borderRadius: radii.card + 4, borderTopWidth: 4, borderTopColor: colors.accent }]} testID="money-summary">
          <View style={styles.heroRow}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.heroLabel, { color: colors.textMuted }]}>Total Assets</Text>
              <Text
                style={[fonts.display, styles.heroBig, { color: portfolio.totalAssetsPaise < 0 ? colors.danger : colors.text }]}
                testID="money-assets"
              >
                {formatPaise(portfolio.totalAssetsPaise, { decimals: false })}
              </Text>
            </View>
            <View style={{ alignItems: 'flex-end', marginLeft: 12 }}>
              <Text style={[styles.heroLabel, { color: colors.textMuted }]}>Total Liabilities</Text>
              <Text
                style={[
                  fonts.display,
                  styles.heroMid,
                  { color: portfolio.totalLiabilitiesPaise > 0 ? colors.danger : colors.textMuted },
                ]}
                testID="money-liabilities"
              >
                {portfolio.totalLiabilitiesPaise > 0 ? '−' : ''}
                {formatPaise(portfolio.totalLiabilitiesPaise, { decimals: false })}
              </Text>
            </View>
          </View>
          <View style={[styles.netRow, { borderTopColor: colors.border }]}>
            <Text style={{ color: colors.textMuted, fontSize: 13, fontWeight: '600', flex: 1 }}>Net value</Text>
            <Text
              style={[fonts.heading, { color: netNeg ? colors.danger : colors.success, fontSize: 16, letterSpacing: 0 }]}
              testID="money-net"
            >
              {portfolio.netWorthPaise > 0 ? '+' : ''}
              {formatPaise(portfolio.netWorthPaise, { decimals: false })}
            </Text>
          </View>
          {portfolio.accountsWithoutBalance > 0 ? (
            <Text style={{ color: colors.textMuted, fontSize: 11, marginTop: 6 }} testID="money-balance-note">
              {portfolio.accountsWithoutBalance} {portfolio.accountsWithoutBalance === 1 ? 'account has' : 'accounts have'} no transactions yet
            </Text>
          ) : null}
        </EnterView>

        {accounts && accounts.length === 0 ? (
          <Empty icon="wallet-outline" title="No accounts yet" body="Accounts appear from bank, card and wallet messages once they are imported." />
        ) : null}

        {groups.map((g) =>
          g.items.length ? (
            <View key={g.title}>
              <SectionTitle right={fmtSectionTotal(g.kind)}>{g.title}</SectionTitle>
              {g.items.map((a) => (
                <EnterView key={a.key} index={enterIndex++}>
                  <AccountCard
                    a={a}
                    balance={balances?.get(a.key)}
                    cards={nested.get(a.key)}
                    onPress={() => nav.navigate('Statement', { accountKey: a.key })}
                    onLink={setLinkFor}
                    onManageClub={() => setClubFor(a)}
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
          <IconButton icon="add" label="Add entry" onPress={() => nav.navigate('Cash', { accountKey: CASH_ACCOUNT_KEY })} testID="add-cash-inline" color={colors.primary} />
        </PressableScale>

        {unassigned ? <UnassignedRow count={unassigned} onPress={() => nav.navigate('NeedsReview')} /> : null}

        <PressableScale
          onPress={() => nav.navigate('Tabs', { screen: 'Analytics' })}
          accessibilityRole="button"
          accessibilityLabel="Open Spend Analytics and Graphs"
          testID="open-analytics"
          style={[styles.analyticsLink, cardStyle, { borderColor: colors.primary }]}
        >
          <View style={[styles.analyticsIcon, { backgroundColor: colors.primarySoft }]}>
            <Ionicons name="bar-chart-outline" size={22} color={colors.onPrimarySoft} />
          </View>
          <View style={{ flex: 1, marginLeft: 12 }}>
            <Text style={[fonts.heading, { color: colors.text, fontSize: 15, letterSpacing: 0 }]}>Spend Analytics & Graphs</Text>
            <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 2 }}>Day, week and month breakdown across all accounts</Text>
          </View>
          <Ionicons name="chevron-forward" size={20} color={colors.primary} />
        </PressableScale>

        <PressableScale
          onPress={() => setRecalcOpen(true)}
          accessibilityRole="button"
          accessibilityLabel="Recalculate all accounts from stored SMS"
          testID="money-recalculate-all"
          style={[styles.quiet, cardStyle, { backgroundColor: colors.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, elevation: 0, shadowOpacity: 0, marginTop: 10 }]}
        >
          <Ionicons name="refresh-outline" size={19} color={colors.primary} />
          <Text style={{ color: colors.text, fontWeight: '600', fontSize: 14, marginLeft: 10, flex: 1 }}>
            Recalculate all accounts
          </Text>
          <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
        </PressableScale>
      </ScrollView>
      <LinkSheet card={linkFor} banks={banks} onClose={() => setLinkFor(null)} />
      <ClubAccountsSheet account={clubFor} allAccounts={all} onClose={() => setClubFor(null)} />
      <RecalculateSheet visible={recalcOpen} onClose={() => setRecalcOpen(false)} />
    </View>
  );
}

const styles = StyleSheet.create({
  month: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  hero: { marginHorizontal: 12, padding: 18, overflow: 'hidden' },
  heroRow: { flexDirection: 'row', alignItems: 'flex-start' },
  heroLabel: { fontSize: 12, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.6 },
  heroBig: { fontSize: 30, marginTop: 4 },
  heroMid: { fontSize: 22, marginTop: 6 },
  netRow: { flexDirection: 'row', alignItems: 'center', borderTopWidth: StyleSheet.hairlineWidth, marginTop: 14, paddingTop: 12 },
  quiet: { flexDirection: 'row', alignItems: 'center', marginHorizontal: 12, marginTop: 12, paddingHorizontal: 14, minHeight: 52 },
  cash: { flexDirection: 'row', alignItems: 'center', marginHorizontal: 12, paddingLeft: 14, paddingVertical: 10 },
  analyticsLink: { flexDirection: 'row', alignItems: 'center', marginHorizontal: 12, marginTop: 18, paddingHorizontal: 14, paddingVertical: 14, borderWidth: 1 },
  analyticsIcon: { width: 42, height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
});
