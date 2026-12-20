import { prisma } from '../lib/prisma.js';
import { geminiGenerateJson } from './gemini.service.js';

function startOfDay(d = new Date()) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

function startOfMonth(d = new Date()) {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}

export async function dashboardKpis() {
  const today = startOfDay();
  const month = startOfMonth();
  /** Runs older than this are not "live" on the dashboard (stuck / already finished). */
  const liveSince = new Date(Date.now() - 48 * 60 * 60 * 1000);

  // Heal inconsistent rows: delivery finished but status never flipped to Delivered
  await prisma.order.updateMany({
    where: {
      deliveredAt: { not: null },
      status: { notIn: ['Delivered', 'Cancelled'] },
    },
    data: { status: 'Delivered' },
  });

  const [todayPayments, monthPayments, allSkus, pendingDebts, recentPayments, activeDeliveries] =
    await Promise.all([
      // Collected only — unpaid walk-in / COD / online-pending must not inflate today's sales
      prisma.payment.findMany({
        where: { createdAt: { gte: today }, status: 'paid' },
        select: { amountCentavos: true, orderId: true },
      }),
      prisma.payment.findMany({
        where: { createdAt: { gte: month }, status: 'paid' },
      }),
      prisma.inventorySku.findMany(),
      prisma.debtCustomer.aggregate({
        where: { balanceCentavos: { gt: 0 } },
        _sum: { balanceCentavos: true },
        _count: true,
      }),
      prisma.payment.findMany({
        orderBy: { createdAt: 'desc' },
        take: 8,
        include: { order: true, debtCustomer: true },
      }),
      prisma.order.findMany({
        where: {
          type: 'delivery',
          status: 'Out_for_Delivery',
          deliveredAt: null,
          riderId: { not: null },
          OR: [
            { outForDeliveryAt: { gte: liveSince } },
            { outForDeliveryAt: null, updatedAt: { gte: liveSince } },
          ],
        },
        include: { rider: true, lines: true },
        orderBy: { outForDeliveryAt: 'desc' },
        take: 20,
      }),
    ]);

  const lowStock = allSkus.filter((s) => s.quantity <= s.lowStockThreshold);

  const todaySales = todayPayments.reduce((s, p) => s + p.amountCentavos, 0);
  const todayOrderIds = new Set(
    todayPayments.map((p) => p.orderId).filter((id): id is string => Boolean(id)),
  );
  const monthlyRevenue = monthPayments.reduce((s, p) => s + p.amountCentavos, 0);

  return {
    todaySalesCentavos: todaySales,
    todayOrderCount: todayOrderIds.size,
    monthlyRevenueCentavos: monthlyRevenue,
    lowStockCount: lowStock.length,
    lowStock,
    pendingDebtCentavos: pendingDebts._sum.balanceCentavos ?? 0,
    pendingDebtors: pendingDebts._count,
    recentPayments,
    activeDeliveries: activeDeliveries.map((o) => ({
      id: o.id,
      orderNumber: o.orderNumber,
      riderName: o.rider?.fullName ?? o.rider?.username ?? null,
      address: o.address,
      status: 'Out for Delivery',
    })),
  };
}

export async function salesReport(range: 'weekly' | 'monthly' = 'weekly') {
  const days = range === 'weekly' ? 7 : 30;
  const since = new Date();
  since.setDate(since.getDate() - days);

  const [orders, payments, debts] = await Promise.all([
    prisma.order.findMany({
      where: { createdAt: { gte: since }, status: { not: 'Cancelled' } },
    }),
    prisma.payment.findMany({
      where: { createdAt: { gte: since }, status: 'paid' },
    }),
    prisma.debtCustomer.aggregate({
      where: { balanceCentavos: { gt: 0 } },
      _sum: { balanceCentavos: true },
    }),
  ]);

  const byDay = new Map<string, { delivered: number; collected: number; orders: number }>();
  for (let i = 0; i < days; i++) {
    const d = new Date(since);
    d.setDate(since.getDate() + i);
    const key = d.toISOString().slice(0, 10);
    byDay.set(key, { delivered: 0, collected: 0, orders: 0 });
  }

  for (const o of orders) {
    const key = o.createdAt.toISOString().slice(0, 10);
    const bucket = byDay.get(key) ?? { delivered: 0, collected: 0, orders: 0 };
    bucket.orders += 1;
    if (o.status === 'Delivered') bucket.delivered += o.totalCentavos;
    byDay.set(key, bucket);
  }
  for (const p of payments) {
    const key = p.createdAt.toISOString().slice(0, 10);
    const bucket = byDay.get(key) ?? { delivered: 0, collected: 0, orders: 0 };
    bucket.collected += p.amountCentavos;
    byDay.set(key, bucket);
  }

  const series = [...byDay.entries()].map(([date, v]) => ({ date, ...v }));

  return {
    range,
    definitions: {
      delivered: 'Sum of totalCentavos for orders with status Delivered in range',
      collected: 'Sum of paid payment rows created in range',
      outstandingDebt: 'Current walk-in ledger balances > 0',
    },
    grossOrdersCentavos: orders.reduce((s, o) => s + o.totalCentavos, 0),
    collectedCentavos: payments.reduce((s, p) => s + p.amountCentavos, 0),
    outstandingDebtCentavos: debts._sum.balanceCentavos ?? 0,
    series,
    rows: orders.map((o) => ({
      orderNumber: o.orderNumber,
      type: o.type,
      status: o.status,
      totalCentavos: o.totalCentavos,
      paymentStatus: o.paymentStatus,
      createdAt: o.createdAt.toISOString(),
    })),
  };
}

