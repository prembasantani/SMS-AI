/**
 * Horizontal swipe actions on a list row, with PanResponder so no gesture library is needed. It only claims
 * a touch that is clearly horizontal (|dx| > 14 and twice |dy|), so vertical scrolling of the list wins
 * otherwise. The row moves with setValue and springs back on the native driver. Screen readers get the
 * same actions through accessibilityActions.
 */
import React, { memo, useMemo, useRef } from 'react';
import { Animated, PanResponder, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { Ionicons, type IconName } from './components';
import type { SwipeAction } from './data';
import { NATIVE } from './motion';
import { useTheme } from './theme';
import { onColor } from './themes';

export const SWIPE_META: Record<SwipeAction, { label: string; icon: IconName }> = {
  delete: { label: 'Delete', icon: 'trash-outline' },
  read: { label: 'Mark as read', icon: 'checkmark-done-outline' },
  archive: { label: 'Archive', icon: 'archive-outline' },
  block: { label: 'Block', icon: 'ban-outline' },
  none: { label: 'None', icon: 'remove-outline' },
};

const DEFAULT_ROW_WIDTH = 380;

export interface SwipeConfig {
  /** action when the row is swiped to the left */
  left: SwipeAction;
  /** action when the row is swiped to the right */
  right: SwipeAction;
}

export const SwipeRow = memo(function SwipeRow({
  config,
  onAction,
  children,
  style,
  radius = 0,
}: {
  config: SwipeConfig;
  onAction: (action: SwipeAction) => void;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  radius?: number;
}) {
  const { colors } = useTheme();
  const tx = useRef(new Animated.Value(0)).current;
  const rowW = useRef(DEFAULT_ROW_WIDTH);
  const cfg = useRef(config);
  cfg.current = config;
  const act = useRef(onAction);
  act.current = onAction;

  const colorOf = (a: SwipeAction) => (a === 'delete' || a === 'block' ? colors.danger : a === 'read' ? colors.success : colors.primary);
  // Right-swipe (e.g. Mark read) feels light at ~15% of row width; destructive left-swipe stays safer at ~23%.
  const rightThreshold = Math.max(48, Math.round(rowW.current * 0.15));
  const leftThreshold = config.left === 'delete' ? Math.max(76, Math.round(rowW.current * 0.23)) : Math.max(48, Math.round(rowW.current * 0.15));

  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponderCapture: (_, g) => {
          if (Math.abs(g.dx) < 10 || Math.abs(g.dx) < Math.abs(g.dy) * 1.5) return false;
          return g.dx > 0 ? cfg.current.right !== 'none' : cfg.current.left !== 'none';
        },
        onPanResponderTerminationRequest: () => false,
        onPanResponderMove: (_, g) => {
          const isRight = g.dx > 0;
          const allowed = isRight ? cfg.current.right !== 'none' : cfg.current.left !== 'none';
          if (!allowed) return tx.setValue(0);
          const limit = isRight
            ? Math.max(48, Math.round(rowW.current * 0.15))
            : cfg.current.left === 'delete'
              ? Math.max(76, Math.round(rowW.current * 0.23))
              : Math.max(48, Math.round(rowW.current * 0.15));
          const d = Math.abs(g.dx);
          const eased = d <= limit ? d : limit + (d - limit) * 0.45;
          tx.setValue(Math.sign(g.dx) * eased);
        },
        onPanResponderRelease: (_, g) => {
          const isRight = g.dx > 0;
          const action = isRight ? cfg.current.right : cfg.current.left;
          const limit = isRight
            ? Math.max(48, Math.round(rowW.current * 0.15))
            : action === 'delete'
              ? Math.max(76, Math.round(rowW.current * 0.23))
              : Math.max(48, Math.round(rowW.current * 0.15));
          const velFired = action === 'delete' ? Math.abs(g.dx) > 48 && Math.abs(g.vx) > 0.8 : Math.abs(g.dx) > 30 && Math.abs(g.vx) > 0.45;
          const fired = action !== 'none' && (Math.abs(g.dx) >= limit || velFired);
          Animated.spring(tx, { toValue: 0, useNativeDriver: NATIVE, damping: 20, stiffness: 210 }).start();
          if (fired) act.current(action);
        },
        onPanResponderTerminate: () => Animated.spring(tx, { toValue: 0, useNativeDriver: NATIVE, damping: 20, stiffness: 210 }).start(),
      }),
    [tx],
  );

  const rightAct = config.right;
  const leftAct = config.left;
  const actions = [rightAct, leftAct]
    .filter((a, i, all) => a !== 'none' && all.indexOf(a) === i)
    .map((a) => ({ name: a, label: SWIPE_META[a].label }));

  return (
    <View style={style} onLayout={(e) => { const w = e.nativeEvent.layout.width; if (w > 0) rowW.current = w; }}>
      {/* revealed behind the row: right-swipe action on the left edge, left-swipe action on the right edge */}
      <View style={[StyleSheet.absoluteFill, { borderRadius: radius, overflow: 'hidden' }]} pointerEvents="none">
        {rightAct !== 'none' ? (
          <Animated.View
            style={[
              StyleSheet.absoluteFill,
              styles.under,
              { backgroundColor: colorOf(rightAct), justifyContent: 'flex-start', opacity: tx.interpolate({ inputRange: [0, 1, 400], outputRange: [0, 1, 1], extrapolate: 'clamp' }) },
            ]}
          >
            <Animated.View style={{ transform: [{ scale: tx.interpolate({ inputRange: [0, rightThreshold, rightThreshold + 18], outputRange: [0.65, 1.05, 1.18], extrapolate: 'clamp' }) }] }}>
              <Ionicons name={SWIPE_META[rightAct].icon} size={24} color={onColor(colorOf(rightAct))} />
            </Animated.View>
          </Animated.View>
        ) : null}
        {leftAct !== 'none' ? (
          <Animated.View
            style={[
              StyleSheet.absoluteFill,
              styles.under,
              { backgroundColor: colorOf(leftAct), justifyContent: 'flex-end', opacity: tx.interpolate({ inputRange: [-400, -1, 0], outputRange: [1, 1, 0], extrapolate: 'clamp' }) },
            ]}
          >
            <Animated.View style={{ transform: [{ scale: tx.interpolate({ inputRange: [-leftThreshold - 18, -leftThreshold, 0], outputRange: [1.18, 1.05, 0.65], extrapolate: 'clamp' }) }] }}>
              <Ionicons name={SWIPE_META[leftAct].icon} size={24} color={onColor(colorOf(leftAct))} />
            </Animated.View>
          </Animated.View>
        ) : null}
      </View>
      <Animated.View
        {...pan.panHandlers}
        style={{ transform: [{ translateX: tx }] }}
        accessibilityActions={actions}
        onAccessibilityAction={(e) => act.current(e.nativeEvent.actionName as SwipeAction)}
      >
        {children}
      </Animated.View>
    </View>
  );
});

const styles = StyleSheet.create({
  under: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 26 },
});
