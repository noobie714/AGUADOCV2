import { prisma } from '../lib/prisma.js';
import { mapNotification } from '../lib/mappers.js';

export async function createNotification(input: {
  userId?: string | null;
  audience: 'admin' | 'customer' | 'rider' | 'all';
  type: string;
  title: string;
  body: string;
  meta?: Record<string, unknown>;
}) {
  const row = await prisma.notification.create({
    data: {
      userId: input.userId ?? null,
      audience: input.audience,
      type: input.type,
      title: input.title,
      body: input.body,
      metaJson: input.meta ? JSON.stringify(input.meta) : null,
    },
  });
  return mapNotification(row);
}

export async function listNotifications(opts: {
  userId: string;
  role: string;
  unreadOnly?: boolean;
}) {
  const audience =
    opts.role === 'admin' || opts.role === 'staff'
      ? ['admin', 'all']
      : opts.role === 'rider'
        ? ['rider', 'all']
        : ['customer', 'all'];

  const rows = await prisma.notification.findMany({
    where: {
      AND: [
        {
          OR: [{ userId: opts.userId }, { userId: null, audience: { in: audience } }],
        },
        opts.unreadOnly ? { read: false } : {},
      ],
    },
    orderBy: { createdAt: 'desc' },
    take: 100,
  });
  return rows.map(mapNotification);
}

export async function markNotificationRead(id: string, userId: string) {
  await prisma.notification.updateMany({
    where: { id, OR: [{ userId }, { userId: null }] },
    data: { read: true },
  });
}

export async function markAllNotificationsRead(userId: string, role: string) {
  const audience =
    role === 'admin' || role === 'staff'
      ? ['admin', 'all']
      : role === 'rider'
        ? ['rider', 'all']
        : ['customer', 'all'];

  await prisma.notification.updateMany({
    where: {
      read: false,
      OR: [{ userId }, { userId: null, audience: { in: audience } }],
    },
    data: { read: true },
  });
}
