import * as Clipboard from 'expo-clipboard';
import React, { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Animated, FlatList, KeyboardAvoidingView, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useHeaderHeight } from '@react-navigation/elements';
import Svg, { Path } from 'react-native-svg';

import { useLive } from '../../db/events';
import { native, smsAvailable, type SimInfo } from '../../db/native';
import {
  deleteMessages,
  deleteThread,
  getThread,
  listMessages,
  markThreadRead,
  messageWindowForTarget,
  retryMessage,
  searchThreadMatches,
  setBlocked,
  type MessageRow,
} from '../../db/repo';
import { LOCAL_PREFIX, recordSent, syncNow } from '../../db/sync';
import { Avatar, categoryOf, IconButton, Ionicons, Menu, Notice, Sheet, SheetRow } from '../components';
import { isMine } from '../data';
import { confirm, errorText, info, toast } from '../dialogs';
import { dayHeader, formatPaise, isSameDay, splitOtp, time12 } from '../format';
import { PressableScale, useSpringValue } from '../motion';
import type { RootProps } from '../navTypes';
import { useTheme } from '../theme';
import { alpha, readable } from '../themes';
import { TxnSheet } from '../TxnSheet';
import { pickDefaultSim, simLabelFor } from '../sim';
import { formatDateTime, messageStatusView, parseDeliveryDiag } from '../messageStatus';

const PAGE = 100;

type Pos = { mine: boolean; first: boolean; last: boolean; day: boolean };

/** Where a message sits in its run: first/last of a group of the same side on the same day. */
function positionOf(list: MessageRow[], i: number): Pos {
  const m = list[i];
  const older = list[i + 1];
  const newer = list[i - 1];
  const mine = isMine(m);
  const day = !older || !isSameDay(older.date, m.date);
  const first = day || !older || isMine(older) !== mine;
  const last = !newer || !isSameDay(newer.date, m.date) || isMine(newer) !== mine;
  return { mine, first, last, day };
}

