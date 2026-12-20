import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from 'react';

export function PageHeader({
  title,
  subtitle,
  action,
  eyebrow,
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  eyebrow?: string;
}) {
  return (
    <div className="mb-7 flex flex-wrap items-end justify-between gap-3 sm:gap-4">
      <div className="min-w-0 animate-fade-up">
        {eyebrow ? (
          <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#7a90a8]">
            {eyebrow}
          </p>
        ) : null}
        <h1 className="font-display text-[1.55rem] font-semibold tracking-tight text-tide-950 sm:text-[1.85rem]">
          {title}
        </h1>
        {subtitle ? (
          <p className="mt-1 max-w-3xl text-sm leading-relaxed text-muted sm:mt-1.5">{subtitle}</p>
        ) : null}
      </div>
      {action ? (
        <div className="animate-fade-up-delay flex w-full flex-wrap items-center gap-2 sm:w-auto">
          {action}
        </div>
      ) : null}
    </div>
  );
}

export function Card({
  children,
  className = '',
  onClick,
  live = false,
}: {
  children: ReactNode;
  className?: string;
  onClick?: () => void;
  live?: boolean;
}) {
  return (
    <div
      className={`${live || onClick ? 'surface-live' : 'surface'} p-5 sm:p-6 ${onClick ? 'cursor-pointer' : ''} ${className}`}
      onClick={onClick}
      role={onClick ? 'button' : undefined}
    >
      {children}
    </div>
  );
}

export function Stat({
  label,
  value,
  hint,
  live,
}: {
  label: string;
  value: string;
  hint?: string;
  live?: boolean;
}) {
  return (
    <div className="surface-live group relative overflow-hidden p-5">
      <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-[#0d3d82] via-[#1a8fc7] to-[#3fb5b4]" />
      <div className="pointer-events-none absolute -right-6 -top-6 h-24 w-24 rounded-full bg-[#1a8fc7]/15 blur-2xl transition duration-500 group-hover:scale-150" />
      <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
        {live ? <span className="live-dot" /> : null}
        {label}
      </div>
      <div className="mt-2 font-display text-2xl font-semibold tracking-tight text-[#0a2540] transition duration-300 sm:text-[1.85rem]">
        {value}
      </div>
      {hint ? <div className="mt-1.5 text-xs text-muted">{hint}</div> : null}
    </div>
  );
}

export function Button({
  variant = 'primary',
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'ghost' }) {
  const base =
    variant === 'primary' ? 'btn-primary' : variant === 'secondary' ? 'btn-secondary' : 'btn-ghost';
  return <button className={`${base} ${className}`} {...props} />;
}

export function Input({
  label,
  className = '',
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { label?: string }) {
  return (
    <label className="block">
      {label ? <span className="label">{label}</span> : null}
      <input className={`input ${className}`} {...props} />
    </label>
  );
}

export function Select({
  label,
  children,
  className = '',
  ...props
}: SelectHTMLAttributes<HTMLSelectElement> & { label?: string; children: ReactNode }) {
  return (
    <label className="block">
      {label ? <span className="label">{label}</span> : null}
      <select className={`input ${className}`} {...props}>
        {children}
      </select>
    </label>
  );
}

export function Textarea({
  label,
  className = '',
  ...props
}: React.TextareaHTMLAttributes<HTMLTextAreaElement> & { label?: string }) {
  return (
    <label className="block">
      {label ? <span className="label">{label}</span> : null}
      <textarea className={`input min-h-24 ${className}`} {...props} />
    </label>
  );
}

export function Badge({
  children,
  tone = 'tide',
  pulse = false,
}: {
  children: ReactNode;
  tone?: 'tide' | 'sand' | 'warn' | 'ok' | 'danger';
  pulse?: boolean;
}) {
  const tones = {
    tide: 'bg-tide-100 text-tide-800 ring-1 ring-tide-200/60',
    sand: 'bg-foam text-ink/75 ring-1 ring-tide-100',
    warn: 'bg-amber-50 text-amber-900 ring-1 ring-amber-200/70',
    ok: 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200/70',
    danger: 'bg-rose-50 text-rose-800 ring-1 ring-rose-200/70',
  };
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold tracking-wide ${tones[tone]}`}
    >
      {pulse ? <span className="live-dot !h-1.5 !w-1.5" /> : null}
      {children}
    </span>
  );
}

export function Empty({
  title,
  body,
  action,
}: {
  title: string;
  body?: string;
  action?: ReactNode;
}) {
  return (
    <div className="surface px-6 py-14 text-center">
      <div className="relative mx-auto mb-5 grid h-14 w-14 place-items-center">
        <div className="absolute inset-0 rounded-full bg-tide-200/50 ripple-ring" />
        <div className="relative grid h-14 w-14 place-items-center rounded-2xl bg-gradient-to-br from-tide-500 to-tide-800 text-white shadow-lg shadow-tide-600/30">
          <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.8">
            <path
              d="M12 3c0 0-7 8-7 13a7 7 0 0014 0c0-5-7-13-7-13z"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>
      </div>
      <div className="font-display text-xl font-semibold text-tide-900">{title}</div>
      {body ? <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-muted">{body}</p> : null}
      {action ? <div className="mt-5 flex justify-center">{action}</div> : null}
    </div>
  );
}

export function Spinner() {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-20">
      <div className="relative h-12 w-12">
        <div className="absolute inset-0 rounded-full border-2 border-tide-100" />
        <div className="absolute inset-0 animate-spin rounded-full border-2 border-transparent border-t-tide-600 border-r-lagoon-400" />
        <div className="absolute inset-2 animate-spin-slow rounded-full border border-dashed border-tide-300/60" />
      </div>
      <span className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">Loading</span>
    </div>
  );
}

export function statusTone(status: string): 'tide' | 'sand' | 'warn' | 'ok' | 'danger' {
  if (status === 'Delivered' || status === 'paid') return 'ok';
  if (status === 'Cancelled' || status === 'failed') return 'danger';
  if (status === 'Out for Delivery' || status === 'Ready to Go') return 'warn';
  return 'tide';
}
