import { QueryClient } from '@tanstack/react-query'
import { CACHE_POLICIES } from '#/lib/cache/query-cache-policy'

export function getContext() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: CACHE_POLICIES.SSE_CORE.staleTime,
        gcTime: CACHE_POLICIES.SSE_CORE.gcTime,
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
        refetchOnMount: false,
        retry: (failureCount, error) => {
          const status = (error as { status?: number } | undefined)?.status
          const msg = error instanceof Error ? error.message : String(error)
          if (status === 401 || status === 403 || msg.includes('Unauthorized') || msg.includes('Sesi')) {
            return false
          }
          return failureCount < 2
        },
      },
    },
  })

  return {
    queryClient,
  }
}
export default function TanstackQueryProvider() {}
