import { StyleSheet } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';

import { FoodImage } from '@/components/shared/FoodImage';

const frameOf = () => StyleSheet.flatten(screen.getByTestId('dish').parent!.props.style);

it('gives a card frame the shape of its picture, so nothing is cut and no space is left', async () => {
  await render(<FoodImage uri="https://api.test/tall.webp" testID="dish" follow />);
  await fireEvent(screen.getByTestId('dish'), 'load', { source: { width: 1408, height: 1760 } });
  expect(frameOf().aspectRatio).toBeCloseTo(0.8);
  expect(screen.getByTestId('dish').props.contentFit).toBe('contain');
});

it('keeps a thumbnail frame and draws the picture in it at its own shape', async () => {
  await render(<FoodImage uri="https://api.test/wide.webp" testID="dish" />);
  await fireEvent(screen.getByTestId('dish'), 'load', { source: { width: 1500, height: 1000 } });
  expect(frameOf()?.aspectRatio).toBeUndefined();
  expect(screen.getByTestId('dish').props.contentFit).toBe('contain');
});
