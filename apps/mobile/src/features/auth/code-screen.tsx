import { OTP_LENGTH } from '@nearby/contracts';
import { useMutation } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { Screen } from '@/components/screen';
import { ApiError } from '@/services/api';
import { radius, spacing, useTheme } from '@/theme';
import { requestCode, signIn } from './api';
import { waitMessage } from './messages';
import { formatPhone } from './phone';

interface Props {
  phone: string;
  resendAfterSeconds: number;
  /** Which code this is. The API wants it back with the digits. */
  challengeId: string;
}

export function CodeScreen({ phone, resendAfterSeconds, challengeId: first }: Props) {
  const theme = useTheme();
  const [code, setCode] = useState('');
  const [challengeId, setChallengeId] = useState(first);
  const [wait, restartWait] = useCountdown(resendAfterSeconds);

  const verify = useMutation({
    mutationFn: (value: string) => signIn(phone, value, challengeId),
    onError: () => {
      setCode('');
    },
  });
  const resend = useMutation({
    mutationFn: () => requestCode(phone),
    onSuccess: (result) => {
      verify.reset();
      setCode('');
      setChallengeId(result.challengeId);
      restartWait(result.resendAfterSeconds);
    },
    onError: (error) => {
      if (error instanceof ApiError && error.retryAfterSeconds)
        restartWait(error.retryAfterSeconds);
    },
  });

  const change = (text: string) => {
    // Ignored rather than disabled: disabling the input would close the keyboard.
    if (verify.isPending) return;
    const digits = text.replace(/\D/g, '').slice(0, OTP_LENGTH);
    setCode(digits);
    if (verify.isError) verify.reset();
    if (digits.length === OTP_LENGTH) verify.mutate(digits);
  };

  const error = verify.error ?? resend.error;
  const problem =
    error instanceof ApiError && error.retryAfterSeconds !== undefined
      ? waitMessage(error.retryAfterSeconds)
      : error?.message;

  return (
    <Screen
      edges={['bottom', 'left', 'right']}
      footer={
        <Button
          kind="quiet"
          label={wait > 0 ? `Send a new code in ${wait}s` : 'Send a new code'}
          disabled={wait > 0}
          busy={resend.isPending}
          onPress={() => {
            resend.mutate();
          }}
        />
      }
    >
      <AppText variant="title">Enter your code</AppText>
      <AppText color="textMuted">Sent to {formatPhone(phone)}</AppText>
      <View style={styles.cells}>
        {Array.from({ length: OTP_LENGTH }, (_, index) => (
          <View
            key={index}
            style={[
              styles.cell,
              {
                backgroundColor: theme.surface,
                borderColor: problem
                  ? theme.negative
                  : index === code.length
                    ? theme.accent
                    : theme.border,
              },
            ]}
          >
            <AppText variant="title">{code[index] ?? ''}</AppText>
          </View>
        ))}
        {/* One real input covers the boxes, so paste, SMS autofill and screen readers all work. */}
        <TextInput
          accessibilityLabel="6-digit code"
          autoComplete="one-time-code"
          autoFocus
          caretHidden
          keyboardType="number-pad"
          onChangeText={change}
          style={styles.input}
          textContentType="oneTimeCode"
          value={code}
        />
      </View>
      {problem ? (
        <AppText variant="small" color="negative" accessibilityRole="alert">
          {problem}
        </AppText>
      ) : (
        <AppText variant="small" color="textMuted" accessibilityLiveRegion="polite">
          {verify.isPending
            ? 'Checking…'
            : __DEV__
              ? 'Development build: the code is in the API terminal.'
              : ' '}
        </AppText>
      )}
    </Screen>
  );
}

/** Seconds left, and a function that starts again. */
function useCountdown(initial: number): [number, (seconds: number) => void] {
  const [endsAt, setEndsAt] = useState(() => Date.now() + initial * 1000);
  const [now, setNow] = useState(() => Date.now());
  const left = Math.max(0, Math.ceil((endsAt - now) / 1000));
  const running = left > 0;
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => {
      setNow(Date.now());
    }, 500);
    return () => {
      clearInterval(timer);
    };
  }, [running, endsAt]);
  return [
    left,
    (seconds) => {
      setNow(Date.now());
      setEndsAt(Date.now() + seconds * 1000);
    },
  ];
}

const styles = StyleSheet.create({
  cells: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
  cell: {
    flex: 1,
    height: 60,
    borderWidth: 1.5,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Nearly invisible rather than hidden: a fully transparent input is ignored by some autofill.
  input: { ...StyleSheet.absoluteFill, opacity: 0.02 },
});
