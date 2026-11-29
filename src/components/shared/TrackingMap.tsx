import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Easing, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import type MapView from 'react-native-maps';
import type { LatLng as MapLatLng } from 'react-native-maps';
import type { WebView } from 'react-native-webview';

import LocateIcon from '@/components/icons/LocateIcon';
import type { Tracking } from '@/lib/api/types/tracking';
import { loadMaps, loadWebView, usesNativeMap } from '@/lib/maps/native';
import { colors } from '@/lib/theme';
import { glideMs, type LiveRiderLocation, useLiveRiderLocation } from '@/lib/tracking/liveLocation';
import { etaMinutes, fitPoints, headingToKitchen, mapPoints, routeLine } from '@/lib/tracking/status';
import type { LatLng } from '@/lib/tracking/polyline';
import { cn, formatRelativeTime } from '@/lib/utils';

import { MapBoundary, MapUnavailable } from './PickerMap';

interface Props {
  tracking: Tracking;
  className?: string;
}

/** Edge padding when fitting every pin into view. */
const FIT_PADDING = { top: 56, right: 48, bottom: 48, left: 48 };

/**
 * When the map re-frames itself (pure, so it is tested without a map):
 *  - the first time it can (nothing fitted yet);
 *  - when the rider first appears — always, it's the moment the customer
 *    is waiting for;
 *  - when the leg changes (kitchen → customer), unless the customer has
 *    panned or zoomed since the last fit.
 * Never on an ordinary poll: the customer may be looking at something.
 * The recenter button re-frames on demand.
 */
export function shouldRefit(
  prev: { fitted: boolean; hasRider: boolean; phase: string },
  next: { hasRider: boolean; phase: string },
  userMoved: boolean,
): boolean {
  if (!prev.fitted) return true;
  if (next.hasRider && !prev.hasRider) return true;
  return next.phase !== prev.phase && !userMoved;
}

/**
 * The delivery on a map: the kitchen, the customer's address, the rider
 * (from `accepted` on, while the server shares their position) and the
 * route between.
 *
 * Same split as the location picker's `PickerMap`: native Google/Apple when
 * the installed binary can draw it (see `lib/maps/native`), Leaflet +
 * OpenStreetMap in a WebView otherwise — so a build without a Maps key never
 * mounts a Google MapView and still shows a real map instead of crashing.
 */
export function TrackingMap({ tracking, className }: Props) {
  const { t } = useTranslation();
  const line = useMemo(() => routeLine(tracking), [tracking]);
  const points = useMemo(() => mapPoints(tracking), [tracking]);
  // The rider's position comes only from here (Phase 2 swaps the source, not this screen).
  const live = useLiveRiderLocation(tracking);
  const riderLat = live?.lat ?? null;
  const riderLng = live?.lng ?? null;
  const targets = useMemo(
    () => fitPoints(tracking, riderLat !== null && riderLng !== null ? { lat: riderLat, lng: riderLng } : null),
    [tracking, riderLat, riderLng],
  );
  const phase = headingToKitchen(tracking) ? 'pickup' : 'destination';
  const [recenter, setRecenter] = useState(0);
  const native = usesNativeMap();
  const minutes = tracking.is_final ? null : etaMinutes(tracking.route);

  if (points.length === 0) return null;

  return (
    <View
      accessibilityLabel={t('tracking.map.a11y')}
      testID="tracking-map"
      className={cn('h-60 overflow-hidden rounded-3xl bg-surface-muted', className)}
    >
      <MapBoundary>
        {native ? (
          <NativeTrackingMap
            tracking={tracking}
            live={live}
            line={line}
            points={points}
            targets={targets}
            phase={phase}
            recenter={recenter}
          />
        ) : (
          <WebTrackingMap
            tracking={tracking}
            live={live}
            line={line}
            targets={targets}
            phase={phase}
            recenter={recenter}
          />
        )}
      </MapBoundary>

      {live?.isStale ? (
        <View
          accessibilityRole="alert"
          testID="tracking-map-stale"
          className="absolute start-3 top-3 flex-row items-center gap-1.5 rounded-full bg-warning-soft px-3 py-1"
        >
          <View className="h-1.5 w-1.5 rounded-full bg-warning" />
          <Text className="text-[11px] font-semibold text-warning">
            {live.ageSeconds !== null
              ? t('tracking.map.signalLost', { ago: lastSeen(live.ageSeconds) })
              : t('tracking.map.stale')}
          </Text>
        </View>
      ) : null}

      {minutes !== null && live ? (
        <View
          testID="tracking-map-eta"
          className="absolute end-3 top-3 rounded-full bg-surface px-3 py-1"
          style={styles.pinShadow}
        >
          <Text className="text-[11px] font-bold text-text-primary">
            {t('tracking.map.eta', { minutes: Math.max(1, minutes) })}
          </Text>
        </View>
      ) : null}

      <Pressable
        testID="tracking-map-recenter"
        accessibilityRole="button"
        accessibilityLabel={t('tracking.map.recenter')}
        hitSlop={8}
        onPress={() => setRecenter((n) => n + 1)}
        className="absolute bottom-3 end-3 h-9 w-9 items-center justify-center rounded-full bg-surface"
        style={styles.pinShadow}
      >
        <LocateIcon color={colors.brand[500]} size={18} />
      </Pressable>
    </View>
  );
}

