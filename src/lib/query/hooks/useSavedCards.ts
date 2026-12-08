/**
 * The customer's saved cards. Read only while signed in; changes refetch the list
 * so the picker never shows a card that was just removed.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import * as savedCardsApi from '../../api/endpoints/savedCards';
import { queryKeys } from '../keys';
import { useIsSignedIn } from './useIsSignedIn';

export function useSavedCards(options: { enabled?: boolean } = {}) {
  const signedIn = useIsSignedIn();

  return useQuery({
    queryKey: queryKeys.savedCards.list(),
    queryFn: savedCardsApi.getSavedCards,
    enabled: signedIn && (options.enabled ?? true),
    // Short: a card the customer just saved on the hosted page should appear on the next visit.
    staleTime: 15 * 1000,
  });
}

export function useSetDefaultCard() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => savedCardsApi.setDefaultSavedCard(id),
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.savedCards.all() }),
  });
}

export function useDeleteSavedCard() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => savedCardsApi.deleteSavedCard(id),
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.savedCards.all() }),
  });
}
