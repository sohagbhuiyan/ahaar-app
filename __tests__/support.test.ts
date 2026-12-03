import { QueryClient } from '@tanstack/react-query';

import {
  mergeSupportMessages,
  normalizeSupportMessage,
  normalizeSupportThread,
  openForm,
} from '../src/lib/api/endpoints/support';
import type { SupportMessage } from '../src/lib/api/types/support';
import {
  invalidateForPush,
  parsePushData,
  pushDataForNotification,
  routeForPush,
} from '../src/lib/notifications/routing';
import { queryKeys } from '../src/lib/query/keys';
import { addPhotos, canSendDraft, planDays, toSupportPhoto } from '../src/lib/support';

describe('support.message push', () => {
  it('opens the conversation, never the order it is about', () => {
    const data = parsePushData({ type: 'support.message', thread_id: '42', order_id: '7', status: 'awaiting_customer' });
    expect(data).toEqual({ type: 'support.message', thread_id: '42', status: 'awaiting_customer' });
    expect(routeForPush(data!)).toEqual({ pathname: '/support/[id]', params: { id: '42' } });
  });

  it('ignores a support push without a thread', () => {
    expect(parsePushData({ type: 'support.message' })).toBeNull();
  });

  it('opens the conversation from its inbox row', () => {
    const row = {
      id: 'u1', type: 'support.message', title: 'Reply', body: 'Hi', order_id: null, delivery_id: null,
      run_id: null, thread_id: 9, status: 'awaiting_customer', read_at: null, created_at: null,
    };
    expect(pushDataForNotification(row)).toEqual({ type: 'support.message', thread_id: '9', status: 'awaiting_customer' });
  });

  it('makes every support cache stale', () => {
    const client = new QueryClient();
    const spy = jest.spyOn(client, 'invalidateQueries');
    invalidateForPush(client, { type: 'support.message', thread_id: '9' });
    expect(spy).toHaveBeenCalledWith({ queryKey: queryKeys.support.all() });
  });
});

describe('support API shapes', () => {
  it('normalizes a thread and treats a missing photo link as removed', () => {
    const thread = normalizeSupportThread({ id: 3, reference: 'S-000003', status: 'weird', subject_type: 'order', unread: '2' });
    expect(thread).toMatchObject({ id: 3, status: 'open', subject_type: 'order', unread: 2 });
    const message = normalizeSupportMessage({ id: 5, mine: true, body: '', attachments: [{ id: 1, url: null }] });
    expect(message.body).toBeNull();
    expect(message.attachments[0].removed).toBe(true);
  });

  it('merges polled messages by id, oldest first', () => {
    const msg = (id: number, body = `m${id}`): SupportMessage => ({
      id, mine: false, sender_role: 'staff', sender_name: null, body, attachments: [], created_at: null,
    });
    const merged = mergeSupportMessages([msg(1), msg(3)], [msg(2), msg(3, 'edited')]);
    expect(merged.map((m) => m.id)).toEqual([1, 2, 3]);
    expect(merged[2].body).toBe('edited');
  });

  it('builds the multipart body for an order question', () => {
    const appended: [string, unknown][] = [];
    const original = FormData.prototype.append;
    FormData.prototype.append = function (key: string, value: unknown) {
      appended.push([key, value]);
    } as typeof FormData.prototype.append;
    try {
      openForm({
        body: 'Cold food',
        clientId: 'c1',
        photos: [{ uri: 'file:///a.jpg', name: 'a.jpg', type: 'image/jpeg', size: 10 }],
        subjectType: 'order',
        subjectId: 12,
      });
    } finally {
      FormData.prototype.append = original;
    }
    expect(appended.map(([k]) => k)).toEqual(['body', 'client_id', 'attachments[]', 'subject_type', 'subject_id']);
    expect(appended[2][1]).toEqual({ uri: 'file:///a.jpg', name: 'a.jpg', type: 'image/jpeg' });
  });
});

describe('support photos and drafts', () => {
  const limits = { maxFiles: 3, maxKilobytes: 5120 };
  const photo = (type = 'image/jpeg', size: number | null = 1000) => ({ uri: 'file:///x', name: 'x.jpg', type, size });

  it('names a picked photo by its type when the picker gives no file name', () => {
    expect(toSupportPhoto({ uri: 'file:///p', fileName: null, mimeType: 'image/png' }, 0)).toEqual({
      uri: 'file:///p', name: 'photo-1.png', type: 'image/png', size: null,
    });
  });

  it('keeps at most three photos and says why one was left out', () => {
    expect(addPhotos([], [photo(), photo(), photo(), photo()], limits)).toMatchObject({ refused: 'count' });
    expect(addPhotos([], [photo(), photo(), photo(), photo()], limits).photos).toHaveLength(3);
    expect(addPhotos([], [photo('image/gif')], limits)).toEqual({ photos: [], refused: 'type' });
    expect(addPhotos([], [photo('image/jpeg', 6 * 1024 * 1024)], limits)).toEqual({ photos: [], refused: 'size' });
  });

  it('sends text or photos, never an empty or over-long draft', () => {
    expect(canSendDraft('  ', [], 10)).toBe(false);
    expect(canSendDraft('', [photo()], 10)).toBe(true);
    expect(canSendDraft('x'.repeat(11), [], 10)).toBe(false);
  });

  it('lists the days of a plan', () => {
    expect(planDays('2026-12-30', '2027-01-02')).toEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
    expect(planDays('2026-12-05', '2026-12-01')).toEqual([]);
  });
});
