import Ionicons from '@expo/vector-icons/Ionicons';
import React from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CATEGORIES } from '../core';
import type { Category } from '../core/types';
import { avatarColors, useTheme } from './theme';
import { initials } from './format';

export type IconName = React.ComponentProps<typeof Ionicons>['name'];
export { Ionicons };

export const MIN_TOUCH = 44;

export function categoryOf(id: string | null | undefined): Category {
  return (
    CATEGORIES.find((c) => c.id === id) ??
    CATEGORIES.find((c) => c.id === 'other') ?? { id: 'other', name: 'Other', icon: 'ellipsis-horizontal-circle-outline', color: '#94A3B8' }
  );
}

export function IconButton(props: {
  icon: IconName;
  label: string;
  onPress: () => void;
  color?: string;
  size?: number;
  testID?: string;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={props.onPress}
      disabled={props.disabled}
      accessibilityRole="button"
      accessibilityLabel={props.label}
      testID={props.testID}
      hitSlop={4}
      style={({ pressed }) => [styles.iconBtn, pressed && { backgroundColor: colors.surfaceAlt }, props.disabled && { opacity: 0.4 }, props.style]}
    >
      <Ionicons name={props.icon} size={props.size ?? 24} color={props.color ?? colors.text} />
    </Pressable>
  );
}

export function Avatar({ name, seed, isPhone, size = 44, icon }: { name: string; seed: string; isPhone?: boolean; size?: number; icon?: IconName }) {
  const c = avatarColors(seed);
  const showIcon = icon ?? (isPhone && /^[+\d\s()-]+$/.test(name) ? 'person' : undefined);
  return (
    <View
      style={[styles.avatar, { width: size, height: size, borderRadius: size / 2, backgroundColor: c.bg }]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {showIcon ? (
        <Ionicons name={showIcon} size={size * 0.5} color={c.fg} />
      ) : (
        <Text style={{ color: c.fg, fontWeight: '700', fontSize: size * 0.38 }}>{initials(name)}</Text>
      )}
    </View>
  );
}

export function Badge({ count, testID }: { count: number; testID?: string }) {
  const { colors } = useTheme();
  if (count <= 0) return null;
  return (
    <View style={[styles.badge, { backgroundColor: colors.primary }]} testID={testID}>
      <Text style={[styles.badgeText, { color: colors.onPrimary }]}>{count > 999 ? '999+' : count}</Text>
    </View>
  );
}

export function Chip(props: {
  label: string;
  color?: string;
  selected?: boolean;
  onPress?: () => void;
  icon?: IconName;
  testID?: string;
  small?: boolean;
  accessibilityLabel?: string;
}) {
  const { colors } = useTheme();
  const tint = props.color ?? colors.primary;
  const content = (
    <>
      {props.icon ? <Ionicons name={props.icon} size={props.small ? 12 : 16} color={props.selected ? '#fff' : tint} style={{ marginRight: 4 }} /> : null}
      <Text style={{ color: props.selected ? '#fff' : tint, fontSize: props.small ? 11 : 13, fontWeight: '600' }} numberOfLines={1}>
        {props.label}
      </Text>
    </>
  );
  const style = [
    props.small ? styles.chipSmall : styles.chip,
    { borderColor: tint, backgroundColor: props.selected ? tint : props.small ? `${tint}1F` : 'transparent' },
  ];
  if (!props.onPress) return <View style={style}>{content}</View>;
  return (
    <Pressable
      onPress={props.onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: !!props.selected }}
      accessibilityLabel={props.accessibilityLabel ?? props.label}
      testID={props.testID}
      style={({ pressed }) => [style, { minHeight: MIN_TOUCH - 4 }, pressed && { opacity: 0.7 }]}
    >
      {content}
    </Pressable>
  );
}

export function Button(props: {
  title: string;
  onPress: () => void;
  variant?: 'filled' | 'outline' | 'text' | 'danger';
  icon?: IconName;
  disabled?: boolean;
  busy?: boolean;
  testID?: string;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}) {
  const { colors } = useTheme();
  const v = props.variant ?? 'filled';
  const bg = v === 'filled' ? colors.primary : v === 'danger' ? colors.danger : 'transparent';
  const fg = v === 'filled' ? colors.onPrimary : v === 'danger' ? '#fff' : colors.primary;
  return (
    <Pressable
      onPress={props.onPress}
      disabled={props.disabled || props.busy}
      accessibilityRole="button"
      accessibilityLabel={props.accessibilityLabel ?? props.title}
      accessibilityState={{ disabled: !!(props.disabled || props.busy), busy: !!props.busy }}
      testID={props.testID}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: bg, borderColor: v === 'outline' ? colors.primary : 'transparent' },
        (props.disabled || props.busy) && { opacity: 0.5 },
        pressed && { opacity: 0.8 },
        props.style,
      ]}
    >
      {props.busy ? (
        <ActivityIndicator color={fg} size="small" style={{ marginRight: 8 }} />
      ) : props.icon ? (
        <Ionicons name={props.icon} size={18} color={fg} style={{ marginRight: 8 }} />
      ) : null}
      <Text style={{ color: fg, fontWeight: '700', fontSize: 15 }}>{props.title}</Text>
    </Pressable>
  );
}

