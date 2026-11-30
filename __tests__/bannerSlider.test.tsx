import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { useVideoPlayer } from 'expo-video';

import { BannerSlider } from '@/components/shared/BannerSlider';
import type { HomeBanner } from '@/lib/api/types/home';
import {
  IMAGE_DWELL_MS,
  VIDEO_FALLBACK_MS,
  VIDEO_GRACE_MS,
  indexFromOffset,
  nextSlideIndex,
  offsetForIndex,
  shouldAutoAdvance,
  shouldPlayVideo,
  slideDwellMs,
} from '@/lib/bannerSlider';
import { useNetworkStore } from '@/lib/store';

const mockPush = jest.fn();
let mockFocused = true;
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, back: jest.fn(), canGoBack: () => true }),
  useIsFocused: () => mockFocused,
}));

const mockedUseVideoPlayer = useVideoPlayer as jest.MockedFunction<typeof useVideoPlayer>;

function banner(over: Partial<HomeBanner> = {}): HomeBanner {
  return {
    id: 1,
    media_type: 'image',
    image_path: 'home/a.jpg',
    image_url: 'https://cdn.test/a.jpg',
    video_url: null,
    duration_seconds: null,
    alt_text: null,
    title: null,
    subtitle: null,
    cta_label: null,
    cta_url: null,
    ...over,
  };
}

const video = (over: Partial<HomeBanner> = {}) =>
  banner({
    id: 2,
    media_type: 'video',
    image_url: 'https://cdn.test/poster.jpg',
    video_url: 'https://cdn.test/clip.mp4',
    duration_seconds: 10,
    ...over,
  });

/** The listener the slide registered on the (mock) player for one event. */
function listenerFor(event: string) {
  const player = mockedUseVideoPlayer.mock.results.at(-1)?.value as {
    addListener: jest.Mock;
  };
  const call = player.addListener.mock.calls.filter(([name]) => name === event).at(-1);
  return call?.[1] as ((payload: unknown) => void) | undefined;
}

// ── Pure rules ───────────────────────────────────────────────────────────────

describe('slider timing', () => {
  it('holds a picture for about five seconds', () => {
    expect(slideDwellMs(banner())).toBe(IMAGE_DWELL_MS);
    expect(IMAGE_DWELL_MS).toBe(5000);
  });

  it('holds a video for its length plus a little grace', () => {
    expect(slideDwellMs(video({ duration_seconds: 12 }))).toBe(12_000 + VIDEO_GRACE_MS);
  });

  it('falls back to the upload cap when a video length is unknown', () => {
    expect(slideDwellMs(video({ duration_seconds: null }))).toBe(VIDEO_FALLBACK_MS);
  });

  it('treats a video that cannot play as a picture', () => {
    expect(slideDwellMs(video(), { videoPlayable: false })).toBe(IMAGE_DWELL_MS);
  });

  it('wraps round to the first slide', () => {
    expect(nextSlideIndex(0, 3)).toBe(1);
    expect(nextSlideIndex(2, 3)).toBe(0);
    expect(nextSlideIndex(0, 0)).toBe(0);
  });

  it('pauses while dragging, unfocused, backgrounded or with one slide', () => {
    const on = { count: 3, dragging: false, focused: true, appActive: true };
    expect(shouldAutoAdvance(on)).toBe(true);
    expect(shouldAutoAdvance({ ...on, dragging: true })).toBe(false);
    expect(shouldAutoAdvance({ ...on, focused: false })).toBe(false);
    expect(shouldAutoAdvance({ ...on, appActive: false })).toBe(false);
    expect(shouldAutoAdvance({ ...on, count: 1 })).toBe(false);
  });

  it('only plays a visible, online, healthy video', () => {
    const ok = { banner: video(), visible: true, online: true, failed: false };
    expect(shouldPlayVideo(ok)).toBe(true);
    expect(shouldPlayVideo({ ...ok, visible: false })).toBe(false);
    expect(shouldPlayVideo({ ...ok, online: false })).toBe(false);
    expect(shouldPlayVideo({ ...ok, failed: true })).toBe(false);
    expect(shouldPlayVideo({ ...ok, banner: banner() })).toBe(false);
  });
});

