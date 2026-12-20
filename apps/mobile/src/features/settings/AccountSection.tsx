import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import * as AppleAuthentication from 'expo-apple-authentication';
import { color, font, radius, space } from '../../design/tokens';
import {
  appleSignInAvailable,
  deleteAccount,
  sendCode,
  signInWithApple,
  signInWithGoogle,
  signOut,
  syncAvailable,
  syncNow,
  useSync,
  verifyCode,
} from '../../sync';

function ago(at: number | undefined, now: number): string {
  if (!at) return 'Not synced yet';
  const s = Math.round((now - at) / 1000);
  if (s < 60) return 'Synced just now';
  const m = Math.round(s / 60);
  if (m < 60) return `Synced ${m} min ago`;
  const h = Math.round(m / 60);
  return h < 24 ? `Synced ${h} h ago` : `Synced on ${new Date(at).toLocaleDateString()}`;
}

/** Settings → Account: optional sign-in that keeps devices in step. */
export function AccountSection() {
  const { user, status, lastSyncedAt, error } = useSync();
  const [email, setEmail] = useState('');
  const [sentTo, setSentTo] = useState<string>();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [apple, setApple] = useState(false);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    void appleSignInAvailable().then(setApple);
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setProblem(undefined);
    try {
      await fn();
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!syncAvailable) {
    return (
      <Section title="Account">
        <Text style={s.hint}>This build has no cloud project configured, so everything stays on this phone.</Text>
      </Section>
    );
  }

  if (user) {
    const state =
      status === 'syncing' ? 'Syncing' : status === 'offline' ? 'Offline, will sync when the connection is back' : status === 'error' ? `Sync failed: ${error ?? 'unknown error'}` : ago(lastSyncedAt, now);
    return (
      <Section title="Account">
        <View style={s.row}>
          <View style={s.grow}>
            <Text style={s.label}>{user.email ?? 'Signed in'}</Text>
            <Text style={s.hint} testID="sync-state">
              {state}
            </Text>
          </View>
        </View>
        <View style={s.actions}>
          <Button label="Sync now" disabled={status === 'syncing'} onPress={() => void syncNow()} />
          <Button label="Sign out" quiet onPress={() => void run(signOut)} />
        </View>
        <View style={s.rule} />
        <Text style={s.label}>Delete account</Text>
        <Text style={s.hint}>Deletes your account and everything stored in the cloud. What is on this phone stays.</Text>
        <View style={s.actions}>
          {confirmDelete ? (
            <>
              <Button label="Delete everything in the cloud" danger disabled={busy} onPress={() => void run(deleteAccount).then(() => setConfirmDelete(false))} />
              <Button label="Cancel" quiet onPress={() => setConfirmDelete(false)} />
            </>
          ) : (
            <Button label="Delete account" quiet onPress={() => setConfirmDelete(true)} />
          )}
        </View>
        {problem && <Text style={s.error}>{problem}</Text>}
      </Section>
    );
  }

  return (
    <Section title="Account">
      <Text style={s.hint}>
        Optional. Sign in to keep your games, reviews, puzzles, rating, studies and preferences the same on every device.
      </Text>
      {sentTo ? (
        <>
          <TextInput
            accessibilityLabel="Sign-in code"
            style={[s.field, s.mono]}
            keyboardType="number-pad"
            textContentType="oneTimeCode"
            autoComplete="one-time-code"
            placeholder="Code"
            placeholderTextColor={color.text3}
            maxLength={8}
            value={code}
            onChangeText={(t) => setCode(t.replace(/\D/g, ''))}
            autoFocus
          />
          <View style={s.actions}>
            <Button label="Sign in" primary disabled={busy || code.length < 6} onPress={() => void run(() => verifyCode(sentTo, code))} />
            <Button label="Use another email" quiet onPress={() => (setSentTo(undefined), setCode(''))} />
          </View>
          <Text style={s.hint}>We emailed {sentTo}. Open the link in it on this phone, or type the code if the email shows one.</Text>
        </>
      ) : (
        <>
          <TextInput
            accessibilityLabel="Email"
            style={s.field}
            keyboardType="email-address"
            textContentType="emailAddress"
            autoComplete="email"
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="Email"
            placeholderTextColor={color.text3}
            value={email}
            onChangeText={setEmail}
          />
          <Button
            label="Send code"
            primary
            disabled={busy || !/^\S+@\S+\.\S+$/.test(email.trim())}
            onPress={() => {
              const to = email.trim();
              void run(async () => {
                await sendCode(to);
                setSentTo(to);
              });
            }}
          />
          <View style={s.or}>
            <View style={s.orRule} />
            <Text style={s.orText}>or</Text>
            <View style={s.orRule} />
          </View>
          {apple && (
            <AppleAuthentication.AppleAuthenticationButton
              buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
              buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.WHITE}
              cornerRadius={radius.control}
              style={s.apple}
              onPress={() => void run(signInWithApple)}
            />
          )}
          <Button label="Continue with Google" disabled={busy} onPress={() => void run(signInWithGoogle)} />
        </>
      )}
      {(problem ?? (status === 'error' ? error : undefined)) && <Text style={s.error}>{problem ?? error}</Text>}
    </Section>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={s.section}>
      <Text style={s.title}>{title}</Text>
      {children}
    </View>
  );
}

