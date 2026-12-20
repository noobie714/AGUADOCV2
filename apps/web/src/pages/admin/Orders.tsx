import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { OrderView, PublicUser, TankView } from '@aguadoc/shared';
import { api } from '@/lib/api';
import { PodImageModal } from '@/components/PodImageModal';
import { Badge, Button, Card, Input, PageHeader, Select, Spinner, statusTone } from '@/components/ui';
import { formatDate, formatPHP, orderStatusLabel } from '@/lib/format';
import { mediaUrl } from '@/lib/media';
import {
  AlertTriangle,
  CalendarClock,
  Camera,
  MapPin,
  Receipt,
  StickyNote,
  Store,
  UserRound,
} from 'lucide-react';

function StockEmptyModal({
  open,
  onClose,
  tank,
}: {
  open: boolean;
  onClose: () => void;
  tank: TankView | null | undefined;
}) {
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  const modal = (
    <div
      className="fixed inset-0 z-[2000] flex items-center justify-center bg-[#0a2540]/55 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="stock-empty-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-[#e4eef8] bg-white p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-3">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-amber-100 text-amber-700">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h2 id="stock-empty-title" className="font-display text-lg font-semibold text-[#0a2540]">
              Cannot process order
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-[#3d5266]">
              The station tank is empty and there are no ready gallons (Slim, Square, or Round). Restock
              inventory before preparing or deducting stock.
            </p>
            {tank ? (
              <p className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                Tank: {tank.currentLiters} L · Ready: Slim {tank.readyGallonsSlim ?? 0} · Square{' '}
                {tank.readyGallonsSquare ?? 0} · Round {tank.readyGallonsRound ?? 0}
              </p>
            ) : null}
          </div>
        </div>
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          <Link to="/admin/inventory" className="btn-primary" onClick={onClose}>
            Open inventory
          </Link>
        </div>
      </div>
    </div>
  );

  return createPortal(modal, document.body);
}

function canAssignRider(order: OrderView) {
  return order.type === 'delivery' && !['Delivered', 'Cancelled'].includes(order.status);
}

function needsOnlineRefund(order: OrderView) {
  return (
    order.status === 'Cancelled' &&
    order.paymentStatus === 'paid' &&
    (order.paymentMode === 'online' ||
      order.paymentMode === 'gcash' ||
      order.paymentMode === 'maya')
  );
}

function ExcessPaymentBlock({
  order,
  onRefund,
  refunding,
}: {
  order: OrderView;
  onRefund: (orderId: string) => void;
  refunding: boolean;
}) {
  const excess = order.excessCentavos ?? 0;
  if (excess <= 0) return null;
  const refunded = Boolean(order.excessRefundedAt);
  return (
    <div className="space-y-1.5 rounded-xl border border-emerald-200 bg-emerald-50/80 px-3 py-2.5">
      <p className="text-xs font-semibold text-emerald-800">
        {refunded ? 'Excess refunded:' : 'Excess (store credit):'} {formatPHP(excess)}
      </p>
      {!refunded ? (
        <Button
          variant="secondary"
          disabled={refunding}
          onClick={() => onRefund(order.id)}
        >
          {refunding ? 'Refunding…' : 'Refund excess'}
        </Button>
      ) : (
        <p className="text-[11px] text-emerald-700/80">
          Refunded {order.excessRefundedAt ? formatDate(order.excessRefundedAt) : ''}
        </p>
      )}
    </div>
  );
}

function AdminReceiptButtons({ orderId }: { orderId: string }) {
  const [msg, setMsg] = useState('');
  const open = useMutation({
    mutationFn: () =>
      api<{ receiptToken: string }>(`/api/orders/${orderId}/receipt`),
    onSuccess: (res) => window.open(`/receipt/${res.receiptToken}`, '_blank', 'noopener,noreferrer'),
    onError: (err) => setMsg(err instanceof Error ? err.message : 'Could not open receipt'),
  });
  return (
    <div className="space-y-1.5">
      <Button variant="secondary" disabled={open.isPending} onClick={() => open.mutate()}>
        <Receipt className="h-3.5 w-3.5" />
        {open.isPending ? 'Opening…' : 'E-receipt'}
      </Button>
      {msg ? <p className="text-xs text-muted">{msg}</p> : null}
    </div>
  );
}

export function AdminOrdersPage() {
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [page, setPage] = useState(1);
  const [selectedRider, setSelectedRider] = useState<Record<string, string>>({});
  const [cashByOrder, setCashByOrder] = useState<Record<string, string>>({});
  const [actionError, setActionError] = useState('');
  const [stockAlertOpen, setStockAlertOpen] = useState(false);
  const [podPreview, setPodPreview] = useState<{ src: string; alt: string } | null>(null);
  const qc = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ['admin-orders', q, status, typeFilter, page],
    queryFn: () => {
      const params = new URLSearchParams({ page: String(page), pageSize: '15' });
      if (q) params.set('q', q);
      if (status) params.set('status', status);
      if (typeFilter) params.set('type', typeFilter);
      return api<{ items: OrderView[]; totalPages: number }>(`/api/orders/admin?${params}`);
    },
  });

  const riders = useQuery({
    queryKey: ['riders'],
    queryFn: () => api<{ riders: PublicUser[] }>('/api/riders'),
  });

  const tankQ = useQuery({
    queryKey: ['inventory-tank'],
    queryFn: () => api<{ tank: TankView }>('/api/inventory/tank'),
    refetchInterval: 15000,
  });
  const canPrepare = tankQ.data
    ? tankQ.data.tank.currentLiters > 0 || tankQ.data.tank.readyGallons > 0
    : true;

  function requireStock(): boolean {
    if (canPrepare) return true;
    setStockAlertOpen(true);
    return false;
  }

  function isStockBlockedError(message: string) {
    return /tank current is 0|no ready gallons|restock inventory|not enough water/i.test(message);
  }

  const assign = useMutation({
    mutationFn: ({ orderId, riderId }: { orderId: string; riderId: string }) =>
      api(`/api/orders/${orderId}/assign`, { method: 'POST', json: { riderId } }),
    onSuccess: (_data, vars) => {
      setActionError('');
      setSelectedRider((prev) => {
        const next = { ...prev };
        delete next[vars.orderId];
        return next;
      });
      qc.invalidateQueries({ queryKey: ['admin-orders'] });
    },
    onError: (err) => {
      setActionError(err instanceof Error ? err.message : 'Could not assign rider');
    },
  });

  const station = useMutation({
    mutationFn: ({
      orderId,
      action,
      cashCollectedCentavos,
    }: {
      orderId: string;
      action: 'prepare' | 'ready' | 'complete';
      cashCollectedCentavos?: number | null;
    }) =>
      api(`/api/orders/${orderId}/station`, {
        method: 'POST',
        json: { action, cashCollectedCentavos },
      }),
    onSuccess: () => {
      setActionError('');
      qc.invalidateQueries({ queryKey: ['admin-orders'] });
      void qc.invalidateQueries({ queryKey: ['debt'] });
      void qc.invalidateQueries({ queryKey: ['inventory-tank'] });
      void qc.invalidateQueries({ queryKey: ['inventory'] });
    },
    onError: (err) => {
      const message = err instanceof Error ? err.message : 'Station action failed';
      if (isStockBlockedError(message)) {
        setStockAlertOpen(true);
        setActionError('');
        return;
      }
      setActionError(message);
    },
  });

  const deductStock = useMutation({
    mutationFn: (orderId: string) =>
      api(`/api/orders/${orderId}/deduct-stock`, { method: 'POST' }),
    onSuccess: () => {
      setActionError('');
      void qc.invalidateQueries({ queryKey: ['admin-orders'] });
      void qc.invalidateQueries({ queryKey: ['inventory-tank'] });
      void qc.invalidateQueries({ queryKey: ['skus'] });
    },
    onError: (err) => {
      const message = err instanceof Error ? err.message : 'Could not deduct stock';
      if (isStockBlockedError(message)) {
        setStockAlertOpen(true);
        setActionError('');
        return;
      }
      setActionError(message);
    },
  });

  const refundExcess = useMutation({
    mutationFn: (orderId: string) =>
      api<{ order: OrderView }>(`/api/orders/${orderId}/refund-excess`, { method: 'POST' }),
    onSuccess: () => {
      setActionError('');
      void qc.invalidateQueries({ queryKey: ['admin-orders'] });
      void qc.invalidateQueries({ queryKey: ['debt'] });
      void qc.invalidateQueries({ queryKey: ['notifications'] });
    },
    onError: (err) => {
      setActionError(err instanceof Error ? err.message : 'Could not refund excess');
    },
  });

  const refundOnline = useMutation({
    mutationFn: (orderId: string) =>
      api<{ orderNumber: string; amountCentavos: number }>(`/api/payments/refund/${orderId}`, {
        method: 'POST',
      }),
    onSuccess: () => {
      setActionError('');
      void qc.invalidateQueries({ queryKey: ['admin-orders'] });
      void qc.invalidateQueries({ queryKey: ['admin-open-refunds'] });
      void qc.invalidateQueries({ queryKey: ['admin-payments'] });
      void qc.invalidateQueries({ queryKey: ['notifications'] });
    },
    onError: (err) => {
      setActionError(err instanceof Error ? err.message : 'Could not refund online payment');
    },
  });

  return (
    <div>
      <PageHeader
        eyebrow="Operations"
        title="Orders & dispatch"
        subtitle="Delivery jobs get riders. Walk-ins stay at the station counter."
      />

      <div className="admin-toolbar grid gap-3 sm:grid-cols-4">
        <Input
          label="Search"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setPage(1);
          }}
          placeholder="Order #, name, phone"
        />
        <Select
          label="Type"
          value={typeFilter}
          onChange={(e) => {
            setTypeFilter(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All types</option>
          <option value="delivery">Delivery</option>
          <option value="walk_in">Walk-in</option>
        </Select>
        <Select
          label="Status"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All statuses</option>
          {[
            'Pending',
            'Assigned',
            'Accepted',
            'Processing',
            'Out for Delivery',
            'Ready to Go',
            'Delivered',
            'Cancelled',
          ].map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </Select>
        <div className="flex items-end">
          <p className="w-full rounded-2xl bg-[#f4f8fc] px-3.5 py-2.5 text-sm text-muted">
            {data?.items.length ?? 0} shown · page {page}
          </p>
        </div>
      </div>

      {isLoading ? (
        <Spinner />
      ) : (
        <div className="space-y-3">
          {(data?.items.length ?? 0) === 0 ? (
            <Card className="py-12 text-center text-sm text-muted">No orders match your filters.</Card>
          ) : null}
          {data?.items.map((o) => (
            <Card key={o.id} className="!p-0 overflow-hidden">
              <div className="grid gap-0 lg:grid-cols-[1.35fr_0.9fr]">
                <div className="space-y-3 p-5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-[#0a2540]">{o.orderNumber}</span>
                    <Badge tone={statusTone(o.status)}>{orderStatusLabel(o.type, o.status)}</Badge>
                    <Badge tone="sand">{o.type === 'walk_in' ? 'Walk-in' : 'Delivery'}</Badge>
                  </div>
                  <div className="text-sm text-muted">
                    {o.customerName} · {o.customerPhone || 'No phone'} · {formatDate(o.createdAt)}
                  </div>
                  {o.type === 'delivery' ? (
                    <div className="flex items-start gap-1.5 text-sm text-[#3d536b]">
                      <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#7a90a8]" />
                      <span>{o.address || 'No address'}</span>
                    </div>
                  ) : (
                    <div className="flex items-start gap-1.5 text-sm text-[#3d536b]">
                      <Store className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#7a90a8]" />
                      <span>Pickup at station · pay on collection</span>
                    </div>
                  )}
                  {o.type === 'delivery' ? (
                    <div className="flex items-start gap-1.5 text-sm text-[#3d536b]">
                      <CalendarClock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#7a90a8]" />
                      <span>
                        {o.scheduledFor ? (
                          <>
                            <span className="font-medium text-[#0a2540]">Deliver on </span>
                            {formatDate(o.scheduledFor)}
                          </>
                        ) : (
                          <span className="text-muted">ASAP · no scheduled time</span>
                        )}
                      </span>
                    </div>
                  ) : null}
                  {o.notes ? (
                    <div className="rounded-xl border border-[#e4eef8] bg-white px-3 py-2.5 text-sm text-[#3d536b]">
                      <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted">
                        <StickyNote className="h-3.5 w-3.5" />
                        Customer notes
                      </div>
                      <p className="whitespace-pre-wrap">{o.notes}</p>
                    </div>
                  ) : null}
                  <div className="font-display text-xl font-semibold text-[#0a2540]">
                    {formatPHP(o.totalCentavos)}
                  </div>
                  <div className="text-xs text-muted">
                    {o.lines.map((l) => `${l.productName} ×${l.quantity}`).join(' · ')}
                  </div>
                </div>
                <div className="flex flex-col justify-center gap-3 border-t border-[#eef3f9] bg-[#f8fbfe] p-5 lg:border-l lg:border-t-0">
                  {o.type === 'walk_in' ? (
                    <>
                      <div className="flex items-center gap-2 text-sm">
                        <Store className="h-4 w-4 text-[#7a90a8]" />
                        <span className="font-semibold text-[#0a2540]">Station counter</span>
                      </div>

                      {o.status === 'Delivered' ? (
                        <div className="space-y-2 text-sm">
                          <p className="font-medium text-emerald-700">Picked up</p>
                          {o.podNote ? <p className="text-muted">{o.podNote}</p> : null}
                          {o.codCollectedCentavos != null ? (
                            <p className="text-xs text-muted">
                              Collected:{' '}
                              <span className="font-semibold text-[#0a2540]">
                                {formatPHP(o.codCollectedCentavos)}
                              </span>
                            </p>
                          ) : null}
                          {(o.balanceDueCentavos ?? 0) > 0 ? (
                            <p className="text-xs font-semibold text-amber-700">
                              Remaining balance (debt): {formatPHP(o.balanceDueCentavos)}
                            </p>
                          ) : null}
                          <ExcessPaymentBlock
                            order={o}
                            onRefund={(id) => refundExcess.mutate(id)}
                            refunding={refundExcess.isPending && refundExcess.variables === o.id}
                          />
                          {o.deliveredAt ? (
                            <p className="text-xs text-muted">{formatDate(o.deliveredAt)}</p>
                          ) : null}
                          <AdminReceiptButtons orderId={o.id} />
                        </div>
                      ) : o.status === 'Cancelled' ? (
                        <div className="space-y-2 text-sm">
                          <p className="text-muted">Cancelled — closed.</p>
                          {needsOnlineRefund(o) ? (
                            <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50/80 px-3 py-2.5">
                              <p className="text-xs font-semibold text-amber-900">
                                Online payment still paid — refund {formatPHP(o.totalCentavos)}
                              </p>
                              <Button
                                disabled={refundOnline.isPending}
                                onClick={() => refundOnline.mutate(o.id)}
                              >
                                {refundOnline.isPending && refundOnline.variables === o.id
                                  ? 'Refunding…'
                                  : 'Refund payment'}
                              </Button>
                            </div>
                          ) : o.paymentStatus === 'refunded' ? (
                            <p className="text-xs font-medium text-emerald-700">Online payment refunded</p>
                          ) : null}
                        </div>
                      ) : (
                        <div className="flex flex-col gap-2">
                          {o.status === 'Pending' ? (
                            <div className="space-y-1.5">
                              <Button
                                disabled={station.isPending}
                                onClick={() => {
                                  if (!requireStock()) return;
                                  station.mutate({ orderId: o.id, action: 'prepare' });
                                }}
                              >
                                Start preparing
                              </Button>
                              <p className="text-[11px] text-muted">
                                Uses ready gallons first, then tank water if needed — plus caps, seals,
                                and containers.
                              </p>
                            </div>
                          ) : null}
                          {['Pending', 'Processing'].includes(o.status) ? (
                            <Button
                              variant={o.status === 'Processing' ? 'primary' : 'secondary'}
                              disabled={station.isPending}
                              onClick={() => {
                                if (!o.inventoryConsumedAt && !requireStock()) return;
                                station.mutate({ orderId: o.id, action: 'ready' });
                              }}
                            >
                              Mark ready for pickup
                            </Button>
                          ) : null}
                          {['Pending', 'Processing', 'Ready to Go'].includes(o.status) ? (
                            <>
                              {o.status === 'Ready to Go' ? (
                                <Input
                                  label="Cash collected (₱)"
                                  value={cashByOrder[o.id] ?? String((o.totalCentavos / 100).toFixed(2))}
                                  onChange={(e) =>
                                    setCashByOrder((prev) => ({ ...prev, [o.id]: e.target.value }))
                                  }
                                />
                              ) : null}
                              <Button
                                variant={o.status === 'Ready to Go' ? 'primary' : 'secondary'}
                                disabled={station.isPending}
                                onClick={() => {
                                  if (!o.inventoryConsumedAt && !requireStock()) return;
                                  const raw = cashByOrder[o.id];
                                  const cash =
                                    raw != null && raw !== ''
                                      ? Math.round(Number(raw) * 100)
                                      : o.totalCentavos;
                                  station.mutate({
                                    orderId: o.id,
                                    action: 'complete',
                                    cashCollectedCentavos: Number.isFinite(cash) ? cash : o.totalCentavos,
                                  });
                                }}
                              >
                                Mark picked up & paid
                              </Button>
                            </>
                          ) : null}
                        </div>
                      )}
                    </>
                  ) : (
                    <>
                      <div className="flex items-center gap-2 text-sm">
                        <UserRound className="h-4 w-4 text-[#7a90a8]" />
                        <span className="text-muted">Rider:</span>
                        <span className="font-semibold text-[#0a2540]">{o.riderName ?? 'Unassigned'}</span>
                      </div>

                      {['Pending', 'Assigned', 'Accepted'].includes(o.status) &&
                      !o.inventoryConsumedAt &&
                      !o.lines.some((l) => l.kind === 'refill') ? (
                        <div className="space-y-1.5">
                          <Button
                            disabled={station.isPending}
                            onClick={() => {
                              if (!requireStock()) return;
                              station.mutate({ orderId: o.id, action: 'prepare' });
                            }}
                          >
                            {station.isPending && station.variables?.orderId === o.id
                              ? 'Preparing…'
                              : 'Prepare order (deduct stock)'}
                          </Button>
                          <p className="text-[11px] text-muted">
                            Uses ready gallons first, then tank water if needed — plus caps, seals, and
                            containers — before the rider leaves.
                          </p>
                        </div>
                      ) : null}

                      {o.lines.some((l) => l.kind === 'refill') &&
                      o.tripLeg === 'to_station' &&
                      !o.inventoryConsumedAt &&
                      !['Delivered', 'Cancelled'].includes(o.status) ? (
                        <div className="space-y-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2.5">
                          <p className="text-xs font-semibold text-amber-950">
                            Rider is heading back to the station — deduct tank stock now.
                          </p>
                          <Button
                            disabled={deductStock.isPending}
                            onClick={() => {
                              if (!requireStock()) return;
                              deductStock.mutate(o.id);
                            }}
                          >
                            {deductStock.isPending && deductStock.variables === o.id
                              ? 'Deducting…'
                              : 'Deduct stock'}
                          </Button>
                          <p className="text-[11px] text-muted">
                            Refills draw from the tank and deduct caps and seals. Ready gallons are not
                            used. The rider cannot start delivery until this is done.
                          </p>
                        </div>
                      ) : null}

                      {o.lines.some((l) => l.kind === 'refill') &&
                      !o.inventoryConsumedAt &&
                      o.tripLeg !== 'to_station' &&
                      !['Delivered', 'Cancelled'].includes(o.status) ? (
                        <p className="rounded-xl border border-[#e4eef8] bg-[#f8fbfe] px-3 py-2 text-xs text-muted">
                          Stock is deducted when the rider is heading back to the station
                          {o.tripLeg === 'deliver' ? ' (delivery already started without a deduction)' : ''}.
                        </p>
                      ) : null}

                      {!['Delivered', 'Cancelled'].includes(o.status) &&
                      o.inventoryConsumedAt ? (
                        <p className="rounded-xl border border-emerald-200 bg-emerald-50/80 px-3 py-2 text-xs font-medium text-emerald-800">
                          Prepared — stock deducted
                          {o.inventoryConsumedAt ? ` · ${formatDate(o.inventoryConsumedAt)}` : ''}
                        </p>
                      ) : null}

                      {o.status === 'Cancelled' ? (
                        <div className="space-y-2 text-sm">
                          <p className="text-muted">Cancelled — closed.</p>
                          {needsOnlineRefund(o) ? (
                            <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50/80 px-3 py-2.5">
                              <p className="text-xs font-semibold text-amber-900">
                                Online payment still paid — refund {formatPHP(o.totalCentavos)}
                              </p>
                              <Button
                                disabled={refundOnline.isPending}
                                onClick={() => refundOnline.mutate(o.id)}
                              >
                                {refundOnline.isPending && refundOnline.variables === o.id
                                  ? 'Refunding…'
                                  : 'Refund payment'}
                              </Button>
                            </div>
                          ) : o.paymentStatus === 'refunded' ? (
                            <p className="text-xs font-medium text-emerald-700">Online payment refunded</p>
                          ) : null}
                        </div>
                      ) : o.status === 'Delivered' ? (
                        <div className="space-y-2">
                          <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.08em] text-muted">
                            <Camera className="h-3.5 w-3.5" />
                            Proof of delivery
                          </div>
                          {o.podPhotoUrl ? (
                            <button
                              type="button"
                              className="block w-full overflow-hidden rounded-xl border border-[#e4eef8] bg-white text-left transition hover:ring-2 hover:ring-[#1a8fc7]/40"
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
                                className="max-h-48 w-full object-cover"
                              />
                            </button>
                          ) : (
                            <p className="rounded-xl border border-dashed border-[#d7e4f2] bg-white px-3 py-4 text-center text-xs text-muted">
                              No photo was uploaded for this delivery.
                            </p>
                          )}
                          {o.podNote ? (
                            <p className="rounded-xl bg-white px-3 py-2 text-sm text-[#3d536b]">{o.podNote}</p>
                          ) : null}
                          {o.codCollectedCentavos != null ? (
                            <p className="text-xs text-muted">
                              COD collected:{' '}
                              <span className="font-semibold text-[#0a2540]">
                                {formatPHP(o.codCollectedCentavos)}
                              </span>
                            </p>
                          ) : null}
                          {(o.balanceDueCentavos ?? 0) > 0 ? (
                            <p className="text-xs font-semibold text-amber-700">
                              Remaining balance (debt): {formatPHP(o.balanceDueCentavos)}
                            </p>
                          ) : null}
                          <ExcessPaymentBlock
                            order={o}
                            onRefund={(id) => refundExcess.mutate(id)}
                            refunding={refundExcess.isPending && refundExcess.variables === o.id}
                          />
                          {o.deliveredAt ? (
                            <p className="text-xs text-muted">Delivered {formatDate(o.deliveredAt)}</p>
                          ) : null}
                          <AdminReceiptButtons orderId={o.id} />
                        </div>
                      ) : canAssignRider(o) ? (
                        <>
                          <Select
                            label="Assign rider"
                            value={selectedRider[o.id] ?? ''}
                            onChange={(e) => {
                              setActionError('');
                              setSelectedRider((prev) => ({ ...prev, [o.id]: e.target.value }));
                            }}
                          >
                            <option value="">Select rider…</option>
                            {riders.data?.riders.map((r) => (
                              <option key={r.id} value={r.id}>
                                {r.fullName ?? r.username}
                              </option>
                            ))}
                          </Select>
                          <Button
                            disabled={!selectedRider[o.id] || assign.isPending}
                            onClick={() => {
                              const riderId = selectedRider[o.id];
                              if (!riderId) return;
                              assign.mutate({ orderId: o.id, riderId });
                            }}
                          >
                            {assign.isPending && assign.variables?.orderId === o.id
                              ? 'Assigning…'
                              : o.riderName
                                ? 'Confirm reassign'
                                : 'Confirm assign'}
                          </Button>
                        </>
                      ) : (
                        <p className="text-sm text-muted">Assignment closed for this order.</p>
                      )}
                    </>
                  )}
                </div>
              </div>
            </Card>
          ))}

          {actionError ? <p className="text-sm text-rose-600">{actionError}</p> : null}

          <div className="flex items-center justify-between gap-3 pt-2">
            <Button variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
              Previous
            </Button>
            <span className="text-sm text-muted">
              Page {page} / {data?.totalPages ?? 1}
            </span>
            <Button
              variant="secondary"
              disabled={page >= (data?.totalPages ?? 1)}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
            </Button>
          </div>
        </div>
      )}

      {podPreview ? (
        <PodImageModal
          src={podPreview.src}
          alt={podPreview.alt}
          onClose={() => setPodPreview(null)}
        />
      ) : null}

      <StockEmptyModal
        open={stockAlertOpen}
        onClose={() => setStockAlertOpen(false)}
        tank={tankQ.data?.tank}
      />
    </div>
  );
}
