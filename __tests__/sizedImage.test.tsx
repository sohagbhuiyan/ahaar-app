import { fireEvent, render, screen } from '@testing-library/react-native';

import { FoodImage } from '@/components/shared/FoodImage';
import { forgetSizedImage, sizedImageUrl } from '@/lib/sizedImage';

const HOST = 'https://api.ahaar.store/storage';

describe('small copies of pictures', () => {
  it('asks for a copy of an upload', () => {
    expect(sizedImageUrl(`${HOST}/menu/a.jpg`, 640)).toBe(`${HOST}/_sized/640/menu/a.jpg.webp`);
  });

  it.each([
    'https://images.example.com/a.jpg',
    `${HOST}/_sized/320/menu/a.jpg.webp`,
    `${HOST}/videos/a.mp4`,
    `${HOST}/menu/a b.jpg`,
    'file:///data/photo.jpg',
  ])('leaves %s as it is', (url) => {
    expect(sizedImageUrl(url, 320)).toBe(url);
  });

  it('does not ask again for a copy that failed', () => {
    forgetSizedImage(`${HOST}/menu/gone.jpg`);
    expect(sizedImageUrl(`${HOST}/menu/gone.jpg`, 320)).toBe(`${HOST}/menu/gone.jpg`);
  });

  it('shows the original when the copy fails, and the plate only when both do', async () => {
    const uri = `${HOST}/menu/b.jpg`;
    await render(<FoodImage uri={uri} testID="dish" />);
    const shown = () => JSON.stringify(screen.getByTestId('dish').props.source);
    expect(shown()).toContain('/_sized/640/menu/b.jpg.webp');

    await fireEvent(screen.getByTestId('dish'), 'error', { nativeEvent: { error: '404' } });
    expect(shown()).toContain(uri);

    await fireEvent(screen.getByTestId('dish'), 'error', { nativeEvent: { error: '404' } });
    expect(screen.getByTestId('dish-fallback')).toBeTruthy();
  });
});
