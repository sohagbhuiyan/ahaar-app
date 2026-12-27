import { useState } from 'react';
import { Image, type ImageProps } from 'expo-image';

import { forgetSizedImage, sizedImageUrl, type ImageWidth } from '@/lib/sizedImage';

interface Props extends Omit<ImageProps, 'source'> {
  /** The picture as uploaded. */
  uri: string;
  width: ImageWidth;
}

/**
 * expo-image with the small copy of an uploaded picture. When the copy can't be
 * loaded the original is tried before `onError` is called.
 */
export function SizedImage({ uri, width, onError, ...rest }: Props) {
  const [, setFellBack] = useState<string | null>(null);
  const url = sizedImageUrl(uri, width);

  return (
    <Image
      {...rest}
      source={{ uri: url }}
      onError={(event) => {
        if (url === uri) {
          onError?.(event);
          return;
        }
        forgetSizedImage(uri);
        setFellBack(uri);
      }}
    />
  );
}
