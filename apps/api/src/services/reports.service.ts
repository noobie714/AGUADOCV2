import { prisma } from '../lib/prisma.js';
import { badRequest } from '../lib/errors.js';
import { toApiStatus } from '../lib/order-status.js';

export type ReportCategory = 'sales' | 'receivable' | 'debt' | 'delivery' | 'inventory';
export type ReportRange = 'daily' | 'weekly' | 'monthly' | 'annual';

const REPORT_META: Record<
  ReportCategory,
  Array<{ id: string; title: string; description: string }>
> = {
  sales: [
    { id: 'sales_period', title: 'Period sales', description: 'Daily / weekly / monthly / annual sales from paid collections' },
    { id: 'sales_by_product', title: 'Sales by water product', description: 'Delivered order lines by product' },
    { id: 'sales_by_payment_method', title: 'Sales by payment method', description: 'Paid payments grouped by method' },
    { id: 'sales_by_type', title: 'Sales by transaction type', description: 'Walk-in vs delivery' },
    { id: 'sales_summary', title: 'Sales summary', description: 'High-level sales KPIs for the selected range' },
  ],
  receivable: [
    { id: 'ar_outstanding', title: 'Customer outstanding balance', description: 'Customers with open debt balances' },
    { id: 'ar_unpaid', title: 'Unpaid transactions', description: 'Orders not fully paid' },
    { id: 'ar_payment_history', title: 'Customer payment history', description: 'Recent paid payments' },
  ],
  debt: [
    { id: 'debt_customers', title: 'Customer debt report', description: 'All debt ledgers with balances and due dates' },
    { id: 'debt_payment_history', title: 'Debt payment history', description: 'Ledger payments and settlements' },
    { id: 'debt_outstanding', title: 'Outstanding debt report', description: 'Debtors with balance > 0' },
    { id: 'debt_collection', title: 'Debt collection report', description: 'Debt payments collected in range' },
  ],
  delivery: [
    { id: 'delivery_daily', title: 'Daily delivery report', description: 'Delivery orders for the selected range' },
    { id: 'delivery_completed', title: 'Completed deliveries', description: 'Delivered delivery orders' },
    { id: 'delivery_pending', title: 'Pending deliveries', description: 'Active / not yet delivered jobs' },
    { id: 'delivery_cancelled', title: 'Cancelled deliveries', description: 'Cancelled delivery orders' },
    { id: 'delivery_by_customer', title: 'Delivery history per customer', description: 'Deliveries grouped by customer' },
    { id: 'delivery_sales', title: 'Delivery sales report', description: 'Revenue from delivery orders' },
    { id: 'delivery_locations', title: 'Delivery location report', description: 'Addresses and coordinates' },
  ],
  inventory: [
    { id: 'inv_current', title: 'Current inventory report', description: 'SKU quantities and thresholds' },
    { id: 'inv_low_stock', title: 'Low stock report', description: 'SKUs at or below threshold' },
    { id: 'inv_stock_in', title: 'Stock in report', description: 'Positive restock movements' },
    { id: 'inv_stock_out', title: 'Stock out report', description: 'Negative stock movements' },
    { id: 'inv_empty_containers', title: 'Empty container report', description: 'Empty container SKU stock on hand' },
    { id: 'inv_full_containers', title: 'Full container report', description: 'Ready (filled) gallons and tank water' },
    { id: 'inv_damaged_containers', title: 'Damaged container report', description: 'Stock adjustments noted as damaged / write-off' },
  ],
};

function rangeSince(range: ReportRange): Date {
  const now = new Date();
  const since = new Date(now);
  if (range === 'daily') {
    since.setHours(0, 0, 0, 0);
  } else if (range === 'weekly') {
    since.setDate(since.getDate() - 7);
  } else if (range === 'monthly') {
    since.setDate(since.getDate() - 30);
  } else {
    since.setFullYear(since.getFullYear() - 1);
  }
  return since;
}

function dayBuckets(since: Date, until = new Date()) {
  const map = new Map<string, number>();
  const cursor = new Date(since);
  cursor.setHours(0, 0, 0, 0);
  const end = new Date(until);
  end.setHours(0, 0, 0, 0);
  while (cursor <= end) {
    map.set(cursor.toISOString().slice(0, 10), 0);
    cursor.setDate(cursor.getDate() + 1);
  }
  return map;
}

export function listReportCatalog() {
  return {
    categories: (Object.keys(REPORT_META) as ReportCategory[]).map((id) => ({
      id,
      label:
        id === 'sales'
          ? 'Sales'
          : id === 'receivable'
            ? 'Accounts receivable'
            : id === 'debt'
              ? 'Debt'
              : id === 'delivery'
                ? 'Delivery'
                : 'Inventory',
      reports: REPORT_META[id],
    })),
  };
}

