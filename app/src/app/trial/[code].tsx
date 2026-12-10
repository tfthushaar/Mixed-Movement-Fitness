import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Image, Linking, ScrollView, StyleSheet, View } from 'react-native';

import { useTheme } from '../../core/theme/ThemeProvider';
import { SPACE } from '../../core/theme/typography';
import { fn } from '../../modules/gym/api';
import { Button } from '../../ui/Button';
import { Card } from '../../ui/Card';
import { Chip } from '../../ui/Chip';
import { Loader } from '../../ui/Loader';
import { Text } from '../../ui/Text';
import { TextField } from '../../ui/TextField';

interface Info {
  name: string;
  city: string | null;
  branding: { logo_url?: string; welcome?: string };
  studios: { id: string; name: string; phone: string | null }[];
  offerings: { id: string; name: string; description: string | null }[];
}

/** /trial/<code>: anyone asks a studio for a free session, no account needed. */
export default function Trial() {
  const { code } = useLocalSearchParams<{ code: string }>();
  const { colors } = useTheme();
  const [info, setInfo] = useState<Info | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [form, setForm] = useState({ name: '', phone: '', offering: '', studio: '', time: '', message: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null | false>(false);

  useEffect(() => {
    fn<Info>('trial', { action: 'info', code: String(code ?? '') }, true).then(
      (i) => {
        setInfo(i);
        setForm((f) => ({ ...f, studio: i.studios[0]?.id ?? '' }));
      },
      (e) => setFailed(e instanceof Error ? e.message : 'This link isn’t valid.'),
    );
  }, [code]);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await fn<{ ok: boolean; studio_phone: string | null }>('trial', { code, name: form.name, phone: form.phone, offering_id: form.offering || null, studio_id: form.studio || null, preferred_time: form.time, message: form.message }, true);
      setSent(r.studio_phone);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Couldn’t send. Try again.');
    } finally {
      setBusy(false);
    }
  };

  if (failed)
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <Text variant="title3" align="center">
          {failed}
        </Text>
      </View>
    );
  if (!info)
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <Loader color={colors.text} size={64} />
      </View>
    );

  return (
    <ScrollView style={{ backgroundColor: colors.background }} contentContainerStyle={styles.page}>
      {info.branding.logo_url ? <Image source={{ uri: info.branding.logo_url }} style={styles.logo} resizeMode="contain" accessibilityLabel={`${info.name} logo`} /> : null}
      <Text variant="title1" align="center">
        {info.name}
      </Text>
      {sent !== false ? (
        <Card>
          <Text variant="headline">Thanks! We’ll call you soon.</Text>
          <Text variant="body" tone="secondary" style={{ marginTop: 4 }}>
            Usually the same day. Can’t wait? Call the studio.
          </Text>
          {sent && <Button title={`Call ${sent}`} variant="tinted" style={{ marginTop: SPACE.md }} onPress={() => Linking.openURL(`tel:+91${sent}`)} />}
        </Card>
      ) : (
        <Card>
          <Text variant="headline" style={{ marginBottom: SPACE.md }}>
            Book a free session
          </Text>
          <View style={{ gap: SPACE.md }}>
            <TextField label="Your name" value={form.name} onChangeText={(v) => setForm({ ...form, name: v })} autoComplete="name" />
            <TextField label="Phone number" value={form.phone} onChangeText={(v) => setForm({ ...form, phone: v })} keyboardType="phone-pad" autoComplete="tel" />
            <Text variant="subhead" weight="semibold">
              What would you like to try?
            </Text>
            <View style={styles.chips}>
              {info.offerings.map((o) => (
                <Chip key={o.id} label={o.name} selected={form.offering === o.id} onPress={() => setForm({ ...form, offering: form.offering === o.id ? '' : o.id })} />
              ))}
            </View>
            {info.studios.length > 1 && (
              <>
                <Text variant="subhead" weight="semibold">
                  Which studio?
                </Text>
                <View style={styles.chips}>
                  {info.studios.map((s) => (
                    <Chip key={s.id} label={s.name} selected={form.studio === s.id} onPress={() => setForm({ ...form, studio: s.id })} />
                  ))}
                </View>
              </>
            )}
            <TextField label="Best time for you (optional)" value={form.time} onChangeText={(v) => setForm({ ...form, time: v.slice(0, 60) })} placeholder="e.g. weekday evenings" />
            <TextField label="Anything we should know? (optional)" value={form.message} onChangeText={(v) => setForm({ ...form, message: v.slice(0, 600) })} multiline placeholder="Goals, injuries, questions" />
            {error && (
              <Text variant="footnote" color={colors.danger}>
                {error}
              </Text>
            )}
            <Button title="Request my free session" loading={busy} disabled={form.name.trim().length < 2 || form.phone.replace(/[^\d]/g, '').length < 10} onPress={submit} />
            <Text variant="caption" tone="secondary" align="center">
              {`We use your number only to arrange your session with ${info.name}.`}
            </Text>
          </View>
        </Card>
      )}
      <Text variant="caption" tone="tertiary" align="center">
        Powered by Metakai
      </Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: SPACE.xl },
  page: { padding: SPACE.lg, gap: SPACE.lg, maxWidth: 560, width: '100%', alignSelf: 'center', paddingBottom: 60 },
  logo: { width: 96, height: 96, alignSelf: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
