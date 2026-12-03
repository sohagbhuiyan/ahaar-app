/**
 * Customer support conversations.
 *
 *   GET  /support/threads                     my conversations + meta.unread_threads, categories
 *   POST /support/threads                     open (multipart; 200 + existing when added to an open one)
 *   GET  /support/threads/{id}?after_id=      thread + messages (only newer with after_id); marks read
 *   POST /support/threads/{id}/messages       write (multipart) → 201 message
 *
 * Contract: the backend's `docs/support-api.md`. Photos go as `attachments[]`
 * (≤ 3, JPG / PNG / WebP / HEIC, ≤ 5 MB); the server strips their EXIF / GPS.
 */
import { apiClient } from '../client';
import type {
  SupportAttachment,
  SupportConversation,
  SupportDraft,
  SupportMessage,
  SupportOpenInput,
  SupportStatus,
  SupportThread,
  SupportThreadList,
  SupportThreadMeta,
} from '../types/support';

type Raw = Record<string, unknown>;

export const SUPPORT_MAX_FILES = 3;
export const SUPPORT_MAX_KILOBYTES = 5120;
export const SUPPORT_MAX_LENGTH = 2000;
export const SUPPORT_CATEGORIES = ['general', 'payment', 'delivery', 'account', 'feedback', 'other'];
const STATUSES: readonly SupportStatus[] = ['open', 'awaiting_staff', 'awaiting_customer', 'resolved'];

const MULTIPART = { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 60_000 };

const str = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null);
function num(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}
const status = (value: unknown): SupportStatus =>
  STATUSES.includes(value as SupportStatus) ? (value as SupportStatus) : 'open';

export function normalizeSupportThread(raw: Raw): SupportThread {
  const preview = raw.preview as Raw | null | undefined;
  const subjectType = raw.subject_type === 'order' || raw.subject_type === 'subscription' ? raw.subject_type : null;
  return {
    id: num(raw.id) ?? 0,
    reference: str(raw.reference) ?? '',
    subject_type: subjectType,
    subject_id: num(raw.subject_id),
    subject_number: str(raw.subject_number),
    category: str(raw.category) ?? 'general',
    subject: str(raw.subject),
    status: status(raw.status),
    delivery_date: str(raw.delivery_date),
    last_message_at: str(raw.last_message_at),
    preview: preview
      ? {
          text: str(preview.text),
          sender_role: preview.sender_role === 'staff' ? 'staff' : 'customer',
          has_photos: preview.has_photos === true,
        }
      : null,
    unread: Math.max(0, Math.floor(num(raw.unread) ?? 0)),
  };
}

export function normalizeSupportMessage(raw: Raw): SupportMessage {
  const attachments = Array.isArray(raw.attachments) ? (raw.attachments as Raw[]) : [];
  return {
    id: num(raw.id) ?? 0,
    mine: raw.mine === true,
    sender_role: raw.sender_role === 'staff' ? 'staff' : 'customer',
    sender_name: str(raw.sender_name),
    body: typeof raw.body === 'string' && raw.body !== '' ? raw.body : null,
    attachments: attachments.map(
      (a): SupportAttachment => ({
        id: num(a.id) ?? 0,
        url: str(a.url),
        width: num(a.width),
        height: num(a.height),
        removed: a.removed === true || !str(a.url),
      }),
    ),
    created_at: str(raw.created_at),
  };
}

function normalizeMeta(raw: Raw | undefined): SupportThreadMeta {
  const r = raw ?? {};
  const poll = num(r.poll_seconds);
  return {
    status: status(r.status),
    can_reply: r.can_reply !== false,
    poll_seconds: poll && poll > 0 ? poll : 10,
    max_length: num(r.max_length) ?? SUPPORT_MAX_LENGTH,
    max_files: num(r.max_files) ?? SUPPORT_MAX_FILES,
    max_kilobytes: num(r.max_kilobytes) ?? SUPPORT_MAX_KILOBYTES,
    other_last_read_id: num(r.other_last_read_id) ?? 0,
  };
}

/** Text, photos and the idempotency key as multipart. React Native uploads `{ uri, name, type }` parts. */
export function draftForm(draft: SupportDraft): FormData {
  const form = new FormData();
  if (draft.body.trim()) form.append('body', draft.body);
  form.append('client_id', draft.clientId);
  draft.photos.forEach((photo) =>
    form.append('attachments[]', { uri: photo.uri, name: photo.name, type: photo.type } as unknown as Blob),
  );
  return form;
}

export function openForm(input: SupportOpenInput): FormData {
  const form = draftForm(input);
  if ('subjectType' in input) {
    form.append('subject_type', input.subjectType);
    form.append('subject_id', String(input.subjectId));
    if (input.deliveryDate) form.append('delivery_date', input.deliveryDate);
  } else {
    form.append('category', input.category);
    if (input.subject?.trim()) form.append('subject', input.subject.trim());
  }
  return form;
}

export async function getSupportThreads(): Promise<SupportThreadList> {
  const { data } = await apiClient.get<{ data?: Raw[]; meta?: Raw }>('/support/threads');
  const categories = Array.isArray(data.meta?.categories)
    ? (data.meta.categories as unknown[]).filter((c): c is string => typeof c === 'string')
    : [];
  return {
    threads: (data.data ?? []).map(normalizeSupportThread),
    unread_threads: Math.max(0, num(data.meta?.unread_threads) ?? 0),
    categories: categories.length ? categories : SUPPORT_CATEGORIES,
  };
}

export async function openSupportThread(
  input: SupportOpenInput,
): Promise<{ thread: SupportThread; message: SupportMessage; existing: boolean }> {
  const { data } = await apiClient.post<{ data: { thread: Raw; message: Raw }; meta?: { existing?: boolean } }>(
    '/support/threads',
    openForm(input),
    MULTIPART,
  );
  return {
    thread: normalizeSupportThread(data.data.thread),
    message: normalizeSupportMessage(data.data.message),
    existing: data.meta?.existing === true,
  };
}

export async function getSupportConversation(id: number | string, afterId?: number | null): Promise<SupportConversation> {
  const { data } = await apiClient.get<{ data: { thread: Raw; messages?: Raw[] }; meta?: Raw }>(
    `/support/threads/${id}`,
    { params: afterId ? { after_id: afterId } : {} },
  );
  return {
    thread: normalizeSupportThread(data.data.thread),
    messages: (data.data.messages ?? []).map(normalizeSupportMessage).filter((m) => m.id > 0),
    meta: normalizeMeta(data.meta),
  };
}

export async function replySupportThread(id: number | string, draft: SupportDraft): Promise<SupportMessage> {
  const { data } = await apiClient.post<{ data: Raw }>(`/support/threads/${id}/messages`, draftForm(draft), MULTIPART);
  return normalizeSupportMessage(data.data);
}

/** Merge a poll's messages into what the screen holds: by id, oldest first. */
export function mergeSupportMessages(prev: SupportMessage[], next: SupportMessage[]): SupportMessage[] {
  if (next.length === 0) return prev;
  const byId = new Map(prev.map((m) => [m.id, m]));
  next.forEach((m) => byId.set(m.id, m));
  return [...byId.values()].sort((a, b) => a.id - b.id);
}
