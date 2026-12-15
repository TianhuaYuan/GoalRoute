import { QueryClient } from '@tanstack/react-query';
import { HttpError } from '../../api/client';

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
        // 4xx（未登录、越权 404、版本冲突 409）重试也不会成功，只重试网络与 5xx
        retry: (failureCount, error) =>
          failureCount < 1 && !(error instanceof HttpError && error.status >= 400 && error.status < 500),
        refetchOnWindowFocus: false,
      },
      mutations: {
        retry: 0,
      },
    },
  });
}
