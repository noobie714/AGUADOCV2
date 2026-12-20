import { NavLink, Outlet, Navigate, Link, useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import type { NotificationView } from '@aguadoc/shared';
import {
  Bell,
  Bike,
  ClipboardList,
  Droplets,
  LayoutDashboard,
  LogOut,
  MapPinned,
  Menu,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Receipt,
  Settings,
  ShoppingBag,
  Users,
  Wallet,
  MessageSquare,
  ChartColumn,
  Tag,
  X,
} from 'lucide-react';
import { homeForRole, useAuth } from '@/lib/auth';
import { api } from '@/lib/api';
import { Spinner } from './ui';
import { useEffect, useState, type ReactNode } from 'react';

function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <Link to="/" className="group inline-flex items-center">
      <img
        src="/aguadoc-logo.png"
        alt="AquaDoc Water Refilling Station"
        className={`w-auto object-contain transition group-hover:opacity-90 ${compact ? 'h-8' : 'h-10 sm:h-11'}`}
      />
    </Link>
  );
}

function UnreadBadge({ count, compact = false }: { count: number; compact?: boolean }) {
  if (count <= 0) return null;
  const label = count > 99 ? '99+' : String(count);
  return (
    <span
      className={`inline-flex items-center justify-center rounded-full bg-rose-500 font-bold text-white ${
        compact
          ? 'absolute -right-1 -top-1 h-4 min-w-4 px-1 text-[9px]'
          : 'ml-auto h-5 min-w-5 px-1.5 text-[10px]'
      }`}
    >
      {label}
    </span>
  );
}

function NavItem({
  to,
  icon,
  label,
  tone = 'light',
  collapsed = false,
  onNavigate,
  badge = 0,
}: {
  to: string;
  icon: ReactNode;
  label: string;
  tone?: 'light' | 'dark';
  collapsed?: boolean;
  onNavigate?: () => void;
  badge?: number;
}) {
  return (
    <NavLink
      to={to}
      end={to === '/admin'}
      title={collapsed ? (badge > 0 ? `${label} (${badge})` : label) : undefined}
      onClick={onNavigate}
      className={({ isActive }) =>
        tone === 'dark'
          ? `relative flex items-center rounded-xl text-sm font-medium transition ${
              collapsed ? 'justify-center px-2 py-2.5' : 'gap-2.5 px-3 py-2.5'
            } ${
              isActive
                ? 'bg-white/15 text-white shadow-sm ring-1 ring-white/10'
                : 'text-white/65 hover:bg-white/10 hover:text-white'
            }`
          : `flex items-center gap-2.5 rounded-2xl px-3 py-2.5 text-sm font-medium transition ${
              isActive
                ? 'bg-gradient-to-r from-tide-600 to-tide-700 text-white shadow-md shadow-tide-700/20'
                : 'text-tide-900/75 hover:bg-tide-50 hover:text-tide-900'
            }`
      }
    >
      <span className="relative shrink-0">
        {icon}
        {collapsed ? <UnreadBadge count={badge} compact /> : null}
      </span>
      {!collapsed ? (
        <>
          <span className="truncate">{label}</span>
          <UnreadBadge count={badge} />
        </>
      ) : null}
    </NavLink>
  );
}

export function RequireAuth({ roles }: { roles?: string[] }) {
  const { user, loading } = useAuth();
  if (loading) return <Spinner />;
  if (!user) return <Navigate to="/login" replace />;
  if (roles && !roles.includes(user.role)) return <Navigate to={homeForRole(user.role)} replace />;
  return <Outlet />;
}

export function GuestOnly() {
  const { user, loading } = useAuth();
  if (loading) return <Spinner />;
  if (user) return <Navigate to={homeForRole(user.role)} replace />;
  return <Outlet />;
}

