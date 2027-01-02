import React, { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import { useLive } from '../../db/events';
import {
  buildAccountTimeline,
  CASH_ACCOUNT_KEY,
  computeMonthBalances,
  computeMonthNet,
  isIncome,
  isSpend,
  monthRange,
} from '../../db/ledger';
import {
  categoryTxns,
  deleteAdjustment,
  getAccount,
  isDeletableAdjustment,
  listAccounts,
  listAuditForAccount,
  previewDeleteAdjustment,
  statement,
  statementBetween,
  toLedger,
  type AuditRow,
} from '../../db/repo';
import { AccountCard, debitCardTitle, displayAccountIssuer } from '../AccountCard';
import { BalanceSheet, ClubAccountsSheet, OutstandingSheet, RenameAccountSheet } from '../AccountSheets';
import { Button, categoryOf, CategoryIcon, Empty, IconButton, Ionicons, Notice, SectionTitle, Sheet, SheetRow, useBottomInset, useCardStyle } from '../components';
import { accountBalances, isAutoMatched, unassigned, type AccountRowV2, type TxnRowV2 } from '../data';
import { confirm, errorText, info, toast } from '../dialogs';
import { formatPaise, monthLabel, stamp } from '../format';
import { EnterView, useEntranceGate } from '../motion';
import type { RootProps } from '../navTypes';
import { useTheme } from '../theme';
import { TxnSheet } from '../TxnSheet';
import { RecalculateSheet } from '../RecalculateSheet';
import { MonthSwitcher } from './Money';

/** Small "auto" mark: the parser picked this account itself (by suffix or as the only candidate). Tap to change. */
export function AutoMark({ onPress, testID }: { onPress: () => void; testID?: string }) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      hitSlop={10}
      accessibilityRole="button"
      accessibilityLabel="Account picked automatically. Change account"
      testID={testID}
      style={[styles.auto, { borderColor: colors.textMuted }]}
    >
      <Text style={{ color: colors.textMuted, fontSize: 10, fontWeight: '800', letterSpacing: 0.5 }}>AUTO</Text>
    </Pressable>
  );
}

const TxnItem = memo(function TxnItem({ t, onPress, showAccountHint, enter, index }: { t: TxnRowV2; onPress: (id: string) => void; showAccountHint?: boolean; enter?: boolean; index?: number }) {
  const { colors } = useTheme();
  const debit = t.direction === 'debit';
  const cat = categoryOf(t.cat);
  const who = t.counterparty ?? t.note ?? (t.sender_name ? t.sender_name : debit ? 'Payment' : 'Received');
  const auto = isAutoMatched(t);
  const manual = t.source === 'manual';
  return (
    <EnterView index={index} enabled={!!enter}>
    <Pressable
      onPress={() => onPress(t.id)}
      accessibilityRole="button"
      accessibilityLabel={`${who}, ${debit ? 'debit' : 'credit'} ${formatPaise(t.amount_paise)}, ${cat.name}, ${stamp(t.occurred_at)}${manual ? ', added by you' : ''}${auto ? ', account picked automatically' : ''}`}
      testID={`txn-${t.id}`}
      style={({ pressed }) => [styles.row, { backgroundColor: pressed ? colors.surfaceAlt : colors.surface, borderBottomColor: colors.border }]}
    >
      <CategoryIcon id={t.cat} />
      <View style={{ flex: 1, marginLeft: 12 }}>
        <Text style={{ color: colors.text, fontSize: 15, fontWeight: '600' }} numberOfLines={1}>{who}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Text style={{ color: colors.textMuted, fontSize: 12, flexShrink: 1 }} numberOfLines={1}>
            {cat.name} · {stamp(t.occurred_at)}
            {manual ? ' · Added by you' : ''}
            {showAccountHint && t.sender_name ? ` · ${t.sender_name}` : ''}
          </Text>
          {auto ? <AutoMark onPress={() => onPress(t.id)} testID={`txn-${t.id}-auto`} /> : null}
        </View>
        {showAccountHint && t.body ? (
          <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 2 }} numberOfLines={2}>{t.body}</Text>
        ) : null}
      </View>
      <View style={{ alignItems: 'flex-end', marginLeft: 8 }}>
        <Text style={{ color: debit ? colors.danger : colors.success, fontWeight: '700', fontSize: 15 }}>
          {debit ? '−' : '+'}
          {formatPaise(t.amount_paise)}
        </Text>
        {t.balance_paise != null ? <Text style={{ color: colors.textMuted, fontSize: 11 }}>Bal {formatPaise(t.balance_paise)}</Text> : null}
      </View>
    </Pressable>
    </EnterView>
  );
});