// ── Native ───────────────────────────────────────────────────────────────────

interface FitProps {
  /** What to frame (`fitPoints`). */
  targets: LatLng[];
  /** `pickup` | `destination`: which leg the rider is on. */
  phase: string;
  /** Bumped by the recenter button. */
  recenter: number;
}

function NativeTrackingMap({
  tracking,
  live,
  line,
  points,
  targets,
  phase,
  recenter,
}: {
  tracking: Tracking;
  live: LiveRiderLocation | null;
  line: LatLng[];
  points: LatLng[];
} & FitProps) {
  const { t } = useTranslation();
  const { default: NativeMapView, Marker, Polyline, PROVIDER_GOOGLE } = loadMaps();
  const map = useRef<MapView>(null);
  const [ready, setReady] = useState(false);
  const hasRider = live !== null;
  const last = useRef({ fitted: false, hasRider: false, phase: '', recenter: 0 });
  const userMoved = useRef(false);

  useEffect(() => {
    if (!ready || targets.length === 0) return;
    const prev = last.current;
    const recentered = recenter !== prev.recenter;
    const refit = recentered || shouldRefit(prev, { hasRider, phase }, userMoved.current);
    last.current = { fitted: prev.fitted || refit, hasRider, phase, recenter };
    if (!refit) return;
    userMoved.current = false;
    if (targets.length === 1) {
      map.current?.animateToRegion({ ...targets[0], latitudeDelta: 0.01, longitudeDelta: 0.01 }, 400);
    } else {
      map.current?.fitToCoordinates(targets, { edgePadding: FIT_PADDING, animated: true });
    }
  }, [ready, targets, hasRider, phase, recenter]);

  const first = points[0];

  return (
    <NativeMapView
      ref={map}
      style={StyleSheet.absoluteFill}
      provider={Platform.OS === 'android' ? PROVIDER_GOOGLE : undefined}
      initialRegion={{ ...first, latitudeDelta: 0.04, longitudeDelta: 0.04 }}
      onMapReady={() => setReady(true)}
      // Any touch on the map is the customer looking around: stop re-framing for them.
      onTouchStart={() => {
        userMoved.current = true;
      }}
      showsMyLocationButton={false}
      showsCompass={false}
      toolbarEnabled={false}
      rotateEnabled={false}
      pitchEnabled={false}
    >
      {line.length >= 2 ? (
        <Polyline
          coordinates={line}
          strokeColor={colors.brand[500]}
          strokeWidth={4}
          lineDashPattern={tracking.route?.polyline ? undefined : [8, 6]}
        />
      ) : null}

      {tracking.pickup ? (
        <Marker
          coordinate={{ latitude: tracking.pickup.lat, longitude: tracking.pickup.lng }}
          title={t('tracking.map.kitchen')}
          description={tracking.pickup.label ?? undefined}
          tracksViewChanges={false}
          anchor={{ x: 0.5, y: 0.5 }}
        >
          <Pin glyph="🍳" tone="kitchen" />
        </Marker>
      ) : null}

      {tracking.destination ? (
        <Marker
          coordinate={{ latitude: tracking.destination.lat, longitude: tracking.destination.lng }}
          title={t('tracking.map.home')}
          description={tracking.destination.label ?? undefined}
          tracksViewChanges={false}
          anchor={{ x: 0.5, y: 0.5 }}
        >
          <Pin glyph="🏠" tone="home" />
        </Marker>
      ) : null}

      {live ? (
        <RiderMarker
          live={live}
          pollSeconds={tracking.poll_seconds}
          title={tracking.rider?.name ?? t('tracking.map.rider')}
          glyph={tracking.rider?.vehicle_type === 'car' ? '🚗' : '🛵'}
        />
      ) : null}
    </NativeMapView>
  );
}

