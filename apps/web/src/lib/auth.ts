import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { PublicUser } from '@enigm/shared';
import { api, ApiError } from './api';

export const meQueryKey = ['auth', 'me'] as const;

/** `null` means signed out — a 401 here is an expected state, not an error. */
export function useMe() {
  return useQuery<PublicUser | null>({
    queryKey: meQueryKey,
    queryFn: async () => {
      try {
        return await api<PublicUser>('/auth/me');
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) return null;
        throw err;
      }
    },
    staleTime: 30_000,
    retry: false,
  });
}

export function useLogout() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api<void>('/auth/logout', { method: 'POST' }),
    onSuccess: () => {
      queryClient.setQueryData(meQueryKey, null);
      queryClient.clear();
    },
  });
}

export const LOGIN_URL = '/api/auth/discord/login';