async function confirmAndDeleteAdjustment(auditId: string): Promise<boolean> {
  const preview = await previewDeleteAdjustment(auditId);
  if (!preview) {
    info('Cannot delete', 'Only your own balance, limit or outstanding adjustments can be deleted here.');
    return false;
  }
  const what =
    preview.family === 'outstanding'
      ? 'card outstanding'
      : preview.isCard
        ? 'available limit'
        : 'balance';
  const entryAmt = preview.audit.after_paise != null ? formatPaise(preview.audit.after_paise) : 'this adjustment';
  const resultText =
    preview.resultingPaise != null
      ? `Your ${what} will go back to ${formatPaise(preview.resultingPaise)}${
          preview.resultingSource === 'user'
            ? ' (from your remaining adjustment).'
            : preview.resultingSource === 'bank'
              ? ' (from bank SMS).'
              : ' (estimated from SMS).'
        }`
      : `Your ${what} will go back to the SMS calculation.`;
  const ok = await confirm(
    'Delete adjustment?',
    `Remove your ${what} correction of ${entryAmt}?\n\n${resultText}\n\nOther adjustments stay. History keeps one line noting it was removed.`,
    'Delete adjustment',
    true,
  );
  if (!ok) return false;
  try {
    const deleted = await deleteAdjustment(auditId);
    if (deleted) {
      toast('Adjustment deleted');
      return true;
    }
    info('Could not delete', 'This adjustment was already removed.');
    return false;
  } catch (e) {
    info('Could not delete', errorText(e));
    return false;
  }
}

