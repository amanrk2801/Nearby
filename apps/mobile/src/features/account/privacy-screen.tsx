import type { ConsentPurpose } from '@nearby/contracts';
import { useRouter } from 'expo-router';
import { ActivityIndicator, Alert, View } from 'react-native';
import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { Row } from '@/components/row';
import { Screen } from '@/components/screen';
import { spacing } from '@/theme';
import { useConsentNotice, useConsents, useWithdrawConsent } from './api';
import { Notice } from './notice';

const CONSEQUENCE: Record<ConsentPurpose, string> = {
  core_service:
    'You won’t be able to use Nearby until you agree again. This does not delete your information.',
  selfie_verification: 'You lose the verified badge.',
  location_discovery: 'Nearby Mode switches off, and stays off until you agree again.',
};

export function PrivacyScreen() {
  const router = useRouter();
  const consents = useConsents();
  return (
    <Screen edges={['bottom', 'left', 'right']}>
      <AppText variant="title">Privacy</AppText>
      <Row
        label="Hide near home"
        onPress={() => {
          router.push('/near-home');
        }}
      />
      <Row
        label="Get a copy of your information"
        onPress={() => {
          router.push('/export-data');
        }}
      />
      {consents.isPending && <ActivityIndicator />}
      {consents.error && <AppText color="negative">{consents.error.message}</AppText>}
      {consents.data?.items.map((item) => (
        <Agreement key={item.purpose} {...item} />
      ))}
    </Screen>
  );
}

interface AgreementProps {
  purpose: ConsentPurpose;
  noticeVersion: string;
  grantedAt: string;
}

function Agreement({ purpose, noticeVersion, grantedAt }: AgreementProps) {
  const router = useRouter();
  const notice = useConsentNotice(purpose);
  const withdraw = useWithdrawConsent();
  const error = withdraw.error ?? notice.error;

  const confirm = () => {
    Alert.alert('Withdraw your agreement?', CONSEQUENCE[purpose], [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Withdraw',
        style: 'destructive',
        onPress: () => {
          withdraw.mutate(purpose, {
            onSuccess: () => {
              if (purpose === 'core_service') router.dismissTo('/nearby');
            },
          });
        },
      },
    ]);
  };

  return (
    <View style={{ gap: spacing.md }}>
      {notice.data && <AppText variant="strong">{notice.data.title}</AppText>}
      <AppText variant="small" color="positive">
        You agreed on {new Date(grantedAt).toLocaleDateString('en-IN', { dateStyle: 'medium' })},
        version {noticeVersion}
      </AppText>
      {notice.data ? <Notice notice={notice.data} /> : !error && <ActivityIndicator />}
      {error && (
        <AppText variant="small" color="negative" accessibilityRole="alert">
          {error.message}
        </AppText>
      )}
      <Button kind="quiet" label="Withdraw agreement" busy={withdraw.isPending} onPress={confirm} />
    </View>
  );
}
