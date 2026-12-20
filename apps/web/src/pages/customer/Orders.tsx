import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { OrderView } from '@aguadoc/shared';
import { ApiError, api } from '@/lib/api';
import { PodImageModal } from '@/components/PodImageModal';
import { Badge, Button, Card, Empty, PageHeader, Spinner, statusTone } from '@/components/ui';
import { formatDate, formatPHP, orderStatusLabel } from '@/lib/format';
import { mediaUrl } from '@/lib/media';

function hasRefillLine(order: OrderView) {
  return order.lines.some((l) => l.kind === 'refill');
}

function canCustomerCancelDelivery(order: OrderView) {
  return (
    order.type === 'delivery' &&
    !hasRefillLine(order) &&
    !['Delivered', 'Cancelled', 'Out for Delivery'].includes(order.status)
  );
}

function ReceiptActions({ order }: { order: OrderView }) {
  const open = useMutation({
    mutationFn: () =>
      api<{ viewUrl: string; receiptToken: string }>(`/api/orders/${order.id}/receipt`),
    onSuccess: (res) => {
      window.open(`/receipt/${res.receiptToken}`, '_blank', 'noopener,noreferrer');
    },
  });

  if (order.status !== 'Delivered') return null;
  return (
    <div className="mt-3">
      <Button variant="secondary" onClick={() => open.mutate()} disabled={open.isPending}>
        {open.isPending ? 'Opening…' : 'View e-receipt'}
      </Button>
    </div>
  );
}

const DELIVERY_STEPS = ['Pending', 'Assigned', 'Accepted', 'Out for Delivery', 'Delivered'];
const WALKIN_STEPS = [
  { status: 'Pending', label: 'Queued' },
  { status: 'Processing', label: 'Preparing' },
  { status: 'Ready to Go', label: 'Ready' },
  { status: 'Delivered', label: 'Picked up' },
];

function Stepper({ order }: { order: OrderView }) {
  if (order.status === 'Cancelled') {
    return <Badge tone="danger">Cancelled</Badge>;
  }
  if (order.type === 'walk_in') {
    const idx = Math.max(
      0,
      WALKIN_STEPS.findIndex((s) => s.status === order.status),
    );
    // If somehow Assigned/etc., show as still queued
    const safeIdx = order.status === 'Pending' ? 0 : idx >= 0 ? idx : 0;
    return (
      <div className="mt-3 flex gap-1">
        {WALKIN_STEPS.map((s, i) => (
          <div key={s.status} className="flex-1">
            <div className={`h-1.5 rounded-full ${i <= safeIdx ? 'bg-[#0d3d82]' : 'bg-[#e4eef8]'}`} />
            <div className="mt-1 truncate text-[10px] text-muted">{s.label}</div>
          </div>
        ))}
      </div>
    );
  }
  const idx = Math.max(0, DELIVERY_STEPS.findIndex((s) => s === order.status));
  return (
    <div className="mt-3 flex gap-1">
      {DELIVERY_STEPS.map((s, i) => (
        <div key={s} className="flex-1">
          <div className={`h-1.5 rounded-full ${i <= idx ? 'bg-[#0d3d82]' : 'bg-[#e4eef8]'}`} />
          <div className="mt-1 truncate text-[10px] text-muted">{s}</div>
        </div>
      ))}
    </div>
  );
}

