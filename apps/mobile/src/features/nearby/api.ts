import {
  type NearbySession,
  nearbySessionSchema,
  type NearbyStart,
  nearbyStatusSchema,
} from '@nearby/contracts';
import { type QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { request } from '@/services/api';
import { clearDeck } from './deck';
import { locateCell } from './locate';

const STATUS = ['nearby'];

export const useNearbyStatus = () =>
  useQuery({
    queryKey: STATUS,
    queryFn: async ({ signal }) =>
      (await request('/v1/nearby/session', { response: nearbyStatusSchema, signal })).session,
  });

export type NearbyChoices = Pick<NearbyStart, 'radiusM' | 'intents' | 'durationMinutes'>;

export function useStartNearby() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (choices: NearbyChoices) =>
      request('/v1/nearby/session', {
        method: 'PUT',
        body: { ...choices, ...(await locateCell({ ask: true })) } satisfies NearbyStart,
        response: nearbySessionSchema,
      }),
    onSuccess: (session) => {
      clearDeck(queryClient);
      queryClient.setQueryData<NearbySession | null>(STATUS, session);
    },
  });
}

export async function leaveNearby(queryClient: QueryClient): Promise<void> {
  await request('/v1/nearby/session', { method: 'DELETE' });
  queryClient.setQueryData<NearbySession | null>(STATUS, null);
  clearDeck(queryClient);
}

export function useStopNearby() {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn: () => leaveNearby(queryClient) });
}
