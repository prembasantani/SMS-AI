/** Create or edit a custom inbox group: name, icon, colour and rules (any rule matches). */
import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import type { MessageType } from '../core/types';
import { Button, Chip, Ionicons, SectionTitle, Sheet, type IconName } from './components';
import { deleteGroup, saveGroup, type MessageGroup } from './data';
import { confirm, errorText, info, toast } from './dialogs';
import { useTheme } from './theme';
import { onColor } from './themes';

export const GROUP_ICONS: IconName[] = [
  'people-outline',
  'briefcase-outline',
  'home-outline',
  'school-outline',
  'heart-outline',
  'cart-outline',
  'airplane-outline',
  'car-outline',
  'medkit-outline',
  'game-controller-outline',
  'star-outline',
  'pricetags-outline',
];
export const GROUP_COLORS = ['#0B7A5C', '#1F63C6', '#C2410C', '#B4235A', '#8A6A00', '#0B7285', '#D2642A', '#52606D'];

const TYPES: Array<{ id: MessageType; label: string }> = [
  { id: 'personal', label: 'Personal' },
  { id: 'transaction', label: 'Transactions' },
  { id: 'otp', label: 'OTP' },
  { id: 'reminder', label: 'Bills & reminders' },
  { id: 'delivery', label: 'Delivery' },
  { id: 'service', label: 'Service' },
  { id: 'promotional', label: 'Offers' },
];

const list = (s: string) =>
  s
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);

