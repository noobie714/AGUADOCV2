import { formatPHP } from '@aguadoc/shared';
import { prisma } from '../lib/prisma.js';
import { applyTemplate, sendSms } from './sms.service.js';
import { createNotification } from './notifications.service.js';

const DEFAULT_DEBT_DUE_TEMPLATE =
  'Hi [Name], reminder from AguaDoc: amount to be paid is [Balance], due on [DUE]. Please settle at the station. Salamat!';

/** Calendar date YYYY-MM-DD in Asia/Manila. */
export function manilaTodayYmd(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

function formatDueYmd(dueDate: Date): string {
  return dueDate.toISOString().slice(0, 10);
}

function formatDueLabel(ymd: string): string {
  return new Intl.DateTimeFormat('en-PH', {
    timeZone: 'Asia/Manila',
    dateStyle: 'medium',
  }).format(new Date(`${ymd}T00:00:00+08:00`));
}

async function getDebtDueTemplate(): Promise<string> {
  const named = await prisma.smsTemplate.findFirst({
    where: {
      OR: [
        { name: { equals: 'Debt due reminder' } },
        { name: { equals: 'Debt reminder' } },
        { name: { contains: 'Debt' } },
      ],
    },
    orderBy: { updatedAt: 'desc' },
  });
  const body = named?.body?.trim() || '';
  // Prefer a template that includes the payable amount placeholders
  if (
    (body.includes('[Amount]') || body.includes('[Balance]')) &&
    (body.includes('[DUE]') || body.includes('[DueDate]'))
  ) {
    return body;
  }
  return DEFAULT_DEBT_DUE_TEMPLATE;
}

/**
 * Send SMS for debtors whose due date is today or earlier (Manila),
 * with an outstanding balance, and who have not been reminded for the current due date.
 */
export async function sendDebtDueReminders(opts?: { force?: boolean }) {
  const today = manilaTodayYmd();
  const template = await getDebtDueTemplate();

  const candidates = await prisma.debtCustomer.findMany({
    where: {
      balanceCentavos: { gt: 0 },
      dueDate: { not: null },
      phone: { not: null },
      ...(opts?.force ? {} : { dueReminderSentAt: null }),
    },
    orderBy: { dueDate: 'asc' },
    take: 200,
  });

  const dueNow = candidates.filter((c) => {
    if (!c.dueDate || !c.phone) return false;
    return formatDueYmd(c.dueDate) <= today;
  });

  let sent = 0;
  let skipped = 0;
  let failed = 0;
  const details: Array<{ id: string; name: string; phone: string; ok: boolean; reason?: string }> =
    [];

  for (const customer of dueNow) {
    const phone = customer.phone!.trim();
    if (phone.length < 10) {
      skipped += 1;
      details.push({
        id: customer.id,
        name: customer.name,
        phone,
        ok: false,
        reason: 'Invalid phone',
      });
      continue;
    }

    const dueYmd = formatDueYmd(customer.dueDate!);
    const amountLabel = formatPHP(customer.balanceCentavos);
    const message = applyTemplate(template, {
      Name: customer.name,
      Balance: amountLabel,
      Amount: amountLabel,
      DueDate: formatDueLabel(dueYmd),
      Status: dueYmd < today ? 'overdue' : 'due today',
      Order: '',
      Address: customer.address ?? '',
    });

    const result = await sendSms(phone, message);
    if (result.ok) {
      await prisma.debtCustomer.update({
        where: { id: customer.id },
        data: { dueReminderSentAt: new Date() },
      });
      sent += 1;
      details.push({ id: customer.id, name: customer.name, phone, ok: true });
    } else if (result.reason === 'SMS not configured') {
      // Avoid hammering every hour when Semaphore is unset in local/dev.
      await prisma.debtCustomer.update({
        where: { id: customer.id },
        data: { dueReminderSentAt: new Date() },
      });
      skipped += 1;
      details.push({
        id: customer.id,
        name: customer.name,
        phone,
        ok: false,
        reason: 'SMS not configured',
      });
    } else {
      failed += 1;
      details.push({
        id: customer.id,
        name: customer.name,
        phone,
        ok: false,
        reason: 'Send failed',
      });
    }
  }

  if (sent > 0) {
    await createNotification({
      audience: 'admin',
      type: 'Debt',
      title: 'Debt due SMS sent',
      body: `Sent ${sent} due-date reminder SMS${failed ? ` · ${failed} failed` : ''}.`,
      meta: { sent, failed, skipped, today },
    }).catch(() => null);
  }

  return {
    today,
    checked: dueNow.length,
    sent,
    skipped,
    failed,
    details,
  };
}

let schedulerStarted = false;

/** Hourly poll for due-date debt SMS (Asia/Manila calendar day). */
export function startDebtDueSmsScheduler() {
  if (schedulerStarted) return;
  schedulerStarted = true;

  const run = () => {
    void sendDebtDueReminders().catch((err) => {
      console.error('[debt-due-sms]', err instanceof Error ? err.message : err);
    });
  };

  // Initial pass shortly after boot, then hourly
  setTimeout(run, 15_000);
  setInterval(run, 60 * 60 * 1000);
}
