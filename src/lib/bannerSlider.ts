/**
 * The home slider's timing and paging rules, kept pure so they are tested on
 * their own (`__tests__/bannerSlider.test.tsx`) and the component only wires
 * them to timers, scroll events and the video player.
 */
import type { HomeBanner } from './api/types/home';

/** How long a picture stays up before the slider moves on. */
export const IMAGE_DWELL_MS = 5000;

/**
 * Head-room past a clip's measured length before the timer moves on anyway.
 * The clip's own end normally advances first; this covers a slow start or a
 * stream that stalls, so the slider can never get stuck on one video.
 */
export const VIDEO_GRACE_MS = 1500;

/** Used when a video's length is unknown: the upload cap (15 s) plus grace. */
export const VIDEO_FALLBACK_MS = 15_000 + VIDEO_GRACE_MS;

/**
 * How long one slide stays up.
 *
 * A video that is not going to play here (offline, failed, or this device
 * showing posters only) is just a picture, so it gets a picture's dwell.
 */
export function slideDwellMs(
  banner: Pick<HomeBanner, 'media_type' | 'video_url' | 'duration_seconds'>,
  options: { videoPlayable?: boolean } = {},
): number {
  const isVideo = banner.media_type === 'video' && Boolean(banner.video_url);
  if (!isVideo || options.videoPlayable === false) return IMAGE_DWELL_MS;

  const seconds = banner.duration_seconds;
  return seconds && seconds > 0 ? seconds * 1000 + VIDEO_GRACE_MS : VIDEO_FALLBACK_MS;
}

/** The next slide, wrapping round to the first. */
export function nextSlideIndex(current: number, count: number): number {
  if (count <= 0) return 0;
  return (current + 1) % count;
}

/**
 * Whether the auto-advance timer should be running. Any one reason to hold
 * still wins: the customer's thumb on the slider, Home not being the visible
 * screen, the app in the background, or nothing to advance to.
 */
export function shouldAutoAdvance(state: {
  count: number;
  dragging: boolean;
  focused: boolean;
  appActive: boolean;
}): boolean {
  return state.count > 1 && !state.dragging && state.focused && state.appActive;
}

/**
 * Whether the visible slide may mount a video player. Players are only ever
 * created for the one slide on screen, and only while it can actually play.
 */
export function shouldPlayVideo(state: {
  banner: Pick<HomeBanner, 'media_type' | 'video_url'>;
  visible: boolean;
  online: boolean;
  failed: boolean;
}): boolean {
  return (
    state.banner.media_type === 'video' &&
    Boolean(state.banner.video_url) &&
    state.visible &&
    state.online &&
    !state.failed
  );
}

/**
 * Logical slide index from a horizontal scroll position.
 *
 * In RTL the first slide sits at the right edge while the offset is still
 * measured from the left, so pages are counted from the right — the same
 * conversion `VirtualizedList` applies.
 */
export function indexFromOffset(args: {
  offsetX: number;
  pageWidth: number;
  count: number;
  isRTL: boolean;
}): number {
  const { offsetX, pageWidth, count, isRTL } = args;
  if (pageWidth <= 0 || count <= 0) return 0;
  const physical = Math.round(offsetX / pageWidth);
  const logical = isRTL ? count - 1 - physical : physical;
  return Math.min(Math.max(logical, 0), count - 1);
}

/** The scroll offset that shows logical slide `index` (inverse of the above). */
export function offsetForIndex(args: {
  index: number;
  pageWidth: number;
  count: number;
  isRTL: boolean;
}): number {
  const { index, pageWidth, count, isRTL } = args;
  const physical = isRTL ? count - 1 - index : index;
  return Math.max(0, physical) * pageWidth;
}
