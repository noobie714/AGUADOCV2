import { useQuery } from '@tanstack/react-query';
import type { DebtCustomerView, DebtLedgerEntryView } from '@aguadoc/shared';
import { api } from '@/lib/api';
import { Badge, Card, Empty, PageHeader, Spinner, Stat } from '@/components/ui';
import { formatDate, formatDateOnly, formatPHP } from '@/lib/format';

function isDueOverdue(dueDate: string | null | undefined, balanceCentavos: number) {
  if (!dueDate || balanceCentavos <= 0) return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const due = new Date(`${dueDate.slice(0, 10)}T00:00:00`);
  return due.getTime() < today.getTime();
}

type MyDebtResponse = {
  customer: DebtCustomerView | null;
  entries: DebtLedgerEntryView[];
};

function entryKindLabel(kind: DebtLedgerEntryView['kind'], productName: string | null) {
  if (productName) return productName;
  switch (kind) {
    case 'payment':
      return 'Payment';
    case 'debit_note':
      return 'Debit note';
    case 'credit_note':
      return 'Credit note';
    case 'adjustment':
      return 'Adjustment';
    default:
      return 'Charge';
  }
}

function entryIsReduction(kind: DebtLedgerEntryView['kind']) {
  return kind === 'payment' || kind === 'credit_note';
}

export function CustomerDebtPage() {
  const { data, isLoading } = useQuery({
    queryKey: ['my-debt'],
    queryFn: () => api<MyDebtResponse>('/api/debt/mine'),
  });

  if (isLoading) return <Spinner />;

  const customer = data?.customer ?? null;
  const entries = data?.entries ?? [];
  const balance = customer?.balanceCentavos ?? 0;
  const charged = entries
    .filter((e) => !entryIsReduction(e.kind))
    .reduce((s, e) => s + e.amountCentavos, 0);
  const paid = entries
    .filter((e) => e.kind === 'payment')
    .reduce((s, e) => s + e.amountCentavos, 0);

  return (
    <div>
      <PageHeader
        title="My debt"
        subtitle="Outstanding balance and credit history linked to your AguaDoc account."
      />

      {!customer ? (
        <Empty
          title="No debt on file"
          body="When you buy on credit at the station, your balance and history will show up here."
        />
      ) : (
        <>
          <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat
              label={balance < 0 ? 'Store credit' : 'Outstanding balance'}
              value={formatPHP(Math.abs(balance))}
              hint={
                balance > 0
                  ? 'Please settle at the station'
                  : balance < 0
                    ? 'Available for future orders / utang'
                    : 'All clear'
              }
              live={balance !== 0}
            />
            <Stat
              label="Due date"
              value={customer.dueDate ? formatDateOnly(customer.dueDate) : '—'}
              hint={
                !customer.dueDate
                  ? 'No due date set'
                  : isDueOverdue(customer.dueDate, balance)
                    ? 'Past due — please settle soon'
                    : 'Please settle on or before this date'
              }
            />
            <Stat label="Total charged" value={formatPHP(charged)} hint="Credit sales & notes" />
            <Stat label="Total paid" value={formatPHP(paid)} hint="Payments recorded" />
          </div>
          {customer.dueDate && isDueOverdue(customer.dueDate, balance) ? (
            <div className="mb-4">
              <Badge tone="danger">Overdue · {formatDateOnly(customer.dueDate)}</Badge>
            </div>
          ) : null}

          <Card>
            <h2 className="admin-section-title">Debt history</h2>
            <p className="mt-0.5 text-xs text-muted">Products, quantities, payments, and corrections</p>

            {entries.length === 0 ? (
              <p className="mt-6 py-6 text-center text-sm text-muted">No ledger entries yet.</p>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-[#e4eef8] text-xs uppercase tracking-wide text-muted">
                    <tr>
                      <th className="py-2 pr-3 font-semibold">Date</th>
                      <th className="py-2 pr-3 font-semibold">Item</th>
                      <th className="py-2 pr-3 font-semibold">Qty</th>
                      <th className="py-2 text-right font-semibold">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {entries.map((e) => (
                      <tr key={e.id} className="border-b border-[#eef3f9]">
                        <td className="py-3 pr-3 text-muted">{formatDate(e.createdAt)}</td>
                        <td className="py-3 pr-3">
                          <div className="font-medium text-[#0a2540]">
                            {entryKindLabel(e.kind, e.productName)}
                          </div>
                          {e.note ? <div className="text-xs text-muted">{e.note}</div> : null}
                        </td>
                        <td className="py-3 pr-3">{e.quantity ?? '—'}</td>
                        <td
                          className={`py-3 text-right font-semibold ${
                            entryIsReduction(e.kind) ? 'text-emerald-700' : 'text-[#0a2540]'
                          }`}
                        >
                          {entryIsReduction(e.kind) ? '−' : '+'}
                          {formatPHP(e.amountCentavos)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
