import { useFocusEffect } from '@react-navigation/native';
import React, { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { exportBackup, importBackup, pickBackupFile } from '../../db/backup';
import appJson from '../../../app.json';
import { WrongPassphraseError } from '../../db/backupCrypto';
import { useLive } from '../../db/events';
import { native, smsAvailable } from '../../db/native';
import { getAccount, hasDemoData, listBlocked, listOverrides, messageCount, removeOverride, setSetting } from '../../db/repo';
import { loadDemoData, rebuildFromSms, removeDemoData, syncNow, useSyncState } from '../../db/sync';
import { accountName } from '../AccountCard';
import { APP_NAME, TAGLINE } from '../brand/logo';
import { Mark } from '../brand/Logo';
import { Button, categoryOf, Ionicons, SectionTitle, Sheet, SheetRow, useCardStyle, type IconName } from '../components';
import {
  listAccountRules,
  openAppDetails,
  removeAccountRule,
  requestDefaultSmsAppDetailed,
  restrictedSettingsState,
  shareParserReport,
  supports,
  SWIPE_KEYS,
  swipePrefs,
  type SwipeAction,
} from '../data';
import { confirm, errorText, info, toast } from '../dialogs';
import { PressableScale } from '../motion';
import type { RootProps } from '../navTypes';
import { SWIPE_META } from '../SwipeRow';
import { useTheme, type ThemePref } from '../theme';
import { buildColors, listThemes, onColor, type ThemeDef } from '../themes';
import { RestrictedSteps, Steps } from './Gate';

function Row(props: { icon: IconName; title: string; sub?: string; onPress?: () => void; right?: React.ReactNode; testID?: string; danger?: boolean }) {
  const { colors } = useTheme();
  const body = (
    <>
      <View style={[styles.rowIcon, { backgroundColor: props.danger ? colors.dangerSoft : colors.primarySoft }]}>
        <Ionicons name={props.icon} size={19} color={props.danger ? colors.danger : colors.primary} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={{ color: props.danger ? colors.danger : colors.text, fontSize: 15, fontWeight: '600' }}>{props.title}</Text>
        {props.sub ? <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 2, lineHeight: 17 }}>{props.sub}</Text> : null}
      </View>
      {props.right}
    </>
  );
  if (!props.onPress) return <View style={[styles.row, { borderBottomColor: colors.border }]} testID={props.testID}>{body}</View>;
  return (
    <Pressable
      onPress={props.onPress}
      accessibilityRole="button"
      accessibilityLabel={props.sub ? `${props.title}. ${props.sub}` : props.title}
      testID={props.testID}
      style={({ pressed }) => [styles.row, { borderBottomColor: colors.border }, pressed && { backgroundColor: colors.surfaceAlt }]}
    >
      {body}
    </Pressable>
  );
}

/** Rows grouped on one card surface. */
function Group({ children }: { children: React.ReactNode }) {
  const card = useCardStyle();
  return <View style={[styles.group, card]}>{children}</View>;
}

