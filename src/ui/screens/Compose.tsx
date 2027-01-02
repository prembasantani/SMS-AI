import React, { useEffect, useMemo, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useHeaderHeight } from '@react-navigation/elements';

import { buildRecipients, searchRecipients, typedNumber, type Recipient } from '../../db/contacts';
import { useLive } from '../../db/events';
import { threadKeyFor } from '../../db/keys';
import { native, smsAvailable } from '../../db/native';
import { phoneThreads } from '../../db/repo';
import { Avatar, Empty, Notice, useBottomInset } from '../components';
import type { RootProps } from '../navTypes';
import { useTheme } from '../theme';

/** Pick who to message: the whole screen is the contact list; typing happens in the chat that opens. */
export function ComposeScreen({ navigation, route }: RootProps<'Compose'>) {
  const { colors } = useTheme();
  const headerHeight = useHeaderHeight();
  const bottomPad = useBottomInset(24);
  const [query, setQuery] = useState(route.params?.address ?? '');
  const [contacts, setContacts] = useState<Array<{ name: string; number: string }> | null>(null);
  const available = smsAvailable();
  const { data: chats } = useLive(() => phoneThreads('', 1000), [], ['messages']);

  useEffect(() => {
    void native.listContacts().then(setContacts);
  }, []);

  const all = useMemo(() => buildRecipients(contacts ?? [], chats ?? []), [contacts, chats]);
  const shown = useMemo(() => searchRecipients(all, query), [all, query]);
  const typed = typedNumber(query, shown);

  const open = (r: { address: string; name?: string }) =>
    navigation.replace('Thread', { key: threadKeyFor(r.address).key, address: r.address, name: r.name, draft: route.params?.body, fromCompose: true });

  const row = (r: Recipient) => (
    <Pressable
      onPress={() => open(r)}
      accessibilityRole="button"
      accessibilityLabel={`Message ${r.name}, ${r.address}`}
      testID={`compose-suggestion-${r.key}`}
      style={({ pressed }) => [styles.row, { backgroundColor: pressed ? colors.surfaceAlt : colors.surface, borderBottomColor: colors.border }]}
    >
      <Avatar name={r.name} seed={r.key} isPhone size={40} />
      <View style={{ marginLeft: 12, flex: 1 }}>
        <Text style={{ color: colors.text, fontSize: 16 }} numberOfLines={1}>{r.name}</Text>
        <Text style={{ color: colors.textMuted, fontSize: 13 }} numberOfLines={1}>{r.address}</Text>
      </View>
    </Pressable>
  );

  return (
    <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={headerHeight} style={{ flex: 1, backgroundColor: colors.bg }} testID="screen-compose">
      {!available ? <Notice icon="logo-android" text="Sending SMS is available only in the Android app." tone="warn" testID="compose-android-only" /> : null}
      <View style={[styles.toRow, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
        <Text style={{ color: colors.textMuted, width: 32 }}>To</Text>
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Name or phone number"
          placeholderTextColor={colors.textMuted}
          autoFocus
          autoCorrect={false}
          style={[styles.toInput, { color: colors.text }]}
          accessibilityLabel="Recipient"
          testID="compose-to"
        />
      </View>
      {typed ? (
        <Pressable onPress={() => open({ address: typed })} accessibilityRole="button" testID="compose-typed" style={[styles.row, { backgroundColor: colors.primarySoft, borderBottomColor: colors.border }]}>
          <Text style={{ color: colors.onPrimarySoft, fontSize: 16, fontWeight: '700' }}>Send to {typed}</Text>
        </Pressable>
      ) : null}
      {available && contacts && contacts.length === 0 ? (
        <Notice icon="people-outline" text="No phone contacts. Allow Contacts for Pawket to search your phone book." testID="compose-no-contacts" />
      ) : null}
      <FlatList
        data={shown}
        keyExtractor={(r) => r.key}
        contentContainerStyle={{ paddingBottom: bottomPad }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        renderItem={({ item }) => row(item)}
        ListEmptyComponent={typed ? undefined : <Empty icon="people-outline" title={query ? 'No match' : 'No contacts yet'} body="Type a phone number to message it." />}
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  toRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, minHeight: 52, borderBottomWidth: StyleSheet.hairlineWidth },
  toInput: { flex: 1, fontSize: 16, minHeight: 44 },
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, minHeight: 60, borderBottomWidth: StyleSheet.hairlineWidth },
});
