import { FormEvent, useMemo, useState, type Dispatch, type SetStateAction } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CatalogProduct,
  DebtCustomerView,
  DebtLedgerEntryView,
  DebtLookupMatch,
  DebtUserLookupView,
} from '@aguadoc/shared';
import { pesosToCentavos } from '@aguadoc/shared';
import { api, ApiError } from '@/lib/api';
import { Badge, Button, Card, Input, PageHeader, Select, Spinner, Textarea } from '@/components/ui';
import { formatDate, formatDateOnly, formatPHP } from '@/lib/format';

function isDueOverdue(dueDate: string | null | undefined, balanceCentavos: number) {
  if (!dueDate || balanceCentavos <= 0) return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const due = new Date(`${dueDate.slice(0, 10)}T00:00:00`);
  return due.getTime() < today.getTime();
}
import {
  Banknote,
  ChevronDown,
  ChevronUp,
  FileWarning,
  MessageSquare,
  Plus,
  Printer,
  Trash2,
  UserCheck,
} from 'lucide-react';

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

type SaleLine = { key: string; productId: string; quantity: number };

const emptyForm = {
  name: '',
  phone: '',
  address: '',
  notes: '',
  dueDate: '',
  linkedUserId: null as string | null,
  debtCustomerId: null as string | null,
};

function ProductLinesEditor({
  saleLines,
  onChange,
  products,
  productMap,
}: {
  saleLines: SaleLine[];
  onChange: (next: SaleLine[]) => void;
  products: CatalogProduct[];
  productMap: Map<string, CatalogProduct>;
}) {
  function lineTotal(line: SaleLine) {
    const p = productMap.get(line.productId);
    if (!p) return 0;
    return p.priceCentavos * line.quantity;
  }
  const total = saleLines.reduce((sum, l) => sum + lineTotal(l), 0);

  return (
    <div className="space-y-2">
      {saleLines.map((line, idx) => (
        <div key={line.key} className="flex flex-wrap items-end gap-2">
          <div className="min-w-[180px] flex-1">
            <Select
              label={idx === 0 ? 'Product' : undefined}
              value={line.productId}
              onChange={(e) =>
                onChange(
                  saleLines.map((l) =>
                    l.key === line.key ? { ...l, productId: e.target.value } : l,
                  ),
                )
              }
              required
            >
              <option value="">Select product…</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} · {formatPHP(p.priceCentavos)}
                </option>
              ))}
            </Select>
          </div>
          <div className="w-24">
            <Input
              label={idx === 0 ? 'Qty' : undefined}
              type="number"
              min={1}
              max={500}
              value={line.quantity}
              onChange={(e) =>
                onChange(
                  saleLines.map((l) =>
                    l.key === line.key
                      ? { ...l, quantity: Math.max(1, Number(e.target.value) || 1) }
                      : l,
                  ),
                )
              }
              required
            />
          </div>
          <div className="pb-2 text-sm font-medium text-[#0a2540]">
            {line.productId ? formatPHP(lineTotal(line)) : '—'}
          </div>
          {saleLines.length > 1 ? (
            <button
              type="button"
              className="btn-ghost mb-1 p-2 text-muted"
              onClick={() => onChange(saleLines.filter((l) => l.key !== line.key))}
              aria-label="Remove line"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          ) : null}
        </div>
      ))}
      <Button
        type="button"
        variant="secondary"
        onClick={() =>
          onChange([...saleLines, { key: crypto.randomUUID(), productId: '', quantity: 1 }])
        }
      >
        <Plus className="h-3.5 w-3.5" /> Add product
      </Button>
      <p className="text-sm text-muted">
        Total charge: <span className="font-semibold text-[#0a2540]">{formatPHP(total)}</span>
      </p>
    </div>
  );
}