/** Miniature of a theme: page, header, a received and a sent bubble, in its own colours. */
function ThemePreview({ def, selected, onPress, dark }: { def: ThemeDef; selected: boolean; onPress: () => void; dark: boolean }) {
  const { colors: cur, fonts } = useTheme();
  const c = buildColors(def, dark ? 'dark' : 'light', def.accents[0]);
  const Mascot = def.deco.Mascot;
  const Ornament = def.deco.Ornament;
  return (
    <PressableScale
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      accessibilityLabel={`${def.name} theme. ${def.blurb}`}
      testID={`theme-pick-${def.id}`}
      style={[styles.preview, { borderColor: selected ? cur.primary : cur.border, borderWidth: selected ? 2 : 1 }]}
    >
      <View style={[styles.previewPage, { backgroundColor: c.bg, borderRadius: Math.min(def.radii.card, 12) }]}>
        <View style={[styles.previewHeader, { backgroundColor: c.header }]}>
          <View style={{ width: 12, height: 12, borderRadius: 3, backgroundColor: c.accent }} />
          <View style={{ width: 30, height: 5, borderRadius: 3, backgroundColor: c.text, marginLeft: 5, opacity: 0.8 }} />
        </View>
        <View style={[styles.previewIn, { backgroundColor: c.bubbleIn, borderRadius: Math.min(def.radii.bubble, 10) }]} />
        <View style={[styles.previewOut, { backgroundColor: c.bubbleOut, borderRadius: Math.min(def.radii.bubble, 10) }]} />
        {Mascot ? (
          <View style={{ position: 'absolute', right: 2, bottom: 0 }}>
            <Mascot size={34} mood="hello" colors={c} dark={dark} />
          </View>
        ) : Ornament ? (
          <View style={{ position: 'absolute', right: 6, bottom: 6 }}>
            <Ornament color={c.primary} size={16} />
          </View>
        ) : null}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 8 }}>
        <Text style={[fonts.heading, { color: cur.text, fontSize: 14, flex: 1, letterSpacing: 0 }]}>{def.name}</Text>
        {selected ? <Ionicons name="checkmark-circle" size={18} color={cur.primary} /> : null}
      </View>
      <Text style={{ color: cur.textMuted, fontSize: 11, marginTop: 2 }} numberOfLines={2}>
        {def.blurb}
      </Text>
    </PressableScale>
  );
}

type PassMode = { kind: 'export' } | { kind: 'import'; text: string };
type DefaultState = 'checking' | 'default' | 'not-default' | 'unavailable';

