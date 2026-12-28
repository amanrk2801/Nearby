import { type AuthSession, authSessionsSchema } from '@nearby/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { Row } from '@/components/row';
import { Screen } from '@/components/screen';
import { useMyInterests, useMyProfile, useSignOut } from '@/features/account/api';
import { GENDERS } from '@/features/account/genders';
import { useNotifications } from '@/features/settings/api';
import { PhotoGrid } from '@/features/photos/photo-grid';
import { useVerification } from '@/features/verification/api';
import { request } from '@/services/api';
import { radius, spacing, useTheme } from '@/theme';

const BADGE = {
  none: undefined,
  pending: 'Checking',
  verified: 'Yes',
  rejected: 'Try again',
};

export function ProfileScreen() {
  const theme = useTheme();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { data: profile, error: profileError } = useMyProfile();
  const { data: interests } = useMyInterests();
  const sessions = useQuery({
    queryKey: ['sessions'],
    queryFn: ({ signal }) => request('/v1/auth/sessions', { response: authSessionsSchema, signal }),
  });
  const endOther = useMutation({
    mutationFn: (id: string) => request(`/v1/auth/sessions/${id}`, { method: 'DELETE' }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['sessions'] }),
  });
  const notifications = useNotifications();
  const { data: verification } = useVerification();
  const signOut = useSignOut();
  const problem = signOut.error ?? endOther.error;

  return (
    <Screen edges={['top', 'left', 'right']}>
      <AppText variant="title">
        {profile ? `${profile.displayName}, ${profile.age}` : 'Profile'}
      </AppText>
      {profile && (
        <View>
          <AppText color="textMuted">
            {GENDERS.find((gender) => gender.value === profile.gender)?.label}
          </AppText>
          {profile.occupation && (
            <AppText color="textMuted">
              {profile.occupation}
              {!profile.showOccupation && ' (only you see this)'}
            </AppText>
          )}
          {profile.bio && <AppText>{profile.bio}</AppText>}
          {interests && (
            <AppText color="textMuted">
              {interests.items.map((interest) => interest.label).join(' · ')}
            </AppText>
          )}
        </View>
      )}
      <PhotoGrid />
      {profileError && <AppText color="negative">{profileError.message}</AppText>}
      <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
        <Row
          label="Notifications"
          value={notifications.data?.unread ? `${notifications.data.unread} new` : undefined}
          onPress={() => {
            router.push('/notifications');
          }}
        />
        <Row
          label="Edit profile"
          onPress={() => {
            router.push('/edit-profile');
          }}
        />
        {(verification?.available || verification?.state === 'verified') && (
          <Row
            label="Verified badge"
            value={BADGE[verification.state]}
            onPress={() => {
              router.push('/verification');
            }}
          />
        )}
        <Row
          label="Interests"
          onPress={() => {
            router.push('/edit-interests');
          }}
        />
        <Row
          label="Who you want to meet"
          onPress={() => {
            router.push('/edit-preferences');
          }}
        />
        <Row
          label="Settings"
          onPress={() => {
            router.push('/settings');
          }}
        />
        <Row
          label="Privacy"
          onPress={() => {
            router.push('/privacy');
          }}
        />
        <Row
          label="Blocked people"
          onPress={() => {
            router.push('/blocked');
          }}
        />
      </View>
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
      <Button
        kind="quiet"
        label="Delete account"
        onPress={() => {
          router.push('/delete-account');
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
