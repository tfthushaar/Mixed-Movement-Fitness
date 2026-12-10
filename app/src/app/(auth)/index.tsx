import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { pickAndRestoreBackup } from '../../core/backup';
import { getActivePhase, getProfile } from '../../core/db/repo';
import { useSettings } from '../../core/store/settings';
import { SPACE } from '../../core/theme/typography';
import { gymCloud } from '../../modules/gym/api';
import { GymMark } from '../../modules/gym/components';
import { useGym } from '../../modules/gym/store';
import { lookUpCode } from '../../modules/gym/sync';
import { Button } from '../../ui/Button';
import { enterUp } from '../../ui/motion';
import { Text } from '../../ui/Text';
import { toast } from '../../ui/Toast';

/**
 * The first screen. Opened from a gym's link it is that gym's: its logo, name and welcome, and one
 * button to join. Otherwise people join with a code, sign in, or use the app on their own.
 */
export default function Welcome() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const setSettings = useSettings((s) => s.set);
  const pending = useGym((s) => s.pending);
  const [restoring, setRestoring] = useState(false);

  // The studio's own app opens on the studio, ready to join or sign in.
  useEffect(() => {
    const code = process.env.EXPO_PUBLIC_GYM_CODE;
    if (pending || !code || !gymCloud) return;
    lookUpCode(code).then((g) => g && !useGym.getState().pending && useGym.getState().set({ pending: g }), () => {});
  }, [pending]);

  const fromFile = async () => {
    setRestoring(true);
    try {
      if (await pickAndRestoreBackup()) {
        const onboarded = getProfile() != null && getActivePhase() != null;
        setSettings({ authMode: 'guest', onboarded });
        if (!onboarded) toast('Backup restored. Finish setting up your goal.');
      }
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not restore that file.');
    } finally {
      setRestoring(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={[styles.root, { paddingTop: insets.top + 40, paddingBottom: insets.bottom + SPACE.xl }]} keyboardShouldPersistTaps="handled">
      <View style={styles.hero}>
        {pending ? (
          <>
            {pending.branding.logo_url && (
              <Animated.View entering={FadeIn.duration(500)} style={styles.logo}>
                <GymMark name={pending.name} brand={pending.branding} size={112} />
              </Animated.View>
            )}
            <Animated.View entering={enterUp(2)} style={{ alignItems: 'center' }}>
              <Text variant="largeTitle" align="center">
                {pending.name}
              </Text>
              {pending.trainerName && (
                <Text variant="title3" tone="secondary" align="center" weight="medium" style={{ marginTop: 6 }}>
                  {`with ${pending.trainerName}`}
                </Text>
              )}
            </Animated.View>
            <Animated.View entering={enterUp(3)}>
              <Text variant="body" tone="secondary" align="center" style={styles.blurb}>
                {pending.branding.welcome || 'Your workouts, food and progress in one place, with your coach beside you.'}
              </Text>
            </Animated.View>
          </>
        ) : (
          <>
            <Animated.View entering={enterUp(1)} style={{ alignItems: 'center' }}>
              <Text variant="display" align="center">
                metakai
              </Text>
              <Text variant="title3" tone="secondary" align="center" weight="medium" style={{ marginTop: 6 }}>
                Train with your gym.
              </Text>
            </Animated.View>
            <Animated.View entering={enterUp(3)}>
              <Text variant="body" tone="tertiary" align="center" style={styles.blurb}>
                Log workouts and meals in seconds, see your progress, and stay in touch with your coach.
              </Text>
            </Animated.View>
          </>
        )}
      </View>

      <Animated.View entering={enterUp(5)} style={styles.actions}>
        {gymCloud && (
          <>
            <Button title={pending ? `Join ${pending.name}` : 'Join my gym'} onPress={() => router.push('/join')} />
            <Button title="I already have an account" variant="gray" onPress={() => router.push('/signin')} />
          </>
        )}
        {!pending && (
          <>
            <Button title="Use without a gym" variant="plain" onPress={() => setSettings({ authMode: 'guest' })} />
            <Button title="Restore from a backup file" variant="plain" size="sm" onPress={fromFile} loading={restoring} disabled={restoring} />
          </>
        )}
        {pending && (
          <>
            <Button title="Not your gym? Start without it" variant="plain" size="sm" onPress={() => useGym.getState().set({ pending: null })} />
            <Text variant="caption" tone="tertiary" align="center">
              Powered by Metakai
            </Text>
          </>
        )}
      </Animated.View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flexGrow: 1, paddingHorizontal: SPACE.xl, width: '100%', maxWidth: 560, alignSelf: 'center' },
  hero: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 360 },
  logo: { marginBottom: SPACE.xxl },
  blurb: { marginTop: SPACE.lg, maxWidth: 340 },
  actions: { gap: SPACE.md, marginTop: SPACE.xl },
});
