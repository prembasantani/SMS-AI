/**
 * Start-up permission flow, right after the splash (Android app only; the web build runs the demo).
 *
 * 1. requestRuntimePermissions() shows the system dialogs by itself.
 * 2. Without SMS the app stops on "SMS AI needs SMS access": Open settings / Try again. It re-checks when
 *    the user comes back from Settings.
 * 3. On the first run, it asks for the default SMS role. If Android's restricted settings block it, a short
 *    guide explains how to allow it, with "Skip for now": reading SMS works without the role.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { native, smsAvailable } from '../../db/native';
import { getSetting, setSetting } from '../../db/repo';
import { APP_NAME } from '../brand/logo';
import { Mark } from '../brand/Logo';
import { Button, Ionicons, type IconName } from '../components';
import { openAppDetails, requestDefaultSmsAppDetailed, requestRuntimePermissions, restrictedSettingsState, type RestrictedSettingsState } from '../data';
import { EnterView } from '../motion';
import { useTheme } from '../theme';

const ASKED_DEFAULT = 'ui.defaultAsked';

type GateState =
  | { kind: 'checking' }
  | { kind: 'sms'; restricted: RestrictedSettingsState; blocked: boolean; tries: number }
  | { kind: 'restricted'; stillBlocked: boolean }
  | { kind: 'done' };

/** Numbered steps, shared with Settings. */
export function Steps({ steps, testID }: { steps: Array<{ text: string; action?: React.ReactNode }>; testID?: string }) {
  const { colors, fonts } = useTheme();
  return (
    <View testID={testID}>
      {steps.map((s, i) => (
        <EnterView key={i} index={i} style={styles.step}>
          <View style={[styles.stepNum, { backgroundColor: colors.primarySoft }]}>
            <Text style={[fonts.mono, { color: colors.primary, fontSize: 13 }]}>{i + 1}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ color: colors.text, fontSize: 15, lineHeight: 21 }}>{s.text}</Text>
            {s.action ? <View style={{ marginTop: 10, alignItems: 'flex-start' }}>{s.action}</View> : null}
          </View>
        </EnterView>
      ))}
    </View>
  );
}

/** Steps for Android 13+ restricted settings (sideloaded apps). */
export function RestrictedSteps({ retryLabel = 'Retry' }: { retryLabel?: string }) {
  return (
    <Steps
      testID="restricted-help"
      steps={[
        { text: 'Open App info for Pawket.', action: <Button title="Open App info" icon="open-outline" compact variant="tonal" onPress={() => void openAppDetails()} testID="restricted-open-app-info" /> },
        { text: 'Tap ⋮ at the top right, then “Allow restricted settings”. Confirm with your PIN or fingerprint.' },
        { text: `Come back here and tap ${retryLabel}.` },
      ]}
    />
  );
}

function GateScreen({ icon, title, body, children, testID }: { icon: IconName; title: string; body: string; children: React.ReactNode; testID: string }) {
  const { colors, fonts, radii } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{ paddingTop: insets.top + 36, paddingBottom: insets.bottom + 24, paddingHorizontal: 22, flexGrow: 1 }}
      testID={testID}
    >
      <EnterView>
        <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 28 }}>
          <View style={{ width: 40, height: 40, borderRadius: Math.min(radii.button, 12), backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' }}>
            <Mark size={36} bubble={colors.onAccent} glyph={colors.accent} ring={colors.accent} />
          </View>
          <Text style={[fonts.display, { color: colors.text, fontSize: 20, marginLeft: 10 }]}>{APP_NAME}</Text>
        </View>
        <View style={[styles.icon, { backgroundColor: colors.primarySoft, borderRadius: radii.card }]}>
          <Ionicons name={icon} size={30} color={colors.primary} />
        </View>
        <Text style={[fonts.heading, { color: colors.text, fontSize: 26, marginTop: 18, lineHeight: 32 }]} accessibilityRole="header">
          {title}
        </Text>
        <Text style={{ color: colors.textMuted, fontSize: 15, lineHeight: 22, marginTop: 10 }}>{body}</Text>
      </EnterView>
      <View style={{ marginTop: 22, flex: 1 }}>{children}</View>
    </ScrollView>
  );
}

