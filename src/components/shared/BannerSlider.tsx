import { useEventListener } from 'expo';
import { useIsFocused, useRouter } from 'expo-router';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AppState,
  I18nManager,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';

import {
  indexFromOffset,
  nextSlideIndex,
  offsetForIndex,
  shouldAutoAdvance,
  shouldPlayVideo,
  slideDwellMs,
} from '@/lib/bannerSlider';
import { openCmsLink, resolveCmsLink } from '@/lib/cms';
import { shadows } from '@/lib/theme';
import type { HomeBanner } from '@/lib/api/types/home';
import { BANNER_BLURHASH } from '@/lib/constants/images';
import { useIsOffline } from '@/lib/store';
import { SizedImage } from './SizedImage';

interface Props {
  banners: HomeBanner[];
  heading?: string | null;
  /** Width ÷ height of each slide. The app slot is uploaded at 16:9. */
  aspectRatio?: number;
  className?: string;
}

/**
 * The app's home slider (`app_home` banners): pictures and short videos.
 *
 * Moves on by itself — a picture after ~5 s, a video when it ends (or after its
 * length, should the end never be reported) — and holds still while the
 * customer's thumb is on it, while Home is not the visible screen and while the
 * app is in the background.
 *
 * Video is strictly pay-as-you-go: only the slide on screen ever mounts a
 * player, muted and inline; every other slide is its poster. Swiping away,
 * going offline or a stream that fails unmounts the player and releases it,
 * leaving the poster — the slider never shows a black or empty card.
 *
 * RTL: the ScrollView lays the first slide at the right edge, and the dot row
 * mirrors with it, so the first dot always marks the first slide.
 */
