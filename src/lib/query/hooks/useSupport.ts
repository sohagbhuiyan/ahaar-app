/**
 * Customer support conversations — list, one thread, open, reply.
 *
 * A thread polls with `after_id` every `meta.poll_seconds` only while its
 * screen is focused and the app is in front (`support.message` pushes cover
 * the rest). A full re-read every 10 minutes keeps the signed photo links
 * fresh (they last ~30). Never persisted to disk: private conversations.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import * as supportApi from '../../api/endpoints/support';
import type { SupportConversation, SupportDraft, SupportOpenInput } from '../../api/types/support';
import { queryKeys } from '../keys';
import { useIsSignedIn } from './useIsSignedIn';
import { useAppActive } from './useTracking';

const FULL_REFRESH_MS = 10 * 60_000;

type CachedConversation = SupportConversation & { fetchedAt: number };

/** My conversations; `unread_threads` is the profile row's badge. */
export function useSupportThreads() {
  const signedIn = useIsSignedIn();
  return useQuery({
    queryKey: queryKeys.support.list(),
    queryFn: supportApi.getSupportThreads,
    enabled: signedIn,
    meta: { persist: false },
    staleTime: 30_000,
  });
}

export function useSupportConversation(id: string | number | undefined, { focused = true }: { focused?: boolean } = {}) {
  const queryClient = useQueryClient();
  const signedIn = useIsSignedIn();
  const appActive = useAppActive();
  const valid = id !== undefined && id !== '' && Number(id) > 0;
  const key = queryKeys.support.thread(valid ? String(id) : '0');

  return useQuery({
    queryKey: key,
    enabled: signedIn && valid,
    meta: { persist: false },
    staleTime: 0,
    queryFn: async (): Promise<CachedConversation> => {
      const prev = queryClient.getQueryData<CachedConversation>(key);
      const lastId = prev?.messages.at(-1)?.id;
      const incremental = !!prev && !!lastId && Date.now() - prev.fetchedAt < FULL_REFRESH_MS;
      const next = await supportApi.getSupportConversation(id!, incremental ? lastId : null);
      // Reading marked the team's replies read: the badge moves.
      if (!incremental || next.messages.length > 0) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.support.list() });
      }
      return incremental && prev
        ? { ...next, messages: supportApi.mergeSupportMessages(prev.messages, next.messages), fetchedAt: prev.fetchedAt }
        : { ...next, fetchedAt: Date.now() };
    },
    refetchInterval: (query) =>
      focused && appActive ? Math.max(3, query.state.data?.meta.poll_seconds ?? 10) * 1000 : false,
    refetchIntervalInBackground: false,
  });
}

export function useOpenSupportThread() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: SupportOpenInput) => supportApi.openSupportThread(input),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: queryKeys.support.all() }),
  });
}

export function useSupportReply(id: string | number) {
  const queryClient = useQueryClient();
  const key = queryKeys.support.thread(String(id));
  return useMutation({
    mutationFn: (draft: SupportDraft) => supportApi.replySupportThread(id, draft),
    onSuccess: (message) => {
      queryClient.setQueryData<CachedConversation>(key, (prev) =>
        prev ? { ...prev, messages: supportApi.mergeSupportMessages(prev.messages, [message]) } : prev,
      );
      // A resolved thread reopens: re-read its status.
      void queryClient.invalidateQueries({ queryKey: key });
      void queryClient.invalidateQueries({ queryKey: queryKeys.support.list() });
    },
  });
}
