import { useMemo } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import type { OrderView, RiderLocationView } from '@aguadoc/shared';
import { api } from '@/lib/api';
import { MapView } from '@/components/MapView';
import { Card, Empty, PageHeader, Spinner } from '@/components/ui';
import { formatEta, formatKm, formatPHP } from '@/lib/format';

export function TrackPage() {
  const { orderId } = useParams();

  const orderQuery = useQuery({
    queryKey: ['order', orderId],
    queryFn: () => api<{ order: OrderView }>(`/api/orders/${orderId}`),
    enabled: !!orderId,
    refetchInterval: 8000,
  });

  const locQuery = useQuery({
    queryKey: ['rider-loc', orderId],
    queryFn: () => api<{ location: RiderLocationView }>(`/api/orders/${orderId}/location`),
    enabled: !!orderId && orderQuery.data?.order.status === 'Out for Delivery',
    refetchInterval: 4000,
    retry: false,
  });

  const routeQuery = useQuery({
    queryKey: ['route', orderId, locQuery.data?.location.updatedAt],
    queryFn: () => {
      const order = orderQuery.data!.order;
      const loc = locQuery.data!.location;
      return api<{ route: { distanceMeters: number; durationSeconds: number; geometry: GeoJSON.LineString } }>(
        '/api/maps/route',
        {
          method: 'POST',
          json: {
            from: { lat: loc.lat, lng: loc.lng },
            to: { lat: order.lat, lng: order.lng },
          },
        },
      );
    },
    enabled:
      !!orderQuery.data?.order.lat &&
      !!locQuery.data?.location &&
      orderQuery.data.order.status === 'Out for Delivery',
  });

  const order = orderQuery.data?.order;
  const markers = useMemo(() => {
    const list = [];
    if (order?.lat != null && order.lng != null) {
      list.push({ id: 'customer', lat: order.lat, lng: order.lng, color: '#0284c7', label: 'You' });
    }
    if (locQuery.data?.location) {
      list.push({
        id: 'rider',
        lat: locQuery.data.location.lat,
        lng: locQuery.data.location.lng,
        color: '#0B6E6E',
        label: 'Rider',
      });
    }
    return list;
  }, [order, locQuery.data]);

  if (orderQuery.isLoading) return <Spinner />;
  if (!order) return <Empty title="Order not found" />;

  if (order.status !== 'Out for Delivery') {
    return (
      <div>
        <PageHeader title="Live tracking" />
        <Empty
          title="Tracking unavailable"
          body="Live map appears when your order is Out for Delivery and the rider is sharing GPS."
        />
        <Link to="/app/orders" className="btn-secondary mt-4 inline-flex">
          Back to orders
        </Link>
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title={`Tracking ${order.orderNumber}`}
        subtitle={order.riderName ? `Rider: ${order.riderName}` : 'Waiting for rider GPS…'}
      />
      <div className="grid gap-4 lg:grid-cols-[1.4fr_0.6fr]">
        <MapView
          className="h-[70vh] min-h-[420px]"
          markers={markers}
          routeGeoJson={routeQuery.data?.route.geometry ?? null}
          center={[order.lng ?? 123.974, order.lat ?? 10.3157]}
          zoom={14}
        />
        <Card className="space-y-3 h-fit">
          <div className="text-sm text-muted">Order total</div>
          <div className="font-display text-2xl">{formatPHP(order.totalCentavos)}</div>
          {routeQuery.data ? (
            <>
              <div className="rounded-xl bg-tide-50 p-3 text-sm">
                <div>Distance: {formatKm(routeQuery.data.route.distanceMeters)}</div>
                <div>ETA: {formatEta(routeQuery.data.route.durationSeconds)}</div>
              </div>
            </>
          ) : (
            <p className="text-sm text-muted">Route appears once rider GPS is available.</p>
          )}
          {order.customerPhone || order.riderName ? (
            <div className="text-sm">
              <div className="font-semibold">Contact</div>
              <div className="text-muted">Ask station/rider via your order phone on file.</div>
            </div>
          ) : null}
          <button
            className="btn-secondary w-full"
            onClick={() => {
              const url = window.location.href;
              void navigator.clipboard?.writeText(url);
            }}
          >
            Copy share link
          </button>
        </Card>
      </div>
    </div>
  );
}