function applyLookupMatch(
  match: DebtLookupMatch,
  setForm: Dispatch<SetStateAction<typeof emptyForm>>,
  setLookupMsg: (msg: string | null) => void,
) {
  if (match.registeredUser) {
    setForm((prev) => ({
      ...prev,
      name: match.registeredUser!.fullName || match.registeredUser!.username || prev.name,
      phone: match.registeredUser!.phone || prev.phone,
      address: match.registeredUser!.address || prev.address,
      dueDate: match.debtCustomer?.dueDate ?? prev.dueDate,
      linkedUserId: match.registeredUser!.id,
      debtCustomerId: match.debtCustomer?.id ?? null,
    }));
    setLookupMsg(
      match.debtCustomer
        ? `Registered account found — using existing debt ledger (${formatPHP(match.debtCustomer.balanceCentavos)}).`
        : 'Registered account found — debt will be added to this customer account.',
    );
  } else if (match.debtCustomer) {
    setForm((prev) => ({
      ...prev,
      name: match.debtCustomer!.name,
      phone: match.debtCustomer!.phone || prev.phone,
      address: match.debtCustomer!.address || prev.address,
      dueDate: match.debtCustomer!.dueDate ?? prev.dueDate,
      linkedUserId: match.debtCustomer!.linkedUserId,
      debtCustomerId: match.debtCustomer!.id,
    }));
    setLookupMsg('Existing walk-in ledger found.');
  } else {
    setForm((prev) => ({
      ...prev,
      linkedUserId: null,
      debtCustomerId: null,
    }));
    setLookupMsg('No match — will create a walk-in ledger customer.');
  }
}

