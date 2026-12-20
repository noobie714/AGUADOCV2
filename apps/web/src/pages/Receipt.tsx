import { useEffect } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Printer } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { formatDate, formatPHP } from '@/lib/format';
import { Button, Spinner } from '@/components/ui';
import { homeForRole, useAuth } from '@/lib/auth';

type ReceiptPayload = {
  receiptNumber: string;
  receiptToken: string;
  viewUrl: string;
  emailedAt: string | null;
  store: { name: string; address: string };
  order: {
    orderNumber: string;
    type: string;
    paymentMode: string;
    paymentStatus: string;
    customerName: string;
    customerPhone: string | null;
    customerEmail: string | null;
    address: string | null;
    riderName: string | null;
    subtotalCentavos: number;
    deliveryFeeCentavos: number;
    totalCentavos: number;
    codCollectedCentavos: number | null;
    balanceDueCentavos: number;
    excessCentavos?: number;
    excessRefundedAt?: string | null;
    deliveredAt: string | null;
    createdAt: string;
    lines: Array<{
      productName: string;
      quantity: number;
      unitPriceCentavos: number;
      lineTotalCentavos: number;
    }>;
  };
};

export function ReceiptPage() {
  const { token } = useParams<{ token: string }>();
  const [search] = useSearchParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const autoPrint = search.get('print') === '1';
  const returnTo = user ? homeForRole(user.role) : '/';

  const { data, isLoading, error } = useQuery({
    queryKey: ['receipt', token],
    queryFn: () => api<ReceiptPayload>(`/api/receipts/${token}/json`),
    enabled: Boolean(token),
  });

  useEffect(() => {
    if (!autoPrint || !data) return;
    const t = window.setTimeout(() => window.print(), 400);
    return () => window.clearTimeout(t);
  }, [autoPrint, data]);

  function goBack() {
    const canGoBack =
      window.history.length > 1 &&
      Boolean(document.referrer) &&
      (() => {
        try {
          return new URL(document.referrer).origin === window.location.origin;
        } catch {
          return false;
        }
      })();
    if (canGoBack) {
      navigate(-1);
      return;
    }
    navigate(returnTo);
  }

  if (isLoading) return <Spinner />;
  if (error || !data) {
    return (
      <div className="mx-auto max-w-lg px-4 py-16 text-center">
        <h1 className="font-display text-2xl font-semibold text-tide-950">Receipt not found</h1>
        <p className="mt-2 text-sm text-muted">
          {error instanceof ApiError ? error.message : 'This e-receipt link is invalid or expired.'}
        </p>
        <Link to={returnTo} className="btn-primary mt-6 inline-flex">
          Back to dashboard
        </Link>
      </div>
    );
  }

  const when = data.order.deliveredAt || data.order.createdAt;
  const typeLabel = data.order.type === 'walk_in' ? 'Walk-in pickup' : 'Delivery';
  const payLabel =
    data.order.paymentMode === 'online'
      ? 'Online'
      : data.order.paymentMode === 'cod'
        ? 'Cash on delivery'
        : data.order.paymentMode === 'walk_in'
          ? 'Paid at station'
          : data.order.paymentMode;
  const balanceDue = data.order.balanceDueCentavos ?? 0;
  const excess = data.order.excessCentavos ?? 0;
  const excessRefunded = Boolean(data.order.excessRefundedAt);
  const payStatusLabel = balanceDue > 0 ? 'partial' : data.order.paymentStatus;

  return (
    <div className="min-h-dvh bg-[#f4f8fc] px-4 py-8 print:bg-white print:px-0 print:py-0">
      <div className="mx-auto mb-4 flex max-w-3xl flex-wrap gap-2 print:hidden">
        <Button
          onClick={() => {
            window.print();
          }}
        >
          <Printer className="h-4 w-4" /> Print / Save as PDF
        </Button>
        <button type="button" className="btn-ghost inline-flex items-center" onClick={goBack}>
          Back
        </button>
        {autoPrint ? (
          <span className="self-center text-xs text-muted">Opening print dialog…</span>
        ) : null}
      </div>

      <article className="mx-auto max-w-3xl rounded-2xl bg-white p-6 shadow-[0_10px_40px_rgba(13,61,130,0.08)] sm:p-8 print:shadow-none print:rounded-none">
        <header className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-[#0d3d82] pb-4">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-muted">E-Receipt</p>
            <h1 className="font-display text-2xl font-semibold text-tide-950">{data.store.name}</h1>
            <p className="text-sm text-muted">{data.store.address}</p>
          </div>
          <div className="text-right text-sm">
            <p className="font-semibold text-tide-950">{data.receiptNumber}</p>
            <p className="text-muted">{data.order.orderNumber}</p>
            <p className="text-muted">{formatDate(when)}</p>
          </div>
        </header>

        <div className="mt-5 grid gap-4 sm:grid-cols-2 text-sm">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-muted">Billed to</p>
            <p className="mt-1 font-semibold text-tide-950">{data.order.customerName}</p>
            {data.order.customerPhone ? <p className="text-muted">{data.order.customerPhone}</p> : null}
            {data.order.customerEmail ? <p className="text-muted">{data.order.customerEmail}</p> : null}
            <p className="mt-1 text-muted">{data.order.address || 'Station pickup'}</p>
          </div>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-muted">Details</p>
            <p className="mt-1">
              <span className="text-muted">Type:</span> {typeLabel}
            </p>
            <p>
              <span className="text-muted">Payment:</span> {payLabel} · {payStatusLabel}
            </p>
            {data.order.riderName ? (
              <p>
                <span className="text-muted">Rider:</span> {data.order.riderName}
              </p>
            ) : null}
            {data.order.codCollectedCentavos != null ? (
              <p>
                <span className="text-muted">Collected:</span> {formatPHP(data.order.codCollectedCentavos)}
              </p>
            ) : null}
            {balanceDue > 0 ? (
              <p className="font-semibold text-amber-700">
                <span className="text-muted font-normal">Remaining balance (debt):</span>{' '}
                {formatPHP(balanceDue)}
              </p>
            ) : null}
            {excess > 0 ? (
              <p className="font-semibold text-emerald-700">
                <span className="text-muted font-normal">
                  {excessRefunded ? 'Excess refunded:' : 'Excess (store credit):'}
                </span>{' '}
                {formatPHP(excess)}
              </p>
            ) : null}
          </div>
        </div>

        <div className="mt-6 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b-2 border-[#d7e4f2] text-left text-muted">
                <th className="py-2 font-semibold">Item</th>
                <th className="py-2 text-center font-semibold">Qty</th>
                <th className="py-2 text-right font-semibold">Price</th>
                <th className="py-2 text-right font-semibold">Amount</th>
              </tr>
            </thead>
            <tbody>
              {data.order.lines.map((l, i) => (
                <tr key={`${l.productName}-${i}`} className="border-b border-[#e8eef5]">
                  <td className="py-2.5">{l.productName}</td>
                  <td className="py-2.5 text-center">{l.quantity}</td>
                  <td className="py-2.5 text-right">{formatPHP(l.unitPriceCentavos)}</td>
                  <td className="py-2.5 text-right">{formatPHP(l.lineTotalCentavos)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="ml-auto mt-4 max-w-[240px] space-y-1 text-sm">
          <div className="flex justify-between">
            <span className="text-muted">Subtotal</span>
            <span>{formatPHP(data.order.subtotalCentavos)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-muted">Delivery fee</span>
            <span>{formatPHP(data.order.deliveryFeeCentavos)}</span>
          </div>
          <div className="flex justify-between border-t-2 border-[#0d3d82] pt-2 text-base font-bold text-tide-950">
            <span>Total</span>
            <span>{formatPHP(data.order.totalCentavos)}</span>
          </div>
          {data.order.codCollectedCentavos != null ? (
            <div className="flex justify-between pt-1">
              <span className="text-muted">Collected</span>
              <span>{formatPHP(data.order.codCollectedCentavos)}</span>
            </div>
          ) : null}
          {balanceDue > 0 ? (
            <div className="flex justify-between font-bold text-amber-700">
              <span>Remaining balance</span>
              <span>{formatPHP(balanceDue)}</span>
            </div>
          ) : null}
          {excess > 0 ? (
            <div className="flex justify-between font-bold text-emerald-700">
              <span>{excessRefunded ? 'Excess refunded' : 'Excess (store credit)'}</span>
              <span>{formatPHP(excess)}</span>
            </div>
          ) : null}
        </div>

        <p className="mt-8 text-center text-sm text-muted">Thank you for choosing AguaDoc. Salamat!</p>
      </article>
    </div>
  );
}
