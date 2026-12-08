import type { SavedCard } from '@/lib/api/endpoints/savedCards';
import {
  brandLabel,
  cleanCvc,
  expiryLabel,
  nextAfterChoice,
  preselectedCard,
  withSaveFlag,
} from '@/lib/savedCards';

function card(overrides: Partial<SavedCard> & { id: number }): SavedCard {
  return {
    brand: 'mada',
    last_four: '4242',
    expiry_month: 12,
    expiry_year: 2030,
    holder_name: null,
    is_default: false,
    expired: false,
    ...overrides,
  };
}

describe('nextAfterChoice', () => {
  it('sends a new card to the hosted page, keeping the save choice', () => {
    expect(nextAfterChoice({ kind: 'new', save: true })).toEqual({ action: 'hosted', save: true });
    expect(nextAfterChoice({ kind: 'new', save: false })).toEqual({ action: 'hosted', save: false });
  });

  it('opens the bank page when a saved card needs 3-D Secure', () => {
    expect(
      nextAfterChoice({ kind: 'charged', transactionUrl: 'https://api.moyasar.com/v1/transaction_auths/1' }),
    ).toEqual({ action: 'challenge', url: 'https://api.moyasar.com/v1/transaction_auths/1' });
  });

  it('is done when a saved card was charged without a challenge', () => {
    expect(nextAfterChoice({ kind: 'charged', transactionUrl: null })).toEqual({ action: 'done' });
  });
});

describe('preselectedCard', () => {
  it('pre-selects the default card when it can still be charged', () => {
    const cards = [card({ id: 1 }), card({ id: 2, is_default: true })];
    expect(preselectedCard(cards)?.id).toBe(2);
  });

  it('skips an expired default and takes the first usable card', () => {
    const cards = [card({ id: 1, is_default: true, expired: true }), card({ id: 2 })];
    expect(preselectedCard(cards)?.id).toBe(2);
  });

  it('pre-selects nothing when every card has expired or there are none', () => {
    expect(preselectedCard([card({ id: 1, expired: true })])).toBeNull();
    expect(preselectedCard([])).toBeNull();
  });
});

describe('card labels', () => {
  it('reads brands in title case and falls back to Card', () => {
    expect(brandLabel('mada')).toBe('Mada');
    expect(brandLabel('VISA')).toBe('Visa');
    expect(brandLabel(null)).toBe('Card');
  });

  it('shows the expiry as MM/YY', () => {
    expect(expiryLabel({ expiry_month: 3, expiry_year: 2031 })).toBe('03/31');
  });
});

describe('cleanCvc', () => {
  it('keeps digits only, up to four', () => {
    expect(cleanCvc('12a3')).toBe('123');
    expect(cleanCvc('123456')).toBe('1234');
    expect(cleanCvc('')).toBe('');
  });
});

describe('withSaveFlag', () => {
  it('leaves the URL alone when the card is not to be saved', () => {
    expect(withSaveFlag('https://ahaar.store/payments/pay?payment=5&ticket=t', false)).toBe(
      'https://ahaar.store/payments/pay?payment=5&ticket=t',
    );
  });

  it('adds save=1 with the right separator', () => {
    expect(withSaveFlag('https://ahaar.store/payments/pay?payment=5&ticket=t', true)).toBe(
      'https://ahaar.store/payments/pay?payment=5&ticket=t&save=1',
    );
    expect(withSaveFlag('https://ahaar.store/payments/pay', true)).toBe(
      'https://ahaar.store/payments/pay?save=1',
    );
  });
});
