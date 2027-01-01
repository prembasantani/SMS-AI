import * as Clipboard from 'expo-clipboard';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useHeaderHeight } from '@react-navigation/elements';

import { useLive } from '../../db/events';
import { native, smsAvailable, type SimInfo } from '../../db/native';
import { deleteMessages, deleteThread, getThread, listMessages, markThreadRead, setBlocked, type MessageRow } from '../../db/repo';
import { syncNow } from '../../db/sync';
import { categoryOf, Chip, IconButton, Ionicons, Menu, Notice, Sheet, SheetRow } from '../components';
import { confirm, errorText, info, toast } from '../dialogs';
import { dayHeader, formatPaise, isSameDay, splitOtp, time12 } from '../format';
import type { RootProps } from '../navTypes';
import { useTheme } from '../theme';
import { TxnSheet } from '../TxnSheet';

const PAGE = 100;

export function ThreadScreen({ route, navigation }: RootProps<'Thread'>) {
  const { key } = route.params;
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const headerHeight = useHeaderHeight();
  const [limit, setLimit] = useState(PAGE);
  const [menuOpen, setMenuOpen] = useState(false);
  const [selected, setSelected] = useState<MessageRow | null>(null);
  const [txnId, setTxnId] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [sims, setSims] = useState<SimInfo[]>([]);
  const [subId, setSubId] = useState<number>(-1);

  const { data: thread } = useLive(() => getThread(key), [key], ['messages', 'blocked']);
  const { data: messages } = useLive(() => listMessages(key, limit), [key, limit], ['messages', 'money']);

  const name = thread?.name ?? route.params.name ?? route.params.address ?? key;
  const address = thread?.address ?? route.params.address ?? key;
  const isPhone = thread ? thread.is_phone === 1 : /^\+?[\d\s()-]{7,}$/.test(address);
  const isDemo = key.startsWith('demo:');
  const canSend = smsAvailable() && isPhone && !isDemo;

  useLayoutEffect(() => {
    navigation.setOptions({
      title: name,
      headerRight: () => (
        <IconButton icon="ellipsis-vertical" label="Conversation options" onPress={() => setMenuOpen(true)} testID="thread-menu" />
      ),
    });
  }, [navigation, name]);

  useEffect(() => {
    if (thread && thread.unread > 0) void markThreadRead(key);
  }, [key, thread]);

  useEffect(() => {
    if (!smsAvailable()) return;
    void native.getSims().then((s) => {
      setSims(s);
      setSubId((cur) => (cur !== -1 ? cur : thread?.last_sub_id && s.some((x) => x.subId === thread.last_sub_id) ? thread.last_sub_id : s[0]?.subId ?? -1));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const send = async () => {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    try {
      await native.sendSms(address, body, subId);
      setText('');
      void syncNow();
    } catch (e) {
      info('Message not sent', errorText(e));
    } finally {
      setSending(false);
    }
  };

  const copy = useCallback(async (value: string, what: string) => {
    await Clipboard.setStringAsync(value);
    toast(`${what} copied`);
  }, []);

  const renderItem = useCallback(
    ({ item, index }: { item: MessageRow; index: number }) => {
      const older = messages?.[index + 1];
      const showDay = !older || !isSameDay(older.date, item.date);
      return (
        <View>
          {showDay ? (
            <Text style={[styles.day, { color: colors.textMuted }]} accessibilityRole="header">
              {dayHeader(item.date)}
            </Text>
          ) : null}
          <Bubble
            m={item}
            onLongPress={() => setSelected(item)}
            onCopyOtp={(otp) => void copy(otp, `OTP ${otp}`)}
            onOpenTxn={() => item.txn_id && setTxnId(item.txn_id)}
          />
        </View>
      );
    },
    [messages, colors, copy],
  );

  const simLabel = useMemo(() => {
    const s = sims.find((x) => x.subId === subId);
    return s ? s.label || `SIM ${s.slot + 1}` : 'SIM';
  }, [sims, subId]);

  return (
    <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={headerHeight} style={{ flex: 1, backgroundColor: colors.bg }} testID="screen-thread">
      {thread?.blocked ? (
        <Notice icon="ban-outline" text="This sender is blocked. New messages are kept but do not notify." action="Unblock" onAction={() => void setBlocked(key, false)} tone="warn" testID="thread-blocked" />
      ) : null}
      <FlatList
        inverted
        data={messages ?? []}
        keyExtractor={(m) => m.id}
        renderItem={renderItem}
        onEndReached={() => {
          if (messages && messages.length >= limit) setLimit((l) => l + PAGE);
        }}
        onEndReachedThreshold={0.5}
        contentContainerStyle={{ paddingVertical: 12 }}
        testID="message-list"
      />
      <View style={[styles.composer, { backgroundColor: colors.surface, borderTopColor: colors.border, paddingBottom: Math.max(insets.bottom, 8) }]}>
        {canSend ? (
          <>
            {sims.length > 1 ? (
              <Pressable
                onPress={() => {
                  const i = sims.findIndex((s) => s.subId === subId);
                  setSubId(sims[(i + 1) % sims.length].subId);
                }}
                accessibilityRole="button"
                accessibilityLabel={`Sending from ${simLabel}. Tap to switch SIM`}
                testID="sim-picker"
                style={[styles.sim, { borderColor: colors.primary }]}
              >
                <Ionicons name="cellular-outline" size={14} color={colors.primary} />
                <Text style={{ color: colors.primary, fontSize: 12, fontWeight: '700', marginLeft: 4 }}>{simLabel}</Text>
              </Pressable>
            ) : null}
            <TextInput
              value={text}
              onChangeText={setText}
              placeholder="Text message"
              placeholderTextColor={colors.textMuted}
              multiline
              style={[styles.input, { color: colors.text, backgroundColor: colors.surfaceAlt }]}
              accessibilityLabel="Message text"
              testID="reply-input"
            />
            <IconButton
              icon="send"
              label="Send message"
              color={colors.primary}
              onPress={() => void send()}
              disabled={!text.trim() || sending}
              testID="reply-send"
            />
          </>
        ) : (
          <Text style={[styles.cannot, { color: colors.textMuted }]} testID="reply-unavailable">
            {!smsAvailable()
              ? 'Replying is available only in the Android app.'
              : isDemo
                ? 'This is sample data. Replies are off.'
                : 'This sender does not accept replies.'}
          </Text>
        )}
      </View>

      <Menu
        visible={menuOpen}
        onClose={() => setMenuOpen(false)}
        testID="thread-menu-popup"
        items={[
          {
            label: thread?.blocked ? 'Unblock sender' : 'Block sender',
            icon: 'ban-outline',
            testID: 'thread-block',
            onPress: async () => {
              await setBlocked(key, !thread?.blocked);
              toast(thread?.blocked ? 'Sender unblocked' : 'Sender blocked');
            },
          },
          { label: 'Copy address', icon: 'copy-outline', testID: 'thread-copy-address', onPress: () => void copy(address, 'Address') },
          {
            label: 'Delete conversation',
            icon: 'trash-outline',
            destructive: true,
            testID: 'thread-delete',
            onPress: async () => {
              if (!(await confirm('Delete conversation?', `All messages from ${name} will be deleted, with any transactions read from them.`, 'Delete', true))) return;
              try {
                await deleteThread(key);
                navigation.goBack();
              } catch (e) {
                info('Could not delete', errorText(e));
              }
            },
          },
        ]}
      />

      <Sheet visible={!!selected} onClose={() => setSelected(null)} testID="message-actions">
        <SheetRow icon="copy-outline" label="Copy text" testID="message-copy" onPress={() => { const m = selected!; setSelected(null); void copy(m.body, 'Message'); }} />
        {selected?.otp ? (
          <SheetRow icon="keypad-outline" label={`Copy OTP ${selected.otp}`} testID="message-copy-otp" onPress={() => { const m = selected!; setSelected(null); void copy(m.otp!, `OTP ${m.otp}`); }} />
        ) : null}
        {selected?.txn_id ? (
          <SheetRow icon="pricetag-outline" label="Transaction details" testID="message-txn" onPress={() => { const m = selected!; setSelected(null); setTxnId(m.txn_id); }} />
        ) : null}
        <SheetRow
          icon="trash-outline"
          label="Delete message"
          destructive
          testID="message-delete"
          onPress={async () => {
            const m = selected!;
            setSelected(null);
            if (!(await confirm('Delete message?', m.txn_id ? 'The transaction read from it is removed too.' : 'This cannot be undone.', 'Delete', true))) return;
            try {
              await deleteMessages([m.id]);
            } catch (e) {
              info('Could not delete', errorText(e));
            }
          }}
        />
      </Sheet>

      <TxnSheet txnId={txnId} onClose={() => setTxnId(null)} />
    </KeyboardAvoidingView>
  );
}

function Bubble({ m, onLongPress, onCopyOtp, onOpenTxn }: { m: MessageRow; onLongPress: () => void; onCopyOtp: (otp: string) => void; onOpenTxn: () => void }) {
  const { colors } = useTheme();
  const out = m.box !== 'inbox';
  const otp = splitOtp(m.body, m.otp);
  const failed = m.box === 'failed';
  return (
    <View style={[styles.bubbleRow, { justifyContent: out ? 'flex-end' : 'flex-start' }]}>
      <Pressable
        onLongPress={onLongPress}
        delayLongPress={300}
        accessibilityRole="text"
        accessibilityLabel={`${out ? 'Sent' : 'Received'} at ${time12(m.date)}: ${m.body}`}
        accessibilityHint="Long press for copy and delete"
        testID={`message-${m.id}`}
        style={[
          styles.bubble,
          out ? { backgroundColor: colors.bubbleOut, borderBottomRightRadius: 4 } : { backgroundColor: colors.bubbleIn, borderBottomLeftRadius: 4, borderColor: colors.border, borderWidth: StyleSheet.hairlineWidth },
        ]}
      >
        <Text style={{ color: colors.text, fontSize: 15, lineHeight: 21 }} selectable>
          {otp ? (
            <>
              {otp.before}
              <Text style={{ fontWeight: '800', color: colors.primary, letterSpacing: 1 }}>{otp.code}</Text>
              {otp.after}
            </>
          ) : (
            m.body
          )}
        </Text>
        {m.otp || m.txn_id ? (
          <View style={styles.bubbleChips}>
            {m.otp ? <Chip label={`Copy ${m.otp}`} icon="copy-outline" onPress={() => onCopyOtp(m.otp!)} testID={`copy-otp-${m.id}`} accessibilityLabel={`Copy OTP ${m.otp}`} /> : null}
            {m.txn_id && m.txn_amount != null ? (
              <Chip
                label={`${m.txn_direction === 'debit' ? '−' : '+'}${formatPaise(m.txn_amount)} · ${categoryOf(m.txn_cat).name}${m.txn_acct ? '' : ' · needs review'}`}
                icon="pricetag-outline"
                color={m.txn_excluded ? colors.textMuted : m.txn_direction === 'debit' ? colors.danger : colors.success}
                onPress={onOpenTxn}
                testID={`txn-chip-${m.id}`}
                accessibilityLabel="Transaction details"
              />
            ) : null}
          </View>
        ) : null}
        <Text style={[styles.time, { color: failed ? colors.danger : colors.textMuted }]}>
          {time12(m.date)}
          {failed ? ' · Not sent' : m.box === 'outbox' ? ' · Sending' : ''}
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  day: { textAlign: 'center', fontSize: 12, fontWeight: '600', marginVertical: 10 },
  bubbleRow: { flexDirection: 'row', paddingHorizontal: 12, marginVertical: 3 },
  bubble: { maxWidth: '84%', borderRadius: 16, paddingHorizontal: 12, paddingTop: 8, paddingBottom: 6 },
  bubbleChips: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 8 },
  time: { fontSize: 11, marginTop: 4, alignSelf: 'flex-end' },
  composer: { flexDirection: 'row', alignItems: 'flex-end', paddingHorizontal: 8, paddingTop: 8, borderTopWidth: StyleSheet.hairlineWidth },
  input: { flex: 1, minHeight: 44, maxHeight: 140, borderRadius: 22, paddingHorizontal: 16, paddingVertical: 10, fontSize: 15 },
  sim: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 16, paddingHorizontal: 8, minHeight: 44, marginRight: 6 },
  cannot: { flex: 1, textAlign: 'center', paddingVertical: 12, fontSize: 13 },
});
