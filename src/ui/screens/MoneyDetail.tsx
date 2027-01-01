import React, { memo, useLayoutEffect, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import { useLive } from '../../db/events';
import { CASH_ACCOUNT_KEY, monthRange } from '../../db/ledger';
import { categoryTxns, getAccount, statement, type TxnRow } from '../../db/repo';
import { AccountCard, debitCardTitle } from '../AccountCard';
import { BalanceSheet } from '../AccountSheets';
import { categoryOf, CategoryIcon, Empty, IconButton, Notice } from '../components';
import { accountBalances, isAutoMatched, unassigned, type AccountRowV2, type TxnRowV2 } from '../data';
import { formatPaise, monthLabel, stamp } from '../format';
import { EnterView, useEntranceGate } from '../motion';
import type { RootProps } from '../navTypes';
import { useTheme } from '../theme';
import { TxnSheet } from '../TxnSheet';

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
  return (
    <EnterView index={index} enabled={!!enter}>
    <Pressable
      onPress={() => onPress(t.id)}
      accessibilityRole="button"
      accessibilityLabel={`${who}, ${debit ? 'debit' : 'credit'} ${formatPaise(t.amount_paise)}, ${cat.name}, ${stamp(t.occurred_at)}${auto ? ', account picked automatically' : ''}`}
      testID={`txn-${t.id}`}
      style={({ pressed }) => [styles.row, { backgroundColor: pressed ? colors.surfaceAlt : colors.surface, borderBottomColor: colors.border }]}
    >
      <CategoryIcon id={t.cat} />
      <View style={{ flex: 1, marginLeft: 12 }}>
        <Text style={{ color: colors.text, fontSize: 15, fontWeight: '600' }} numberOfLines={1}>{who}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Text style={{ color: colors.textMuted, fontSize: 12, flexShrink: 1 }} numberOfLines={1}>
            {cat.name} · {stamp(t.occurred_at)}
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

export function StatementScreen({ route, navigation }: RootProps<'Statement'>) {
  const { accountKey } = route.params;
  const { colors } = useTheme();
  const [limit, setLimit] = useState(200);
  const [txnId, setTxnId] = useState<string | null>(null);
  const isCash = accountKey === CASH_ACCOUNT_KEY;
  const [setting, setSetting] = useState(false);
  const gate = useEntranceGate(accountKey);
  const { data: account } = useLive(() => (isCash ? Promise.resolve(null) : (getAccount(accountKey) as Promise<AccountRowV2 | null>)), [accountKey], ['money']);
  const { data: rows } = useLive(() => statement(accountKey, limit), [accountKey, limit], ['money']);
  const { data: balances } = useLive(() => accountBalances(), [], ['money', 'settings']);
  const balance = balances?.get(accountKey);

  useLayoutEffect(() => {
    navigation.setOptions({
      title: isCash ? 'Cash' : account ? debitCardTitle(account) ?? `${account.issuer_name}${account.last ? ` ·${account.last}` : ''}` : 'Statement',
      headerRight: isCash ? () => <IconButton icon="add" label="Add cash entry" onPress={() => navigation.navigate('Cash')} testID="statement-add-cash" /> : undefined,
    });
  }, [navigation, account, isCash]);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }} testID="screen-statement">
      <FlatList
        data={rows ?? []}
        keyExtractor={(t) => t.id}
        renderItem={({ item, index }) => <TxnItem t={item} onPress={setTxnId} enter={gate(index)} index={index} />}
        onEndReached={() => rows && rows.length >= limit && setLimit((l) => l + 200)}
        ListHeaderComponent={
          <View style={{ paddingTop: 12, paddingBottom: 6 }}>
            {account ? <AccountCard a={{ ...account, txn_count: 0 }} balance={balance} onSetBalance={() => setSetting(true)} /> : null}
            {isCash ? <Notice icon="information-circle-outline" text="Cash is entered by you only. Bank SMS never change it. ATM withdrawals show under the bank account." /> : null}
          </View>
        }
        ListEmptyComponent={<Empty icon="receipt-outline" title="No transactions" body={isCash ? 'Add cash you spend or receive with the + button.' : undefined} />}
        initialNumToRender={15}
        testID="statement-list"
      />
      <TxnSheet txnId={txnId} onClose={() => setTxnId(null)} />
      <BalanceSheet account={setting && account ? account : null} balance={balance} onClose={() => setSetting(false)} />
    </View>
  );
}

export function CategoryScreen({ route, navigation }: RootProps<'Category'>) {
  const { categoryId, monthStart } = route.params;
  const { colors, fonts } = useTheme();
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
  const [txnId, setTxnId] = useState<string | null>(null);
  const { data: rows } = useLive(unassigned, [], ['money']);
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }} testID="screen-unassigned">
      <FlatList
        data={rows ?? []}
        keyExtractor={(t) => t.id}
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

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 11, minHeight: 66, borderBottomWidth: StyleSheet.hairlineWidth },
  auto: { borderWidth: 1, borderRadius: 4, paddingHorizontal: 4, paddingVertical: 1, marginLeft: 6 },
});