/** "5m ago" for an age in seconds, in the app's relative-time wording. */
function lastSeen(ageSeconds: number): string {
  return formatRelativeTime(new Date(0).toISOString(), new Date(ageSeconds * 1000));
}

/**
 * The rider glides from fix to fix (about as long as they took between them)
 * instead of jumping on every poll. Animated outside React renders.
 */
function RiderMarker({
  live,
  pollSeconds,
  title,
  glyph,
}: {
  live: LiveRiderLocation;
  pollSeconds: number | null;
  title: string;
  glyph: string;
}) {
  const { AnimatedRegion, MarkerAnimated } = loadMaps();
  const [region] = useState(
    () => new AnimatedRegion({ latitude: live.lat, longitude: live.lng, latitudeDelta: 0, longitudeDelta: 0 }),
  );
  const prev = useRef<{ lat: number; lng: number; updatedAt: string | null } | null>(null);

  useEffect(() => {
    const next = { lat: live.lat, lng: live.lng, updatedAt: live.updatedAt };
    const ms = glideMs(prev.current, next, pollSeconds);
    prev.current = next;
    const to = { latitude: next.lat, longitude: next.lng, latitudeDelta: 0, longitudeDelta: 0 };
    region.stopAnimation(() => {});
    if (ms === 0) {
      region.setValue(to);
      return;
    }
    // `toValue` is required by the RN type but unused: AnimatedRegion animates each field.
    const glide = region.timing({ ...to, duration: ms, easing: Easing.linear, useNativeDriver: false, toValue: 0 });
    glide.start();
    return () => glide.stop();
  }, [live.lat, live.lng, live.updatedAt, pollSeconds, region]);

  return (
    <MarkerAnimated
      coordinate={region as unknown as MapLatLng}
      title={title}
      tracksViewChanges={false}
      anchor={{ x: 0.5, y: 0.5 }}
    >
      <Pin glyph={glyph} tone="rider" />
    </MarkerAnimated>
  );
}

function Pin({ glyph, tone }: { glyph: string; tone: 'kitchen' | 'home' | 'rider' }) {
  return (
    <View
      className={cn(
        'h-9 w-9 items-center justify-center rounded-full border-2 border-white',
        tone === 'rider' ? 'bg-brand-500' : tone === 'home' ? 'bg-text-primary' : 'bg-surface',
      )}
      style={styles.pinShadow}
    >
      <Text style={{ fontSize: 16 }}>{glyph}</Text>
    </View>
  );
}

// ── OpenStreetMap fallback ───────────────────────────────────────────────────

interface WebMapState {
  rider: [number, number] | null;
  /** Glide to `rider` over this long (0 = jump, -1 = unchanged: leave it be). */
  riderMs: number;
  riderGlyph: string;
  pickup: [number, number] | null;
  destination: [number, number] | null;
  line: [number, number][];
  dashed: boolean;
  labels: { kitchen: string; home: string; rider: string };
  /** What to frame, and the leg — the page applies `shouldRefit`'s rules itself. */
  fit: [number, number][];
  phase: string;
}

