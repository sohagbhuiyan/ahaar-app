import { normalizeTracking } from '@/lib/api/endpoints/tracking';
import { ageAtReceipt, glideMs } from '@/lib/tracking/liveLocation';

const at = (iso: string) => Date.parse(iso);

describe('ageAtReceipt (signal-lost clock)', () => {
  const base = { lat: 24.7, lng: 46.6, stale_after_s: 90 };

  it('uses the phone clock when it agrees with the server', () => {
    expect(ageAtReceipt({ ...base, updated_at: '2026-11-29T10:00:00Z', is_stale: false }, at('2026-11-29T10:00:20Z'))).toBe(20);
  });

  it('never calls a fix the server says is fresh "lost", even with a phone clock minutes ahead', () => {
    expect(ageAtReceipt({ ...base, updated_at: '2026-11-29T10:00:00Z', is_stale: false }, at('2026-11-29T10:10:00Z'))).toBe(89);
  });

  it('treats a fix the server says is stale as at least the threshold old', () => {
    expect(ageAtReceipt({ ...base, updated_at: '2026-11-29T10:00:00Z', is_stale: true }, at('2026-11-29T09:59:00Z'))).toBe(90);
  });

  it('has no age without a timestamp', () => {
    expect(ageAtReceipt({ ...base, updated_at: null, is_stale: false }, Date.now())).toBeNull();
  });
});

describe('glideMs (marker animation)', () => {
  const a = { lat: 24.7, lng: 46.6, updatedAt: '2026-11-29T10:00:00Z' };

  it('snaps on the first fix and on big jumps', () => {
    expect(glideMs(null, a, 15)).toBe(0);
    expect(glideMs(a, { lat: 24.8, lng: 46.6, updatedAt: '2026-11-29T10:00:15Z' }, 15)).toBe(0); // ~11 km
  });

  it('glides about as long as the rider took, within 1 s and the poll interval', () => {
    const b = { lat: 24.701, lng: 46.601, updatedAt: '2026-11-29T10:00:10Z' };
    expect(glideMs(a, b, 15)).toBe(9_000);
    expect(glideMs(a, { ...b, updatedAt: '2026-11-29T10:01:00Z' }, 15)).toBe(15_000);
    expect(glideMs(a, { ...b, updatedAt: '2026-11-29T10:00:00Z' }, 15)).toBe(1_000);
  });
});

describe('normalizeTracking live channel', () => {
  it('defaults to polling for servers that send no `live`', () => {
    const t = normalizeTracking({ id: 1, subject: 'order', rider_location: { lat: 1, lng: 2, is_stale: false } });
    expect(t.live).toEqual({ provider: 'polling', rider_uid: null });
    expect(t.rider_location?.stale_after_s).toBeNull();
  });

  it('reads the provider, opaque rider id and stale window', () => {
    const t = normalizeTracking({
      id: 1,
      live: { provider: 'polling', rider_uid: 'r_abc' },
      rider_location: { lat: 1, lng: 2, is_stale: false, stale_after_s: 90 },
    });
    expect(t.live.rider_uid).toBe('r_abc');
    expect(t.rider_location?.stale_after_s).toBe(90);
  });
});