export function SettingsScreen({ navigation }: RootProps<'Settings'>) {
  const { colors, pref, setPref, theme, setThemeId, accent, setAccent, dark, fonts } = useTheme();
  const sync = useSyncState();
  const available = smsAvailable();
  const [defState, setDefState] = useState<DefaultState>('checking');
  const [hasPerms, setHasPerms] = useState<boolean | null>(null);
  const [restrictedOpen, setRestrictedOpen] = useState(false);
  const [permHelpOpen, setPermHelpOpen] = useState(false);
  const [swipeEdit, setSwipeEdit] = useState<'left' | 'right' | null>(null);
  const [pass, setPass] = useState<PassMode | null>(null);
  const [p1, setP1] = useState('');
  const [p2, setP2] = useState('');
  const [busy, setBusy] = useState<number | null>(null);
  const [reporting, setReporting] = useState(false);

  const { data: blocked } = useLive(listBlocked, [], ['blocked']);
  const { data: demo } = useLive(hasDemoData, [], ['messages', 'sync']);
  const { data: count } = useLive(messageCount, [], ['messages']);
  const { data: overrides } = useLive(listOverrides, [], ['money']);
  const { data: swipe } = useLive(swipePrefs, [], ['settings']);
  const { data: rules } = useLive(
    async () => {
      const list = await listAccountRules();
      return Promise.all(list.map(async (r) => ({ ...r, account: await getAccount(r.accountKey) })));
    },
    [],
    ['money', 'settings'],
  );

  const refreshStatus = useCallback(() => {
    if (!available) {
      setDefState('unavailable');
      return;
    }
    void native.isDefaultSmsApp().then((d) => setDefState((cur) => (cur === 'unavailable' ? cur : d ? 'default' : 'not-default')));
    void native.hasPermissions().then(setHasPerms);
  }, [available]);
  useFocusEffect(refreshStatus);

  const syncing = sync.phase !== 'idle';

  const askDefault = async () => {
    const r = await requestDefaultSmsAppDetailed();
    if (r === 'granted') {
      toast(`${APP_NAME} is now your SMS app`);
      setRestrictedOpen(false);
    } else if (r === 'restricted') {
      setRestrictedOpen(true);
    } else if (r === 'unavailable') {
      setDefState('unavailable');
      setRestrictedOpen(false);
    } else {
      setRestrictedOpen(false);
      if (await confirm('Set the default SMS app in Settings?', 'Android did not show its prompt. You can choose Pawket under Default apps > SMS app.', 'Open Settings')) {
        await native.openDefaultAppsSettings();
      }
    }
    refreshStatus();
  };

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
  const swipeOptions: SwipeAction[] = ['delete', 'read', ...(supports('archiveThread') || supports('setArchived') ? (['archive'] as SwipeAction[]) : []), 'block', 'none'];
  const version = appJson.expo.version;

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={{ paddingBottom: 48 }} testID="screen-settings">
      <SectionTitle>Theme</SectionTitle>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 12 }} accessibilityRole="radiogroup" testID="theme-list">
        {listThemes().map((t) => (
          <ThemePreview key={t.id} def={t} selected={t.id === theme.id} dark={dark} onPress={() => setThemeId(t.id)} />
        ))}
      </ScrollView>

      <SectionTitle>Accent colour</SectionTitle>
      <View style={styles.swatches} accessibilityRole="radiogroup" testID="accent-list">
        {theme.accents.map((a) => {
          const sel = a === accent;
          return (
            <PressableScale
              key={a}
              onPress={() => setAccent(a)}
              accessibilityRole="radio"
              accessibilityState={{ selected: sel }}
              accessibilityLabel={`Accent ${a}`}
              testID={`accent-${a.slice(1)}`}
              scaleTo={0.85}
              style={[styles.swatchRing, { borderColor: sel ? colors.text : 'transparent' }]}
            >
              <View style={[styles.swatch, { backgroundColor: a }]}>{sel ? <Ionicons name="checkmark" size={18} color={onColor(a)} /> : null}</View>
            </PressableScale>
          );
        })}
      </View>

      <SectionTitle>Light or dark</SectionTitle>
      <View style={[styles.segment, { borderColor: colors.border, backgroundColor: colors.surface }]} accessibilityRole="radiogroup">
        {(['system', 'light', 'dark'] as ThemePref[]).map((p) => (
          <Pressable
            key={p}
            onPress={() => setPref(p)}
            accessibilityRole="radio"
            accessibilityState={{ selected: pref === p }}
            accessibilityLabel={`Mode ${p}`}
            testID={`theme-${p}`}
            style={[styles.segBtn, pref === p && { backgroundColor: colors.accent }]}
          >
            <Ionicons name={p === 'system' ? 'phone-portrait-outline' : p === 'light' ? 'sunny-outline' : 'moon-outline'} size={16} color={pref === p ? colors.onAccent : colors.textMuted} style={{ marginRight: 6 }} />
            <Text style={{ color: pref === p ? colors.onAccent : colors.text, fontWeight: '700', textTransform: 'capitalize' }}>{p}</Text>
          </Pressable>
        ))}
      </View>

      <SectionTitle>SMS app</SectionTitle>
      <Group>
        {available && defState !== 'unavailable' ? (
          <Row
            icon="chatbox-ellipses-outline"
            title="Default SMS app"
            sub={defState === 'checking' ? 'Checking…' : defState === 'default' ? `${APP_NAME} is your default SMS app` : `Not default: ${APP_NAME} cannot receive messages first, send or delete them`}
            testID="settings-default-app"
            right={
              defState === 'not-default' ? (
                <Button title="Set" compact onPress={() => void askDefault()} testID="settings-set-default" />
              ) : defState === 'default' ? (
                <Ionicons name="checkmark-circle" size={22} color={colors.success} />
              ) : null
            }
          />
        ) : null}
        {available ? (
          <Row
            icon="key-outline"
            title="Permissions"
            sub={hasPerms == null ? 'Checking…' : hasPerms ? 'SMS, contacts and notifications allowed' : 'Some permissions are off. Turn them on in App info.'}
            testID="settings-permissions"
            onPress={() => setPermHelpOpen(true)}
            right={<Ionicons name="open-outline" size={18} color={colors.textMuted} />}
          />
        ) : (
          <Row icon="logo-android" title="Android only" sub="Reading, sending and deleting SMS, the default SMS app and notifications need the Android app. This build shows sample data." testID="settings-android-only" />
        )}
        <Row icon="ban-outline" title="Blocked senders" sub={`${blocked?.length ?? 0} blocked`} onPress={() => navigation.navigate('Blocked')} testID="settings-blocked" />
      </Group>

      <SectionTitle>Inbox swipes</SectionTitle>
      <Group>
        <Row
          icon="arrow-back-outline"
          title="Swipe left"
          sub={SWIPE_META[swipe?.left ?? 'delete'].label}
          onPress={() => setSwipeEdit('left')}
          testID="settings-swipe-left"
          right={<Ionicons name="chevron-forward" size={18} color={colors.textMuted} />}
        />
        <Row
          icon="arrow-forward-outline"
          title="Swipe right"
          sub={SWIPE_META[swipe?.right ?? 'read'].label}
          onPress={() => setSwipeEdit('right')}
          testID="settings-swipe-right"
          right={<Ionicons name="chevron-forward" size={18} color={colors.textMuted} />}
        />
      </Group>

      <SectionTitle>Money</SectionTitle>
      <Group>
        <Row
          icon="document-text-outline"
          title="Export parser report"
          sub="Messages the parser was unsure about, with numbers and names masked. Share it so templates for your banks can be added."
          testID="settings-parser-report"
          right={reporting ? <Text style={{ color: colors.textMuted }}>…</Text> : <Ionicons name="share-outline" size={18} color={colors.textMuted} />}
          onPress={async () => {
            setReporting(true);
            try {
              if (!(await shareParserReport())) info('Not available yet', 'The parser report needs the updated data layer.');
            } catch (e) {
              info('Could not share the report', errorText(e));
            } finally {
              setReporting(false);
            }
          }}
        />
        {rules && rules.length ? (
          rules.map((r) => (
            <Row
              key={r.id}
              icon="git-branch-outline"
              title={r.description}
              sub={`Goes to ${r.account ? accountName(r.account) : r.accountKey}`}
              testID={`account-rule-${r.id}`}
              right={
                <Pressable onPress={() => void removeAccountRule(r.id).then(() => toast('Rule removed'))} accessibilityRole="button" accessibilityLabel={`Forget rule ${r.description}`} style={styles.forget}>
                  <Text style={{ color: colors.primary, fontWeight: '800' }}>Forget</Text>
                </Pressable>
              }
            />
          ))
        ) : (
          <Row icon="git-branch-outline" title="Learned account rules" sub="None yet. When you pick the account for a transaction, similar messages follow it." testID="settings-account-rules-empty" />
        )}
        {overrideList.map(([cp, cat]) => (
          <Row
            key={cp}
            icon={categoryOf(cat).icon as IconName}
            title={cp}
            sub={`Always ${categoryOf(cat).name}`}
            testID={`override-${cp}`}
            right={
              <Pressable onPress={() => void removeOverride(cp)} accessibilityRole="button" accessibilityLabel={`Forget category for ${cp}`} style={styles.forget}>
                <Text style={{ color: colors.primary, fontWeight: '800' }}>Forget</Text>
              </Pressable>
            }
          />
        ))}
      </Group>

      <SectionTitle>Data</SectionTitle>
      <Group>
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
      </Group>

      <SectionTitle>Backup</SectionTitle>
      <Group>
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
          sub="Pick a .khata backup file"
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
      </Group>

      <View style={styles.about} testID="settings-about">
        <View style={[styles.aboutMark, { backgroundColor: colors.accent }]}>
          <Mark size={44} bubble={colors.onAccent} glyph={colors.accent} ring={colors.accent} />
        </View>
        <Text style={[fonts.display, { color: colors.text, fontSize: 20, marginTop: 10 }]}>{APP_NAME}</Text>
        <Text style={[fonts.mono, { color: colors.primary, fontSize: 10, letterSpacing: 1.6, marginTop: 4 }]}>{TAGLINE}</Text>
        <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 6 }}>Version {version} · nothing leaves your phone unless you share it</Text>
      </View>

      <Sheet visible={restrictedOpen} onClose={() => setRestrictedOpen(false)} title="Allow restricted settings" testID="restricted-sheet">
        <View style={{ paddingHorizontal: 20, paddingBottom: 12 }}>
          <Text style={{ color: colors.textMuted, marginBottom: 14, lineHeight: 20 }}>
            Android blocks the default SMS app prompt for apps installed from a file until you allow it.
          </Text>
          <RestrictedSteps />
          <Button title="Retry" icon="refresh" onPress={() => void askDefault()} style={{ marginTop: 8 }} testID="restricted-retry" />
        </View>
      </Sheet>

      <Sheet visible={permHelpOpen} onClose={() => setPermHelpOpen(false)} title="Permissions" testID="permissions-sheet">
        <PermissionsHelp onClose={() => setPermHelpOpen(false)} />
      </Sheet>

      <Sheet visible={!!swipeEdit} onClose={() => setSwipeEdit(null)} title={swipeEdit === 'left' ? 'Swipe left' : 'Swipe right'} testID="swipe-sheet">
        {swipeOptions.map((a) => (
          <SheetRow
            key={a}
            icon={SWIPE_META[a].icon}
            label={SWIPE_META[a].label}
            sub={a === 'delete' ? 'Asks before deleting' : undefined}
            selected={swipeEdit ? (swipe?.[swipeEdit] ?? (swipeEdit === 'left' ? 'delete' : 'read')) === a : false}
            testID={`swipe-option-${a}`}
            onPress={() => {
              if (swipeEdit) void setSetting(SWIPE_KEYS[swipeEdit], a);
              setSwipeEdit(null);
            }}
          />
        ))}
      </Sheet>

      <Sheet visible={!!pass} onClose={() => busy == null && setPass(null)} title={pass?.kind === 'export' ? 'Encrypt backup' : 'Unlock backup'} testID="passphrase-sheet">
        <View style={{ paddingHorizontal: 20, paddingBottom: 12 }}>
          <Text style={{ color: colors.textMuted, marginBottom: 12 }}>
            {pass?.kind === 'export'
              ? `Choose a passphrase of at least 8 characters. Without it the backup cannot be opened; ${APP_NAME} cannot recover it.`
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

/** What to do in App info; the steps differ when Android's restricted settings are on. */
function PermissionsHelp({ onClose }: { onClose: () => void }) {
  const { colors } = useTheme();
  const { data: restricted } = useLive(restrictedSettingsState, [], []);
  return (
    <View style={{ paddingHorizontal: 20, paddingBottom: 12 }}>
      <Steps
        steps={
          restricted === 'restricted'
            ? [
                { text: 'Open App info (button below).' },
                { text: 'Tap ⋮ at the top right, then “Allow restricted settings”.' },
                { text: 'Open Permissions and allow SMS, Contacts, Phone and Notifications.' },
              ]
            : [{ text: 'Open App info (button below).' }, { text: 'Open Permissions and allow SMS, Contacts, Phone and Notifications.' }, { text: 'Come back to Pawket.' }]
        }
      />
      <Text style={{ color: colors.textMuted, fontSize: 12, marginBottom: 10 }}>Contacts show names instead of numbers. Notifications announce new messages and reminders.</Text>
      <Button
        title="Open App info"
        icon="open-outline"
        testID="settings-open-app-info"
        onPress={() => {
          onClose();
          void openAppDetails();
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  group: { marginHorizontal: 12, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 12, minHeight: 60, borderBottomWidth: StyleSheet.hairlineWidth },
  rowIcon: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  segment: { flexDirection: 'row', marginHorizontal: 12, borderWidth: 1, borderRadius: 14, overflow: 'hidden', padding: 3 },
  segBtn: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', borderRadius: 11 },
  swatches: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 12 },
  swatchRing: { width: 52, height: 52, borderRadius: 26, borderWidth: 2.5, alignItems: 'center', justifyContent: 'center', marginRight: 6, marginBottom: 6 },
  swatch: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  preview: { width: 148, borderRadius: 16, padding: 8, marginRight: 10 },
  previewPage: { height: 104, overflow: 'hidden', padding: 6 },
  previewHeader: { flexDirection: 'row', alignItems: 'center', margin: -6, marginBottom: 8, padding: 6 },
  previewIn: { width: '62%', height: 16, marginBottom: 6 },
  previewOut: { width: '55%', height: 16, alignSelf: 'flex-end' },
  input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 14, minHeight: 48, fontSize: 15 },
  forget: { minHeight: 44, minWidth: 60, alignItems: 'flex-end', justifyContent: 'center' },
  about: { alignItems: 'center', marginTop: 32, paddingHorizontal: 20 },
  aboutMark: { width: 56, height: 56, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
});
