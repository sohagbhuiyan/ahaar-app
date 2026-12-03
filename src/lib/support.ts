/**
 * Pure helpers for support photos and drafts (tested without a device).
 */
import type { TFunction } from 'i18next';

import type { SupportPhoto } from './api/types/support';

export const SUPPORT_PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];

const EXTENSION: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'image/heif': 'heif',
};

export type PhotoRefusal = 'type' | 'size' | 'count';

/** A picked asset as an upload part, with a name the server's extension check accepts. */
export function toSupportPhoto(
  asset: { uri: string; fileName?: string | null; mimeType?: string | null; fileSize?: number | null },
  index: number,
): SupportPhoto {
  const fromName = asset.fileName?.split('.').pop()?.toLowerCase();
  const type = (asset.mimeType ?? '').toLowerCase() || (fromName === 'png' ? 'image/png' : 'image/jpeg');
  const ext = EXTENSION[type] ?? 'jpg';
  const name = asset.fileName && /\.(jpe?g|png|webp|heic|heif)$/i.test(asset.fileName) ? asset.fileName : `photo-${index + 1}.${ext}`;
  return { uri: asset.uri, name, type, size: asset.fileSize ?? null };
}

/** Adds picked photos up to the limit; reports the first reason one was left out. */
export function addPhotos(
  current: SupportPhoto[],
  picked: SupportPhoto[],
  { maxFiles, maxKilobytes }: { maxFiles: number; maxKilobytes: number },
): { photos: SupportPhoto[]; refused: PhotoRefusal | null } {
  const photos = [...current];
  let refused: PhotoRefusal | null = null;
  for (const photo of picked) {
    if (!SUPPORT_PHOTO_TYPES.includes(photo.type)) {
      refused ??= 'type';
      continue;
    }
    if (photo.size !== null && photo.size > maxKilobytes * 1024) {
      refused ??= 'size';
      continue;
    }
    if (photos.length >= maxFiles) {
      refused ??= 'count';
      break;
    }
    photos.push(photo);
  }
  return { photos, refused };
}

/** Something to send: text within the limit, or at least one photo. */
export function canSendDraft(body: string, photos: SupportPhoto[], maxLength: number): boolean {
  return (body.trim().length > 0 || photos.length > 0) && body.length <= maxLength;
}


/** The customer's title for a conversation: their subject, else "Order 261201-001", else the topic. */
export function supportThreadTitle(
  thread: { subject: string | null; subject_type: 'order' | 'subscription' | null; subject_number: string | null; category: string },
  t: TFunction,
): string {
  if (thread.subject) return thread.subject;
  if (thread.subject_type) return t(`support.about.${thread.subject_type}`, { number: thread.subject_number ?? '' });
  return t(`support.categories.${thread.category}`, { defaultValue: thread.category });
}

/** Every day of a plan, Y-m-d, start to end (capped, so a bad range never builds a huge list). */
export function planDays(start: string, end: string, max = 62): string[] {
  const from = Date.parse(`${start}T00:00:00Z`);
  const to = Date.parse(`${end}T00:00:00Z`);
  if (!Number.isFinite(from) || !Number.isFinite(to) || to < from) return [];
  const days: string[] = [];
  for (let at = from; at <= to && days.length < max; at += 86_400_000) {
    days.push(new Date(at).toISOString().slice(0, 10));
  }
  return days;
}
