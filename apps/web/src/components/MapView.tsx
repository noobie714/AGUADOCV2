import { useEffect, useRef } from 'react';
import maplibregl, { type Map, type Marker } from 'maplibre-gl';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { MapsPublicConfig } from '@aguadoc/shared';

interface MarkerSpec {
  id: string;
  lat: number;
  lng: number;
  color?: string;
  label?: string;
  html?: string;
  draggable?: boolean;
}

interface FollowCamera {
  lat: number;
  lng: number;
  bearing?: number;
  pitch?: number;
  zoom?: number;
  /** Fraction of map height to push the subject downward (0.2–0.35 ≈ nav apps). */
  bottomBias?: number;
}

interface RouteSpec {
  id: string;
  geometry: GeoJSON.LineString;
  color?: string;
}

interface MapViewProps {
  className?: string;
  center?: [number, number];
  zoom?: number;
  markers?: MarkerSpec[];
  routeGeoJson?: GeoJSON.LineString | null;
  routeColor?: string;
  /** Multiple colored paths (admin live map). Takes precedence over routeGeoJson. */
  routes?: RouteSpec[] | null;
  onMapClick?: (lat: number, lng: number) => void;
  onMarkerDrag?: (id: string, lat: number, lng: number) => void;
  flyTo?: { lat: number; lng: number; zoom?: number; bearing?: number; pitch?: number } | null;
  /** Continuous nav-style camera (path ahead / rider lower-center). */
  followCamera?: FollowCamera | null;
  fitPoints?: Array<{ lat: number; lng: number } | null | undefined> | null;
  interactive?: boolean;
  showControls?: boolean;
  onUserInteract?: () => void;
}

function styleUrl(apiKey: string | null) {
  if (apiKey) {
    return `https://maps.geoapify.com/v1/styles/osm-bright/style.json?apiKey=${apiKey}`;
  }
  return {
    version: 8 as const,
    sources: {
      osm: {
        type: 'raster' as const,
        tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
        tileSize: 256,
        attribution: '© OpenStreetMap',
      },
    },
    layers: [{ id: 'osm', type: 'raster' as const, source: 'osm' }],
  };
}

