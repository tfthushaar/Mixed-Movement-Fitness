import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { useTheme } from '../core/theme/ThemeProvider';
import { SPACE } from '../core/theme/typography';
import { enterDemo } from '../modules/gym/sync';
import { Button } from '../ui/Button';
import { Loader } from '../ui/Loader';
import { Text } from '../ui/Text';

/** /demo: straight into the demo studio as its demo member. */
export default function Demo() {
  const router = useRouter();
  const { colors } = useTheme();
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    setError(null);
    enterDemo().then(
      () => live && router.replace('/(tabs)'),
      (e) => live && setError(e instanceof Error ? e.message : 'The demo couldn’t open.'),
    );
    return () => {
      live = false;
    };
  }, [router, attempt]);

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      {error ? (
        <>
          <Text variant="title3" align="center">
            {error}
          </Text>
          <Button title="Try again" full={false} onPress={() => setAttempt((n) => n + 1)} />
        </>
      ) : (
        <>
          <Loader color={colors.text} size={72} />
          <Text variant="footnote" tone="secondary" align="center">
            Opening the demo…
          </Text>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: SPACE.lg, padding: SPACE.xl },
});
