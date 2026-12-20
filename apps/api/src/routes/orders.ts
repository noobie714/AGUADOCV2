import type { FastifyPluginAsync } from 'fastify';
import {
  assignRiderSchema,
  createOrderSchema,
  declineJobSchema,
  advanceTripLegSchema,
  riderLocationSchema,
  podSchema,
  walkInStationActionSchema,
} from '@aguadoc/shared';
import { requireAuth, requireAdmin } from '../plugins/auth.js';
import * as orders from '../services/orders.service.js';
import { forbidden, notFound } from '../lib/errors.js';
import { prisma } from '../lib/prisma.js';
import { mapRiderLocation } from '../lib/mappers.js';
import { createXenditCheckout } from '../services/payments.service.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import { env } from '../config.js';
import { publicUploadUrl } from '../lib/uploads.js';
import { randomUUID } from 'node:crypto';

export const orderRoutes: FastifyPluginAsync = async (app) => {
  app.post('/', { preHandler: requireAuth(['customer']) }, async (request) => {
    const body = createOrderSchema.parse(request.body);
    const order = await orders.createOrder(request.user!.id, body);
    return { order };
  });

  app.get('/mine', { preHandler: requireAuth(['customer']) }, async (request) => {
    const query = request.query as { status?: string };
    const result = await orders.listOrders({
      customerId: request.user!.id,
      status: query.status,
      pageSize: 50,
    });
    return result;
  });

  app.get('/admin', { preHandler: requireAdmin() }, async (request) => {
    const q = request.query as {
      status?: string;
      type?: string;
      unassigned?: string;
      q?: string;
      page?: string;
      pageSize?: string;
    };
    return orders.listOrders({
      status: q.status,
      type: q.type,
      unassigned: q.unassigned === 'true',
      q: q.q,
      page: q.page ? Number(q.page) : 1,
      pageSize: q.pageSize ? Number(q.pageSize) : 20,
    });
  });

  app.post('/admin', { preHandler: requireAdmin() }, async (request) => {
    const raw = request.body as Record<string, unknown>;
    const body = createOrderSchema.parse(raw);
    const order = await orders.adminCreateOrder({
      ...body,
      customerId: typeof raw.customerId === 'string' ? raw.customerId : null,
      customerName: typeof raw.customerName === 'string' ? raw.customerName : undefined,
      customerPhone: typeof raw.customerPhone === 'string' ? raw.customerPhone : undefined,
    });
    return { order };
  });

  app.get('/rider/board', { preHandler: requireAuth(['rider']) }, async (request) => {
    const q = request.query as { board?: 'open' | 'active' | 'history' };
    return orders.listOrders({
      board: q.board ?? 'open',
      riderId: request.user!.id,
      pageSize: 50,
    });
  });

  app.get('/:id', { preHandler: requireAuth() }, async (request) => {
    const { id } = request.params as { id: string };
    const order = await orders.getOrderById(id);
    const role = request.user!.role;
    if (role === 'customer' && order.customerId !== request.user!.id) throw forbidden();
    if (role === 'rider' && order.riderId !== request.user!.id && order.status === 'Pending') {
      // riders may view open jobs
    } else if (role === 'rider' && order.riderId && order.riderId !== request.user!.id) {
      throw forbidden();
    }
    return { order };
  });

  app.post('/:id/assign', { preHandler: requireAdmin() }, async (request) => {
    const { id } = request.params as { id: string };
    const body = assignRiderSchema.parse(request.body);
    const order = await orders.assignRider(id, body.riderId);
    return { order };
  });

  /** Station prepare (walk-in + new-gallon delivery) and walk-in ready/complete. */
  app.post('/:id/station', { preHandler: requireAdmin() }, async (request) => {
    const { id } = request.params as { id: string };
    const body = walkInStationActionSchema.parse(request.body);
    const order = await orders.advanceWalkInStation(id, {
      action: body.action,
      note: body.note,
      cashCollectedCentavos: body.cashCollectedCentavos,
      actorId: request.user!.id,
    });
    return { order };
  });

  /** Refill: deduct tank while rider is heading back to the station — not on delivery. */
  app.post('/:id/deduct-stock', { preHandler: requireAdmin() }, async (request) => {
    const { id } = request.params as { id: string };
    const order = await orders.deductRefillStockAtStation(id);
    return { order };
  });

  /** Refund excess cash that was held as store credit. */
  app.post('/:id/refund-excess', { preHandler: requireAdmin() }, async (request) => {
    const { id } = request.params as { id: string };
    const order = await orders.refundOrderExcess(id, request.user!.id);
    return { order };
  });

  app.post('/:id/claim', { preHandler: requireAuth(['rider']) }, async (request) => {
    const { id } = request.params as { id: string };
    const order = await orders.claimOrder(id, request.user!.id);
    return { order };
  });

  app.post('/:id/decline', { preHandler: requireAuth(['rider']) }, async (request) => {
    const { id } = request.params as { id: string };
    const body = declineJobSchema.parse(request.body);
    const order = await orders.declineOrder(id, request.user!.id, body.reason);
    return { order };
  });

  app.post('/:id/accept', { preHandler: requireAuth(['rider']) }, async (request) => {
    const { id } = request.params as { id: string };
    const order = await orders.riderAdvanceStatus(id, request.user!.id, 'Accepted');
    return { order };
  });

  app.post('/:id/out-for-delivery', { preHandler: requireAuth(['rider']) }, async (request) => {
    const { id } = request.params as { id: string };
    const order = await orders.riderAdvanceStatus(id, request.user!.id, 'Out for Delivery');
    return { order };
  });

  app.post('/:id/trip-leg', { preHandler: requireAuth(['rider']) }, async (request) => {
    const { id } = request.params as { id: string };
    const body = advanceTripLegSchema.parse(request.body);
    const order = await orders.setTripLeg(id, request.user!.id, body.tripLeg);
    return { order };
  });

  app.post('/:id/location', { preHandler: requireAuth(['rider']) }, async (request) => {
    const { id } = request.params as { id: string };
    const body = riderLocationSchema.parse(request.body);
    const order = await prisma.order.findUnique({ where: { id } });
    if (!order || order.riderId !== request.user!.id) throw forbidden();

    const loc = await prisma.riderLocation.upsert({
      where: { orderId_riderId: { orderId: id, riderId: request.user!.id } },
      create: {
        orderId: id,
        riderId: request.user!.id,
        lat: body.lat,
        lng: body.lng,
        heading: body.heading ?? null,
        speed: body.speed ?? null,
      },
      update: {
        lat: body.lat,
        lng: body.lng,
        heading: body.heading ?? null,
        speed: body.speed ?? null,
      },
    });
    return { location: mapRiderLocation(loc) };
  });

  app.get('/:id/location', { preHandler: requireAuth() }, async (request) => {
    const { id } = request.params as { id: string };
    const order = await orders.getOrderById(id);
    if (request.user!.role === 'customer' && order.customerId !== request.user!.id) {
      throw forbidden();
    }
    const loc = await prisma.riderLocation.findFirst({
      where: { orderId: id },
      orderBy: { updatedAt: 'desc' },
    });
    if (!loc) throw notFound('No rider location yet');
    return { location: mapRiderLocation(loc) };
  });

  app.post('/:id/pod', { preHandler: requireAuth(['rider']) }, async (request) => {
    const { id } = request.params as { id: string };
    const parts = request.parts();
    let note: string | null = null;
    let codCollectedCentavos: number | null = null;
    let podPhotoUrl: string | null = null;

    for await (const part of parts) {
      if (part.type === 'file') {
        await fs.mkdir(env.uploadDir, { recursive: true });
        const filename = `pod-${id}-${randomUUID()}${path.extname(part.filename) || '.jpg'}`;
        const filepath = path.join(env.uploadDir, filename);
        const buffer = await part.toBuffer();
        await fs.writeFile(filepath, buffer);
        podPhotoUrl = publicUploadUrl(filename);
      } else {
        const value = String(part.value);
        if (part.fieldname === 'note') note = value;
        if (part.fieldname === 'codCollectedCentavos') {
          codCollectedCentavos = value ? Number(value) : null;
        }
      }
    }

    // Also allow JSON body fallback when not multipart
    const isMultipart =
      typeof request.isMultipart === 'function' ? request.isMultipart() : Boolean(request.isMultipart);
    if (!podPhotoUrl && !isMultipart && request.body) {
      const body = podSchema.parse(request.body);
      note = body.note ?? null;
      codCollectedCentavos = body.codCollectedCentavos ?? null;
    }

    const order = await orders.completeDeliveryWithPod({
      orderId: id,
      riderId: request.user!.id,
      note,
      codCollectedCentavos,
      podPhotoUrl,
    });
    return { order };
  });

  app.post('/:id/cancel', { preHandler: requireAuth() }, async (request) => {
    const { id } = request.params as { id: string };
    const order = await orders.cancelOrder(id, {
      id: request.user!.id,
      role: request.user!.role,
    });
    return { order };
  });

  app.post('/:id/checkout', { preHandler: requireAuth(['customer']) }, async (request) => {
    const { id } = request.params as { id: string };
    const checkout = await createXenditCheckout(id, request.user!.id);
    return checkout;
  });
};
