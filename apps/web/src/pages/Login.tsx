import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { homeForRole, useAuth } from '@/lib/auth';
import { ApiError } from '@/lib/api';
import { Button, Input } from '@/components/ui';

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const user = await login(identifier, password);
      navigate(homeForRole(user.role));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Login failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-ambient relative flex min-h-dvh items-center justify-center overflow-hidden px-4 py-12">
      <div className="pointer-events-none absolute -left-20 top-10 h-64 w-64 rounded-full bg-tide-300/30 blur-3xl animate-orb" />
      <div className="pointer-events-none absolute -right-16 bottom-10 h-72 w-72 rounded-full bg-lagoon-300/25 blur-3xl animate-orb-delayed" />

      <div className="animate-bounce-in relative w-full max-w-md">
        <div className="mb-8 text-center">
          <Link to="/" className="inline-block">
            <img
              src="/aguadoc-logo.png"
              alt="AquaDoc Water Refilling Station"
              className="mx-auto h-16 w-auto object-contain sm:h-20"
            />
          </Link>
          <p className="mt-4 text-sm text-muted">Sign in to your station account</p>
        </div>

        <div className="surface glow-ring p-7 sm:p-8">
          <form className="space-y-4" onSubmit={onSubmit}>
            <Input
              label="Username or email"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              autoComplete="username"
              required
            />
            <Input
              label="Password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              required
            />
            {error ? (
              <p className="animate-scale-in rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">
                {error}
              </p>
            ) : null}
            <Button className="w-full !py-3" disabled={busy}>
              {busy ? 'Signing in…' : 'Sign in'}
            </Button>
          </form>
        </div>

        <p className="mt-6 text-center text-sm text-muted">
          New customer?{' '}
          <Link to="/register" className="font-semibold text-tide-700 underline-offset-4 hover:underline">
            Create an account
          </Link>
        </p>
      </div>
    </div>
  );
}
