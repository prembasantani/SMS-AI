import { createBottomTabNavigator, type BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { useNavigation } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import React, { useEffect, useState } from 'react';
import { Animated, BackHandler, Keyboard, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useLive } from '../db/events';
import { upcomingReminderCount } from '../db/repo';
import { closeTopBackOverlay, handleHomeBack, runInboxTabBackHandler } from './backControl';
import { Ionicons, type IconName } from './components';
import { toast } from './dialogs';
import { useSpringValue } from './motion';
import type { RootStackParamList, TabParamList } from './navTypes';
import { AnalyticsScreen, AnalyticsTabScreen } from './screens/Analytics';
import { BlockedScreen } from './screens/Blocked';
import { FolderScreen } from './screens/Folder';
import { BudgetsScreen } from './screens/Budgets';
import { CashScreen } from './screens/Cash';
import { ComposeScreen } from './screens/Compose';
import { MessagesScreen } from './screens/Messages';
import { MoneyScreen } from './screens/Money';
import { ActivityScreen, CategoryScreen, NeedsReviewScreen, StatementScreen } from './screens/MoneyDetail';
import { RemindersScreen } from './screens/Reminders';
import { SearchScreen } from './screens/Search';
import { SettingsScreen } from './screens/Settings';
import { ThreadScreen } from './screens/Thread';
import { useTheme } from './theme';

const Stack = createNativeStackNavigator<RootStackParamList>();
const Tab = createBottomTabNavigator<TabParamList>();

const TAB_ICONS: Record<keyof TabParamList, [IconName, IconName]> = {
  Messages: ['chatbubbles', 'chatbubbles-outline'],
  Money: ['wallet', 'wallet-outline'],
  Analytics: ['bar-chart', 'bar-chart-outline'],
  Reminders: ['notifications', 'notifications-outline'],
  Budgets: ['pie-chart', 'pie-chart-outline'],
};

/** Bottom bar with a pill that slides to the selected tab. */
function AppTabBar({ state, descriptors, navigation }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const { colors, reduceMotion, deco, fonts } = useTheme();
  const [width, setWidth] = useState(0);
  const n = state.routes.length;
  const tabW = width / Math.max(1, n);
  const x = useSpringValue(state.index * tabW, { reduce: reduceMotion || width === 0, damping: 18, stiffness: 220 });
  const pillW = Math.min(58, Math.max(40, tabW - 12));
  return (
    <View
      style={[styles.bar, { backgroundColor: colors.tabBar, borderTopColor: colors.border, paddingBottom: insets.bottom }]}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      accessibilityRole="tablist"
    >
      {width > 0 ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.pill,
            {
              width: pillW,
              left: (tabW - pillW) / 2,
              backgroundColor: colors.primarySoft,
              borderRadius: deco.tabIndicator === 'pill' ? 16 : 10,
              transform: [{ translateX: x }],
            },
          ]}
        />
      ) : null}
      {state.routes.map((route, i) => {
        const { options } = descriptors[route.key];
        const focused = state.index === i;
        const name = route.name as keyof TabParamList;
        const badge = options.tabBarBadge;
        const onPress = () => {
          const ev = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
          if (!focused && !ev.defaultPrevented) navigation.navigate(route.name, route.params);
        };
        return (
          <Pressable
            key={route.key}
            onPress={onPress}
            onLongPress={() => navigation.emit({ type: 'tabLongPress', target: route.key })}
            accessibilityRole="tab"
            accessibilityState={{ selected: focused }}
            accessibilityLabel={options.tabBarAccessibilityLabel ?? name}
            testID={options.tabBarButtonTestID}
            style={styles.tab}
          >
            <View style={styles.iconWrap}>
              <Ionicons name={TAB_ICONS[name][focused ? 0 : 1]} size={23} color={focused ? colors.onPrimarySoft : colors.textMuted} />
              {badge != null ? (
                <View style={[styles.badge, { backgroundColor: colors.accent, borderColor: colors.tabBar }]}>
                  <Text style={{ color: colors.onAccent, fontSize: 10, fontWeight: '800' }}>{badge}</Text>
                </View>
              ) : null}
            </View>
            <Text style={[focused ? fonts.heading : null, styles.label, { color: focused ? colors.onTabBar : colors.textMuted, letterSpacing: 0 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
              {name}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function Tabs() {
  const { reduceMotion } = useTheme();
  const { data: reminders } = useLive(upcomingReminderCount, [], ['reminders']);
  return (
    <Tab.Navigator
      backBehavior="history"
      tabBar={(p) => <AppTabBar {...p} />}
      screenOptions={{ headerShown: false, tabBarHideOnKeyboard: true, animation: reduceMotion ? 'none' : 'shift' }}
    >
      <Tab.Screen name="Messages" component={MessagesScreen} options={{ tabBarButtonTestID: 'tabbar-messages', tabBarAccessibilityLabel: 'Messages' }} />
      <Tab.Screen name="Money" component={MoneyScreen} options={{ tabBarButtonTestID: 'tabbar-money', tabBarAccessibilityLabel: 'Money' }} />
      <Tab.Screen name="Analytics" component={AnalyticsTabScreen} options={{ tabBarButtonTestID: 'tabbar-analytics', tabBarAccessibilityLabel: 'Analytics' }} />
      <Tab.Screen
        name="Reminders"
        component={RemindersScreen}
        options={{
          tabBarBadge: reminders ? reminders : undefined,
          tabBarButtonTestID: 'tabbar-reminders',
          tabBarAccessibilityLabel: reminders ? `Reminders, ${reminders} upcoming` : 'Reminders',
        }}
      />
      <Tab.Screen name="Budgets" component={BudgetsScreen} options={{ tabBarButtonTestID: 'tabbar-budgets', tabBarAccessibilityLabel: 'Budgets' }} />
    </Tab.Navigator>
  );
}

/** Single global Android Back handler: keyboard -> overlays -> stack -> visited tab -> inbox tab -> double-back exit. */
function GlobalBackHandler() {
  const nav = useNavigation();
  useEffect(() => {
    if (Platform.OS !== 'android') return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (Keyboard.isVisible()) {
        Keyboard.dismiss();
        return true;
      }
      if (closeTopBackOverlay()) return true;
      if (nav.canGoBack()) {
        nav.goBack();
        return true;
      }
      const state = nav.getState();
      const top = state?.routes?.[state.index ?? 0];
      const tabState = top?.state as { routes?: Array<{ name: string }>; index?: number; history?: Array<unknown> } | undefined;
      const activeTab = tabState?.routes?.[tabState.index ?? 0]?.name ?? 'Messages';
      if (activeTab !== 'Messages') {
        // React Navigation's backBehavior="history" handles popping the visited bottom tab;
        // if no history remains, jump directly to Messages (Home).
        if ((tabState?.history?.length ?? 0) > 1) return false;
        nav.navigate('Tabs', { screen: 'Messages' });
        return true;
      }
      if (runInboxTabBackHandler()) return true;
      if (handleHomeBack(Date.now()) === 'exit') {
        BackHandler.exitApp();
      } else {
        toast('Press back again to exit');
      }
      return true;
    });
    return () => sub.remove();
  }, [nav]);
  return null;
}

export function RootNavigator() {
  const { colors, reduceMotion, fonts } = useTheme();
  return (
    <>
    <GlobalBackHandler />
    <Stack.Navigator
      screenOptions={{
        headerStyle: { backgroundColor: colors.header },
        headerTintColor: colors.onHeader,
        headerTitleStyle: { fontFamily: fonts.heading.fontFamily, fontWeight: fonts.heading.fontFamily ? 'normal' : '700' },
        headerShadowVisible: false,
        contentStyle: { backgroundColor: colors.bg },
        headerBackButtonDisplayMode: 'minimal',
        animation: reduceMotion ? 'none' : 'slide_from_right',
      }}
    >
      <Stack.Screen name="Tabs" component={Tabs} options={{ headerShown: false }} />
      <Stack.Screen name="Thread" component={ThreadScreen} options={{ title: '' }} />
      <Stack.Screen name="Compose" component={ComposeScreen} options={{ title: 'New message', animation: reduceMotion ? 'none' : 'fade_from_bottom' }} />
      <Stack.Screen name="Search" component={SearchScreen} options={{ headerShown: false, animation: reduceMotion ? 'none' : 'fade' }} />
      <Stack.Screen name="Statement" component={StatementScreen} options={{ title: 'Statement' }} />
      <Stack.Screen name="Activity" component={ActivityScreen} options={{ title: 'Activity & edit history' }} />
      <Stack.Screen name="Analytics" component={AnalyticsScreen} options={{ title: 'Spend Analytics' }} />
      <Stack.Screen name="Category" component={CategoryScreen} options={{ title: '' }} />
      <Stack.Screen name="NeedsReview" component={NeedsReviewScreen} options={{ title: 'Unassigned' }} />
      <Stack.Screen name="Cash" component={CashScreen} options={{ title: 'Cash entry', animation: reduceMotion ? 'none' : 'fade_from_bottom' }} />
      <Stack.Screen name="Settings" component={SettingsScreen} options={{ title: 'Settings' }} />
      <Stack.Screen name="Folder" component={FolderScreen} options={({ route }) => ({ title: route.params.folder === 'archived' ? 'Archived' : 'Deleted' })} />
      <Stack.Screen name="Blocked" component={BlockedScreen} options={{ title: 'Blocked senders' }} />
    </Stack.Navigator>
    </>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth },
  pill: { position: 'absolute', top: 8, height: 32 },
  tab: { flex: 1, alignItems: 'center', paddingTop: 8, paddingBottom: 8, minHeight: 64 },
  iconWrap: { height: 32, width: 58, alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', top: 0, right: 6, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center', borderWidth: 2 },
  label: { fontSize: 11, marginTop: 2 },
});
