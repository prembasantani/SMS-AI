import { useHeaderHeight } from '@react-navigation/elements';
import React, { useEffect, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useLive } from '../../db/events';
import { isPhoneAddress, threadKeyFor } from '../../db/keys';
import { native, smsAvailable, type SimInfo } from '../../db/native';
import { phoneThreads } from '../../db/repo';
import { syncNow } from '../../db/sync';
import { Avatar, IconButton, Notice } from '../components';
import { errorText, info } from '../dialogs';
import type { RootProps } from '../navTypes';
import { useTheme } from '../theme';

export function ComposeScreen({ navigation, route }: RootProps<'Compose'>) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const headerHeight = useHeaderHeight();
  const [to, setTo] = useState(route.params?.address ?? '');
  const [body, setBody] = useState(route.params?.body ?? '');
  const [sending, setSending] = useState(false);
  const [sims, setSims] = useState<SimInfo[]>([]);
  const [subId, setSubId] = useState(-1);
  const available = smsAvailable();

  const { data: suggestions } = useLive(() => phoneThreads(to), [to], ['messages']);

  useEffect(() => {
    if (!available) return;
    void native.getSims().then((s) => {
      setSims(s);
      setSubId(s[0]?.subId ?? -1);
    });
  }, [available]);

  const valid = isPhoneAddress(to);

  const send = async () => {
    if (!valid || !body.trim() || sending) return;
    setSending(true);
    try {
      await native.sendSms(to.trim(), body.trim(), subId);
      void syncNow();
      navigation.replace('Thread', { key: threadKeyFor(to).key, address: to.trim() });
    } catch (e) {
      info('Message not sent', errorText(e));
    } finally {
      setSending(false);
    }
  };

  return (
    <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={headerHeight} style={{ flex: 1, backgroundColor: colors.bg }} testID="screen-compose">
      {!available ? <Notice icon="logo-android" text="Sending SMS is available only in the Android app." tone="warn" testID="compose-android-only" /> : null}
      <View style={[styles.toRow, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
        <Text style={{ color: colors.textMuted, width: 32 }}>To</Text>
        <TextInput
          value={to}
          onChangeText={setTo}
          placeholder="Name or phone number"
          placeholderTextColor={colors.textMuted}
          keyboardType="phone-pad"
          autoFocus
          style={[styles.toInput, { color: colors.text }]}
          accessibilityLabel="Recipient"
          testID="compose-to"
        />
      </View>
      <FlatList
        data={suggestions ?? []}
        keyExtractor={(t) => t.key}
        keyboardShouldPersistTaps="handled"
        renderItem={({ item }) => (
          <Pressable
            onPress={() => navigation.replace('Thread', { key: item.key, address: item.address, name: item.name })}
            accessibilityRole="button"
            accessibilityLabel={`Message ${item.name}`}
            testID={`compose-suggestion-${item.key}`}
            style={({ pressed }) => [styles.sugg, { backgroundColor: pressed ? colors.surfaceAlt : colors.surface, borderBottomColor: colors.border }]}
          >
            <Avatar name={item.name} seed={item.key} isPhone size={36} />
            <View style={{ marginLeft: 12, flex: 1 }}>
              <Text style={{ color: colors.text, fontSize: 15 }} numberOfLines={1}>{item.name}</Text>
              <Text style={{ color: colors.textMuted, fontSize: 12 }}>{item.address}</Text>
            </View>
          </Pressable>
        )}
      />
      <View style={[styles.composer, { backgroundColor: colors.surface, borderTopColor: colors.border, paddingBottom: Math.max(insets.bottom, 8) }]}>
        {sims.length > 1 ? (
          <Pressable
            onPress={() => {
              const i = sims.findIndex((s) => s.subId === subId);
              setSubId(sims[(i + 1) % sims.length].subId);
            }}
            accessibilityRole="button"
            accessibilityLabel="Switch SIM"
            testID="compose-sim"
            style={[styles.sim, { borderColor: colors.primary }]}
          >
            <Text style={{ color: colors.primary, fontSize: 12, fontWeight: '700' }}>
              {sims.find((s) => s.subId === subId)?.label || `SIM ${(sims.find((s) => s.subId === subId)?.slot ?? 0) + 1}`}
            </Text>
          </Pressable>
        ) : null}
        <TextInput
          value={body}
          onChangeText={setBody}
          placeholder="Text message"
          placeholderTextColor={colors.textMuted}
          multiline
          style={[styles.input, { color: colors.text, backgroundColor: colors.surfaceAlt }]}
          accessibilityLabel="Message text"
          testID="compose-body"
        />
        <IconButton icon="send" label="Send message" color={colors.primary} disabled={!available || !valid || !body.trim() || sending} onPress={() => void send()} testID="compose-send" />
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  toRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, minHeight: 52, borderBottomWidth: StyleSheet.hairlineWidth },
  toInput: { flex: 1, fontSize: 16, minHeight: 44 },
  sugg: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, minHeight: 56, borderBottomWidth: StyleSheet.hairlineWidth },
  composer: { flexDirection: 'row', alignItems: 'flex-end', paddingHorizontal: 8, paddingTop: 8, borderTopWidth: StyleSheet.hairlineWidth },
  input: { flex: 1, minHeight: 44, maxHeight: 140, borderRadius: 22, paddingHorizontal: 16, paddingVertical: 10, fontSize: 15 },
  sim: { borderWidth: 1, borderRadius: 16, paddingHorizontal: 10, minHeight: 44, justifyContent: 'center', marginRight: 6 },
});
