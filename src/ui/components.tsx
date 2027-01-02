import Ionicons from '@expo/vector-icons/Ionicons';
import React, { useEffect, useRef, useState } from 'react';
import { registerBackOverlay } from './backControl';
import {
  ActivityIndicator,
  Animated,
  Easing,
  KeyboardAvoidingView,
  Modal,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CATEGORIES } from '../core';
import type { Category } from '../core/types';
import { initials } from './format';
import { NATIVE, PressableScale } from './motion';
import { avatarColors, useTheme } from './theme';
import { onColor, readable } from './themes';

export type IconName = React.ComponentProps<typeof Ionicons>['name'];
export { Ionicons };

export const MIN_TOUCH = 44;

export function categoryOf(id: string | null | undefined): Category {
  return (
    CATEGORIES.find((c) => c.id === id) ??
    CATEGORIES.find((c) => c.id === 'other') ?? { id: 'other', name: 'Other', icon: 'ellipsis-horizontal-circle-outline', color: '#94A3B8' }
  );
}

/** Card surface style for the theme: radius, border in flat themes, a soft shadow in others. */
export function useCardStyle(): ViewStyle {
  const { colors, radii, elevation, dark } = useTheme();
  return {
    backgroundColor: colors.surface,
    borderRadius: radii.card,
    ...(elevation.card === 0 || dark
      ? { borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border }
      : { elevation: elevation.card, shadowColor: colors.shadow, shadowOpacity: elevation.shadow, shadowRadius: 6, shadowOffset: { width: 0, height: 2 } }),
  };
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
    <PressableScale
      onPress={props.onPress}
      disabled={props.disabled}
      accessibilityRole="button"
      accessibilityLabel={props.label}
      accessibilityState={{ disabled: !!props.disabled }}
      testID={props.testID}
      hitSlop={4}
      scaleTo={0.88}
      pressedStyle={{ backgroundColor: colors.surfaceAlt }}
      style={[styles.iconBtn, props.disabled && { opacity: 0.4 }, props.style]}
    >
      <Ionicons name={props.icon} size={props.size ?? 24} color={props.color ?? colors.text} />
    </PressableScale>
  );
}

export function Avatar({ name, seed, isPhone, size = 44, icon, color }: { name: string; seed: string; isPhone?: boolean; size?: number; icon?: IconName; color?: string }) {
  const { colors, dark, radii, fonts } = useTheme();
  const c = color ? { bg: color, fg: onColor(color) } : avatarColors(seed, { name, colors, dark });
  const showIcon = icon ?? (isPhone && /^[+\d\s()-]+$/.test(name) ? 'person' : undefined);
  const radius = radii.avatar === 'circle' ? size / 2 : size * 0.32;
  return (
    <View
      style={[styles.avatar, { width: size, height: size, borderRadius: radius, backgroundColor: c.bg }]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {showIcon ? (
        <Ionicons name={showIcon} size={size * 0.5} color={c.fg} />
      ) : (
        <Text style={[fonts.heading, { color: c.fg, fontSize: size * 0.36, letterSpacing: 0 }]}>{initials(name)}</Text>
      )}
    </View>
  );
}

export function Badge({ count, testID, tone = 'accent' }: { count: number; testID?: string; tone?: 'accent' | 'muted' | 'danger' }) {
  const { colors } = useTheme();
  if (count <= 0) return null;
  const bg = tone === 'danger' ? colors.danger : tone === 'muted' ? colors.surfaceAlt : colors.accent;
  const fg = tone === 'danger' ? colors.onDanger : tone === 'muted' ? colors.textMuted : colors.onAccent;
  return (
    <View style={[styles.badge, { backgroundColor: bg }]} testID={testID}>
      <Text style={[styles.badgeText, { color: fg }]}>{count > 999 ? '999+' : count}</Text>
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
  neutral?: boolean;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors, radii } = useTheme();
  const tint = props.color ?? colors.primary;
  const isNeutral = !!props.neutral;
  const bg = isNeutral
    ? props.selected ? colors.primarySoft : colors.surface
    : props.small
      ? `${tint}1F`
      : props.selected ? tint : `${tint}12`;
  const borderColor = isNeutral
    ? props.selected ? colors.primary : colors.border
    : props.selected ? tint : `${tint}55`;
  const fg = isNeutral
    ? props.selected ? colors.onPrimarySoft : colors.text
    : props.selected ? onColor(tint) : readable(tint, colors.surface);
  const iconColor = isNeutral
    ? props.selected ? colors.onPrimarySoft : colors.textMuted
    : fg;
  const content = (
    <>
      {props.icon ? <Ionicons name={props.icon} size={props.small ? 12 : 16} color={iconColor} style={{ marginRight: 5 }} /> : null}
      <Text style={{ color: fg, fontSize: props.small ? 11 : 13, fontWeight: props.selected ? '700' : isNeutral ? '600' : '700' }} numberOfLines={1}>
        {props.label}
      </Text>
    </>
  );
  const style = [
    props.small ? styles.chipSmall : styles.chip,
    { borderRadius: props.small ? Math.min(radii.chip, 6) : radii.chip + 6 },
    props.small
      ? { backgroundColor: bg }
      : { borderColor, backgroundColor: bg },
    props.style,
  ];
  if (!props.onPress) return <View style={style}>{content}</View>;
  return (
    <PressableScale
      onPress={props.onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: !!props.selected }}
      accessibilityLabel={props.accessibilityLabel ?? props.label}
      testID={props.testID}
      scaleTo={0.94}
      style={[style, { minHeight: MIN_TOUCH - 6 }]}
    >
      {content}
    </PressableScale>
  );
}

