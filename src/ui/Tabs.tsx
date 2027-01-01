import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Pressable, ScrollView, StyleSheet, Text, View, type LayoutRectangle } from 'react-native';

import { Ionicons, type IconName } from './components';
import { NATIVE } from './motion';
import { useTheme } from './theme';
import { readable } from './themes';

export interface TabItem {
  key: string;
  label: string;
  badge?: number;
  icon?: IconName;
  color?: string;
  testID?: string;
  accessibilityLabel?: string;
}

const BASE = 100;

/**
 * Tab row with an indicator that slides and stretches to the selected tab entirely on the native driver
 * (translateX + scaleX), keeping tab switching instant and smooth even on large lists.
 * Scrollable rows keep the selected tab in view and inset the pill so it never overlaps neighbours.
 */
export function SlidingTabs({
  items,
  value,
  onChange,
  onLongPress,
  trailing,
  scrollable,
  testID,
}: {
  items: TabItem[];
  value: string;
  onChange: (key: string) => void;
  onLongPress?: (key: string) => void;
  trailing?: React.ReactNode;
  scrollable?: boolean;
  testID?: string;
}) {
  const { colors, deco, reduceMotion, fonts } = useTheme();
  const pill = deco.tabIndicator === 'pill';
  const [layouts, setLayouts] = useState<Record<string, LayoutRectangle>>({});
  const { x, w, placed } = useMemo(() => ({ x: new Animated.Value(0), w: new Animated.Value(BASE), placed: { current: false } }), []);
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);

  const target = layouts[value];
  const inset = pill ? 4 : 12;
  useEffect(() => {
    if (!target) return;
    const tx = target.x + inset;
    const tw = Math.max(8, target.width - inset * 2);
    if (!placed.current || reduceMotion) {
      x.setValue(tx);
      w.setValue(tw);
      placed.current = true;
    } else {
      Animated.parallel([
        Animated.spring(x, { toValue: tx, useNativeDriver: NATIVE, damping: 26, stiffness: 360, mass: 0.7 }),
        Animated.spring(w, { toValue: tw, useNativeDriver: NATIVE, damping: 26, stiffness: 360, mass: 0.7 }),
      ]).start();
    }
    if (scrollable) scroll.current?.scrollTo({ x: Math.max(0, target.x - 48), animated: !reduceMotion });
  }, [target?.x, target?.width, inset, reduceMotion, scrollable, x, w]); // eslint-disable-line react-hooks/exhaustive-deps

  const indicator = target ? (
    <Animated.View
      pointerEvents="none"
      style={[
        pill ? styles.pill : styles.bar,
        {
          backgroundColor: pill ? colors.primarySoft : colors.primary,
          width: BASE,
          transform: [
            { translateX: Animated.add(x, Animated.multiply(Animated.add(w, -BASE), 0.5)) },
            { scaleX: Animated.divide(w, BASE) },
          ],
        },
      ]}
    />
  ) : null;

  const row = (
    <View style={[styles.row, !scrollable && { flex: 1 }]}>
      {indicator}
      {items.map((it) => {
        const active = it.key === value;
        const activeBg = pill ? colors.primarySoft : colors.header;
        const activeText = pill ? colors.onPrimarySoft : colors.onHeader;
        const activeIcon = pill ? colors.onPrimarySoft : readable(colors.primary, activeBg);
        const iconTint = it.color ? readable(it.color, active ? activeBg : colors.header, 3) : active ? activeIcon : colors.textMuted;
        return (
          <Pressable
            key={it.key}
            onPress={() => onChange(it.key)}
            onLongPress={onLongPress ? () => onLongPress(it.key) : undefined}
            onLayout={(e) => {
              const l = e.nativeEvent.layout;
              setLayouts((cur) => (cur[it.key]?.x === l.x && cur[it.key]?.width === l.width ? cur : { ...cur, [it.key]: l }));
            }}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            accessibilityLabel={it.accessibilityLabel ?? `${it.label}${it.badge ? `, ${it.badge} unread` : ''}`}
            testID={it.testID}
            style={[
              styles.tab,
              !scrollable && { flex: 1, justifyContent: 'center' },
              scrollable && { marginHorizontal: 3 },
            ]}
          >
            {it.icon ? <Ionicons name={it.icon} size={16} color={iconTint} style={{ marginRight: 6 }} /> : null}
            <Text style={[active ? fonts.heading : { fontWeight: '600' }, { color: active ? activeText : colors.textMuted, fontSize: 14, letterSpacing: 0 }]} numberOfLines={1}>
              {it.label}
            </Text>
            {it.badge ? (
              <View style={[styles.badge, { backgroundColor: active ? colors.accent : colors.surfaceAlt }]}>
                <Text style={{ color: active ? colors.onAccent : colors.textMuted, fontSize: 11, fontWeight: '800' }}>{it.badge > 99 ? '99+' : it.badge}</Text>
              </View>
            ) : null}
          </Pressable>
        );
      })}
      {trailing}
    </View>
  );

  return (
    <View style={[styles.wrap, { borderBottomColor: colors.border }]} accessibilityRole="tablist" testID={testID}>
      {scrollable ? (
        <ScrollView ref={scroll} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 8 }}>
          {row}
        </ScrollView>
      ) : (
        row
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { borderBottomWidth: StyleSheet.hairlineWidth },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 50 },
  tab: { flexDirection: 'row', alignItems: 'center', minHeight: 48, paddingHorizontal: 14, zIndex: 1 },
  bar: { position: 'absolute', left: 0, bottom: 0, height: 3, borderTopLeftRadius: 3, borderTopRightRadius: 3, zIndex: 0 },
  pill: { position: 'absolute', left: 0, top: 8, bottom: 8, borderRadius: 16, zIndex: 0 },
  badge: { minWidth: 20, height: 18, borderRadius: 9, paddingHorizontal: 5, alignItems: 'center', justifyContent: 'center', marginLeft: 6 },
});
