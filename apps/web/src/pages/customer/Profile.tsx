import { useState, type FormEvent } from 'react';
import { useAuth } from '@/lib/auth';
import { api, ApiError } from '@/lib/api';
import { Button, Input, PageHeader, Select } from '@/components/ui';
import { Camera, Lock, Mail, MapPin, Phone, UserRound } from 'lucide-react';

export function ProfilePage() {
  const { user, refreshUser } = useAuth();
  const [tab, setTab] = useState<'profile' | 'security'>('profile');
  const [form, setForm] = useState({
    fullName: user?.fullName ?? '',
    email: user?.email ?? '',
    phone: user?.phone ?? '',
    address: user?.address ?? '',
    gender: user?.gender ?? 'prefer_not_to_say',
  });
  const [pw, setPw] = useState({ currentPassword: '', newPassword: '' });
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const initials =
    (user?.fullName ?? user?.username ?? 'U')
      .split(' ')
      .map((p) => p[0])
      .slice(0, 2)
      .join('')
      .toUpperCase() || 'U';

  async function saveProfile(e: FormEvent) {
    e.preventDefault();
    setError('');
    setMsg('');
    setBusy(true);
    try {
      await api('/api/auth/me', { method: 'PATCH', json: form });
      await refreshUser();
      setMsg('Profile updated');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Update failed');
    } finally {
      setBusy(false);
    }
  }

  async function changePassword(e: FormEvent) {
    e.preventDefault();
    setError('');
    setMsg('');
    setBusy(true);
    try {
      await api('/api/auth/me/password', { method: 'POST', json: pw });
      setPw({ currentPassword: '', newPassword: '' });
      setMsg('Password changed');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Password change failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <PageHeader title="Profile" subtitle="Manage your account details and security." />

      <div className="overflow-hidden rounded-3xl border border-[#e4eef8] bg-white shadow-[0_20px_50px_-36px_rgba(13,61,130,0.35)]">
        {/* Hero band */}
        <div className="relative bg-gradient-to-br from-[#0a2f6b] via-[#0d3d82] to-[#1a8fc7] px-6 py-8 text-white sm:px-8">
          <div className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full bg-white/10 blur-2xl" />
          <div className="relative flex flex-wrap items-center gap-4">
            <div className="relative">
              <div className="grid h-20 w-20 place-items-center rounded-3xl bg-white/15 text-2xl font-bold backdrop-blur">
                {initials}
              </div>
              <span className="absolute -bottom-1 -right-1 grid h-8 w-8 place-items-center rounded-full border-2 border-[#0d3d82] bg-white text-[#0d3d82]">
                <Camera className="h-3.5 w-3.5" />
              </span>
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-2xl font-semibold tracking-tight">
                {user?.fullName ?? user?.username}
              </h2>
              <p className="mt-1 text-sm text-white/80">@{user?.username}</p>
              <div className="mt-3 flex flex-wrap gap-2 text-xs">
                <span className="rounded-full bg-white/15 px-2.5 py-1 backdrop-blur">Customer</span>
                {user?.phone ? (
                  <span className="rounded-full bg-white/15 px-2.5 py-1 backdrop-blur">{user.phone}</span>
                ) : null}
              </div>
            </div>
          </div>
        </div>

        {/* Tabs */}
        <div className="flex gap-1 border-b border-[#e4eef8] bg-[#f7fafd] px-3 pt-3 sm:px-5">
          {(
            [
              { id: 'profile' as const, label: 'Details', icon: <UserRound className="h-4 w-4" /> },
              { id: 'security' as const, label: 'Security', icon: <Lock className="h-4 w-4" /> },
            ]
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setTab(t.id);
                setMsg('');
                setError('');
              }}
              className={`inline-flex items-center gap-2 rounded-t-xl px-4 py-2.5 text-sm font-semibold transition ${
                tab === t.id
                  ? 'bg-white text-[#0d3d82] shadow-[0_-1px_0_white]'
                  : 'text-muted hover:text-[#0d3d82]'
              }`}
            >
              {t.icon}
              {t.label}
            </button>
          ))}
        </div>

        <div className="p-5 sm:p-7">
          {tab === 'profile' ? (
            <form className="mx-auto max-w-2xl space-y-4" onSubmit={saveProfile}>
              <div className="grid gap-4 sm:grid-cols-2">
                <Input
                  label="Full name"
                  value={form.fullName}
                  onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                />
                <Select
                  label="Gender"
                  value={form.gender}
                  onChange={(e) => setForm({ ...form, gender: e.target.value as typeof form.gender })}
                >
                  <option value="male">Male</option>
                  <option value="female">Female</option>
                  <option value="other">Other</option>
                  <option value="prefer_not_to_say">Prefer not to say</option>
                </Select>
              </div>

              <label className="block">
                <span className="label inline-flex items-center gap-1.5">
                  <Mail className="h-3.5 w-3.5" /> Email
                </span>
                <input
                  className="input"
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                />
              </label>

              <label className="block">
                <span className="label inline-flex items-center gap-1.5">
                  <Phone className="h-3.5 w-3.5" /> Phone
                </span>
                <input
                  className="input"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                />
              </label>

              <label className="block">
                <span className="label inline-flex items-center gap-1.5">
                  <MapPin className="h-3.5 w-3.5" /> Address
                </span>
                <input
                  className="input"
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                />
              </label>

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <Button type="submit" disabled={busy}>
                  {busy ? 'Saving…' : 'Save changes'}
                </Button>
                {msg ? <span className="text-sm font-medium text-emerald-700">{msg}</span> : null}
                {error ? <span className="text-sm font-medium text-rose-600">{error}</span> : null}
              </div>
            </form>
          ) : (
            <form className="mx-auto max-w-md space-y-4" onSubmit={changePassword}>
              <p className="text-sm text-muted">
                Choose a strong password of at least 8 characters. You’ll stay signed in after updating.
              </p>
              <Input
                label="Current password"
                type="password"
                value={pw.currentPassword}
                onChange={(e) => setPw({ ...pw, currentPassword: e.target.value })}
                required
              />
              <Input
                label="New password"
                type="password"
                value={pw.newPassword}
                onChange={(e) => setPw({ ...pw, newPassword: e.target.value })}
                minLength={8}
                required
              />
              <div className="flex flex-wrap items-center gap-3 pt-2">
                <Button type="submit" disabled={busy}>
                  {busy ? 'Updating…' : 'Update password'}
                </Button>
                {msg ? <span className="text-sm font-medium text-emerald-700">{msg}</span> : null}
                {error ? <span className="text-sm font-medium text-rose-600">{error}</span> : null}
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