export type ButtonVariant = 'filled' | 'tonal' | 'outline' | 'text' | 'danger' | 'success';

export function Button(props: {
  title: string;
  onPress: () => void;
  variant?: ButtonVariant;
  icon?: IconName;
  disabled?: boolean;
  busy?: boolean;
  testID?: string;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
  compact?: boolean;
}) {
  const { colors, radii, fonts } = useTheme();
  const v = props.variant ?? 'filled';
  const bg =
    v === 'filled' ? colors.accent : v === 'danger' ? colors.danger : v === 'success' ? colors.success : v === 'tonal' ? colors.primarySoft : 'transparent';
  const fg = v === 'filled' ? colors.onAccent : v === 'danger' ? colors.onDanger : v === 'success' ? colors.onSuccess : v === 'tonal' ? colors.onPrimarySoft : colors.primary;
  const off = !!(props.disabled || props.busy);
  return (
    <PressableScale
      onPress={props.onPress}
      disabled={off}
      accessibilityRole="button"
      accessibilityLabel={props.accessibilityLabel ?? props.title}
      accessibilityState={{ disabled: off, busy: !!props.busy }}
      testID={props.testID}
      style={[
        styles.button,
        { backgroundColor: bg, borderRadius: radii.button, borderColor: v === 'outline' ? colors.primary : 'transparent' },
        props.compact && { minHeight: 40, paddingHorizontal: 14 },
        off && { opacity: 0.5 },
        props.style,
      ]}
    >
      {props.busy ? (
        <ActivityIndicator color={fg} size="small" style={{ marginRight: 8 }} />
      ) : props.icon ? (
        <Ionicons name={props.icon} size={18} color={fg} style={{ marginRight: 8 }} />
      ) : null}
      <Text style={[fonts.heading, { color: fg, fontSize: props.compact ? 14 : 15, letterSpacing: 0.2 }]}>{props.title}</Text>
    </PressableScale>
  );
}

/**
 * Bottom sheet on a Modal. Opens with a spring, closes with a short slide; drag the handle down to close.
 * Android back and a backdrop tap close it too. Keeps its last content while it animates out.
 */
