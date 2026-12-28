import { zodResolver } from '@hookform/resolvers/zod';
import {
  BIO_MAX,
  type Gender,
  type MyProfile,
  NAME_MAX,
  OCCUPATION_MAX,
  type ProfileInput,
  profileInputSchema,
} from '@nearby/contracts';
import type { ComponentType } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { StyleSheet, Switch, View } from 'react-native';
import type { z } from 'zod';
import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { Choice } from '@/components/choice';
import type { PageProps } from '@/components/page';
import { TextField } from '@/components/text-field';
import { spacing, useTheme } from '@/theme';
import { useSaveProfile } from './api';
import { GENDERS } from './genders';

interface Props {
  frame: ComponentType<PageProps>;
  profile?: MyProfile;
  onSaved?: () => void;
}

/** Creates or edits the profile, inside an onboarding step or a page. */
export function ProfileForm({ frame: Frame, profile, onSaved }: Props) {
  const theme = useTheme();
  const save = useSaveProfile();
  const { control, handleSubmit, formState } = useForm<
    z.input<typeof profileInputSchema>,
    unknown,
    ProfileInput
  >({
    resolver: zodResolver(profileInputSchema),
    defaultValues: profile ?? {
      displayName: '',
      bio: '',
      occupation: '',
      showOccupation: true,
    },
  });
  const { errors } = formState;
  const submit = handleSubmit((values) => {
    save.mutate(values, { onSuccess: onSaved });
  });

  return (
    <Frame
      title="About you"
      error={save.error}
      action={<Button label="Save profile" busy={save.isPending} onPress={() => void submit()} />}
    >
      <Controller
        control={control}
        name="displayName"
        render={({ field }) => (
          <TextField
            label="First name"
            hint="Shown on your profile"
            error={errors.displayName?.message}
            autoComplete="given-name"
            maxLength={NAME_MAX}
            onBlur={field.onBlur}
            onChangeText={field.onChange}
            value={field.value}
          />
        )}
      />
      <Controller
        control={control}
        name="gender"
        render={({ field }) => (
          <Choice<Gender>
            label="I am a"
            options={GENDERS}
            value={field.value}
            onChange={field.onChange}
            error={errors.gender && 'Choose one'}
          />
        )}
      />
      <Controller
        control={control}
        name="bio"
        render={({ field }) => (
          <TextField
            label="A little about you (optional)"
            hint="Leave out your phone number and address"
            error={errors.bio?.message}
            maxLength={BIO_MAX}
            multiline
            onBlur={field.onBlur}
            onChangeText={field.onChange}
            value={field.value ?? ''}
          />
        )}
      />
      <Controller
        control={control}
        name="occupation"
        render={({ field }) => (
          <TextField
            label="Work or studies (optional)"
            error={errors.occupation?.message}
            maxLength={OCCUPATION_MAX}
            onBlur={field.onBlur}
            onChangeText={field.onChange}
            value={field.value ?? ''}
          />
        )}
      />
      <Controller
        control={control}
        name="showOccupation"
        render={({ field }) => (
          <View style={styles.switch}>
            <AppText style={styles.fill}>Show work or studies to others</AppText>
            <Switch
              accessibilityLabel="Show work or studies to others"
              onValueChange={field.onChange}
              thumbColor={theme.surface}
              trackColor={{ true: theme.positive, false: theme.textMuted }}
              value={field.value}
            />
          </View>
        )}
      />
    </Frame>
  );
}

const styles = StyleSheet.create({
  switch: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 48 },
  fill: { flex: 1 },
});
