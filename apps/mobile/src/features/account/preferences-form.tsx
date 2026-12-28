import { zodResolver } from '@hookform/resolvers/zod';
import { MIN_AGE, type Preferences, preferencesSchema } from '@nearby/contracts';
import type { ComponentType } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { StyleSheet, View } from 'react-native';
import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { MultiChoice } from '@/components/choice';
import type { PageProps } from '@/components/page';
import { TextField } from '@/components/text-field';
import { spacing } from '@/theme';
import { useSavePreferences } from './api';
import { PEOPLE } from './genders';
import { INTENTS } from './intents';

interface Props {
  frame: ComponentType<PageProps>;
  preferences?: Preferences;
  onSaved?: () => void;
}

export function PreferencesForm({ frame: Frame, preferences, onSaved }: Props) {
  const save = useSavePreferences();
  const { control, handleSubmit, formState } = useForm<Preferences>({
    resolver: zodResolver(preferencesSchema),
    defaultValues: preferences ?? { intents: [], interestedIn: [], ageMin: MIN_AGE, ageMax: 40 },
  });
  const { errors } = formState;
  const submit = handleSubmit((values) => {
    save.mutate(values, { onSuccess: onSaved });
  });
  const age = (name: 'ageMin' | 'ageMax', label: string) => (
    <View style={styles.fill}>
      <Controller
        control={control}
        name={name}
        render={({ field }) => (
          <TextField
            label={label}
            error={errors[name]?.message}
            keyboardType="number-pad"
            maxLength={3}
            onBlur={field.onBlur}
            onChangeText={(text) => {
              const digits = text.replace(/\D/g, '');
              field.onChange(digits === '' ? NaN : Number(digits));
            }}
            value={Number.isNaN(field.value) ? '' : String(field.value)}
          />
        )}
      />
    </View>
  );

  return (
    <Frame
      title="Who do you want to meet?"
      error={save.error}
      action={<Button label="Save choices" busy={save.isPending} onPress={() => void submit()} />}
    >
      <AppText color="textMuted">
        This works both ways: you see only people whose choices include you too.
      </AppText>
      <Controller
        control={control}
        name="intents"
        render={({ field }) => (
          <MultiChoice
            label="I’m open to"
            options={INTENTS}
            value={field.value}
            onChange={field.onChange}
            error={errors.intents?.message}
          />
        )}
      />
      <Controller
        control={control}
        name="interestedIn"
        render={({ field }) => (
          <MultiChoice
            label="Show me"
            options={PEOPLE}
            value={field.value}
            onChange={field.onChange}
            error={errors.interestedIn?.message}
          />
        )}
      />
      <View style={styles.ages}>
        {age('ageMin', 'Youngest age')}
        {age('ageMax', 'Oldest age')}
      </View>
    </Frame>
  );
}

const styles = StyleSheet.create({
  ages: { flexDirection: 'row', gap: spacing.md },
  fill: { flex: 1 },
});
