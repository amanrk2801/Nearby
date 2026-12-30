import {
  type ConsentPurpose,
  type Preferences,
  consentNoticeSchema,
  consentsSchema,
  deletionSchema,
  interestsSchema,
  type Me,
  meSchema,
  myProfileSchema,
  otpRequestedSchema,
  preferencesSchema,
  type ProfileInput,
} from '@nearby/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { homeZone } from '@/features/nearby/home-zone';
import { ApiError, endSession, publicRequest, request } from '@/services/api';

export const useMe = () =>
  useQuery({
    queryKey: ['me'],
    queryFn: ({ signal }) => request('/v1/me', { response: meSchema, signal }),
    // Nothing tells the phone that the team has approved a photo, so it asks.
    refetchInterval: ({ state }) => isInReview(state.data) && 30_000,
  });

const isInReview = (me: Me | undefined) =>
  me?.status === 'onboarding' && me.onboarding.length === 0;

/** Everything is filled in, but nobody can see this person yet. Other people are off limits. */
export const useInReview = () => isInReview(useMe().data);

export const useMyProfile = () =>
  useQuery({
    queryKey: ['profile'],
    queryFn: ({ signal }) => request('/v1/me/profile', { response: myProfileSchema, signal }),
  });

export const useConsentNotice = (purpose: ConsentPurpose) =>
  useQuery({
    queryKey: ['consent-notice', purpose],
    queryFn: ({ signal }) =>
      publicRequest(`/v1/consent-notice?purpose=${purpose}`, {
        response: consentNoticeSchema,
        signal,
      }),
  });

export const useConsents = () =>
  useQuery({
    queryKey: ['consents'],
    queryFn: ({ signal }) => request('/v1/me/consents', { response: consentsSchema, signal }),
  });

/** Runs a change, then reloads everything it can affect. Busy until the new state has arrived. */
function useAccountChange<T>(change: (value: T) => Promise<unknown>) {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn: change, onSettled: () => queryClient.invalidateQueries() });
}

export const useGiveConsent = () =>
  useAccountChange((body: { purpose: ConsentPurpose; noticeVersion: string }) =>
    request('/v1/me/consents', { method: 'POST', body }),
  );

export const useWithdrawConsent = () =>
  useAccountChange((purpose: ConsentPurpose) =>
    request(`/v1/me/consents/${purpose}`, { method: 'DELETE' }),
  );

export const useSetBirthDate = () =>
  useAccountChange((birthDate: string) =>
    request('/v1/me/birth-date', { method: 'POST', body: { birthDate } }),
  );

export const useSaveProfile = () =>
  useAccountChange((body: ProfileInput) =>
    request('/v1/me/profile', { method: 'PUT', body, response: myProfileSchema }),
  );

export const useInterestCatalogue = () =>
  useQuery({
    queryKey: ['interest-catalogue'],
    queryFn: ({ signal }) => request('/v1/interests', { response: interestsSchema, signal }),
  });

export const useMyInterests = () =>
  useQuery({
    queryKey: ['interests'],
    queryFn: ({ signal }) => request('/v1/me/interests', { response: interestsSchema, signal }),
  });

export const useSaveInterests = () =>
  useAccountChange((ids: number[]) =>
    request('/v1/me/interests', { method: 'PUT', body: { ids }, response: interestsSchema }),
  );

export const usePreferences = () =>
  useQuery({
    queryKey: ['preferences'],
    queryFn: ({ signal }) => request('/v1/me/preferences', { response: preferencesSchema, signal }),
  });

export const useSavePreferences = () =>
  useAccountChange((body: Preferences) =>
    request('/v1/me/preferences', { method: 'PUT', body, response: preferencesSchema }),
  );

export const useSendDeletionCode = () =>
  useMutation({
    mutationFn: () =>
      request('/v1/me/deletion/code', { method: 'POST', response: otpRequestedSchema }),
  });

/** The API signs out every device, so this phone does too. */
export const useDeleteAccount = () =>
  useMutation({
    mutationFn: async (code: string) => {
      await request('/v1/me/deletion', {
        method: 'POST',
        body: { code },
        response: deletionSchema,
      });
      await homeZone.clear();
      await endSession();
    },
  });

export const useKeepAccount = () =>
  useAccountChange(() => request('/v1/me/deletion', { method: 'DELETE' }));

export const useSignOut = () =>
  useMutation({
    mutationFn: async () => {
      try {
        await request('/v1/auth/logout', { method: 'POST' });
      } catch (error) {
        // An already ended session is signed out. Otherwise say so: the session is still open.
        if (!(error instanceof ApiError) || error.code !== 'UNAUTHENTICATED') throw error;
      }
      await endSession();
    },
  });
