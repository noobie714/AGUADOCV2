import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '@/lib/api';
import { Badge, Button, Card, PageHeader, Spinner, Stat } from '@/components/ui';
import { formatPHP } from '@/lib/format';
import { ArrowRight, Bike, Package, Sparkles, AlertTriangle, RefreshCw } from 'lucide-react';

type PredPoint = {
  date: string;
  label: string;
  predictedCentavos: number;
  note?: string | null;
};

type PredRange = {
  points: PredPoint[];
  totalCentavos: number;
};

type AiPrediction = {
  source: 'gemini' | 'fallback';
  model: string | null;
  configured: boolean;
  reason: string | null;
  label: string;
  summary: string;
  confidence: 'low' | 'medium' | 'high';
  insights: string[];
  recommendedActions: string[];
  trailingAverageCentavos: number;
  ranges: {
    daily: PredRange;
    weekly: PredRange;
    monthly: PredRange;
  };
  history: Array<{ date: string; centavos: number }>;
};

type Horizon = 'daily' | 'weekly' | 'monthly';

function confidenceTone(c: AiPrediction['confidence']): 'ok' | 'warn' | 'tide' {
  if (c === 'high') return 'ok';
  if (c === 'low') return 'warn';
  return 'tide';
}

function pesosTick(v: number) {
  if (v >= 1000) return `₱${(v / 1000).toFixed(v >= 10000 ? 0 : 1)}k`;
  return `₱${v.toFixed(0)}`;
}

