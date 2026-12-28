import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { Screen } from '@/components/screen';
import { useKeepAccount, useSignOut } from './api';

/** Shown on signing in again while the account waits to be erased. */
export function DeletionPending({ at }: { at: string }) {
  const keep = useKeepAccount();
  const signOut = useSignOut();
  const error = keep.error ?? signOut.error;
  const date = new Date(at).toLocaleDateString('en-IN', { dateStyle: 'long' });
  return (
    <Screen
      footer={
        <>
          {error && (
            <AppText variant="small" color="negative" accessibilityRole="alert">
              {error.message}
            </AppText>
          )}
          <Button
            label="Keep my account"
            busy={keep.isPending}
            onPress={() => {
              keep.mutate(undefined);
            }}
          />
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
      <AppText variant="title">Your account will be deleted</AppText>
      <AppText>Everything in it is erased on {date}.</AppText>
      <AppText color="textMuted">
        Until then nobody can see you. Keep your account to pick up where you left off.
      </AppText>
    </Screen>
  );
}