export function PermissionGate({ onDone }: { onDone: () => void }) {
  const { colors } = useTheme();
  const [state, setState] = useState<GateState>({ kind: 'checking' });
  const running = useRef(false);

  const finish = useCallback(() => {
    setState({ kind: 'done' });
    void setSetting('onboarded', '1');
    onDone();
  }, [onDone]);

  const askDefaultOnce = useCallback(async () => {
    if ((await getSetting(ASKED_DEFAULT)) === '1' || (await native.isDefaultSmsApp())) return finish();
    await setSetting(ASKED_DEFAULT, '1');
    const r = await requestDefaultSmsAppDetailed();
    if (r === 'restricted') setState({ kind: 'restricted', stillBlocked: false });
    else finish();
  }, [finish]);

  const run = useCallback(
    async (tries = 0) => {
      if (running.current) return;
      running.current = true;
      try {
        if (!smsAvailable()) return finish();
        const perms = await requestRuntimePermissions();
        if (perms.sms !== 'granted') {
          setState({ kind: 'sms', restricted: await restrictedSettingsState(), blocked: perms.sms === 'blocked', tries });
          return;
        }
        await askDefaultOnce();
      } finally {
        running.current = false;
      }
    },
    [finish, askDefaultOnce],
  );

  useEffect(() => {
    void run();
  }, [run]);

  // coming back from Settings: continue as soon as SMS is allowed
  useEffect(() => {
    if (state.kind !== 'sms') return;
    const sub = AppState.addEventListener('change', (s) => {
      if (s !== 'active') return;
      void native.hasPermissions().then((ok) => {
        if (ok) void run(state.tries);
        else void restrictedSettingsState().then((r) => setState((cur) => (cur.kind === 'sms' ? { ...cur, restricted: r } : cur)));
      });
    });
    return () => sub.remove();
  }, [state, run]);

  if (state.kind === 'checking' || state.kind === 'done') return <View style={{ flex: 1, backgroundColor: colors.bg }} testID="gate-checking" />;

  if (state.kind === 'sms') {
    const restricted = state.restricted === 'restricted';
    return (
      <GateScreen
        icon="chatbubbles-outline"
        title={`${APP_NAME} needs SMS access`}
        body={`${APP_NAME} sorts your messages and reads bank SMS into a ledger, all on this phone. It cannot start without permission to read SMS.`}
        testID="gate-sms"
      >
        {restricted ? (
          <>
            <Text style={{ color: colors.text, fontSize: 15, fontWeight: '700', marginBottom: 12 }}>Android has blocked SMS for this app because it was installed from a file:</Text>
            <Steps
              testID="gate-sms-restricted"
              steps={[
                { text: 'Open App info for Pawket (button below).' },
                { text: 'Tap ⋮ at the top right, then “Allow restricted settings”. Confirm with your PIN or fingerprint.' },
                { text: 'Open Permissions > SMS and choose Allow, then come back.' },
              ]}
            />
          </>
        ) : (
          <Steps
            testID="gate-sms-steps"
            steps={[
              { text: 'Open settings (button below).' },
              { text: 'Tap Permissions > SMS and choose Allow.' },
              { text: 'Come back. Pawket continues by itself.' },
            ]}
          />
        )}
        <View style={{ flex: 1 }} />
        <Button title="Open settings" icon="settings-outline" onPress={() => void openAppDetails()} style={{ marginTop: 20 }} testID="gate-open-settings" />
        <Button title="Try again" variant="text" icon="refresh" onPress={() => void run(state.tries + 1)} style={{ marginTop: 8 }} testID="gate-try-again" />
        {state.tries > 0 && state.blocked ? (
          <Text style={{ color: colors.textMuted, fontSize: 13, textAlign: 'center', marginTop: 4 }} accessibilityLiveRegion="polite">
            Android no longer shows the permission dialog. Use Open settings.
          </Text>
        ) : null}
      </GateScreen>
    );
  }

  return (
    <GateScreen
      icon="shield-checkmark-outline"
      title="One more step to make Pawket your SMS app"
      body="Android blocked the “default SMS app” prompt. As the default app, Pawket can receive new messages first, send and delete. Reading your SMS already works."
      testID="gate-restricted"
    >
      <RestrictedSteps />
      {state.stillBlocked ? (
        <Text style={{ color: colors.warning, fontSize: 13, marginTop: 4 }} accessibilityLiveRegion="polite">
          Still blocked. Check that “Allow restricted settings” is on, then retry.
        </Text>
      ) : null}
      <View style={{ flex: 1 }} />
      <Button
        title="Retry"
        icon="refresh"
        style={{ marginTop: 20 }}
        testID="gate-retry-default"
        onPress={async () => {
          const r = await requestDefaultSmsAppDetailed();
          if (r === 'restricted') setState({ kind: 'restricted', stillBlocked: true });
          else finish();
        }}
      />
      <Button title="Skip for now" variant="text" onPress={finish} style={{ marginTop: 8 }} testID="gate-skip" />
    </GateScreen>
  );
}

const styles = StyleSheet.create({
  step: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: 16 },
  stepNum: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginRight: 12, marginTop: -2 },
  icon: { width: 60, height: 60, alignItems: 'center', justifyContent: 'center' },
});
