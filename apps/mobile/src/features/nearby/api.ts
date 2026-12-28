import {
  type Card,
  deckSchema,
  type NearbyStart,
  type NearbySession,
  nearbySessionSchema,
  nearbyStatusSchema,
} from '@nearby/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, request } from '@/services/api';
import { locateCell } from './locate';

const STATUS = ['nearby'];
const DECK = ['deck'];
/** Fetch more when this few cards are left. */
const LOW = 5;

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
      dealt.clear();
      queryClient.removeQueries({ queryKey: DECK });
      queryClient.setQueryData<NearbySession | null>(STATUS, session);
    },
  });
}

export function useStopNearby() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => request('/v1/nearby/session', { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.setQueryData<NearbySession | null>(STATUS, null);
      queryClient.removeQueries({ queryKey: DECK });
    },
  });
}

/** The cards on this phone, topped up as they run out. */
export function useDeck() {
  const queryClient = useQueryClient();
  const held = () => queryClient.getQueryData<Card[]>(DECK) ?? [];
  const query = useQuery({
    queryKey: DECK,
    staleTime: Infinity,
    queryFn: async ({ signal }) => {
      const exclude = held().map((card) => card.id);
      try {
        const { items } = await request('/v1/nearby/deck', {
          method: 'POST',
          body: { exclude },
          response: deckSchema,
          signal,
        });
        // Read again: cards may have been dealt with while this was on its way.
        const known = new Set([...exclude, ...dealt]);
        return [...held(), ...items.filter((card) => !known.has(card.id))];
      } catch (error) {
        // It ran out, or was switched off on another phone.
        if (error instanceof ApiError && error.code === 'NEARBY_INACTIVE') {
          void queryClient.invalidateQueries({ queryKey: STATUS });
        }
        throw error;
      }
    },
    // People come and go, so an empty deck keeps looking.
    refetchInterval: ({ state }) => (state.data?.length === 0 ? 60_000 : false),
  });

  const remove = (id: string) => {
    dealt.add(id);
    const left = held().filter((card) => card.id !== id);
    queryClient.setQueryData(DECK, left);
    if (left.length <= LOW) void query.refetch();
  };
  const putBack = (card: Card) => {
    dealt.delete(card.id);
    queryClient.setQueryData(DECK, [card, ...held().filter((other) => other.id !== card.id)]);
  };
  return { ...query, remove, putBack };
}
/** People already dealt with since the app started. */
const dealt = new Set<string>();
