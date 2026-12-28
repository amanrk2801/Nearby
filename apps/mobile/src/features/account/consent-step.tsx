import { ActivityIndicator } from 'react-native';
import { Button } from '@/components/button';
import { useConsentNotice, useGiveConsent } from './api';
import { Notice } from './notice';
import { Step } from './step';

export function ConsentStep() {
  const { data: notice, error, refetch } = useConsentNotice('core_service');
  const agree = useGiveConsent();
  return (
    <Step
      step="consent"
      title={notice?.title ?? 'Your information'}
      error={agree.error ?? error}
      action={
        notice ? (
          <Button
            label="I agree"
            busy={agree.isPending}
            onPress={() => {
              agree.mutate({ purpose: notice.purpose, noticeVersion: notice.version });
            }}
          />
        ) : (
          error && <Button label="Try again" onPress={() => void refetch()} />
        )
      }
    >
      {notice ? <Notice notice={notice} /> : !error && <ActivityIndicator />}
    </Step>
  );
}