export function StatementScreen({ route, navigation }: RootProps<'Statement'>) {
  const { accountKey } = route.params;
  const { colors, fonts } = useTheme();
  const cardStyle = useCardStyle();
  const bottomPad = useBottomInset(24);
  const [offset, setOffset] = useState(0);
  const [showAll, setShowAll] = useState(false);
  const [txnId, setTxnId] = useState<string | null>(null);
  const isCash = accountKey === CASH_ACCOUNT_KEY;
  const [setting, setSetting] = useState(false);
  const [settingOut, setSettingOut] = useState(false);
  const [clubOpen, setClubOpen] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [selectedAudit, setSelectedAudit] = useState<AuditRow | null>(null);
  const [recalcOpen, setRecalcOpen] = useState(false);
  const gate = useEntranceGate(`${accountKey}:${offset}`);
  const range = monthRange(Date.now(), offset);

  const { data: allAccounts } = useLive(() => (isCash ? Promise.resolve([] as AccountRowV2[]) : (listAccounts() as Promise<AccountRowV2[]>)), [isCash], ['money']);
  const { data: account } = useLive(() => (isCash ? Promise.resolve(null) : (getAccount(accountKey) as Promise<AccountRowV2 | null>)), [accountKey], ['money']);
  const { data: rows } = useLive(() => statementBetween(accountKey, range.start, range.end, 500), [accountKey, range.start, range.end], ['money']);
  const { data: allAudits } = useLive(() => listAuditForAccount(accountKey, 500), [accountKey], ['activity', 'money']);
  const { data: balances } = useLive(() => accountBalances(), [], ['money', 'settings']);
  const effectiveKey = account?.key ?? accountKey;
  const balance = balances?.get(effectiveKey) ?? balances?.get(accountKey);
  const isCard = account?.kind === 'credit_card';

  // Jump to the latest month with activity when the current month is empty for this account.
  const pickedStart = useRef(false);
  useEffect(() => {
    if (pickedStart.current || rows === undefined) return;
    pickedStart.current = true;
    if (offset !== 0 || rows.length > 0) return;
    void statement(accountKey, 1).then((latest) => {
      if (!latest.length) return;
      const now = new Date();
      const d = new Date(latest[0].occurred_at);
      const diff = (d.getFullYear() - now.getFullYear()) * 12 + d.getMonth() - now.getMonth();
      if (diff < 0) setOffset(diff);
    });
  }, [rows, offset, accountKey]);

  const monthStats = useMemo(() => {
    let spent = 0;
    let received = 0;
    for (const r of rows ?? []) {
      const l = toLedger(r);
      if (isSpend(l)) spent += l.amountPaise;
      else if (isIncome(l)) received += l.amountPaise;
    }
    return { spent, received };
  }, [rows]);

  const monthBal = useMemo(() => {
    if (isCash || !balance || balance.linkedTo) return null;
    return computeMonthBalances(balance.ledger, balance.anchors, range.start, range.end, isCard);
  }, [isCash, balance, isCard, range.start, range.end]);

  const monthAudits = useMemo(
    () =>
      (allAudits ?? []).filter(
        (a) =>
          a.created_at >= range.start &&
          a.created_at < range.end &&
          a.kind !== 'balance_removed' &&
          a.kind !== 'outstanding_removed',
      ),
    [allAudits, range.start, range.end],
  );
  const timeline = useMemo(() => buildAccountTimeline(rows ?? [], monthAudits), [rows, monthAudits]);

  const totalCount = rows?.length ?? 0;
  const timelineCount = timeline.length;
  const visibleTimeline = showAll ? timeline : timeline.slice(0, 10);
  const hasMore = timelineCount > 10;

  useLayoutEffect(() => {
    navigation.setOptions({
      title: isCash ? 'Cash' : account ? debitCardTitle(account) ?? `${displayAccountIssuer(account)}${account.last ? ` ••${account.last}` : ''}` : 'Statement',
      headerRight: isCash
        ? () => <IconButton icon="add" label="Add entry" onPress={() => navigation.navigate('Cash', { accountKey: CASH_ACCOUNT_KEY })} testID="statement-add-cash" />
        : account
          ? () => (
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <IconButton icon="add" label="Add entry" onPress={() => navigation.navigate('Cash', { accountKey: effectiveKey })} testID="statement-add-entry" />
                <IconButton icon="git-merge-outline" label="Manage or club accounts" onPress={() => setClubOpen(true)} testID="statement-manage-club" />
              </View>
            )
          : undefined,
    });
  }, [navigation, account, isCash, effectiveKey]);

  const lastClosingNote =
    monthBal?.openingPaise != null && monthBal.lastActivityAt != null ? `from ${monthLabel(monthBal.lastActivityAt)}` : null;
  const monthNet = useMemo(
    () => computeMonthNet(monthBal?.openingPaise, monthBal?.closingPaise, monthStats.spent, monthStats.received),
    [monthBal?.openingPaise, monthBal?.closingPaise, monthStats.spent, monthStats.received],
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }} testID="screen-statement">
      <FlatList
        data={visibleTimeline}
        keyExtractor={(it) => it.key}
        contentContainerStyle={{ paddingBottom: bottomPad }}
        renderItem={({ item, index }) =>
          item.kind === 'txn' ? (
            <TxnItem t={item.txn} onPress={setTxnId} enter={gate(index)} index={index} />
          ) : (
            <AuditTimelineItem
              row={item.audit}
              onPress={() => {
                if (isDeletableAdjustment(item.audit)) setSelectedAudit(item.audit);
                else navigation.navigate('Activity', { accountKey: isCash ? CASH_ACCOUNT_KEY : accountKey });
              }}
            />
          )
        }
        ListHeaderComponent={
          <View style={{ paddingTop: 10, paddingBottom: 6 }}>
            {account ? (
              <>
                <AccountCard a={{ ...account, txn_count: 0 }} balance={balance} onSetBalance={isCard ? undefined : () => setSetting(true)} onManageClub={() => setClubOpen(true)} />
                {isCard ? (
                  <View style={styles.acctActions}>
                    <Button
                      title={balance?.liabilityKind === 'user' ? 'Update outstanding' : 'Set outstanding'}
                      variant="tonal"
                      icon="create-outline"
                      compact
                      onPress={() => setSettingOut(true)}
                      style={{ flex: 1 }}
                      testID="statement-set-outstanding"
                    />
                  </View>
                ) : (
                  <View style={styles.acctActions}>
                    <Button
                      title={balance?.source === 'bank' || balance?.source === 'user' ? 'Update balance' : 'Set balance'}
                      variant="tonal"
                      icon="create-outline"
                      compact
                      onPress={() => setSetting(true)}
                      style={{ flex: 1 }}
                      testID="statement-set-balance"
                    />
                    <Button
                      title="Rename account"
                      variant="outline"
                      icon="pencil-outline"
                      compact
                      onPress={() => setRenameOpen(true)}
                      style={{ flex: 1 }}
                      testID="statement-rename-account"
                    />
                  </View>
                )}
                {isCard ? (
                  <View style={{ marginHorizontal: 12, marginBottom: 8 }}>
                    <Button
                      title="Rename account"
                      variant="outline"
                      icon="pencil-outline"
                      compact
                      onPress={() => setRenameOpen(true)}
                      testID="statement-rename-account"
                    />
                  </View>
                ) : null}
                <View style={styles.acctActions}>
                  <Pressable
                    onPress={() => navigation.navigate('Analytics', { accountKey, granularity: 'day' })}
                    accessibilityRole="button"
                    accessibilityLabel="View analytics for this account"
                    testID="statement-analytics-link"
                    style={[styles.activityLink, { flex: 1, marginHorizontal: 0, backgroundColor: colors.surface, borderColor: colors.border }]}
                  >
                    <Ionicons name="bar-chart-outline" size={18} color={colors.primary} />
                    <Text style={{ color: colors.text, fontSize: 13, fontWeight: '600', flex: 1, marginLeft: 8 }} numberOfLines={1}>Analytics</Text>
                    <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
                  </Pressable>
                  <Pressable
                    onPress={() => navigation.navigate('Activity', { accountKey })}
                    accessibilityRole="button"
                    accessibilityLabel="View activity and edit history"
                    testID="statement-activity-link"
                    style={[styles.activityLink, { flex: 1, marginHorizontal: 0, backgroundColor: colors.surface, borderColor: colors.border }]}
                  >
                    <Ionicons name="time-outline" size={18} color={colors.primary} />
                    <Text style={{ color: colors.text, fontSize: 13, fontWeight: '600', flex: 1, marginLeft: 8 }} numberOfLines={1}>History</Text>
                    <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
                  </Pressable>
                </View>
                <Pressable
                  onPress={() => setRecalcOpen(true)}
                  accessibilityRole="button"
                  accessibilityLabel="Recalculate this account from stored SMS"
                  testID="statement-recalculate"
                  style={[styles.activityLink, { backgroundColor: colors.surface, borderColor: colors.border }]}
                >
                  <Ionicons name="refresh-outline" size={18} color={colors.primary} />
                  <Text style={{ color: colors.text, fontSize: 13, fontWeight: '600', flex: 1, marginLeft: 8 }}>Recalculate</Text>
                  <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
                </Pressable>
              </>
            ) : null}
            {isCash ? (
              <>
                <Notice icon="information-circle-outline" text="Cash is entered by you only. Bank SMS never change it. ATM withdrawals show under the bank account." />
                <View style={styles.acctActions}>
                  <Pressable
                    onPress={() => navigation.navigate('Analytics', { accountKey: CASH_ACCOUNT_KEY, granularity: 'day' })}
                    accessibilityRole="button"
                    accessibilityLabel="View cash analytics"
                    testID="statement-analytics-link"
                    style={[styles.activityLink, { flex: 1, marginHorizontal: 0, backgroundColor: colors.surface, borderColor: colors.border }]}
                  >
                    <Ionicons name="bar-chart-outline" size={18} color={colors.primary} />
                    <Text style={{ color: colors.text, fontSize: 13, fontWeight: '600', flex: 1, marginLeft: 8 }} numberOfLines={1}>Analytics</Text>
                    <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
                  </Pressable>
                  <Pressable
                    onPress={() => navigation.navigate('Activity', { accountKey: CASH_ACCOUNT_KEY })}
                    accessibilityRole="button"
                    accessibilityLabel="View cash activity and edit history"
                    testID="statement-activity-link"
                    style={[styles.activityLink, { flex: 1, marginHorizontal: 0, backgroundColor: colors.surface, borderColor: colors.border }]}
                  >
                    <Ionicons name="time-outline" size={18} color={colors.primary} />
                    <Text style={{ color: colors.text, fontSize: 13, fontWeight: '600', flex: 1, marginLeft: 8 }} numberOfLines={1}>History</Text>
                    <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
                  </Pressable>
                </View>
              </>
            ) : null}
            <MonthSwitcher
              offset={offset}
              setOffset={(n) => {
                setOffset(n);
                setShowAll(false);
              }}
              testID="statement-month"
            />
            <View style={[styles.monthCard, cardStyle]} testID="statement-summary">
              <View style={styles.monthStatsRow}>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: colors.textMuted, fontSize: 11, fontWeight: '600', textTransform: 'uppercase' }}>Spent</Text>
                  <Text style={[fonts.heading, { color: colors.danger, fontSize: 16, marginTop: 2, letterSpacing: 0 }]} testID="statement-spent">
                    {monthStats.spent > 0 ? '−' : ''}
                    {formatPaise(monthStats.spent, { decimals: false })}
                  </Text>
                </View>
                <View style={{ flex: 1, alignItems: 'center' }}>
                  <Text style={{ color: colors.textMuted, fontSize: 11, fontWeight: '600', textTransform: 'uppercase' }}>Received</Text>
                  <Text style={[fonts.heading, { color: colors.success, fontSize: 16, marginTop: 2, letterSpacing: 0 }]} testID="statement-received">
                    {monthStats.received > 0 ? '+' : ''}
                    {formatPaise(monthStats.received, { decimals: false })}
                  </Text>
                </View>
                <View style={{ flex: 1, alignItems: 'flex-end' }}>
                  <Text style={{ color: colors.textMuted, fontSize: 11, fontWeight: '600', textTransform: 'uppercase' }}>Txns</Text>
                  <Text style={[fonts.heading, { color: colors.text, fontSize: 16, marginTop: 2, letterSpacing: 0 }]}>{totalCount}</Text>
                </View>
              </View>
              <View style={[styles.balRow, { borderTopColor: colors.border }]}>
                <Text style={{ color: colors.textMuted, fontSize: 12, fontWeight: '600', flex: 1 }}>Net this month</Text>
                <Text
                  style={[
                    fonts.heading,
                    { color: monthNet.netPaise > 0 ? colors.success : monthNet.netPaise < 0 ? colors.danger : colors.text, fontSize: 14, letterSpacing: 0 },
                  ]}
                  testID="statement-net"
                >
                  {formatPaise(monthNet.netPaise, { sign: monthNet.netPaise > 0, decimals: false })}
                </Text>
              </View>
              {monthBal && (monthBal.openingPaise != null || monthBal.closingPaise != null) ? (
                <>
                  <View style={[styles.balRow, { borderTopColor: colors.border }]}>
                    {totalCount === 0 ? (
                      <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center' }}>
                        <Text style={{ color: colors.textMuted, fontSize: 12, flex: 1 }} numberOfLines={1}>
                          Last closing{lastClosingNote ? ` · ${lastClosingNote}` : ''}
                        </Text>
                        <Text
                          style={[fonts.heading, { color: (monthBal.openingPaise ?? 0) < 0 ? colors.danger : colors.text, fontSize: 14, letterSpacing: 0 }]}
                          testID="statement-last-closing"
                        >
                          {formatPaise(monthBal.openingPaise ?? 0)}
                        </Text>
                      </View>
                    ) : (
                      <>
                        <View style={{ flex: 1 }}>
                          <Text style={{ color: colors.textMuted, fontSize: 11 }}>Opening</Text>
                          <Text
                            style={[fonts.heading, { color: (monthBal.openingPaise ?? 0) < 0 ? colors.danger : colors.text, fontSize: 14, letterSpacing: 0, marginTop: 1 }]}
                            testID="statement-opening"
                          >
                            {formatPaise(monthBal.openingPaise ?? 0)}
                          </Text>
                        </View>
                        <View style={{ flex: 1, alignItems: 'flex-end' }}>
                          <Text style={{ color: colors.textMuted, fontSize: 11 }}>Closing</Text>
                          <Text
                            style={[fonts.heading, { color: (monthBal.closingPaise ?? 0) < 0 ? colors.danger : colors.text, fontSize: 14, letterSpacing: 0, marginTop: 1 }]}
                            testID="statement-closing"
                          >
                            {formatPaise(monthBal.closingPaise ?? 0)}
                          </Text>
                        </View>
                      </>
                    )}
                  </View>
                  {totalCount > 0 ? (
                    <Text
                      style={{ color: colors.textMuted, fontSize: 11, marginTop: 6 }}
                      testID={monthNet.reconciled ? 'statement-reconciled' : 'statement-adjustment-note'}
                    >
                      {monthNet.reconciled
                        ? 'Opening + Received − Spent = Closing'
                        : `Adjustment / other movement: ${formatPaise(monthNet.adjustmentPaise ?? 0, { sign: (monthNet.adjustmentPaise ?? 0) > 0 })} (see adjustments below — never counted as income/spend)`}
                    </Text>
                  ) : null}
                </>
              ) : null}
            </View>
            {timelineCount > 0 ? (
              <SectionTitle style={{ marginTop: 14, marginBottom: 6 }}>
                {showAll
                  ? `All activity (${totalCount} ${totalCount === 1 ? 'txn' : 'txns'}${monthAudits.length ? ` · ${monthAudits.length} ${monthAudits.length === 1 ? 'edit' : 'edits'}` : ''})`
                  : `Latest ${Math.min(10, timelineCount)} of ${timelineCount}${monthAudits.length ? ` (${totalCount} txns · ${monthAudits.length} ${monthAudits.length === 1 ? 'edit' : 'edits'})` : ''}`}
              </SectionTitle>
            ) : null}
          </View>
        }
        ListFooterComponent={
          hasMore ? (
            <View style={{ padding: 14, paddingBottom: 28 }}>
              <Button
                title={showAll ? 'Show top 10 only' : `View all ${timelineCount} entries (${totalCount} transactions)`}
                variant={showAll ? 'outline' : 'tonal'}
                icon={showAll ? 'chevron-up-outline' : 'list-outline'}
                onPress={() => setShowAll((v) => !v)}
                testID="statement-view-all"
              />
            </View>
          ) : (
            <View style={{ height: 24 }} />
          )
        }
        ListEmptyComponent={
          <Empty
            icon="receipt-outline"
            title={`No transactions in ${monthLabel(range.start)}`}
            body={
              isCash
                ? 'Add cash you spend or receive with the + button.'
                : monthBal?.openingPaise != null
                  ? `Carried over ${formatPaise(monthBal.openingPaise)}${lastClosingNote ? ` (${lastClosingNote})` : ''}. Use the arrows above to browse another month.`
                  : 'Use the arrows above to browse another month.'
            }
          />
        }
        initialNumToRender={12}
        testID="statement-list"
      />
      <TxnSheet txnId={txnId} onClose={() => setTxnId(null)} />
      <Sheet visible={!!selectedAudit} onClose={() => setSelectedAudit(null)} title="Balance adjustment" testID="adjustment-sheet">
        {selectedAudit ? (
          <>
            <SheetRow
              icon="trash-outline"
              label="Delete adjustment"
              sub="Reverts to SMS calculation and clears your saved value"
              destructive
              testID="adjustment-delete"
              onPress={() => {
                const id = selectedAudit.id;
                setSelectedAudit(null);
                void confirmAndDeleteAdjustment(id);
              }}
            />
            <SheetRow
              icon="time-outline"
              label="View history"
              testID="adjustment-view-history"
              onPress={() => {
                setSelectedAudit(null);
                navigation.navigate('Activity', { accountKey: isCash ? CASH_ACCOUNT_KEY : accountKey });
              }}
            />
          </>
        ) : null}
      </Sheet>
      <BalanceSheet monthStart={range.start} account={setting && account ? account : null} balance={balance} onClose={() => setSetting(false)} />
      <OutstandingSheet monthStart={range.start} account={settingOut && account ? account : null} balance={balance} onClose={() => setSettingOut(false)} />
      <RenameAccountSheet account={renameOpen && account ? account : null} onClose={() => setRenameOpen(false)} />
      <ClubAccountsSheet account={clubOpen && account ? account : null} allAccounts={allAccounts ?? []} onClose={() => setClubOpen(false)} />
      <RecalculateSheet
        visible={recalcOpen && !!account}
        accountKey={account?.key ?? null}
        accountLabel={account ? `${displayAccountIssuer(account)}${account.last ? ` ••${account.last}` : ''}` : null}
        onClose={() => setRecalcOpen(false)}
      />
    </View>
  );
}

