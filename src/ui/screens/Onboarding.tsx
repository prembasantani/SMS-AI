import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { native, smsAvailable } from '../../db/native';
import { loadDemoData, syncNow } from '../../db/sync';
import { useApp } from '../appContext';
import { Button, Ionicons, type IconName } from '../components';
import { errorText, info } from '../dialogs';
import { useTheme } from '../theme';

export function RestrictedHelp() {
  const { colors } = useTheme();
  const steps = [
    'Open the phone’s Settings, then Apps, then Khata.',
    'Tap the ⋮ menu at the top right and choose “Allow restricted settings”. Confirm with your PIN or fingerprint.',
    'Come back to Khata and tap “Allow SMS access” again.',
  ];
  return (
    <View style={{ paddingHorizontal: 20, paddingBottom: 12 }} testID="restricted-help">
      <Text style={{ color: colors.text, marginBottom: 10, lineHeight: 20 }}>
        Android 13 and later block SMS permissions for apps installed from a file. If the switch is greyed out or nothing happens:
      </Text>
      {steps.map((s, i) => (
        <View key={i} style={{ flexDirection: 'row', marginBottom: 8 }}>
          <Text style={{ color: colors.primary, fontWeight: '800', width: 22 }}>{i + 1}.</Text>
          <Text style={{ color: colors.text, flex: 1, lineHeight: 20 }}>{s}</Text>
        </View>
      ))}
      <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 4 }}>
        The menu appears only after you have tried to grant the permission once.
      </Text>
    </View>
  );
}

function Step({ n, icon, title, body, done, children }: { n: number; icon: IconName; title: string; body: string; done?: boolean; children?: React.ReactNode }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.step, { backgroundColor: colors.surface, borderColor: done ? colors.success : colors.border }]} testID={`onboarding-step-${n}`}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <View style={[styles.stepIcon, { backgroundColor: done ? colors.success : colors.primarySoft }]}>
          <Ionicons name={done ? 'checkmark' : icon} size={20} color={done ? '#fff' : colors.primary} />
        </View>
        <Text style={{ color: colors.text, fontWeight: '700', fontSize: 16, marginLeft: 12, flex: 1 }}>{title}</Text>
      </View>
      <Text style={{ color: colors.textMuted, marginTop: 8, lineHeight: 20 }}>{body}</Text>
      {children ? <View style={{ marginTop: 12 }}>{children}</View> : null}
    </View>
  );
}

export function OnboardingScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { finishOnboarding } = useApp();
  const available = smsAvailable();
  const [perms, setPerms] = useState(false);
  const [isDefault, setIsDefault] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!available) return;
    void native.hasPermissions().then(setPerms);
    void native.isDefaultSmsApp().then(setIsDefault);
  }, [available]);

  const askPerms = async () => {
    const ok = await native.requestPermissions();
    setPerms(ok);
    if (!ok) setShowHelp(true);
  };

  const askDefault = async () => {
    const ok = await native.requestDefaultSmsApp();
    setIsDefault(ok || (await native.isDefaultSmsApp()));
  };

  const start = () => {
    finishOnboarding();
    void syncNow();
  };

  const sample = async () => {
    setLoading(true);
    try {
      finishOnboarding();
      await loadDemoData();
    } catch (e) {
      info('Could not load sample data', errorText(e));
    } finally {
      setLoading(false);
    }
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{ paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24, paddingHorizontal: 16 }}
      testID="screen-onboarding"
    >
      <View style={{ alignItems: 'center', marginBottom: 24 }}>
        <View style={[styles.logo, { backgroundColor: colors.primary }]}>
          <Ionicons name="book" size={36} color={colors.onPrimary} />
        </View>
        <Text style={{ color: colors.text, fontSize: 28, fontWeight: '800', marginTop: 12 }} accessibilityRole="header">Khata</Text>
        <Text style={{ color: colors.textMuted, textAlign: 'center', marginTop: 6, lineHeight: 20 }}>
          Your SMS, sorted. Bank messages become statements, bills become reminders. Everything stays on this phone.
        </Text>
      </View>

      {available ? (
        <>
          <Step n={1} icon="key-outline" title="Allow SMS access" body="Khata reads your messages on the phone to sort them and find transactions. It has no internet access." done={perms}>
            {!perms ? <Button title="Allow SMS access" icon="key-outline" onPress={() => void askPerms()} testID="onboarding-permissions" /> : null}
            <Button title="Permission greyed out?" variant="text" onPress={() => setShowHelp((v) => !v)} testID="onboarding-help-toggle" />
            {showHelp ? <RestrictedHelp /> : null}
          </Step>
          <Step n={2} icon="chatbox-ellipses-outline" title="Make Khata your SMS app" body="Needed to receive, send and delete messages. You can switch back any time in Settings." done={isDefault}>
            {!isDefault ? <Button title="Set as default SMS app" variant="outline" icon="swap-horizontal" onPress={() => void askDefault()} testID="onboarding-default" /> : null}
            <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 8 }}>
              Turn off RCS chat in Google Messages first; RCS chats are not available to other apps.
            </Text>
          </Step>
          <Button title={perms ? 'Start' : 'Skip for now'} icon="arrow-forward" onPress={start} style={{ marginTop: 8 }} testID="onboarding-start" />
          <Button title="Try with sample data" variant="text" onPress={() => void sample()} busy={loading} style={{ marginTop: 8 }} testID="onboarding-sample" />
        </>
      ) : (
        <>
          <Step
            n={1}
            icon="logo-android"
            title="SMS features need the Android app"
            body="Reading, sending and deleting SMS, being the default SMS app and notifications work only in the Android build. You can explore everything else with about 2,000 sample messages."
          />
          <Button title="Load sample data" icon="flask-outline" onPress={() => void sample()} busy={loading} style={{ marginTop: 8 }} testID="onboarding-sample" />
          <Button title="Continue without data" variant="text" onPress={finishOnboarding} style={{ marginTop: 8 }} testID="onboarding-start" />
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  logo: { width: 72, height: 72, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  step: { borderRadius: 12, borderWidth: 1, padding: 16, marginBottom: 12 },
  stepIcon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
});