export function MapView({
  className = 'h-80',
  center = [123.974, 10.3157],
  zoom = 13,
  markers = [],
  routeGeoJson,
  routeColor = '#1A73E8',
  routes = null,
  onMapClick,
  onMarkerDrag,
  flyTo,
  followCamera = null,
  fitPoints,
  interactive = true,
  showControls = true,
  onUserInteract,
}: MapViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<Map | null>(null);
  const markersRef = useRef<Marker[]>([]);
  const followReadyRef = useRef(false);
  const onClickRef = useRef(onMapClick);
  const onDragRef = useRef(onMarkerDrag);
  const onInteractRef = useRef(onUserInteract);
  onClickRef.current = onMapClick;
  onDragRef.current = onMarkerDrag;
  onInteractRef.current = onUserInteract;

  const { data } = useQuery({
    queryKey: ['maps-config'],
    queryFn: () => api<{ config: MapsPublicConfig }>('/api/settings/maps'),
    staleTime: 60_000,
  });

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: styleUrl(data?.config.geoapifyApiKey ?? null) as never,
      center,
      zoom,
      interactive,
      attributionControl: { compact: true },
    });
    if (showControls) {
      map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    }
    map.on('click', (e) => {
      onClickRef.current?.(e.lngLat.lat, e.lngLat.lng);
    });
    const markDrag = () => onInteractRef.current?.();
    map.on('dragstart', markDrag);
    map.on('zoomstart', markDrag);
    map.on('rotatestart', markDrag);
    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
    };
    // intentionally once — style updates separately
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !data?.config.geoapifyApiKey) return;
    map.setStyle(styleUrl(data.config.geoapifyApiKey) as never);
  }, [data?.config.geoapifyApiKey]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    markersRef.current.forEach((m) => m.remove());
    markersRef.current = markers.map((m) => {
      const el = document.createElement('div');
      el.className = 'flex flex-col items-center';
      if (m.html) {
        el.innerHTML = m.html;
      } else {
        el.innerHTML = `
          <div style="background:${m.color ?? '#0B6E6E'};width:16px;height:16px;border-radius:999px;border:2px solid white;box-shadow:0 2px 8px rgba(0,0,0,.25)"></div>
          ${m.label ? `<div style="margin-top:4px;font-size:10px;font-weight:700;background:white;padding:2px 6px;border-radius:999px;box-shadow:0 1px 4px rgba(0,0,0,.15)">${m.label}</div>` : ''}
        `;
      }
      const marker = new maplibregl.Marker({ element: el, draggable: !!m.draggable })
        .setLngLat([m.lng, m.lat])
        .addTo(map);
      if (m.draggable) {
        marker.on('dragend', () => {
          const { lng, lat } = marker.getLngLat();
          onDragRef.current?.(m.id, lat, lng);
        });
      }
      return marker;
    });
  }, [markers]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const sourceId = 'route-line';
    const casingId = 'route-line-casing';
    const layerId = 'route-line-layer';
    const multiSourceId = 'routes-multi';
    const multiCasingId = 'routes-multi-casing';
    const multiLayerId = 'routes-multi-layer';

    const clearSingle = () => {
      if (map.getLayer(layerId)) map.removeLayer(layerId);
      if (map.getLayer(casingId)) map.removeLayer(casingId);
      if (map.getSource(sourceId)) map.removeSource(sourceId);
    };
    const clearMulti = () => {
      if (map.getLayer(multiLayerId)) map.removeLayer(multiLayerId);
      if (map.getLayer(multiCasingId)) map.removeLayer(multiCasingId);
      if (map.getSource(multiSourceId)) map.removeSource(multiSourceId);
    };

    const apply = () => {
      const multi = (routes ?? []).filter((r) => r.geometry?.coordinates?.length);
      if (multi.length > 0) {
        clearSingle();
        const collection: GeoJSON.FeatureCollection = {
          type: 'FeatureCollection',
          features: multi.map((r) => ({
            type: 'Feature',
            properties: { color: r.color ?? routeColor },
            geometry: r.geometry,
          })),
        };
        if (map.getSource(multiSourceId)) {
          (map.getSource(multiSourceId) as maplibregl.GeoJSONSource).setData(collection);
        } else {
          map.addSource(multiSourceId, { type: 'geojson', data: collection });
          map.addLayer({
            id: multiCasingId,
            type: 'line',
            source: multiSourceId,
            layout: { 'line-cap': 'round', 'line-join': 'round' },
            paint: {
              'line-color': '#0b1f3a',
              'line-width': 9,
              'line-opacity': 0.45,
            },
          });
          map.addLayer({
            id: multiLayerId,
            type: 'line',
            source: multiSourceId,
            layout: { 'line-cap': 'round', 'line-join': 'round' },
            paint: {
              'line-color': ['get', 'color'],
              'line-width': 5.5,
              'line-opacity': 0.95,
            },
          });
        }
        return;
      }

      clearMulti();
      if (!routeGeoJson) {
        clearSingle();
        return;
      }
      const payload = { type: 'Feature' as const, properties: {}, geometry: routeGeoJson };
      if (map.getSource(sourceId)) {
        (map.getSource(sourceId) as maplibregl.GeoJSONSource).setData(payload);
        if (map.getLayer(layerId)) {
          map.setPaintProperty(layerId, 'line-color', routeColor);
        }
      } else {
        map.addSource(sourceId, { type: 'geojson', data: payload });
        map.addLayer({
          id: casingId,
          type: 'line',
          source: sourceId,
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': '#0b1f3a',
            'line-width': 10,
            'line-opacity': 0.55,
          },
        });
        map.addLayer({
          id: layerId,
          type: 'line',
          source: sourceId,
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': routeColor,
            'line-width': 6,
            'line-opacity': 0.98,
          },
        });
      }
    };

    if (map.isStyleLoaded()) apply();
    else map.once('load', apply);
  }, [routeGeoJson, routeColor, routes]);

  useEffect(() => {
    if (!flyTo || !mapRef.current || followCamera) return;
    mapRef.current.easeTo({
      center: [flyTo.lng, flyTo.lat],
      zoom: flyTo.zoom ?? 16,
      bearing: flyTo.bearing ?? 0,
      pitch: flyTo.pitch ?? 0,
      duration: 700,
      essential: true,
    });
  }, [flyTo, followCamera]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !followCamera) {
      followReadyRef.current = false;
      return;
    }
    const h = map.getContainer().clientHeight || 640;
    const bias = followCamera.bottomBias ?? 0.28;
    const opts = {
      center: [followCamera.lng, followCamera.lat] as [number, number],
      zoom: followCamera.zoom ?? 17.6,
      bearing: followCamera.bearing ?? 0,
      pitch: followCamera.pitch ?? 58,
      // Positive Y offsets the focal point downward → path stays ahead / up-screen
      offset: [0, Math.round(h * bias)] as [number, number],
      essential: true,
      easing: (t: number) => t * (2 - t),
    };
    if (!followReadyRef.current) {
      map.jumpTo(opts);
      followReadyRef.current = true;
      return;
    }
    map.easeTo({ ...opts, duration: 450 });
  }, [
    followCamera?.lat,
    followCamera?.lng,
    followCamera?.bearing,
    followCamera?.pitch,
    followCamera?.zoom,
    followCamera?.bottomBias,
  ]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !fitPoints) return;
    const pts = fitPoints.filter((p): p is { lat: number; lng: number } => !!p && Number.isFinite(p.lat) && Number.isFinite(p.lng));
    if (pts.length === 0) return;
    if (pts.length === 1) {
      map.easeTo({ center: [pts[0].lng, pts[0].lat], zoom: 15, duration: 600 });
      return;
    }
    const bounds = new maplibregl.LngLatBounds([pts[0].lng, pts[0].lat], [pts[0].lng, pts[0].lat]);
    pts.forEach((p) => bounds.extend([p.lng, p.lat]));
    map.fitBounds(bounds, { padding: 72, maxZoom: 16, duration: 700 });
  }, [fitPoints]);

  return (
    <div className={`map-shell ${className}`}>
      <div ref={containerRef} className="h-full w-full" />
    </div>
  );
}
