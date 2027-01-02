import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { isDebitCardKey } from '../core/accounts';
import type { AccountRow } from '../db/repo';
import { Button, Ionicons, useCardStyle } from './components';
import type { AccountBalance, AccountRowV2 } from './data';
import { dayMonth, formatPaise, masked, stamp } from './format';
import { PressableScale } from './motion';
import { brandColor, colorFor, useTheme } from './theme';
import { onColor, readable } from './themes';

export function kindLabel(kind: string, key?: string): string {
  if (key && isDebitCardKey(key)) return 'Debit card';
  if (kind === 'loan') return 'Loan account';
  return kind === 'credit_card' ? 'Credit card' : kind === 'wallet' ? 'Wallet' : 'Bank account';
}

export function displayAccountIssuer(a: Pick<AccountRowV2, 'issuer_name' | 'displayName'>): string {
  return a.displayName?.trim() || a.issuer_name;
}

/** "HDFC Bank Debit Card ••5678" for debit-card accounts (kind 'bank', key `<issuer>:debit_card:<last>`). */
export function debitCardTitle(a: Pick<AccountRowV2, 'key' | 'issuer_name' | 'last' | 'displayName'>): string | null {
  return isDebitCardKey(a.key) ? `${displayAccountIssuer(a)} Debit Card ••${a.last}` : null;
}

export function accountTint(a: Pick<AccountRow, 'issuer_id' | 'issuer_name' | 'key'>): string {
  return brandColor(a.issuer_name) ?? colorFor(a.issuer_id || a.key);
}

/** "as per bank SMS · 30 Dec", "≈ estimated from transactions", "≈ estimated since 30 Dec", "set by you · 2 Jan". */
export function balanceSource(b: AccountBalance | undefined): string | null {
  if (!b) return null;
  if (b.balancePaise == null && b.outstandingPaise == null) return null;
  const at = b.anchorAt != null ? dayMonth(b.anchorAt) : null;
  if (b.source === 'txns' || b.derivedFromTxns) return `≈ estimated from transactions${at ? ` · last ${at}` : ''}`;
  if (b.stale) return `last known${at ? ` · ${dayMonth(b.anchorAt!)}` : ''}`;
  if (b.estimated) return `≈ estimated${at ? ` from ${b.source === 'user' ? 'your entry' : 'bank SMS'} of ${at}` : ''}`;
  if (b.source === 'user') return `set by you${at ? ` · ${at}` : ''}`;
  return `as per bank SMS${at ? ` · ${at}` : ''}`;
}

function IssuerMark({ a, size = 42 }: { a: AccountRowV2; size?: number }) {
  const { colors, radii, fonts } = useTheme();
  const tint = accountTint(a);
  const icon = a.kind === 'credit_card' || isDebitCardKey(a.key) ? 'card' : a.kind === 'wallet' ? 'wallet' : a.kind === 'loan' ? 'document-text' : null;
  const label = displayAccountIssuer(a);
  return (
    <View style={[styles.mark, { width: size, height: size, borderRadius: radii.avatar === 'circle' ? size / 2 : size * 0.3, backgroundColor: tint }]}>
      <Text style={[fonts.heading, { color: onColor(tint), fontSize: size * 0.4, letterSpacing: 0 }]}>{label.slice(0, 1).toUpperCase()}</Text>
      {icon ? (
        <View style={[styles.markBadge, { backgroundColor: colors.surface }]}>
          <Ionicons name={icon} size={11} color={readable(tint, colors.surface)} />
        </View>
      ) : null}
    </View>
  );
}

/**
 * Account card: issuer, always-visible masked number pill, balance on the right without squeezing the
 * account name, and full balance source text cleanly underneath. Credit cards show money owed
 * (red −₹X, statement due fallback, or Outstanding unknown) with available limit secondary.
 * Linked debit cards & clubbed accounts show neatly below.
 */
