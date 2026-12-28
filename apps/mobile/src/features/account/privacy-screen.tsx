import type { ConsentPurpose } from '@nearby/contracts';
import { useRouter } from 'expo-router';
import { ActivityIndicator, Alert } from 'react-native';
import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { Screen } from '@/components/screen';
import { useConsentNotice, useConsents, useWithdrawConsent } from './api';
import { Notice } from './notice';

export function PrivacyScreen() {
  const router = useRouter();
  const notice = useConsentNotice();
  const consents = useConsents();
  const withdraw = useWithdrawConsent();
  // There is one purpose so far. Each further one will need its own entry here.
  const agreed = consents.data?.items[0];
  const error = withdraw.error ?? notice.error ?? consents.error;

  const confirm = (purpose: ConsentPurpose) => {
    Alert.alert(
      'Withdraw your agreement?',
      'You won’t be able to use Nearby until you agree again. This does not delete your information.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Withdraw',
          style: 'destructive',
          onPress: () => {
            withdraw.mutate(purpose, {
              onSuccess: () => {
                router.dismissTo('/nearby');
              },
            });
          },
        },
      ],
    );
  };

  return (
    <Screen edges={['bottom', 'left', 'right']}>
      <AppText variant="title">Privacy</AppText>
      {agreed && (
        <AppText variant="small" color="positive">
          You agreed on{' '}
          {new Date(agreed.grantedAt).toLocaleDateString('en-IN', { dateStyle: 'medium' })}, version{' '}
          {agreed.noticeVersion}
        </AppText>
      )}
      {notice.data ? <Notice notice={notice.data} /> : !error && <ActivityIndicator />}
      {error && (
        <AppText variant="small" color="negative" accessibilityRole="alert">
          {error.message}
        </AppText>
      )}
      {agreed && (
        <Button
          kind="quiet"
          label="Withdraw agreement"
          busy={withdraw.isPending}
          onPress={() => {
            confirm(agreed.purpose);
          }}
        />
      )}
    </Screen>
  );
}
