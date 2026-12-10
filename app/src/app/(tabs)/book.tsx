import { useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { useTheme } from '../../core/theme/ThemeProvider';
import { SPACE } from '../../core/theme/typography';
import { addDays, book, cancel, clock, dayLabel, indiaToday, myPacks, mySessions, offerings, schedule, type MySession, type OfferingRow, type Pack, type Session } from '../../modules/studio/api';
import { useGym } from '../../modules/gym/store';
import { Alert } from '../../ui/Alert';
import { Card, SectionHeader } from '../../ui/Card';
import { Chip } from '../../ui/Chip';
import { Loader } from '../../ui/Loader';
import { PressableScale } from '../../ui/PressableScale';
import { Screen } from '../../ui/Screen';
import { Text } from '../../ui/Text';
import { toast } from '../../ui/Toast';

const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export default function Book() {
  const { colors } = useTheme();
  const gymName = useGym((s) => s.gym?.name ?? 'your gym');
  const cancelHours = useGym((s) => s.gym?.cancelHours ?? 24);
  const today = indiaToday();
  const [day, setDay] = useState(today);
  const [programme, setProgramme] = useState<string | null>(null);
  const [sessions, setSessions] = useState<Session[] | null>(null);
  const [mine, setMine] = useState<MySession[]>([]);
  const [packs, setPacks] = useState<Pack[]>([]);
  const [programmes, setProgrammes] = useState<OfferingRow[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const days = useMemo(() => Array.from({ length: 14 }, (_, i) => addDays(today, i)), [today]);

  const load = useCallback(async () => {
    try {
      const [s, m, p, o] = await Promise.all([schedule(day, day), mySessions(0, 21), myPacks(), offerings()]);
      setSessions(s);
      setMine(m.filter((x) => (x.status === 'booked' || x.status === 'waitlist') && Date.parse(x.starts_at) > Date.now()));
      setPacks(p.filter((x) => x.active));
      setProgrammes(o);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Couldn’t load the timetable.');
      setSessions([]);
    }
  }, [day]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const choose = (d: string) => {
    setSessions(null);
    setDay(d);
  };

  const doBook = (s: Session) => {
    const full = s.booked >= s.capacity;
    Alert.alert(full ? 'Join the waitlist?' : `Book ${s.offering_name}?`, `${dayLabel(s.starts_at)} at ${clock(s.starts_at)}, ${s.studio_name}${s.trainer_name ? ` with ${s.trainer_name}` : ''}.${full ? ' It’s full: you’ll get the place automatically if someone cancels.' : ''}`, [
      { text: 'Not now', style: 'cancel' },
      {
        text: full ? 'Join waitlist' : 'Book',
        onPress: async () => {
          setBusy(s.slot_id);
          try {
            const r = await book(s.slot_id, s.session_date);
            toast(
              r.status === 'waitlist'
                ? `You’re number ${r.waitlist_position} on the waitlist`
                : r.pack
                  ? `Booked: ${s.offering_name} at ${clock(s.starts_at)}`
                  : 'Booked. No sessions left in a pack for this: the studio will sort it out with you.',
            );
            await load();
          } catch (e) {
            Alert.alert('Couldn’t book', e instanceof Error ? e.message : 'Try again.');
          } finally {
            setBusy(null);
          }
        },
      },
    ]);
  };

  const doCancel = (b: MySession) => {
    const hoursLeft = (Date.parse(b.starts_at) - Date.now()) / 3_600_000;
    const late = b.status === 'booked' && hoursLeft < cancelHours;
    Alert.alert(b.status === 'waitlist' ? 'Leave the waitlist?' : 'Cancel this session?', late ? `It’s less than ${cancelHours} hours away, so it still uses a session from your pack.` : 'The place goes to someone else.', [
      { text: 'Keep it', style: 'cancel' },
      {
        text: b.status === 'waitlist' ? 'Leave' : 'Cancel session',
        style: 'destructive',
        onPress: async () => {
          setBusy(b.id);
          try {
            const r = await cancel(b.id);
            toast(r.status === 'late_cancel' ? 'Cancelled late: a session was used' : 'Cancelled');
            await load();
          } catch (e) {
            Alert.alert('Couldn’t cancel', e instanceof Error ? e.message : 'Try again.');
          } finally {
            setBusy(null);
          }
        },
      },
    ]);
  };

  const shown = (sessions ?? []).filter((s) => Date.parse(s.starts_at) > Date.now() && (!programme || s.offering_id === programme));

  return (
    <Screen title="Book" subtitle={gymName} tabBar>
      {packs.length > 0 && (
        <Card index={0}>
          {packs.map((p) => (
            <View key={p.id} style={styles.packRow}>
              <Text variant="subhead" style={{ flex: 1 }} numberOfLines={1}>
                {p.name}
              </Text>
              <Text variant="headline" tabular>{`${p.remaining} left`}</Text>
            </View>
          ))}
          {packs.some((p) => p.remaining <= 2) && (
            <Text variant="footnote" tone="secondary" style={{ marginTop: 4 }}>
              Running low. Ask your coach to renew.
            </Text>
          )}
        </Card>
      )}

      {mine.length > 0 && (
        <>
          <SectionHeader title="Your sessions" />
          <Card index={1} padded={false}>
            {mine.map((b, i) => (
              <View key={b.id} style={[styles.row, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.separator }]}>
                <View style={{ flex: 1 }}>
                  <Text variant="headline" numberOfLines={1}>
                    {b.offering_name}
                  </Text>
                  <Text variant="footnote" tone="secondary" numberOfLines={1}>
                    {`${dayLabel(b.starts_at)} · ${clock(b.starts_at)} · ${b.studio_name}${b.status === 'waitlist' ? ` · waitlist ${b.waitlist_position ?? ''}` : ''}`}
                  </Text>
                </View>
                <PressableScale accessibilityLabel={`Cancel ${b.offering_name}`} onPress={() => doCancel(b)} disabled={busy != null} style={[styles.smallBtn, { borderColor: colors.separator }]}>
                  <Text variant="footnote" weight="semibold">
                    Cancel
                  </Text>
                </PressableScale>
              </View>
            ))}
          </Card>
        </>
      )}

      <SectionHeader title="Book a session" />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.days}>
        {days.map((d) => {
          const on = d === day;
          return (
            <PressableScale key={d} accessibilityLabel={dayLabel(`${d}T12:00:00+05:30`)} onPress={() => choose(d)} style={[styles.day, { borderColor: on ? colors.text : colors.separator, backgroundColor: on ? colors.text : colors.surface }]}>
              <Text variant="caption" color={on ? colors.background : colors.textSecondary}>
                {DOW[new Date(`${d}T12:00:00Z`).getUTCDay()]}
              </Text>
              <Text variant="headline" color={on ? colors.background : colors.text}>
                {String(Number(d.slice(8)))}
              </Text>
            </PressableScale>
          );
        })}
      </ScrollView>
      {programmes.length > 1 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
          <Chip label="All" selected={programme == null} onPress={() => setProgramme(null)} />
          {programmes.map((o) => (
            <Chip key={o.id} label={o.name} selected={programme === o.id} onPress={() => setProgramme(o.id)} />
          ))}
        </ScrollView>
      )}

      {error && (
        <Text variant="footnote" tone="secondary" style={{ marginBottom: SPACE.md }}>
          {error}
        </Text>
      )}
      {sessions == null ? (
        <View style={{ alignItems: 'center', padding: SPACE.xl }}>
          <Loader color={colors.text} size={64} />
        </View>
      ) : shown.length === 0 ? (
        <Card index={2}>
          <Text variant="headline">Nothing to book this day</Text>
          <Text variant="footnote" tone="secondary">
            Try another day{programme ? ' or another programme' : ''}.
          </Text>
        </Card>
      ) : (
        <Card index={2} padded={false}>
          {shown.map((s, i) => {
            const full = s.booked >= s.capacity;
            const mineHere = s.my_status === 'booked' || s.my_status === 'waitlist';
            return (
              <PressableScale
                key={s.slot_id}
                scaleTo={0.99}
                disabled={mineHere || busy != null}
                onPress={() => doBook(s)}
                accessibilityLabel={`${s.offering_name} at ${clock(s.starts_at)}${full ? ', full' : ''}`}
                style={[styles.row, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.separator }]}
              >
                <View style={styles.time}>
                  <Text variant="headline" tabular>
                    {clock(s.starts_at)}
                  </Text>
                  <Text variant="caption" tone="secondary">{`${s.duration_min} min`}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text variant="headline" numberOfLines={1}>
                    {s.offering_name}
                  </Text>
                  <Text variant="footnote" tone="secondary" numberOfLines={1}>
                    {[s.studio_name, s.trainer_name].filter(Boolean).join(' · ')}
                  </Text>
                </View>
                <Text variant="footnote" weight="semibold" tone={mineHere ? 'primary' : 'secondary'}>
                  {mineHere ? (s.my_status === 'waitlist' ? `Waitlist ${s.my_waitlist_position ?? ''}` : 'Booked') : full ? 'Full · waitlist' : `${s.capacity - s.booked} left`}
                </Text>
              </PressableScale>
            );
          })}
        </Card>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  packRow: { flexDirection: 'row', alignItems: 'center', gap: SPACE.md, paddingVertical: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACE.md, paddingHorizontal: SPACE.lg, paddingVertical: 14, minHeight: 64 },
  time: { width: 76 },
  smallBtn: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8 },
  days: { gap: 8, paddingBottom: SPACE.md },
  day: { width: 54, paddingVertical: 8, borderRadius: 14, borderWidth: 1, alignItems: 'center' },
  chips: { gap: 8, paddingBottom: SPACE.md },
});
