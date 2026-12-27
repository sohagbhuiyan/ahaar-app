/**
 * Whether the kitchen is taking menu-item (ASAP) orders right now.
 *
 * Public read, outside `PRIVATE_QUERY_ROOTS`. The banner and the order screens
 * re-check it every 30 seconds; buttons only read it. Not kept on disk: last
 * night's "closed" must not greet the customer this morning.
 */
import { useQuery } from '@tanstack/react-query';

import { getOrderingStatus } from '../../api/endpoints/ordering';

export const ORDERING_STATUS_KEY = ['ordering', 'status'] as const;

export function useOrderingStatus({ poll = false }: { poll?: boolean } = {}) {
  return useQuery({
    queryKey: ORDERING_STATUS_KEY,
    queryFn: getOrderingStatus,
    staleTime: 20_000,
    // The API refuses an order at once in any case.
    refetchInterval: poll ? 30_000 : false,
    meta: { persist: false },
  });
}
