import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { homeForRole, useAuth } from '@/lib/auth';
import { api, ApiError } from '@/lib/api';
import { Button, Input, Select } from '@/components/ui';

type Step = 'details' | 'otp';

export function RegisterPage() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const [terms, setTerms] = useState<{ version: string; content: string } | null>(null);
  const [accepted, setAccepted] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState<Step>('details');
  const [otpCode, setOtpCode] = useState('');
  const [otpMeta, setOtpMeta] = useState<{
    phone: string;
    expiresInSec: number;
    smsSent: boolean;
    devCode?: string;
  } | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const [form, setForm] = useState({
    username: '',
    password: '',
    email: '',
    phone: '',
    fullName: '',
    address: '',
    gender: 'prefer_not_to_say',
  });

  useEffect(() => {
    api<{ version: string; content: string }>('/api/terms').then(setTerms).catch(() => null);
  }, []);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = window.setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => window.clearTimeout(t);
  }, [cooldown]);

  async function sendOtp() {
    setBusy(true);
    setError('');
    try {
      const res = await api<{
        ok: boolean;
        phone: string;
        expiresInSec: number;
        smsSent: boolean;
        devCode?: string;
      }>('/api/auth/register/send-otp', {
        method: 'POST',
        json: {
          phone: form.phone,
          username: form.username,
          email: form.email,
        },
      });
      setOtpMeta({
        phone: res.phone,
        expiresInSec: res.expiresInSec,
        smsSent: res.smsSent,
        devCode: res.devCode,
      });
      setOtpCode(res.devCode ?? '');
      setStep('otp');
      setCooldown(45);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not send verification code');
    } finally {
      setBusy(false);
    }
  }

  async function onDetailsSubmit(e: FormEvent) {
    e.preventDefault();
    if (!accepted) {
      setError('Please accept the Terms & Agreement');
      return;
    }
    const username = form.username.trim();
    if (!/^[a-zA-Z0-9_]{3,32}$/.test(username)) {
      setError('Username: letters, numbers, and underscore only (no email)');
      return;
    }
    await sendOtp();
  }

  async function onOtpSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const user = await register({ ...form, otpCode, acceptTerms: true });
      navigate(homeForRole(user.role));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Registration failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-ambient relative min-h-dvh px-4 py-10 sm:px-6">
      <div className="mx-auto grid max-w-5xl gap-6 lg:grid-cols-[1.15fr_0.85fr]">
        <div className="animate-fade-up surface p-7 sm:p-9">
          <div className="mb-7">
            <Link to="/" className="inline-block">
              <img
                src="/aguadoc-logo.png"
                alt="AquaDoc Water Refilling Station"
                className="h-14 w-auto object-contain sm:h-16"
              />
            </Link>
            <h1 className="mt-4 font-display text-2xl font-semibold tracking-tight text-tide-950 sm:text-3xl">
              {step === 'details' ? 'Create your account' : 'Verify your phone'}
            </h1>
            <p className="mt-1 text-sm text-muted">
              {step === 'details'
                ? 'Customer accounts for delivery & walk-in'
                : `Enter the 6-digit code sent to ${otpMeta?.phone ?? form.phone}`}
            </p>
          </div>

          {step === 'details' ? (
            <form className="grid gap-4 sm:grid-cols-2" onSubmit={onDetailsSubmit}>
              <Input
                label="Full name"
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                required
              />
              <Input
                label="Username"
                value={form.username}
                onChange={(e) => setForm({ ...form, username: e.target.value.replace(/[^a-zA-Z0-9_]/g, '') })}
                required
                minLength={3}
                maxLength={32}
                autoComplete="username"
                placeholder="e.g. tyrese4 (not your email)"
              />
              <Input
                label="Email"
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                required
              />
              <Input
                label="Phone (for SMS OTP)"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                required
                placeholder="09XXXXXXXXX"
                inputMode="tel"
              />
              <div className="sm:col-span-2">
                <Input
                  label="Address"
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  required
                />
              </div>
              <Select
                label="Gender"
                value={form.gender}
                onChange={(e) => setForm({ ...form, gender: e.target.value })}
              >
                <option value="male">Male</option>
                <option value="female">Female</option>
                <option value="other">Other</option>
                <option value="prefer_not_to_say">Prefer not to say</option>
              </Select>
              <Input
                label="Password (min 8 characters)"
                type="password"
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                required
                minLength={8}
                autoComplete="new-password"
              />
              <label className="sm:col-span-2 flex items-start gap-3 rounded-2xl border border-tide-100 bg-tide-50/70 p-3.5 text-sm">
                <input
                  type="checkbox"
                  className="mt-1 h-4 w-4 rounded border-tide-300 text-tide-600 focus:ring-tide-300"
                  checked={accepted}
                  onChange={(e) => setAccepted(e.target.checked)}
                />
                <span className="leading-relaxed text-tide-900/80">
                  I accept the AguaDoc Terms & Agreement
                  {terms ? ` (v${terms.version})` : ''}.
                </span>
              </label>
              {error ? (
                <p className="sm:col-span-2 rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">
                  {error}
                </p>
              ) : null}
              <Button className="sm:col-span-2 !py-3" disabled={busy}>
                {busy ? 'Sending code…' : 'Continue — send SMS code'}
              </Button>
            </form>
          ) : (
            <form className="grid max-w-md gap-4" onSubmit={onOtpSubmit}>
              <Input
                label="Verification code"
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                required
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="6-digit code"
                maxLength={6}
              />
              {otpMeta && !otpMeta.smsSent && otpMeta.devCode ? (
                <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                  SMS is not configured. Dev code: <span className="font-semibold">{otpMeta.devCode}</span>
                </p>
              ) : (
                <p className="text-sm text-muted">
                  Code expires in about {Math.round((otpMeta?.expiresInSec ?? 300) / 60)} minutes.
                </p>
              )}
              {error ? (
                <p className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>
              ) : null}
              <Button className="!py-3" disabled={busy || otpCode.length !== 6}>
                {busy ? 'Creating…' : 'Verify & create account'}
              </Button>
              <div className="flex flex-wrap items-center gap-3 text-sm">
                <button
                  type="button"
                  className="font-semibold text-tide-700 underline-offset-4 hover:underline disabled:opacity-50"
                  disabled={busy || cooldown > 0}
                  onClick={() => void sendOtp()}
                >
                  {cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend code'}
                </button>
                <button
                  type="button"
                  className="text-muted underline-offset-4 hover:underline"
                  disabled={busy}
                  onClick={() => {
                    setStep('details');
                    setError('');
                    setOtpCode('');
                  }}
                >
                  Edit details
                </button>
              </div>
            </form>
          )}

          <p className="mt-5 text-sm text-muted">
            Already have an account?{' '}
            <Link to="/login" className="font-semibold text-tide-700 underline-offset-4 hover:underline">
              Sign in
            </Link>
          </p>
        </div>

        <aside className="animate-fade-up-delay surface flex max-h-[70vh] flex-col overflow-hidden p-0 lg:sticky lg:top-24">
          <div className="border-b border-tide-100 bg-gradient-to-r from-tide-700 to-lagoon-600 px-6 py-4 text-white">
            <div className="text-xs font-semibold uppercase tracking-[0.12em] text-white/70">
              Terms
            </div>
            <div className="font-display text-xl font-semibold">
              Agreement {terms ? `v${terms.version}` : ''}
            </div>
          </div>
          <div className="flex-1 overflow-auto px-6 py-5 text-sm leading-relaxed whitespace-pre-wrap text-muted">
            {terms?.content ?? 'Loading terms…'}
          </div>
        </aside>
      </div>
    </div>
  );
}