export function AdminDashboard() {
  const [horizon, setHorizon] = useState<Horizon>('daily');

  const { data, isLoading } = useQuery({
    queryKey: ['admin-dashboard'],
    queryFn: () =>
      api<{
        todaySalesCentavos: number;
        todayOrderCount: number;
        monthlyRevenueCentavos: number;
        lowStockCount: number;
        pendingDebtCentavos: number;
        pendingDebtors: number;
        recentPayments: Array<{ id: string; amountCentavos: number; method: string; createdAt: string }>;
        activeDeliveries: Array<{
          id: string;
          orderNumber: string;
          riderName: string | null;
          address: string | null;
        }>;
      }>('/api/admin/dashboard'),
    refetchInterval: 15000,
  });

  const prediction = useQuery({
    queryKey: ['ai-sales-prediction'],
    queryFn: () => api<AiPrediction>('/api/admin/ai-sales-prediction'),
    staleTime: 5 * 60 * 1000,
  });

  const chartData = useMemo(() => {
    const range = prediction.data?.ranges?.[horizon];
    if (!range) return [];
    return range.points.map((p) => ({
      label: p.label || p.date.slice(5),
      pesos: Math.round(p.predictedCentavos) / 100,
      note: p.note ?? '',
    }));
  }, [prediction.data, horizon]);

  if (isLoading || !data) return <Spinner />;

  const ranges = prediction.data?.ranges;
  const activeRange = ranges?.[horizon];

  return (
    <div>
      <PageHeader
        eyebrow="Overview"
        title="Station dashboard"
        subtitle="Live pulse for sales, deliveries, stock, and AI demand outlook."
        action={
          <div className="flex gap-2">
            <Link to="/admin/orders" className="btn-secondary">
              <Package className="h-4 w-4" /> Dispatch
            </Link>
            <Link to="/admin/map" className="btn-primary">
              Live map <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        }
      />

      <div className="mb-6 overflow-hidden rounded-2xl border border-[#d7e5f5] bg-gradient-to-r from-[#0a2540] via-[#0d3d82] to-[#1560b8] p-5 text-white shadow-[0_20px_40px_-28px_rgba(10,37,64,0.55)] sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-white/55">Today</p>
            <p className="mt-1 font-display text-3xl font-semibold tracking-tight sm:text-4xl">
              {formatPHP(data.todaySalesCentavos)}
            </p>
            <p className="mt-1 text-sm text-white/70">{data.todayOrderCount} orders processed</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <span className="rounded-full bg-white/12 px-3 py-1.5 text-xs font-semibold backdrop-blur">
              {data.activeDeliveries.length} active runs
            </span>
            {data.lowStockCount > 0 ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-400/20 px-3 py-1.5 text-xs font-semibold text-amber-100 ring-1 ring-amber-300/30">
                <AlertTriangle className="h-3.5 w-3.5" />
                {data.lowStockCount} low stock
              </span>
            ) : null}
          </div>
        </div>
      </div>

      <div className="stagger grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat
          label="Today’s sales"
          value={formatPHP(data.todaySalesCentavos)}
          hint={`${data.todayOrderCount} orders`}
          live
        />
        <Stat label="Monthly revenue" value={formatPHP(data.monthlyRevenueCentavos)} hint="Collected payments" />
        <Stat label="Low stock SKUs" value={String(data.lowStockCount)} hint="Needs restock attention" />
        <Stat
          label="Pending debts"
          value={formatPHP(data.pendingDebtCentavos)}
          hint={`${data.pendingDebtors} debtors`}
        />
      </div>

      <Card className="mt-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="admin-section-title">Active deliveries</h2>
            <p className="mt-0.5 text-xs text-muted">Riders currently out</p>
          </div>
          {data.activeDeliveries.length > 0 ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200/70">
              <span className="live-dot" /> {data.activeDeliveries.length} live
            </span>
          ) : null}
        </div>
        <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {data.activeDeliveries.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#d7e5f5] bg-[#f8fbfe] px-4 py-10 text-center sm:col-span-2 xl:col-span-3">
              <Bike className="mx-auto mb-2 h-6 w-6 text-[#9bb0c7]" />
              <p className="text-sm text-muted">No riders out right now.</p>
            </div>
          ) : (
            data.activeDeliveries.map((d) => (
              <div key={d.id} className="admin-row flex items-start gap-3 !rounded-xl">
                <span className="mt-1.5 live-dot" />
                <div className="min-w-0">
                  <div className="font-semibold text-[#0a2540]">{d.orderNumber}</div>
                  <div className="truncate text-sm text-muted">
                    {d.riderName ?? 'Unassigned'} · {d.address}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </Card>

      <Card className="mt-4 w-full">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="grid h-10 w-10 place-items-center rounded-xl bg-[#e8f6ef] text-emerald-800">
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <h2 className="admin-section-title">AI sales prediction</h2>
              <p className="text-xs text-muted">
                {prediction.data?.label ?? 'Powered by Google Gemini'} · daily / weekly / monthly
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {prediction.data ? (
              <Badge tone={confidenceTone(prediction.data.confidence)}>
                {prediction.data.source === 'gemini' ? 'Gemini' : 'Fallback'} ·{' '}
                {prediction.data.confidence}
              </Badge>
            ) : null}
            <Button
              variant="secondary"
              disabled={prediction.isFetching}
              onClick={() => prediction.refetch()}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${prediction.isFetching ? 'animate-spin' : ''}`} />
              Refresh
            </Button>
          </div>
        </div>

        {prediction.isLoading ? (
          <div className="mt-8">
            <Spinner />
          </div>
        ) : prediction.isError ? (
          <p className="mt-4 text-sm text-red-600">Could not load sales prediction.</p>
        ) : prediction.data && ranges ? (
          <>
            <p className="mt-4 max-w-4xl text-sm leading-relaxed text-[#3d536b]">
              {prediction.data.summary}
            </p>

            <div className="mt-5 flex flex-wrap items-end justify-between gap-3">
              <div className="admin-seg">
                {(
                  [
                    { id: 'daily' as const, label: 'Daily' },
                    { id: 'weekly' as const, label: 'Weekly' },
                    { id: 'monthly' as const, label: 'Monthly' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    data-active={horizon === opt.id}
                    className="admin-seg-btn"
                    onClick={() => setHorizon(opt.id)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap gap-3">
                <div className="rounded-xl bg-[#f4f8fc] px-3 py-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-muted">
                    Trailing avg / day
                  </div>
                  <div className="font-display text-xl font-semibold text-[#0a2540]">
                    {formatPHP(prediction.data.trailingAverageCentavos)}
                  </div>
                </div>
                <div className="rounded-xl bg-[#f4f8fc] px-3 py-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-muted">
                    {horizon === 'daily'
                      ? 'Next 14 days'
                      : horizon === 'weekly'
                        ? 'Next 8 weeks'
                        : 'Next 6 months'}
                  </div>
                  <div className="font-display text-xl font-semibold text-[#0a2540]">
                    {formatPHP(activeRange?.totalCentavos ?? 0)}
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-5 h-[320px] w-full sm:h-[380px]">
              <ResponsiveContainer width="100%" height="100%">
                {horizon === 'daily' ? (
                  <AreaChart data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                    <defs>
                      <linearGradient id="predFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#0d3d82" stopOpacity={0.35} />
                        <stop offset="100%" stopColor="#0d3d82" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e4eef8" />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#7a90a8' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#7a90a8' }} tickFormatter={pesosTick} width={52} />
                    <Tooltip
                      formatter={(v: number) => [`₱${Number(v).toFixed(2)}`, 'Predicted']}
                      contentStyle={{
                        borderRadius: 12,
                        borderColor: '#e4eef8',
                        fontSize: 12,
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="pesos"
                      stroke="#0d3d82"
                      strokeWidth={2.5}
                      fill="url(#predFill)"
                      animationDuration={700}
                    />
                  </AreaChart>
                ) : (
                  <BarChart data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e4eef8" />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#7a90a8' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#7a90a8' }} tickFormatter={pesosTick} width={52} />
                    <Tooltip
                      formatter={(v: number) => [`₱${Number(v).toFixed(2)}`, 'Predicted']}
                      contentStyle={{
                        borderRadius: 12,
                        borderColor: '#e4eef8',
                        fontSize: 12,
                      }}
                    />
                    <Bar dataKey="pesos" fill="#0d3d82" radius={[8, 8, 0, 0]} animationDuration={700} />
                  </BarChart>
                )}
              </ResponsiveContainer>
            </div>

            <div className="mt-5 grid gap-4 lg:grid-cols-2">
              {prediction.data.insights.length > 0 ? (
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">Insights</p>
                  <ul className="mt-2 space-y-1.5 text-sm text-[#3d536b]">
                    {prediction.data.insights.map((tip) => (
                      <li key={tip} className="flex gap-2">
                        <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[#0d3d82]" />
                        <span>{tip}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : (
                <div />
              )}

              {prediction.data.recommendedActions.length > 0 ? (
                <div className="rounded-xl border border-[#e4eef8] bg-[#f8fbfe] px-3 py-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">
                    Recommended actions
                  </p>
                  <ul className="mt-2 space-y-1.5 text-sm text-[#0a2540]">
                    {prediction.data.recommendedActions.map((a) => (
                      <li key={a}>• {a}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>

            {prediction.data.source !== 'gemini' ? (
              <p className="mt-3 text-xs text-muted">
                {prediction.data.summary.includes('Settings') ? (
                  <Link to="/admin/settings" className="font-semibold text-[#0d3d82] hover:underline">
                    Open Settings
                  </Link>
                ) : null}{' '}
                {prediction.data.reason ? `(${prediction.data.reason})` : null}
              </p>
            ) : null}
          </>
        ) : null}
      </Card>
    </div>
  );
}
