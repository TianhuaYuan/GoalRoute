import { QueryClient } from '@tanstack/react-query';

/**
 * GoalRoute v2 unified TanStack Query client.
 * Server state stays authoritative; writes invalidate matching query keys cleanly.
 */
export function createAppQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 20_000,
        gcTime: 5 * 60_000,
        retry: 1,
        refetchOnWindowFocus: false,
      },
      mutations: {
        retry: 0,
      },
    },
  });
}