/** Bottom padding that always clears Android 3-button and gesture navigation bars. */
export function useBottomInset(extra = 20): number {
  const insets = useSafeAreaInsets();
  return Math.max(insets.bottom, 0) + extra;
}

export function Sheet(props: { visible: boolean; onClose: () => void; title?: string; children: React.ReactNode; testID?: string; scroll?: boolean }) {
  const { colors, radii, reduceMotion, fonts } = useTheme();
  const insets = useSafeAreaInsets();
  const { height: screenH } = useWindowDimensions();
  const [mounted, setMounted] = useState(props.visible);
  const progress = useRef(new Animated.Value(0)).current;
  const drag = useRef(new Animated.Value(0)).current;
  const heightRef = useRef(screenH * 0.6);
  const lastChildren = useRef<React.ReactNode>(props.children);
  const lastTitle = useRef(props.title);
  if (props.visible) {
    lastChildren.current = props.children;
    lastTitle.current = props.title;
  }
  const onClose = useRef(props.onClose);
  onClose.current = props.onClose;
  useEffect(() => {
    if (!props.visible) return undefined;
    return registerBackOverlay(() => {
      onClose.current();
      return true;
    });
  }, [props.visible]);

  useEffect(() => {
    if (props.visible) {
      setMounted(true);
      drag.setValue(0);
      if (reduceMotion) progress.setValue(1);
      else Animated.spring(progress, { toValue: 1, useNativeDriver: NATIVE, damping: 24, stiffness: 260, mass: 0.9 }).start();
    } else if (mounted) {
      if (reduceMotion) {
        progress.setValue(0);
        setMounted(false);
      } else {
        Animated.timing(progress, { toValue: 0, duration: 190, easing: Easing.in(Easing.cubic), useNativeDriver: NATIVE }).start(({ finished }) => finished && setMounted(false));
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.visible]);

  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => g.dy > 6 && Math.abs(g.dy) > Math.abs(g.dx),
      onPanResponderMove: (_, g) => drag.setValue(Math.max(0, g.dy)),
      onPanResponderRelease: (_, g) => {
        if (g.dy > heightRef.current * 0.25 || g.vy > 1.1) onClose.current();
        else Animated.spring(drag, { toValue: 0, useNativeDriver: NATIVE, damping: 20, stiffness: 300 }).start();
      },
      onPanResponderTerminate: () => Animated.spring(drag, { toValue: 0, useNativeDriver: NATIVE }).start(),
    }),
  ).current;

  const translateY = Animated.add(
    progress.interpolate({ inputRange: [0, 1], outputRange: [screenH * 0.7, 0] }),
    drag,
  );
  const title = props.visible ? props.title : lastTitle.current;
  const children = props.visible ? props.children : lastChildren.current;

  return (
    <Modal visible={mounted} transparent animationType="none" onRequestClose={props.onClose} statusBarTranslucent navigationBarTranslucent>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <View style={{ flex: 1, justifyContent: 'flex-end' }}>
          <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: colors.backdrop, opacity: progress }]}>
            <Pressable
              style={StyleSheet.absoluteFill}
              onPress={props.onClose}
              accessibilityRole="button"
              accessibilityLabel="Close"
              testID={props.testID ? `${props.testID}-backdrop` : undefined}
            />
          </Animated.View>
          <Animated.View
            onLayout={(e) => (heightRef.current = e.nativeEvent.layout.height)}
            style={[
              styles.sheet,
              {
                backgroundColor: colors.surface,
                paddingBottom: Math.max(insets.bottom, 0) + 16,
                borderTopLeftRadius: radii.sheet,
                borderTopRightRadius: radii.sheet,
                transform: [{ translateY }],
              },
            ]}
            testID={props.visible ? props.testID : undefined}
            accessibilityViewIsModal
          >
            <View {...pan.panHandlers} style={styles.grabZone} accessibilityLabel="Drag down to close">
              <View style={[styles.grabber, { backgroundColor: colors.border }]} />
              {title ? (
                <Text style={[styles.sheetTitle, fonts.heading, { color: colors.text }]} accessibilityRole="header">
                  {title}
                </Text>
              ) : null}
            </View>
            {props.scroll === false ? children : <ScrollView keyboardShouldPersistTaps="handled">{children}</ScrollView>}
          </Animated.View>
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

