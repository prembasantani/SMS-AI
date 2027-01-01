import { createNavigationContainerRef, DarkTheme, DefaultTheme, NavigationContainer, type Theme } from '@react-navigation/native';
import { StatusBar } from 'expo-status-bar';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, AppState, Platform, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { openDb } from './src/db/database';
import { native, smsAvailable } from './src/db/native';
import { findThreadKey, getSetting, messageCount, pushBlockedToNative, setSetting } from './src/db/repo';
import { loadDemoData, syncNow } from './src/db/sync';
import { AppContext } from './src/ui/appContext';
import type { RootStackParamList } from './src/ui/navTypes';
import { RootNavigator } from './src/ui/navigation';
import { ThemeProvider, useTheme, type ThemePref } from './src/ui/theme';

const navRef = createNavigationContainerRef<RootStackParamList>();

/** Opens what another app or our notification asked for ("send SMS to", notification tap). */
async function openLaunchTarget(): Promise<void> {
  const target = native.consumeLaunchTarget();
  if (!target) return;
  const address = target.addresses[0] ?? null;
  const key = await findThreadKey(target.threadId, address);
  const go = () => {
    if (key && !target.body) navRef.navigate('Thread', { key, address: address ?? undefined });
    else navRef.navigate('Compose', { address: address ?? undefined, body: target.body ?? undefined });
  };
  if (navRef.isReady()) go();
  else setTimeout(go, 500);
}

interface Boot {
  theme: ThemePref;
  onboarded: boolean;
}

async function boot(): Promise<Boot> {
  await openDb();
  const theme = ((await getSetting('theme')) as ThemePref | null) ?? 'system';
  let onboarded = (await getSetting('onboarded')) === '1';
  // Browser builds have no SMS module: start straight away with the sample data.
  if (Platform.OS === 'web' && !onboarded) {
    await setSetting('onboarded', '1');
    onboarded = true;
    if ((await messageCount()) === 0) void loadDemoData().catch((e) => console.warn('[khata] demo load failed', e));
  }
  return { theme, onboarded };
}

function Shell({ initialOnboarded }: { initialOnboarded: boolean }) {
  const { colors, dark } = useTheme();
  const [onboarded, setOnboarded] = useState(initialOnboarded);

  const finishOnboarding = useCallback(() => {
    setOnboarded(true);
    void setSetting('onboarded', '1');
  }, []);

  // keep the index fresh: on start, on resume and whenever the native side stores a new SMS
  useEffect(() => {
    if (!onboarded || !smsAvailable()) return;
    void syncNow();
    void pushBlockedToNative();
    void openLaunchTarget();
    const offReceived = native.onSmsReceived(() => void syncNow());
    const offChanged = native.onMessagesChanged(() => void syncNow());
    const offLaunch = native.onLaunchTarget(() => void openLaunchTarget());
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void syncNow();
    });
    return () => {
      offReceived();
      offChanged();
      offLaunch();
      sub.remove();
    };
  }, [onboarded]);

  const navTheme: Theme = useMemo(() => {
    const base = dark ? DarkTheme : DefaultTheme;
    return {
      ...base,
      colors: { ...base.colors, primary: colors.primary, background: colors.bg, card: colors.surface, text: colors.text, border: colors.border, notification: colors.danger },
    };
  }, [dark, colors]);

  const ctx = useMemo(() => ({ finishOnboarding }), [finishOnboarding]);

  return (
    <AppContext.Provider value={ctx}>
      <NavigationContainer ref={navRef} theme={navTheme} documentTitle={{ formatter: (o, r) => (o?.title ? `${o.title} · Khata` : r?.name ? `${r.name} · Khata` : 'Khata') }}>
        <RootNavigator onboarded={onboarded} />
      </NavigationContainer>
      <StatusBar style={dark ? 'light' : 'dark'} />
    </AppContext.Provider>
  );
}

export default function App() {
  const [state, setState] = useState<Boot | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    boot().then(setState, (e) => {
      console.error('[khata] start failed', e);
      setError(e instanceof Error ? e.message : String(e));
    });
  }, []);

  if (error) {
    return (
      <View style={styles.center} testID="boot-error">
        <Text style={styles.errorTitle}>Khata could not open its database</Text>
        <Text style={styles.errorBody}>{error}</Text>
        {Platform.OS === 'web' ? (
          <Text style={styles.errorBody}>
            In a browser the database needs SharedArrayBuffer: serve the app with the headers Cross-Origin-Opener-Policy: same-origin and
            Cross-Origin-Embedder-Policy: credentialless (npx expo start --web sets them).
          </Text>
        ) : null}
      </View>
    );
  }
  if (!state) {
    return (
      <View style={styles.center} testID="boot-loading">
        <ActivityIndicator size="large" color="#0B7A5C" />
      </View>
    );
  }
  return (
    <SafeAreaProvider>
      <ThemeProvider initial={state.theme}>
        <Shell initialOnboarded={state.onboarded} />
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: '#F3F5F7' },
  errorTitle: { fontSize: 18, fontWeight: '700', color: '#15212B', textAlign: 'center' },
  errorBody: { fontSize: 14, color: '#5E6A75', textAlign: 'center', marginTop: 12, lineHeight: 20 },
});