/** Deterministic moving-average + simple linear regression forecast */
export async function demandForecast() {
  const since = new Date();
  since.setDate(since.getDate() - 28);
  const orders = await prisma.order.findMany({
    where: { createdAt: { gte: since }, status: 'Delivered' },
  });

  const daily = new Map<string, number>();
  for (let i = 0; i < 28; i++) {
    const d = new Date(since);
    d.setDate(since.getDate() + i);
    daily.set(d.toISOString().slice(0, 10), 0);
  }
  for (const o of orders) {
    const key = o.createdAt.toISOString().slice(0, 10);
    daily.set(key, (daily.get(key) ?? 0) + o.totalCentavos);
  }

  const values = [...daily.values()];
  const n = values.length || 1;
  const avg = values.reduce((a, b) => a + b, 0) / n;

  // Simple linear regression y = a + b x
  let sumX = 0;
  let sumY = 0;
  let sumXY = 0;
  let sumXX = 0;
  values.forEach((y, x) => {
    sumX += x;
    sumY += y;
    sumXY += x * y;
    sumXX += x * x;
  });
  const denom = n * sumXX - sumX * sumX || 1;
  const b = (n * sumXY - sumX * sumY) / denom;
  const a = (sumY - b * sumX) / n;

  const next7 = Array.from({ length: 7 }, (_, i) => {
    const x = n + i;
    const predicted = Math.max(0, Math.round(a + b * x));
    const d = new Date();
    d.setDate(d.getDate() + i + 1);
    return { date: d.toISOString().slice(0, 10), predictedCentavos: predicted };
  });

  return {
    label: 'Forecast (moving average + linear regression — not AI)',
    trailingAverageCentavos: Math.round(avg),
    slopePerDayCentavos: Math.round(b),
    history: [...daily.entries()].map(([date, centavos]) => ({ date, centavos })),
    next7Days: next7,
  };
}

type PredPointIn = {
  date?: string;
  label?: string;
  predictedPesos?: number;
  predictedCentavos?: number;
  note?: string;
};

type GeminiSalesPrediction = {
  summary?: string;
  confidence?: string;
  insights?: string[];
  recommendedActions?: string[];
  daily?: PredPointIn[];
  weekly?: PredPointIn[];
  monthly?: PredPointIn[];
  /** legacy */
  next7Days?: PredPointIn[];
};

type PredPoint = { date: string; label: string; predictedCentavos: number; note: string | null };

function addDays(base: Date, days: number) {
  const d = new Date(base);
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() + days);
  return d;
}

function isoDate(d: Date) {
  return d.toISOString().slice(0, 10);
}

function weekLabel(d: Date) {
  return `W/o ${isoDate(d).slice(5)}`;
}

function monthLabel(d: Date) {
  return d.toLocaleString('en-PH', { month: 'short', year: 'numeric' });
}

function pesosToCentavosSafe(p: PredPointIn, fallbackCentavos: number) {
  if (typeof p.predictedPesos === 'number' && Number.isFinite(p.predictedPesos)) {
    return Math.max(0, Math.round(p.predictedPesos * 100));
  }
  if (typeof p.predictedCentavos === 'number' && Number.isFinite(p.predictedCentavos)) {
    return Math.max(0, Math.round(p.predictedCentavos));
  }
  return Math.max(0, Math.round(fallbackCentavos));
}