function ThreadTitle({ name, seed, isPhone, address }: { name: string; seed: string; isPhone: boolean; address: string }) {
  const { colors, fonts } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', maxWidth: 260 }} accessible accessibilityRole="header" accessibilityLabel={name}>
      <Avatar name={name} seed={seed} isPhone={isPhone} size={34} />
      <View style={{ marginLeft: 10, flexShrink: 1 }}>
        <Text style={[fonts.heading, { color: colors.onHeader, fontSize: 17, letterSpacing: 0 }]} numberOfLines={1}>
          {name}
        </Text>
        {address && address !== name ? (
          <Text style={{ color: colors.textMuted, fontSize: 12 }} numberOfLines={1}>
            {address}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

export function ThreadScreen({ route, navigation }: RootProps<'Thread'>) {
  const { key, highlightMessageId, searchQuery } = route.params;
  const { colors, deco } = useTheme();
  const insets = useSafeAreaInsets();
  const headerHeight = useHeaderHeight();
  const listRef = useRef<FlatList<MessageRow>>(null);
  const [limit, setLimit] = useState(PAGE);
  const [menuOpen, setMenuOpen] = useState(false);
  const [selected, setSelected] = useState<MessageRow | null>(null);
  const [txnId, setTxnId] = useState<string | null>(null);
  const [text, setText] = useState(route.params.draft ?? '');
  const [sending, setSending] = useState(false);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [sims, setSims] = useState<SimInfo[]>([]);
  const [subId, setSubId] = useState<number>(-1);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [activeTargetId, setActiveTargetId] = useState<string | null>(highlightMessageId ?? null);
  const [flashId, setFlashId] = useState<string | null>(null);
  const [matches, setMatches] = useState<string[]>([]);
  const [matchBarDismissed, setMatchBarDismissed] = useState(false);
  const scrolledForRef = useRef<string | null>(null);

  const { data: thread } = useLive(() => getThread(key), [key], ['messages', 'blocked']);
  const { data: messages } = useLive(() => listMessages(key, limit), [key, limit], ['messages', 'money']);

  // Keep a 15s tick while any outgoing message is pending so >2m flips to "Waiting for network" live.
  const hasPending = useMemo(
    () => (messages ?? []).some((m) => m.isMine && (m.box === 'outbox' || m.box === 'queued')),
    [messages],
  );
  useEffect(() => {
    if (!hasPending) return;
    setNowMs(Date.now());
    const id = setInterval(() => setNowMs(Date.now()), 15_000);
    return () => clearInterval(id);
  }, [hasPending]);

  const name = thread?.name ?? route.params.name ?? route.params.address ?? key;
  const address = thread?.address ?? route.params.address ?? key;
  const isPhone = thread ? thread.is_phone === 1 : /^\+?[\d\s()-]{7,}$/.test(address);
  const isDemo = key.startsWith('demo:');
  const canSend = smsAvailable() && isPhone && !isDemo;
  const Ornament = deco.Ornament;

  // Reset jump target when route params change (e.g. returning from in-thread Search).
  useEffect(() => {
    setActiveTargetId(highlightMessageId ?? null);
    setMatchBarDismissed(false);
    scrolledForRef.current = null;
  }, [key, highlightMessageId, searchQuery]);

  // Load all matching message IDs (newest-first, same order as inverted FlatList) when searching.
  useEffect(() => {
    const q = searchQuery?.trim();
    if (!q) {
      setMatches([]);
      return;
    }
    let alive = true;
    void searchThreadMatches(key, q).then((ids) => {
      if (alive) setMatches(ids);
    });
    return () => {
      alive = false;
    };
  }, [key, searchQuery]);

  // Ensure enough history is loaded for the targeted message (even older than page 1).
  useEffect(() => {
    if (!activeTargetId) return;
    let alive = true;
    void messageWindowForTarget(key, activeTargetId, PAGE).then((needed) => {
      if (alive && needed > limit) setLimit(needed);
    });
    return () => {
      alive = false;
    };
  }, [key, activeTargetId, limit]);

  // Scroll to the targeted message once it is present in the loaded slice and briefly highlight it.
  useEffect(() => {
    if (!activeTargetId || !messages?.length) return;
    if (scrolledForRef.current === activeTargetId) return;
    const idx = messages.findIndex((m) => m.id === activeTargetId);
    if (idx < 0) return;
    scrolledForRef.current = activeTargetId;
    setFlashId(activeTargetId);
    const frame = requestAnimationFrame(() => {
      listRef.current?.scrollToIndex({ index: idx, animated: true, viewPosition: 0.5 });
    });
    const timer = setTimeout(() => {
      setFlashId((cur) => (cur === activeTargetId ? null : cur));
    }, 2600);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, [activeTargetId, messages]);

  const matchIdx = useMemo(() => {
    if (!activeTargetId || matches.length === 0) return -1;
    return matches.indexOf(activeTargetId);
  }, [activeTargetId, matches]);

  const jumpToMatch = useCallback((nextIdx: number) => {
    if (matches.length === 0) return;
    const clamped = ((nextIdx % matches.length) + matches.length) % matches.length;
    const target = matches[clamped];
    scrolledForRef.current = null;
    setActiveTargetId(target);
  }, [matches]);

  useLayoutEffect(() => {
    const goBackHome = route.params.fromCompose
      ? () => navigation.navigate('Tabs', { screen: 'Messages' })
      : undefined;
    navigation.setOptions({
      title: name,
      headerTitle: () => <ThreadTitle name={name} seed={key} isPhone={isPhone} address={address} />,
      ...(goBackHome
        ? {
            headerLeft: () => (
              <IconButton icon="arrow-back" label="Back to Messages" onPress={goBackHome} testID="thread-back-home" color={colors.onHeader} />
            ),
          }
        : {}),
      headerRight: () => (
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <IconButton
            icon="search-outline"
            label="Search in conversation"
            onPress={() => navigation.navigate('Search', { threadKey: key, threadName: name })}
            testID="thread-search"
          />
          <IconButton icon="ellipsis-vertical" label="Conversation options" onPress={() => setMenuOpen(true)} testID="thread-menu" />
        </View>
      ),
    });
  }, [navigation, name, key, isPhone, address, route.params.fromCompose, colors.onHeader]);

  useEffect(() => {
    if (thread && thread.unread > 0) void markThreadRead(key);
  }, [key, thread]);

  useEffect(() => {
    if (!smsAvailable()) return;
    let alive = true;
    void native.getSims().then((s) => {
      if (!alive) return;
      setSims(s);
      setSubId(pickDefaultSim(s));
    });
    return () => {
      alive = false;
    };
  }, [key]);

  const send = async () => {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    try {
      const row = await native.sendSms(address, body, subId);
      setText('');
      const saved = row && row.id ? row : null;
      // the chat shows what was sent even when the phone refuses to store it
      await recordSent(saved ?? { id: `${LOCAL_PREFIX}${Date.now()}`, threadId: '', address, date: Date.now(), subId }, body);
      if (!saved) {
        const detail = row?.saveError ?? 'Native sendSms returned no row and no diagnostic.';
        info('Sent, but not saved to phone', `Pawket kept a local copy.\n\n${detail}`);
      }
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

  const onOpenDetails = useCallback((m: MessageRow) => {
    setNowMs(Date.now());
    setSelected(m);
  }, []);
  const onCopyOtp = useCallback((otp: string) => void copy(otp, `OTP ${otp}`), [copy]);
  const onOpenTxn = useCallback((id: string) => setTxnId(id), []);

  const showBubbleSim = sims.length >= 2;

  const renderItem = useCallback(
    ({ item, index }: { item: MessageRow; index: number }) => {
      const pos = positionOf(messages ?? [], index);
      const highlighted = item.id === flashId || (!!searchQuery && !matchBarDismissed && item.id === activeTargetId);
      const simName = showBubbleSim ? simLabelFor(sims, item.sub_id) : null;
      return (
        <View>
          {pos.day ? (
            <View style={styles.dayWrap} accessibilityRole="header">
              <View style={[styles.dayPill, { backgroundColor: colors.surfaceAlt }]}>
                {Ornament ? <Ornament color={colors.textMuted} size={11} /> : null}
                <Text style={[styles.day, { color: colors.textMuted, marginLeft: Ornament ? 5 : 0 }]}>{dayHeader(item.date)}</Text>
              </View>
            </View>
          ) : null}
          <Bubble
            m={item}
            pos={pos}
            nowMs={nowMs}
            simName={simName}
            highlighted={highlighted}
            onPress={onOpenDetails}
            onLongPress={onOpenDetails}
            onCopyOtp={onCopyOtp}
            onOpenTxn={onOpenTxn}
          />
        </View>
      );
    },
    [messages, colors, Ornament, flashId, searchQuery, matchBarDismissed, activeTargetId, nowMs, showBubbleSim, sims, onOpenDetails, onCopyOtp, onOpenTxn],
  );

  const runRetry = useCallback(
    async (m: MessageRow, targetSubId: number) => {
      if (retryingId) return;
      const isPending = m.box === 'outbox' || m.box === 'queued';
      if (isPending) {
        const ok = await confirm(
          'Resend pending message?',
          'This message is still waiting to send. Resending it may deliver it twice.',
          'Resend',
          false,
        );
        if (!ok) return;
      }
      setSelected(null);
      setRetryingId(m.id);
      try {
        const ok = await retryMessage(m.id, targetSubId);
        if (ok) toast('Retrying…');
        else info('Could not retry', 'This message is already retrying or has already been sent.');
      } catch (e) {
        info('Could not retry', errorText(e));
      } finally {
        setRetryingId(null);
      }
    },
    [retryingId],
  );

  const simLabel = useMemo(() => {
    return simLabelFor(sims, subId) ?? (sims[0]?.label || (sims[0] ? `SIM ${sims[0].slot + 1}` : 'SIM'));
  }, [sims, subId]);

  const hasText = text.trim().length > 0;
  const sendScale = useSpringValue(hasText ? 1 : 0.82, { damping: 14, stiffness: 300 });
  const showMatchBar = !!searchQuery && matches.length > 0 && !matchBarDismissed;

  return (
    <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={headerHeight} style={{ flex: 1, backgroundColor: colors.bg }} testID="screen-thread">
      {showMatchBar ? (
        <View style={[styles.matchBar, { backgroundColor: colors.surface, borderBottomColor: colors.border }]} testID="thread-match-bar">
          <Ionicons name="search-outline" size={16} color={colors.primary} />
          <Text style={{ flex: 1, color: colors.text, fontSize: 13, fontWeight: '600', marginLeft: 8 }} numberOfLines={1}>
            {matchIdx >= 0 ? `Match ${matchIdx + 1} of ${matches.length}` : `${matches.length} ${matches.length === 1 ? 'match' : 'matches'}`} for “{searchQuery}”
          </Text>
          <IconButton
            icon="chevron-up"
            label="Older match"
            onPress={() => jumpToMatch(matchIdx >= 0 ? matchIdx + 1 : 0)}
            testID="thread-match-prev"
          />
          <IconButton
            icon="chevron-down"
            label="Newer match"
            onPress={() => jumpToMatch(matchIdx >= 0 ? matchIdx - 1 : matches.length - 1)}
            testID="thread-match-next"
          />
          <IconButton
            icon="close"
            label="Close search matches"
            onPress={() => {
              setMatchBarDismissed(true);
              setFlashId(null);
            }}
            testID="thread-match-close"
          />
        </View>
      ) : null}
      {thread?.blocked ? (
        <Notice icon="ban-outline" text="This sender is blocked. New messages are kept but do not notify." action="Unblock" onAction={() => void setBlocked(key, false)} tone="warn" testID="thread-blocked" />
      ) : null}
      <FlatList
        ref={listRef}
        inverted
        data={messages ?? []}
        keyExtractor={(m) => m.id}
        renderItem={renderItem}
        onScrollToIndexFailed={(err) => {
          listRef.current?.scrollToOffset({ offset: err.averageItemLength * err.index, animated: false });
          setTimeout(() => {
            listRef.current?.scrollToIndex({ index: err.index, animated: true, viewPosition: 0.5 });
          }, 120);
        }}
        onEndReached={() => {
          if (messages && messages.length >= limit) setLimit((l) => l + PAGE);
        }}
        onEndReachedThreshold={0.5}
        initialNumToRender={18}
        contentContainerStyle={{ paddingVertical: 10 }}
        testID="message-list"
      />
      <View style={[styles.composer, { backgroundColor: colors.bg, paddingBottom: Math.max(insets.bottom, 8) }]}>
        {canSend ? (
          <>
            <View style={[styles.inputWrap, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              {sims.length >= 1 ? (
                sims.length > 1 ? (
                  <Pressable
                    onPress={() => {
                      const i = sims.findIndex((s) => s.subId === subId);
                      setSubId(sims[(i + 1) % sims.length].subId);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`Sending from ${simLabel}. Tap to switch SIM`}
                    testID="sim-picker"
                    style={[styles.sim, { backgroundColor: colors.primarySoft }]}
                  >
                    <Ionicons name="cellular-outline" size={13} color={colors.onPrimarySoft} />
                    <Text style={{ color: colors.onPrimarySoft, fontSize: 12, fontWeight: '800', marginLeft: 4 }}>{simLabel}</Text>
                  </Pressable>
                ) : (
                  <View
                    accessibilityRole="text"
                    accessibilityLabel={`Sending from ${simLabel}`}
                    testID="sim-picker"
                    style={[styles.sim, { backgroundColor: colors.primarySoft }]}
                  >
                    <Ionicons name="cellular-outline" size={13} color={colors.onPrimarySoft} />
                    <Text style={{ color: colors.onPrimarySoft, fontSize: 12, fontWeight: '800', marginLeft: 4 }}>{simLabel}</Text>
                  </View>
                )
              ) : null}
              <TextInput
                value={text}
                onChangeText={setText}
                placeholder="Message"
                placeholderTextColor={colors.textMuted}
                multiline
                style={[styles.input, { color: colors.text }]}
                accessibilityLabel="Message text"
                testID="reply-input"
              />
            </View>
            <Animated.View style={{ transform: [{ scale: sendScale }] }}>
              <PressableScale
                onPress={() => void send()}
                disabled={!hasText || sending}
                accessibilityRole="button"
                accessibilityLabel="Send message"
                accessibilityState={{ disabled: !hasText || sending }}
                testID="reply-send"
                scaleTo={0.88}
                style={[styles.send, { backgroundColor: hasText ? colors.accent : colors.surfaceAlt }]}
              >
                <Ionicons name="send" size={20} color={hasText ? colors.onAccent : colors.textMuted} style={{ marginLeft: 3 }} />
              </PressableScale>
            </Animated.View>
          </>
        ) : (
          <View style={[styles.cannotWrap, { backgroundColor: colors.surfaceAlt }]}>
            <Ionicons name="information-circle-outline" size={16} color={colors.textMuted} />
            <Text style={[styles.cannot, { color: colors.textMuted }]} testID="reply-unavailable">
              {!smsAvailable() ? 'Replying is available only in the Android app.' : isDemo ? 'This is sample data. Replies are off.' : 'This sender does not accept replies.'}
            </Text>
          </View>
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

      <Sheet visible={!!selected} onClose={() => setSelected(null)} title="Message details" testID="message-actions">
        {selected ? (() => {
          const st = messageStatusView(selected, nowMs);
          const diag = parseDeliveryDiag(selected.delivery_diag);
          const simName = simLabelFor(sims, selected.sub_id) ?? (selected.sub_id >= 0 ? `SIM (sub ${selected.sub_id})` : 'Not available');
          const deliveredAt = selected.delivery_status === 'delivered' ? formatDateTime(selected.delivery_time ?? diag?.deliveredAt ?? null) : 'Not available';
          const canRetryHere = selected.isMine && selected.source === 'device' && st.canRetry;
          return (
            <View>
              <View style={[styles.detailCard, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]} testID="message-detail-card">
                <DetailRow label="SIM" value={simName} />
                <DetailRow label={selected.isMine ? 'Sent' : 'Received'} value={formatDateTime(diag?.sentAt ?? selected.date)} />
                <DetailRow label="Status" value={st.reason ? `${st.label} · ${st.reason}` : st.label} valueColor={st.kind === 'failed' ? colors.danger : undefined} />
                {selected.isMine ? (
                  <DetailRow label="Delivered to phone" value={deliveredAt} />
                ) : null}
                {selected.isMine && diag ? (
                  <View style={[styles.diagBox, { borderTopColor: colors.border }]} testID="message-diag-box">
                    <Text style={{ color: colors.textMuted, fontSize: 11, fontWeight: '700', marginBottom: 4 }}>Delivery report details</Text>
                    <Text style={{ color: colors.textMuted, fontSize: 11, lineHeight: 16 }}>
                      {`ID: ${diag.messageId ?? selected.device_id ?? selected.id} · SIM sub: ${diag.subId ?? selected.sub_id} · Attempt: ${diag.attempt ?? '—'}\n`}
                      {`Send result: ${diag.sentResultCode ?? '—'} (error ${diag.sentErrorCode ?? '—'})\n`}
                      {`Report format: ${diag.reportFormat ?? '—'} · Raw status: ${diag.rawStatus ?? '—'}\n`}
                      {`Status report: ${diag.isStatusReport == null ? '—' : diag.isStatusReport ? 'yes' : 'no'} · Verified: ${diag.verified == null ? '—' : diag.verified ? 'yes' : 'no'}`}
                    </Text>
                  </View>
                ) : null}
              </View>
              {canRetryHere ? (
                sims.length >= 2 ? (
                  sims.map((s) => (
                    <SheetRow
                      key={s.subId}
                      icon="refresh-outline"
                      label={retryingId === selected.id ? 'Retrying…' : `Retry with ${s.label || `SIM ${s.slot + 1}`}`}
                      sub={st.isPending ? 'Pending · resending may deliver twice' : 'Reuses the same message row'}
                      testID={`message-retry-${s.subId}`}
                      onPress={() => void runRetry(selected, s.subId)}
                    />
                  ))
                ) : (
                  <SheetRow
                    icon="refresh-outline"
                    label={retryingId === selected.id ? 'Retrying…' : 'Retry'}
                    sub={st.isPending ? 'Pending · resending may deliver twice' : 'Resend this message using the same row'}
                    testID="message-retry"
                    onPress={() => void runRetry(selected, selected.sub_id)}
                  />
                )
              ) : null}
            </View>
          );
        })() : null}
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

/** Tail drawn at the bottom corner of the last bubble in a group. */
function Tail({ color, mine }: { color: string; mine: boolean }) {
  return (
    <Svg width={10} height={14} viewBox="0 0 10 14" style={[styles.tail, mine ? { right: -6 } : { left: -6 }]} pointerEvents="none">
      <Path d={mine ? 'M0 0 C0 7 3 12 10 14 C5 14 1.5 13 0 11 Z' : 'M10 0 C10 7 7 12 0 14 C5 14 8.5 13 10 11 Z'} fill={color} />
    </Svg>
  );
}

function DetailRow({ label, value, valueColor }: { label: string; value: string; valueColor?: string }) {
  const { colors } = useTheme();
  return (
    <View style={styles.detailRow}>
      <Text style={{ color: colors.textMuted, fontSize: 13 }}>{label}</Text>
      <Text style={{ color: valueColor ?? colors.text, fontSize: 13, fontWeight: '600', flexShrink: 1, textAlign: 'right', marginLeft: 12 }}>
        {value}
      </Text>
    </View>
  );
}

const Bubble = memo(function Bubble({
  m,
  pos,
  nowMs,
  simName,
  highlighted,
  onPress,
  onLongPress,
  onCopyOtp,
  onOpenTxn,
}: {
  m: MessageRow;
  pos: Pos;
  nowMs: number;
  simName?: string | null;
  highlighted?: boolean;
  onPress: (m: MessageRow) => void;
  onLongPress: (m: MessageRow) => void;
  onCopyOtp: (otp: string) => void;
  onOpenTxn: (id: string) => void;
}) {
  const { colors, radii, fonts } = useTheme();
  const { mine, first, last } = pos;
  const otp = splitOtp(m.body, m.otp);
  const st = messageStatusView(m, nowMs);
  const statusText = st.bubbleText;
  const statusIcon = st.icon;
  const failed = st.kind === 'failed';
  const delivered = st.kind === 'delivered';
  const bg = mine ? colors.bubbleOut : colors.bubbleIn;
  const fg = mine ? colors.onBubbleOut : colors.onBubbleIn;
  const muted = mine ? colors.onBubbleOutMuted : colors.textMuted;
  const hi = mine ? colors.onBubbleOut : colors.primary;
  const r = radii.bubble;
  const small = Math.min(6, r);
  const metaParts = [simName || null, time12(m.date), statusText].filter(Boolean);
  const timeLabel = metaParts.join(' · ');
  const statusColor = failed ? readable(colors.danger, bg) : delivered ? fg : muted;
  const auto = !m.txn_acct_edited && (m.txn_match === 'suffix' || m.txn_match === 'only-candidate');
  const corners = mine
    ? { borderTopRightRadius: first ? r : small, borderBottomRightRadius: small, borderTopLeftRadius: r, borderBottomLeftRadius: r }
    : { borderTopLeftRadius: first ? r : small, borderBottomLeftRadius: small, borderTopRightRadius: r, borderBottomRightRadius: r };
  const chipBg = mine ? alpha(colors.onBubbleOut, 0.16) : colors.surfaceAlt;

  return (
    <View
      style={[
        styles.bubbleRow,
        { justifyContent: mine ? 'flex-end' : 'flex-start', marginTop: first ? 12 : 4 },
        highlighted && { backgroundColor: alpha(colors.primary, 0.14), paddingVertical: 4, borderRadius: 10 },
      ]}
    >
      <Pressable
        onPress={() => onPress(m)}
        onLongPress={() => onLongPress(m)}
        delayLongPress={300}
        accessibilityRole="button"
        accessibilityLabel={`${mine ? `Outgoing, ${st.label}${st.reason ? `, ${st.reason}` : ''}` : 'Received'}${simName ? `, via ${simName}` : ''} at ${time12(m.date)}: ${m.body}`}
        accessibilityHint="Tap for message details, copy, retry or delete"
        testID={`message-${m.id}`}
        style={[
          styles.bubble,
          corners,
          { backgroundColor: bg },
          highlighted && { borderWidth: 2, borderColor: colors.primary },
          !mine && styles.inShadow,
          !mine && { shadowColor: colors.shadow },
        ]}
      >
        {last ? <Tail color={bg} mine={mine} /> : null}
        <Text style={{ color: fg, fontSize: 15, lineHeight: 21 }} selectable>
          {otp ? (
            <>
              {otp.before}
              <Text style={[fonts.mono, { color: hi, letterSpacing: 1 }]}>{otp.code}</Text>
              {otp.after}
            </>
          ) : (
            m.body
          )}
        </Text>
        {m.otp || (m.txn_id && m.txn_amount != null) ? (
          <View style={styles.bubbleChips}>
            {m.otp ? (
              <PressableScale
                onPress={() => onCopyOtp(m.otp!)}
                accessibilityRole="button"
                accessibilityLabel={`Copy OTP ${m.otp}`}
                testID={`copy-otp-${m.id}`}
                style={[styles.chip, { backgroundColor: mine ? chipBg : colors.primarySoft }]}
              >
                <Ionicons name="copy-outline" size={15} color={hi} />
                <Text style={[fonts.mono, { color: hi, fontSize: 13, marginLeft: 6 }]}>Copy {m.otp}</Text>
              </PressableScale>
            ) : null}
            {m.txn_id && m.txn_amount != null ? (
              <PressableScale
                onPress={() => onOpenTxn(m.txn_id!)}
                accessibilityRole="button"
                accessibilityLabel={`Transaction ${m.txn_direction === 'debit' ? 'debit' : 'credit'} ${formatPaise(m.txn_amount)}, ${categoryOf(m.txn_cat).name}${m.txn_acct ? (auto ? ', account picked automatically' : '') : ', no account'}. Details`}
                testID={`txn-chip-${m.id}`}
                style={[styles.chip, { backgroundColor: chipBg }]}
              >
                <Ionicons
                  name={m.txn_direction === 'debit' ? 'arrow-up-circle' : 'arrow-down-circle'}
                  size={16}
                  color={mine ? fg : m.txn_excluded ? colors.textMuted : m.txn_direction === 'debit' ? colors.danger : colors.success}
                />
                <Text style={{ color: fg, fontSize: 13, fontWeight: '800', marginLeft: 5 }}>
                  {m.txn_direction === 'debit' ? '−' : '+'}
                  {formatPaise(m.txn_amount)}
                </Text>
                <Text style={{ color: muted, fontSize: 12, marginLeft: 6 }}>{categoryOf(m.txn_cat).name}</Text>
                {auto ? <Text style={[styles.auto, { color: muted, borderColor: muted }]}>auto</Text> : null}
                <Ionicons name="chevron-forward" size={14} color={muted} style={{ marginLeft: 2 }} />
              </PressableScale>
            ) : null}
          </View>
        ) : null}
        <View style={styles.timeRow} pointerEvents="none">
          <Text style={[styles.timeText, { color: statusColor, flexShrink: 1 }]} numberOfLines={2}>
            {timeLabel}
          </Text>
          {statusIcon ? (
            <Ionicons
              name={statusIcon}
              size={13}
              color={statusColor}
              style={{ marginLeft: 3 }}
              accessibilityLabel={st.label}
            />
          ) : null}
        </View>
      </Pressable>
    </View>
  );
});

const styles = StyleSheet.create({
  dayWrap: { alignItems: 'center', marginTop: 16, marginBottom: 4 },
  matchBar: { flexDirection: 'row', alignItems: 'center', paddingLeft: 12, paddingRight: 4, paddingVertical: 4, borderBottomWidth: StyleSheet.hairlineWidth },
  dayPill: { flexDirection: 'row', alignItems: 'center', borderRadius: 12, paddingHorizontal: 10, paddingVertical: 4 },
  day: { fontSize: 12, fontWeight: '700' },
  bubbleRow: { flexDirection: 'row', paddingHorizontal: 14 },
  bubble: { maxWidth: '78%', paddingHorizontal: 12, paddingTop: 8, paddingBottom: 8 },
  inShadow: { elevation: 1, shadowOpacity: 0.06, shadowRadius: 2, shadowOffset: { width: 0, height: 1 } },
  tail: { position: 'absolute', bottom: 0 },
  timeRow: { alignSelf: 'flex-end', marginTop: 2, flexDirection: 'row', alignItems: 'center', maxWidth: '100%' },
  timeText: { fontSize: 11, textAlign: 'right' },
  detailCard: { marginHorizontal: 16, marginBottom: 8, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 14, paddingVertical: 10, gap: 6 },
  detailRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' },
  diagBox: { marginTop: 6, paddingTop: 8, borderTopWidth: StyleSheet.hairlineWidth },
  bubbleChips: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 8, marginBottom: 14, gap: 6 },
  chip: { flexDirection: 'row', alignItems: 'center', borderRadius: 12, paddingHorizontal: 10, minHeight: 36 },
  auto: { fontSize: 10, fontWeight: '800', borderWidth: 1, borderRadius: 4, paddingHorizontal: 4, marginLeft: 6, textTransform: 'uppercase' },
  composer: { flexDirection: 'row', alignItems: 'flex-end', paddingHorizontal: 10, paddingTop: 6 },
  inputWrap: { flex: 1, flexDirection: 'row', alignItems: 'flex-end', borderRadius: 24, borderWidth: StyleSheet.hairlineWidth, marginRight: 8, minHeight: 48 },
  input: { flex: 1, minHeight: 48, maxHeight: 140, paddingHorizontal: 16, paddingTop: 13, paddingBottom: 13, fontSize: 15 },
  sim: { flexDirection: 'row', alignItems: 'center', borderRadius: 14, paddingHorizontal: 8, height: 30, marginLeft: 8, marginBottom: 9 },
  send: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  cannotWrap: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', borderRadius: 16, paddingHorizontal: 12, marginBottom: 2 },
  cannot: { textAlign: 'center', paddingVertical: 12, fontSize: 13, marginLeft: 6 },
});