/** Bottom sheet on top of a Modal; Android back and backdrop tap close it. */
export function Sheet(props: {
  visible: boolean;
  onClose: () => void;
  title?: string;
  children: React.ReactNode;
  testID?: string;
  scroll?: boolean;
}) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={props.visible} transparent animationType="slide" onRequestClose={props.onClose} statusBarTranslucent navigationBarTranslucent>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <View style={{ flex: 1, justifyContent: 'flex-end' }}>
          <Pressable
            style={[StyleSheet.absoluteFill, { backgroundColor: colors.backdrop }]}
            onPress={props.onClose}
            accessibilityRole="button"
            accessibilityLabel="Close"
            testID={props.testID ? `${props.testID}-backdrop` : undefined}
          />
          <View
            style={[styles.sheet, { backgroundColor: colors.surface, paddingBottom: Math.max(insets.bottom, 12) }]}
            testID={props.testID}
            accessibilityViewIsModal
          >
            <View style={[styles.grabber, { backgroundColor: colors.border }]} />
            {props.title ? <Text style={[styles.sheetTitle, { color: colors.text }]} accessibilityRole="header">{props.title}</Text> : null}
            {props.scroll === false ? props.children : <ScrollView keyboardShouldPersistTaps="handled">{props.children}</ScrollView>}
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export interface MenuItem {
  label: string;
  icon?: IconName;
  onPress: () => void;
  testID?: string;
  destructive?: boolean;
}

/** Overflow menu anchored to the top right, as on Android. */
export function Menu({ visible, onClose, items, testID }: { visible: boolean; onClose: () => void; items: MenuItem[]; testID?: string }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close menu" accessibilityRole="button" />
      <View style={[styles.menu, { top: insets.top + 8, backgroundColor: colors.surface, borderColor: colors.border }]} testID={testID}>
        {items.map((it) => (
          <Pressable
            key={it.label}
            onPress={() => {
              onClose();
              it.onPress();
            }}
            accessibilityRole="menuitem"
            accessibilityLabel={it.label}
            testID={it.testID}
            style={({ pressed }) => [styles.menuItem, pressed && { backgroundColor: colors.surfaceAlt }]}
          >
            {it.icon ? <Ionicons name={it.icon} size={20} color={it.destructive ? colors.danger : colors.textMuted} style={{ marginRight: 12 }} /> : null}
            <Text style={{ color: it.destructive ? colors.danger : colors.text, fontSize: 15 }}>{it.label}</Text>
          </Pressable>
        ))}
      </View>
    </Modal>
  );
}

export function SheetRow(props: { icon?: IconName; label: string; onPress: () => void; selected?: boolean; testID?: string; destructive?: boolean; right?: React.ReactNode }) {
  const { colors } = useTheme();
  const tint = props.destructive ? colors.danger : props.selected ? colors.primary : colors.text;
  return (
    <Pressable
      onPress={props.onPress}
      accessibilityRole="button"
      accessibilityLabel={props.label}
      accessibilityState={{ selected: !!props.selected }}
      testID={props.testID}
      style={({ pressed }) => [
        styles.sheetRow,
        { borderBottomColor: colors.border },
        props.selected && { backgroundColor: colors.primarySoft },
        pressed && { backgroundColor: colors.surfaceAlt },
      ]}
    >
      {props.icon ? <Ionicons name={props.icon} size={22} color={props.selected ? colors.primary : colors.textMuted} style={{ width: 36 }} /> : null}
      <Text style={{ flex: 1, color: tint, fontSize: 16, fontWeight: props.selected ? '700' : '400' }}>{props.label}</Text>
      {props.right}
      {props.selected ? <Ionicons name="checkmark" size={20} color={colors.primary} /> : null}
    </Pressable>
  );
}

export function Empty({ icon, title, body, children, testID }: { icon: IconName; title: string; body?: string; children?: React.ReactNode; testID?: string }) {
  const { colors } = useTheme();
  return (
    <View style={styles.empty} testID={testID}>
      <Ionicons name={icon} size={48} color={colors.textMuted} />
      <Text style={[styles.emptyTitle, { color: colors.text }]}>{title}</Text>
      {body ? <Text style={[styles.emptyBody, { color: colors.textMuted }]}>{body}</Text> : null}
      {children}
    </View>
  );
}

export function ProgressBar({ ratio, color, testID }: { ratio: number; color?: string; testID?: string }) {
  const { colors } = useTheme();
  const pct = Math.max(0, Math.min(1, ratio)) * 100;
  return (
    <View
      style={[styles.progress, { backgroundColor: colors.surfaceAlt }]}
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: Math.round(ratio * 100) }}
      testID={testID}
    >
      <View style={{ width: `${pct}%`, height: '100%', borderRadius: 4, backgroundColor: color ?? colors.primary }} />
    </View>
  );
}

