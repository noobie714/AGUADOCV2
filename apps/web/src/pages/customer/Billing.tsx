import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Download, Receipt, Search } from 'lucide-react';
import { api } from '@/lib/api';
import { Badge, Card, Empty, Input, PageHeader, Spinner, Stat, statusTone } from '@/components/ui';
import { formatDate, formatPHP } from '@/lib/format';

type Transaction = {
  id: string;
  kind: 'payment' | 'order';
  title: string;
  amountCentavos: number;
  method: string;
  status: string;
  orderId: string | null;
  orderNumber: string | null;
  orderType: string | null;
  receiptToken: string | null;
  receiptNumber: string | null;
  referenceNo: string | null;
  note: string | null;
  createdAt: string;
};

type TxResponse = {
  transactions: Transaction[];
  summary: {
    totalPaidCentavos: number;
    thisMonthCentavos: number;
    paidCount: number;
    pendingCount: number;
  };
};

function methodLabel(method: string) {
  const map: Record<string, string> = {
    xendit: 'Online (Xendit)',
    online: 'Online',
    cod: 'Cash on delivery',
    cash: 'Cash',
    walk_in: 'Station / walk-in',
    gcash: 'GCash',
    maya: 'Maya',
    ledger: 'On account',
    other: 'Other',
  };
  return map[method] ?? method;
}

type Filter = 'all' | 'paid' | 'pending';

export function BillingPage() {
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['my-transactions'],
    queryFn: () => api<TxResponse>('/api/payments/transactions'),
  });

  const visible = useMemo(() => {
    const list = data?.transactions ?? [];
    const needle = q.trim().toLowerCase();
    return list.filter((t) => {
      if (filter === 'paid' && t.status !== 'paid') return false;
      if (filter === 'pending' && t.status !== 'pending') return false;
      if (!needle) return true;
      return (
        t.title.toLowerCase().includes(needle) ||
        (t.orderNumber ?? '').toLowerCase().includes(needle) ||
        (t.receiptNumber ?? '').toLowerCase().includes(needle) ||
        (t.referenceNo ?? '').toLowerCase().includes(needle) ||
        methodLabel(t.method).toLowerCase().includes(needle) ||
        (t.note ?? '').toLowerCase().includes(needle)
      );
    });
  }, [data?.transactions, filter, q]);

  if (isLoading) return <Spinner />;

  const summary = data?.summary ?? {
    totalPaidCentavos: 0,
    thisMonthCentavos: 0,
    paidCount: 0,
    pendingCount: 0,
  };

  return (
    <div>
      <PageHeader
        title="Transaction history"
        subtitle="Payments, settled orders, and e-receipts for your AguaDoc account."
      />

      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Total paid" value={formatPHP(summary.totalPaidCentavos)} hint="All time" />
        <Stat label="This month" value={formatPHP(summary.thisMonthCentavos)} hint="Paid so far" />
        <Stat label="Paid txs" value={String(summary.paidCount)} />
        <Stat label="Pending" value={String(summary.pendingCount)} live={summary.pendingCount > 0} />
      </div>

      <Card className="mb-4 !p-3 sm:!p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex-1">
            <Input
              label="Search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Order #, receipt, method…"
            />
          </div>
          <div className="admin-seg">
            {(
              [
                { id: 'all' as const, label: 'All' },
                { id: 'paid' as const, label: 'Paid' },
                { id: 'pending' as const, label: 'Pending' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                className="admin-seg-btn"
                data-active={filter === opt.id}
                onClick={() => setFilter(opt.id)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </Card>

      {visible.length === 0 ? (
        <Empty
          title={data?.transactions.length ? 'No matching transactions' : 'No transactions yet'}
          body={
            data?.transactions.length
              ? 'Try another search or filter.'
              : 'Payments appear here after online checkout or when COD / walk-in is marked paid.'
          }
          action={
            !data?.transactions.length ? (
              <Link to="/app/request" className="btn-primary">
                Request service
              </Link>
            ) : undefined
          }
        />
      ) : (
        <div className="space-y-3">
          {visible.map((t) => (
            <Card key={t.id} className="!p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-[#0f1c2e]">{t.title}</span>
                    <Badge tone={statusTone(t.status)}>{t.status}</Badge>
                    {t.orderType ? (
                      <Badge tone="sand">{t.orderType === 'walk_in' ? 'Walk-in' : 'Delivery'}</Badge>
                    ) : null}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm text-muted">
                    <span>{methodLabel(t.method)}</span>
                    <span>·</span>
                    <span>{formatDate(t.createdAt)}</span>
                    {t.referenceNo ? (
                      <>
                        <span>·</span>
                        <span>Ref {t.referenceNo}</span>
                      </>
                    ) : null}
                    {t.receiptNumber ? (
                      <>
                        <span>·</span>
                        <span>{t.receiptNumber}</span>
                      </>
                    ) : null}
                  </div>
                  {t.note ? <p className="mt-1 text-xs text-muted">{t.note}</p> : null}
                </div>
                <div className="text-right">
                  <div className="font-display text-xl font-semibold text-[#0a2540]">
                    {formatPHP(t.amountCentavos)}
                  </div>
                  <div className="mt-2 flex flex-wrap justify-end gap-2">
                    {t.receiptToken ? (
                      <Link
                        to={`/receipt/${t.receiptToken}`}
                        target="_blank"
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#eef4ff] px-3 py-1.5 text-xs font-semibold text-[#0d3d82]"
                      >
                        <Receipt className="h-3.5 w-3.5" /> Receipt
                      </Link>
                    ) : null}
                    {t.receiptToken ? (
                      <a
                        href={`/api/receipts/${t.receiptToken}?download=1`}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#f4f8fc] px-3 py-1.5 text-xs font-semibold text-[#3d536b]"
                      >
                        <Download className="h-3.5 w-3.5" /> Download
                      </a>
                    ) : null}
                    {t.orderId ? (
                      <Link
                        to="/app/orders"
                        className="inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold text-muted hover:text-[#0d3d82]"
                      >
                        Orders
                      </Link>
                    ) : null}
                  </div>
                </div>
              </div>
            </Card>
          ))}
          {q || filter !== 'all' ? (
            <p className="flex items-center justify-center gap-1.5 pt-1 text-xs text-muted">
              <Search className="h-3.5 w-3.5" />
              Showing {visible.length} of {data?.transactions.length ?? 0}
            </p>
          ) : null}
        </div>
      )}
    </div>
  );
}
