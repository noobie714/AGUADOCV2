import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { DebtCustomerView } from '@aguadoc/shared';
import { ApiError, api } from '@/lib/api';
import { Badge, Button, Card, PageHeader, Spinner, Stat } from '@/components/ui';
import { formatDate, formatPHP } from '@/lib/format';
import { useState } from 'react';

type OpenRefund = {
  orderId: string;
  orderNumber: string;
  type: string;
  paymentMode: string;
  paymentStatus: string;
  amountCentavos: number;
  method: string;
  referenceNo: string | null;
  customerName: string | null;
  customerPhone: string | null;
  cancelledAt: string | null;
};

export function AdminPaymentsPage() {
  const qc = useQueryClient();
  const [refundError, setRefundError] = useState('');
  const [refundOk, setRefundOk] = useState('');
  const [page, setPage] = useState(1);

  const payments = useQuery({
    queryKey: ['admin-payments', page],
    queryFn: () =>
      api<{
        payments: Array<{
          id: string;
          amountCentavos: number;
          method: string;
          status: string;
          referenceNo: string | null;
          orderNumber: string | null;
          debtCustomerName: string | null;
          note: string | null;
          createdAt: string;
        }>;
        page: number;
        totalPages: number;
        total: number;
        collectedCentavos: number;
        paidCount: number;
      }>(`/api/payments?page=${page}&pageSize=15`),
  });
  const openRefunds = useQuery({
    queryKey: ['admin-open-refunds'],
    queryFn: () => api<{ items: OpenRefund[] }>('/api/payments/open-refunds'),
  });
  const debtors = useQuery({
    queryKey: ['debt', 'debtors'],
    queryFn: () =>
      api<{ customers: DebtCustomerView[] }>('/api/debt?filter=debtors&pageSize=100'),
  });

  const refund = useMutation({
    mutationFn: (orderId: string) =>
      api<{
        orderNumber: string;
        amountCentavos: number;
        note: string;
      }>(`/api/payments/refund/${orderId}`, { method: 'POST' }),
    onSuccess: (res) => {
      setRefundError('');
      const note = (res.note ?? '').replace(/\s*\(Xendit:[\s\S]*$/i, '').trim();
      setRefundOk(
        `Refunded ${formatPHP(res.amountCentavos)} for ${res.orderNumber}${note ? `. ${note}` : '.'}`,
      );
      void qc.invalidateQueries({ queryKey: ['admin-open-refunds'] });
      void qc.invalidateQueries({ queryKey: ['admin-payments'] });
      void qc.invalidateQueries({ queryKey: ['admin-orders'] });
      void qc.invalidateQueries({ queryKey: ['notifications'] });
    },
    onError: (err) => {
      setRefundOk('');
      const raw = err instanceof ApiError || err instanceof Error ? err.message : 'Refund failed';
      setRefundError(raw.includes('Xendit') ? 'Refund could not be completed. Please try again or refund manually in Xendit.' : raw);
    },
  });

  const collected = payments.data?.collectedCentavos ?? 0;
  const outstanding = debtors.data?.customers.reduce((s, c) => s + c.balanceCentavos, 0) ?? 0;
  const openCount = openRefunds.data?.items.length ?? 0;
  const totalPages = payments.data?.totalPages ?? 1;

  return (
    <div>
      <PageHeader
        eyebrow="Finance"
        title="Payments & billing"
        subtitle="Review payment history, refund cancelled online orders, and track debt balances."
      />

      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Collected (listed)" value={formatPHP(collected)} hint="Paid payments only" />
        <Stat label="Outstanding debt" value={formatPHP(outstanding)} hint="Across active debtors" />
        <Stat
          label="Open refunds"
          value={String(openCount)}
          hint="Cancelled & paid online"
        />
        <Stat
          label="Payments logged"
          value={String(payments.data?.total ?? 0)}
          hint="All payment records"
        />
      </div>

      <Card className="mb-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="admin-section-title">Open online refunds</h2>
            <p className="mt-0.5 text-xs text-muted">
              Cancelled deliveries that were already paid — refund to close the payment.
            </p>
          </div>
          {openCount > 0 ? <Badge tone="warn">{openCount} open</Badge> : null}
        </div>

        {refundError ? (
          <p className="mb-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">
            {refundError}
          </p>
        ) : null}
        {refundOk ? (
          <p className="mb-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-800">
            {refundOk}
          </p>
        ) : null}

        {openRefunds.isLoading ? (
          <Spinner />
        ) : openCount === 0 ? (
          <p className="py-6 text-center text-sm text-muted">No open online refunds.</p>
        ) : (
          <div className="space-y-2">
            {openRefunds.data?.items.map((item) => (
              <div
                key={item.orderId}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-3 text-sm"
              >
                <div>
                  <div className="font-semibold text-[#0a2540]">
                    {item.orderNumber}
                    <span className="ml-2 text-xs font-medium text-amber-800">Refund due</span>
                  </div>
                  <div className="text-muted">
                    {item.customerName || 'Customer'}
                    {item.customerPhone ? ` · ${item.customerPhone}` : ''}
                    {' · '}
                    {item.method}
                    {item.referenceNo ? ` · Ref ${item.referenceNo}` : ''}
                  </div>
                  <div className="text-[11px] text-muted">
                    Cancelled {item.cancelledAt ? formatDate(item.cancelledAt) : '—'}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <div className="font-semibold text-[#0d3d82]">{formatPHP(item.amountCentavos)}</div>
                  <Button
                    disabled={refund.isPending && refund.variables === item.orderId}
                    onClick={() => {
                      if (
                        !window.confirm(
                          `Refund ${formatPHP(item.amountCentavos)} for ${item.orderNumber}?`,
                        )
                      ) {
                        return;
                      }
                      refund.mutate(item.orderId);
                    }}
                  >
                    {refund.isPending && refund.variables === item.orderId ? 'Refunding…' : 'Refund'}
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="admin-section-title">Payment history</h2>
            <p className="mt-0.5 text-xs text-muted">Most recent collections first</p>
          </div>
          {payments.data?.total != null ? (
            <p className="text-xs text-muted">{payments.data.total} entries</p>
          ) : null}
        </div>
        {payments.isLoading ? (
          <Spinner />
        ) : (
          <div className="mt-4 space-y-2">
            {(payments.data?.payments.length ?? 0) === 0 ? (
              <p className="py-8 text-center text-sm text-muted">No payments recorded yet.</p>
            ) : null}
            {payments.data?.payments.map((p) => (
              <div
                key={p.id}
                className="flex justify-between gap-3 rounded-xl border border-[#eef3f9] bg-[#f8fbfe] px-3.5 py-3 text-sm"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2 font-semibold text-[#0a2540]">
                    {p.debtCustomerName ?? p.orderNumber ?? 'Payment'}
                    {p.status === 'refunded' ? <Badge tone="sand">Refunded</Badge> : null}
                  </div>
                  <div className="text-muted">
                    {p.method} · {formatDate(p.createdAt)}
                    {p.referenceNo ? ` · Ref ${p.referenceNo}` : ''}
                  </div>
                  {p.note ? <div className="text-xs text-muted">{p.note}</div> : null}
                </div>
                <div className="font-semibold text-[#0d3d82]">{formatPHP(p.amountCentavos)}</div>
              </div>
            ))}
          </div>
        )}
        {totalPages > 1 || page > 1 ? (
          <div className="mt-4 flex items-center justify-between gap-3 border-t border-[#eef3f9] pt-4">
            <Button
              variant="secondary"
              disabled={page <= 1 || payments.isFetching}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              Previous
            </Button>
            <span className="text-sm text-muted">
              Page {page} / {totalPages}
            </span>
            <Button
              variant="secondary"
              disabled={page >= totalPages || payments.isFetching}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
            </Button>
          </div>
        ) : null}
      </Card>
    </div>
  );
}