export function BannerSlider({ banners, heading, aspectRatio = 16 / 9, className = 'mb-5' }: Props) {
  const router = useRouter();
  const { width: windowWidth } = useWindowDimensions();
  const [width, setWidth] = useState(windowWidth);
  const [storedIndex, setIndex] = useState(0);
  const [dragging, setDragging] = useState(false);
  // Videos that failed in this session fall back to their poster for good.
  const [failed, setFailed] = useState<ReadonlySet<number>>(() => new Set());
  const scrollRef = useRef<ScrollView>(null);

  const focused = useIsFocused();
  const appActive = useAppActive();
  const online = !useIsOffline();

  const count = banners.length;
  // The list can shrink under us (an admin switched a banner off): an index
  // past the end reads as the first slide.
  const index = storedIndex < count ? storedIndex : 0;
  const current = banners[index];
  // Only while Home is on screen and the app in front may anything play.
  const canPlay = focused && appActive;

  const onLayout = useCallback((e: LayoutChangeEvent) => {
    setWidth(e.nativeEvent.layout.width);
  }, []);

  const goTo = useCallback(
    (next: number) => {
      setIndex(next);
      scrollRef.current?.scrollTo({
        x: offsetForIndex({ index: next, pageWidth: width, count, isRTL: I18nManager.isRTL }),
        animated: true,
      });
    },
    [count, width],
  );

  const advance = useCallback(() => goTo(nextSlideIndex(index, count)), [goTo, index, count]);

  // Auto-advance. Restarted for every slide; a video slide's own end usually
  // gets there first (see `onEnded` below), this is its backstop.
  const autoAdvance = shouldAutoAdvance({ count, dragging, focused, appActive });
  const videoPlayable = current
    ? shouldPlayVideo({ banner: current, visible: true, online, failed: failed.has(current.id) })
    : false;
  const dwell = current ? slideDwellMs(current, { videoPlayable }) : 0;

  useEffect(() => {
    if (!autoAdvance || !current) return;
    const timer = setTimeout(advance, dwell);
    return () => clearTimeout(timer);
  }, [autoAdvance, advance, dwell, current]);

  const onMomentumEnd = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      setDragging(false);
      setIndex(
        indexFromOffset({
          offsetX: e.nativeEvent.contentOffset.x,
          pageWidth: width,
          count,
          isRTL: I18nManager.isRTL,
        }),
      );
    },
    [count, width],
  );

  const markFailed = useCallback((id: number) => {
    setFailed((prev) => new Set(prev).add(id));
  }, []);

  if (count === 0) return null;

  return (
    <View className={className} onLayout={onLayout} testID="banner-slider">
      {heading ? (
        <Text className="mb-3 px-5 text-lg font-bold text-text-primary">{heading}</Text>
      ) : null}

      <ScrollView
        ref={scrollRef}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onScrollBeginDrag={() => setDragging(true)}
        onMomentumScrollEnd={onMomentumEnd}
        // A drag that settles without momentum still has to resume the timer.
        onScrollEndDrag={() => setDragging(false)}
        style={{ flexGrow: 0 }}
      >
        {banners.map((banner, i) => {
          const visible = i === index;
          return (
            <Slide
              key={banner.id}
              banner={banner}
              width={width}
              aspectRatio={aspectRatio}
              playVideo={shouldPlayVideo({ banner, visible, online, failed: failed.has(banner.id) })}
              paused={!canPlay || dragging}
              onEnded={visible && autoAdvance ? advance : undefined}
              onVideoError={() => markFailed(banner.id)}
              onPress={() => openCmsLink(banner.cta_url, router)}
            />
          );
        })}
      </ScrollView>

      {count > 1 ? (
        <View className="mt-3 flex-row justify-center gap-1.5" accessibilityRole="tablist">
          {banners.map((banner, i) => (
            <View
              key={banner.id}
              testID={`banner-dot-${i}`}
              accessibilityState={{ selected: i === index }}
              className={
                i === index ? 'h-1.5 w-5 rounded-full bg-brand-500' : 'h-1.5 w-1.5 rounded-full bg-border'
              }
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}

/** Whether the app is in the foreground. */
function useAppActive(): boolean {
  const [active, setActive] = useState(AppState.currentState !== 'background');
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => setActive(state === 'active'));
    return () => sub.remove();
  }, []);
  return active;
}

function Slide({
  banner,
  width,
  aspectRatio,
  playVideo,
  paused,
  onEnded,
  onVideoError,
  onPress,
}: {
  banner: HomeBanner;
  width: number;
  aspectRatio: number;
  playVideo: boolean;
  paused: boolean;
  onEnded?: () => void;
  onVideoError: () => void;
  onPress: () => void;
}) {
  const { t } = useTranslation();
  const hasCopy = Boolean(banner.title || banner.subtitle || banner.cta_label);
  // A link this app cannot open is shown as a plain card — a press that does
  // nothing is worse than no press target.
  const pressable = resolveCmsLink(banner.cta_url) !== null;
  const label = banner.alt_text ?? banner.title ?? t('home.promo.fallbackLabel');

  const card = (
    <View
      className="overflow-hidden rounded-3xl bg-surface-muted"
      style={[{ aspectRatio }, shadows.card]}
    >
      {/* Always rendered: the picture, or a video's poster underneath its
          player — what stays when the clip is off-screen, offline or broken. */}
      {banner.image_url ? (
        <SizedImage
          testID={`banner-poster-${banner.id}`}
          uri={banner.image_url}
          width={1080}
          placeholder={{ blurhash: BANNER_BLURHASH }}
          contentFit="cover"
          transition={200}
          cachePolicy="memory-disk"
          style={StyleSheet.absoluteFill}
          accessibilityLabel={label}
        />
      ) : null}

      {playVideo && banner.video_url ? (
        <SlideVideo
          url={banner.video_url}
          label={label}
          paused={paused}
          onEnded={onEnded}
          onError={onVideoError}
        />
      ) : null}

      {hasCopy ? (
        <View className="absolute inset-0 justify-end" style={{ pointerEvents: 'none' }}>
          <View className="bg-black/45 p-4">
            {banner.title ? (
              <Text className="text-base font-bold text-text-inverse" numberOfLines={2}>
                {banner.title}
              </Text>
            ) : null}
            {banner.subtitle ? (
              <Text className="mt-0.5 text-xs text-text-inverse/90" numberOfLines={2}>
                {banner.subtitle}
              </Text>
            ) : null}
            {banner.cta_label && pressable ? (
              <View className="mt-2 self-start rounded-full bg-surface px-3 py-1">
                <Text className="text-xs font-bold text-brand-500">{banner.cta_label}</Text>
              </View>
            ) : null}
          </View>
        </View>
      ) : null}
    </View>
  );

  return (
    <View style={{ width }} className="px-5">
      {pressable ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={banner.title ?? label}
          onPress={onPress}
          className="active:opacity-90"
        >
          {card}
        </Pressable>
      ) : (
        card
      )}
    </View>
  );
}

/**
 * The one live player. Mounted only for the visible video slide; unmounting
 * it (swipe away, offline, error, Home unmounted) releases the player, which
 * `useVideoPlayer` owns. Hidden until its first frame, so the poster under it
 * is what shows while the stream starts.
 */
function SlideVideo({
  url,
  label,
  paused,
  onEnded,
  onError,
}: {
  url: string;
  label: string;
  paused: boolean;
  onEnded?: () => void;
  onError: () => void;
}) {
  const [firstFrame, setFirstFrame] = useState(false);
  const player = useVideoPlayer(url, (instance) => {
    instance.muted = true;
    // The slider moves on when the clip ends; looping would hold it forever.
    instance.loop = false;
    instance.timeUpdateEventInterval = 0.5;
  });

  // Home blurred, app backgrounded or the thumb on the slider: hold the frame.
  useEffect(() => {
    try {
      if (paused) player.pause();
      else player.play();
    } catch {
      // Already released: unmount raced the effect.
    }
  }, [paused, player]);

  useEventListener(player, 'statusChange', ({ status }) => {
    if (status === 'error') onError();
  });
  useEventListener(player, 'timeUpdate', ({ currentTime }) => {
    if (currentTime > 0) setFirstFrame(true);
  });
  useEventListener(player, 'playToEnd', () => onEnded?.());

  return (
    // Touch-transparent so a tap reaches the slide's link; VideoView is an
    // inline surface (no native controls, no fullscreen) — "plays inline".
    <View
      testID="banner-video"
      style={[StyleSheet.absoluteFill, { opacity: firstFrame ? 1 : 0, pointerEvents: 'none' }]}
    >
      <VideoView
        player={player}
        nativeControls={false}
        contentFit="cover"
        onFirstFrameRender={() => setFirstFrame(true)}
        style={{ width: '100%', height: '100%' }}
        accessibilityLabel={label}
      />
    </View>
  );
}