export function PublicShell() {
  const { user, logout } = useAuth();
  const { pathname } = useLocation();
  const hideNav =
    pathname === '/login' || pathname === '/register' || pathname.startsWith('/receipt/');

  return (
    <div className="min-h-dvh">
      {!hideNav ? (
        <header className="sticky top-0 z-50 border-b border-[#d4e2f2] bg-white/95 backdrop-blur-md">
          <div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-3 sm:px-8 lg:px-10">
            <Brand />
            <div className="flex items-center gap-2">
              {user ? (
                <>
                  <Link to={homeForRole(user.role)} className="btn-secondary">
                    Open app
                  </Link>
                  <button className="btn-ghost" onClick={() => logout()} aria-label="Sign out">
                    <LogOut className="h-4 w-4" />
                  </button>
                </>
              ) : (
                <>
                  <Link
                    to="/login"
                    className="hidden rounded-md px-3 py-2 text-sm font-medium text-[#0f1c2e] hover:bg-[#eef4fb] sm:inline-flex"
                  >
                    Sign in
                  </Link>
                  <Link
                    to="/register"
                    className="inline-flex rounded-md bg-[#0d3d82] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0a2f6b]"
                  >
                    Register
                  </Link>
                </>
              )}
            </div>
          </div>
        </header>
      ) : null}
      <Outlet />
    </div>
  );
}

export function CustomerShell() {
  const { user, logout } = useAuth();
  const items = [
    { to: '/app', icon: <LayoutDashboard className="h-4 w-4" />, label: 'Home', end: true },
    { to: '/app/request', icon: <ShoppingBag className="h-4 w-4" />, label: 'Request' },
    { to: '/app/orders', icon: <ClipboardList className="h-4 w-4" />, label: 'Orders' },
    { to: '/app/billing', icon: <Wallet className="h-4 w-4" />, label: 'History' },
    { to: '/app/debt', icon: <Receipt className="h-4 w-4" />, label: 'Debt' },
    { to: '/app/notifications', icon: <Bell className="h-4 w-4" />, label: 'Alerts' },
    { to: '/app/profile', icon: <Users className="h-4 w-4" />, label: 'Profile' },
  ];

  return (
    <div className="min-h-dvh pb-24 md:pb-0">
      <header className="sticky top-0 z-40 border-b border-[#e4eef8] bg-white/95 backdrop-blur-xl">
        <div className="page flex items-center justify-between !py-3">
          <Brand />
          <div className="flex items-center gap-3 text-sm">
            <span className="hidden rounded-full bg-[#eef4ff] px-3 py-1 font-medium text-[#0d3d82] sm:inline">
              Hi, {user?.fullName?.split(' ')[0]}
            </span>
            <button className="btn-ghost" onClick={() => logout()} aria-label="Sign out">
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
        <nav className="page !py-0 hidden gap-1 overflow-x-auto md:flex">
          {items.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                `rounded-t-2xl px-4 py-3 text-sm font-medium transition ${
                  isActive
                    ? 'bg-[#f4f8fc] text-[#0d3d82] shadow-[inset_0_-2px_0_0_#0d3d82]'
                    : 'text-muted hover:text-[#0d3d82]'
                }`
              }
            >
              {item.label}
            </NavLink>
          ))}
        </nav>
      </header>
      <main className="page animate-fade-up">
        <Outlet />
      </main>
      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-[#e4eef8] bg-white/95 px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2 backdrop-blur-xl md:hidden">
        <div className="mx-auto grid max-w-lg grid-cols-7 gap-0.5">
          {items.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                `flex flex-col items-center gap-1 rounded-2xl px-0.5 py-2 text-[10px] font-semibold transition ${
                  isActive ? 'bg-[#eef4ff] text-[#0d3d82]' : 'text-muted'
                }`
              }
            >
              {item.icon}
              {item.label}
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  );
}

export function RiderShell() {
  return (
    <div className="h-dvh w-full overflow-hidden bg-[#07111f]">
      <Outlet />
    </div>
  );
}

const ADMIN_SIDEBAR_KEY = 'aguadoc.admin.sidebarCollapsed';

