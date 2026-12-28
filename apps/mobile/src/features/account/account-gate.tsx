import type { ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import type { PageProps } from '@/components/page';
import { Screen } from '@/components/screen';
import { spacing, useTheme } from '@/theme';
import { useMe, useSignOut } from './api';
import { PhotosStep } from '../photos/photos-step';
import { BirthDateStep } from './birth-date-step';
import { ConsentStep } from './consent-step';
import { DeletionPending } from './deletion-pending';
import { InterestsForm } from './interests-form';
import { PreferencesForm } from './preferences-form';
import { ProfileForm } from './profile-form';
import { Step } from './step';
import { Suspended } from './suspended';

const ProfileStep = () => <ProfileForm frame={ProfileFrame} />;
const InterestsStep = () => <InterestsForm frame={InterestsFrame} />;
const PreferencesStep = () => <PreferencesForm frame={PreferencesFrame} />;
const ProfileFrame = (props: PageProps) => <Step step="profile" {...props} />;
const InterestsFrame = (props: PageProps) => <Step step="interests" {...props} />;
const PreferencesFrame = (props: PageProps) => <Step step="preferences" {...props} />;

const STEPS = {
  consent: ConsentStep,
  birth_date: BirthDateStep,
  profile: ProfileStep,
  photos: PhotosStep,
  interests: InterestsStep,
  preferences: PreferencesStep,
};

/** Shows its content only once the API says the account has nothing left to complete. */
export function AccountGate({ children }: { children: ReactNode }) {
  const theme = useTheme();
  const { data: me, error, refetch, isFetching } = useMe();
  const signOut = useSignOut();

  if (me) {
    if (me.deletionAt) return <DeletionPending at={me.deletionAt} />;
    if (me.status === 'suspended') return <Suspended />;
    const step = me.onboarding[0];
    if (step === undefined) return children;
    const Next = STEPS[step];
    return <Next />;
  }
  if (!error || isFetching) {
    return (
      <View style={[styles.middle, { backgroundColor: theme.background }]}>
        <ActivityIndicator accessibilityLabel="Loading" color={theme.text} size="large" />
      </View>
    );
  }
  return (
    <Screen
      footer={
        <>
          <Button label="Try again" onPress={() => void refetch()} />
          <Button
            kind="quiet"
            label="Sign out"
            busy={signOut.isPending}
            onPress={() => {
              signOut.mutate();
            }}
          />
        </>
      }
    >
      <View style={[styles.middle, { gap: spacing.xs }]}>
        <AppText variant="title">Can’t open your account</AppText>
        <AppText color="textMuted">{(signOut.error ?? error).message}</AppText>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({ middle: { flex: 1, justifyContent: 'center' } });
