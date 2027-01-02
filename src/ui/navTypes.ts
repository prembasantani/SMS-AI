import type { NavigatorScreenParams } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

export type TabParamList = {
  Messages: undefined;
  Money: undefined;
  Analytics: undefined;
  Reminders: undefined;
  Budgets: undefined;
};

export type RootStackParamList = {
  Tabs: NavigatorScreenParams<TabParamList> | undefined;
  Thread: { draft?: string; key: string; address?: string; name?: string; highlightMessageId?: string; searchQuery?: string; fromCompose?: boolean };
  Compose: { address?: string; body?: string } | undefined;
  Search: { threadKey?: string; threadName?: string } | undefined;
  Statement: { accountKey: string };
  Activity: { accountKey: string };
  Analytics: { accountKey?: string; granularity?: 'day' | 'week' | 'month'; monthStart?: number; showPayments?: boolean } | undefined;
  Category: { categoryId: string; monthStart: number };
  NeedsReview: undefined;
  Cash: { id?: string; accountKey?: string } | undefined;
  Settings: undefined;
  Blocked: undefined;
  Folder: { folder: 'archived' | 'deleted' };
};

export type RootProps<K extends keyof RootStackParamList> = NativeStackScreenProps<RootStackParamList, K>;

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace ReactNavigation {
    // eslint-disable-next-line @typescript-eslint/no-empty-object-type
    interface RootParamList extends RootStackParamList {}
  }
}
