/**
 * The one place screens read the rider's live position from.
 *
 * Phase 1 reads `rider_location` from the polled tracking payload. A realtime
 * provider later (`tracking.live.provider`) plugs in here and nothing else
 * changes: the map, the stale chip and the screens only see
 * `LiveRiderLocation`.
 *
 * "Signal lost" is judged on a clock that tolerates a wrong phone clock: the
 * age the server implied at the moment the payload arrived (fresh → under
 * `stale_after_s`, stale → at least that), plus the time since it arrived.
 */
import { useEffect, useState } from 'react';

import type { Tracking, TrackingRiderLocation } from '../api/types/tracking';

export const DEFAULT_STALE_AFTER_S = 90;
/** Further than this between two fixes is a jump (GPS recovered), not a drive: snap. */
const SNAP_METERS = 2_000;
const TICK_MS = 5_000;

export interface LiveRiderLocation {
  lat: number;
  lng: number;
  updatedAt: string | null;
  /** Seconds since the rider's last fix; null when the server sent no timestamp. */
  ageSeconds: number | null;
  /** No fresh fix for `staleAfterSeconds`: show "signal lost · last seen …". */
  isStale: boolean;
  staleAfterSeconds: number;
  /** Where it came from (Phase 1: always `polling`). */
  source: string;
}

/** Age of the fix when the payload arrived, bounded by what the server said about it. */
export function ageAtReceipt(
  loc: Pick<TrackingRiderLocation, 'updated_at' | 'is_stale' | 'stale_after_s'>,
  receivedAtMs: number,
): number | null {
  if (!loc.updated_at) return null;
  const stamp = Date.parse(loc.updated_at);
  if (Number.isNaN(stamp)) return null;
  const staleAfter = loc.stale_after_s ?? DEFAULT_STALE_AFTER_S;
  const deviceAge = Math.max(0, (receivedAtMs - stamp) / 1000);
  return loc.is_stale ? Math.max(deviceAge, staleAfter) : Math.min(deviceAge, staleAfter - 1);
}

export function metersBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * How long the marker should glide from one fix to the next: about as long
 * as the rider took between them, so it keeps moving until the next poll
 * instead of jumping and waiting. 0 = snap (first fix, or a big jump).
 */
export function glideMs(
  prev: { lat: number; lng: number; updatedAt: string | null } | null,
  next: { lat: number; lng: number; updatedAt: string | null },
  pollSeconds: number | null,
): number {
  if (!prev || metersBetween(prev, next) > SNAP_METERS) return 0;
  const max = Math.min((pollSeconds ?? 15) * 1000, 15_000);
  const a = prev.updatedAt ? Date.parse(prev.updatedAt) : NaN;
  const b = next.updatedAt ? Date.parse(next.updatedAt) : NaN;
  const gap = Number.isNaN(a) || Number.isNaN(b) ? max : (b - a) * 0.9;
  return Math.round(Math.min(Math.max(gap, 1_000), max));
}

/** The rider's live position for a tracking payload, or null when it isn't shared. */
export function useLiveRiderLocation(tracking: Tracking | undefined | null): LiveRiderLocation | null {
  const loc = tracking?.rider_location ?? null;
  const [now, setNow] = useState(() => Date.now());
  const ticking = loc !== null && !tracking?.is_final;

  // Re-judge "signal lost" between polls (the server's next answer may be a while).
  useEffect(() => {
    if (!ticking) return;
    const id = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(id);
  }, [ticking]);

  if (!loc) return null;

  const staleAfter = loc.stale_after_s ?? DEFAULT_STALE_AFTER_S;
  const baseAge = ageAtReceipt(loc, loc.received_at_ms);
  const ageSeconds = baseAge !== null ? baseAge + Math.max(0, now - loc.received_at_ms) / 1000 : null;

  return {
    lat: loc.lat,
    lng: loc.lng,
    updatedAt: loc.updated_at,
    ageSeconds,
    isStale: ageSeconds !== null ? ageSeconds >= staleAfter : loc.is_stale,
    staleAfterSeconds: staleAfter,
    source: tracking?.live.provider ?? 'polling',
  };
}