export function CategoryScreen({ route, navigation }: RootProps<'Category'>) {
  const { categoryId, monthStart } = route.params;
  const { colors, fonts } = useTheme();
  const bottomPad = useBottomInset(24);
  const [txnId, setTxnId] = useState<string | null>(null);
  const range = monthRange(monthStart);
  const { data: rows } = useLive(() => categoryTxns(categoryId, range.start, range.end), [categoryId, range.start], ['money']);
  const cat = categoryOf(categoryId);
  useLayoutEffect(() => {
    navigation.setOptions({ title: `${cat.name} · ${monthLabel(range.start)}` });
  }, [navigation, cat.name, range.start]);
  const total = (rows ?? []).reduce((s, t) => s + t.amount_paise, 0);
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }} testID="screen-category">
      <FlatList
        data={rows ?? []}
        keyExtractor={(t) => t.id}
        contentContainerStyle={{ paddingBottom: bottomPad }}
        renderItem={({ item }) => <TxnItem t={item} onPress={setTxnId} />}
        ListHeaderComponent={
          <Text style={[fonts.heading, { color: colors.text, fontSize: 18, margin: 16, letterSpacing: 0 }]}>
            {formatPaise(total)} · {rows?.length ?? 0} transactions
          </Text>
        }
        ListEmptyComponent={<Empty icon="receipt-outline" title="No transactions" />}
      />
      <TxnSheet txnId={txnId} onClose={() => setTxnId(null)} />
    </View>
  );
}

