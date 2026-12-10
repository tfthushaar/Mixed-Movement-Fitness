import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { useTheme } from '../../core/theme/ThemeProvider';
import { SPACE } from '../../core/theme/typography';
import { Card } from '../../ui/Card';
import { Icon } from '../../ui/Icon';
import { Text } from '../../ui/Text';
import { myAssessments, myPacks, mySessions, clock, dayLabel, type Assessment, type MySession, type Pack } from './api';
import { change, METRICS, TEMPLATES } from './assessments';

/** Loads on focus, so a booking made elsewhere shows when the screen comes back. */
function useStudio<T>(load: () => Promise<T>): T | null {
  const [data, setData] = useState<T | null>(null);
  useFocusEffect(
    useCallback(() => {
      let live = true;
      load().then(
        (d) => live && setData(d),
        () => live && setData(null),
      );
      return () => {
        live = false;
      };
    }, [load]),
  );
  return data;
}

const loadToday = async () => {
  const [sessions, packs] = await Promise.all([mySessions(0, 21), myPacks()]);
  return { sessions, packs };
};

/** Today: the next session booked and what's left in the pack. */
export function NextSessionCard({ index }: { index: number }) {
  const router = useRouter();
  const { colors } = useTheme();
  const data = useStudio(loadToday);
  const next: MySession | undefined = data?.sessions.find((s) => (s.status === 'booked' || s.status === 'waitlist') && Date.parse(s.starts_at) > Date.now());
  const active: Pack[] = data?.packs.filter((p) => p.active) ?? [];
  const low = active.find((p) => p.remaining <= 2);
  return (
    <Card index={index} onPress={() => router.push('/(tabs)/book')}>
      <View style={styles.row}>
        <View style={[styles.icon, { backgroundColor: colors.fill }]}>
          <Icon name="calendar" size={20} color={colors.text} />
        </View>
        <View style={{ flex: 1 }}>
          <Text variant="footnote" tone="secondary">
            {next ? (next.status === 'waitlist' ? `Waitlist, number ${next.waitlist_position ?? '?'}` : 'Your next session') : 'No session booked'}
          </Text>
          <Text variant="headline" numberOfLines={2}>
            {next ? `${next.offering_name}, ${dayLabel(next.starts_at)} at ${clock(next.starts_at)}` : 'Book your next session'}
          </Text>
          {next && (
            <Text variant="footnote" tone="secondary" numberOfLines={1}>
              {[next.studio_name, next.trainer_name].filter(Boolean).join(' · ')}
            </Text>
          )}
        </View>
        <Icon name="chevronRight" size={18} color={colors.textTertiary} />
      </View>
      {active.length > 0 && (
        <View style={[styles.packs, { borderTopColor: colors.separator }]}>
          {active.map((p) => (
            <Text key={p.id} variant="footnote" tone={p.remaining <= 2 ? 'primary' : 'secondary'} weight={p.remaining <= 2 ? 'semibold' : undefined}>
              {`${p.name.split(' · ')[0]}: ${p.remaining} session${p.remaining === 1 ? '' : 's'} left`}
            </Text>
          ))}
          {low && (
            <Text variant="footnote" tone="secondary">
              Running low. Ask your coach to renew.
            </Text>
          )}
        </View>
      )}
    </Card>
  );
}

/** Progress: what changed since the first assessment, in the coach's words and the numbers. */
export function AssessmentsCard({ index }: { index: number }) {
  const { colors } = useTheme();
  const list = useStudio<Assessment[]>(myAssessments);
  if (!list || list.length === 0) {
    return (
      <Card index={index}>
        <Text variant="headline">Assessments</Text>
        <Text variant="footnote" tone="secondary">
          Your coach records your starting point in an assessment, then shows what changed at every review.
        </Text>
      </Card>
    );
  }
  const latest = list[list.length - 1];
  const sameKind = list.filter((a) => a.template === latest.template);
  const first = sameKind[0];
  const keys = (TEMPLATES[latest.template]?.metrics ?? Object.keys(latest.scores)).filter((k) => latest.scores[k] != null);
  return (
    <Card index={index}>
      <Text variant="footnote" tone="secondary">
        {`${TEMPLATES[latest.template]?.name ?? 'Assessment'} · ${new Date(`${latest.taken_on}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`}
      </Text>
      <Text variant="headline" style={{ marginBottom: SPACE.sm }}>
        Your progress
      </Text>
      {latest.summary ? (
        <Text variant="body" style={{ marginBottom: SPACE.md }}>
          {latest.summary}
        </Text>
      ) : null}
      {keys.map((k) => {
        const def = METRICS[k];
        const c = sameKind.length > 1 ? change(k, first.scores[k], latest.scores[k]) : null;
        const digits = def && def.step < 1 ? 1 : 0;
        return (
          <View key={k} style={[styles.metric, { borderTopColor: colors.separator }]}>
            <Text variant="subhead" style={{ flex: 1 }}>
              {def?.label ?? k}
            </Text>
            {c && c.delta !== 0 && first.scores[k] != null && (
              <Text variant="footnote" tone="secondary" style={{ marginRight: SPACE.sm }}>
                {`from ${first.scores[k].toFixed(digits)}`}
              </Text>
            )}
            <Text variant="subhead" weight="semibold" tabular>
              {`${latest.scores[k].toFixed(digits)} ${def?.unit ?? ''}`.trim()}
            </Text>
            {c && c.delta !== 0 && (
              <Icon name={c.delta > 0 ? 'arrowUp' : 'arrowDown'} size={14} color={c.good == null ? colors.textSecondary : c.good ? colors.success : colors.danger} />
            )}
          </View>
        );
      })}
      {sameKind.length > 1 && (
        <Text variant="caption" tone="secondary" style={{ marginTop: SPACE.sm }}>
          {`Since your first assessment on ${new Date(`${first.taken_on}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}. Green is better, red is worse.`}
        </Text>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACE.md },
  icon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  packs: { marginTop: SPACE.md, paddingTop: SPACE.sm, borderTopWidth: StyleSheet.hairlineWidth, gap: 2 },
  metric: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 8, borderTopWidth: StyleSheet.hairlineWidth },
});
