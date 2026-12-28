import type { ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { Screen } from '@/components/screen';
import { spacing, useTheme } from '@/theme';
import { useMe, useSignOut } from './api';
import { PhotosStep } from '../photos/photos-step';
import { BirthDateStep } from './birth-date-step';
import { ConsentStep } from './consent-step';
import { ProfileStep } from './profile-step';

const STEPS = {
  consent: ConsentStep,
  birth_date: BirthDateStep,
  profile: ProfileStep,
  photos: PhotosStep,
};

/** Shows its content only once the API says the account has nothing left to complete. */
export function AccountGate({ children }: { children: ReactNode }) {
  const theme = useTheme();
  const { data: me, error, refetch, isFetching } = useMe();
  const signOut = useSignOut();

  if (me) {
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