function Button({ label, onPress, disabled, primary, quiet, danger }: { label: string; onPress(): void; disabled?: boolean; primary?: boolean; quiet?: boolean; danger?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [s.button, primary && s.primary, quiet && s.quiet, danger && s.danger, pressed && !disabled && s.pressed, disabled && s.disabled]}
    >
      <Text style={[s.buttonText, primary && s.primaryText, danger && s.dangerText]}>{label}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  section: { gap: space(3), paddingHorizontal: space(4), paddingVertical: space(6) },
  title: { fontFamily: font.serifMedium, fontSize: 22, color: color.text, marginBottom: space(1) },
  row: { flexDirection: 'row', alignItems: 'center' },
  grow: { flex: 1, gap: space(1) },
  label: { fontFamily: font.sansMedium, fontSize: 15, color: color.text },
  hint: { fontFamily: font.sans, fontSize: 14, lineHeight: 20, color: color.text2 },
  error: { fontFamily: font.sans, fontSize: 14, lineHeight: 20, color: color.accentInk },
  actions: { flexDirection: 'row', gap: space(2), flexWrap: 'wrap' },
  rule: { height: StyleSheet.hairlineWidth, backgroundColor: color.ruleStrong, marginVertical: space(2) },
  field: {
    height: 44,
    borderRadius: radius.control,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.ruleStrong,
    backgroundColor: color.surface,
    paddingHorizontal: space(3),
    color: color.text,
    fontFamily: font.sans,
    fontSize: 16,
  },
  mono: { fontFamily: font.mono, letterSpacing: 2 },
  button: {
    height: 44,
    paddingHorizontal: space(4),
    borderRadius: radius.control,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.ruleStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primary: { backgroundColor: color.primary, borderColor: color.primary },
  quiet: { borderColor: 'transparent', paddingHorizontal: space(2) },
  danger: { borderColor: color.accent },
  pressed: { backgroundColor: 'rgba(231,229,223,0.06)' },
  disabled: { opacity: 0.4 },
  buttonText: { fontFamily: font.sansMedium, fontSize: 15, color: color.text },
  primaryText: { color: color.onPrimary },
  dangerText: { color: color.accentInk },
  apple: { height: 44 },
  or: { flexDirection: 'row', alignItems: 'center', gap: space(3), marginVertical: space(1) },
  orRule: { flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: color.rule },
  orText: { fontFamily: font.sans, fontSize: 13, color: color.text3 },
});
