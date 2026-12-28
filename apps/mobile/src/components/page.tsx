import type { ReactNode } from 'react';
import { AppText } from './app-text';
import { Screen } from './screen';

export interface PageProps {
  title: string;
  error?: Error | null;
  /** The main button or buttons, pinned below the content. */
  action?: ReactNode;
  children: ReactNode;
}

/** A screen under a header with a back arrow. */
export function Page({ title, error, action, children }: PageProps) {
  return (
    <Screen
      edges={['bottom', 'left', 'right']}
      footer={
        <>
          {error && (
            <AppText variant="small" color="negative" accessibilityRole="alert">
              {error.message}
            </AppText>
          )}
          {action}
        </>
      }
    >
      <AppText variant="title">{title}</AppText>
      {children}
    </Screen>
  );
}
