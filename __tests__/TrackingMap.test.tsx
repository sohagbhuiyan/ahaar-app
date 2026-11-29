import { fireEvent, render, screen } from '@testing-library/react-native';

import { shouldRefit, TrackingMap } from '@/components/shared/TrackingMap';
import { normalizeTracking } from '@/lib/api/endpoints/tracking';
import type { Tracking } from '@/lib/api/types/tracking';
import { binaryHasGoogleMapsKey, canUseNativeMap, loadWebView, usesNativeMap } from '@/lib/maps/native';

const mockUsesNativeMap = usesNativeMap as jest.MockedFunction<typeof usesNativeMap>;
const mockLoadWebView = loadWebView as jest.MockedFunction<typeof loadWebView>;

function tracking(overrides: Record<string, unknown> = {}): Tracking {
  return normalizeTracking({
    subject: 'order',
    id: 9,
    status: 'accepted',
    order_status: 'confirmed',
    is_live: true,
    is_final: false,
    timeline: [],
    rider: { name: 'Tariq', phone: '+966500000000', vehicle_type: 'bike' },
    rider_location: { lat: 24.71, lng: 46.67, updated_at: new Date().toISOString(), is_stale: false, stale_after_s: 90 },
    pickup: { lat: 24.7, lng: 46.6, label: 'Kitchen' },
    destination: { lat: 24.72, lng: 46.68, label: 'Home' },
    route: { towards: 'pickup', polyline: null, distance_m: 900, duration_s: 240, eta: null, source: 'estimate' },
    poll_seconds: 15,
    ...overrides,
  });
}

describe('native map availability', () => {
  it('never mounts a Google map on Android without a key in the binary', () => {
    expect(canUseNativeMap('android', true, false)).toBe(false);
    expect(canUseNativeMap('android', true, true)).toBe(true);
    expect(canUseNativeMap('ios', true, false)).toBe(true);
    // A dev client without react-native-maps' native half: never, anywhere.
    expect(canUseNativeMap('ios', false, true)).toBe(false);
    expect(canUseNativeMap('web', true, true)).toBe(false);
  });

  it('reads the key flag from the embedded manifest only', () => {
    expect(binaryHasGoogleMapsKey({ googleMapsAndroid: true })).toBe(true);
    expect(binaryHasGoogleMapsKey({ googleMapsAndroid: false })).toBe(false);
    // APKs built before the flag existed, or an unreadable manifest.
    expect(binaryHasGoogleMapsKey({})).toBe(false);
    expect(binaryHasGoogleMapsKey(null)).toBe(false);
  });
});

describe('shouldRefit', () => {
  const fitted = { fitted: true, hasRider: true, phase: 'pickup' };

  it('fits on first load and when the rider first appears', () => {
    expect(shouldRefit({ fitted: false, hasRider: false, phase: '' }, { hasRider: false, phase: 'pickup' }, false)).toBe(true);
    expect(shouldRefit({ ...fitted, hasRider: false }, { hasRider: true, phase: 'pickup' }, true)).toBe(true);
  });

  it('does not re-fit on an ordinary poll', () => {
    expect(shouldRefit(fitted, { hasRider: true, phase: 'pickup' }, false)).toBe(false);
  });

  it('re-fits on a leg change only if the customer has not moved the map', () => {
    expect(shouldRefit(fitted, { hasRider: true, phase: 'destination' }, false)).toBe(true);
    expect(shouldRefit(fitted, { hasRider: true, phase: 'destination' }, true)).toBe(false);
  });
});

describe('TrackingMap', () => {
  afterEach(() => {
    mockUsesNativeMap.mockImplementation(() => true);
    mockLoadWebView.mockImplementation(() => require('react-native-webview'));
  });

  it('draws the native map with rider, kitchen and home pins, an ETA and a recenter button', async () => {
    await render(<TrackingMap tracking={tracking()} />);

    expect(screen.getByTestId('map-view')).toBeTruthy();
    expect(screen.queryByTestId('web-view')).toBeNull();
    expect(screen.getAllByTestId('map-marker')).toHaveLength(3);
    expect(screen.getByText('~4 min')).toBeTruthy();
    fireEvent.press(screen.getByTestId('tracking-map-recenter'));
    expect(screen.getByLabelText('Show rider and destination')).toBeTruthy();
  });

  it('falls back to the OpenStreetMap WebView without a native map (no Maps key)', async () => {
    mockUsesNativeMap.mockImplementation(() => false);
    await render(<TrackingMap tracking={tracking()} />);

    expect(screen.getByTestId('web-view')).toBeTruthy();
    expect(screen.queryByTestId('map-view')).toBeNull();
    expect(screen.getByTestId('tracking-map-recenter')).toBeTruthy();
  });

  it('says the map is unavailable when the binary has neither', async () => {
    mockUsesNativeMap.mockImplementation(() => false);
    mockLoadWebView.mockImplementation(() => null);
    await render(<TrackingMap tracking={tracking()} />);

    expect(screen.queryByTestId('web-view')).toBeNull();
    expect(screen.queryByTestId('map-view')).toBeNull();
    expect(screen.getByText('The map couldn’t load')).toBeTruthy();
  });

  it('shows "signal lost" once the fix is older than stale_after_s', async () => {
    const twoMinAgo = new Date(Date.now() - 120_000).toISOString();
    await render(
      <TrackingMap
        tracking={tracking({
          rider_location: { lat: 24.71, lng: 46.67, updated_at: twoMinAgo, is_stale: true, stale_after_s: 60 },
        })}
      />,
    );
    expect(screen.getByTestId('tracking-map-stale')).toBeTruthy();
    expect(screen.getByText(/Signal lost/)).toBeTruthy();
  });

  it('shows no signal-lost chip inside the window', async () => {
    const tenSecAgo = new Date(Date.now() - 10_000).toISOString();
    await render(
      <TrackingMap
        tracking={tracking({
          rider_location: { lat: 24.71, lng: 46.67, updated_at: tenSecAgo, is_stale: false, stale_after_s: 60 },
        })}
      />,
    );
    expect(screen.queryByTestId('tracking-map-stale')).toBeNull();
  });
});
