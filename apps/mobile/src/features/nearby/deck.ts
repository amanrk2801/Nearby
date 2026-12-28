import { type Card, deckSchema } from '@nearby/contracts';
import { type QueryClient, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, request } from '@/services/api';

const DECK = ['deck'];
/** Fetch more when this few cards are left. */
const LOW = 5;
/** People already answered since Nearby was switched on. */
export const answered = new Set<string>();

const held = (queryClient: QueryClient) => queryClient.getQueryData<Card[]>(DECK) ?? [];

/** The cards on this phone, topped up as they run out. */
export function useDeck() {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: DECK,
    staleTime: Infinity,
    queryFn: async ({ signal }) => {
      const exclude = held(queryClient).map((card) => card.id);
      try {
        const { items } = await request('/v1/nearby/deck', {
          method: 'POST',
          body: { exclude },
          response: deckSchema,
          signal,
        });
        // Read again: cards may have been answered while this was on its way.
        const known = new Set([...exclude, ...answered]);
        return [...held(queryClient), ...items.filter((card) => !known.has(card.id))];
      } catch (error) {
        // It ran out, or was switched off on another phone.
        if (error instanceof ApiError && error.code === 'NEARBY_INACTIVE') {
          void queryClient.invalidateQueries({ queryKey: ['nearby'] });
        }
        throw error;
      }
    },
    // People come and go, so an empty deck keeps looking.
    refetchInterval: ({ state }) => (state.data?.length === 0 ? 60_000 : false),
  });
}

export function removeCard(queryClient: QueryClient, id: string): void {
  answered.add(id);
  const before = held(queryClient);
  const left = before.filter((card) => card.id !== id);
  if (left.length === before.length) return;
  queryClient.setQueryData(DECK, left);
  if (left.length <= LOW) void queryClient.invalidateQueries({ queryKey: DECK });
}

/** After an answer that could not be sent. */
export function putCardBack(queryClient: QueryClient, card: Card): void {
  answered.delete(card.id);
  queryClient.setQueryData(DECK, [
    card,
    ...held(queryClient).filter((other) => other.id !== card.id),
  ]);
}

export function clearDeck(queryClient: QueryClient): void {
  answered.clear();
  queryClient.removeQueries({ queryKey: DECK });
}
