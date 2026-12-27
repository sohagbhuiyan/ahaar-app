/**
 * Small copies of uploaded pictures.
 *
 * The API makes a WebP copy of anything under `/storage/` at three widths
 * (`/storage/_sized/<width>/<path>.webp`, see SizedImage.php). A menu photo is
 * 200–500 kB as uploaded and 15–60 kB at the size a card shows it, which is most
 * of what the app downloads. Pictures from elsewhere are left as they are.
 */
export type ImageWidth = 320 | 640 | 1080;

const UPLOAD = /^(https?:\/\/[^/?#]+\/storage\/)(?!_sized\/)([A-Za-z0-9_\-/.]+\.(?:jpe?g|png|webp))$/i;

/** Originals whose small copy could not be loaded: not asked for again until the app restarts. */
const withoutCopy = new Set<string>();

export function sizedImageUrl(url: string, width: ImageWidth): string {
  if (withoutCopy.has(url)) return url;
  const match = UPLOAD.exec(url);
  return match ? `${match[1]}_sized/${width}/${match[2]}.webp` : url;
}

/** The copy failed: from now on this picture comes as uploaded. */
export function forgetSizedImage(url: string): void {
  withoutCopy.add(url);
}
