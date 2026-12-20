import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import type { OrderView } from '@aguadoc/shared';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { Badge, Card, Empty, PageHeader, Spinner, Stat, statusTone } from '@/components/ui';
import { formatDate, formatPHP } from '@/lib/format';
import { ArrowRight, Plus, Radio } from 'lucide-react';

export function CustomerHome() {
  const { user } = useAuth();
  const { data, isLoading } = useQuery({
    queryKey: ['my-orders'],
    queryFn: () => api<{ items: OrderView[] }>('/api/orders/mine'),
  });

  if (isLoading) return <Spinner />;
  const orders = data?.items ?? [];
  const active = orders.filter((o) => !['Delivered', 'Cancelled'].includes(o.status));
  const delivered = orders.filter((o) => o.status === 'Delivered');
  const tracking = orders.find((o) => o.status === 'Out for Delivery');

  return (
    <div>
      <PageHeader
        title={`Welcome, ${user?.fullName?.split(' ')[0] ?? 'there'}`}
        subtitle="Track deliveries and manage your AguaDoc account."
        action={
          <Link to="/app/request" className="btn-primary">
            <Plus className="h-4 w-4" /> Request service
          </Link>
        }
      />

      {tracking ? (
        <Link
          to={`/app/track/${tracking.id}`}
          className="group relative mb-7 flex items-center justify-between gap-4 overflow-hidden rounded-3xl bg-[#0d3d82] p-5 text-white shadow-lg transition hover:-translate-y-0.5"
        >
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#0d3d82] via-[#1560b8] to-[#1a8fc7] opacity-95" />
          <div className="relative flex items-center gap-3">
            <div className="grid h-12 w-12 place-items-center rounded-2xl bg-white/15">
              <Radio className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 text-sm text-white/85">
                <span className="live-dot" /> Out for delivery
              </div>
              <div className="font-display text-xl font-semibold">{tracking.orderNumber}</div>
            </div>
          </div>
          <span className="relative inline-flex items-center gap-1.5 rounded-full bg-white/15 px-4 py-2 text-sm font-semibold">
            Live track <ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5" />
          </span>
        </Link>
      ) : null}

      <div className="stagger mb-7 grid gap-4 sm:grid-cols-3">
        <Stat label="Total orders" value={String(orders.length)} />
        <Stat label="Active" value={String(active.length)} live={active.length > 0} />
        <Stat label="Delivered" value={String(delivered.length)} />
      </div>

      <Card>
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-display text-xl font-semibold text-tide-950">Recent activity</h2>
          {orders.length > 0 ? (
            <Link to="/app/orders" className="text-sm font-semibold text-[#0d3d82] hover:underline">
              View all →
            </Link>
          ) : null}
        </div>
        {orders.length === 0 ? (
          <div className="mt-4">
            <Empty
              title="No orders yet"
              body="Place your first refill or new container request from the Request tab."
              action={
                <Link to="/app/request" className="btn-primary">
                  Go to Request
                </Link>
              }
            />
          </div>
        ) : (
          <div className="mt-4 space-y-2">
            {orders.slice(0, 5).map((o) => (
              <div
                key={o.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#f4f8fc] px-3.5 py-3 transition hover:bg-white hover:shadow-sm"
              >
                <div>
                  <div className="font-semibold text-tide-950">{o.orderNumber}</div>
                  <div className="mt-0.5 text-xs text-muted">
                    {formatDate(o.createdAt)} · {formatPHP(o.totalCentavos)}
                    {o.scheduledFor ? ` · Scheduled ${formatDate(o.scheduledFor)}` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone={statusTone(o.status)} pulse={o.status === 'Out for Delivery'}>
                    {o.status}
                  </Badge>
                  {o.status === 'Out for Delivery' ? (
                    <Link to={`/app/track/${o.id}`} className="btn-secondary !px-3 !py-1.5 text-xs">
                      Track
                    </Link>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
