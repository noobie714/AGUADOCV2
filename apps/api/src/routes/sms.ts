import type { FastifyPluginAsync } from 'fastify';
import { formatPHP, smsSendSchema } from '@aguadoc/shared';
import { requireAdmin } from '../plugins/auth.js';
import { prisma } from '../lib/prisma.js';
import { applyTemplate, sendSms } from '../services/sms.service.js';
import { getAdminSettings } from '../services/settings.service.js';

function phoneDigits(phone: string | null | undefined) {
  return (phone ?? '').replace(/\D/g, '');
}

function phonesMatch(a: string | null | undefined, b: string | null | undefined) {
  const da = phoneDigits(a);
  const db = phoneDigits(b);
  if (!da || !db) return false;
  if (da === db) return true;
  const a10 = da.slice(-10);
  const b10 = db.slice(-10);
  return a10.length >= 10 && a10 === b10;
}

function formatDueLabel(ymd: string): string {
  return new Intl.DateTimeFormat('en-PH', {
    timeZone: 'Asia/Manila',
    dateStyle: 'medium',
  }).format(new Date(`${ymd}T00:00:00+08:00`));
}

async function debtInfoForPhone(phone: string | null | undefined): Promise<{
  balance: string;
  due: string;
}> {
  if (!phone) return { balance: '', due: '' };
  const debtors = await prisma.debtCustomer.findMany({
    where: { phone: { not: null }, balanceCentavos: { not: 0 } },
    select: { phone: true, balanceCentavos: true, dueDate: true },
    take: 300,
  });
  const match = debtors.find((d) => phonesMatch(d.phone, phone));
  if (!match) return { balance: '', due: '' };
  const dueYmd = match.dueDate ? match.dueDate.toISOString().slice(0, 10) : null;
  return {
    balance: formatPHP(Math.abs(match.balanceCentavos)),
    due: dueYmd ? formatDueLabel(dueYmd) : '',
  };
}

export const smsRoutes: FastifyPluginAsync = async (app) => {
  app.addHook('preHandler', requireAdmin());

  app.get('/status', async () => {
    const settings = await getAdminSettings();
    return {
      configured: settings.semaphoreConfigured,
      senderName: settings.semaphoreSenderName,
    };
  });

  app.get('/templates', async () => {
    const debtReminderBody =
      'Hi [Name], gentle reminder from AguaDoc about your outstanding balance of [Balance], due on [DUE]. Salamat!';
    const debtDueBody =
      'Hi [Name], reminder from AguaDoc: amount to be paid is [Balance], due on [DUE]. Please settle at the station. Salamat!';

    // Keep debt reminder copy in sync with [Balance] + [DUE] for existing DBs.
    const debtReminder = await prisma.smsTemplate.findFirst({ where: { name: 'Debt reminder' } });
    if (
      debtReminder &&
      (!debtReminder.body.includes('[Balance]') ||
        (!debtReminder.body.includes('[DUE]') && !debtReminder.body.includes('[DueDate]')))
    ) {
      await prisma.smsTemplate.update({
        where: { id: debtReminder.id },
        data: { body: debtReminderBody },
      });
    } else if (debtReminder?.body.includes('[DueDate]') && !debtReminder.body.includes('[DUE]')) {
      await prisma.smsTemplate.update({
        where: { id: debtReminder.id },
        data: { body: debtReminder.body.replaceAll('[DueDate]', '[DUE]') },
      });
    }

    const debtDue = await prisma.smsTemplate.findFirst({ where: { name: 'Debt due reminder' } });
    if (debtDue) {
      let next = debtDue.body;
      if (next.includes('[Amount]') && !next.includes('[Balance]')) {
        next = next.replaceAll('[Amount]', '[Balance]');
      }
      if (next.includes('[DueDate]') && !next.includes('[DUE]')) {
        next = next.replaceAll('[DueDate]', '[DUE]');
      }
      if (!next.includes('[Balance]') || (!next.includes('[DUE]') && !next.includes('[DueDate]'))) {
        next = debtDueBody;
      }
      if (next !== debtDue.body) {
        await prisma.smsTemplate.update({ where: { id: debtDue.id }, data: { body: next } });
      }
    }
    const templates = await prisma.smsTemplate.findMany({ orderBy: { name: 'asc' } });
    return { templates };
  });

  app.post('/templates', async (request) => {
    const body = request.body as { name: string; body: string };
    const template = await prisma.smsTemplate.create({ data: body });
    return { template };
  });

  app.get('/pending-recipients', async () => {
    const orders = await prisma.order.findMany({
      where: {
        status: { in: ['Pending', 'Assigned', 'Accepted', 'Out_for_Delivery', 'Ready_to_Go'] },
        customerPhone: { not: null },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return {
      recipients: orders.map((o) => ({
        id: o.id,
        name: o.customerName,
        phone: o.customerPhone,
        orderNumber: o.orderNumber,
        status: o.status,
        address: o.address,
      })),
    };
  });

  app.post('/send', async (request) => {
    const body = smsSendSchema.parse(request.body);
    const orderIds = (body.recipientIds ?? []).filter((id) => !id.startsWith('direct:'));
    const orders = body.sendAllPending
      ? await prisma.order.findMany({
          where: {
            status: { in: ['Pending', 'Assigned', 'Accepted', 'Out_for_Delivery'] },
            customerPhone: { not: null },
          },
        })
      : orderIds.length
        ? await prisma.order.findMany({ where: { id: { in: orderIds } } })
        : [];

    const results = [];
    for (const order of orders) {
      if (!order.customerPhone) continue;
      const debt = await debtInfoForPhone(order.customerPhone);
      const message = applyTemplate(body.template, {
        Name: order.customerName ?? 'Customer',
        Order: order.orderNumber,
        Status: order.status.replaceAll('_', ' '),
        Address: order.address ?? '',
        Balance: debt.balance,
        Amount: debt.balance,
        DueDate: debt.due,
      });
      results.push(await sendSms(order.customerPhone, message));
    }

    for (const direct of body.directRecipients ?? []) {
      const phone = direct.phone.trim();
      if (phone.length < 10) continue;
      const debt = await debtInfoForPhone(phone);
      const balance = direct.balance?.trim() || debt.balance;
      const due = direct.due?.trim() || debt.due;
      const message = applyTemplate(body.template, {
        Name: direct.name?.trim() || 'Customer',
        Order: '',
        Status: 'outstanding balance',
        Address: '',
        Balance: balance,
        Amount: balance,
        DueDate: due,
      });
      results.push(await sendSms(phone, message));
    }

    return { sent: results.filter((r) => r.ok).length, results };
  });

  app.get('/logs', async () => {
    const logs = await prisma.smsLog.findMany({ orderBy: { createdAt: 'desc' }, take: 50 });
    return { logs };
  });
};