describe('slider paging', () => {
  it('counts pages from the left in LTR', () => {
    expect(indexFromOffset({ offsetX: 0, pageWidth: 300, count: 3, isRTL: false })).toBe(0);
    expect(indexFromOffset({ offsetX: 600, pageWidth: 300, count: 3, isRTL: false })).toBe(2);
    expect(offsetForIndex({ index: 1, pageWidth: 300, count: 3, isRTL: false })).toBe(300);
  });

  it('mirrors in RTL: the first slide sits at the right edge', () => {
    expect(indexFromOffset({ offsetX: 600, pageWidth: 300, count: 3, isRTL: true })).toBe(0);
    expect(indexFromOffset({ offsetX: 0, pageWidth: 300, count: 3, isRTL: true })).toBe(2);
    expect(offsetForIndex({ index: 0, pageWidth: 300, count: 3, isRTL: true })).toBe(600);
  });

  it('round-trips every index in both directions', () => {
    for (const isRTL of [false, true]) {
      for (let index = 0; index < 4; index++) {
        const offsetX = offsetForIndex({ index, pageWidth: 320, count: 4, isRTL });
        expect(indexFromOffset({ offsetX, pageWidth: 320, count: 4, isRTL })).toBe(index);
      }
    }
  });
});

// ── Component ────────────────────────────────────────────────────────────────

describe('BannerSlider', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockedUseVideoPlayer.mockClear();
    mockPush.mockClear();
    mockFocused = true;
    useNetworkStore.setState({ isOnline: true });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('renders nothing without banners', async () => {
    await render(<BannerSlider banners={[]} />);
    expect(screen.queryByTestId('banner-slider')).toBeNull();
  });

  it('creates no player while the video slide is off-screen', async () => {
    await render(<BannerSlider banners={[banner(), video()]} />);

    expect(mockedUseVideoPlayer).not.toHaveBeenCalled();
    // The video slide is still there, as its poster.
    expect(screen.getByTestId('banner-poster-2')).toBeTruthy();
    expect(screen.queryByTestId('banner-video')).toBeNull();
  });

  it('mounts exactly one muted, non-looping player for the visible video slide', async () => {
    await render(<BannerSlider banners={[video(), video({ id: 3, video_url: 'https://cdn.test/other.mp4' })]} />);

    const sources = mockedUseVideoPlayer.mock.calls.map(([source]) => source);
    expect(new Set(sources)).toEqual(new Set(['https://cdn.test/clip.mp4']));
    expect(screen.getAllByTestId('banner-video')).toHaveLength(1);

    const player = mockedUseVideoPlayer.mock.results.at(-1)?.value as { muted: boolean; loop: boolean };
    expect(player.muted).toBe(true);
    expect(player.loop).toBe(false);
  });

  it('keeps the poster when the video fails', async () => {
    await render(<BannerSlider banners={[video()]} />);
    expect(screen.getByTestId('banner-video')).toBeTruthy();

    await act(async () => listenerFor('statusChange')?.({ status: 'error' }));

    expect(screen.queryByTestId('banner-video')).toBeNull();
    expect(screen.getByTestId('banner-poster-2')).toBeTruthy();
  });

  it('shows only the poster while offline', async () => {
    useNetworkStore.setState({ isOnline: false });
    await render(<BannerSlider banners={[video()]} />);

    expect(mockedUseVideoPlayer).not.toHaveBeenCalled();
    expect(screen.getByTestId('banner-poster-2')).toBeTruthy();
  });

  it('advances a picture after five seconds', async () => {
    await render(<BannerSlider banners={[banner(), banner({ id: 5 })]} />);
    expect(screen.getByTestId('banner-dot-0').props.accessibilityState).toEqual({ selected: true });

    await act(async () => jest.advanceTimersByTime(IMAGE_DWELL_MS));

    expect(screen.getByTestId('banner-dot-1').props.accessibilityState).toEqual({ selected: true });
  });

  it('advances when the video ends', async () => {
    await render(<BannerSlider banners={[video(), banner({ id: 7 })]} />);

    await act(async () => listenerFor('playToEnd')?.({}));

    expect(screen.getByTestId('banner-dot-1').props.accessibilityState).toEqual({ selected: true });
    // The player went with the slide.
    expect(screen.queryByTestId('banner-video')).toBeNull();
  });

  it('holds still while Home is not focused', async () => {
    mockFocused = false;
    await render(<BannerSlider banners={[banner(), banner({ id: 5 })]} />);

    await act(async () => jest.advanceTimersByTime(IMAGE_DWELL_MS * 3));

    expect(screen.getByTestId('banner-dot-0').props.accessibilityState).toEqual({ selected: true });
  });

  it('opens the slide link on tap', async () => {
    await render(<BannerSlider banners={[banner({ title: 'Ramadan boxes', cta_url: '/plans' })]} />);

    fireEvent.press(screen.getByRole('button', { name: 'Ramadan boxes' }));

    expect(mockPush).toHaveBeenCalled();
  });
});