/** Overflow menu anchored to the top right; grows out of the corner. */
export function Menu({ visible, onClose, items, testID }: { visible: boolean; onClose: () => void; items: MenuItem[]; testID?: string }) {
  const { colors, radii, reduceMotion } = useTheme();
  const insets = useSafeAreaInsets();
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!visible) return undefined;
    v.setValue(reduceMotion ? 1 : 0);
    if (!reduceMotion) Animated.spring(v, { toValue: 1, useNativeDriver: NATIVE, damping: 22, stiffness: 340 }).start();
    return registerBackOverlay(() => {
      onClose();
      return true;
    });
  }, [visible, reduceMotion, v, onClose]);
  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close menu" accessibilityRole="button" />
      <Animated.View
        style={[
          styles.menu,
          {
            top: insets.top + 8,
            backgroundColor: colors.surface,
            borderColor: colors.border,
            shadowColor: colors.shadow,
            borderRadius: Math.min(radii.card, 14),
            opacity: v,
            transform: [
              { translateX: v.interpolate({ inputRange: [0, 1], outputRange: [40, 0] }) },
              { translateY: v.interpolate({ inputRange: [0, 1], outputRange: [-30, 0] }) },
              { scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1] }) },
            ],
          },
        ]}
        testID={testID}
      >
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
      </Animated.View>
    </Modal>
  );
}

export function SheetRow(props: { icon?: IconName; label: string; sub?: string; onPress: () => void; selected?: boolean; testID?: string; destructive?: boolean; right?: React.ReactNode }) {
  const { colors } = useTheme();
  const tint = props.destructive ? colors.danger : props.selected ? colors.primary : colors.text;
  return (
    <Pressable
      onPress={props.onPress}
      accessibilityRole="button"
      accessibilityLabel={props.sub ? `${props.label}. ${props.sub}` : props.label}
      accessibilityState={{ selected: !!props.selected }}
      testID={props.testID}
      style={({ pressed }) => [
        styles.sheetRow,
        { borderBottomColor: colors.border },
        props.selected && { backgroundColor: colors.primarySoft },
        pressed && { backgroundColor: colors.surfaceAlt },
      ]}
    >
      {props.icon ? <Ionicons name={props.icon} size={22} color={props.destructive ? colors.danger : props.selected ? colors.primary : colors.textMuted} style={{ width: 36 }} /> : null}
      <View style={{ flex: 1 }}>
        <Text style={{ color: tint, fontSize: 16, fontWeight: props.selected ? '700' : '400' }}>{props.label}</Text>
        {props.sub ? <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 2 }}>{props.sub}</Text> : null}
      </View>
      {props.right}
      {props.selected ? <Ionicons name="checkmark" size={20} color={colors.primary} /> : null}
    </Pressable>
  );
}

/** Empty state. Animal themes show their mascot; others an icon in a soft disc. */
export function Empty({ icon, title, body, children, testID }: { icon: IconName; title: string; body?: string; children?: React.ReactNode; testID?: string }) {
  const { colors, deco, dark, fonts } = useTheme();
  const Mascot = deco.Mascot;
  const Ornament = deco.Ornament;
  return (
    <View style={styles.empty} testID={testID}>
      {Mascot ? (
        <Mascot size={120} mood="sleep" colors={colors} dark={dark} />
      ) : (
        <View style={[styles.emptyDisc, { backgroundColor: colors.primarySoft }]}>
          <Ionicons name={icon} size={38} color={colors.primary} />
        </View>
      )}
      <Text style={[styles.emptyTitle, fonts.heading, { color: colors.text }]}>{title}</Text>
      {body ? <Text style={[styles.emptyBody, { color: colors.textMuted }]}>{body}</Text> : null}
      {Ornament ? (
        <View style={{ flexDirection: 'row', marginTop: 14, opacity: 0.5 }}>
          <Ornament color={colors.primary} size={14} />
          <View style={{ width: 10 }} />
          <Ornament color={colors.primary} size={14} />
          <View style={{ width: 10 }} />
          <Ornament color={colors.primary} size={14} />
        </View>
      ) : null}
      {children}
    </View>
  );
}

