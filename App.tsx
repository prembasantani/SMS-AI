import { createNavigationContainerRef, DarkTheme, DefaultTheme, NavigationContainer, type Theme } from '@react-navigation/native';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AppState, Platform, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { openDb } from './src/db/database';
import { native, smsAvailable } from './src/db/native';
import { findThreadKey, getSetting, messageCount, pushBlockedToNative, setSetting } from './src/db/repo';
import { importMessages, loadDemoData, syncNow } from './src/db/sync';
import { AppContext } from './src/ui/appContext';
import { APP_NAME, BRAND } from './src/ui/brand/logo';
import { Splash } from './src/ui/brand/Splash';
import type { RootStackParamList } from './src/ui/navTypes';
import { RootNavigator } from './src/ui/navigation';
import { PermissionGate } from './src/ui/screens/Gate';
import { SETTING_ACCENT, SETTING_MODE, SETTING_THEME, ThemeProvider, useTheme, type ThemeInit, type ThemePref } from './src/ui/theme';
import { DEFAULT_THEME, FONT_FILES } from './src/ui/themes';

// Keep the system splash up until the database, settings and fonts are ready; the JS splash then takes over.
if (Platform.OS !== 'web') void SplashScreen.preventAutoHideAsync().catch(() => undefined);

const navRef = createNavigationContainerRef<RootStackParamList>();

/** Opens what another app or our notification asked for ("send SMS to", notification tap). */
async function openLaunchTarget(): Promise<void> {
  const target = native.consumeLaunchTarget();
  if (!target) return;
  const address = target.addresses[0] ?? null;
  const key = await findThreadKey(target.threadId, address);
  const go = () => {
    // Anchor notifications and external links onto Home (Messages) so Back always returns Home first.
    if (key && !target.body) {
      navRef.reset({
        index: 1,
        routes: [
          { name: 'Tabs', params: { screen: 'Messages' } },
          { name: 'Thread', params: { key, address: address ?? undefined } },
        ],
      });
    } else {
      navRef.reset({
        index: 1,
        routes: [
          { name: 'Tabs', params: { screen: 'Messages' } },
          { name: 'Compose', params: { address: address ?? undefined, body: target.body ?? undefined } },
        ],
      });
    }
  };
  if (navRef.isReady()) go();
  else setTimeout(go, 500);
}

interface Boot {
  theme: ThemeInit;
  /** SMS permission is there and the default-app question was asked before: no gate needed */
  ready: boolean;
}

function asMode(v: string | null): ThemePref {
  return v === 'light' || v === 'dark' || v === 'system' ? v : 'light';
}

async function boot(): Promise<Boot> {
  await openDb();
  const [mode, legacyMode, themeId, accent] = await Promise.all([getSetting(SETTING_MODE), getSetting('theme'), getSetting(SETTING_THEME), getSetting(SETTING_ACCENT)]);
  // Browser builds have no SMS module: start straight away with the sample data.
  if (Platform.OS === 'web' && (await getSetting('onboarded')) !== '1') {
    await setSetting('onboarded', '1');
    if ((await messageCount()) === 0) void loadDemoData().catch((e) => console.warn('[smsai] demo load failed', e));
  }
  // Browser test hook (?e2e): lets the screenshot pass add a short two-way chat to the sample data.
  if (Platform.OS === 'web' && typeof location !== 'undefined' && location.search.includes('e2e')) {
    (globalThis as { __smsaiImport?: typeof importMessages }).__smsaiImport = importMessages;
  }
  let ready = true;
  if (smsAvailable()) {
    const [perms, asked] = await Promise.all([native.hasPermissions(), getSetting('ui.defaultAsked')]);
    ready = perms && asked === '1';
  }
  return { theme: { mode: asMode(mode ?? legacyMode), themeId: themeId ?? DEFAULT_THEME, accent }, ready };
}

function Shell() {
  const { colors, dark } = useTheme();

  // keep the index fresh: on start, on resume and whenever the native side stores a new SMS
  useEffect(() => {
    if (!smsAvailable()) return;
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
  }, []);

  const navTheme: Theme = useMemo(() => {
    const base = dark ? DarkTheme : DefaultTheme;
    return {
      ...base,
      colors: { ...base.colors, primary: colors.primary, background: colors.bg, card: colors.header, text: colors.text, border: colors.border, notification: colors.danger },
    };
  }, [dark, colors]);

  return (
    <NavigationContainer
      ref={navRef}
      theme={navTheme}
      documentTitle={{ formatter: (o, r) => (o?.title ? `${o.title} · ${APP_NAME}` : r?.name ? `${r.name} · ${APP_NAME}` : APP_NAME) }}
    >
      <RootNavigator />
    </NavigationContainer>
  );
}

function Main({ initialReady }: { initialReady: boolean }) {
  const { dark, colors } = useTheme();
  const [splash, setSplash] = useState(true);
  const [gatePassed, setGatePassed] = useState(initialReady);
  const ctx = useMemo(() => ({ finishOnboarding: () => setGatePassed(true) }), []);

  const hideSystemSplash = useCallback(() => {
    if (Platform.OS === 'web') return;
    // one frame later, so the JS splash is painted before the system one goes
    requestAnimationFrame(() => {
      try {
        SplashScreen.hide();
      } catch {
        // already hidden
      }
    });
  }, []);

  return (
    <AppContext.Provider value={ctx}>
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        {gatePassed ? <Shell /> : !splash ? <PermissionGate onDone={() => setGatePassed(true)} /> : null}
        {splash ? <Splash ready onLayout={hideSystemSplash} onDone={() => setSplash(false)} /> : null}
      </View>
      <StatusBar style={splash ? 'light' : dark ? 'light' : 'dark'} />
    </AppContext.Provider>
  );
}

export default function App() {
  const [state, setState] = useState<Boot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fontsLoaded, fontError] = useFonts(FONT_FILES);

  useEffect(() => {
    boot().then(setState, (e) => {
      console.error('[smsai] start failed', e);
      setError(e instanceof Error ? e.message : String(e));
    });
  }, []);

  useEffect(() => {
    if (error && Platform.OS !== 'web') SplashScreen.hide();
  }, [error]);

  if (error) {
    return (
      <View style={styles.center} testID="boot-error">
        <Text style={styles.errorTitle}>{APP_NAME} could not open its database</Text>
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
  // the system splash is still showing (the web shows the same colour)
  if (!state || (!fontsLoaded && !fontError)) return <View style={{ flex: 1, backgroundColor: BRAND.splashBg }} testID="boot-loading" />;
  return (
    <SafeAreaProvider>
      <ThemeProvider initial={state.theme}>
        <Main initialReady={state.ready} />
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: '#F3F5F2' },
  errorTitle: { fontSize: 18, fontWeight: '700', color: '#13201A', textAlign: 'center' },
  errorBody: { fontSize: 14, color: '#5A6A63', textAlign: 'center', marginTop: 12, lineHeight: 20 },
});
