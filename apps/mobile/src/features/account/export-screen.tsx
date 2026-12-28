import { exportSchema, OTP_LENGTH, otpCodeSchema, otpRequestedSchema } from '@nearby/contracts';
import { useMutation } from '@tanstack/react-query';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { useEffect, useState } from 'react';
import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { Page } from '@/components/page';
import { TextField } from '@/components/text-field';
import { request } from '@/services/api';

const copy = () => new File(Paths.cache, 'nearby-my-information.json');
function removeCopy(): void {
  const file = copy();
  if (file.exists) file.delete();
}

export function ExportScreen() {
  const [code, setCode] = useState('');
  // Not deleted straight after sharing: the other app may still be reading it.
  useEffect(() => {
    removeCopy();
    return removeCopy;
  }, []);

  const send = useMutation({
    mutationFn: () =>
      request('/v1/me/export/code', { method: 'POST', response: otpRequestedSchema }),
  });
  const share = useMutation({
    mutationFn: () => Sharing.shareAsync(copy().uri, { mimeType: 'application/json' }),
  });
  const make = useMutation({
    mutationFn: async () => {
      const data = await request('/v1/me/export', {
        method: 'POST',
        body: { code },
        response: exportSchema,
      });
      removeCopy();
      await copy().write(JSON.stringify(data, null, 2));
    },
    // A code works once, so sharing again must not need another.
    onSuccess: () => {
      share.mutate();
    },
  });
  const sent = send.data !== undefined;

  return (
    <Page
      title="Get a copy of your information"
      error={share.error ?? make.error ?? send.error}
      action={
        make.isSuccess ? (
          <Button
            label="Save or share the file"
            busy={share.isPending}
            onPress={() => {
              share.mutate();
            }}
          />
        ) : (
          <>
            {sent && (
              <Button
                label="Make my copy"
                busy={make.isPending}
                disabled={!otpCodeSchema.safeParse(code).success}
                onPress={() => {
                  make.mutate();
                }}
              />
            )}
            <Button
              kind={sent ? 'quiet' : 'primary'}
              label={sent ? 'Send another code' : 'Send me a code'}
              busy={send.isPending}
              onPress={() => {
                make.reset();
                send.mutate();
              }}
            />
          </>
        )
      }
    >
      {make.isSuccess ? (
        <>
          <AppText variant="strong">Your copy is ready</AppText>
          <AppText color="textMuted">
            It holds your phone number and messages, so share it only with yourself. It is removed
            from the app when you leave this screen.
          </AppText>
        </>
      ) : (
        <>
          <AppText>
            One file with your account, profile, preferences, matches, the messages you sent, and
            the rest of what we keep about you.
          </AppText>
          <AppText color="textMuted">
            It leaves out what others wrote. Links to your photos work for a few minutes, so open
            them soon.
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
        </>
      )}
    </Page>
  );
}
