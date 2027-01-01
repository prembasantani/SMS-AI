import { useFocusEffect } from '@react-navigation/native';
import React, { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { exportBackup, importBackup, pickBackupFile } from '../../db/backup';
import { WrongPassphraseError } from '../../db/backupCrypto';
import { useLive } from '../../db/events';
import { native, smsAvailable } from '../../db/native';
import { hasDemoData, listBlocked, listOverrides, messageCount, removeOverride } from '../../db/repo';
import { loadDemoData, rebuildFromSms, removeDemoData, syncNow, useSyncState } from '../../db/sync';
import { Button, categoryOf, Ionicons, SectionTitle, Sheet, type IconName } from '../components';
import { confirm, errorText, info, toast } from '../dialogs';
import type { RootProps } from '../navTypes';
import { useTheme, type ThemePref } from '../theme';
import { RestrictedHelp } from './Onboarding';

function Row(props: { icon: IconName; title: string; sub?: string; onPress?: () => void; right?: React.ReactNode; testID?: string; danger?: boolean }) {
  const { colors } = useTheme();
  const body = (
    <>
      <Ionicons name={props.icon} size={22} color={props.danger ? colors.danger : colors.textMuted} style={{ width: 36 }} />
      <View style={{ flex: 1 }}>
        <Text style={{ color: props.danger ? colors.danger : colors.text, fontSize: 15 }}>{props.title}</Text>
        {props.sub ? <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 2 }}>{props.sub}</Text> : null}
      </View>
      {props.right}
    </>
  );
  if (!props.onPress) return <View style={[styles.row, { backgroundColor: colors.surface, borderBottomColor: colors.border }]} testID={props.testID}>{body}</View>;
  return (
    <Pressable
      onPress={props.onPress}
      accessibilityRole="button"
      accessibilityLabel={props.sub ? `${props.title}. ${props.sub}` : props.title}
      testID={props.testID}
      style={({ pressed }) => [styles.row, { backgroundColor: pressed ? colors.surfaceAlt : colors.surface, borderBottomColor: colors.border }]}
    >
      {body}
    </Pressable>
  );
}

type PassMode = { kind: 'export' } | { kind: 'import'; text: string };