function buildStatisticalRanges(baseline: Awaited<ReturnType<typeof demandForecast>>) {
  const avg = baseline.trailingAverageCentavos;
  const slope = baseline.slopePerDayCentavos;
  const today = new Date();
  today.setHours(12, 0, 0, 0);

  const daily: PredPoint[] = Array.from({ length: 14 }, (_, i) => {
    const d = addDays(today, i + 1);
    const predicted = Math.max(0, Math.round(avg + slope * (i + 1)));
    return {
      date: isoDate(d),
      label: isoDate(d).slice(5),
      predictedCentavos: predicted,
      note: null,
    };
  });

  const weekly: PredPoint[] = Array.from({ length: 8 }, (_, i) => {
    const start = addDays(today, i * 7 + 1);
    // sum of 7 day forecasts around trend
    let sum = 0;
    for (let j = 0; j < 7; j++) {
      sum += Math.max(0, Math.round(avg + slope * (i * 7 + j + 1)));
    }
    return {
      date: isoDate(start),
      label: weekLabel(start),
      predictedCentavos: sum,
      note: null,
    };
  });

  const monthly: PredPoint[] = Array.from({ length: 6 }, (_, i) => {
    const start = new Date(today.getFullYear(), today.getMonth() + i + 1, 1, 12);
    const daysInMonth = new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate();
    const dayOffset = (i + 1) * 30;
    const dayLevel = Math.max(0, Math.round(avg + slope * dayOffset));
    return {
      date: isoDate(start),
      label: monthLabel(start),
      predictedCentavos: dayLevel * daysInMonth,
      note: null,
    };
  });

  return { daily, weekly, monthly };
}

function normalizeRange(
  rows: PredPointIn[] | undefined,
  fallback: PredPoint[],
  count: number,
  makeFallbackLabel: (i: number, date: string) => string,
): PredPoint[] {
  const out: PredPoint[] = [];
  for (let i = 0; i < count; i++) {
    const fb = fallback[i];
    const row = rows?.[i];
    if (!row && !fb) break;
    const date =
      row?.date && /^\d{4}-\d{2}-\d{2}$/.test(row.date) ? row.date : fb?.date ?? isoDate(addDays(new Date(), i + 1));
    out.push({
      date,
      label: (row?.label || fb?.label || makeFallbackLabel(i, date)).trim(),
      predictedCentavos: pesosToCentavosSafe(row ?? {}, fb?.predictedCentavos ?? 0),
      note: row?.note ?? fb?.note ?? null,
    });
  }
  return out;
}

function sumPoints(points: PredPoint[]) {
  return points.reduce((s, p) => s + p.predictedCentavos, 0);
}

