import { notificationsSchema, type Settings, settingsSchema } from '@nearby/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { request } from '@/services/api';

const SETTINGS = ['settings'];

export const useSettings = () =>
  useQuery({
    queryKey: SETTINGS,
    queryFn: ({ signal }) => request('/v1/me/settings', { response: settingsSchema, signal }),
  });

export function useChangeSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (change: Partial<Settings>) =>
      request('/v1/me/settings', { method: 'PATCH', body: change, response: settingsSchema }),
    // A switch has to move at once. It moves back if saving fails.
    onMutate: (change) => {
      const before = queryClient.getQueryData<Settings>(SETTINGS);
      queryClient.setQueryData<Settings>(SETTINGS, (now) => now && { ...now, ...change });
      return before;
    },
    onError: (_error, _change, before) => {
      queryClient.setQueryData(SETTINGS, before);
    },
    onSuccess: (settings) => {
      queryClient.setQueryData(SETTINGS, settings);
      // Whether others are online, and have read, depends on these.
      void queryClient.invalidateQueries({ queryKey: ['matches'] });
      void queryClient.invalidateQueries({ queryKey: ['messages'] });
    },
  });
}

export const useNotifications = () =>
  useQuery({
    queryKey: ['notifications'],
    queryFn: ({ signal }) =>
      request('/v1/notifications', { response: notificationsSchema, signal }),
  });

export function useMarkNotificationsRead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => request('/v1/notifications/read', { method: 'POST' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['notifications'] }),
  });
}
