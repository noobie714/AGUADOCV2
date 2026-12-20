import { FormEvent, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { PublicUser } from '@aguadoc/shared';
import { ApiError, api } from '@/lib/api';
import { Button, Card, Input, PageHeader, Spinner } from '@/components/ui';
import { Copy, KeyRound } from 'lucide-react';

export function AdminRidersPage() {
  const [q, setQ] = useState('');
  const [form, setForm] = useState({ username: '', fullName: '', phone: '', email: '' });
  const [formError, setFormError] = useState('');
  const [createdCreds, setCreatedCreds] = useState<{ username: string; password: string } | null>(null);
  const qc = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ['riders', q],
    queryFn: () => api<{ riders: PublicUser[] }>(`/api/riders${q ? `?q=${encodeURIComponent(q)}` : ''}`),
  });

  const create = useMutation({
    mutationFn: () =>
      api<{ rider: PublicUser; temporaryPassword: string }>('/api/riders', {
        method: 'POST',
        json: {
          ...form,
          email: form.email.trim() || undefined,
        },
      }),
    onSuccess: (res) => {
      setFormError('');
      setCreatedCreds({ username: res.rider.username, password: res.temporaryPassword });
      qc.invalidateQueries({ queryKey: ['riders'] });
      setForm({ username: '', fullName: '', phone: '', email: '' });
    },
    onError: (err) => {
      setCreatedCreds(null);
      setFormError(err instanceof ApiError || err instanceof Error ? err.message : 'Could not create rider');
    },
  });

  const reset = useMutation({
    mutationFn: (id: string) =>
      api<{ temporaryPassword: string }>(`/api/riders/${id}/reset-password`, { method: 'POST' }),
    onSuccess: (res, id) => {
      const rider = data?.riders.find((r) => r.id === id);
      setCreatedCreds({ username: rider?.username ?? '', password: res.temporaryPassword });
    },
  });

  return (
    <div>
      <PageHeader
        eyebrow="Operations"
        title="Rider management"
        subtitle="Create rider accounts and share temporary passwords securely."
      />

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <h2 className="admin-section-title">Create rider</h2>
          <p className="mt-0.5 text-xs text-muted">Username + temporary password on create</p>
          <form
            className="mt-4 space-y-3"
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              setFormError('');
              create.mutate();
            }}
          >
            <Input
              label="Username *"
              value={form.username}
              onChange={(e) => {
                setFormError('');
                setForm({ ...form, username: e.target.value });
              }}
              required
            />
            <Input
              label="Full name"
              value={form.fullName}
              onChange={(e) => {
                setFormError('');
                setForm({ ...form, fullName: e.target.value });
              }}
              required
            />
            <Input
              label="Phone"
              value={form.phone}
              onChange={(e) => {
                setFormError('');
                setForm({ ...form, phone: e.target.value });
              }}
              required
            />
            <Input
              label="Email (optional)"
              value={form.email}
              onChange={(e) => {
                setFormError('');
                setForm({ ...form, email: e.target.value });
              }}
            />
            {formError ? (
              <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">
                {formError}
              </p>
            ) : null}
            <Button type="submit" disabled={create.isPending}>
              {create.isPending ? 'Creating…' : 'Create rider'}
            </Button>
          </form>
          {createdCreds ? (
            <div className="mt-4 rounded-2xl border border-[#cfe0f2] bg-[#f4f8fc] p-4 text-sm">
              <div className="flex items-center gap-2 font-semibold text-[#0a2540]">
                <KeyRound className="h-4 w-4 text-[#0d3d82]" /> Temporary credentials
              </div>
              <div className="mt-2 space-y-1 text-[#3d536b]">
                <div>
                  Username: <span className="font-semibold text-[#0a2540]">{createdCreds.username}</span>
                </div>
                <div>
                  Password: <span className="font-semibold text-[#0a2540]">{createdCreds.password}</span>
                </div>
              </div>
              <Button
                className="mt-3"
                variant="secondary"
                onClick={() =>
                  void navigator.clipboard.writeText(
                    `username: ${createdCreds.username}\npassword: ${createdCreds.password}`,
                  )
                }
              >
                <Copy className="h-3.5 w-3.5" /> Copy credentials
              </Button>
            </div>
          ) : null}
        </Card>

        <div>
          <div className="admin-toolbar !mb-3">
            <Input label="Search riders" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, username, phone" />
          </div>
          {isLoading ? (
            <Spinner />
          ) : (
            <div className="space-y-2">
              {(data?.riders.length ?? 0) === 0 ? (
                <Card className="py-10 text-center text-sm text-muted">No riders found.</Card>
              ) : null}
              {data?.riders.map((r) => (
                <Card key={r.id} className="flex flex-wrap items-center justify-between gap-3 !py-4">
                  <div className="flex items-center gap-3">
                    <div className="grid h-10 w-10 place-items-center rounded-xl bg-[#eef4ff] text-sm font-bold text-[#0d3d82]">
                      {(r.fullName ?? r.username).slice(0, 1).toUpperCase()}
                    </div>
                    <div>
                      <div className="font-semibold text-[#0a2540]">{r.fullName ?? r.username}</div>
                      <div className="text-sm text-muted">
                        @{r.username} · {r.phone || 'No phone'}
                      </div>
                    </div>
                  </div>
                  <Button variant="secondary" onClick={() => reset.mutate(r.id)} disabled={reset.isPending}>
                    Reset password
                  </Button>
                </Card>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
