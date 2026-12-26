import { fireEvent, render } from '@testing-library/react-native';

import { PlanCard } from '@/components/shared/PlanCard';
import * as geo from '@/lib/api/endpoints/geo';
import { normalizePlan } from '@/lib/api/normalize';
import { lookupFromPlace } from '@/lib/location/lookup';
import { planUnavailable } from '@/lib/plans';
import '@/lib/i18n';

jest.mock('@/lib/api/endpoints/geo', () => ({
  reverseGeocode: jest.fn(),
  getServiceArea: jest.fn(),
}));

const plan = (extra: Record<string, unknown>) =>
  normalizePlan({ id: 1, name: 'Monthly Lunch', duration_days: 30, price: '100.00', slots: [{ id: 1, name: 'Lunch' }], ...extra });

describe('plans that cannot be subscribed to', () => {
  it('reads coming soon and unavailable from the API, and trusts an older API', () => {
    expect(planUnavailable(plan({ coming_soon: true }))).toBe(true);
    expect(planUnavailable(plan({ available: false }))).toBe(true);
    expect(planUnavailable(plan({ slots: [] }))).toBe(true);
    expect(planUnavailable(plan({}))).toBe(false);
  });

  it('only opens to show the food, never to subscribe', async () => {
    const onPress = jest.fn();
    const onSelect = jest.fn();
    const screen = await render(<PlanCard plan={plan({ coming_soon: true })} onPress={onPress} onSelect={onSelect} />);

    await fireEvent.press(screen.getByText('View food'));

    expect(onPress).toHaveBeenCalled();
    expect(onSelect).not.toHaveBeenCalled();
    expect(screen.getByText('Coming soon')).toBeTruthy();
  });
});

describe('service area comes from the server', () => {
  const place = { place_id: 'x', country_code: 'SA', lat: 21.5812, lng: 39.171, line1: 'Street', area: 'As Safa', city: 'Jeddah' };

  it('takes the server’s answer and words', async () => {
    (geo.getServiceArea as jest.Mock).mockResolvedValue({ supported: false, message: 'AHAAR is currently unavailable in As Safa.' });
    const lookup = await lookupFromPlace(place as never, 'search');
    expect(lookup.supported).toBe(false);
    expect(lookup.message).toContain('As Safa');
  });

  it('does not block when the server cannot answer: saving asks again', async () => {
    (geo.getServiceArea as jest.Mock).mockResolvedValue(null);
    expect((await lookupFromPlace(place as never, 'search')).supported).toBe(true);
  });
});