export function AdminShell() {
  const { user, logout } = useAuth();
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(ADMIN_SIDEBAR_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [mobileOpen, setMobileOpen] = useState(false);

  const notifsQ = useQuery({
    queryKey: ['notifications'],
    queryFn: () => api<{ notifications: NotificationView[] }>('/api/notifications'),
    refetchInterval: 10000,
  });
  const unreadNotifs = (notifsQ.data?.notifications ?? []).filter((n) => !n.read).length;

  useEffect(() => {
    try {
      localStorage.setItem(ADMIN_SIDEBAR_KEY, collapsed ? '1' : '0');
    } catch {
      /* ignore */
    }
  }, [collapsed]);

  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!mobileOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [mobileOpen]);

  const groups = [
    {
      label: 'Operations',
      items: [
        { to: '/admin', icon: <LayoutDashboard className="h-4 w-4" />, label: 'Dashboard' },
        { to: '/admin/orders', icon: <Package className="h-4 w-4" />, label: 'Orders' },
        { to: '/admin/riders', icon: <Bike className="h-4 w-4" />, label: 'Riders' },
        { to: '/admin/map', icon: <MapPinned className="h-4 w-4" />, label: 'Live map' },
        { to: '/admin/inventory', icon: <Droplets className="h-4 w-4" />, label: 'Inventory' },
      ],
    },
    {
      label: 'Finance',
      items: [
        { to: '/admin/debt', icon: <Receipt className="h-4 w-4" />, label: 'Debt' },
        { to: '/admin/payments', icon: <Wallet className="h-4 w-4" />, label: 'Payments' },
        { to: '/admin/pricing', icon: <Tag className="h-4 w-4" />, label: 'Pricing' },
        { to: '/admin/reports', icon: <ChartColumn className="h-4 w-4" />, label: 'Reports' },
      ],
    },
    {
      label: 'System',
      items: [
        { to: '/admin/accounts', icon: <Users className="h-4 w-4" />, label: 'Accounts' },
        { to: '/admin/sms', icon: <MessageSquare className="h-4 w-4" />, label: 'SMS' },
        {
          to: '/admin/notifications',
          icon: <Bell className="h-4 w-4" />,
          label: 'Alerts',
          badge: unreadNotifs,
        },
        { to: '/admin/settings', icon: <Settings className="h-4 w-4" />, label: 'Settings' },
      ],
    },
  ];

  const flatItems = groups.flatMap((g) => g.items);
  const current =
    flatItems.find((item) =>
      item.to === '/admin' ? location.pathname === '/admin' : location.pathname.startsWith(item.to),
    ) ?? flatItems[0];

  const initials =
    (user?.fullName ?? user?.username ?? 'A')
      .split(' ')
      .map((p) => p[0])
      .slice(0, 2)
      .join('')
      .toUpperCase();

  function renderSidebar(opts: { collapsed: boolean; onNavigate?: () => void; showCollapse?: boolean }) {
    const { collapsed: isCollapsed, onNavigate, showCollapse } = opts;
    return (
      <div className="flex h-full flex-col bg-[#0a2540] text-white">
        <div className={`border-b border-white/10 ${isCollapsed ? 'px-2 py-4' : 'px-4 py-4'}`}>
          <div className={`flex items-center ${isCollapsed ? 'justify-center' : 'justify-between gap-2'}`}>
            {!isCollapsed ? (
              <div className="inline-flex rounded-xl bg-white px-2.5 py-2 shadow-sm">
                <Brand compact />
              </div>
            ) : (
              <div className="grid h-10 w-10 place-items-center rounded-xl bg-white text-xs font-bold text-[#0d3d82]">
                AD
              </div>
            )}
            {showCollapse ? (
              <button
                type="button"
                onClick={() => setCollapsed((v) => !v)}
                className="hidden h-9 w-9 shrink-0 place-items-center rounded-lg text-white/70 transition hover:bg-white/10 hover:text-white lg:grid"
                aria-label={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              >
                {isCollapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                className="grid h-9 w-9 place-items-center rounded-lg text-white/70 transition hover:bg-white/10 hover:text-white lg:hidden"
                aria-label="Close menu"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
          {!isCollapsed ? (
            <p className="mt-3 text-[11px] font-semibold uppercase tracking-[0.14em] text-white/45">
              Station console
            </p>
          ) : null}
        </div>

        <nav className={`flex-1 space-y-4 overflow-y-auto py-4 ${isCollapsed ? 'px-2' : 'px-3'}`}>
          {groups.map((group) => (
            <div key={group.label}>
              {!isCollapsed ? (
                <p className="mb-1.5 px-3 text-[10px] font-bold uppercase tracking-[0.16em] text-white/35">
                  {group.label}
                </p>
              ) : (
                <div className="mx-auto mb-1.5 h-px w-6 bg-white/15" />
              )}
              <div className="space-y-0.5">
                {group.items.map((item) => (
                  <NavItem
                    key={item.to}
                    {...item}
                    badge={'badge' in item ? item.badge : 0}
                    tone="dark"
                    collapsed={isCollapsed}
                    onNavigate={onNavigate}
                  />
                ))}
              </div>
            </div>
          ))}
        </nav>

        <div className={`border-t border-white/10 ${isCollapsed ? 'p-2' : 'p-3'}`}>
          {!isCollapsed ? (
            <div className="mb-2 flex items-center gap-3 rounded-xl bg-white/10 px-3 py-2.5">
              <div className="grid h-9 w-9 place-items-center rounded-lg bg-[#1a8fc7] text-xs font-bold">
                {initials}
              </div>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">{user?.fullName ?? user?.username}</p>
                <p className="truncate text-[11px] text-white/45">Administrator</p>
              </div>
            </div>
          ) : (
            <div className="mb-2 grid place-items-center">
              <div className="grid h-9 w-9 place-items-center rounded-lg bg-[#1a8fc7] text-xs font-bold">
                {initials}
              </div>
            </div>
          )}
          <button
            type="button"
            className={`flex w-full items-center rounded-xl text-sm font-medium text-white/70 transition hover:bg-white/10 hover:text-white ${
              isCollapsed ? 'justify-center px-2 py-2.5' : 'justify-center gap-2 px-3 py-2.5'
            }`}
            onClick={() => logout()}
            aria-label="Sign out"
            title="Sign out"
          >
            <LogOut className="h-4 w-4" />
            {!isCollapsed ? 'Sign out' : null}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`admin-workspace min-h-dvh lg:grid ${
        collapsed ? 'lg:grid-cols-[72px_1fr]' : 'lg:grid-cols-[248px_1fr]'
      }`}
    >
      <aside className="sticky top-0 hidden h-dvh lg:block">
        {renderSidebar({ collapsed, showCollapse: true })}
      </aside>

      {mobileOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button
            type="button"
            className="absolute inset-0 bg-[#0a2540]/45 backdrop-blur-[2px]"
            aria-label="Close menu overlay"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="absolute inset-y-0 left-0 w-[min(100%,280px)] shadow-2xl">
            {renderSidebar({ collapsed: false, onNavigate: () => setMobileOpen(false) })}
          </aside>
        </div>
      ) : null}

      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-30 border-b border-[#e4eef8] bg-white/95 backdrop-blur-xl">
          <div className="flex items-center justify-between gap-3 px-3 py-2.5 sm:px-5 lg:px-6">
            <div className="flex min-w-0 items-center gap-2.5">
              <button
                type="button"
                className="grid h-10 w-10 place-items-center rounded-xl border border-[#e4eef8] text-[#0d3d82] transition hover:bg-[#f4f8fc] lg:hidden"
                onClick={() => setMobileOpen(true)}
                aria-label="Open menu"
              >
                <Menu className="h-4 w-4" />
              </button>
              <button
                type="button"
                className="hidden h-10 w-10 place-items-center rounded-xl border border-[#e4eef8] text-[#0d3d82] transition hover:bg-[#f4f8fc] lg:grid"
                onClick={() => setCollapsed((v) => !v)}
                aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              >
                {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
              </button>
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#7a90a8]">
                  AguaDoc Admin
                </p>
                <h1 className="truncate font-display text-base font-semibold tracking-tight text-[#0a2540] sm:text-lg">
                  {current.label}
                </h1>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <NavLink
                to="/admin/notifications"
                className="relative grid h-10 w-10 place-items-center rounded-xl border border-[#e4eef8] text-[#0d3d82] transition hover:bg-[#f4f8fc]"
                aria-label={unreadNotifs > 0 ? `Alerts (${unreadNotifs} unread)` : 'Alerts'}
              >
                <Bell className="h-4 w-4" />
                <UnreadBadge count={unreadNotifs} compact />
              </NavLink>
              <button
                type="button"
                className="grid h-10 w-10 place-items-center rounded-xl border border-[#e4eef8] text-[#0d3d82] transition hover:bg-[#f4f8fc] lg:hidden"
                onClick={() => logout()}
                aria-label="Sign out"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          </div>
        </header>

        <main className="admin-page flex-1 animate-fade-up px-3 py-4 sm:px-5 sm:py-5 lg:px-6 lg:py-6">
          <div className="mx-auto w-full max-w-[1600px]">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
