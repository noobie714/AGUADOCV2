import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { PublicUser } from '@aguadoc/shared';
import { api, setAccessToken } from './api';

interface AuthState {
  user: PublicUser | null;
  loading: boolean;
  login: (identifier: string, password: string) => Promise<PublicUser>;
  register: (payload: Record<string, unknown>) => Promise<PublicUser>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<PublicUser | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshUser = useCallback(async () => {
    try {
      const data = await api<{ user: PublicUser; accessToken?: string }>('/api/auth/me');
      setUser(data.user);
    } catch {
      try {
        const refreshed = await api<{ user: PublicUser; accessToken: string }>('/api/auth/refresh', {
          method: 'POST',
        });
        setAccessToken(refreshed.accessToken);
        setUser(refreshed.user);
      } catch {
        setAccessToken(null);
        setUser(null);
      }
    }
  }, []);

  useEffect(() => {
    refreshUser().finally(() => setLoading(false));
  }, [refreshUser]);

  const login = useCallback(async (identifier: string, password: string) => {
    const data = await api<{ user: PublicUser; accessToken: string }>('/api/auth/login', {
      method: 'POST',
      json: { identifier, password },
    });
    if (!data?.user || !data?.accessToken) {
      throw new Error('Login failed: invalid API response (is the Node server running?)');
    }
    setAccessToken(data.accessToken);
    setUser(data.user);
    return data.user;
  }, []);

  const register = useCallback(async (payload: Record<string, unknown>) => {
    const data = await api<{ user: PublicUser; accessToken: string }>('/api/auth/register', {
      method: 'POST',
      json: payload,
    });
    setAccessToken(data.accessToken);
    setUser(data.user);
    return data.user;
  }, []);

  const logout = useCallback(async () => {
    try {
      await api('/api/auth/logout', { method: 'POST' });
    } finally {
      setAccessToken(null);
      setUser(null);
    }
  }, []);

  const value = useMemo(
    () => ({ user, loading, login, register, logout, refreshUser }),
    [user, loading, login, register, logout, refreshUser],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}

export function homeForRole(role: string) {
  if (role === 'admin' || role === 'staff') return '/admin';
  if (role === 'rider') return '/rider';
  return '/app';
}