/** Gemini AI sales prediction (falls back to statistical forecast if key missing / API fails). */
export async function aiSalesPrediction() {
  const baseline = await demandForecast();
  const statistical = buildStatisticalRanges(baseline);
  const historyPesos = baseline.history.map((h) => ({
    date: h.date,
    salesPesos: Math.round(h.centavos) / 100,
  }));
  const orderCount = await prisma.order.count({
    where: {
      createdAt: { gte: new Date(Date.now() - 28 * 24 * 60 * 60 * 1000) },
      status: { not: 'Cancelled' },
    },
  });

  const schemaHint = `{
  "summary": "2-3 sentence outlook for AguaDoc water refilling station (Cebu / Lapu-Lapu)",
  "confidence": "low|medium|high",
  "insights": ["short insight", "short insight"],
  "recommendedActions": ["action for station ops"],
  "daily": [
    { "date": "YYYY-MM-DD", "label": "MM-DD", "predictedPesos": 1250.5, "note": "optional" }
  ],
  "weekly": [
    { "date": "YYYY-MM-DD", "label": "W/o MM-DD", "predictedPesos": 9000, "note": "optional" }
  ],
  "monthly": [
    { "date": "YYYY-MM-01", "label": "Dec 2026", "predictedPesos": 38000, "note": "optional" }
  ]
}`;

  const prompt = `You are advising AguaDoc, a water refilling station in Lapu-Lapu City, Cebu, Philippines.
Use the daily delivered-sales history (PHP pesos) to produce THREE forecasts:
1) daily = next 14 calendar days (one row per day)
2) weekly = next 8 weeks (week starting date, predictedPesos = week TOTAL sales)
3) monthly = next 6 calendar months (month start date, predictedPesos = month TOTAL sales)

Consider weekday vs weekend refill demand. Amounts are PHP pesos (not centavos).

Trailing statistical average (PHP/day): ${(baseline.trailingAverageCentavos / 100).toFixed(2)}
Trend slope (PHP/day): ${(baseline.slopePerDayCentavos / 100).toFixed(2)}
Orders in last 28 days: ${orderCount}

Daily history (last 28 days):
${JSON.stringify(historyPesos)}

Statistical baseline (for reference — improve with AI judgment):
daily: ${JSON.stringify(statistical.daily.map((d) => ({ date: d.date, predictedPesos: d.predictedCentavos / 100 })))}
weekly: ${JSON.stringify(statistical.weekly.map((d) => ({ date: d.date, label: d.label, predictedPesos: d.predictedCentavos / 100 })))}
monthly: ${JSON.stringify(statistical.monthly.map((d) => ({ date: d.date, label: d.label, predictedPesos: d.predictedCentavos / 100 })))}`;

  const ai = await geminiGenerateJson<GeminiSalesPrediction>({
    system:
      'You are a retail demand analyst for a Philippine water refilling station. Be practical and concise. Never invent impossible spikes without evidence from the history. Weekly and monthly totals must be consistent with daily scale.',
    prompt,
    schemaHint,
  });

  const pack = (
    source: 'gemini' | 'fallback',
    model: string | null,
    reason: string | null,
    label: string,
    summary: string,
    confidence: 'low' | 'medium' | 'high',
    insights: string[],
    recommendedActions: string[],
    ranges: { daily: PredPoint[]; weekly: PredPoint[]; monthly: PredPoint[] },
  ) => ({
    source,
    model,
    configured: source === 'gemini' || reason !== 'Gemini API key not configured',
    reason,
    label,
    summary,
    confidence,
    insights,
    recommendedActions,
    trailingAverageCentavos: baseline.trailingAverageCentavos,
    ranges: {
      daily: {
        points: ranges.daily,
        totalCentavos: sumPoints(ranges.daily),
      },
      weekly: {
        points: ranges.weekly,
        totalCentavos: sumPoints(ranges.weekly),
      },
      monthly: {
        points: ranges.monthly,
        totalCentavos: sumPoints(ranges.monthly),
      },
    },
    /** backwards compatible */
    next7Days: ranges.daily.slice(0, 7).map(({ date, predictedCentavos, note }) => ({
      date,
      predictedCentavos,
      note,
    })),
    history: baseline.history,
  });

  if (!ai.ok) {
    return pack(
      'fallback',
      null,
      ai.reason,
      'Statistical forecast (Gemini unavailable)',
      ai.reason === 'Gemini API key not configured'
        ? 'Add a Gemini API key in Admin → Settings to enable AI sales predictions.'
        : `Gemini could not run (${ai.reason}). Showing statistical forecast instead.`,
      'low',
      [
        'Based on a 28-day moving average and linear trend.',
        `Average daily delivered sales: ₱${(baseline.trailingAverageCentavos / 100).toFixed(2)}.`,
      ],
      [
        'Configure GEMINI_API_KEY (or Settings → Gemini) for AI outlook.',
        'Keep restocking seals/caps ahead of weekends if demand usually rises.',
      ],
      statistical,
    );
  }

  const daily = normalizeRange(
    ai.data.daily?.length ? ai.data.daily : ai.data.next7Days,
    statistical.daily,
    14,
    (_i, date) => date.slice(5),
  );
  const weekly = normalizeRange(ai.data.weekly, statistical.weekly, 8, (_i, date) => `W/o ${date.slice(5)}`);
  const monthly = normalizeRange(ai.data.monthly, statistical.monthly, 6, (i) => {
    const d = new Date();
    d.setMonth(d.getMonth() + i + 1, 1);
    return monthLabel(d);
  });

  const confidenceRaw = (ai.data.confidence ?? 'medium').toLowerCase();
  const confidence =
    confidenceRaw === 'high' || confidenceRaw === 'low' || confidenceRaw === 'medium'
      ? (confidenceRaw as 'high' | 'medium' | 'low')
      : ('medium' as const);

  return pack(
    'gemini',
    ai.model,
    null,
    `AI sales prediction · ${ai.model}`,
    ai.data.summary?.trim() ||
      'Gemini generated daily, weekly, and monthly sales outlooks from recent station history.',
    confidence,
    (ai.data.insights ?? []).map((s) => String(s).trim()).filter(Boolean).slice(0, 5),
    (ai.data.recommendedActions ?? []).map((s) => String(s).trim()).filter(Boolean).slice(0, 5),
    { daily, weekly, monthly },
  );
}

export async function debtRiskBands() {
  const customers = await prisma.debtCustomer.findMany({
    where: { balanceCentavos: { gt: 0 } },
    orderBy: { balanceCentavos: 'desc' },
  });

  // Configurable-ish thresholds in centavos
  const high = 500000; // ₱5,000
  const medium = 100000; // ₱1,000

  return customers.map((c) => ({
    id: c.id,
    name: c.name,
    phone: c.phone,
    balanceCentavos: c.balanceCentavos,
    risk: c.balanceCentavos >= high ? 'high' : c.balanceCentavos >= medium ? 'medium' : 'low',
  }));
}
