import { formatPHP } from '@aguadoc/shared';

export { formatPHP };

/** Pesos amount with thousands separators (e.g. 1,250.00). */
export function formatPesosAmount(pesos: number): string {
  return new Intl.NumberFormat('en-PH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(pesos);
}

/** ₱ + comma-separated pesos (e.g. ₱1,250.00). */
export function formatPesosCurrency(pesos: number): string {
  return `₱${formatPesosAmount(pesos)}`;
}

/** Friendly labels — walk-in uses station wording, not delivery statuses. */
export function orderStatusLabel(type: string, status: string) {
  if (type === 'walk_in') {
    const labels: Record<string, string> = {
      Pending: 'Queued',
      Processing: 'Preparing',
      'Ready to Go': 'Ready for pickup',
      Delivered: 'Picked up',
      Cancelled: 'Cancelled',
    };
    return labels[status] ?? status;
  }
  return status;
}

export function formatDate(iso: string) {
  return new Intl.DateTimeFormat('en-PH', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(iso));
}

/** Date-only display for YYYY-MM-DD or ISO date strings. */
export function formatDateOnly(iso: string) {
  const raw = iso.length <= 10 ? `${iso}T00:00:00` : iso;
  return new Intl.DateTimeFormat('en-PH', {
    dateStyle: 'medium',
  }).format(new Date(raw));
}

export function formatKm(meters: number) {
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

export function formatEta(seconds: number) {
  const m = Math.round(seconds / 60);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}
