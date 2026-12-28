import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { Controller, useForm } from 'react-hook-form';
import { StyleSheet, TextInput, View } from 'react-native';
import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { Screen } from '@/components/screen';
import { ApiError } from '@/services/api';
import { fonts, radius, spacing, useTheme } from '@/theme';
import { requestCode } from './api';
import { waitMessage } from './messages';
import { phoneFormSchema } from './phone';

export function PhoneScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { control, handleSubmit, formState } = useForm({
    resolver: zodResolver(phoneFormSchema),
    defaultValues: { phone: '' },
  });
  const send = useMutation({
    mutationFn: ({ phone }: { phone: string }) => requestCode(phone),
    onSuccess: ({ resendAfterSeconds, challengeId }, { phone }) => {
      router.push({
        pathname: '/code',
        params: { phone, challengeId, wait: String(resendAfterSeconds) },
      });
    },
  });
  const submit = handleSubmit((values) => {
    send.mutate(values);
  });
  const problem = formState.errors.phone?.message ?? (send.error && errorText(send.error));

  return (
    <Screen
      edges={['bottom', 'left', 'right']}
      footer={<Button label="Send code" busy={send.isPending} onPress={() => void submit()} />}
    >
      <AppText variant="title">What’s your mobile number?</AppText>
      <AppText color="textMuted">
        We’ll send a 6-digit code to check it’s yours. Other people never see your number.
      </AppText>
      <Controller
        control={control}
        name="phone"
        render={({ field }) => (
          <View
            style={[
              styles.field,
              {
                backgroundColor: theme.surface,
                borderColor: problem ? theme.negative : theme.border,
              },
            ]}
          >
            <AppText variant="strong" style={styles.prefix}>
              +91
            </AppText>
            <TextInput
              accessibilityLabel="Mobile number"
              autoComplete="tel"
              autoFocus
              keyboardType="phone-pad"
              maxLength={16}
              onBlur={field.onBlur}
              onChangeText={(text) => {
                if (send.isError) send.reset();
                field.onChange(text);
              }}
              onSubmitEditing={() => void submit()}
              placeholder="98765 43210"
              placeholderTextColor={theme.textMuted}
              returnKeyType="done"
              style={[styles.input, { color: theme.text }]}
              textContentType="telephoneNumber"
              value={field.value}
            />
          </View>
        )}
      />
      {problem ? (
        <AppText variant="small" color="negative" accessibilityRole="alert">
          {problem}
        </AppText>
      ) : null}
    </Screen>
  );
}

function errorText(error: Error): string {
  if (error instanceof ApiError && error.retryAfterSeconds !== undefined) {
    return waitMessage(error.retryAfterSeconds);
  }
  return error.message;
}

const styles = StyleSheet.create({
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1.5,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    minHeight: 60,
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  prefix: { fontSize: 20, lineHeight: 28 },
  input: { flex: 1, fontFamily: fonts.strong, fontSize: 20, paddingVertical: spacing.sm },
});
