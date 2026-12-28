import { useRouter } from 'expo-router';
import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { Screen } from '@/components/screen';
import { useSignOut } from './api';

export function Suspended() {
  const router = useRouter();
  const signOut = useSignOut();
  return (
    <Screen
      footer={
        <>
          <Button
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
        </>
      }
    >
      <AppText variant="title">Your account is suspended</AppText>
      <AppText color="textMuted">
        Our team found something against the rules, so other people can’t see you and you can’t use
        Nearby for now.
      </AppText>
      {signOut.error && <AppText color="negative">{signOut.error.message}</AppText>}
    </Screen>
  );
}
