import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '@/lib/api';
import { Card, PageHeader, Spinner } from '@/components/ui';

export function CheckoutReturnPage() {
  const [params] = useSearchParams();
  const orderId = params.get('orderId');
  const status = params.get('status');
  const [done, setDone] = useState(false);
  const [paid, setPaid] = useState(false);
  const [detail, setDetail] = useState('');

  useEffect(() => {
    let cancelled = false;

    async function run() {
      if (!orderId) {
        setDone(true);
        return;
      }

      if (status === 'demo_success') {
        try {
          await api(`/api/payments/demo-complete/${orderId}`, { method: 'POST' });
          if (!cancelled) {
            setPaid(true);
            setDetail('Demo payment recorded.');
          }
        } catch (err) {
          if (!cancelled) {
            setDetail(err instanceof Error ? err.message : 'Could not record demo payment.');
          }
        } finally {
          if (!cancelled) setDone(true);
        }
        return;
      }

      if (status === 'success') {
        try {
          const res = await api<{
            paid?: boolean;
            alreadyPaid?: boolean;
            status?: string;
          }>(`/api/payments/confirm/${orderId}`, { method: 'POST' });
          if (!cancelled) {
            const ok = Boolean(res.paid || res.alreadyPaid);
            setPaid(ok);
            setDetail(
              ok
                ? 'Payment confirmed. Your order is marked paid.'
                : `Payment is still ${res.status ?? 'pending'}. If you were charged, it will update shortly via webhook.`,
            );
          }
        } catch (err) {
          if (!cancelled) {
            setPaid(false);
            setDetail(
              err instanceof Error
                ? err.message
                : 'Could not confirm payment yet. Check My Orders in a moment.',
            );
          }
        } finally {
          if (!cancelled) setDone(true);
        }
        return;
      }

      if (!cancelled) setDone(true);
    }

    void run();
    return () => {
      cancelled = true;
    };
  }, [orderId, status]);

  if (!done) return <Spinner />;

  const ok = status === 'success' || status === 'demo_success';

  return (
    <div className="page py-16">
      <PageHeader title="AguaDoc checkout" />
      <Card className="mx-auto max-w-lg text-center">
        <h2 className="font-display text-2xl text-tide-900">
          {!ok ? 'Checkout cancelled' : paid ? 'Payment confirmed' : 'Payment submitted'}
        </h2>
        <p className="mt-2 text-sm text-muted">
          {!ok
            ? 'No charge was completed. You can retry from My Orders.'
            : detail ||
              (paid
                ? 'Your billing history and order payment status are updated.'
                : 'We are verifying your payment with Xendit.')}
        </p>
        <Link to="/app/orders" className="btn-primary mt-6 inline-flex">
          Back to orders
        </Link>
      </Card>
    </div>
  );
}
