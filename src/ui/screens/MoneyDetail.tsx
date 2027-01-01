import React, { useLayoutEffect, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import { useLive } from '../../db/events';
import { CASH_ACCOUNT_KEY, monthRange } from '../../db/ledger';
import { categoryTxns, getAccount, needsReview, statement, type TxnRow } from '../../db/repo';
import { AccountCard, debitCardTitle } from '../AccountCard';
import { categoryOf, CategoryIcon, Empty, IconButton, Notice } from '../components';
import { formatPaise, monthLabel, stamp } from '../format';
import type { RootProps } from '../navTypes';
import { useTheme } from '../theme';
import { TxnSheet } from '../TxnSheet';

function TxnItem({ t, onPress, showAccountHint }: { t: TxnRow; onPress: () => void; showAccountHint?: boolean }) {
  const { colors } = useTheme();
  const debit = t.direction === 'debit';
  const cat = categoryOf(t.cat);
  const who = t.counterparty ?? t.note ?? (t.sender_name ? t.sender_name : debit ? 'Payment' : 'Received');
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${who}, ${debit ? 'debit' : 'credit'} ${formatPaise(t.amount_paise)}, ${cat.name}, ${stamp(t.occurred_at)}`}
      testID={`txn-${t.id}`}
      style={({ pressed }) => [styles.row, { backgroundColor: pressed ? colors.surfaceAlt : colors.surface, borderBottomColor: colors.border }]}
    >
      <CategoryIcon id={t.cat} />
      <View style={{ flex: 1, marginLeft: 12 }}>
        <Text style={{ color: colors.text, fontSize: 15, fontWeight: '600' }} numberOfLines={1}>{who}</Text>
        <Text style={{ color: colors.textMuted, fontSize: 12 }} numberOfLines={1}>
          {cat.name} · {stamp(t.occurred_at)}
          {showAccountHint && t.sender_name ? ` · ${t.sender_name}` : ''}
        </Text>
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
  );
}

export function StatementScreen({ route, navigation }: RootProps<'Statement'>) {
  const { accountKey } = route.params;
  const { colors } = useTheme();
  const [limit, setLimit] = useState(200);
  const [txnId, setTxnId] = useState<string | null>(null);
  const isCash = accountKey === CASH_ACCOUNT_KEY;
  const { data: account } = useLive(() => (isCash ? Promise.resolve(null) : getAccount(accountKey)), [accountKey], ['money']);
  const { data: rows } = useLive(() => statement(accountKey, limit), [accountKey, limit], ['money']);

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
        renderItem={({ item }) => <TxnItem t={item} onPress={() => setTxnId(item.id)} />}
        onEndReached={() => rows && rows.length >= limit && setLimit((l) => l + 200)}
        ListHeaderComponent={
          <View style={{ paddingTop: 12 }}>
            {account ? <AccountCard a={{ ...account, txn_count: 0 }} /> : null}
            {isCash ? <Notice icon="information-circle-outline" text="Cash is entered by you only. Bank SMS never change it. ATM withdrawals show under the bank account." /> : null}
            {account && account.balance_paise == null && account.kind !== 'credit_card' ? (
              <Notice icon="information-circle-outline" text="The bank has not stated a balance in any message yet." />
            ) : null}
          </View>
        }
        ListEmptyComponent={<Empty icon="receipt-outline" title="No transactions" body={isCash ? 'Add cash you spend or receive with the + button.' : undefined} />}
        initialNumToRender={15}
        testID="statement-list"
      />
      <TxnSheet txnId={txnId} onClose={() => setTxnId(null)} />
    </View>
  );
}

export function CategoryScreen({ route, navigation }: RootProps<'Category'>) {
  const { categoryId, monthStart } = route.params;
  const { colors } = useTheme();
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
        renderItem={({ item }) => <TxnItem t={item} onPress={() => setTxnId(item.id)} />}
        ListHeaderComponent={
          <Text style={{ color: colors.text, fontWeight: '700', fontSize: 18, margin: 16 }}>
            {formatPaise(total)} · {rows?.length ?? 0} transactions
          </Text>
        }
        ListEmptyComponent={<Empty icon="receipt-outline" title="No transactions" />}
      />
      <TxnSheet txnId={txnId} onClose={() => setTxnId(null)} />
    </View>
  );
}

export function NeedsReviewScreen() {
  const { colors } = useTheme();
  const [txnId, setTxnId] = useState<string | null>(null);
  const { data: rows } = useLive(needsReview, [], ['money']);
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }} testID="screen-needs-review">
      <FlatList
        data={rows ?? []}
        keyExtractor={(t) => t.id}
        renderItem={({ item }) => <TxnItem t={item} showAccountHint onPress={() => setTxnId(item.id)} />}
        ListHeaderComponent={
          <Notice
            icon="help-buoy-outline"
            tone="warn"
            text="These messages report money moving but do not say which of your accounts. Khata does not guess: tap one to pick the account or mark it as not a transaction."
          />
        }
        ListEmptyComponent={<Empty icon="checkmark-done-circle-outline" title="All sorted" body="Every transaction is tied to an account." testID="needs-review-empty" />}
      />
      <TxnSheet txnId={txnId} onClose={() => setTxnId(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 10, minHeight: 64, borderBottomWidth: StyleSheet.hairlineWidth },
});
