import { type AuthSession, authSessionsSchema } from '@nearby/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { Screen } from '@/components/screen';
import { ApiError, endSession, request } from '@/services/api';
import { radius, spacing, useTheme } from '@/theme';

/** Account basics. The profile itself arrives with Phase 2. */
export function ProfileScreen() {
  const theme = useTheme();
  const router = useRouter();
  const queryClient = useQueryClient();
  const sessions = useQuery({
    queryKey: ['sessions'],
    queryFn: ({ signal }) => request('/v1/auth/sessions', { response: authSessionsSchema, signal }),
  });
  const endOther = useMutation({
    mutationFn: (id: string) => request(`/v1/auth/sessions/${id}`, { method: 'DELETE' }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['sessions'] }),
  });
  const signOut = useMutation({
    mutationFn: async () => {
      try {
        await request('/v1/auth/logout', { method: 'POST' });
      } catch (error) {
        // An already ended session is signed out. Otherwise say so: the session is still open.
        if (!(error instanceof ApiError) || error.code !== 'UNAUTHENTICATED') throw error;
      }
      await endSession();
    },
  });
  const problem = signOut.error ?? endOther.error;

  return (
    <Screen edges={['top', 'left', 'right']}>
      <AppText variant="title">Profile</AppText>
      <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
        <AppText variant="strong">Signed-in devices</AppText>
        {sessions.isPending && <AppText color="textMuted">Loading…</AppText>}
        {sessions.isError && (
          <>
            <AppText color="negative">{sessions.error.message}</AppText>
            <Button kind="quiet" label="Try again" onPress={() => void sessions.refetch()} />
          </>
        )}
        {sessions.data?.items.map((session) => (
          <Device
            key={session.id}
            session={session}
            busy={endOther.isPending && endOther.variables === session.id}
            onSignOut={() => {
              endOther.mutate(session.id);
            }}
          />
        ))}
      </View>
      {problem && (
        <AppText variant="small" color="negative" accessibilityRole="alert">
          {problem.message}
        </AppText>
      )}
      <Button
        kind="quiet"
        label="Sign out"
        busy={signOut.isPending}
        onPress={() => {
          signOut.mutate();
        }}
      />
      {__DEV__ && (
        <Button
          kind="quiet"
          label="Connection check (development)"
          onPress={() => {
            router.push('/status');
          }}
        />
      )}
    </Screen>
  );
}

interface DeviceProps {
  session: AuthSession;
  busy: boolean;
  onSignOut: () => void;
}

function Device({ session, busy, onSignOut }: DeviceProps) {
  const since = new Date(session.createdAt).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
  });
  return (
    <View style={styles.device}>
      <View style={styles.deviceText}>
        <AppText>{session.deviceLabel ?? 'Unknown device'}</AppText>
        <AppText variant="small" color={session.current ? 'positive' : 'textMuted'}>
          {session.current ? 'This device' : `Signed in ${since}`}
        </AppText>
      </View>
      {!session.current && (
        <Button kind="quiet" label="Sign out device" busy={busy} onPress={onSignOut} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: radius.lg, padding: spacing.md, gap: spacing.sm },
  device: { flexDirection: 'row', alignItems: 'center', minHeight: 56 },
  deviceText: { flex: 1 },
});
