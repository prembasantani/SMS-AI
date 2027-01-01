/** Sheets for an account: set the current balance by hand, and link a debit card to a bank account. */
import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { parseRupees } from '../db/ledger';
import { accountName } from './AccountCard';
import { Button, Sheet, SheetRow } from './components';
import { clearUserBalance, linkCard, setUserBalance, type AccountBalance, type AccountRowV2 } from './data';
import { errorText, info, toast } from './dialogs';
import { formatPaise } from './format';
import { useTheme } from './theme';

export function BalanceSheet({ account, balance, onClose }: { account: AccountRowV2 | null; balance?: AccountBalance; onClose: () => void }) {
  const { colors, fonts, radii } = useTheme();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (account) setText(balance?.source === 'user' && balance.balancePaise != null ? String(balance.balancePaise / 100) : '');
  }, [account, balance]);
  const paise = parseRupees(text);
  const card = account?.kind === 'credit_card';

  const save = async () => {
    if (!account || paise == null) return;
    setBusy(true);
    try {
      if (await setUserBalance(account.key, paise)) {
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
    <Sheet visible={!!account} onClose={onClose} title={card ? 'Set available limit' : 'Set current balance'} testID="balance-sheet">
      <View style={{ paddingHorizontal: 20, paddingBottom: 12 }}>
        <Text style={{ color: colors.textMuted, lineHeight: 20 }}>
          {account ? accountName(account) : ''}:{' '}
          {card
            ? 'enter the limit you can still spend now. Card spends and payments from SMS move it from here, and a limit stated by the bank replaces it.'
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
        <Button title="Save balance" icon="checkmark" onPress={() => void save()} disabled={paise == null} busy={busy} style={{ marginTop: 16 }} testID="balance-save" />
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

const styles = StyleSheet.create({
  field: { flexDirection: 'row', alignItems: 'center', borderWidth: 2, paddingHorizontal: 16, marginTop: 16, minHeight: 64 },
  input: { flex: 1, fontSize: 28, marginLeft: 8, paddingVertical: 8 },
});