export function GroupSheet({ visible, group, order, onClose, onSaved }: { visible: boolean; group: MessageGroup | null; order: number; onClose: () => void; onSaved: (id: string) => void }) {
  const { colors, radii } = useTheme();
  const [name, setName] = useState('');
  const [icon, setIcon] = useState<IconName>(GROUP_ICONS[0]);
  const [color, setColor] = useState(GROUP_COLORS[0]);
  const [senders, setSenders] = useState('');
  const [keywords, setKeywords] = useState('');
  const [types, setTypes] = useState<MessageType[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setName(group?.name ?? '');
    setIcon((group?.icon as IconName) ?? GROUP_ICONS[0]);
    setColor(group?.color ?? GROUP_COLORS[order % GROUP_COLORS.length]);
    setSenders((group?.rules.senders ?? []).join(', '));
    setKeywords((group?.rules.keywords ?? []).join(', '));
    setTypes(group?.rules.types ?? []);
  }, [visible, group, order]);

  const hasRule = list(senders).length > 0 || list(keywords).length > 0 || types.length > 0;
  const input = [styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.surfaceAlt, borderRadius: Math.min(radii.button, 12) }];

  const save = async () => {
    if (!name.trim()) return info('Name the group', 'Give the group a short name, for example “Family” or “Work”.');
    if (!hasRule) return info('Add a rule', 'Add at least one sender, keyword or message type.');
    setBusy(true);
    try {
      const id = await saveGroup({
        id: group?.id,
        name: name.trim(),
        icon,
        color,
        order: group?.order ?? order,
        rules: { senders: list(senders), keywords: list(keywords), types },
      });
      toast(group ? 'Group updated' : `Group “${name.trim()}” created`);
      onSaved(id);
    } catch (e) {
      info('Could not save the group', errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet visible={visible} onClose={onClose} title={group ? 'Edit group' : 'New group'} testID="group-sheet">
      <View style={{ paddingHorizontal: 20, paddingBottom: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <View style={[styles.preview, { backgroundColor: `${color}22`, borderRadius: radii.avatar === 'circle' ? 24 : 14 }]}>
            <Ionicons name={icon} size={24} color={color} />
          </View>
          <TextInput
            value={name}
            onChangeText={setName}
            placeholder="Group name"
            placeholderTextColor={colors.textMuted}
            style={[input, { flex: 1, marginLeft: 12 }]}
            maxLength={24}
            accessibilityLabel="Group name"
            testID="group-name"
          />
        </View>

        <SectionTitle style={{ marginHorizontal: 0 }}>Icon</SectionTitle>
        <View style={styles.wrap} accessibilityRole="radiogroup">
          {GROUP_ICONS.map((i) => (
            <Pressable
              key={i}
              onPress={() => setIcon(i)}
              accessibilityRole="radio"
              accessibilityState={{ selected: i === icon }}
              accessibilityLabel={i.replace('-outline', '').replace(/-/g, ' ')}
              style={[styles.iconPick, { borderColor: i === icon ? color : colors.border, backgroundColor: i === icon ? `${color}18` : 'transparent' }]}
              testID={`group-icon-${i}`}
            >
              <Ionicons name={i} size={20} color={i === icon ? color : colors.textMuted} />
            </Pressable>
          ))}
        </View>

        <SectionTitle style={{ marginHorizontal: 0 }}>Colour</SectionTitle>
        <View style={styles.wrap} accessibilityRole="radiogroup">
          {GROUP_COLORS.map((c) => (
            <Pressable
              key={c}
              onPress={() => setColor(c)}
              accessibilityRole="radio"
              accessibilityState={{ selected: c === color }}
              accessibilityLabel={`Colour ${c}`}
              style={[styles.swatch, { backgroundColor: c, borderColor: c === color ? colors.text : 'transparent' }]}
              testID={`group-color-${c}`}
            >
              {c === color ? <Ionicons name="checkmark" size={18} color={onColor(c)} /> : null}
            </Pressable>
          ))}
        </View>

        <SectionTitle style={{ marginHorizontal: 0 }}>Rules · any one matches</SectionTitle>
        <Text style={[styles.label, { color: colors.textMuted }]}>Senders (names, numbers or sender IDs, comma separated)</Text>
        <TextInput value={senders} onChangeText={setSenders} placeholder="Mom, HDFCBK, +91 98…" placeholderTextColor={colors.textMuted} style={input} autoCapitalize="none" accessibilityLabel="Senders" testID="group-senders" />
        <Text style={[styles.label, { color: colors.textMuted, marginTop: 12 }]}>Keywords in the message</Text>
        <TextInput value={keywords} onChangeText={setKeywords} placeholder="school, fees, society" placeholderTextColor={colors.textMuted} style={input} autoCapitalize="none" accessibilityLabel="Keywords" testID="group-keywords" />
        <Text style={[styles.label, { color: colors.textMuted, marginTop: 12 }]}>Message types</Text>
        <View style={styles.wrap}>
          {TYPES.map((t) => (
            <Chip
              key={t.id}
              label={t.label}
              color={color}
              selected={types.includes(t.id)}
              onPress={() => setTypes((cur) => (cur.includes(t.id) ? cur.filter((x) => x !== t.id) : [...cur, t.id]))}
              testID={`group-type-${t.id}`}
            />
          ))}
        </View>

        <Button title={group ? 'Save group' : 'Create group'} icon="checkmark" onPress={() => void save()} busy={busy} style={{ marginTop: 16 }} testID="group-save" />
        {group ? (
          <Button
            title="Delete group"
            variant="text"
            icon="trash-outline"
            style={{ marginTop: 4 }}
            testID="group-delete"
            onPress={async () => {
              if (!(await confirm('Delete group?', `“${group.name}” is removed. Its messages stay in their usual tabs.`, 'Delete', true))) return;
              await deleteGroup(group.id);
              onSaved('');
            }}
          />
        ) : null}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  input: { borderWidth: 1, paddingHorizontal: 14, minHeight: 48, fontSize: 15 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap' },
  preview: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  iconPick: { width: 46, height: 46, borderRadius: 12, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center', marginRight: 8, marginBottom: 8 },
  swatch: { width: 40, height: 40, borderRadius: 20, borderWidth: 3, alignItems: 'center', justifyContent: 'center', marginRight: 10, marginBottom: 8 },
  label: { fontSize: 12, marginBottom: 6 },
});
