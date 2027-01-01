import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { isDebitCardKey } from '../core/accounts';
import type { AccountRow } from '../db/repo';
import { Ionicons } from './components';
import { formatPaise, masked, stamp } from './format';
import { colorFor } from './theme';

export function kindLabel(kind: string, key?: string): string {
  if (key && isDebitCardKey(key)) return 'Debit card';
  return kind === 'credit_card' ? 'Credit card' : kind === 'wallet' ? 'Wallet' : 'Bank account';
}

/** "HDFC Bank Debit Card ••5678" for debit-card accounts (kind 'bank', key `<issuer>:debit_card:<last>`). */
export function debitCardTitle(a: Pick<AccountRow, 'key' | 'issuer_name' | 'last'>): string | null {
  return isDebitCardKey(a.key) ? `${a.issuer_name} Debit Card ••${a.last}` : null;
}

/** Coloured statement card: masked number and issuer on the left, last stated balance on the right. */
export function AccountCard({ a, spentPaise, onPress }: { a: AccountRow; spentPaise?: number; onPress?: () => void }) {
  const bg = colorFor(a.issuer_id || a.key);
  const isCard = a.kind === 'credit_card';
  const amount = isCard ? a.avail_limit_paise : a.balance_paise;
  const at = isCard ? a.limit_at : a.balance_at;
  const debitTitle = debitCardTitle(a);
  const title = debitTitle ?? (a.last ? masked(a.last) : a.issuer_name);
  const label = `${a.issuer_name} ${kindLabel(a.kind, a.key)} ${a.last ? `ending ${a.last}` : ''}. ${
    amount != null ? `${isCard ? 'Available limit' : 'Balance'} ${formatPaise(amount)} as of ${stamp(at!)}` : 'Balance not stated yet'
  }`;
  const content = (
    <>
      <View style={styles.logo}>
        <Text style={[styles.logoText, { color: bg }]}>{a.issuer_name.slice(0, 1).toUpperCase()}</Text>
      </View>
      <View style={{ flex: 1, marginLeft: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          {isCard || debitTitle ? <Ionicons name="card-outline" size={16} color="#fff" style={{ marginRight: 4 }} /> : a.kind === 'wallet' ? <Ionicons name="wallet-outline" size={16} color="#fff" style={{ marginRight: 4 }} /> : null}
          <Text style={styles.title} numberOfLines={1}>{title}</Text>
        </View>
        <Text style={styles.sub} numberOfLines={1}>
          {debitTitle ? 'Debit card' : a.last ? a.issuer_name : kindLabel(a.kind)}
        </Text>
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        {amount != null ? (
          <>
            <Text style={styles.amount}>
              {isCard ? <Text style={styles.prefix}>Avl </Text> : null}
              {formatPaise(amount)}
            </Text>
            <Text style={styles.sub}>{stamp(at!)}</Text>
          </>
        ) : (
          <Text style={styles.sub}>Balance not stated</Text>
        )}
        {spentPaise ? <Text style={styles.sub}>Spent {formatPaise(spentPaise, { decimals: false })} this month</Text> : null}
      </View>
    </>
  );
  if (!onPress) return <View style={[styles.card, { backgroundColor: bg }]}>{content}</View>;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      testID={`account-${a.key}`}
      style={({ pressed }) => [styles.card, { backgroundColor: bg, opacity: pressed ? 0.9 : 1 }]}
    >
      {content}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', borderRadius: 6, paddingHorizontal: 14, paddingVertical: 14, marginHorizontal: 12, marginBottom: 10, minHeight: 72 },
  logo: { width: 36, height: 36, borderRadius: 18, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  logoText: { fontWeight: '800', fontSize: 16 },
  title: { color: '#fff', fontWeight: '700', fontSize: 16 },
  sub: { color: 'rgba(255,255,255,0.85)', fontSize: 12, marginTop: 2 },
  amount: { color: '#fff', fontWeight: '700', fontSize: 17 },
  prefix: { fontWeight: '400', fontSize: 13 },
});
