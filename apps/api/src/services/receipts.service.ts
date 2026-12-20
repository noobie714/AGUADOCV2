import { randomUUID } from 'node:crypto';
import { formatPHP } from '@aguadoc/shared';
import { prisma } from '../lib/prisma.js';
import { badRequest, forbidden, notFound } from '../lib/errors.js';
import { getStoreLocation, getSetting } from './settings.service.js';
import { sendEmail, isEmailConfigured } from './email.service.js';
import { env } from '../config.js';

function escapeHtml(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

async function frontendBase() {
  return getSetting('frontendUrl', env.frontendUrl);
}

export async function ensureOrderReceipt(orderId: string) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: { lines: true, customer: true, rider: true, payments: true },
  });
  if (!order) throw notFound('Order not found');
  if (order.status !== 'Delivered') {
    throw badRequest('Receipt is available after the order is completed');
  }

  if (order.receiptNumber && order.receiptToken) {
    return order;
  }

  const receiptNumber = `RCP-${order.orderNumber}`;
  const receiptToken = randomUUID().replaceAll('-', '');
  return prisma.order.update({
    where: { id: orderId },
    data: { receiptNumber, receiptToken },
    include: { lines: true, customer: true, rider: true, payments: true },
  });
}

export async function getReceiptByToken(token: string) {
  const order = await prisma.order.findFirst({
    where: { receiptToken: token },
    include: { lines: true, customer: true, rider: true, payments: true },
  });
  if (!order || !order.receiptNumber || !order.receiptToken) throw notFound('Receipt not found');
  return order;
}

export async function buildReceiptView(orderIdOrToken: { orderId?: string; token?: string }) {
  const order = orderIdOrToken.token
    ? await getReceiptByToken(orderIdOrToken.token)
    : await ensureOrderReceipt(orderIdOrToken.orderId!);

  const store = await getStoreLocation();
  const base = await frontendBase();
  const viewUrl = `${base.replace(/\/$/, '')}/receipt/${order.receiptToken}`;

  return {
    receiptNumber: order.receiptNumber!,
    receiptToken: order.receiptToken!,
    viewUrl,
    emailedAt: order.receiptEmailedAt?.toISOString() ?? null,
    order: {
      id: order.id,
      orderNumber: order.orderNumber,
      type: order.type,
      status: order.status,
      paymentMode: order.paymentMode,
      paymentStatus: order.paymentStatus,
      customerName: order.customerName ?? order.customer?.fullName ?? 'Customer',
      customerPhone: order.customerPhone ?? order.customer?.phone ?? null,
      customerEmail: order.customer?.email ?? null,
      address: order.address,
      riderName: order.rider?.fullName ?? order.rider?.username ?? null,
      subtotalCentavos: order.subtotalCentavos,
      deliveryFeeCentavos: order.deliveryFeeCentavos,
      totalCentavos: order.totalCentavos,
      codCollectedCentavos: order.codCollectedCentavos,
      balanceDueCentavos: order.balanceDueCentavos ?? 0,
      excessCentavos: order.excessCentavos ?? 0,
      excessRefundedAt: order.excessRefundedAt?.toISOString() ?? null,
      deliveredAt: order.deliveredAt?.toISOString() ?? null,
      createdAt: order.createdAt.toISOString(),
      lines: order.lines.map((l) => ({
        productName: l.productName,
        quantity: l.quantity,
        unitPriceCentavos: l.unitPriceCentavos,
        lineTotalCentavos: l.lineTotalCentavos,
      })),
    },
    store,
  };
}

