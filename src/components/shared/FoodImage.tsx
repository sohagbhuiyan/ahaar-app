import { memo, useState } from 'react';
import { Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { FOOD_BLURHASH } from '@/lib/constants/images';
import { cn } from '@/lib/utils';
import type { ImageWidth } from '@/lib/sizedImage';

import { SizedImage } from './SizedImage';

type GlyphSize = 'sm' | 'md' | 'lg';

const GLYPH_CLASS: Record<GlyphSize, string> = {
  sm: 'text-base',
  md: 'text-2xl',
  lg: 'text-5xl',
};

/** The copy to download: a thumbnail, a card, a full-width picture. */
const COPY_WIDTH: Record<GlyphSize, ImageWidth> = { sm: 320, md: 640, lg: 1080 };

/** Shapes already seen, so a picture shown again takes its place without a jump. */
const ratios = new Map<string, number>();

interface Props {
  /** The absolute `image_url` a customer endpoint returns, or null. */
  uri: string | null | undefined;
  /**
   * Screen-reader name. Leave it off for a thumbnail sitting next to the dish's
   * own name, or the name is read twice.
   */
  label?: string;
  /** The frame: size, radius, margins — e.g. `h-12 w-12 rounded-xl`. */
  className?: string;
  /** Frame style that has no class, e.g. `{ aspectRatio: 16 / 10 }`. */
  style?: StyleProp<ViewStyle>;
  /** Shown when there is no picture. 🍽️ for dishes and plans, 🍱 for boxes. */
  glyph?: string;
  glyphSize?: GlyphSize;
  /** On the picture; the fallback carries `${testID}-fallback`. */
  testID?: string;
  /**
   * The frame takes the picture's own shape: all of it, edge to edge, with no
   * space beside it. For cards and detail screens; give a width, not a height.
   */
  follow?: boolean;
  /** Crops to fill the frame: category tiles only. */
  cover?: boolean;
  /** Width ÷ height, once known. */
  onRatio?: (ratio: number) => void;
  /** Drawn over the picture — a "Sold out" scrim, say. */
  children?: React.ReactNode;
}

/**
 * A dish, plan or meal box picture, with one fallback everywhere.
 *
 * Never cropped. With `follow` the frame takes the picture's shape; a thumbnail
 * keeps its size and the picture sits in it at its own shape.
 *
 * Before this, each screen handled a missing picture its own way: an empty grey
 * square on one, a 🍱 on another, nothing at all on a third — which reads as a
 * broken load rather than "no photo yet". The fallback is also taken when a URL
 * is present but fails to load (a deleted upload, a dead CDN link), since a
 * blurhash that never resolves looks exactly like a hang.
 */
function FoodImageComponent({
  uri,
  label,
  className,
  style,
  glyph = '🍽️',
  glyphSize = 'md',
  testID,
  follow = false,
  cover = false,
  onRatio,
  children,
}: Props) {
  // The URL that failed, not a bare flag: a recycled list row handed a new URL
  // must try it rather than inherit the previous row's failure.
  const [failedUri, setFailedUri] = useState<string | null>(null);
  const src = uri && uri !== failedUri ? uri : null;

  const [loaded, setLoaded] = useState<{ uri: string; ratio: number } | null>(null);
  const known = src ? (loaded?.uri === src ? loaded.ratio : ratios.get(src)) : undefined;
  const ratio = cover ? undefined : known;
  const inset = ratio !== undefined && !follow;

  return (
    <View
      className={cn(
        'items-center justify-center overflow-hidden',
        ratio === undefined && 'bg-surface-muted',
        className,
      )}
      style={follow && ratio !== undefined ? [style, { aspectRatio: ratio }] : style}
    >
      {src ? (
        <SizedImage
          uri={src}
          width={COPY_WIDTH[glyphSize]}
          placeholder={{ blurhash: FOOD_BLURHASH }}
          placeholderContentFit="cover"
          contentFit={cover ? 'cover' : 'contain'}
          transition={200}
          // Both caches: survives scroll-away and app restart.
          cachePolicy="memory-disk"
          recyclingKey={src}
          onLoad={({ source }) => {
            if (!source?.width || !source.height) return;
            const next = source.width / source.height;
            ratios.set(src, next);
            setLoaded({ uri: src, ratio: next });
            onRatio?.(next);
          }}
          onError={() => setFailedUri(src)}
          style={
            inset
              ? {
                  aspectRatio: ratio,
                  maxWidth: '100%',
                  maxHeight: '100%',
                  borderRadius: glyphSize === 'lg' ? 0 : 8,
                  ...(ratio < 1 ? { height: '100%' } : { width: '100%' }),
                }
              : { width: '100%', height: '100%' }
          }
          accessibilityLabel={label}
          testID={testID}
        />
      ) : (
        <View
          testID={testID ? `${testID}-fallback` : undefined}
          accessible={Boolean(label)}
          accessibilityRole={label ? 'image' : undefined}
          accessibilityLabel={label}
          className="h-full w-full items-center justify-center bg-brand-50"
        >
          <Text
            className={GLYPH_CLASS[glyphSize]}
            accessibilityElementsHidden
            importantForAccessibility="no"
          >
            {glyph}
          </Text>
        </View>
      )}

      {children}
    </View>
  );
}

export const FoodImage = memo(FoodImageComponent);
