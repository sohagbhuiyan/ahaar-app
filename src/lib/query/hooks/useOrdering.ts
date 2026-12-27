/**
 * Whether the kitchen is taking menu-item (ASAP) orders right now.
 *
 * Public read, outside `PRIVATE_QUERY_ROOTS`. Re-checked every minute while a
 * screen uses it, so an open checkout notices closing time.
 */
import { useQuery } from '@tanstack/react-query';

import { getOrderingStatus } from '../../api/endpoints/ordering';

export const ORDERING_STATUS_KEY = ['ordering', 'status'] as const;

export function useOrderingStatus() {
  return useQuery({
    queryKey: ORDERING_STATUS_KEY,
    queryFn: getOrderingStatus,
    staleTime: 60_000,
    // The API refuses an order placed after closing anyway.
    refetchInterval: 5 * 60_000,
  });
}
