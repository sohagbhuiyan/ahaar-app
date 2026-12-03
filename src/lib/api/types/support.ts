/**
 * Customer support — conversations with the AHAAR team (general help, or about
 * one of my orders / plans). The customer opens them; staff only answer.
 * Shape: the backend's `docs/support-api.md`.
 */
export type SupportStatus = 'open' | 'awaiting_staff' | 'awaiting_customer' | 'resolved';
export type SupportSubjectType = 'order' | 'subscription';

export interface SupportAttachment {
  id: number;
  /** A signed link valid ~30 minutes; null once the file was removed. */
  url: string | null;
  width: number | null;
  height: number | null;
  removed: boolean;
}

export interface SupportMessage {
  id: number;
  mine: boolean;
  sender_role: 'customer' | 'staff';
  /** Staff by first name only. */
  sender_name: string | null;
  body: string | null;
  attachments: SupportAttachment[];
  created_at: string | null;
}

export interface SupportThread {
  id: number;
  /** S-000042 */
  reference: string;
  subject_type: SupportSubjectType | null;
  subject_id: number | null;
  /** 261201-001 — the order / plan number it is about. */
  subject_number: string | null;
  category: string;
  subject: string | null;
  status: SupportStatus;
  delivery_date: string | null;
  last_message_at: string | null;
  preview: { text: string | null; sender_role: 'customer' | 'staff'; has_photos: boolean } | null;
  /** Team replies I have not read. */
  unread: number;
}

export interface SupportThreadMeta {
  status: SupportStatus;
  can_reply: boolean;
  poll_seconds: number;
  max_length: number;
  max_files: number;
  max_kilobytes: number;
  other_last_read_id: number;
}

export interface SupportConversation {
  thread: SupportThread;
  messages: SupportMessage[];
  meta: SupportThreadMeta;
}

export interface SupportThreadList {
  threads: SupportThread[];
  unread_threads: number;
  categories: string[];
}

/** A photo picked on the device, ready to upload. */
export interface SupportPhoto {
  uri: string;
  name: string;
  type: string;
  size: number | null;
}

export interface SupportDraft {
  body: string;
  photos: SupportPhoto[];
  /** One per attempt: a retried send lands once. */
  clientId: string;
}

export type SupportOpenInput = SupportDraft &
  (
    | { category: string; subject?: string }
    | { subjectType: SupportSubjectType; subjectId: number; deliveryDate?: string }
  );