function webState(
  tracking: Tracking,
  live: { lat: number; lng: number } | null,
  riderMs: number,
  line: LatLng[],
  labels: WebMapState['labels'],
  targets: LatLng[] = [],
  phase = 'destination',
): WebMapState {
  const pair = (p: { lat: number; lng: number } | null): [number, number] | null =>
    p ? [p.lat, p.lng] : null;
  return {
    rider: pair(live),
    riderMs,
    riderGlyph: tracking.rider?.vehicle_type === 'car' ? '🚗' : '🛵',
    pickup: pair(tracking.pickup),
    destination: pair(tracking.destination),
    line: line.map((p) => [p.latitude, p.longitude]),
    dashed: !tracking.route?.polyline,
    labels,
    fit: targets.map((p) => [p.latitude, p.longitude]),
    phase,
  };
}

/**
 * Leaflet with CARTO's OpenStreetMap tiles, as in `PickerMap`. Built once;
 * each poll pushes the new state in through `ahaarUpdate` so the page (and
 * the customer's pan/zoom) survives. Re-frames by the same rules as
 * `shouldRefit`; `ahaarRecenter` is the recenter button.
 */
function leafletHtml(initial: WebMapState): string {
  const brand = colors.brand[500];
  return `<!doctype html>
<html>
<head>
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no" />
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
<style>
html,body,#map{height:100%;margin:0;padding:0;background:#eceef1}
.leaflet-control-attribution{font-size:9px}
.pin{width:32px;height:32px;border-radius:16px;border:2px solid #fff;display:flex;align-items:center;justify-content:center;font-size:15px;box-shadow:0 2px 6px rgba(0,0,0,.25)}
.pin.rider{background:${brand}}.pin.home{background:#1a1a2e}.pin.kitchen{background:#fff}
</style>
</head>
<body>
<div id="map"></div>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<script>
(function () {
  function post(m) { if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(JSON.stringify(m)); }
  if (!window.L) { post({ type: 'error' }); return; }
  var map = L.map('map', { zoomControl: false });
  L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {
    subdomains: 'abcd', maxZoom: 20, attribution: '&copy; OpenStreetMap contributors &copy; CARTO'
  }).addTo(map);
  function icon(cls, glyph) { return L.divIcon({ className: '', html: '<div class="pin ' + cls + '">' + glyph + '</div>', iconSize: [32, 32], iconAnchor: [16, 16] }); }
  var layers = { rider: null, pickup: null, destination: null, line: null };
  var fitted = false, lastRider = false, lastPhase = '', lastFit = [], moved = false;
  // A finger on the map is the customer looking around: stop re-framing for them.
  map.getContainer().addEventListener('touchstart', function () { moved = true; }, { passive: true });
  function frame(pts) {
    if (!pts.length) return;
    moved = false;
    if (pts.length === 1) map.setView(pts[0], 15); else map.fitBounds(pts, { padding: [40, 40], maxZoom: 17 });
  }
  window.ahaarRecenter = function () { frame(lastFit); };
  var glideFrame = null;
  // Move the rider from where it is now to \`to\` over \`ms\` (linear), one frame at a time.
  function glide(marker, to, ms) {
    if (glideFrame) cancelAnimationFrame(glideFrame);
    if (!ms) { marker.setLatLng(to); return; }
    var from = marker.getLatLng(), start = null;
    function step(t) {
      if (start === null) start = t;
      var k = Math.min(1, (t - start) / ms);
      marker.setLatLng([from.lat + (to[0] - from.lat) * k, from.lng + (to[1] - from.lng) * k]);
      glideFrame = k < 1 ? requestAnimationFrame(step) : null;
    }
    glideFrame = requestAnimationFrame(step);
  }
  function place(name, at, cls, glyph, title) {
    if (!at) { if (layers[name]) { map.removeLayer(layers[name]); layers[name] = null; } return; }
    if (layers[name]) layers[name].setLatLng(at);
    else layers[name] = L.marker(at, { icon: icon(cls, glyph), title: title }).addTo(map);
  }
  window.ahaarUpdate = function (s) {
    place('pickup', s.pickup, 'kitchen', '🍳', s.labels.kitchen);
    place('destination', s.destination, 'home', '🏠', s.labels.home);
    if (s.rider && layers.rider) { if (s.riderMs >= 0) glide(layers.rider, s.rider, s.riderMs); }
    else place('rider', s.rider, 'rider', s.riderGlyph, s.labels.rider);
    if (layers.line) { map.removeLayer(layers.line); layers.line = null; }
    if (s.line.length >= 2) layers.line = L.polyline(s.line, { color: '${brand}', weight: 4, dashArray: s.dashed ? '8 6' : null }).addTo(map);
    var pts = s.fit.length ? s.fit : [s.rider, s.pickup, s.destination].filter(Boolean);
    var hasRider = !!s.rider;
    var refit = !fitted || (hasRider && !lastRider) || (s.phase !== lastPhase && !moved);
    lastRider = hasRider; lastPhase = s.phase; lastFit = pts;
    if (refit && pts.length) { fitted = true; frame(pts); }
  };
  window.ahaarUpdate(${JSON.stringify(initial)});
})();
</script>
</body>
</html>`;
}

