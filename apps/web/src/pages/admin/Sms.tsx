import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { api } from '@/lib/api';
import { Badge, Button, Card, PageHeader, Spinner, Textarea } from '@/components/ui';

type SmsRecipient = {
  id: string;
  name: string | null;
  phone: string | null;
  orderNumber: string;
  status: string;
  kind?: 'order' | 'debt';
};

function phoneDigits(phone: string | null | undefined) {
  return (phone ?? '').replace(/\D/g, '');
}

/** Match PH numbers across 09… / 639… / +63… forms via last 10 digits. */
function phonesMatch(a: string | null | undefined, b: string | null | undefined) {
  const da = phoneDigits(a);
  const db = phoneDigits(b);
  if (!da || !db) return false;
  if (da === db) return true;
  const a10 = da.slice(-10);
  const b10 = db.slice(-10);
  return a10.length >= 10 && a10 === b10;
}

const DEBT_SMS_DEFAULT =
  'Hi [Name], gentle reminder from AguaDoc about your outstanding balance of [Balance], due on [DUE]. Salamat!';
const ORDER_SMS_DEFAULT =
  'Hi [Name], gentle reminder from AguaDoc about order [Order] ([Status]).';

export function AdminSmsPage() {
  const [params] = useSearchParams();
  const debtHint = useMemo(() => {
    const name = params.get('name')?.trim() || null;
    const phone = params.get('phone')?.trim() || null;
    const balance = params.get('balance')?.trim() || null;
    const due = params.get('due')?.trim() || null;
    if (!name && !phone) return null;
    return { name, phone, balance, due };
  }, [params]);

  const [template, setTemplate] = useState(() => (debtHint ? DEBT_SMS_DEFAULT : ORDER_SMS_DEFAULT));
  const [selected, setSelected] = useState<string[]>([]);
  const [matchedOnce, setMatchedOnce] = useState(false);

  const status = useQuery({
    queryKey: ['sms-status'],
    queryFn: () => api<{ configured: boolean; senderName: string }>('/api/sms/status'),
  });
  const templatesQuery = useQuery({
    queryKey: ['sms-templates'],
    queryFn: () =>
      api<{ templates: Array<{ id: string; name: string; body: string }> }>('/api/sms/templates'),
  });
  const recipientsQuery = useQuery({
    queryKey: ['sms-recipients'],
    queryFn: () =>
      api<{
        recipients: Array<{
          id: string;
          name: string | null;
          phone: string | null;
          orderNumber: string;
          status: string;
        }>;
      }>('/api/sms/pending-recipients'),
  });

  // Prefer saved Debt reminder template (includes [Balance] + [DUE]) when opened from debt SMS.
  useEffect(() => {
    if (!debtHint || !templatesQuery.data?.templates) return;
    const saved = templatesQuery.data.templates.find((t) => t.name === 'Debt reminder');
    if (
      saved?.body?.trim() &&
      saved.body.includes('[Balance]') &&
      (saved.body.includes('[DUE]') || saved.body.includes('[DueDate]'))
    ) {
      setTemplate(saved.body);
    } else {
      setTemplate(DEBT_SMS_DEFAULT);
    }
  }, [debtHint, templatesQuery.data]);

  const recipients = useMemo((): SmsRecipient[] => {
    const list: SmsRecipient[] = (recipientsQuery.data?.recipients ?? []).map((r) => ({
      ...r,
      kind: 'order' as const,
    }));

    if (debtHint?.phone) {
      const alreadyListed = list.some((r) => phonesMatch(r.phone, debtHint.phone));
      if (!alreadyListed) {
        list.unshift({
          id: `direct:${debtHint.phone}`,
          name: debtHint.name || 'Debt customer',
          phone: debtHint.phone,
          orderNumber: 'Debt ledger',
          status: 'Outstanding',
          kind: 'debt',
        });
      }
    }
    return list;
  }, [recipientsQuery.data?.recipients, debtHint]);

  // Auto-select recipients whose phone matches the debt reminder link.
  useEffect(() => {
    if (matchedOnce || !debtHint?.phone || recipientsQuery.isLoading) return;
    const matches = recipients.filter((r) => phonesMatch(r.phone, debtHint.phone)).map((r) => r.id);
    if (matches.length) {
      setSelected(matches);
      setMatchedOnce(true);
    } else if (debtHint.phone) {
      // Ensure debt direct recipient is selected even if list just injected it
      const directId = `direct:${debtHint.phone}`;
      if (recipients.some((r) => r.id === directId)) {
        setSelected([directId]);
        setMatchedOnce(true);
      }
    }
  }, [debtHint, recipients, recipientsQuery.isLoading, matchedOnce]);

  const send = useMutation({
    mutationFn: () => {
      const orderIds = selected.filter((id) => !id.startsWith('direct:'));
      const directRecipients = selected
        .filter((id) => id.startsWith('direct:'))
        .map((id) => {
          const phone = id.slice('direct:'.length);
          const row = recipients.find((r) => r.id === id);
          return {
            phone,
            name: row?.name ?? debtHint?.name ?? null,
            balance: debtHint?.balance ?? null,
            due: debtHint?.due ?? null,
          };
        })
        .filter((d) => d.phone.length >= 10);

      // Also send matched pending orders that share the debt phone but were selected as order ids
      return api('/api/sms/send', {
        method: 'POST',
        json: {
          recipientIds: orderIds,
          directRecipients: directRecipients.length ? directRecipients : undefined,
          template,
        },
      });
    },
  });

  if (status.isLoading || recipientsQuery.isLoading) return <Spinner />;

  const matchedCount = debtHint?.phone
    ? recipients.filter((r) => phonesMatch(r.phone, debtHint.phone)).length
    : 0;

  return (
    <div>
      <PageHeader
        eyebrow="System"
        title="SMS messaging"
        subtitle="Compose templates and send reminders via Semaphore when configured."
      />

      <Card className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-[#0a2540]">Gateway status</p>
          <p className="mt-0.5 text-sm text-muted">
            {status.data?.senderName ? `Sender: ${status.data.senderName}` : 'No sender name set'}
          </p>
        </div>
        <Badge tone={status.data?.configured ? 'ok' : 'warn'} pulse={status.data?.configured}>
          {status.data?.configured ? 'Configured' : 'Not configured'}
        </Badge>
      </Card>

      {debtHint ? (
        <div className="mb-4 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          Debt reminder for <strong>{debtHint.name || 'customer'}</strong>
          {debtHint.phone ? (
            <>
              {' '}
              · <strong>{debtHint.phone}</strong>
            </>
          ) : null}
          .{' '}
          {matchedCount > 0
            ? `${matchedCount} recipient${matchedCount === 1 ? '' : 's'} auto-selected by phone match.`
            : 'No matching pending orders — debt contact was added to the list.'}
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <h2 className="admin-section-title">Message template</h2>
          <p className="mt-0.5 text-xs text-muted">
            Placeholders: [Name] [Order] [Status] [Address] [Balance] [DUE]
          </p>
          <Textarea className="mt-4" value={template} onChange={(e) => setTemplate(e.target.value)} />
          <Button
            className="mt-4"
            disabled={!selected.length || send.isPending}
            onClick={() => send.mutate()}
          >
            {send.isPending ? 'Sending…' : `Send to ${selected.length || 0}`}
          </Button>
          {send.isSuccess ? (
            <p className="mt-2 text-sm text-emerald-700">
              Sent {(send.data as { sent?: number })?.sent ?? 0} message(s).
            </p>
          ) : null}
          {send.isError ? (
            <p className="mt-2 text-sm text-red-600">
              {(send.error as Error)?.message || 'Could not send SMS'}
            </p>
          ) : null}
        </Card>

        <Card>
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="admin-section-title">Recipients</h2>
              <p className="mt-0.5 text-xs text-muted">
                {debtHint?.phone
                  ? 'Matched debt phone is pre-selected'
                  : 'Active delivery contacts'}
              </p>
            </div>
            <button
              type="button"
              className="text-xs font-semibold text-[#0d3d82] hover:underline"
              onClick={() => setSelected(recipients.map((r) => r.id))}
            >
              Select all
            </button>
          </div>
          <div className="mt-4 max-h-[480px] space-y-2 overflow-auto">
            {recipients.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted">No recipients.</p>
            ) : null}
            {recipients.map((r) => {
              const isMatch = debtHint?.phone ? phonesMatch(r.phone, debtHint.phone) : false;
              return (
                <label
                  key={r.id}
                  className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 text-sm transition ${
                    isMatch
                      ? 'border-emerald-300 bg-emerald-50/80 hover:border-emerald-400'
                      : 'border-[#eef3f9] bg-[#f8fbfe] hover:border-[#cfe0f2]'
                  }`}
                >
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={selected.includes(r.id)}
                    onChange={(e) =>
                      setSelected((prev) =>
                        e.target.checked ? [...prev, r.id] : prev.filter((id) => id !== r.id),
                      )
                    }
                  />
                  <span>
                    <div className="font-semibold text-[#0a2540]">
                      {r.name} · {r.phone}
                      {isMatch ? (
                        <span className="ml-2 text-[11px] font-semibold uppercase tracking-wide text-emerald-700">
                          Matched
                        </span>
                      ) : null}
                      {r.kind === 'debt' ? (
                        <span className="ml-2 text-[11px] font-semibold uppercase tracking-wide text-[#0d3d82]">
                          Debt
                        </span>
                      ) : null}
                    </div>
                    <div className="text-muted">
                      {r.orderNumber} · {r.status.replaceAll('_', ' ')}
                    </div>
                  </span>
                </label>
              );
            })}
          </div>
        </Card>
      </div>
    </div>
  );
}
