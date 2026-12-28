import { onboardingStepSchema, type OnboardingStep } from '@nearby/contracts';
import type { ReactNode } from 'react';
import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { Screen } from '@/components/screen';
import { useSignOut } from './api';

const STEPS = onboardingStepSchema.options;

interface Props {
  step: OnboardingStep;
  title: string;
  error?: Error | null;
  action?: ReactNode;
  children: ReactNode;
}

/** Layout of an onboarding step. Signing out is always possible, for example on a wrong number. */
export function Step({ step, title, error, action, children }: Props) {
  const signOut = useSignOut();
  const problem = error ?? signOut.error;
  return (
    <Screen
      footer={
        <>
          {problem && (
            <AppText variant="small" color="negative" accessibilityRole="alert">
              {problem.message}
            </AppText>
          )}
          {action}
          <Button
            kind="quiet"
            label="Sign out"
            busy={signOut.isPending}
            onPress={() => {
              signOut.mutate();
            }}
          />
        </>
      }
    >
      <AppText variant="small" color="textMuted">
        Step {STEPS.indexOf(step) + 1} of {STEPS.length}
      </AppText>
      <AppText variant="title">{title}</AppText>
      {children}
    </Screen>
  );
}