export function CustomerOrdersPage() {
  const [tab, setTab] = useState<'active' | 'completed'>('active');
  const [podPreview, setPodPreview] = useState<{ src: string; alt: string } | null>(null);
  const [cancelError, setCancelError] = useState('');
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ['my-orders'],
    queryFn: () => api<{ items: OrderView[] }>('/api/orders/mine'),
  });

  const cancel = useMutation({
    mutationFn: (id: string) => api(`/api/orders/${id}/cancel`, { method: 'POST' }),
    onSuccess: () => {
      setCancelError('');
      void qc.invalidateQueries({ queryKey: ['my-orders'] });
    },
    onError: (err) => {
      setCancelError(
        err instanceof ApiError || err instanceof Error ? err.message : 'Could not cancel order',
      );
    },
  });

  function requestCancel(order: OrderView) {
    const prepared = Boolean(order.inventoryConsumedAt);
    const ok = window.confirm(
      prepared
        ? `Cancel ${order.orderNumber}? Prepared water gallons and items will be returned to station stock.`
        : `Cancel delivery ${order.orderNumber}?`,
    );
    if (!ok) return;
    cancel.mutate(order.id);
  }

  if (isLoading) return <Spinner />;
  const orders = data?.items ?? [];
  const active = orders.filter((o) => !['Delivered', 'Cancelled'].includes(o.status));
  const done = orders.filter((o) => ['Delivered', 'Cancelled'].includes(o.status));
  const visible = tab === 'active' ? active : done;

  return (
    <div>
      <PageHeader title="My orders" subtitle="Track active jobs and review completed ones." />

      <Card className="!p-0 overflow-hidden">
        <div className="flex border-b border-[#e4eef8] bg-[#f7fafd] p-1.5">
          {(
            [
              { id: 'active' as const, label: 'Active', count: active.length },
              { id: 'completed' as const, label: 'Completed', count: done.length },
            ]
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition ${
                tab === t.id
                  ? 'bg-white text-[#0d3d82] shadow-sm'
                  : 'text-muted hover:text-[#0d3d82]'
              }`}
            >
              {t.label}
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] ${
                  tab === t.id ? 'bg-[#e8f1ff] text-[#0d3d82]' : 'bg-[#e4eef8] text-muted'
                }`}
              >
                {t.count}
              </span>
            </button>
          ))}
        </div>

        <div className="p-4 sm:p-5">
          {cancelError ? (
            <p className="mb-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">
              {cancelError}
            </p>
          ) : null}
          {visible.length === 0 ? (
            <Empty
              title={tab === 'active' ? 'No active orders' : 'No completed orders'}
              body={
                tab === 'active'
                  ? 'When you place a request, it will show up here until delivered.'
                  : 'Delivered and cancelled orders will appear in this tab.'
              }
            />
          ) : (
            <div className="space-y-3">
              {visible.map((o) => (
                <div
                  key={o.id}
                  className="rounded-2xl border border-[#e4eef8] bg-white p-4 transition hover:border-[#c9daf0] hover:shadow-sm"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="font-semibold text-[#0f1c2e]">{o.orderNumber}</div>
                      <div className="text-sm text-muted">
                        {o.type === 'walk_in' ? 'Walk-in pickup' : 'Delivery'} · {formatPHP(o.totalCentavos)} ·{' '}
                        {formatDate(o.createdAt)}
                      </div>
                      {(o.balanceDueCentavos ?? 0) > 0 ? (
                        <div className="mt-1 text-xs font-semibold text-amber-700">
                          Remaining balance: {formatPHP(o.balanceDueCentavos)}
                        </div>
                      ) : null}
                      {o.scheduledFor ? (
                        <div className="mt-1 text-xs font-medium text-[#0d3d82]">
                          Scheduled · {formatDate(o.scheduledFor)}
                        </div>
                      ) : null}
                      <div className="mt-1 text-sm text-[#3d5266]">
                        {o.lines.map((l) => `${l.productName} ×${l.quantity}`).join(', ')}
                      </div>
                    </div>
                    <Badge
                      tone={statusTone(o.status)}
                      pulse={o.status === 'Out for Delivery' || o.status === 'Ready to Go'}
                    >
                      {orderStatusLabel(o.type, o.status)}
                    </Badge>
                  </div>
                  <Stepper order={o} />
                  {o.type === 'walk_in' && o.status === 'Ready to Go' ? (
                    <p className="mt-3 rounded-xl bg-[#eef8f1] px-3 py-2 text-sm text-emerald-800">
                      Your order is ready — please collect it at the station and pay there.
                    </p>
                  ) : null}
                  {o.type === 'delivery' && o.status === 'Delivered' && o.podPhotoUrl ? (
                    <div className="mt-3">
                      <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
                        Proof of delivery
                      </p>
                      <button
                        type="button"
                        className="block w-full overflow-hidden rounded-xl border border-[#e4eef8] text-left transition hover:ring-2 hover:ring-[#1a8fc7]/40"
                        onClick={() =>
                          setPodPreview({
                            src: mediaUrl(o.podPhotoUrl) ?? o.podPhotoUrl!,
                            alt: `POD ${o.orderNumber}`,
                          })
                        }
                      >
                        <img
                          src={mediaUrl(o.podPhotoUrl) ?? o.podPhotoUrl}
                          alt={`POD ${o.orderNumber}`}
                          className="max-h-40 w-full object-cover"
                        />
                      </button>
                      {o.podNote ? <p className="mt-1.5 text-xs text-muted">{o.podNote}</p> : null}
                    </div>
                  ) : null}
                  <ReceiptActions order={o} />
                  <div className="mt-4 flex flex-wrap gap-2">
                    {o.status === 'Out for Delivery' ? (
                      <Link to={`/app/track/${o.id}`} className="btn-primary">
                        Live track
                      </Link>
                    ) : null}
                    {tab === 'active' && canCustomerCancelDelivery(o) ? (
                      <Button
                        variant="secondary"
                        disabled={cancel.isPending && cancel.variables === o.id}
                        onClick={() => requestCancel(o)}
                      >
                        {cancel.isPending && cancel.variables === o.id
                          ? 'Cancelling…'
                          : 'Cancel delivery'}
                      </Button>
                    ) : tab === 'active' && o.type === 'delivery' && hasRefillLine(o) ? (
                      <p className="self-center text-xs text-muted">
                        No cancellation policy: refill orders cannot be cancelled.
                      </p>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </Card>

      {podPreview ? (
        <PodImageModal
          src={podPreview.src}
          alt={podPreview.alt}
          onClose={() => setPodPreview(null)}
        />
      ) : null}
    </div>
  );
}
