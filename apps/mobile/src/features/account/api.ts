import {
  type ConsentPurpose,
  consentNoticeSchema,
  consentsSchema,
  meSchema,
  myProfileSchema,
  type ProfileInput,
} from '@nearby/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, endSession, publicRequest, request } from '@/services/api';

export const useMe = () =>
  useQuery({
    queryKey: ['me'],
    queryFn: ({ signal }) => request('/v1/me', { response: meSchema, signal }),
  });

export const useMyProfile = () =>
  useQuery({
    queryKey: ['profile'],
    queryFn: ({ signal }) => request('/v1/me/profile', { response: myProfileSchema, signal }),
  });

export const useConsentNotice = () =>
  useQuery({
    queryKey: ['consent-notice'],
    queryFn: ({ signal }) =>
      publicRequest('/v1/consent-notice', { response: consentNoticeSchema, signal }),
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
