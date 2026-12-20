import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { PublicUser } from '@aguadoc/shared';
import { ApiError, api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { Badge, Button, Card, Input, PageHeader, Spinner } from '@/components/ui';
import { formatDate } from '@/lib/format';

type RoleFilter = 'all' | 'customer' | 'rider';
type StatusFilter = 'all' | 'active' | 'disabled';

const ROLE_TABS: { id: RoleFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'customer', label: 'Customers' },
  { id: 'rider', label: 'Riders' },
];

function roleLabel(role: PublicUser['role']) {
  if (role === 'admin') return 'Admin';
  if (role === 'staff') return 'Staff';
  if (role === 'rider') return 'Rider';
  return 'Customer';
}

export function AdminAccountsPage() {
  const { user: me } = useAuth();
  const qc = useQueryClient();
  const [q, setQ] = useState('');
  const [role, setRole] = useState<RoleFilter>('all');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [error, setError] = useState('');

  const query = useMemo(() => {
    const params = new URLSearchParams();
    if (q.trim()) params.set('q', q.trim());
    if (role !== 'all') params.set('role', role);
    if (status !== 'all') params.set('status', status);
    const qs = params.toString();
    return qs ? `?${qs}` : '';
  }, [q, role, status]);

  const { data, isLoading } = useQuery({
    queryKey: ['admin-accounts', query],
    queryFn: () => api<{ accounts: PublicUser[] }>(`/api/admin/accounts${query}`),
  });

  const toggle = useMutation({
    mutationFn: ({ id, active }: { id: string; active: boolean }) =>
      api<{ account: PublicUser }>(`/api/admin/accounts/${id}`, {
        method: 'PATCH',
        json: { active },
      }),
    onSuccess: () => {
      setError('');
      void qc.invalidateQueries({ queryKey: ['admin-accounts'] });
      void qc.invalidateQueries({ queryKey: ['riders'] });
    },
    onError: (err) => {
      setError(err instanceof ApiError || err instanceof Error ? err.message : 'Update failed');
    },
  });

  const accounts = data?.accounts ?? [];

  return (
    <div>
      <PageHeader
        eyebrow="System"
        title="Manage accounts"
        subtitle="Enable or disable customer, rider, and staff logins."
      />

      <div className="admin-toolbar mb-4 flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="min-w-0 flex-1">
          <Input
            label="Search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Name, username, email, phone"
          />
        </div>
        <div className="admin-seg">
          {(['all', 'active', 'disabled'] as const).map((s) => (
            <button
              key={s}
              type="button"
              className="admin-seg-btn"
              data-active={status === s}
              onClick={() => setStatus(s)}
            >
              {s === 'all' ? 'All statuses' : s === 'active' ? 'Enabled' : 'Disabled'}
            </button>
          ))}
        </div>
      </div>

      <div className="mb-4 flex flex-wrap gap-2">
        {ROLE_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setRole(tab.id)}
            className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
              role === tab.id
                ? 'bg-[#0d3d82] text-white'
                : 'bg-[#eef4ff] text-[#0d3d82] hover:bg-[#e0ebf8]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {error ? (
        <p className="mb-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">
          {error}
        </p>
      ) : null}

      <Card>
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="admin-section-title">Accounts</h2>
          <p className="text-xs text-muted">{accounts.length} shown</p>
        </div>

        {isLoading ? (
          <Spinner />
        ) : accounts.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted">No accounts match your filters.</p>
        ) : (
          <div className="max-h-[640px] space-y-2 overflow-auto">
            {accounts.map((account) => {
              const isSelf = account.id === me?.id;
              const busy = toggle.isPending && toggle.variables?.id === account.id;
              return (
                <div
                  key={account.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#eef3f9] bg-[#f8fbfe] px-3.5 py-3"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#eef4ff] text-sm font-bold text-[#0d3d82]">
                      {(account.fullName ?? account.username).slice(0, 1).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-[#0a2540]">
                          {account.fullName ?? account.username}
                        </span>
                        <Badge tone="tide">{roleLabel(account.role)}</Badge>
                        <Badge tone={account.active ? 'ok' : 'danger'}>
                          {account.active ? 'Enabled' : 'Disabled'}
                        </Badge>
                        {isSelf ? <Badge tone="sand">You</Badge> : null}
                      </div>
                      <div className="truncate text-sm text-muted">
                        @{account.username} · {account.email}
                        {account.phone ? ` · ${account.phone}` : ''}
                      </div>
                      <div className="text-[11px] text-muted">Joined {formatDate(account.createdAt)}</div>
                    </div>
                  </div>
                  <Button
                    variant={account.active ? 'secondary' : 'primary'}
                    disabled={busy || isSelf}
                    title={isSelf ? 'You cannot disable your own account' : undefined}
                    onClick={() =>
                      toggle.mutate({ id: account.id, active: !account.active })
                    }
                  >
                    {busy ? 'Updating…' : account.active ? 'Disable' : 'Enable'}
                  </Button>
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
}
