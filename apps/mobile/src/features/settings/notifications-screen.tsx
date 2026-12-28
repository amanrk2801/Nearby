import type { AppNotification } from '@nearby/contracts';
import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { ActivityIndicator } from 'react-native';
import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { Page } from '@/components/page';
import { Row } from '@/components/row';
import { dayOf } from '../chat/dates';
import { useMarkNotificationsRead, useNotifications } from './api';

const TEXT: Record<AppNotification['type'], string> = {
  match: 'You have a new match',
  verified: 'You now have the verified badge',
  warning: 'Our team has warned you about how you use Nearby. Please be kind and honest',
  report_handled: 'We’ve dealt with your report. Thank you for telling us',
  photo_rejected: 'One of your photos can’t be shown',
};

export function NotificationsScreen() {
  const router = useRouter();
  const { data, error, refetch } = useNotifications();
  const { mutate: markRead } = useMarkNotificationsRead();
  const unread = data?.unread ?? 0;
  useEffect(() => {
    if (unread > 0) markRead();
  }, [unread, markRead]);

  return (
    <Page
      title="Notifications"
      error={error}
      action={error && !data && <Button label="Try again" onPress={() => void refetch()} />}
    >
      {!data && !error && <ActivityIndicator accessibilityLabel="Loading" />}
      {data?.items.length === 0 && <AppText color="textMuted">Nothing yet.</AppText>}
      {data?.items.map((item) => (
        <Row
          key={item.id}
          label={TEXT[item.type]}
          value={dayOf(item.createdAt)}
          onPress={() => {
            if (item.matchId) router.push({ pathname: '/chat/[id]', params: { id: item.matchId } });
            else router.dismissTo('/profile');
          }}
        />
      ))}
    </Page>
  );
}