export async function runReport(input: {
  category: ReportCategory;
  reportId: string;
  range?: ReportRange;
}) {
  const category = input.category;
  const reportId = input.reportId;
  const range = input.range ?? 'weekly';
  const since = rangeSince(range);
  const meta = REPORT_META[category]?.find((r) => r.id === reportId);
  if (!meta) throw badRequest('Unknown report');

  const base = {
    category,
    reportId,
    title: meta.title,
    description: meta.description,
    range,
    since: since.toISOString(),
    generatedAt: new Date().toISOString(),
  };

  switch (reportId) {
    case 'sales_period':
    case 'sales_summary': {
      const payments = await prisma.payment.findMany({
        where: { createdAt: { gte: since }, status: 'paid' },
        include: { order: { select: { type: true, orderNumber: true } }, debtCustomer: true },
        orderBy: { createdAt: 'desc' },
      });
      const seriesMap = dayBuckets(since);
      for (const p of payments) {
        const key = p.createdAt.toISOString().slice(0, 10);
        if (seriesMap.has(key)) seriesMap.set(key, (seriesMap.get(key) ?? 0) + p.amountCentavos);
      }
      const total = payments.reduce((s, p) => s + p.amountCentavos, 0);
      return {
        ...base,
        summary: [
          { label: 'Collected', valueCentavos: total },
          { label: 'Payments', value: payments.length },
          { label: 'Avg payment', valueCentavos: payments.length ? Math.round(total / payments.length) : 0 },
        ],
        series: [...seriesMap.entries()].map(([date, amountCentavos]) => ({ date, amountCentavos })),
        columns: ['Date', 'Ref / Order', 'Method', 'Amount', 'Status'],
        rows: payments.map((p) => [
          p.createdAt.toISOString(),
          p.referenceNo || p.order?.orderNumber || p.debtCustomer?.name || '—',
          p.method,
          p.amountCentavos,
          p.status,
        ]),
      };
    }
    case 'sales_by_product': {
      const lines = await prisma.orderLine.findMany({
        where: {
          order: { createdAt: { gte: since }, status: 'Delivered' },
        },
        include: { order: { select: { orderNumber: true, createdAt: true, type: true } } },
      });
      const byProduct = new Map<string, { quantity: number; amountCentavos: number }>();
      for (const l of lines) {
        const cur = byProduct.get(l.productName) ?? { quantity: 0, amountCentavos: 0 };
        cur.quantity += l.quantity;
        cur.amountCentavos += l.lineTotalCentavos;
        byProduct.set(l.productName, cur);
      }
      const groups = [...byProduct.entries()]
        .map(([name, v]) => ({ name, ...v }))
        .sort((a, b) => b.amountCentavos - a.amountCentavos);
      return {
        ...base,
        summary: [
          { label: 'Products sold', value: groups.length },
          { label: 'Units', value: groups.reduce((s, g) => s + g.quantity, 0) },
          { label: 'Sales', valueCentavos: groups.reduce((s, g) => s + g.amountCentavos, 0) },
        ],
        series: groups.map((g) => ({ label: g.name, amountCentavos: g.amountCentavos, quantity: g.quantity })),
        columns: ['Product', 'Qty', 'Sales'],
        rows: groups.map((g) => [g.name, g.quantity, g.amountCentavos]),
      };
    }
    case 'sales_by_payment_method': {
      const payments = await prisma.payment.findMany({
        where: { createdAt: { gte: since }, status: 'paid' },
      });
      const byMethod = new Map<string, { count: number; amountCentavos: number }>();
      for (const p of payments) {
        const cur = byMethod.get(p.method) ?? { count: 0, amountCentavos: 0 };
        cur.count += 1;
        cur.amountCentavos += p.amountCentavos;
        byMethod.set(p.method, cur);
      }
      const groups = [...byMethod.entries()].map(([method, v]) => ({ method, ...v }));
      return {
        ...base,
        summary: [
          { label: 'Methods', value: groups.length },
          { label: 'Collected', valueCentavos: groups.reduce((s, g) => s + g.amountCentavos, 0) },
        ],
        series: groups.map((g) => ({ label: g.method, amountCentavos: g.amountCentavos, count: g.count })),
        columns: ['Method', 'Count', 'Amount'],
        rows: groups.map((g) => [g.method, g.count, g.amountCentavos]),
      };
    }
    case 'sales_by_type': {
      const orders = await prisma.order.findMany({
        where: { createdAt: { gte: since }, status: 'Delivered' },
      });
      const byType = new Map<string, { count: number; amountCentavos: number }>();
      for (const o of orders) {
        const cur = byType.get(o.type) ?? { count: 0, amountCentavos: 0 };
        cur.count += 1;
        cur.amountCentavos += o.totalCentavos;
        byType.set(o.type, cur);
      }
      const groups = [...byType.entries()].map(([type, v]) => ({ type, ...v }));
      return {
        ...base,
        summary: [
          { label: 'Orders', value: orders.length },
          { label: 'Sales', valueCentavos: orders.reduce((s, o) => s + o.totalCentavos, 0) },
        ],
        series: groups.map((g) => ({
          label: g.type === 'walk_in' ? 'Walk-in' : 'Delivery',
          amountCentavos: g.amountCentavos,
          count: g.count,
        })),
        columns: ['Type', 'Orders', 'Sales'],
        rows: groups.map((g) => [g.type === 'walk_in' ? 'Walk-in' : 'Delivery', g.count, g.amountCentavos]),
      };
    }
    case 'ar_outstanding':
    case 'debt_outstanding': {
      const customers = await prisma.debtCustomer.findMany({
        where: { balanceCentavos: { gt: 0 } },
        include: { linkedUser: { select: { fullName: true, username: true } } },
        orderBy: { balanceCentavos: 'desc' },
      });
      return {
        ...base,
        summary: [
          { label: 'Debtors', value: customers.length },
          { label: 'Outstanding', valueCentavos: customers.reduce((s, c) => s + c.balanceCentavos, 0) },
        ],
        columns: ['Customer', 'Phone', 'Due date', 'Balance'],
        rows: customers.map((c) => [
          c.name,
          c.phone || '—',
          c.dueDate ? c.dueDate.toISOString().slice(0, 10) : '—',
          c.balanceCentavos,
        ]),
      };
    }
    case 'ar_unpaid': {
      const orders = await prisma.order.findMany({
        where: {
          createdAt: { gte: since },
          paymentStatus: { in: ['pending', 'failed'] },
          status: { not: 'Cancelled' },
        },
        orderBy: { createdAt: 'desc' },
        take: 500,
      });
      return {
        ...base,
        summary: [
          { label: 'Unpaid orders', value: orders.length },
          { label: 'Amount', valueCentavos: orders.reduce((s, o) => s + o.totalCentavos, 0) },
        ],
        columns: ['Order', 'Customer', 'Type', 'Status', 'Payment', 'Total', 'Created'],
        rows: orders.map((o) => [
          o.orderNumber,
          o.customerName || '—',
          o.type,
          toApiStatus(o.status),
          o.paymentStatus,
          o.totalCentavos,
          o.createdAt.toISOString(),
        ]),
      };
    }
    case 'ar_payment_history': {
      const payments = await prisma.payment.findMany({
        where: { createdAt: { gte: since }, status: { in: ['paid', 'refunded'] } },
        include: { order: true, debtCustomer: true },
        orderBy: { createdAt: 'desc' },
        take: 500,
      });
      return {
        ...base,
        summary: [
          { label: 'Payments', value: payments.length },
          {
            label: 'Paid total',
            valueCentavos: payments.filter((p) => p.status === 'paid').reduce((s, p) => s + p.amountCentavos, 0),
          },
        ],
        columns: ['Date', 'Customer / Order', 'Method', 'Ref', 'Status', 'Amount'],
        rows: payments.map((p) => [
          p.createdAt.toISOString(),
          p.debtCustomer?.name || p.order?.orderNumber || '—',
          p.method,
          p.referenceNo || '—',
          p.status,
          p.amountCentavos,
        ]),
      };
    }
    case 'debt_customers': {
      const customers = await prisma.debtCustomer.findMany({
        orderBy: { name: 'asc' },
        include: { linkedUser: { select: { fullName: true, username: true } } },
      });
      return {
        ...base,
        summary: [
          { label: 'Ledgers', value: customers.length },
          {
            label: 'Outstanding',
            valueCentavos: customers.filter((c) => c.balanceCentavos > 0).reduce((s, c) => s + c.balanceCentavos, 0),
          },
        ],
        columns: ['Customer', 'Phone', 'Due date', 'Balance', 'Linked'],
        rows: customers.map((c) => [
          c.name,
          c.phone || '—',
          c.dueDate ? c.dueDate.toISOString().slice(0, 10) : '—',
          c.balanceCentavos,
          c.linkedUser?.fullName || c.linkedUser?.username || 'Walk-in',
        ]),
      };
    }
    case 'debt_payment_history':
    case 'debt_collection': {
      const entries = await prisma.debtLedgerEntry.findMany({
        where: {
          createdAt: { gte: since },
          kind: reportId === 'debt_collection' ? 'payment' : { in: ['payment', 'credit_note', 'debit_note'] },
        },
        include: { debtCustomer: true },
        orderBy: { createdAt: 'desc' },
        take: 500,
      });
      const paid = entries.filter((e) => e.kind === 'payment');
      return {
        ...base,
        summary: [
          { label: 'Entries', value: entries.length },
          { label: 'Collected', valueCentavos: paid.reduce((s, e) => s + e.amountCentavos, 0) },
        ],
        columns: ['Date', 'Customer', 'Kind', 'Note', 'Amount'],
        rows: entries.map((e) => [
          e.createdAt.toISOString(),
          e.debtCustomer.name,
          e.kind,
          e.note || e.productName || '—',
          e.amountCentavos,
        ]),
      };
    }
    case 'delivery_daily':
    case 'delivery_completed':
    case 'delivery_pending':
    case 'delivery_cancelled':
    case 'delivery_sales':
    case 'delivery_locations': {
      const pendingStatuses = ['Pending', 'Assigned', 'Accepted', 'Out_for_Delivery'] as Array<
        'Pending' | 'Assigned' | 'Accepted' | 'Out_for_Delivery'
      >;
      const orders = await prisma.order.findMany({
        where: {
          type: 'delivery',
          createdAt: { gte: since },
          ...(reportId === 'delivery_completed'
            ? { status: 'Delivered' }
            : reportId === 'delivery_cancelled'
              ? { status: 'Cancelled' }
              : reportId === 'delivery_pending'
                ? { status: { in: pendingStatuses } }
                : {}),
        },
        include: { rider: true, customer: true, lines: true },
        orderBy: { createdAt: 'desc' },
        take: 500,
      });
      const deliveredSales = orders
        .filter((o) => o.status === 'Delivered')
        .reduce((s, o) => s + o.totalCentavos, 0);
      if (reportId === 'delivery_locations') {
        return {
          ...base,
          summary: [{ label: 'Deliveries', value: orders.length }],
          columns: ['Order', 'Customer', 'Address', 'Lat', 'Lng', 'Status'],
          rows: orders.map((o) => [
            o.orderNumber,
            o.customerName || '—',
            o.address || '—',
            o.lat ?? '—',
            o.lng ?? '—',
            toApiStatus(o.status),
          ]),
        };
      }
      return {
        ...base,
        summary: [
          { label: 'Orders', value: orders.length },
          { label: 'Delivery sales', valueCentavos: deliveredSales },
        ],
        columns: ['Order', 'Customer', 'Rider', 'Address', 'Status', 'Payment', 'Total', 'Created'],
        rows: orders.map((o) => [
          o.orderNumber,
          o.customerName || '—',
          o.rider?.fullName || o.rider?.username || '—',
          o.address || '—',
          toApiStatus(o.status),
          o.paymentStatus,
          o.totalCentavos,
          o.createdAt.toISOString(),
        ]),
      };
    }
    case 'delivery_by_customer': {
      const orders = await prisma.order.findMany({
        where: { type: 'delivery', createdAt: { gte: since } },
        orderBy: { createdAt: 'desc' },
        take: 500,
      });
      const byCustomer = new Map<
        string,
        { customer: string; phone: string; count: number; amountCentavos: number }
      >();
      for (const o of orders) {
        const key = o.customerId || o.customerPhone || o.customerName || o.id;
        const cur = byCustomer.get(key) ?? {
          customer: o.customerName || 'Unknown',
          phone: o.customerPhone || '—',
          count: 0,
          amountCentavos: 0,
        };
        cur.count += 1;
        if (o.status === 'Delivered') cur.amountCentavos += o.totalCentavos;
        byCustomer.set(key, cur);
      }
      const groups = [...byCustomer.values()].sort((a, b) => b.count - a.count);
      return {
        ...base,
        summary: [
          { label: 'Customers', value: groups.length },
          { label: 'Deliveries', value: orders.length },
        ],
        columns: ['Customer', 'Phone', 'Deliveries', 'Delivered sales'],
        rows: groups.map((g) => [g.customer, g.phone, g.count, g.amountCentavos]),
      };
    }
    case 'inv_current':
    case 'inv_low_stock': {
      const skus = await prisma.inventorySku.findMany({ orderBy: [{ category: 'asc' }, { name: 'asc' }] });
      const rows = reportId === 'inv_low_stock' ? skus.filter((s) => s.quantity <= s.lowStockThreshold) : skus;
      return {
        ...base,
        summary: [
          { label: 'SKUs', value: rows.length },
          { label: 'Low stock', value: skus.filter((s) => s.quantity <= s.lowStockThreshold).length },
        ],
        columns: ['SKU', 'Name', 'Category', 'Qty', 'Threshold', 'Unit'],
        rows: rows.map((s) => [s.sku, s.name, s.category, s.quantity, s.lowStockThreshold, s.unit]),
      };
    }
    case 'inv_stock_in':
    case 'inv_stock_out': {
      const logs = await prisma.restockLog.findMany({
        where: {
          createdAt: { gte: since },
          quantityDelta: reportId === 'inv_stock_in' ? { gt: 0 } : { lt: 0 },
        },
        include: { sku: true, actor: { select: { fullName: true, username: true } } },
        orderBy: { createdAt: 'desc' },
        take: 500,
      });
      return {
        ...base,
        summary: [
          { label: 'Movements', value: logs.length },
          { label: 'Net qty', value: logs.reduce((s, l) => s + l.quantityDelta, 0) },
        ],
        columns: ['Date', 'SKU', 'Delta', 'After', 'Actor', 'Notes'],
        rows: logs.map((l) => [
          l.createdAt.toISOString(),
          l.sku.name,
          l.quantityDelta,
          l.quantityAfter,
          l.actor?.fullName || l.actor?.username || '—',
          l.notes || '—',
        ]),
      };
    }
    case 'inv_empty_containers': {
      const skus = await prisma.inventorySku.findMany({
        where: {
          OR: [
            { sku: { contains: 'container' } },
            { category: { contains: 'Container' } },
            { name: { contains: 'container' } },
          ],
        },
        orderBy: { name: 'asc' },
      });
      return {
        ...base,
        summary: [
          { label: 'Container SKUs', value: skus.length },
          { label: 'Total empty units', value: skus.reduce((s, x) => s + x.quantity, 0) },
        ],
        columns: ['SKU', 'Name', 'Qty', 'Threshold', 'Category'],
        rows: skus.map((s) => [s.sku, s.name, s.quantity, s.lowStockThreshold, s.category]),
      };
    }
    case 'inv_full_containers': {
      const tank = await prisma.tank.findFirst();
      const slim = tank?.readyGallonsSlim ?? 0;
      const square = tank?.readyGallonsSquare ?? 0;
      const round = tank?.readyGallonsRound ?? 0;
      const total = slim + square + round;
      return {
        ...base,
        summary: [
          { label: 'Ready gallons', value: total },
          { label: 'Tank liters', value: Math.round(tank?.currentLiters ?? 0) },
        ],
        columns: ['Item', 'Qty', 'Capacity', 'Notes'],
        rows: [
          ['Slim containers', slim, '—', 'Filled slim ready for sale/delivery'],
          ['Square containers', square, '—', 'Filled square ready for sale/delivery'],
          ['Round containers', round, '—', 'Filled round ready for sale/delivery'],
          [
            'Tank current liters',
            Math.round(tank?.currentLiters ?? 0),
            tank?.capacityLiters ?? '—',
            'Bulk water available to fill',
          ],
        ],
      };
    }
    case 'inv_damaged_containers': {
      const logs = await prisma.restockLog.findMany({
        where: {
          createdAt: { gte: since },
          quantityDelta: { lt: 0 },
          OR: [
            { notes: { contains: 'damage' } },
            { notes: { contains: 'damaged' } },
            { notes: { contains: 'write-off' } },
            { notes: { contains: 'writeoff' } },
            { notes: { contains: 'broken' } },
          ],
          sku: {
            OR: [
              { sku: { contains: 'container' } },
              { category: { contains: 'Container' } },
              { name: { contains: 'container' } },
            ],
          },
        },
        include: { sku: true, actor: { select: { fullName: true, username: true } } },
        orderBy: { createdAt: 'desc' },
        take: 500,
      });
      return {
        ...base,
        summary: [
          { label: 'Damage entries', value: logs.length },
          { label: 'Units written off', value: Math.abs(logs.reduce((s, l) => s + l.quantityDelta, 0)) },
        ],
        columns: ['Date', 'SKU', 'Delta', 'After', 'Actor', 'Notes'],
        rows: logs.map((l) => [
          l.createdAt.toISOString(),
          l.sku.name,
          l.quantityDelta,
          l.quantityAfter,
          l.actor?.fullName || l.actor?.username || '—',
          l.notes || '—',
        ]),
      };
    }
    default:
      throw badRequest('Unknown report');
  }
}
