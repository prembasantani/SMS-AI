import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import React from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useLive } from '../db/events';
import { needsReviewCount, upcomingReminderCount } from '../db/repo';
import { Ionicons } from './components';
import type { RootStackParamList, TabParamList } from './navTypes';
import { BlockedScreen } from './screens/Blocked';
import { BudgetsScreen } from './screens/Budgets';
import { CashScreen } from './screens/Cash';
import { ComposeScreen } from './screens/Compose';
import { MessagesScreen } from './screens/Messages';
import { MoneyScreen } from './screens/Money';
import { CategoryScreen, NeedsReviewScreen, StatementScreen } from './screens/MoneyDetail';
import { OnboardingScreen } from './screens/Onboarding';
import { RemindersScreen } from './screens/Reminders';
import { SearchScreen } from './screens/Search';
import { SettingsScreen } from './screens/Settings';
import { ThreadScreen } from './screens/Thread';
import { useTheme } from './theme';

const Stack = createNativeStackNavigator<RootStackParamList>();
const Tab = createBottomTabNavigator<TabParamList>();

function Tabs() {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { data: reminders } = useLive(upcomingReminderCount, [], ['reminders']);
  const { data: review } = useLive(needsReviewCount, [], ['money']);
  return (
    <Tab.Navigator
      backBehavior="firstRoute"
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textMuted,
        // The default 48px bar squeezes the label to 10px and clips it; 64px fits icon + label, plus the system inset.
        tabBarStyle: { backgroundColor: colors.surface, borderTopColor: colors.border, height: 64 + insets.bottom, paddingBottom: insets.bottom },
        tabBarHideOnKeyboard: true,
        tabBarLabelStyle: { fontSize: 12, lineHeight: 16, fontWeight: '600' },
        tabBarBadgeStyle: { backgroundColor: colors.danger, color: '#fff', fontSize: 10 },
      }}
    >
      <Tab.Screen
        name="Messages"
        component={MessagesScreen}
        options={{
          tabBarIcon: ({ color, size, focused }) => <Ionicons name={focused ? 'chatbubbles' : 'chatbubbles-outline'} color={color} size={size} />,
          tabBarButtonTestID: 'tabbar-messages',
          tabBarAccessibilityLabel: 'Messages',
        }}
      />
      <Tab.Screen
        name="Money"
        component={MoneyScreen}
        options={{
          tabBarIcon: ({ color, size, focused }) => <Ionicons name={focused ? 'wallet' : 'wallet-outline'} color={color} size={size} />,
          tabBarBadge: review ? review : undefined,
          tabBarButtonTestID: 'tabbar-money',
          tabBarAccessibilityLabel: review ? `Money, ${review} need review` : 'Money',
        }}
      />
      <Tab.Screen
        name="Reminders"
        component={RemindersScreen}
        options={{
          tabBarIcon: ({ color, size, focused }) => <Ionicons name={focused ? 'notifications' : 'notifications-outline'} color={color} size={size} />,
          tabBarBadge: reminders ? reminders : undefined,
          tabBarButtonTestID: 'tabbar-reminders',
          tabBarAccessibilityLabel: reminders ? `Reminders, ${reminders} upcoming` : 'Reminders',
        }}
      />
      <Tab.Screen
        name="Budgets"
        component={BudgetsScreen}
        options={{
          tabBarIcon: ({ color, size, focused }) => <Ionicons name={focused ? 'pie-chart' : 'pie-chart-outline'} color={color} size={size} />,
          tabBarButtonTestID: 'tabbar-budgets',
          tabBarAccessibilityLabel: 'Budgets',
        }}
      />
    </Tab.Navigator>
  );
}

export function RootNavigator({ onboarded }: { onboarded: boolean }) {
  const { colors } = useTheme();
  return (
    <Stack.Navigator
      screenOptions={{
        headerStyle: { backgroundColor: colors.surface },
        headerTintColor: colors.text,
        headerTitleStyle: { fontWeight: '600' },
        contentStyle: { backgroundColor: colors.bg },
        headerBackButtonDisplayMode: 'minimal',
      }}
    >
      {onboarded ? (
        <>
          <Stack.Screen name="Tabs" component={Tabs} options={{ headerShown: false }} />
          <Stack.Screen name="Thread" component={ThreadScreen} options={{ title: '' }} />
          <Stack.Screen name="Compose" component={ComposeScreen} options={{ title: 'New message' }} />
          <Stack.Screen name="Search" component={SearchScreen} options={{ headerShown: false }} />
          <Stack.Screen name="Statement" component={StatementScreen} options={{ title: 'Statement' }} />
          <Stack.Screen name="Category" component={CategoryScreen} options={{ title: '' }} />
          <Stack.Screen name="NeedsReview" component={NeedsReviewScreen} options={{ title: 'Needs review' }} />
          <Stack.Screen name="Cash" component={CashScreen} options={{ title: 'Cash entry' }} />
          <Stack.Screen name="Settings" component={SettingsScreen} options={{ title: 'Settings' }} />
          <Stack.Screen name="Blocked" component={BlockedScreen} options={{ title: 'Blocked senders' }} />
        </>
      ) : (
        <Stack.Screen name="Onboarding" component={OnboardingScreen} options={{ headerShown: false }} />
      )}
    </Stack.Navigator>
  );
}