export function AdminDebtPage() {
  const [filter, setFilter] = useState<'all' | 'debtors' | 'cleared'>('all');
  const [page, setPage] = useState(1);
  const [form, setForm] = useState(emptyForm);
  const [searchQ, setSearchQ] = useState('');
  const [lookup, setLookup] = useState<DebtUserLookupView | null>(null);
  const [lookupMsg, setLookupMsg] = useState<string | null>(null);
  const [selectedMatch, setSelectedMatch] = useState(0);
  const [lines, setLines] = useState<SaleLine[]>([
    { key: crypto.randomUUID(), productId: '', quantity: 1 },
  ]);
  const [historyFor, setHistoryFor] = useState<string | null>(null);
  const [saleFor, setSaleFor] = useState<string | null>(null);
  const [noteFor, setNoteFor] = useState<string | null>(null);
  const [noteForm, setNoteForm] = useState({
    type: 'debit_note' as 'debit_note' | 'credit_note',
    amountPesos: '',
    reason: '',
  });
  const [payFor, setPayFor] = useState<string | null>(null);
  const [payForm, setPayForm] = useState({
    amountPesos: '',
    method: 'cash' as 'cash' | 'gcash' | 'maya' | 'online' | 'other',
    referenceNo: '',
    note: '',
  });

  function payMethodNeedsRef(method: typeof payForm.method) {
    return method === 'online' || method === 'gcash' || method === 'maya';
  }
  const [cardLines, setCardLines] = useState<SaleLine[]>([
    { key: crypto.randomUUID(), productId: '', quantity: 1 },
  ]);
  const qc = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ['debt', filter, page],
    queryFn: () => {
      const params = new URLSearchParams({
        filter,
        page: String(page),
        pageSize: '10',
      });
      return api<{
        customers: DebtCustomerView[];
        page: number;
        pageSize: number;
        total: number;
        totalPages: number;
      }>(`/api/debt?${params}`);
    },
  });

  const products = useQuery({
    queryKey: ['catalog-products'],
    queryFn: () => api<{ products: CatalogProduct[] }>('/api/catalog/products'),
  });

  const history = useQuery({
    queryKey: ['debt-history', historyFor],
    queryFn: () => api<{ entries: DebtLedgerEntryView[] }>(`/api/debt/${historyFor}/history`),
    enabled: Boolean(historyFor),
  });

  const checkAccount = useMutation({
    mutationFn: (q: string) =>
      api<DebtUserLookupView>(`/api/debt/lookup?q=${encodeURIComponent(q)}`),
    onSuccess: (res) => {
      setLookup(res);
      setSelectedMatch(0);
      if (res.matches.length === 0) {
        if (res.queryType === 'name') {
          setForm((prev) => ({
            ...prev,
            name: res.query,
            linkedUserId: null,
            debtCustomerId: null,
          }));
        } else {
          setForm((prev) => ({
            ...prev,
            phone: res.query,
            linkedUserId: null,
            debtCustomerId: null,
          }));
        }
        setLookupMsg(
          res.queryType === 'phone'
            ? 'No registered account — will create a walk-in ledger customer.'
            : 'No account found for that name — will create a walk-in ledger customer.',
        );
        return;
      }
      applyLookupMatch(res.matches[0], setForm, setLookupMsg);
    },
  });

  const creditSale = useMutation({
    mutationFn: (payload: {
      debtCustomerId?: string | null;
      name?: string;
      phone?: string | null;
      address?: string | null;
      notes?: string | null;
      dueDate?: string | null;
      linkedUserId?: string | null;
      lines: Array<{ productId: string; quantity: number }>;
    }) => api('/api/debt/credit-sale', { method: 'POST', json: payload }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['debt'] });
      qc.invalidateQueries({ queryKey: ['debt-history'] });
      setForm(emptyForm);
      setSearchQ('');
      setLookup(null);
      setLookupMsg(null);
      setSelectedMatch(0);
      setLines([{ key: crypto.randomUUID(), productId: '', quantity: 1 }]);
      setSaleFor(null);
      setCardLines([{ key: crypto.randomUUID(), productId: '', quantity: 1 }]);
    },
  });

  const updateDueDate = useMutation({
    mutationFn: ({ id, dueDate }: { id: string; dueDate: string | null }) =>
      api(`/api/debt/${id}`, {
        method: 'PATCH',
        json: { dueDate },
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['debt'] });
    },
  });

  const sendDueReminders = useMutation({
    mutationFn: () =>
      api<{ sent: number; skipped: number; failed: number; checked: number; today: string }>(
        '/api/debt/send-due-reminders',
        { method: 'POST' },
      ),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['debt'] });
      void qc.invalidateQueries({ queryKey: ['notifications'] });
    },
  });

  const debtNote = useMutation({
    mutationFn: (payload: {
      id: string;
      type: 'debit_note' | 'credit_note';
      amountCentavos: number;
      reason: string;
    }) =>
      api(`/api/debt/${payload.id}/note`, {
        method: 'POST',
        json: {
          type: payload.type,
          amountCentavos: payload.amountCentavos,
          reason: payload.reason,
        },
      }),
    onSuccess: (_data, vars) => {
      qc.invalidateQueries({ queryKey: ['debt'] });
      qc.invalidateQueries({ queryKey: ['debt-history', vars.id] });
      setNoteForm({ type: 'debit_note', amountPesos: '', reason: '' });
      setNoteFor(null);
      setHistoryFor(vars.id);
    },
  });

  const recordPayment = useMutation({
    mutationFn: (payload: {
      id: string;
      amountCentavos: number;
      method: 'cash' | 'gcash' | 'maya' | 'online' | 'other';
      referenceNo?: string | null;
      note?: string | null;
    }) =>
      api('/api/payments/record', {
        method: 'POST',
        json: {
          debtCustomerId: payload.id,
          amountCentavos: payload.amountCentavos,
          method: payload.method,
          referenceNo: payload.referenceNo || null,
          note: payload.note || null,
        },
      }),
    onSuccess: (_data, vars) => {
      qc.invalidateQueries({ queryKey: ['debt'] });
      qc.invalidateQueries({ queryKey: ['debt-history', vars.id] });
      qc.invalidateQueries({ queryKey: ['admin-payments'] });
      setPayForm({ amountPesos: '', method: 'cash', referenceNo: '', note: '' });
      setPayFor(null);
      setHistoryFor(vars.id);
    },
  });

  const productMap = useMemo(() => {
    const map = new Map<string, CatalogProduct>();
    for (const p of products.data?.products ?? []) map.set(p.id, p);
    return map;
  }, [products.data?.products]);

  function formTotal(saleLines: SaleLine[]) {
    return saleLines.reduce((sum, l) => {
      const p = productMap.get(l.productId);
      return sum + (p ? p.priceCentavos * l.quantity : 0);
    }, 0);
  }

  function submitNewSale(e: FormEvent) {
    e.preventDefault();
    const valid = lines.filter((l) => l.productId && l.quantity > 0);
    if (!valid.length) return;
    creditSale.mutate({
      debtCustomerId: form.debtCustomerId,
      name: form.name || undefined,
      phone: form.phone || null,
      address: form.address || null,
      notes: form.notes || null,
      dueDate: form.dueDate.trim() || null,
      linkedUserId: form.linkedUserId,
      lines: valid.map((l) => ({ productId: l.productId, quantity: l.quantity })),
    });
  }

  function submitCardSale(customerId: string) {
    const valid = cardLines.filter((l) => l.productId && l.quantity > 0);
    if (!valid.length) return;
    creditSale.mutate({
      debtCustomerId: customerId,
      lines: valid.map((l) => ({ productId: l.productId, quantity: l.quantity })),
    });
  }

  async function printAgreement(c: DebtCustomerView) {
    const res = await api<{ content: string }>(
      `/api/terms/credit-agreement?name=${encodeURIComponent(c.name)}&address=${encodeURIComponent(c.address ?? '')}&balance=${encodeURIComponent(formatPHP(c.balanceCentavos))}`,
    );
    const w = window.open('', '_blank');
    if (!w) return;
    w.document.write(`<pre style="font-family:serif;padding:24px;white-space:pre-wrap">${res.content}</pre>`);
    w.document.close();
    w.print();
  }

  return (
    <div>
      <PageHeader
        eyebrow="Finance"
        title="Debt management"
        subtitle="Check registered accounts, record product credit sales, and track debt history."
        action={
          <Button
            variant="secondary"
            disabled={sendDueReminders.isPending}
            onClick={() => {
              if (
                !window.confirm(
                  'Send SMS reminders now for debtors whose due date is today or overdue?',
                )
              ) {
                return;
              }
              sendDueReminders.mutate();
            }}
          >
            {sendDueReminders.isPending ? 'Sending…' : 'Send due-date SMS'}
          </Button>
        }
      />

      {sendDueReminders.isSuccess ? (
        <p className="mb-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
          Due SMS · checked {sendDueReminders.data.checked}, sent {sendDueReminders.data.sent}
          {sendDueReminders.data.failed
            ? `, failed ${sendDueReminders.data.failed}`
            : ''}{' '}
          (Manila {sendDueReminders.data.today})
        </p>
      ) : null}
      {sendDueReminders.isError ? (
        <p className="mb-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
          {sendDueReminders.error instanceof ApiError
            ? sendDueReminders.error.message
            : 'Could not send due-date reminders'}
        </p>
      ) : null}

      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="admin-seg">
          {(['all', 'debtors', 'cleared'] as const).map((f) => (
            <button
              key={f}
              type="button"
              data-active={filter === f}
              className="admin-seg-btn capitalize"
              onClick={() => {
                setFilter(f);
                setPage(1);
              }}
            >
              {f}
            </button>
          ))}
        </div>
        <p className="text-sm text-muted">
          {data?.total ?? 0} customer{(data?.total ?? 0) === 1 ? '' : 's'} · page {page}
        </p>
      </div>

      <div className="grid gap-4 lg:grid-cols-[0.95fr_1.05fr]">
        <Card>
          <h2 className="admin-section-title">Walk-in credit sale</h2>
          <p className="mt-0.5 text-xs text-muted">
            Search by phone or customer name. Registered customers are linked to their app account.
          </p>
          <form className="mt-4 space-y-3" onSubmit={submitNewSale}>
            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-[180px] flex-1">
                <Input
                  label="Phone or customer name"
                  value={searchQ}
                  onChange={(e) => {
                    setSearchQ(e.target.value);
                    setLookup(null);
                    setLookupMsg(null);
                  }}
                  placeholder="09xxxxxxxxx or Juan Dela Cruz"
                />
              </div>
              <Button
                type="button"
                variant="secondary"
                disabled={checkAccount.isPending || searchQ.trim().length < 2}
                onClick={() => checkAccount.mutate(searchQ.trim())}
              >
                <UserCheck className="h-3.5 w-3.5" />
                {checkAccount.isPending ? 'Checking…' : 'Check account'}
              </Button>
            </div>

            {lookup && lookup.matches.length > 1 ? (
              <Select
                label="Select match"
                value={String(selectedMatch)}
                onChange={(e) => {
                  const idx = Number(e.target.value);
                  setSelectedMatch(idx);
                  const match = lookup.matches[idx];
                  if (match) applyLookupMatch(match, setForm, setLookupMsg);
                }}
              >
                {lookup.matches.map((m, i) => (
                  <option key={`${m.registeredUser?.id ?? m.debtCustomer?.id ?? i}-${i}`} value={i}>
                    {m.label}
                  </option>
                ))}
              </Select>
            ) : null}

            {lookupMsg ? (
              <p
                className={`rounded-xl px-3 py-2 text-sm ${
                  lookup?.matches[selectedMatch]?.registeredUser || lookup?.registeredUser
                    ? 'bg-[#eef8f1] text-emerald-800'
                    : 'bg-[#f4f8fc] text-[#3d536b]'
                }`}
              >
                {lookupMsg}
                {(lookup?.matches[selectedMatch]?.registeredUser || lookup?.registeredUser) && (
                  <span className="mt-1 block text-xs">
                    {(lookup.matches[selectedMatch]?.registeredUser || lookup.registeredUser)!.email}{' '}
                    · @
                    {(lookup.matches[selectedMatch]?.registeredUser || lookup.registeredUser)!.username}
                  </span>
                )}
              </p>
            ) : null}

            <Input
              label="Name"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              required={!form.linkedUserId && !form.debtCustomerId}
              readOnly={Boolean(
                lookup?.matches[selectedMatch]?.registeredUser || lookup?.registeredUser,
              )}
            />
            <Input
              label="Phone"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              placeholder="09xxxxxxxxx"
            />
            <Input
              label="Address"
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
            />
            <Input
              label="Due date"
              type="date"
              value={form.dueDate}
              onChange={(e) => setForm({ ...form, dueDate: e.target.value })}
            />
            <Textarea
              label="Notes"
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
            />

            <div>
              <p className="label mb-1">Products on credit</p>
              {products.isLoading ? (
                <Spinner />
              ) : (
                <ProductLinesEditor
                  saleLines={lines}
                  onChange={setLines}
                  products={products.data?.products ?? []}
                  productMap={productMap}
                />
              )}
            </div>

            <Button type="submit" disabled={creditSale.isPending || formTotal(lines) <= 0}>
              {creditSale.isPending ? 'Saving…' : 'Add to debt'}
            </Button>
            {creditSale.isError ? (
              <p className="text-sm text-red-600">
                {creditSale.error instanceof ApiError
                  ? creditSale.error.message
                  : 'Could not save credit sale'}
              </p>
            ) : null}
          </form>
        </Card>

        <div className="space-y-3">
          {isLoading ? (
            <Spinner />
          ) : (data?.customers.length ?? 0) === 0 ? (
            <Card className="py-12 text-center text-sm text-muted">No customers in this filter.</Card>
          ) : (
            data?.customers.map((c) => (
              <Card key={c.id}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="font-semibold text-[#0a2540]">{c.name}</div>
                    <div className="mt-0.5 text-sm text-muted">
                      {c.phone || 'No phone'} · {c.address || 'No address'}
                    </div>
                    {c.linkedUserId ? (
                      <div className="mt-1 text-xs font-medium text-emerald-700">
                        Linked account{c.linkedUserName ? `: ${c.linkedUserName}` : ''}
                      </div>
                    ) : (
                      <div className="mt-1 text-xs text-muted">Walk-in ledger only</div>
                    )}
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      {c.dueDate ? (
                        <Badge tone={isDueOverdue(c.dueDate, c.balanceCentavos) ? 'danger' : 'tide'}>
                          {isDueOverdue(c.dueDate, c.balanceCentavos) ? 'Overdue' : 'Due'}{' '}
                          {formatDateOnly(c.dueDate)}
                        </Badge>
                      ) : c.balanceCentavos > 0 ? (
                        <span className="text-xs text-muted">No due date set</span>
                      ) : null}
                    </div>
                    <div className="mt-2 flex flex-wrap items-end gap-2">
                      <div className="w-40">
                        <Input
                          label="Due date"
                          type="date"
                          value={c.dueDate ?? ''}
                          onChange={(e) => {
                            const next = e.target.value || null;
                            updateDueDate.mutate({ id: c.id, dueDate: next });
                          }}
                        />
                      </div>
                      {c.dueDate ? (
                        <Button
                          variant="ghost"
                          disabled={updateDueDate.isPending}
                          onClick={() => updateDueDate.mutate({ id: c.id, dueDate: null })}
                        >
                          Clear due
                        </Button>
                      ) : null}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-[11px] font-semibold uppercase tracking-wide text-muted">
                      {c.balanceCentavos < 0 ? 'Store credit' : 'Balance'}
                    </div>
                    <div
                      className={`font-display text-xl font-semibold ${
                        c.balanceCentavos < 0
                          ? 'text-emerald-700'
                          : c.balanceCentavos > 0
                            ? 'text-[#0a2540]'
                            : 'text-muted'
                      }`}
                    >
                      {c.balanceCentavos < 0
                        ? formatPHP(Math.abs(c.balanceCentavos))
                        : formatPHP(c.balanceCentavos)}
                    </div>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap gap-2">
                  {c.balanceCentavos > 0 ? (
                    <Button
                      onClick={() => {
                        const opening = payFor !== c.id;
                        setPayFor(opening ? c.id : null);
                        setSaleFor(null);
                        setNoteFor(null);
                        setPayForm({
                          amountPesos: opening
                            ? (c.balanceCentavos / 100).toFixed(2)
                            : '',
                          method: 'cash',
                          referenceNo: '',
                          note: '',
                        });
                      }}
                    >
                      <Banknote className="h-3.5 w-3.5" />
                      {payFor === c.id ? 'Hide payment' : 'Record payment'}
                    </Button>
                  ) : null}
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setSaleFor((id) => (id === c.id ? null : c.id));
                      setPayFor(null);
                      setCardLines([{ key: crypto.randomUUID(), productId: '', quantity: 1 }]);
                    }}
                  >
                    {saleFor === c.id ? (
                      <>
                        <ChevronUp className="h-3.5 w-3.5" /> Hide products
                      </>
                    ) : (
                      <>
                        <Plus className="h-3.5 w-3.5" /> Add products
                      </>
                    )}
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setNoteFor((id) => (id === c.id ? null : c.id));
                      setPayFor(null);
                      setNoteForm({ type: 'debit_note', amountPesos: '', reason: '' });
                    }}
                  >
                    <FileWarning className="h-3.5 w-3.5" />
                    {noteFor === c.id ? 'Hide note' : 'Debit / credit note'}
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() => setHistoryFor((id) => (id === c.id ? null : c.id))}
                  >
                    {historyFor === c.id ? (
                      <>
                        <ChevronUp className="h-3.5 w-3.5" /> Hide history
                      </>
                    ) : (
                      <>
                        <ChevronDown className="h-3.5 w-3.5" /> Debt history
                      </>
                    )}
                  </Button>
                  <Button variant="secondary" onClick={() => printAgreement(c)}>
                    <Printer className="h-3.5 w-3.5" /> Print agreement
                  </Button>
                  {c.phone ? (
                    <a
                      className="btn-secondary"
                      href={`/admin/sms?phone=${encodeURIComponent(c.phone)}&name=${encodeURIComponent(c.name)}&balance=${encodeURIComponent(formatPHP(c.balanceCentavos))}${c.dueDate ? `&due=${encodeURIComponent(formatDateOnly(c.dueDate))}` : ''}`}
                    >
                      <MessageSquare className="h-3.5 w-3.5" /> SMS reminder
                    </a>
                  ) : null}
                </div>

                {payFor === c.id ? (
                  <div className="mt-4 space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/50 p-3">
                    <p className="text-sm text-[#3d536b]">
                      Collect payment against this balance ({formatPHP(c.balanceCentavos)}).
                    </p>
                    <Input
                      label="Amount (₱)"
                      type="number"
                      min={0.01}
                      step="0.01"
                      value={payForm.amountPesos}
                      onChange={(e) => setPayForm({ ...payForm, amountPesos: e.target.value })}
                      required
                    />
                    <Select
                      label="Payment method"
                      value={payForm.method}
                      onChange={(e) =>
                        setPayForm({
                          ...payForm,
                          method: e.target.value as typeof payForm.method,
                        })
                      }
                    >
                      <option value="cash">Cash</option>
                      <option value="gcash">GCash</option>
                      <option value="maya">Maya</option>
                      <option value="online">Online</option>
                      <option value="other">Other</option>
                    </Select>
                    {payMethodNeedsRef(payForm.method) ? (
                      <Input
                        label="Reference no."
                        value={payForm.referenceNo}
                        onChange={(e) => setPayForm({ ...payForm, referenceNo: e.target.value })}
                        placeholder="GCash / Maya / bank transfer ref"
                        required
                      />
                    ) : null}
                    <Input
                      label="Note (optional)"
                      value={payForm.note}
                      onChange={(e) => setPayForm({ ...payForm, note: e.target.value })}
                    />
                    <div className="flex flex-wrap gap-2">
                      <Button
                        disabled={
                          recordPayment.isPending ||
                          !(Number(payForm.amountPesos) > 0) ||
                          (payMethodNeedsRef(payForm.method) &&
                            payForm.referenceNo.trim().length < 2)
                        }
                        onClick={() =>
                          recordPayment.mutate({
                            id: c.id,
                            amountCentavos: pesosToCentavos(Number(payForm.amountPesos)),
                            method: payForm.method,
                            referenceNo: payForm.referenceNo.trim() || null,
                            note: payForm.note.trim() || null,
                          })
                        }
                      >
                        {recordPayment.isPending ? 'Recording…' : 'Save payment'}
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={recordPayment.isPending}
                        onClick={() =>
                          setPayForm({
                            ...payForm,
                            amountPesos: (c.balanceCentavos / 100).toFixed(2),
                          })
                        }
                      >
                        Pay full balance
                      </Button>
                    </div>
                    {recordPayment.isError ? (
                      <p className="text-sm text-red-600">
                        {recordPayment.error instanceof ApiError
                          ? recordPayment.error.message
                          : 'Could not record payment'}
                      </p>
                    ) : null}
                  </div>
                ) : null}

                {saleFor === c.id ? (
                  <div className="mt-4 space-y-3 rounded-xl border border-[#e4eef8] bg-[#f8fbfe] p-3">
                    <ProductLinesEditor
                      saleLines={cardLines}
                      onChange={setCardLines}
                      products={products.data?.products ?? []}
                      productMap={productMap}
                    />
                    <Button
                      disabled={creditSale.isPending || formTotal(cardLines) <= 0}
                      onClick={() => submitCardSale(c.id)}
                    >
                      {creditSale.isPending ? 'Saving…' : 'Add products to debt'}
                    </Button>
                  </div>
                ) : null}

                {noteFor === c.id ? (
                  <div className="mt-4 space-y-3 rounded-xl border border-amber-200 bg-amber-50/60 p-3">
                    <p className="text-sm text-[#3d536b]">
                      Use this when a mistake needs correcting. Debit note adds to the balance;
                      credit note reduces it.
                    </p>
                    <Select
                      label="Note type"
                      value={noteForm.type}
                      onChange={(e) =>
                        setNoteForm({
                          ...noteForm,
                          type: e.target.value as 'debit_note' | 'credit_note',
                        })
                      }
                    >
                      <option value="debit_note">Debit note — add to debt</option>
                      <option value="credit_note">Credit note — reduce debt</option>
                    </Select>
                    <Input
                      label="Amount (₱)"
                      type="number"
                      min={0.01}
                      step="0.01"
                      value={noteForm.amountPesos}
                      onChange={(e) => setNoteForm({ ...noteForm, amountPesos: e.target.value })}
                      required
                    />
                    <Textarea
                      label="Reason (mistake details)"
                      value={noteForm.reason}
                      onChange={(e) => setNoteForm({ ...noteForm, reason: e.target.value })}
                      placeholder="e.g. Wrong qty entered earlier — short 2 slim refills"
                      required
                    />
                    <Button
                      disabled={
                        debtNote.isPending ||
                        !noteForm.reason.trim() ||
                        noteForm.reason.trim().length < 3 ||
                        !(Number(noteForm.amountPesos) > 0)
                      }
                      onClick={() =>
                        debtNote.mutate({
                          id: c.id,
                          type: noteForm.type,
                          amountCentavos: pesosToCentavos(Number(noteForm.amountPesos)),
                          reason: noteForm.reason.trim(),
                        })
                      }
                    >
                      {debtNote.isPending
                        ? 'Saving…'
                        : noteForm.type === 'debit_note'
                          ? 'Post debit note'
                          : 'Post credit note'}
                    </Button>
                    {debtNote.isError ? (
                      <p className="text-sm text-red-600">
                        {debtNote.error instanceof ApiError
                          ? debtNote.error.message
                          : 'Could not save note'}
                      </p>
                    ) : null}
                  </div>
                ) : null}

                {historyFor === c.id ? (
                  <div className="mt-4 overflow-x-auto rounded-xl border border-[#e4eef8]">
                    {history.isLoading ? (
                      <div className="p-4">
                        <Spinner />
                      </div>
                    ) : (history.data?.entries.length ?? 0) === 0 ? (
                      <p className="p-4 text-sm text-muted">No debt history yet.</p>
                    ) : (
                      <table className="w-full text-left text-sm">
                        <thead className="bg-[#f4f8fc] text-xs uppercase tracking-wide text-muted">
                          <tr>
                            <th className="px-3 py-2 font-semibold">Date</th>
                            <th className="px-3 py-2 font-semibold">Product</th>
                            <th className="px-3 py-2 font-semibold">Qty</th>
                            <th className="px-3 py-2 font-semibold">Amount</th>
                          </tr>
                        </thead>
                        <tbody>
                          {history.data?.entries.map((e) => (
                            <tr key={e.id} className="border-t border-[#e4eef8]">
                              <td className="px-3 py-2 text-muted">{formatDate(e.createdAt)}</td>
                              <td className="px-3 py-2">
                                <div className="font-medium text-[#0a2540]">
                                  {entryKindLabel(e.kind, e.productName)}
                                </div>
                                {e.note ? (
                                  <div className="text-xs text-muted">{e.note}</div>
                                ) : null}
                              </td>
                              <td className="px-3 py-2">{e.quantity ?? '—'}</td>
                              <td
                                className={`px-3 py-2 font-semibold ${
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
                    )}
                  </div>
                ) : null}
              </Card>
            ))
          )}

          {(data?.totalPages ?? 1) > 1 || page > 1 ? (
            <div className="flex items-center justify-between gap-3 pt-1">
              <Button
                variant="secondary"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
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
          ) : null}
        </div>
      </div>
    </div>
  );
}
