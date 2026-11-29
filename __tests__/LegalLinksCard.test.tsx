/**
 * Profile → "Legal & policies": every customer policy opens on the website,
 * in the app's language.
 */
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import * as WebBrowser from 'expo-web-browser';

import { LegalLinksCard } from '@/components/shared/LegalLinksCard';
import { POLICY_LINKS, WEBSITE_URL } from '@/lib/legal';
import { useLanguageStore } from '@/lib/store/useLanguageStore';

jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn(() => Promise.resolve()) }));
const openBrowser = WebBrowser.openBrowserAsync as jest.Mock;

beforeEach(() => openBrowser.mockClear());
afterEach(async () => {
  await act(async () => {
    await useLanguageStore.getState().setLocale('en');
  });
});

describe('LegalLinksCard', () => {
  it('lists every policy, including refunds, cancellations and account deletion', async () => {
    await render(<LegalLinksCard />);
    expect(screen.getAllByRole('link')).toHaveLength(POLICY_LINKS.length);
    for (const label of ['Terms & Conditions', 'Privacy Policy', 'Refund Policy', 'Cancellation Policy', 'Subscription Policy', 'Cookie Policy', 'Account & data deletion']) {
      expect(screen.getByText(label)).toBeTruthy();
    }
  });

  it('opens the page on the website in the app language', async () => {
    await act(async () => {
      await useLanguageStore.getState().setLocale('ar');
    });
    await render(<LegalLinksCard />);

    await act(async () => {
      fireEvent.press(screen.getAllByRole('link')[2]);
    });

    expect(openBrowser).toHaveBeenCalledWith(`${WEBSITE_URL}/ar/refund-policy`, expect.any(Object));
  });
});
