/** Sheets for an account: set the current balance by hand, and link a debit card to a bank account. */
import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { balanceAt, parseRupees } from '../db/ledger';
import { accountName, displayAccountIssuer } from './AccountCard';
import { Button, SectionTitle, Sheet, SheetRow } from './components';
import { clearUserBalance, clearUserOutstanding, linkCard, mergeAccounts, renameAccount, setUserBalance, setUserOutstanding, unmergeAccount, type AccountBalance, type AccountRowV2 } from './data';
import { confirm, errorText, info, toast } from './dialogs';
import { formatPaise, monthLabel } from './format';
import { useTheme } from './theme';

export function BalanceSheet({ account, balance, monthStart, onClose }: { account: AccountRowV2 | null; balance?: AccountBalance; monthStart?: number; onClose: () => void }) {
  const { colors, fonts, radii } = useTheme();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (account) setText(balance?.source === 'user' && balance.balancePaise != null ? String(balance.balancePaise / 100) : '');
  }, [account, balance]);
  const paise = parseRupees(text);
  const [fromStart, setFromStart] = useState(false);
  const at = fromStart && monthStart != null ? monthStart : undefined;
  const current = !balance ? null : account?.kind === 'credit_card' ? balance.availableLimitPaise ?? null : balanceAt(balance.ledger, balance.anchors, at);
  const unchanged = paise != null && paise === current;
  const card = account?.kind === 'credit_card';
  const loan = account?.kind === 'loan';
  const title = card ? 'Set available limit' : loan ? 'Set loan balance owed' : 'Set current balance';

  const save = async () => {
    if (!account || paise == null || unchanged) return;
    setBusy(true);
    try {
      if (await setUserBalance(account.key, paise, at)) {
        toast(`Balance set to ${formatPaise(paise)}`);
        onClose();
      } else info('Not available yet', 'Setting a balance needs the updated data layer. Try again after updating the app.');
    } catch (e) {
      info('Could not save', errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet visible={!!account} onClose={onClose} title={title} testID="balance-sheet">
      <View style={{ paddingHorizontal: 20, paddingBottom: 12 }}>
        <Text style={{ color: colors.textMuted, lineHeight: 20 }}>
          {account ? accountName(account) : ''}:{' '}
          {card
            ? 'enter the limit you can still spend now. Card spends and payments from SMS move it from here, and a limit stated by the bank replaces it.'
            : loan
              ? 'enter the remaining amount owed on this loan. Payments and charges from SMS move it from here.'
              : 'enter what the account holds now. New transactions from bank SMS move it from here, and a balance stated by the bank replaces it.'}
        </Text>
        <View style={[styles.field, { borderColor: paise == null && text ? colors.danger : colors.primary, borderRadius: Math.min(radii.button, 14), backgroundColor: colors.surfaceAlt }]}>
          <Text style={[fonts.display, { color: colors.textMuted, fontSize: 26 }]}>₹</Text>
          <TextInput
            value={text}
            onChangeText={(t) => setText(t.replace(/[^\d.,]/g, ''))}
            keyboardType="decimal-pad"
            placeholder="0"
            placeholderTextColor={colors.textMuted}
            autoFocus
            style={[fonts.display, styles.input, { color: colors.text }]}
            accessibilityLabel="Current balance in rupees"
            testID="balance-input"
            onSubmitEditing={() => void save()}
          />
        </View>
        <AsOf monthStart={monthStart} fromStart={fromStart} onChange={setFromStart} />
        <Button title={unchanged ? 'Already this amount' : 'Save balance'} icon="checkmark" onPress={() => void save()} disabled={paise == null || unchanged} busy={busy} style={{ marginTop: 16 }} testID="balance-save" />
        {balance?.source === 'user' && account ? (
          <Button
            title="Clear my balance"
            variant="text"
            style={{ marginTop: 4 }}
            testID="balance-clear"
            onPress={async () => {
              await clearUserBalance(account.key);
              toast('Balance cleared');
              onClose();
            }}
          />
        ) : null}
      </View>
    </Sheet>
  );
}

/** When the entered amount applies: from now, or as the opening of the month being viewed. */
function AsOf({ monthStart, fromStart, onChange }: { monthStart?: number; fromStart: boolean; onChange: (v: boolean) => void }) {
  const { colors } = useTheme();
  if (monthStart == null) return null;
  return (
    <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
      {[false, true].map((v) => (
        <Button
          key={String(v)}
          title={v ? `Opening of ${monthLabel(monthStart)}` : 'As of now'}
          variant={v === fromStart ? 'tonal' : 'outline'}
          compact
          onPress={() => onChange(v)}
          style={{ flex: 1, borderColor: colors.border }}
          testID={v ? 'asof-month' : 'asof-now'}
        />
      ))}
    </View>
  );
}

export function OutstandingSheet({ account, balance, monthStart, onClose }: { account: AccountRowV2 | null; balance?: AccountBalance; monthStart?: number; onClose: () => void }) {
  const { colors, fonts, radii } = useTheme();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (account) {
      setText(balance?.liabilityKind === 'user' && balance.outstandingPaise != null ? String(balance.outstandingPaise / 100) : '');
    }
  }, [account, balance]);
  const paise = parseRupees(text);
  const [fromStart, setFromStart] = useState(false);
  const at = fromStart && monthStart != null ? monthStart : undefined;
  const current = balance ? balanceAt(balance.ledger, balance.anchors, at, true) ?? 0 : null;
  const unchanged = paise != null && paise === current;

  const save = async () => {
    if (!account || paise == null || unchanged) return;
    setBusy(true);
    try {
      if (await setUserOutstanding(account.key, paise, at)) {
        toast(`Outstanding set to ${formatPaise(paise)}`);
        onClose();
      } else info('Not available yet', 'Setting outstanding needs the updated data layer.');
    } catch (e) {
      info('Could not save', errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet visible={!!account} onClose={onClose} title="Set outstanding owed" testID="outstanding-sheet">
      <View style={{ paddingHorizontal: 20, paddingBottom: 12 }}>
        <Text style={{ color: colors.textMuted, lineHeight: 20 }}>
          {account ? accountName(account) : ''}: enter the total amount you currently owe on this card (0 if paid in full). No total limit is needed. Card spends and payments after this entry move it automatically.
        </Text>
        <View style={[styles.field, { borderColor: paise == null && text ? colors.danger : colors.primary, borderRadius: Math.min(radii.button, 14), backgroundColor: colors.surfaceAlt }]}>
          <Text style={[fonts.display, { color: colors.textMuted, fontSize: 26 }]}>₹</Text>
          <TextInput
            value={text}
            onChangeText={(t) => setText(t.replace(/[^\d.,]/g, ''))}
            keyboardType="decimal-pad"
            placeholder="0"
            placeholderTextColor={colors.textMuted}
            autoFocus
            style={[fonts.display, styles.input, { color: colors.text }]}
            accessibilityLabel="Outstanding owed in rupees"
            testID="outstanding-input"
            onSubmitEditing={() => void save()}
          />
        </View>
        <AsOf monthStart={monthStart} fromStart={fromStart} onChange={setFromStart} />
        <Button title={unchanged ? 'Already this amount' : 'Save outstanding'} icon="checkmark" onPress={() => void save()} disabled={paise == null || unchanged} busy={busy} style={{ marginTop: 16 }} testID="outstanding-save" />
        {balance?.liabilityKind === 'user' && account ? (
          <Button
            title="Clear my outstanding"
            variant="text"
            style={{ marginTop: 4 }}
            testID="outstanding-clear"
            onPress={async () => {
              await clearUserOutstanding(account.key);
              toast('Outstanding cleared');
              onClose();
            }}
          />
        ) : null}
      </View>
    </Sheet>
  );
}

export function LinkSheet({ card, banks, onClose }: { card: AccountRowV2 | null; banks: AccountRowV2[]; onClose: () => void }) {
  const { colors } = useTheme();
  // same bank first: a debit card almost always belongs to an account at its own bank
  const sorted = card ? [...banks].sort((a, b) => Number(b.issuer_id === card.issuer_id) - Number(a.issuer_id === card.issuer_id)) : banks;
  const run = async (bankKey: string | null) => {
    if (!card) return;
    try {
      if (await linkCard(card.key, bankKey)) toast(bankKey ? 'Card linked' : 'Card unlinked');
      else info('Not available yet', 'Linking cards needs the updated data layer.');
      onClose();
    } catch (e) {
      info('Could not link', errorText(e));
    }
  };
  return (
    <Sheet visible={!!card} onClose={onClose} title={card ? `Link ${accountName(card)}` : undefined} testID="link-sheet">
      <Text style={{ color: colors.textMuted, paddingHorizontal: 20, paddingBottom: 8, lineHeight: 20 }}>
        Pick the bank account this card spends from. Its transactions then count for that account’s balance.
      </Text>
      {sorted.length === 0 ? <Text style={{ color: colors.textMuted, paddingHorizontal: 20, paddingBottom: 12 }}>No bank accounts found yet.</Text> : null}
      {sorted.map((b) => (
        <SheetRow key={b.key} icon="business-outline" label={accountName(b)} selected={card?.linkedTo === b.key} onPress={() => void run(b.key)} testID={`link-to-${b.key}`} />
      ))}
      {card?.linkedTo ? <SheetRow icon="unlink-outline" label="Unlink" destructive onPress={() => void run(null)} testID="link-unlink" /> : null}
    </Sheet>
  );
}

/** Standalone rename sheet: works for any account without requiring clubbing. */
export function RenameAccountSheet({ account, onClose }: { account: AccountRowV2 | null; onClose: () => void }) {
  const { colors, radii } = useTheme();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (account) setText(displayAccountIssuer(account));
  }, [account]);

  const trimmed = text.trim();
  const save = async () => {
    if (!account || !trimmed) return;
    setBusy(true);
    try {
      await renameAccount(account.key, trimmed === account.issuer_name ? null : trimmed);
      toast(`Renamed to ${trimmed}`);
      onClose();
    } catch (e) {
      info('Could not rename', errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet visible={!!account} onClose={onClose} title="Rename account" testID="rename-sheet">
      <View style={{ paddingHorizontal: 20, paddingBottom: 12 }}>
        <Text style={{ color: colors.textMuted, lineHeight: 20 }}>
          {account ? `${account.issuer_name}${account.last ? ` ••${account.last}` : ''}: ` : ''}
          give this account a name you recognise. This changes its label across Money, ledger headers, pickers, and transactions without changing its account key.
        </Text>
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder={account?.issuer_name ?? 'Account name'}
          placeholderTextColor={colors.textMuted}
          autoFocus
          style={[styles.nameInput, { marginTop: 14, color: colors.text, backgroundColor: colors.surfaceAlt, borderColor: colors.primary, borderRadius: Math.min(radii.button, 12) }]}
          accessibilityLabel="Account name"
          testID="rename-input"
          onSubmitEditing={() => void save()}
        />
        <Button title="Save name" icon="checkmark" onPress={() => void save()} disabled={!trimmed || busy} busy={busy} style={{ marginTop: 16 }} testID="rename-save" />
        {account?.displayName ? (
          <Button
            title={`Reset to ${account.issuer_name}`}
            variant="text"
            style={{ marginTop: 4 }}
            testID="rename-reset"
            onPress={async () => {
              await renameAccount(account.key, null);
              toast(`Reset to ${account.issuer_name}`);
              onClose();
            }}
          />
        ) : null}
      </View>
    </Sheet>
  );
}

/**
 * Club / merge two accounts together non-destructively, rename the combined account,
 * or unclub any previously merged accounts. Existing and future SMS from either account
 * roll up into the primary account with zero double-counting.
 */
export function ClubAccountsSheet({
  account,
  allAccounts,
  onClose,
}: {
  account: AccountRowV2 | null;
  allAccounts: AccountRowV2[];
  onClose: () => void;
}) {
  const { colors, radii } = useTheme();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (account) setName(displayAccountIssuer(account));
  }, [account]);

  const candidates = account
    ? allAccounts.filter((x) => x.key !== account.key && x.source === account.source && x.kind === account.kind && !x.isDebitCard)
    : [];
  const merged = account?.mergedSources ?? [];

  const doRename = async () => {
    if (!account) return;
    const trimmed = name.trim();
    if (!trimmed) return;
    setBusy(true);
    try {
      await renameAccount(account.key, trimmed === account.issuer_name ? null : trimmed);
      toast(`Renamed to ${trimmed}`);
      onClose();
    } catch (e) {
      info('Could not rename', errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const doClub = async (other: AccountRowV2) => {
    if (!account) return;
    const combinedName = name.trim() || displayAccountIssuer(account);
    const ok = await confirm(
      'Club accounts together?',
      `${accountName(other)} will roll into ${combinedName}${account.last ? ` ••${account.last}` : ''}. All past and future transactions and balances will be combined. You can unclub them anytime.`,
      'Club accounts',
    );
    if (!ok) return;
    setBusy(true);
    try {
      await mergeAccounts(other.key, account.key, combinedName);
      toast(`Clubbed into ${combinedName}`);
      onClose();
    } catch (e) {
      info('Could not club accounts', errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const doUnclub = async (src: { key: string; issuerName: string; last: string }) => {
    const ok = await confirm(
      'Unclub account?',
      `${src.issuerName}${src.last ? ` ••${src.last}` : ''} will become a separate account again with all of its transactions intact.`,
      'Unclub',
    );
    if (!ok) return;
    setBusy(true);
    try {
      await unmergeAccount(src.key);
      toast(`${src.issuerName} unclubbed`);
      onClose();
    } catch (e) {
      info('Could not unclub', errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet visible={!!account} onClose={onClose} title="Manage & club accounts" testID="club-sheet">
      <View style={{ paddingHorizontal: 20, paddingBottom: 12 }}>
        <Text style={{ color: colors.textMuted, lineHeight: 20 }}>
          {account ? `${accountName(account)}: ` : ''}
          club another account that is the same real bank account (for example when one alert arrived under a different sender name). All past and future SMS combine automatically.
        </Text>

        <SectionTitle style={{ marginHorizontal: 0 }}>Account name</SectionTitle>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <TextInput
            value={name}
            onChangeText={setName}
            placeholder={account?.issuer_name ?? 'Account name'}
            placeholderTextColor={colors.textMuted}
            style={[styles.nameInput, { color: colors.text, backgroundColor: colors.surfaceAlt, borderColor: colors.border, borderRadius: Math.min(radii.button, 12) }]}
            accessibilityLabel="Account display name"
            testID="club-name-input"
          />
          <Button title="Save" compact disabled={busy || !name.trim()} onPress={() => void doRename()} testID="club-rename-save" />
        </View>

        {merged.length > 0 ? (
          <>
            <SectionTitle style={{ marginHorizontal: 0 }}>Clubbed into this account</SectionTitle>
            {merged.map((m) => (
              <SheetRow
                key={m.key}
                icon="git-merge-outline"
                label={`${m.issuerName}${m.last ? ` ••${m.last}` : ''}`}
                sub="Tap to separate back into its own account"
                destructive
                onPress={() => void doUnclub(m)}
                testID={`unclub-${m.key}`}
              />
            ))}
          </>
        ) : null}

        <SectionTitle style={{ marginHorizontal: 0 }}>Club another account in</SectionTitle>
        {candidates.length === 0 ? (
          <Text style={{ color: colors.textMuted, paddingBottom: 8 }}>No other matching accounts to club.</Text>
        ) : (
          candidates.map((c) => (
            <SheetRow
              key={c.key}
              icon={c.kind === 'credit_card' ? 'card-outline' : c.kind === 'wallet' ? 'wallet-outline' : 'business-outline'}
              label={accountName(c)}
              sub={`${c.txn_count} ${c.txn_count === 1 ? 'transaction' : 'transactions'}`}
              onPress={() => void doClub(c)}
              testID={`club-with-${c.key}`}
            />
          ))
        )}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  field: { flexDirection: 'row', alignItems: 'center', borderWidth: 2, paddingHorizontal: 16, marginTop: 16, minHeight: 64 },
  input: { flex: 1, fontSize: 28, marginLeft: 8, paddingVertical: 8 },
  nameInput: { flex: 1, borderWidth: 1, paddingHorizontal: 12, minHeight: 44, fontSize: 15 },
});
