import type { FastifyPluginAsync } from 'fastify';
import type { Order, OrderLine, User } from '@prisma/client';
import { requireAuth, requireAdmin } from '../plugins/auth.js';
import {
  geocodeForward,
  geocodeReverse,
  routeMultiStop,
  routeSingle,
  type RouteResult,
} from '../services/routing.service.js';
import { prisma } from '../lib/prisma.js';
import { getStoreLocation } from '../services/settings.service.js';
import { mapOrder, mapRiderLocation } from '../lib/mappers.js';

const LIVE_GPS_MAX_AGE_MS = 10 * 60 * 1000;
const PATH_COLORS = ['#1AC6FF', '#22c55e', '#f59e0b', '#a855f7', '#ef4444', '#06b6d4', '#eab308', '#ec4899'];

type OrderWithRels = Order & {
  lines: OrderLine[];
  rider: User | null;
  customer: User | null;
};

function isRefillOrder(order: OrderWithRels) {
  return order.lines.some((l) => l.kind === 'refill');
}

function liveDestination(
  order: OrderWithRels,
  store: { lat: number; lng: number; name: string },
): { lat: number; lng: number; label: string; kind: 'station' | 'pickup' | 'deliver' } | null {
  const leg = order.tripLeg || (isRefillOrder(order) ? 'pickup' : 'deliver');
  if (isRefillOrder(order) && leg === 'to_station') {
    return { lat: store.lat, lng: store.lng, label: store.name, kind: 'station' };
  }
  if (order.lat == null || order.lng == null) return null;
  return {
    lat: order.lat,
    lng: order.lng,
    label: order.address || 'Customer',
    kind: leg === 'pickup' ? 'pickup' : 'deliver',
  };
}

export const mapsRoutes: FastifyPluginAsync = async (app) => {
  app.get('/geocode', { preHandler: requireAuth() }, async (request) => {
    const q = (request.query as { q?: string }).q ?? '';
    return geocodeForward(q);
  });

  app.get('/reverse', { preHandler: requireAuth() }, async (request) => {
    const { lat, lng } = request.query as { lat?: string; lng?: string };
    return geocodeReverse(Number(lat), Number(lng));
  });

  app.post('/route', { preHandler: requireAuth() }, async (request) => {
    const body = request.body as {
      from: { lat: number; lng: number };
      to: { lat: number; lng: number };
    };
    return { route: await routeSingle(body.from, body.to) };
  });

  app.get('/live-deliveries', { preHandler: requireAdmin() }, async () => {
    const store = await getStoreLocation();
    const liveSince = new Date(Date.now() - 48 * 60 * 60 * 1000);

    // Heal finished deliveries that still show as in-progress
    await prisma.order.updateMany({
      where: {
        deliveredAt: { not: null },
        status: { notIn: ['Delivered', 'Cancelled'] },
      },
      data: { status: 'Delivered' },
    });

    const active = (await prisma.order.findMany({
      where: {
        type: 'delivery',
        deliveredAt: null,
        status: { in: ['Assigned', 'Accepted', 'Out_for_Delivery'] },
        OR: [
          { status: { in: ['Assigned', 'Accepted'] } },
          {
            status: 'Out_for_Delivery',
            OR: [
              { outForDeliveryAt: { gte: liveSince } },
              { outForDeliveryAt: null, updatedAt: { gte: liveSince } },
            ],
          },
        ],
      },
      include: { lines: true, rider: true, customer: true },
      orderBy: { createdAt: 'asc' },
    })) as OrderWithRels[];

    const orderIds = active.map((o) => o.id);
    const locations = orderIds.length
      ? await prisma.riderLocation.findMany({
          where: { orderId: { in: orderIds } },
          orderBy: { updatedAt: 'desc' },
        })
      : [];

    const locByOrder = new Map<string, (typeof locations)[number]>();
    for (const loc of locations) {
      if (!locByOrder.has(loc.orderId)) locByOrder.set(loc.orderId, loc);
    }

    const now = Date.now();
    const deliveries = await Promise.all(
      active.map(async (order, index) => {
        const mapped = mapOrder(order);
        const destination = liveDestination(order, store);
        const rawLoc = locByOrder.get(order.id) ?? null;
        const fresh =
          rawLoc && now - rawLoc.updatedAt.getTime() <= LIVE_GPS_MAX_AGE_MS ? rawLoc : null;
        const location = fresh ? mapRiderLocation(fresh) : null;

        let path: RouteResult | null = null;
        if (location && destination) {
          path = await routeSingle(
            { lat: location.lat, lng: location.lng },
            { lat: destination.lat, lng: destination.lng },
          );
        }

        return {
          order: mapped,
          color: PATH_COLORS[index % PATH_COLORS.length],
          destination,
          location,
          path: path
            ? {
                distanceMeters: path.distanceMeters,
                durationSeconds: path.durationSeconds,
                geometry: path.geometry,
                provider: path.provider,
              }
            : null,
        };
      }),
    );

    const stops = active
      .filter((o) => o.lat != null && o.lng != null)
      .map((o) => ({ lat: o.lat!, lng: o.lng! }));
    const routed = await routeMultiStop(stops);

    const liveRiderCount = new Set(
      deliveries.filter((d) => d.location).map((d) => d.order.riderId).filter(Boolean),
    ).size;

    return {
      store,
      orders: active.map(mapOrder),
      route: routed,
      deliveries,
      liveRiderCount,
      refreshedAt: new Date().toISOString(),
    };
  });
};