export function ProgressBar({ ratio, color, testID, height = 8 }: { ratio: number; color?: string; testID?: string; height?: number }) {
  const { colors } = useTheme();
  const pct = Math.max(0, Math.min(1, ratio)) * 100;
  return (
    <View
      style={[styles.progress, { backgroundColor: colors.surfaceAlt, height, borderRadius: height / 2 }]}
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: Math.round(ratio * 100) }}
      testID={testID}
    >
      <View style={{ width: `${pct}%`, height: '100%', borderRadius: height / 2, backgroundColor: color ?? colors.primary }} />
    </View>
  );
}

/** Screen title in the theme's heading font, with a crisp small animal head on cat/dog themes. */
export function Title({ children, size = 21, style }: { children: string; size?: number; style?: StyleProp<TextStyle> }) {
  const { colors, deco, dark, fonts } = useTheme();
  const Mascot = deco.Mascot;
  const headSize = Math.round(size * 1.32);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', flexShrink: 1 }}>
      {Mascot ? (
        <View style={{ marginRight: 7 }} pointerEvents="none">
          <Mascot size={headSize} mood="head" colors={colors} dark={dark} />
        </View>
      ) : null}
      <Text style={[fonts.heading, { color: colors.onHeader, fontSize: size, flexShrink: 1 }, style]} accessibilityRole="header" numberOfLines={1}>
        {children}
      </Text>
    </View>
  );
}

/** Top bar for tab screens (stack screens use the navigator header). */
export function TopBar({ title, left, right, testID, children }: { title: string; left?: React.ReactNode; right?: React.ReactNode; testID?: string; children?: React.ReactNode }) {
  const { colors, deco } = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const Edge = deco.HeaderEdge;
  return (
    <View style={[styles.topBar, { paddingTop: insets.top, backgroundColor: colors.header }]} testID={testID}>
      <View style={styles.topBarInner}>
        {left ?? <View style={{ width: 12 }} />}
        {title ? (
          <View style={{ flex: 1, marginLeft: 4 }}>
            <Title>{title}</Title>
          </View>
        ) : null}
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>{right}</View>
      </View>
      {children}
      {Edge ? (
        <View style={{ height: 8, backgroundColor: colors.bg }} pointerEvents="none">
          <Edge color={edgeColor(colors, deco)} width={width} />
        </View>
      ) : null}
    </View>
  );
}

function edgeColor(colors: ReturnType<typeof useTheme>['colors'], deco: ReturnType<typeof useTheme>['deco']): string {
  // a filled edge (wave) continues the header; a line edge (rule) uses the text colour
  return deco.rowStyle === 'divider' ? colors.text : colors.header;
}

export function SectionTitle({ children, style, right }: { children: React.ReactNode; style?: StyleProp<TextStyle>; right?: React.ReactNode }) {
  const { colors, type, fonts } = useTheme();
  const upper = type.sectionCase === 'upper';
  const text = (
    <Text
      style={[
        styles.sectionTitle,
        upper ? { fontSize: 12, letterSpacing: 1.1, textTransform: 'uppercase', fontWeight: '800' } : [fonts.heading, { fontSize: 16 }],
        { color: upper ? colors.textMuted : colors.text },
        right ? { marginRight: 0, flex: 1 } : null,
        style,
      ]}
      accessibilityRole="header"
    >
      {children}
    </Text>
  );
  if (!right) return text;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', marginRight: 8 }}>
      {text}
      {right}
    </View>
  );
}