export function AccountCard({
  a,
  balance,
  cards,
  onPress,
  onSetBalance,
  onLink,
  onManageClub,
}: {
  a: AccountRowV2;
  balance?: AccountBalance;
  /** debit cards linked to this bank account */
  cards?: AccountRowV2[];
  onPress?: () => void;
  onSetBalance?: () => void;
  /** opens the link picker for a debit card (this one, or one of `cards`) */
  onLink?: (card: AccountRowV2) => void;
  /** opens the club/merge manager sheet for this account */
  onManageClub?: () => void;
}) {
  const { colors, fonts } = useTheme();
  const cardStyle = useCardStyle();
  const isCard = a.kind === 'credit_card';
  const isLoan = a.kind === 'loan';
  const debit = isDebitCardKey(a.key);
  const title = debit ? 'Debit card' : kindLabel(a.kind);
  const issuerDisplay = displayAccountIssuer(a);
  const merged = a.mergedSources ?? [];
  const spent = balance?.spentThisMonthPaise ?? 0;
  const amount = isCard ? null : balance?.balancePaise ?? null;
  const availableLimit = isCard ? balance?.availableLimitPaise ?? a.avail_limit_paise : null;
  const isNegative = !isCard && amount != null && amount < 0;
  const outstanding = isCard ? balance?.outstandingPaise ?? null : null;
  const liabKind = isCard ? balance?.liabilityKind ?? (outstanding != null ? 'limit' : 'unknown') : null;
  const isDueFallback = isCard && liabKind === 'statement_due';
  const derivedTxns = balance?.source === 'txns' || !!balance?.derivedFromTxns;
  const source = isCard
    ? outstanding != null
      ? isDueFallback
        ? `statement due${balance?.statementDueAt != null ? ` · ${dayMonth(balance.statementDueAt)}` : ''} (total outstanding unknown)`
        : liabKind === 'user'
          ? `set by you${balance?.userOutstandingAt != null ? ` · ${dayMonth(balance.userOutstandingAt)}` : ''}${balance?.estimated ? ' · ≈ estimated' : ''}`
          : `from total & available limit${(balance?.anchorAt ?? a.limit_at) != null ? ` · ${dayMonth((balance?.anchorAt ?? a.limit_at)!)}` : ''}`
      : availableLimit != null
        ? `available limit as per ${balance?.source === 'user' ? 'your entry' : 'bank SMS'}${(balance?.anchorAt ?? a.limit_at) != null ? ` · ${dayMonth((balance?.anchorAt ?? a.limit_at)!)}` : ''}`
        : null
    : balanceSource(balance);
  const amountColor = isLoan ? colors.danger : isNegative ? colors.danger : colors.text;
  const label = [
    `${issuerDisplay} ${kindLabel(a.kind, a.key)}${a.last ? ` ending ${a.last}` : ''}.`,
    isCard
      ? outstanding != null
        ? outstanding > 0
          ? `${isDueFallback ? 'Statement due' : 'Outstanding owed'} minus ${formatPaise(outstanding)}.`
          : 'No outstanding liability.'
        : 'Outstanding unknown.'
      : amount != null
        ? `${isLoan ? 'Balance owed' : 'Balance'} ${formatPaise(amount)}, ${source}.`
        : 'No balance yet.',
    isCard && availableLimit != null ? `Available limit ${formatPaise(availableLimit)}.` : '',
    spent ? `Spent ${formatPaise(spent)} this month.` : '',
  ].join(' ');

  const body = (
    <>
      <View style={styles.top}>
        <IssuerMark a={a} />
        <View style={{ flex: 1, marginLeft: 12, marginRight: amount != null || isCard ? 10 : 0, minWidth: 0 }}>
          <Text style={[fonts.heading, { color: colors.text, fontSize: 15, letterSpacing: 0 }]} numberOfLines={2}>
            {issuerDisplay}
          </Text>
          <View style={styles.metaRow}>
            <Text style={{ color: colors.textMuted, fontSize: 12 }} numberOfLines={1}>
              {title}
            </Text>
            {a.last ? (
              <View style={[styles.acctPill, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}>
                <Text style={[fonts.mono, { color: colors.onSurfaceAlt, fontSize: 11, letterSpacing: 0.3 }]}>{`••${a.last}`}</Text>
              </View>
            ) : null}
          </View>
        </View>
        {isCard ? (
          outstanding != null ? (
            outstanding > 0 ? (
              <View style={{ alignItems: 'flex-end', flexShrink: 0 }}>
                <Text style={[fonts.display, { color: colors.danger, fontSize: 18 }]} testID={`balance-${a.key}`}>
                  {balance?.estimated && !isDueFallback ? '≈ ' : ''}−{formatPaise(outstanding)}
                </Text>
                <Text style={{ color: colors.textMuted, fontSize: 10, fontWeight: '600' }}>
                  {isDueFallback ? 'Statement due' : 'Outstanding'}
                </Text>
              </View>
            ) : (
              <View style={{ alignItems: 'flex-end', flexShrink: 0 }}>
                <Text style={[fonts.display, { color: colors.text, fontSize: 18 }]} testID={`balance-${a.key}`}>
                  {formatPaise(0)}
                </Text>
                <Text style={{ color: colors.textMuted, fontSize: 10, fontWeight: '600' }}>No outstanding</Text>
              </View>
            )
          ) : (
            <Text style={{ color: colors.textMuted, fontSize: 12, flexShrink: 0, textAlign: 'right' }} testID={`outstanding-unknown-${a.key}`}>
              Outstanding{'\n'}unknown
            </Text>
          )
        ) : amount != null ? (
          <View style={{ alignItems: 'flex-end', flexShrink: 0 }}>
            <Text style={[fonts.display, { color: amountColor, fontSize: 18 }]} testID={`balance-${a.key}`}>
              {balance?.estimated ? '≈ ' : ''}
              {isLoan && amount > 0 ? '−' : ''}
              {formatPaise(amount)}
            </Text>
          </View>
        ) : (
          <Text style={{ color: colors.textMuted, fontSize: 12, flexShrink: 0 }} testID={`no-balance-${a.key}`}>
            No balance yet
          </Text>
        )}
      </View>

      {source ? (
        <Text style={{ color: colors.textMuted, fontSize: 11, marginTop: 6 }} numberOfLines={2}>
          {source}
        </Text>
      ) : null}

      {merged.length > 0 ? (
        <View style={[styles.line, { borderTopColor: colors.border }]}>
          <Ionicons name="git-merge-outline" size={16} color={colors.primary} />
          <Text style={{ color: colors.textMuted, fontSize: 12, flex: 1, marginLeft: 6 }} numberOfLines={2}>
            Includes {merged.map((m) => `${m.issuerName}${m.last ? ` ••${m.last}` : ''}`).join(', ')}
          </Text>
          {onManageClub ? <Button title="Manage" variant="text" compact onPress={onManageClub} testID={`manage-club-${a.key}`} /> : null}
        </View>
      ) : null}

      {isCard && availableLimit != null ? (
        <View style={[styles.line, { borderTopColor: colors.border }]}>
          <Text style={{ color: colors.textMuted, fontSize: 13, flex: 1 }}>Available limit</Text>
          <Text style={{ color: colors.textMuted, fontSize: 13, fontWeight: '700' }} testID={`avail-limit-${a.key}`}>
            {balance?.estimated && liabKind !== 'user' ? '≈ ' : ''}
            {formatPaise(availableLimit)}
          </Text>
        </View>
      ) : null}

      {isCard && !isDueFallback && balance?.statementDuePaise != null ? (
        <View style={[styles.line, { borderTopColor: colors.border }]}>
          <Text style={{ color: colors.textMuted, fontSize: 13, flex: 1 }}>Statement due{balance.statementDueAt != null ? ` · ${dayMonth(balance.statementDueAt)}` : ''}</Text>
          <Text style={{ color: colors.text, fontSize: 14, fontWeight: '800' }}>{formatPaise(balance.statementDuePaise)}</Text>
        </View>
      ) : null}

      {isCard && availableLimit == null && outstanding == null && onSetBalance ? (
        <View style={[styles.line, { borderTopColor: colors.border }]}>
          <Text style={{ color: colors.textMuted, fontSize: 13, flex: 1 }}>
            Spent <Text style={{ color: colors.text, fontWeight: '800' }}>{formatPaise(spent, { decimals: false })}</Text> this month
          </Text>
          <Button title="Set available" variant="tonal" icon="create-outline" compact onPress={onSetBalance} testID={`set-balance-${a.key}`} />
        </View>
      ) : null}

      {amount == null && !isCard ? (
        <View style={[styles.line, { borderTopColor: colors.border }]}>
          <Text style={{ color: colors.textMuted, fontSize: 13, flex: 1 }}>
            {spent ? (
              <>
                Spent <Text style={{ color: colors.text, fontWeight: '800' }}>{formatPaise(spent, { decimals: false })}</Text> this month
              </>
            ) : (
              'No balance or transactions yet'
            )}
          </Text>
          {onSetBalance ? <Button title={isLoan ? 'Set owed' : 'Set balance'} variant="tonal" icon="create-outline" compact onPress={onSetBalance} testID={`set-balance-${a.key}`} /> : null}
        </View>
      ) : isNegative && !derivedTxns ? (
        <View style={[styles.line, { borderTopColor: colors.border }]}>
          <Text style={{ color: colors.danger, fontSize: 12, flex: 1 }}>
            Below zero — some alerts may be missing. {onSetBalance ? 'Review or update.' : 'Open ledger to inspect or update.'}
          </Text>
          {onSetBalance ? <Button title="Update" variant="tonal" icon="create-outline" compact onPress={onSetBalance} testID={`update-balance-${a.key}`} /> : null}
        </View>
      ) : !isCard && balance?.stale && onSetBalance ? (
        <View style={[styles.line, { borderTopColor: colors.border }]}>
          <Text style={{ color: colors.textMuted, fontSize: 13, flex: 1 }}>
            Some alerts are missing, so the balance can't be worked out
            {spent ? (
              <Text>
                {' · spent '}
                <Text style={{ color: colors.text, fontWeight: '800' }}>{formatPaise(spent, { decimals: false })}</Text> this month
              </Text>
            ) : null}
          </Text>
          <Button title="Update" variant="tonal" icon="create-outline" compact onPress={onSetBalance} testID={`update-balance-${a.key}`} />
        </View>
      ) : spent ? (
        <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 8 }}>Spent {formatPaise(spent, { decimals: false })} this month</Text>
      ) : null}

      {debit && !a.linkedTo && onLink ? (
        <View style={[styles.line, { borderTopColor: colors.border }]}>
          <Ionicons name="link-outline" size={16} color={colors.textMuted} />
          <Text style={{ color: colors.textMuted, fontSize: 13, flex: 1, marginLeft: 6 }}>Not linked to a bank account</Text>
          <Button title="Link" variant="tonal" compact onPress={() => onLink(a)} testID={`link-${a.key}`} />
        </View>
      ) : null}

      {cards?.map((c) => (
        <View key={c.key} style={[styles.line, { borderTopColor: colors.border }]} testID={`linked-${c.key}`}>
          <Ionicons name="card-outline" size={18} color={colors.textMuted} />
          <View style={{ flex: 1, marginLeft: 8 }}>
            <Text style={{ color: colors.text, fontSize: 13, fontWeight: '700' }}>
              Debit card <Text style={fonts.mono}>{`••${c.last}`}</Text>
            </Text>
            <Text style={{ color: colors.textMuted, fontSize: 12 }}>{c.linkAuto ? 'Linked automatically' : 'Linked by you'}</Text>
          </View>
          {onLink ? <Button title="Change" variant="text" compact onPress={() => onLink(c)} testID={`change-link-${c.key}`} /> : null}
        </View>
      ))}
    </>
  );

  // the brand stripe keeps a bank recognisable at a glance
  const stripe = <View style={[styles.stripe, { backgroundColor: accountTint(a) }]} />;
  if (!onPress) {
    return (
      <View style={[styles.card, cardStyle]}>
        {stripe}
        {body}
      </View>
    );
  }
  return (
    <PressableScale onPress={onPress} accessibilityRole="button" accessibilityLabel={label} testID={`account-${a.key}`} style={[styles.card, cardStyle]}>
      {stripe}
      {body}
    </PressableScale>
  );
}

/** Account name for lists and pickers: "HDFC Bank ••1234", "HDFC Bank Debit Card ••5678". */
export function accountName(a: Pick<AccountRowV2, 'key' | 'issuer_name' | 'last' | 'displayName'>): string {
  return debitCardTitle(a) ?? `${displayAccountIssuer(a)}${a.last ? ` ${masked(a.last)}` : ''}`;
}

export { stamp };

const styles = StyleSheet.create({
  card: { marginHorizontal: 12, marginBottom: 10, paddingHorizontal: 14, paddingVertical: 14, overflow: 'hidden' },
  stripe: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 4 },
  top: { flexDirection: 'row', alignItems: 'center' },
  metaRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginTop: 3 },
  acctPill: { paddingHorizontal: 6, paddingVertical: 1, borderRadius: 5, borderWidth: StyleSheet.hairlineWidth },
  mark: { alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  markBadge: { position: 'absolute', right: -3, bottom: -3, width: 18, height: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  line: { flexDirection: 'row', alignItems: 'center', borderTopWidth: StyleSheet.hairlineWidth, marginTop: 12, paddingTop: 10, minHeight: 44 },
});
