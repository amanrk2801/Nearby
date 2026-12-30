import { type Verification, verificationSchema, verificationStartSchema } from '@nearby/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { request } from '@/services/api';
import { useInReview } from '../account/api';

const VERIFICATION = ['verification'];

export const useVerification = ({ watch = false } = {}) =>
  useQuery({
    queryKey: VERIFICATION,
    enabled: !useInReview(),
    queryFn: ({ signal }) =>
      request('/v1/me/verification', { response: verificationSchema, signal }),
    // The provider needs a moment to compare.
    refetchInterval: ({ state }) => watch && state.data?.state === 'pending' && 5000,
  });

/** Gives the page where the selfie is taken, or null when there is nothing to open. */
export function useStartVerification() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () =>
      (await request('/v1/me/verification', { method: 'POST', response: verificationStartSchema }))
        .url,
    onSuccess: () => {
      queryClient.setQueryData<Verification>(
        VERIFICATION,
        (now) => now && { ...now, state: 'pending' },
      );
      return queryClient.invalidateQueries({ queryKey: VERIFICATION });
    },
  });
}
