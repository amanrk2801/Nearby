import { ageOn, birthDateSchema, todayInIndia } from '@nearby/contracts';
import { useState } from 'react';
import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { TextField } from '@/components/text-field';
import { ApiError } from '@/services/api';
import { useSetBirthDate } from './api';
import { maskDate, toIsoDate } from './date';
import { Step } from './step';

export function BirthDateStep() {
  const [text, setText] = useState('');
  const [problem, setProblem] = useState<string>();
  /** The date waiting for a yes, because it cannot be changed afterwards. */
  const [confirming, setConfirming] = useState<string>();
  const save = useSetBirthDate();

  if (save.error instanceof ApiError && save.error.code === 'UNDERAGE') {
    return (
      <Step step="birth_date" title="Nearby is for adults">
        <AppText color="textMuted">{save.error.message}.</AppText>
      </Step>
    );
  }

  if (confirming !== undefined) {
    const age = ageOn(confirming, todayInIndia());
    return (
      <Step
        step="birth_date"
        title={`You’re ${age}. Is that right?`}
        error={save.error}
        action={
          <>
            <Button
              label={`Yes, I’m ${age}`}
              busy={save.isPending}
              onPress={() => {
                save.mutate(confirming);
              }}
            />
            <Button
              kind="quiet"
              label="Change the date"
              disabled={save.isPending}
              onPress={() => {
                save.reset();
                setConfirming(undefined);
              }}
            />
          </>
        }
      >
        <AppText color="textMuted">
          Your date of birth is {text}. You can’t change it after this.
        </AppText>
      </Step>
    );
  }

  const next = () => {
    const result = birthDateSchema.safeParse(toIsoDate(text));
    if (result.success) setConfirming(result.data);
    else setProblem(result.error.issues[0]?.message);
  };
  return (
    <Step
      step="birth_date"
      title="When were you born?"
      action={<Button label="Continue" onPress={next} />}
    >
      <AppText color="textMuted">
        Nearby is only for people aged 18 or older. Others see your age, never the date.
      </AppText>
      <TextField
        label="Date of birth"
        hint="Day, month, year"
        error={problem}
        autoComplete="birthdate-full"
        autoFocus
        keyboardType="number-pad"
        maxLength={10}
        onChangeText={(value) => {
          setProblem(undefined);
          setText(maskDate(value));
        }}
        onSubmitEditing={next}
        placeholder="DD/MM/YYYY"
        value={text}
      />
    </Step>
  );
}
