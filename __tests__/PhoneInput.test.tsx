import { fireEvent, render, screen } from '@testing-library/react-native';
import { useState } from 'react';

import { PhoneInput } from '@/components/ui';
import { normalizePhone } from '@/lib/phone';

function Harness({ initial = '', onValue }: { initial?: string; onValue?: (v: string) => void }) {
  const [value, setValue] = useState(initial);
  return (
    <PhoneInput
      label="Phone"
      testID="phone"
      value={value}
      onChangeText={(v) => {
        setValue(v);
        onValue?.(v);
      }}
    />
  );
}

describe('PhoneInput', () => {
  it('defaults to Saudi Arabia and reports E.164, dropping the leading 0', async () => {
    const onValue = jest.fn();
    await render(<Harness onValue={onValue} />);

    expect(screen.getByRole('button', { name: /Saudi Arabia, \+966/ })).toBeTruthy();
    const field = screen.getByTestId('phone');
    expect(field.props.placeholder).toBe('512345678');
    expect(field.props.keyboardType).toBe('phone-pad');

    await fireEvent.changeText(field, '0512345678');
    expect(onValue).toHaveBeenLastCalledWith('+966512345678');
  });

  it('reports an incomplete number as invalid, against the chosen country', async () => {
    const onValue = jest.fn();
    await render(<Harness onValue={onValue} />);
    await fireEvent.changeText(screen.getByTestId('phone'), '5123');
    const last = onValue.mock.calls.at(-1)?.[0];
    expect(last).toBe('+9665123');
    expect(normalizePhone(last)).toBeNull();
  });

  it('prefills a legacy Bangladeshi value into the right country', async () => {
    await render(<Harness initial="01712345678" />);
    expect(screen.getByRole('button', { name: /Bangladesh, \+880/ })).toBeTruthy();
    expect(screen.getByTestId('phone').props.value).toBe('1712345678');
  });

  it('switches country from the searchable list and re-reports the number', async () => {
    const onValue = jest.fn();
    await render(<Harness onValue={onValue} />);
    await fireEvent.changeText(screen.getByTestId('phone'), '01712345678');

    await fireEvent.press(screen.getByTestId('phone-country'));
    await fireEvent.changeText(screen.getByLabelText('Search countries'), '880');
    expect(screen.queryByRole('button', { name: 'Saudi Arabia +966' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Bangladesh +880' }));

    expect(onValue).toHaveBeenLastCalledWith('+8801712345678');
    expect(screen.getByRole('button', { name: /Bangladesh, \+880/ })).toBeTruthy();
  });

  it('keeps the number row left to right', async () => {
    await render(<Harness />);
    const style = [screen.getByTestId('phone').props.style].flat(Infinity);
    expect(style).toEqual(expect.arrayContaining([expect.objectContaining({ writingDirection: 'ltr', textAlign: 'left' })]));
  });
});
