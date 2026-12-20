import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { OrderView, RiderLocationView } from '@aguadoc/shared';
import { Bike, MapPin, Navigation, RefreshCw, Radio } from 'lucide-react';
import { api } from '@/lib/api';
import { MapView } from '@/components/MapView';
import { Badge, Button, Card, PageHeader, Spinner } from '@/components/ui';
import { formatEta, formatKm } from '@/lib/format';

type LiveDelivery = {
  order: OrderView;
  color: string;
  destination: { lat: number; lng: number; label: string; kind: 'station' | 'pickup' | 'deliver' } | null;
  location: RiderLocationView | null;
  path: {
    distanceMeters: number;
    durationSeconds: number;
    geometry: GeoJSON.LineString | null;
    provider: string;
  } | null;
};

type LiveDeliveriesResponse = {
  store: { name: string; lat: number; lng: number };
  orders: OrderView[];
  deliveries: LiveDelivery[];
  liveRiderCount: number;
  refreshedAt: string;
  route: { totalDistanceMeters: number; ordered: Array<{ lat: number; lng: number }> };
};

function riderMarkerHtml(color: string, name: string, heading: number | null) {
  const rotate = heading != null && Number.isFinite(heading) ? heading : 0;
  const short = name.length > 14 ? `${name.slice(0, 12)}…` : name;
  return `<div style="display:flex;flex-direction:column;align-items:center;filter:drop-shadow(0 4px 10px rgba(0,0,0,.28));">
    <div style="transform:rotate(${rotate}deg);width:36px;height:36px;display:flex;align-items:center;justify-content:center;">
      <svg width="32" height="32" viewBox="0 0 44 44">
        <circle cx="22" cy="22" r="12" fill="${color}" fill-opacity="0.25"/>
        <path d="M22 4 L36 38 L22 30 L8 38 Z" fill="${color}" stroke="#fff" stroke-width="2.2" stroke-linejoin="round"/>
      </svg>
    </div>
    <div style="margin-top:2px;font-size:10px;font-weight:700;color:#0a2540;background:#fff;padding:2px 7px;border-radius:999px;border:1px solid ${color};white-space:nowrap;">${short}</div>
  </div>`;
}

function destMarkerHtml(color: string, kind: string) {
  const label = kind === 'station' ? 'Station' : kind === 'pickup' ? 'Pickup' : 'Drop';
  return `<div style="display:flex;flex-direction:column;align-items:center;">
    <div style="width:14px;height:14px;border-radius:4px;background:${color};border:2px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,.25);"></div>
    <div style="margin-top:3px;font-size:9px;font-weight:700;background:#0a2540;color:#fff;padding:2px 6px;border-radius:999px;">${label}</div>
  </div>`;
}

function destKindLabel(kind: 'station' | 'pickup' | 'deliver') {
  if (kind === 'station') return 'Station';
  if (kind === 'pickup') return 'Pickup';
  return 'Customer';
}

function ageLabel(iso: string) {
  const sec = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (sec < 60) return `${sec}s ago`;
  if (sec < 3600) return `${Math.floor(sec / 60)}m ago`;
  return `${Math.floor(sec / 3600)}h ago`;
}

