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
  read: { label: 'Read / unread', icon: 'checkmark-done-outline' },
  mute: { label: 'Mute', icon: 'notifications-off-outline' },
  archive: { label: 'Archive', icon: 'archive-outline' },
  block: { label: 'Block', icon: 'ban-outline' },
  none: { label: 'None', icon: 'remove-outline' },
};

const DEFAULT_ROW_WIDTH = 380;
/** how far a row must travel to act: a short pull, longer for delete */
const threshold = (a: SwipeAction, width: number) => Math.round(width * (a === 'delete' || a === 'block' ? 0.24 : 0.16));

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
  unread = false,
}: {
  config: SwipeConfig;
  onAction: (action: SwipeAction) => void;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  radius?: number;
  /** the row has unread messages: the read action reads it, otherwise it marks it unread */
  unread?: boolean;
}) {
  const { colors } = useTheme();
  const tx = useRef(new Animated.Value(0)).current;
  const rowW = useRef(DEFAULT_ROW_WIDTH);
  const cfg = useRef(config);
  cfg.current = config;
  const act = useRef(onAction);
  act.current = onAction;

  const colorOf = (a: SwipeAction) => (a === 'delete' || a === 'block' ? colors.danger : a === 'read' ? colors.success : colors.primary);
  const rightThreshold = threshold(config.right, rowW.current);
  const leftThreshold = threshold(config.left, rowW.current);
  const metaOf = (a: SwipeAction) => (a === 'read' && !unread ? { label: 'Mark as unread', icon: 'mail-unread-outline' as IconName } : SWIPE_META[a]);

  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponderCapture: (_, g) => {
          // claim early, before the list's vertical scroll takes a slightly diagonal thumb swipe
          if (Math.abs(g.dx) < 6 || Math.abs(g.dx) <= Math.abs(g.dy)) return false;
          return g.dx > 0 ? cfg.current.right !== 'none' : cfg.current.left !== 'none';
        },
        onPanResponderTerminationRequest: () => false,
        onPanResponderMove: (_, g) => {
          const isRight = g.dx > 0;
          const allowed = isRight ? cfg.current.right !== 'none' : cfg.current.left !== 'none';
          if (!allowed) return tx.setValue(0);
          // the row follows the finger one to one, all the way across
          tx.setValue(g.dx);
        },
        onPanResponderRelease: (_, g) => {
          const isRight = g.dx > 0;
          const action = isRight ? cfg.current.right : cfg.current.left;
          const flick = Math.abs(g.dx) > 24 && Math.abs(g.vx) > (action === 'delete' ? 0.8 : 0.3) && g.vx * g.dx > 0;
          const fired = action !== 'none' && (Math.abs(g.dx) >= threshold(action, rowW.current) || flick);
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
    .map((a) => ({ name: a, label: metaOf(a).label }));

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
              <Ionicons name={metaOf(rightAct).icon} size={24} color={onColor(colorOf(rightAct))} />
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
              <Ionicons name={metaOf(leftAct).icon} size={24} color={onColor(colorOf(leftAct))} />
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