function WebTrackingMap({
  tracking,
  live,
  line,
  targets,
  phase,
  recenter,
}: {
  tracking: Tracking;
  live: LiveRiderLocation | null;
  line: LatLng[];
} & FitProps) {
  const { t } = useTranslation();
  const WebViewLib = loadWebView();
  const web = useRef<WebView>(null);
  const [failed, setFailed] = useState(false);
  const labels = useMemo(
    () => ({
      kitchen: t('tracking.map.kitchen'),
      home: t('tracking.map.home'),
      rider: t('tracking.map.rider'),
    }),
    [t],
  );
  // Keyed on the fix itself: the stale clock re-renders every few seconds and
  // must not restart the glide.
  const riderLat = live?.lat ?? null;
  const riderLng = live?.lng ?? null;
  const riderAt = live?.updatedAt ?? null;
  const rider = useMemo(
    () => (riderLat !== null && riderLng !== null ? { lat: riderLat, lng: riderLng, updatedAt: riderAt } : null),
    [riderLat, riderLng, riderAt],
  );
  const state = useMemo(
    () => webState(tracking, rider, 0, line, labels, targets, phase),
    [tracking, rider, line, labels, targets, phase],
  );
  // Built once: a new string would reload the page and lose the map.
  const [html] = useState(() => leafletHtml(state));
  const firstRender = useRef(true);
  const prevRider = useRef(rider);

  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    // Same fix as last time (another field of the payload changed): leave the glide running.
    const riderMs =
      rider && prevRider.current === rider ? -1 : rider ? glideMs(prevRider.current, rider, tracking.poll_seconds) : 0;
    prevRider.current = rider;
    web.current?.injectJavaScript(
      `window.ahaarUpdate && window.ahaarUpdate(${JSON.stringify({ ...state, riderMs })}); true;`,
    );
  }, [state, rider, tracking.poll_seconds]);

  const lastRecenter = useRef(recenter);
  useEffect(() => {
    if (recenter === lastRecenter.current) return;
    lastRecenter.current = recenter;
    web.current?.injectJavaScript('window.ahaarRecenter && window.ahaarRecenter(); true;');
  }, [recenter]);

  if (failed || !WebViewLib) return <MapUnavailable />;
  const { WebView: NativeWebView } = WebViewLib;

  return (
    <NativeWebView
      ref={web}
      testID="tracking-map-osm"
      style={StyleSheet.absoluteFill}
      originWhitelist={['*']}
      source={{ html, baseUrl: 'https://ahaar.store' }}
      onMessage={(event) => {
        if (event.nativeEvent.data.includes('"error"')) setFailed(true);
      }}
      onError={() => setFailed(true)}
      javaScriptEnabled
      domStorageEnabled
      scrollEnabled={false}
      bounces={false}
      overScrollMode="never"
      setSupportMultipleWindows={false}
    />
  );
}

const styles = StyleSheet.create({
  pinShadow: {
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
  },
});
