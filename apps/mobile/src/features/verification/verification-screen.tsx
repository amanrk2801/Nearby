import type { Verification } from '@nearby/contracts';
import { ActivityIndicator, Linking } from 'react-native';
import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { Page } from '@/components/page';
import { useConsentNotice, useConsents, useGiveConsent } from '../account/api';
import { Notice } from '../account/notice';
import { useStartVerification, useVerification } from './api';

const TEXT: Record<Verification['state'], string> = {
  none: 'A quick selfie shows others that your photos are really you.',
  pending: 'Your selfie is being compared with your photos. We’ll tell you when it’s done.',
  verified:
    'You have the verified badge. If you put a new photo first, you’ll need another selfie.',
  rejected:
    'The selfie didn’t match your photos. Try again in good light, or add a photo that shows your face clearly.',
};

export function VerificationScreen() {
  const { data, error, refetch } = useVerification({ watch: true });
  const consents = useConsents();
  const notice = useConsentNotice('selfie_verification');
  const agree = useGiveConsent();
  const start = useStartVerification();
  const agreed = consents.data?.items.some(({ purpose }) => purpose === 'selfie_verification');
  const loadError = error ?? consents.error ?? (agreed ? null : notice.error);
  const ready = data && consents.data && (agreed === true || notice.data !== undefined);

  const go = async () => {
    try {
      if (!agreed && notice.data) {
        await agree.mutateAsync({
          purpose: notice.data.purpose,
          noticeVersion: notice.data.version,
        });
      }
      const url = await start.mutateAsync();
      if (url) await Linking.openURL(url);
    } catch {
      // Shown from the mutation's own state.
    }
  };

  const label = !agreed
    ? 'I agree, take a selfie'
    : data?.state === 'none'
      ? 'Take a selfie'
      : 'Try again';
  return (
    <Page
      title="Verified badge"
      error={start.error ?? agree.error ?? loadError}
      action={
        loadError ? (
          <Button
            label="Try again"
            onPress={() => void Promise.all([refetch(), consents.refetch(), notice.refetch()])}
          />
        ) : (
          ready &&
          data.available &&
          data.state !== 'verified' && (
            <Button
              kind={data.state === 'pending' ? 'quiet' : 'primary'}
              label={label}
              busy={agree.isPending || start.isPending}
              onPress={() => void go()}
            />
          )
        )
      }
    >
      {!ready && !loadError && <ActivityIndicator accessibilityLabel="Loading" />}
      {ready && (
        <>
          <AppText>{TEXT[data.state]}</AppText>
          {!agreed && data.state !== 'verified' && notice.data && <Notice notice={notice.data} />}
          {!data.available && data.state !== 'verified' && (
            <AppText color="textMuted">Photo checks are not available right now.</AppText>
          )}
        </>
      )}
    </Page>
  );
}