/** Top bar for tab screens (stack screens use the navigator header). */
export function TopBar({ title, left, right, testID }: { title: string; left?: React.ReactNode; right?: React.ReactNode; testID?: string }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.topBar, { paddingTop: insets.top, backgroundColor: colors.surface }]} testID={testID}>
      <View style={styles.topBarInner}>
        {left ?? <View style={{ width: 8 }} />}
        <Text style={[styles.topBarTitle, { color: colors.text }]} accessibilityRole="header" numberOfLines={1}>
          {title}
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>{right}</View>
      </View>
    </View>
  );
}

export function SectionTitle({ children, style }: { children: React.ReactNode; style?: StyleProp<TextStyle> }) {
  const { colors } = useTheme();
  return <Text style={[styles.sectionTitle, { color: colors.textMuted }, style]} accessibilityRole="header">{children}</Text>;
}

export function Notice({ icon, text, action, onAction, testID, tone = 'info' }: { icon: IconName; text: string; action?: string; onAction?: () => void; testID?: string; tone?: 'info' | 'warn' }) {
  const { colors } = useTheme();
  const tint = tone === 'warn' ? colors.warning : colors.primary;
  return (
    <View style={[styles.notice, { backgroundColor: tone === 'warn' ? `${colors.warning}1A` : colors.primarySoft }]} testID={testID}>
      <Ionicons name={icon} size={18} color={tint} style={{ marginRight: 8 }} />
      <Text style={{ flex: 1, color: colors.text, fontSize: 13 }}>{text}</Text>
      {action && onAction ? (
        <Pressable onPress={onAction} accessibilityRole="button" accessibilityLabel={action} style={styles.noticeAction} testID={testID ? `${testID}-action` : undefined}>
          <Text style={{ color: tint, fontWeight: '700' }}>{action}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export function CategoryIcon({ id, size = 40 }: { id: string; size?: number }) {
  const c = categoryOf(id);
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: `${c.color}22`, alignItems: 'center', justifyContent: 'center' }}>
      <Ionicons name={c.icon as IconName} size={size * 0.5} color={c.color} />
    </View>
  );
}

export const styles = StyleSheet.create({
  iconBtn: { width: MIN_TOUCH, height: MIN_TOUCH, borderRadius: MIN_TOUCH / 2, alignItems: 'center', justifyContent: 'center' },
  avatar: { alignItems: 'center', justifyContent: 'center' },
  badge: { minWidth: 22, height: 18, borderRadius: 9, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center' },
  badgeText: { fontSize: 11, fontWeight: '700' },
  chip: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 20, paddingHorizontal: 12, paddingVertical: 6, marginRight: 8, marginBottom: 8 },
  chipSmall: { flexDirection: 'row', alignItems: 'center', borderRadius: 4, paddingHorizontal: 6, paddingVertical: 2, alignSelf: 'flex-start', borderWidth: 0 },
  button: { minHeight: 48, borderRadius: 24, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  sheet: { borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingTop: 8, maxHeight: '88%' },
  grabber: { width: 40, height: 4, borderRadius: 2, alignSelf: 'center', marginBottom: 8 },
  sheetTitle: { fontSize: 18, fontWeight: '700', paddingHorizontal: 20, paddingVertical: 8 },
  sheetRow: { minHeight: 52, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, borderBottomWidth: StyleSheet.hairlineWidth },
  menu: { position: 'absolute', right: 8, minWidth: 200, borderRadius: 8, borderWidth: StyleSheet.hairlineWidth, paddingVertical: 4, elevation: 8, shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 8, shadowOffset: { width: 0, height: 2 } },
  menuItem: { minHeight: 48, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16 },
  empty: { alignItems: 'center', justifyContent: 'center', padding: 32, flex: 1 },
  emptyTitle: { fontSize: 17, fontWeight: '700', marginTop: 12, textAlign: 'center' },
  emptyBody: { fontSize: 14, marginTop: 6, textAlign: 'center', lineHeight: 20 },
  progress: { height: 8, borderRadius: 4, overflow: 'hidden' },
  topBar: { elevation: 2, shadowColor: '#000', shadowOpacity: 0.06, shadowRadius: 2, shadowOffset: { width: 0, height: 1 }, zIndex: 2 },
  topBarInner: { height: 56, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 4 },
  topBarTitle: { flex: 1, fontSize: 19, fontWeight: '600', marginLeft: 8 },
  sectionTitle: { fontSize: 13, fontWeight: '700', letterSpacing: 0.6, textTransform: 'uppercase', marginTop: 20, marginBottom: 8, marginHorizontal: 16 },
  notice: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 8, marginHorizontal: 12, marginTop: 8, borderRadius: 10 },
  noticeAction: { minHeight: MIN_TOUCH, minWidth: MIN_TOUCH, justifyContent: 'center', alignItems: 'flex-end', paddingLeft: 8 },
});
