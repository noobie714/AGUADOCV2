import { prisma } from '../lib/prisma.js';
import { getSemaphoreConfig } from './settings.service.js';

export function applyTemplate(
  template: string,
  vars: {
    Name?: string;
    Order?: string;
    Status?: string;
    Address?: string;
    Balance?: string;
    Amount?: string;
    DueDate?: string;
  },
) {
  const amount = vars.Amount ?? vars.Balance ?? '';
  const balance = vars.Balance ?? amount;
  return template
    .replaceAll('[Name]', vars.Name ?? '')
    .replaceAll('[Order]', vars.Order ?? '')
    .replaceAll('[Status]', vars.Status ?? '')
    .replaceAll('[Address]', vars.Address ?? '')
    .replaceAll('[Balance]', balance)
    .replaceAll('[balance]', balance)
    .replaceAll('[Amount]', amount)
    .replaceAll('[DueDate]', vars.DueDate ?? '')
    .replaceAll('[DUE]', vars.DueDate ?? '')
    .replaceAll('[Due]', vars.DueDate ?? '');
}

export async function sendSms(recipient: string, message: string) {
  const { apiKey, senderName } = await getSemaphoreConfig();
  if (!apiKey) {
    const log = await prisma.smsLog.create({
      data: { recipient, message, status: 'skipped_no_config' },
    });
    return { ok: false, reason: 'SMS not configured', log };
  }

  try {
    const body = new URLSearchParams({
      apikey: apiKey,
      number: recipient,
      message,
      sendername: senderName,
    });
    const res = await fetch('https://api.semaphore.co/api/v4/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });
    const data = (await res.json()) as unknown;
    const providerId =
      Array.isArray(data) && data[0] && typeof data[0] === 'object' && 'message_id' in data[0]
        ? String((data[0] as { message_id: string }).message_id)
        : null;

    const log = await prisma.smsLog.create({
      data: {
        recipient,
        message,
        status: res.ok ? 'sent' : 'failed',
        providerId,
      },
    });
    return { ok: res.ok, log };
  } catch (err) {
    const log = await prisma.smsLog.create({
      data: {
        recipient,
        message,
        status: 'error',
        providerId: err instanceof Error ? err.message : 'unknown',
      },
    });
    return { ok: false, log };
  }
}

export async function notifyCustomerSms(opts: {
  phone: string | null | undefined;
  name?: string | null;
  orderNumber: string;
  status: string;
  address?: string | null;
  template: string;
}) {
  if (!opts.phone) return;
  const message = applyTemplate(opts.template, {
    Name: opts.name ?? 'Customer',
    Order: opts.orderNumber,
    Status: opts.status,
    Address: opts.address ?? '',
  });
  await sendSms(opts.phone, message);
}