/** Transactions no account could be picked for. Quiet by design: fix them if you want, nothing nags. */
export function NeedsReviewScreen() {
  const { colors } = useTheme();
  const bottomPad = useBottomInset(24);
  const [txnId, setTxnId] = useState<string | null>(null);
  const { data: rows } = useLive(unassigned, [], ['money']);
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }} testID="screen-unassigned">
      <FlatList
        data={rows ?? []}
        keyExtractor={(t) => t.id}
        contentContainerStyle={{ paddingBottom: bottomPad }}
        renderItem={({ item }) => <TxnItem t={item} showAccountHint onPress={setTxnId} />}
        ListHeaderComponent={
          <Text style={{ color: colors.textMuted, fontSize: 13, lineHeight: 19, margin: 16 }}>
            These messages report money moving but do not say which account, and no single account fits. Tap one to pick its account, or mark it as not a transaction.
          </Text>
        }
        ListEmptyComponent={<Empty icon="checkmark-done-circle-outline" title="All sorted" body="Every transaction is tied to an account." testID="unassigned-empty" />}
      />
      <TxnSheet txnId={txnId} onClose={() => setTxnId(null)} />
    </View>
  );
}

function auditSummary(row: AuditRow): string {
  if (row.kind === 'balance_removed' || row.kind === 'outstanding_removed') {
    return row.before_paise != null ? `Was ${formatPaise(row.before_paise)} · removed` : 'Removed';
  }
  if (row.before_paise != null || row.after_paise != null) {
    const before = row.before_paise != null ? formatPaise(row.before_paise) : 'None';
    const after = row.after_paise != null ? formatPaise(row.after_paise) : 'Cleared';
    return `${before} → ${after}`;
  }
  if (row.before_text != null || row.after_text != null) {
    const fmt = (s: string | null) => {
      if (!s) return 'None';
      if (row.kind === 'txn_category') return categoryOf(s).name;
      return s;
    };
    return `${fmt(row.before_text)} → ${fmt(row.after_text)}`;
  }
  return '';
}

