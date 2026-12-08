import { render, screen } from '@testing-library/react-native';

import { InlineError } from '@/components/ui/States';

// Regression: a payment-method message passed as a string must show as written, not be
// replaced by the generic "try again" text that non-API errors get.
describe('InlineError', () => {
  it('shows a plain message string as written', async () => {
    await render(<InlineError error="Choose how to pay first." />);

    expect(screen.getByText('Choose how to pay first.')).toBeTruthy();
  });

  it('shows the generic retry text for an unknown error object', async () => {
    await render(<InlineError error={{ unexpected: true }} />);

    expect(screen.queryByText('Choose how to pay first.')).toBeNull();
    expect(screen.getByText(/try again|retry/i)).toBeTruthy();
  });
});
