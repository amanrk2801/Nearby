import { OTP_LENGTH, otpCodeSchema } from '@nearby/contracts';
import { useState } from 'react';
import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { Page } from '@/components/page';
import { TextField } from '@/components/text-field';
import { useDeleteAccount, useSendDeletionCode } from './api';

export function DeleteAccountScreen() {
  const [code, setCode] = useState('');
  const send = useSendDeletionCode();
  const remove = useDeleteAccount();
  const sent = send.data !== undefined;

  return (
    <Page
      title="Delete your account"
      error={remove.error ?? send.error}
      action={
        <>
          {sent && (
            <Button
              label="Delete my account"
              busy={remove.isPending}
              disabled={!otpCodeSchema.safeParse(code).success}
              onPress={() => {
                remove.mutate(code);
              }}
            />
          )}
          <Button
            kind={sent ? 'quiet' : 'primary'}
            label={sent ? 'Send another code' : 'Send me a code'}
            busy={send.isPending}
            onPress={() => {
              remove.reset();
              send.mutate();
            }}
          />
        </>
      }
    >
      <AppText>
        Other people stop seeing you at once, and you are signed out on every device.
      </AppText>
      <AppText color="textMuted">
        Your photos, matches, messages and profile are erased a few days later. Until then you can
        sign in and keep your account. After that nothing can be brought back.
      </AppText>
      <AppText color="textMuted">
        To make sure it’s you, we send a code to your mobile number.
      </AppText>
      {sent && (
        <TextField
          label="6-digit code"
          autoComplete="sms-otp"
          autoFocus
          keyboardType="number-pad"
          maxLength={OTP_LENGTH}
          onChangeText={setCode}
          value={code}
        />
      )}
    </Page>
  );
}