export function AdminLiveMapPage() {
  const { data, isLoading, refetch, isFetching } = useQuery({
    queryKey: ['live-deliveries'],
    queryFn: () => api<LiveDeliveriesResponse>('/api/maps/live-deliveries'),
    refetchInterval: 8000,
  });

  const deliveries = data?.deliveries ?? [];

  const markers = useMemo(() => {
    if (!data) return [];
    const list: Array<{ id: string; lat: number; lng: number; html?: string; color?: string; label?: string }> = [
      {
        id: 'store',
        lat: data.store.lat,
        lng: data.store.lng,
        html: `<div style="display:flex;flex-direction:column;align-items:center;">
          <div style="width:18px;height:18px;border-radius:6px;background:#0d3d82;border:2px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,.3);"></div>
          <div style="margin-top:3px;font-size:9px;font-weight:700;background:#fff;padding:2px 6px;border-radius:999px;box-shadow:0 1px 4px rgba(0,0,0,.15);">Depot</div>
        </div>`,
      },
    ];

    for (const d of deliveries) {
      if (d.location) {
        list.push({
          id: `rider-${d.order.id}`,
          lat: d.location.lat,
          lng: d.location.lng,
          html: riderMarkerHtml(d.color, d.order.riderName || 'Rider', d.location.heading),
        });
      }
      if (d.destination) {
        list.push({
          id: `dest-${d.order.id}`,
          lat: d.destination.lat,
          lng: d.destination.lng,
          html: destMarkerHtml(d.color, d.destination.kind),
        });
      }
    }
    return list;
  }, [data, deliveries]);

  const routes = useMemo(
    () =>
      deliveries
        .filter((d) => d.path?.geometry)
        .map((d) => ({
          id: d.order.id,
          geometry: d.path!.geometry!,
          color: d.color,
        })),
    [deliveries],
  );

  // Re-fit when the job set / GPS presence changes — not on every GPS tick.
  const fitSignature = useMemo(
    () =>
      deliveries
        .map((d) => `${d.order.id}:${d.location ? '1' : '0'}:${d.destination?.kind ?? '-'}`)
        .join('|'),
    [deliveries],
  );

  const fitPoints = useMemo(() => {
    if (!data) return null;
    const pts: Array<{ lat: number; lng: number }> = [{ lat: data.store.lat, lng: data.store.lng }];
    for (const d of deliveries) {
      if (d.location) pts.push({ lat: d.location.lat, lng: d.location.lng });
      if (d.destination) pts.push({ lat: d.destination.lat, lng: d.destination.lng });
    }
    return pts.length > 1 ? pts : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed by fitSignature
  }, [data?.store.lat, data?.store.lng, fitSignature]);

  if (isLoading || !data) return <Spinner />;

  const liveCount = deliveries.filter((d) => d.location).length;

  return (
    <div>
      <PageHeader
        eyebrow="Operations"
        title="Live delivery map"
        subtitle={`${data.liveRiderCount} rider${data.liveRiderCount === 1 ? '' : 's'} sharing GPS · ${data.store.name} depot · refreshes every 8s`}
        action={
          <Button variant="secondary" onClick={() => refetch()} disabled={isFetching}>
            <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
        }
      />

      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Card className="flex items-center gap-3 !p-4">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#e8f6fc] text-[#0d6b8f]">
            <Bike className="h-5 w-5" />
          </div>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">Live GPS</p>
            <p className="font-display text-xl font-semibold text-[#0a2540]">{liveCount}</p>
          </div>
        </Card>
        <Card className="flex items-center gap-3 !p-4">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#eef4fb] text-[#0d3d82]">
            <Navigation className="h-5 w-5" />
          </div>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">Active jobs</p>
            <p className="font-display text-xl font-semibold text-[#0a2540]">{deliveries.length}</p>
          </div>
        </Card>
        <Card className="flex items-center gap-3 !p-4">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#eef8f1] text-[#157a3a]">
            <MapPin className="h-5 w-5" />
          </div>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">Paths drawn</p>
            <p className="font-display text-xl font-semibold text-[#0a2540]">{routes.length}</p>
          </div>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.45fr_0.55fr]">
        <MapView
          className="h-[70vh] min-h-[420px] !rounded-2xl !border-[#e4eef8]"
          markers={markers}
          center={[data.store.lng, data.store.lat]}
          zoom={13}
          routes={routes}
          fitPoints={fitPoints}
          showControls
        />
        <Card className="h-fit space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="admin-section-title">Live riders & paths</h2>
            <Badge tone="tide">{deliveries.length}</Badge>
          </div>
          <div className="max-h-[56vh] space-y-2.5 overflow-auto">
            {deliveries.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted">No active deliveries right now.</p>
            ) : null}
            {deliveries.map((d) => {
              const live = Boolean(d.location);
              return (
                <div
                  key={d.order.id}
                  className="rounded-xl border border-[#eef3f9] bg-[#f8fbfe] px-3.5 py-3 text-sm"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ background: d.color }}
                        />
                        <span className="truncate font-semibold text-[#0a2540]">
                          {d.order.riderName || 'Unassigned'}
                        </span>
                      </div>
                      <div className="mt-0.5 truncate text-muted">
                        {d.order.orderNumber} · {d.order.status}
                      </div>
                    </div>
                    {live ? (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-700">
                        <Radio className="h-3 w-3" /> Live
                      </span>
                    ) : (
                      <span className="inline-flex shrink-0 rounded-full bg-slate-200/80 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-slate-600">
                        No GPS
                      </span>
                    )}
                  </div>
                  <div className="mt-2 space-y-1 text-xs text-muted">
                    <div>
                      → {d.destination ? destKindLabel(d.destination.kind) : '—'}
                      {d.destination ? `: ${d.destination.label}` : ''}
                    </div>
                    {d.path ? (
                      <div className="font-medium text-[#0a2540]">
                        {formatKm(d.path.distanceMeters)} · {formatEta(d.path.durationSeconds)}
                      </div>
                    ) : live ? (
                      <div>Waiting for route…</div>
                    ) : (
                      <div>Rider must share GPS on the job.</div>
                    )}
                    {d.location ? (
                      <div className="text-[11px] text-muted">Updated {ageLabel(d.location.updatedAt)}</div>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      </div>
    </div>
  );
}