export function SettingsScreen({ navigation }: RootProps<'Settings'>) {
  const { colors, pref, setPref } = useTheme();
  const sync = useSyncState();
  const available = smsAvailable();
  const [isDefault, setIsDefault] = useState<boolean | null>(null);
  const [hasPerms, setHasPerms] = useState<boolean | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [pass, setPass] = useState<PassMode | null>(null);
  const [p1, setP1] = useState('');
  const [p2, setP2] = useState('');
  const [busy, setBusy] = useState<number | null>(null);

  const { data: blocked } = useLive(listBlocked, [], ['blocked']);
  const { data: demo } = useLive(hasDemoData, [], ['messages', 'sync']);
  const { data: count } = useLive(messageCount, [], ['messages']);
  const { data: overrides } = useLive(listOverrides, [], ['money']);

  const refreshStatus = useCallback(() => {
    if (!available) return;
    void native.isDefaultSmsApp().then(setIsDefault);
    void native.hasPermissions().then(setHasPerms);
  }, [available]);
  useFocusEffect(refreshStatus);

  const syncing = sync.phase !== 'idle';

  const runPass = async () => {
    if (!pass) return;
    if (pass.kind === 'export') {
      if (p1.length < 8) return info('Passphrase too short', 'Use at least 8 characters.');
      if (p1 !== p2) return info('Passphrases differ', 'Type the same passphrase twice.');
    }
    setBusy(0);
    try {
      if (pass.kind === 'export') {
        await exportBackup(p1, (f) => setBusy(f));
        toast('Backup ready');
      } else {
        await importBackup(pass.text, p1, (f) => setBusy(f));
        toast('Backup restored');
      }
      setPass(null);
      setP1('');
      setP2('');
    } catch (e) {
      info(pass.kind === 'export' ? 'Backup failed' : 'Restore failed', e instanceof WrongPassphraseError ? 'Wrong passphrase, or the file is damaged.' : errorText(e));
    } finally {
      setBusy(null);
    }
  };

  const overrideList = Object.entries(overrides ?? {});

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={{ paddingBottom: 40 }} testID="screen-settings">
      <SectionTitle>Appearance</SectionTitle>
      <View style={[styles.segment, { borderColor: colors.border, backgroundColor: colors.surface }]} accessibilityRole="radiogroup">
        {(['light', 'dark', 'system'] as ThemePref[]).map((p) => (
          <Pressable
            key={p}
            onPress={() => setPref(p)}
            accessibilityRole="radio"
            accessibilityState={{ selected: pref === p }}
            accessibilityLabel={`Theme ${p}`}
            testID={`theme-${p}`}
            style={[styles.segBtn, pref === p && { backgroundColor: colors.primary }]}
          >
            <Text style={{ color: pref === p ? colors.onPrimary : colors.text, fontWeight: '600', textTransform: 'capitalize' }}>{p}</Text>
          </Pressable>
        ))}
      </View>

      <SectionTitle>SMS app</SectionTitle>
      {available ? (
        <>
          <Row
            icon="chatbox-ellipses-outline"
            title="Default SMS app"
            sub={isDefault == null ? 'Checking…' : isDefault ? 'Khata is your default SMS app' : 'Not default: Khata cannot delete messages or receive them first'}
            testID="settings-default-app"
            right={
              isDefault === false ? (
                <Button
                  title="Set"
                  onPress={async () => {
                    const ok = await native.requestDefaultSmsApp();
                    // the role prompt stops appearing after being refused twice; open system settings then
                    if (!ok && !(await native.isDefaultSmsApp())) await native.openDefaultAppsSettings();
                    refreshStatus();
                  }}
                  style={{ minHeight: 40 }}
                  testID="settings-set-default"
                />
              ) : (
                <Ionicons name="checkmark-circle" size={22} color={colors.success} />
              )
            }
          />
          <Row
            icon="key-outline"
            title="Permissions"
            sub={hasPerms == null ? 'Checking…' : hasPerms ? 'SMS, contacts and notifications allowed' : 'Some permissions are missing'}
            testID="settings-permissions"
            right={
              hasPerms === false ? (
                <Button title="Allow" onPress={async () => { await native.requestPermissions(); refreshStatus(); void syncNow(); }} style={{ minHeight: 40 }} testID="settings-allow" />
              ) : null
            }
          />
          <Row icon="help-circle-outline" title="Permission greyed out?" sub="Allow restricted settings for sideloaded apps" onPress={() => setHelpOpen(true)} testID="settings-restricted-help" />
        </>
      ) : (
        <Row icon="logo-android" title="Android only" sub="Reading, sending and deleting SMS, the default SMS app and notifications need the Android app. This build shows sample data." testID="settings-android-only" />
      )}
      <Row icon="ban-outline" title="Blocked senders" sub={`${blocked?.length ?? 0} blocked`} onPress={() => navigation.navigate('Blocked')} testID="settings-blocked" />

      <SectionTitle>Data</SectionTitle>
      <Row icon="albums-outline" title="Messages indexed" sub={`${(count ?? 0).toLocaleString()}${syncing ? ' · syncing…' : ''}`} testID="settings-count" />
      {available ? (
        <>
          <Row icon="sync-outline" title="Check for new messages" onPress={() => void syncNow()} testID="settings-sync" />
          <Row
            icon="construct-outline"
            title="Rebuild from SMS"
            sub="Re-reads every message. Your categories, assignments, cash entries and budgets are kept."
            testID="settings-rebuild"
            onPress={async () => {
              if (await confirm('Rebuild from SMS?', 'The index is rebuilt from the phone’s SMS store. Your own edits are kept. This can take a few minutes.', 'Rebuild')) {
                void rebuildFromSms().catch((e) => info('Rebuild failed', errorText(e)));
              }
            }}
          />
        </>
      ) : null}
      {demo ? (
        <Row
          icon="flask-outline"
          title="Remove sample data"
          danger
          testID="settings-remove-demo"
          onPress={async () => {
            if (await confirm('Remove sample data?', 'Sample messages, accounts and reminders are removed.', 'Remove', true)) await removeDemoData();
          }}
        />
      ) : (
        <Row icon="flask-outline" title="Load sample data" sub="About 2,000 example Indian SMS, kept separate and removable" onPress={() => void loadDemoData().catch((e) => info('Could not load', errorText(e)))} testID="settings-load-demo" />
      )}

      <SectionTitle>Backup</SectionTitle>
      <Row
        icon="cloud-upload-outline"
        title="Export encrypted backup"
        sub="Your edits, cash entries, budgets and blocked list, locked with a passphrase. Save it to Drive or Files from the share sheet."
        onPress={() => setPass({ kind: 'export' })}
        testID="settings-export"
      />
      <Row
        icon="cloud-download-outline"
        title="Restore from backup"
        sub="Pick a .khata file"
        testID="settings-import"
        onPress={async () => {
          try {
            const text = await pickBackupFile();
            if (text) setPass({ kind: 'import', text });
          } catch (e) {
            info('Could not open file', errorText(e));
          }
        }}
      />

      {overrideList.length ? (
        <>
          <SectionTitle>Learned categories</SectionTitle>
          {overrideList.map(([cp, cat]) => (
            <Row
              key={cp}
              icon={categoryOf(cat).icon as IconName}
              title={cp}
              sub={`Always ${categoryOf(cat).name}`}
              testID={`override-${cp}`}
              right={
                <Pressable onPress={() => void removeOverride(cp)} accessibilityRole="button" accessibilityLabel={`Forget category for ${cp}`} style={styles.forget}>
                  <Text style={{ color: colors.primary, fontWeight: '700' }}>Forget</Text>
                </Pressable>
              }
            />
          ))}
        </>
      ) : null}

      <SectionTitle>About</SectionTitle>
      <Row icon="information-circle-outline" title="Khata" sub="Offline SMS and expense tracker. Nothing leaves your phone." />

      <Sheet visible={helpOpen} onClose={() => setHelpOpen(false)} title="Allow restricted settings">
        <RestrictedHelp />
      </Sheet>

      <Sheet visible={!!pass} onClose={() => busy == null && setPass(null)} title={pass?.kind === 'export' ? 'Encrypt backup' : 'Unlock backup'} testID="passphrase-sheet">
        <View style={{ paddingHorizontal: 20, paddingBottom: 12 }}>
          <Text style={{ color: colors.textMuted, marginBottom: 12 }}>
            {pass?.kind === 'export'
              ? 'Choose a passphrase of at least 8 characters. Without it the backup cannot be opened; Khata cannot recover it.'
              : 'Enter the passphrase used when the backup was made. Your current edits, budgets and cash entries will be replaced.'}
          </Text>
          <TextInput
            value={p1}
            onChangeText={setP1}
            secureTextEntry
            autoCapitalize="none"
            placeholder="Passphrase"
            placeholderTextColor={colors.textMuted}
            style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.surfaceAlt }]}
            accessibilityLabel="Passphrase"
            testID="passphrase-1"
          />
          {pass?.kind === 'export' ? (
            <TextInput
              value={p2}
              onChangeText={setP2}
              secureTextEntry
              autoCapitalize="none"
              placeholder="Repeat passphrase"
              placeholderTextColor={colors.textMuted}
              style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.surfaceAlt, marginTop: 10 }]}
              accessibilityLabel="Repeat passphrase"
              testID="passphrase-2"
            />
          ) : null}
          <Button
            title={busy != null ? `Working… ${Math.round(busy * 100)}%` : pass?.kind === 'export' ? 'Encrypt and share' : 'Restore'}
            icon={pass?.kind === 'export' ? 'lock-closed-outline' : 'lock-open-outline'}
            busy={busy != null}
            disabled={!p1}
            onPress={() => void runPass()}
            style={{ marginTop: 16 }}
            testID="passphrase-go"
          />
        </View>
      </Sheet>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12, minHeight: 56, borderBottomWidth: StyleSheet.hairlineWidth },
  segment: { flexDirection: 'row', marginHorizontal: 16, borderWidth: 1, borderRadius: 24, overflow: 'hidden' },
  segBtn: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 14, minHeight: 48, fontSize: 15 },
  forget: { minHeight: 44, minWidth: 60, alignItems: 'flex-end', justifyContent: 'center' },
});
