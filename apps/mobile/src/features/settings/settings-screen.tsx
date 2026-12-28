import type { Settings } from '@nearby/contracts';
import { ActivityIndicator } from 'react-native';
import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { Page } from '@/components/page';
import { SwitchRow } from '@/components/switch-row';
import { useChangeSettings, useSettings } from './api';

const PRIVACY: [keyof Settings, string, string][] = [
  [
    'showOnlineStatus',
    'Show when I’m online',
    'Only to your matches. If off, you don’t see theirs.',
  ],
  ['sendReadReceipts', 'Show when I’ve read a message', 'If off, you don’t see theirs.'],
];
const NOTIFY: [keyof Settings, string][] = [
  ['notifyMessages', 'New messages'],
  ['notifyMatches', 'New matches'],
  ['notifySessionExpiry', 'Nearby is about to switch off'],
];

export function SettingsScreen() {
  const { data: settings, error, refetch } = useSettings();
  const change = useChangeSettings();
  const row = (key: keyof Settings, label: string, hint?: string) =>
    settings && (
      <SwitchRow
        key={key}
        label={label}
        {...(hint && { hint })}
        value={settings[key]}
        onChange={(value) => {
          change.mutate({ [key]: value });
        }}
      />
    );
  return (
    <Page
      title="Chat and notifications"
      error={change.error ?? error}
      action={error && !settings && <Button label="Try again" onPress={() => void refetch()} />}
    >
      {!settings && !error && <ActivityIndicator accessibilityLabel="Loading" />}
      {settings && (
        <>
          <AppText variant="strong">Chat</AppText>
          {PRIVACY.map((item) => row(...item))}
          <AppText variant="strong">Notify me about</AppText>
          {NOTIFY.map((item) => row(...item))}
          <AppText variant="small" color="textMuted">
            Notifications never show names or what someone wrote.
          </AppText>
        </>
      )}
    </Page>
  );
}
