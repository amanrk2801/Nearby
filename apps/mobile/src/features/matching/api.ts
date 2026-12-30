import {
  blocksSchema,
  type Matches,
  matchSchema,
  matchesSchema,
  matchProfileSchema,
  type ReportRequest,
  type SwipeDirection,
  swipeResponseSchema,
} from '@nearby/contracts';
import {
  type InfiniteData,
  type QueryClient,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { request } from '@/services/api';
import { useInReview } from '../account/api';
import { removeCard } from '../nearby/deck';

export const MATCHES = ['matches'];

export const useMatches = () =>
  useInfiniteQuery({
    queryKey: MATCHES,
    enabled: !useInReview(),
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) =>
      request(`/v1/matches${pageParam && `?cursor=${pageParam}`}`, {
        response: matchesSchema,
        signal,
      }),
    getNextPageParam: (page) => page.nextCursor,
  });

export function useMatch(id: string) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: [...MATCHES, id],
    queryFn: ({ signal }) => request(`/v1/matches/${id}`, { response: matchSchema, signal }),
    // Usually it was just opened from the list.
    initialData: () =>
      queryClient
        .getQueryData<InfiniteData<Matches>>(MATCHES)
        ?.pages.flatMap((page) => page.items)
        .find((match) => match.id === id),
    initialDataUpdatedAt: () => queryClient.getQueryState(MATCHES)?.dataUpdatedAt,
  });
}

export const useMatchProfile = (id: string) =>
  useQuery({
    queryKey: ['match', id],
    queryFn: ({ signal }) =>
      request(`/v1/matches/${id}/profile`, { response: matchProfileSchema, signal }),
  });

export function useSwipe() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (answer: { targetId: string; direction: SwipeDirection }) =>
      (
        await request('/v1/swipes', {
          method: 'POST',
          body: answer,
          response: swipeResponseSchema,
        })
      ).match,
    onSuccess: (match) => {
      if (match) void queryClient.invalidateQueries({ queryKey: MATCHES });
    },
  });
}

export function useUnmatch() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => request(`/v1/matches/${id}`, { method: 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: MATCHES }),
  });
}

export function useBlock() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (userId: string) => request('/v1/blocks', { method: 'POST', body: { userId } }),
    onSuccess: (_, userId) => {
      forget(queryClient, userId);
    },
  });
}

export function useReport() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: ReportRequest) => request('/v1/reports', { method: 'POST', body }),
    onSuccess: (_, { userId, block }) => {
      if (block) forget(queryClient, userId);
    },
  });
}

/** Someone who was blocked disappears from this phone too. */
function forget(queryClient: QueryClient, userId: string): void {
  removeCard(queryClient, userId);
  void queryClient.invalidateQueries({ queryKey: MATCHES });
  void queryClient.invalidateQueries({ queryKey: ['blocks'] });
}

export const useBlocks = () =>
  useQuery({
    queryKey: ['blocks'],
    queryFn: ({ signal }) => request('/v1/blocks', { response: blocksSchema, signal }),
  });

export function useUnblock() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (userId: string) => request(`/v1/blocks/${userId}`, { method: 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['blocks'] }),
  });
}