export function renderReceiptHtml(
  data: Awaited<ReturnType<typeof buildReceiptView>>,
  opts?: { forEmail?: boolean },
) {
  const { order, store, receiptNumber, viewUrl } = data;
  const when = order.deliveredAt
    ? new Date(order.deliveredAt).toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short' })
    : new Date(order.createdAt).toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short' });
  const typeLabel = order.type === 'walk_in' ? 'Walk-in pickup' : 'Delivery';
  const payLabel =
    order.paymentMode === 'online'
      ? 'Online'
      : order.paymentMode === 'cod'
        ? 'Cash on delivery'
        : order.paymentMode === 'walk_in'
          ? 'Paid at station'
          : order.paymentMode;
  const payStatusLabel =
    (order.balanceDueCentavos ?? 0) > 0
      ? 'partial'
      : order.paymentStatus;

  const rows = order.lines
    .map(
      (l) => `<tr>
        <td style="padding:8px 0;border-bottom:1px solid #e8eef5;">${escapeHtml(l.productName)}</td>
        <td style="padding:8px 0;border-bottom:1px solid #e8eef5;text-align:center;">${l.quantity}</td>
        <td style="padding:8px 0;border-bottom:1px solid #e8eef5;text-align:right;">${formatPHP(l.unitPriceCentavos)}</td>
        <td style="padding:8px 0;border-bottom:1px solid #e8eef5;text-align:right;">${formatPHP(l.lineTotalCentavos)}</td>
      </tr>`,
    )
    .join('');

  const actions = opts?.forEmail
    ? `<p style="margin:24px 0 0;"><a href="${escapeHtml(viewUrl)}" style="display:inline-block;background:#0d3d82;color:#fff;text-decoration:none;padding:12px 18px;border-radius:10px;font-weight:600;">View receipt</a></p>`
    : `<div class="no-print" style="display:flex;gap:10px;flex-wrap:wrap;margin:0 0 20px;">
        <button onclick="window.print()" style="background:#0d3d82;color:#fff;border:0;padding:10px 16px;border-radius:10px;font-weight:600;cursor:pointer;">Print / Save as PDF</button>
      </div>`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(receiptNumber)} · AguaDoc</title>
  <style>
    body { font-family: Georgia, 'Times New Roman', serif; color: #0a2540; background: #f4f8fc; margin: 0; padding: 24px; }
    .sheet { max-width: 720px; margin: 0 auto; background: #fff; border-radius: 16px; padding: 28px 32px; box-shadow: 0 10px 40px rgba(13,61,130,.08); }
    h1 { font-size: 1.6rem; margin: 0 0 4px; }
    .muted { color: #5b7390; font-size: 0.92rem; }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; font-family: system-ui, sans-serif; font-size: 0.92rem; }
    @media print {
      body { background: #fff; padding: 0; }
      .sheet { box-shadow: none; border-radius: 0; }
      .no-print { display: none !important; }
    }
  </style>
</head>
<body>
  <div class="sheet">
    ${actions}
    <div style="display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap;border-bottom:2px solid #0d3d82;padding-bottom:16px;">
      <div>
        <div class="muted" style="letter-spacing:.12em;text-transform:uppercase;font-size:11px;font-weight:700;">E-Receipt</div>
        <h1>${escapeHtml(store.name)}</h1>
        <div class="muted">${escapeHtml(store.address)}</div>
      </div>
      <div style="text-align:right;font-family:system-ui,sans-serif;">
        <div style="font-weight:700;font-size:1.05rem;">${escapeHtml(receiptNumber)}</div>
        <div class="muted">${escapeHtml(order.orderNumber)}</div>
        <div class="muted">${escapeHtml(when)}</div>
      </div>
    </div>

    <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;margin:18px 0;font-family:system-ui,sans-serif;font-size:0.92rem;">
      <div>
        <div class="muted" style="text-transform:uppercase;font-size:11px;font-weight:700;letter-spacing:.08em;">Billed to</div>
        <div style="font-weight:600;margin-top:4px;">${escapeHtml(order.customerName)}</div>
        ${order.customerPhone ? `<div class="muted">${escapeHtml(order.customerPhone)}</div>` : ''}
        ${order.customerEmail ? `<div class="muted">${escapeHtml(order.customerEmail)}</div>` : ''}
        ${order.address ? `<div class="muted" style="margin-top:6px;">${escapeHtml(order.address)}</div>` : `<div class="muted" style="margin-top:6px;">Station pickup</div>`}
      </div>
      <div>
        <div class="muted" style="text-transform:uppercase;font-size:11px;font-weight:700;letter-spacing:.08em;">Details</div>
        <div style="margin-top:4px;"><strong>Type:</strong> ${typeLabel}</div>
        <div><strong>Payment:</strong> ${payLabel} · ${payStatusLabel}</div>
        ${order.riderName ? `<div><strong>Rider:</strong> ${escapeHtml(order.riderName)}</div>` : ''}
        ${order.codCollectedCentavos != null ? `<div><strong>Collected:</strong> ${formatPHP(order.codCollectedCentavos)}</div>` : ''}
        ${(order.balanceDueCentavos ?? 0) > 0 ? `<div style="color:#b45309;font-weight:600;"><strong>Remaining balance (debt):</strong> ${formatPHP(order.balanceDueCentavos)}</div>` : ''}
        ${(order.excessCentavos ?? 0) > 0 ? `<div style="color:#047857;font-weight:600;"><strong>${order.excessRefundedAt ? 'Excess refunded:' : 'Excess (store credit):'}</strong> ${formatPHP(order.excessCentavos)}</div>` : ''}
      </div>
    </div>

    <table>
      <thead>
        <tr>
          <th style="text-align:left;padding:8px 0;border-bottom:2px solid #d7e4f2;">Item</th>
          <th style="text-align:center;padding:8px 0;border-bottom:2px solid #d7e4f2;">Qty</th>
          <th style="text-align:right;padding:8px 0;border-bottom:2px solid #d7e4f2;">Price</th>
          <th style="text-align:right;padding:8px 0;border-bottom:2px solid #d7e4f2;">Amount</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>

    <div style="margin-top:16px;font-family:system-ui,sans-serif;font-size:0.95rem;max-width:260px;margin-left:auto;">
      <div style="display:flex;justify-content:space-between;padding:4px 0;"><span class="muted">Subtotal</span><span>${formatPHP(order.subtotalCentavos)}</span></div>
      <div style="display:flex;justify-content:space-between;padding:4px 0;"><span class="muted">Delivery fee</span><span>${formatPHP(order.deliveryFeeCentavos)}</span></div>
      <div style="display:flex;justify-content:space-between;padding:10px 0 0;margin-top:6px;border-top:2px solid #0d3d82;font-size:1.15rem;font-weight:700;"><span>Total</span><span>${formatPHP(order.totalCentavos)}</span></div>
      ${order.codCollectedCentavos != null ? `<div style="display:flex;justify-content:space-between;padding:6px 0 0;"><span class="muted">Collected</span><span>${formatPHP(order.codCollectedCentavos)}</span></div>` : ''}
      ${(order.balanceDueCentavos ?? 0) > 0 ? `<div style="display:flex;justify-content:space-between;padding:4px 0 0;color:#b45309;font-weight:700;"><span>Remaining balance</span><span>${formatPHP(order.balanceDueCentavos)}</span></div>` : ''}
      ${(order.excessCentavos ?? 0) > 0 ? `<div style="display:flex;justify-content:space-between;padding:4px 0 0;color:#047857;font-weight:700;"><span>${order.excessRefundedAt ? 'Excess refunded' : 'Excess (store credit)'}</span><span>${formatPHP(order.excessCentavos)}</span></div>` : ''}
    </div>

    <p class="muted" style="margin:28px 0 0;font-size:0.85rem;text-align:center;">Thank you for choosing AguaDoc. Salamat!</p>
  </div>
</body>
</html>`;
}

export async function issueAndEmailReceipt(orderId: string, opts?: { forceResend?: boolean }) {
  const data = await buildReceiptView({ orderId });
  const email = data.order.customerEmail;
  if (!email) {
    return { ...data, emailed: false as const, reason: 'Customer has no email on file' };
  }

  if (data.emailedAt && !opts?.forceResend) {
    return { ...data, emailed: false as const, reason: 'Receipt already emailed' };
  }

  if (!(await isEmailConfigured())) {
    return { ...data, emailed: false as const, reason: 'Email (SMTP) is not configured' };
  }

  const html = renderReceiptHtml(data, { forEmail: true });
  const result = await sendEmail({
    to: email,
    subject: `AguaDoc e-receipt ${data.receiptNumber}`,
    html,
    text: `Your AguaDoc receipt ${data.receiptNumber} for order ${data.order.orderNumber} is ready. View: ${data.viewUrl}`,
  });

  if (!result.ok) {
    return { ...data, emailed: false as const, reason: result.reason };
  }

  await prisma.order.update({
    where: { id: orderId },
    data: { receiptEmailedAt: new Date() },
  });

  return {
    ...data,
    emailed: true as const,
    emailedAt: new Date().toISOString(),
    reason: null as string | null,
  };
}

export async function assertCanAccessOrderReceipt(
  orderId: string,
  user: { id: string; role: string },
) {
  const order = await prisma.order.findUnique({ where: { id: orderId } });
  if (!order) throw notFound('Order not found');
  if (user.role === 'admin' || user.role === 'staff') return order;
  if (user.role === 'customer' && order.customerId === user.id) return order;
  if (user.role === 'rider' && order.riderId === user.id) return order;
  throw forbidden();
}
