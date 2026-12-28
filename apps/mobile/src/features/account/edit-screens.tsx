import type { UseQueryResult } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { ActivityIndicator } from 'react-native';
import { Button } from '@/components/button';
import { Page } from '@/components/page';
import { useMyProfile, usePreferences } from './api';
import { InterestsForm } from './interests-form';
import { PreferencesForm } from './preferences-form';
import { ProfileForm } from './profile-form';

/** A form starts from the saved values, so it waits until they are here. */
function Loaded<T>({
  title,
  query,
  children,
}: {
  title: string;
  query: UseQueryResult<T>;
  children: (data: T) => ReactNode;
}) {
  if (query.data !== undefined) return children(query.data);
  return (
    <Page
      title={title}
      error={query.error}
      action={query.error && <Button label="Try again" onPress={() => void query.refetch()} />}
    >
      {!query.error && <ActivityIndicator />}
    </Page>
  );
}

export function EditProfileScreen() {
  const router = useRouter();
  return (
    <Loaded title="About you" query={useMyProfile()}>
      {(profile) => <ProfileForm frame={Page} profile={profile} onSaved={router.back} />}
    </Loaded>
  );
}

export function EditPreferencesScreen() {
  const router = useRouter();
  return (
    <Loaded title="Who do you want to meet?" query={usePreferences()}>
      {(preferences) => (
        <PreferencesForm frame={Page} preferences={preferences} onSaved={router.back} />
      )}
    </Loaded>
  );
}

export function EditInterestsScreen() {
  const router = useRouter();
  return <InterestsForm frame={Page} onSaved={router.back} />;
}