export function Notice({ icon, text, action, onAction, testID, tone = 'info' }: { icon: IconName; text: string; action?: string; onAction?: () => void; testID?: string; tone?: 'info' | 'warn' }) {
  const { colors, radii } = useTheme();
  const tint = tone === 'warn' ? colors.warning : colors.primary;
  return (
    <View style={[styles.notice, { backgroundColor: tone === 'warn' ? colors.warningSoft : colors.primarySoft, borderRadius: Math.min(radii.card, 14) }]} testID={testID}>
      <Ionicons name={icon} size={18} color={tint} style={{ marginRight: 8 }} />
      <Text style={{ flex: 1, color: colors.text, fontSize: 13, lineHeight: 18 }}>{text}</Text>
      {action && onAction ? (
        <Pressable onPress={onAction} accessibilityRole="button" accessibilityLabel={action} style={styles.noticeAction} testID={testID ? `${testID}-action` : undefined}>
          <Text style={{ color: tint, fontWeight: '800' }}>{action}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export function CategoryIcon({ id, size = 40 }: { id: string; size?: number }) {
  const { radii } = useTheme();
  const c = categoryOf(id);
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: radii.avatar === 'circle' ? size / 2 : size * 0.32,
        backgroundColor: `${c.color}22`,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Ionicons name={c.icon as IconName} size={size * 0.5} color={c.color} />
    </View>
  );
}

export const styles = StyleSheet.create({
  iconBtn: { width: MIN_TOUCH, height: MIN_TOUCH, borderRadius: MIN_TOUCH / 2, alignItems: 'center', justifyContent: 'center' },
  avatar: { alignItems: 'center', justifyContent: 'center' },
  badge: { minWidth: 22, height: 20, borderRadius: 10, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center' },
  badgeText: { fontSize: 11, fontWeight: '800' },
  chip: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, paddingHorizontal: 12, paddingVertical: 6, marginRight: 8, marginBottom: 8 },
  chipSmall: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 6, paddingVertical: 2, alignSelf: 'flex-start' },
  button: { minHeight: 50, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', borderWidth: 1.5 },
  sheet: { paddingTop: 4, maxHeight: '88%' },
  grabZone: { paddingTop: 6, paddingBottom: 2 },
  grabber: { width: 40, height: 5, borderRadius: 3, alignSelf: 'center', marginBottom: 8 },
  sheetTitle: { fontSize: 19, paddingHorizontal: 20, paddingVertical: 8 },
  sheetRow: { minHeight: 54, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 6, borderBottomWidth: StyleSheet.hairlineWidth },
  menu: { position: 'absolute', right: 8, minWidth: 220, borderWidth: StyleSheet.hairlineWidth, paddingVertical: 6, elevation: 10, shadowOpacity: 0.18, shadowRadius: 14, shadowOffset: { width: 0, height: 6 } },
  menuItem: { minHeight: 48, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16 },
  empty: { alignItems: 'center', justifyContent: 'center', padding: 32, flex: 1 },
  emptyDisc: { width: 88, height: 88, borderRadius: 44, alignItems: 'center', justifyContent: 'center' },
  emptyTitle: { fontSize: 18, marginTop: 14, textAlign: 'center' },
  emptyBody: { fontSize: 14, marginTop: 6, textAlign: 'center', lineHeight: 20, maxWidth: 300 },
  progress: { overflow: 'hidden' },
  topBar: { zIndex: 2 },
  topBarInner: { minHeight: 60, paddingVertical: 4, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 4 },
  sectionTitle: { marginTop: 22, marginBottom: 8, marginHorizontal: 16 },
  notice: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 8, marginHorizontal: 12, marginTop: 8 },
  noticeAction: { minHeight: MIN_TOUCH, minWidth: MIN_TOUCH, justifyContent: 'center', alignItems: 'flex-end', paddingLeft: 8 },
});
