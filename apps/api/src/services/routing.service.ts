import { getMapsPublicConfig, getStoreLocation } from './settings.service.js';

export interface LatLng {
  lat: number;
  lng: number;
}

export interface RouteResult {
  distanceMeters: number;
  durationSeconds: number;
  geometry: GeoJSON.LineString | null;
  provider: 'geoapify' | 'osrm' | 'straight';
}

function haversineMeters(a: LatLng, b: LatLng): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function straightRoute(from: LatLng, to: LatLng): RouteResult {
  const distanceMeters = haversineMeters(from, to);
  return {
    distanceMeters,
    durationSeconds: Math.round(distanceMeters / 4.5), // ~walking/bike-ish fallback
    geometry: {
      type: 'LineString',
      coordinates: [
        [from.lng, from.lat],
        [to.lng, to.lat],
      ],
    },
    provider: 'straight',
  };
}

async function routeOsrm(from: LatLng, to: LatLng): Promise<RouteResult | null> {
  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${from.lng},${from.lat};${to.lng},${to.lat}?overview=full&geometries=geojson`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const data = (await res.json()) as {
      routes?: Array<{ distance: number; duration: number; geometry: GeoJSON.LineString }>;
    };
    const route = data.routes?.[0];
    if (!route) return null;
    return {
      distanceMeters: route.distance,
      durationSeconds: route.duration,
      geometry: route.geometry,
      provider: 'osrm',
    };
  } catch {
    return null;
  }
}

async function routeGeoapify(from: LatLng, to: LatLng, apiKey: string): Promise<RouteResult | null> {
  try {
    const url = `https://api.geoapify.com/v1/routing?waypoints=${from.lat},${from.lng}|${to.lat},${to.lng}&mode=drive&apiKey=${apiKey}`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const data = (await res.json()) as {
      features?: Array<{
        properties: { distance: number; time: number };
        geometry: { coordinates: number[][][] };
      }>;
    };
    const feature = data.features?.[0];
    if (!feature) return null;
    const coords = feature.geometry.coordinates[0] ?? [];
    return {
      distanceMeters: feature.properties.distance,
      durationSeconds: feature.properties.time,
      geometry: { type: 'LineString', coordinates: coords },
      provider: 'geoapify',
    };
  } catch {
    return null;
  }
}

export async function routeSingle(from: LatLng, to: LatLng): Promise<RouteResult> {
  const maps = await getMapsPublicConfig();
  if (maps.geoapifyApiKey) {
    const g = await routeGeoapify(from, to, maps.geoapifyApiKey);
    if (g) return g;
  }
  const o = await routeOsrm(from, to);
  if (o) return o;
  return straightRoute(from, to);
}

export async function routeMultiStop(stops: LatLng[]): Promise<{
  ordered: LatLng[];
  legs: RouteResult[];
  totalDistanceMeters: number;
  totalDurationSeconds: number;
}> {
  if (stops.length === 0) {
    return { ordered: [], legs: [], totalDistanceMeters: 0, totalDurationSeconds: 0 };
  }

  const store = await getStoreLocation();
  const depot: LatLng = { lat: store.lat, lng: store.lng };

  // Nearest-neighbor from depot (simple, deterministic)
  const remaining = [...stops];
  const ordered: LatLng[] = [];
  let current = depot;
  while (remaining.length) {
    remaining.sort((a, b) => haversineMeters(current, a) - haversineMeters(current, b));
    const next = remaining.shift()!;
    ordered.push(next);
    current = next;
  }

  const legs: RouteResult[] = [];
  let cursor = depot;
  for (const stop of ordered) {
    const leg = await routeSingle(cursor, stop);
    legs.push(leg);
    cursor = stop;
  }

  return {
    ordered,
    legs,
    totalDistanceMeters: legs.reduce((s, l) => s + l.distanceMeters, 0),
    totalDurationSeconds: legs.reduce((s, l) => s + l.durationSeconds, 0),
  };
}

export async function geocodeForward(query: string) {
  const maps = await getMapsPublicConfig();
  if (!maps.geoapifyApiKey) {
    return { results: [] as Array<{ formatted: string; lat: number; lng: number }> };
  }
  const url = `https://api.geoapify.com/v1/geocode/search?text=${encodeURIComponent(query)}&filter=countrycode:ph&bias=proximity:123.974,10.3157&limit=5&apiKey=${maps.geoapifyApiKey}`;
  const res = await fetch(url);
  if (!res.ok) return { results: [] };
  const data = (await res.json()) as {
    features?: Array<{ properties: { formatted: string; lat: number; lon: number } }>;
  };
  return {
    results: (data.features ?? []).map((f) => ({
      formatted: f.properties.formatted,
      lat: f.properties.lat,
      lng: f.properties.lon,
    })),
  };
}

export async function geocodeReverse(lat: number, lng: number) {
  const maps = await getMapsPublicConfig();
  if (!maps.geoapifyApiKey) {
    return { formatted: `${lat.toFixed(5)}, ${lng.toFixed(5)}` };
  }
  const url = `https://api.geoapify.com/v1/geocode/reverse?lat=${lat}&lon=${lng}&apiKey=${maps.geoapifyApiKey}`;
  const res = await fetch(url);
  if (!res.ok) return { formatted: `${lat.toFixed(5)}, ${lng.toFixed(5)}` };
  const data = (await res.json()) as {
    features?: Array<{ properties: { formatted: string } }>;
  };
  return {
    formatted: data.features?.[0]?.properties.formatted ?? `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
  };
}