function auditDelta(row: AuditRow): number | null {
  if ((row.kind.startsWith('balance_') || row.kind.startsWith('outstanding_')) && row.before_paise != null && row.after_paise != null) {
    return row.after_paise - row.before_paise;
  }
  return null;
}

function auditTag(kind: AuditRow['kind']): string {
  if (kind.startsWith('balance_') || kind.startsWith('outstanding_')) return 'ADJUSTMENT';
  return 'EDIT';
}

function auditIcon(kind: AuditRow['kind']): 'wallet-outline' | 'card-outline' | 'pricetag-outline' | 'swap-horizontal-outline' | 'eye-off-outline' | 'cash-outline' {
  if (kind.startsWith('balance')) return 'wallet-outline';
  if (kind.startsWith('outstanding')) return 'card-outline';
  if (kind === 'txn_category') return 'pricetag-outline';
  if (kind === 'txn_account') return 'swap-horizontal-outline';
  if (kind === 'txn_excluded') return 'eye-off-outline';
  return 'cash-outline';
}

/** Distinct non-transaction row for local edits & balance corrections inside the combined statement timeline. */
const AuditTimelineItem = memo(function AuditTimelineItem({ row, onPress }: { row: AuditRow; onPress: () => void }) {
  const { colors } = useTheme();
  const summary = auditSummary(row);
  const delta = auditDelta(row);
  const tag = auditTag(row.kind);
  const isBalance = row.kind.startsWith('balance_') || row.kind.startsWith('outstanding_');
  const title = row.kind === 'balance_set'
    ? 'Balance correction · set by you'
    : row.kind === 'balance_update'
      ? 'Balance correction · updated by you'
      : row.kind === 'balance_clear'
        ? 'Balance correction · cleared by you'
        : row.label;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${tag}: ${title}. ${summary}. ${stamp(row.created_at)}. Not counted as spending or income.`}
      testID={`timeline-audit-${row.id}`}
      style={({ pressed }) => [
        styles.row,
        styles.auditRow,
        {
          backgroundColor: pressed ? colors.border : colors.surfaceAlt,
          borderBottomColor: colors.border,
          borderLeftColor: colors.primary,
        },
      ]}
    >
      <View style={[styles.auditIconWrap, { backgroundColor: colors.surface }]}>
        <Ionicons name={auditIcon(row.kind)} size={17} color={colors.primary} />
      </View>
      <View style={{ flex: 1, marginLeft: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <View style={[styles.auditTag, { backgroundColor: colors.primarySoft }]}>
            <Text style={{ color: colors.onPrimarySoft, fontSize: 9, fontWeight: '800', letterSpacing: 0.5 }}>{tag}</Text>
          </View>
          <Text style={{ color: colors.textMuted, fontSize: 11 }}>{stamp(row.created_at)}</Text>
        </View>
        <Text style={{ color: colors.text, fontSize: 14, fontWeight: '600', marginTop: 2 }} numberOfLines={2}>
          {title}
        </Text>
        {summary ? (
          <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 1 }} numberOfLines={1}>
            {summary}
          </Text>
        ) : null}
      </View>
      {delta != null && delta !== 0 ? (
        <View style={{ alignItems: 'flex-end', marginLeft: 8 }}>
          <Text style={{ color: isBalance ? colors.text : colors.textMuted, fontWeight: '700', fontSize: 13 }}>
            {formatPaise(delta, { sign: delta > 0 })}
          </Text>
          <Text style={{ color: colors.textMuted, fontSize: 10 }}>not income</Text>
        </View>
      ) : (
        <Ionicons name="chevron-forward" size={16} color={colors.textMuted} style={{ marginLeft: 6 }} />
      )}
    </Pressable>
  );
});

/** Per-account append-only local activity & edit history (never affects balances, budgets or analytics). */
export function ActivityScreen({ route, navigation }: RootProps<'Activity'>) {
  const { accountKey } = route.params;
  const { colors } = useTheme();
  const bottomPad = useBottomInset(24);
  const isCash = accountKey === CASH_ACCOUNT_KEY;
  const { data: account } = useLive(() => (isCash ? Promise.resolve(null) : (getAccount(accountKey) as Promise<AccountRowV2 | null>)), [accountKey, isCash], ['money']);
  const { data: rows } = useLive(() => listAuditForAccount(accountKey, 200), [accountKey], ['activity', 'money']);

  useLayoutEffect(() => {
    const title = isCash ? 'Cash · Activity' : account ? `${displayAccountIssuer(account)}${account.last ? ` ••${account.last}` : ''} · Activity` : 'Activity & edit history';
    navigation.setOptions({ title });
  }, [navigation, isCash, account]);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }} testID="screen-activity">
      <FlatList
        data={rows ?? []}
        keyExtractor={(r) => r.id}
        contentContainerStyle={{ paddingBottom: bottomPad }}
        ListHeaderComponent={
          <Notice icon="shield-checkmark-outline" text="Append-only local log of your balance and edit actions. These entries never count as spending, income or transactions." />
        }
        renderItem={({ item }) => {
          const change = auditSummary(item);
          const removed = item.kind === 'balance_removed' || item.kind === 'outstanding_removed';
          const canDelete = isDeletableAdjustment(item);
          return (
            <View
              style={[styles.row, { backgroundColor: removed ? colors.surfaceAlt : colors.surface, borderBottomColor: colors.border }]}
              testID={`audit-${item.id}`}
            >
              <View style={[styles.auditIconWrap, { backgroundColor: removed ? colors.surface : colors.surfaceAlt }]}>
                <Ionicons name={removed ? 'trash-outline' : auditIcon(item.kind)} size={18} color={removed ? colors.textMuted : colors.primary} />
              </View>
              <View style={{ flex: 1, marginLeft: 12 }}>
                <Text style={{ color: removed ? colors.textMuted : colors.text, fontSize: 14, fontWeight: '600' }}>{item.label}</Text>
                {change ? (
                  <Text style={{ color: removed ? colors.textMuted : colors.primary, fontSize: 13, fontWeight: removed ? '500' : '700', marginTop: 2 }}>
                    {change}
                  </Text>
                ) : null}
                <Text style={{ color: colors.textMuted, fontSize: 11, marginTop: 2 }}>{stamp(item.created_at)}</Text>
              </View>
              {canDelete ? (
                <IconButton
                  icon="trash-outline"
                  label="Delete adjustment"
                  color={colors.danger}
                  onPress={() => void confirmAndDeleteAdjustment(item.id)}
                  testID={`audit-delete-${item.id}`}
                />
              ) : null}
            </View>
          );
        }}
        ListEmptyComponent={<Empty icon="time-outline" title="No edits yet" body="Balance updates and transaction edits you make here will be recorded automatically." />}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 11, minHeight: 66, borderBottomWidth: StyleSheet.hairlineWidth },
  auto: { borderWidth: 1, borderRadius: 4, paddingHorizontal: 4, paddingVertical: 1, marginLeft: 6 },
  monthCard: { marginHorizontal: 12, marginTop: 6, paddingHorizontal: 16, paddingVertical: 12 },
  acctActions: { flexDirection: 'row', gap: 10, marginHorizontal: 12, marginBottom: 8 },
  activityLink: { flexDirection: 'row', alignItems: 'center', marginHorizontal: 12, marginBottom: 8, paddingHorizontal: 14, paddingVertical: 11, borderRadius: 12, borderWidth: StyleSheet.hairlineWidth },
  auditRow: { borderLeftWidth: 3 },
  auditTag: { borderRadius: 4, paddingHorizontal: 5, paddingVertical: 1 },
  auditIconWrap: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  monthStatsRow: { flexDirection: 'row', alignItems: 'center' },
  balRow: { flexDirection: 'row', alignItems: 'center', borderTopWidth: StyleSheet.hairlineWidth, marginTop: 10, paddingTop: 10 },
});
