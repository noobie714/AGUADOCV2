import { FormEvent, useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LocateFixed } from 'lucide-react';
import { api } from '@/lib/api';
import { MapView } from '@/components/MapView';
import { Button, Card, Input, PageHeader, Spinner } from '@/components/ui';

interface SettingsShape {
  xenditSecretKey: string | null;
  xenditWebhookToken: string | null;
  xenditConfigured: boolean;
  backendPublicUrl: string;
  frontendUrl: string;
  semaphoreApiKey: string | null;
  semaphoreSenderName: string;
  semaphoreConfigured: boolean;
  geoapifyApiKey: string | null;
  geoapifyConfigured: boolean;
  geminiApiKey: string | null;
  geminiConfigured: boolean;
  store: { name: string; address: string; lat: number; lng: number };
  deliveryFeeCentavos: number;
}

export function AdminSettingsPage() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ['settings'],
    queryFn: () => api<{ settings: SettingsShape }>('/api/settings'),
  });

  const [form, setForm] = useState({
    xenditSecretKey: '',
    xenditWebhookToken: '',
    backendPublicUrl: '',
    frontendUrl: '',
    semaphoreApiKey: '',
    semaphoreSenderName: '',
    geoapifyApiKey: '',
    geminiApiKey: '',
    deliveryFeePesos: '',
    storeName: '',
    storeAddress: '',
    lat: 10.3157,
    lng: 123.974,
  });
  const [flyTo, setFlyTo] = useState<{ lat: number; lng: number; zoom?: number } | null>(null);
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState('');

  useEffect(() => {
    if (!data) return;
    const s = data.settings;
    setForm({
      xenditSecretKey: '',
      xenditWebhookToken: '',
      backendPublicUrl: s.backendPublicUrl,
      frontendUrl: s.frontendUrl,
      semaphoreApiKey: '',
      semaphoreSenderName: s.semaphoreSenderName,
      geoapifyApiKey: '',
      geminiApiKey: '',
      deliveryFeePesos: String(s.deliveryFeeCentavos / 100),
      storeName: s.store.name,
      storeAddress: s.store.address,
      lat: s.store.lat,
      lng: s.store.lng,
    });
    setFlyTo({ lat: s.store.lat, lng: s.store.lng, zoom: 15 });
  }, [data]);

  function pinMyLocation() {
    setLocationError('');
    if (!navigator.geolocation) {
      setLocationError('Geolocation is not available on this device.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        setForm((prev) => ({ ...prev, lat, lng }));
        setFlyTo({ lat, lng, zoom: 17 });
        try {
          const geo = await api<{ formatted: string }>(`/api/maps/reverse?lat=${lat}&lng=${lng}`);
          if (geo.formatted) {
            setForm((prev) => ({ ...prev, lat, lng, storeAddress: geo.formatted }));
          }
        } catch {
          /* keep existing address */
        } finally {
          setLocating(false);
        }
      },
      (err) => {
        setLocating(false);
        setLocationError(
          err.code === err.PERMISSION_DENIED
            ? 'Location permission denied. Allow location access, or tap the map to pin.'
            : 'Could not read your location. Try again or tap the map.',
        );
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 },
    );
  }

  const save = useMutation({
    mutationFn: () =>
      api('/api/settings', {
        method: 'PUT',
        json: {
          xenditSecretKey: form.xenditSecretKey || undefined,
          xenditWebhookToken: form.xenditWebhookToken || undefined,
          backendPublicUrl: form.backendPublicUrl,
          frontendUrl: form.frontendUrl,
          semaphoreApiKey: form.semaphoreApiKey || undefined,
          semaphoreSenderName: form.semaphoreSenderName,
          geoapifyApiKey: form.geoapifyApiKey || undefined,
          geminiApiKey: form.geminiApiKey || undefined,
          deliveryFeeCentavos: Math.round(Number(form.deliveryFeePesos) * 100),
          store: {
            name: form.storeName,
            address: form.storeAddress,
            lat: form.lat,
            lng: form.lng,
          },
        },
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['settings'] }),
  });

  if (isLoading || !data) return <Spinner />;

  return (
    <div>
      <PageHeader
        eyebrow="System"
        title="Integrations & settings"
        subtitle="Blank secret fields keep the existing value. Secrets are masked after save."
      />
      <form
        className="grid gap-4 lg:grid-cols-2"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <Card className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="admin-section-title">Payments · Xendit</h2>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                data.settings.xenditConfigured
                  ? 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200/70'
                  : 'bg-amber-50 text-amber-900 ring-1 ring-amber-200/70'
              }`}
            >
              {data.settings.xenditConfigured ? 'Connected' : 'Not set'}
            </span>
          </div>
          <Input
            label={`Secret key ${data.settings.xenditConfigured ? `(${data.settings.xenditSecretKey})` : ''}`}
            value={form.xenditSecretKey}
            onChange={(e) => setForm({ ...form, xenditSecretKey: e.target.value })}
            placeholder="Leave blank to keep"
          />
          <Input
            label={`Webhook token ${data.settings.xenditConfigured ? `(${data.settings.xenditWebhookToken})` : ''}`}
            value={form.xenditWebhookToken}
            onChange={(e) => setForm({ ...form, xenditWebhookToken: e.target.value })}
            placeholder="Leave blank to keep"
          />
          <Input
            label="Backend public URL"
            value={form.backendPublicUrl}
            onChange={(e) => setForm({ ...form, backendPublicUrl: e.target.value })}
          />
          <Input
            label="Frontend URL (GCash return)"
            value={form.frontendUrl}
            onChange={(e) => setForm({ ...form, frontendUrl: e.target.value })}
          />
        </Card>

        <Card className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="admin-section-title">SMS · Semaphore</h2>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                data.settings.semaphoreConfigured
                  ? 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200/70'
                  : 'bg-amber-50 text-amber-900 ring-1 ring-amber-200/70'
              }`}
            >
              {data.settings.semaphoreConfigured ? 'Connected' : 'Not set'}
            </span>
          </div>
          <Input
            label={`API key ${data.settings.semaphoreConfigured ? `(${data.settings.semaphoreApiKey})` : ''}`}
            value={form.semaphoreApiKey}
            onChange={(e) => setForm({ ...form, semaphoreApiKey: e.target.value })}
            placeholder="Leave blank to keep"
          />
          <Input
            label="Sender name"
            value={form.semaphoreSenderName}
            onChange={(e) => setForm({ ...form, semaphoreSenderName: e.target.value })}
          />
          <div className="flex items-center justify-between gap-2 border-t border-[#eef3f9] pt-4">
            <h2 className="admin-section-title">Maps · Geoapify</h2>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                data.settings.geoapifyConfigured
                  ? 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200/70'
                  : 'bg-amber-50 text-amber-900 ring-1 ring-amber-200/70'
              }`}
            >
              {data.settings.geoapifyConfigured ? 'Connected' : 'Not set'}
            </span>
          </div>
          <Input
            label={`API key ${data.settings.geoapifyConfigured ? `(${data.settings.geoapifyApiKey})` : ''}`}
            value={form.geoapifyApiKey}
            onChange={(e) => setForm({ ...form, geoapifyApiKey: e.target.value })}
            placeholder="Leave blank to keep"
          />
          <Input
            label="Delivery fee (₱)"
            type="number"
            step="0.01"
            value={form.deliveryFeePesos}
            onChange={(e) => setForm({ ...form, deliveryFeePesos: e.target.value })}
          />
          <div className="flex items-center justify-between gap-2 border-t border-[#eef3f9] pt-4">
            <div>
              <h2 className="admin-section-title">AI · Google Gemini</h2>
              <p className="mt-0.5 text-xs text-muted">Dashboard sales predictions</p>
            </div>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                data.settings.geminiConfigured
                  ? 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200/70'
                  : 'bg-amber-50 text-amber-900 ring-1 ring-amber-200/70'
              }`}
            >
              {data.settings.geminiConfigured ? 'Connected' : 'Not set'}
            </span>
          </div>
          <Input
            label={`API key ${data.settings.geminiConfigured ? `(${data.settings.geminiApiKey})` : ''}`}
            value={form.geminiApiKey}
            onChange={(e) => setForm({ ...form, geminiApiKey: e.target.value })}
            placeholder="Leave blank to keep · from Google AI Studio"
          />
        </Card>

        <Card className="space-y-3 lg:col-span-2">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="admin-section-title">Store location</h2>
              <p className="mt-0.5 text-xs text-muted">
                Drag the pin, tap the map, or use your current GPS. Used as rider “to station” destination
                and dispatch depot.
              </p>
            </div>
            <Button
              type="button"
              variant="secondary"
              disabled={locating}
              onClick={pinMyLocation}
            >
              <LocateFixed className={`h-4 w-4 ${locating ? 'animate-pulse' : ''}`} />
              {locating ? 'Locating…' : 'Pin my location'}
            </Button>
          </div>
          {locationError ? (
            <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
              {locationError}
            </p>
          ) : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label="Station name"
              value={form.storeName}
              onChange={(e) => setForm({ ...form, storeName: e.target.value })}
            />
            <Input
              label="Address"
              value={form.storeAddress}
              onChange={(e) => setForm({ ...form, storeAddress: e.target.value })}
            />
          </div>
          <MapView
            className="h-80 !rounded-2xl !border-[#e4eef8]"
            markers={[{ id: 'store', lat: form.lat, lng: form.lng, color: '#0d3d82', draggable: true, label: 'Store' }]}
            center={[form.lng, form.lat]}
            flyTo={flyTo}
            onMapClick={(lat, lng) => {
              setForm({ ...form, lat, lng });
              setFlyTo({ lat, lng, zoom: 16 });
              setLocationError('');
            }}
            onMarkerDrag={(_id, lat, lng) => {
              setForm({ ...form, lat, lng });
              setLocationError('');
            }}
          />
          <p className="text-xs text-muted">
            Pin: {form.lat.toFixed(5)}, {form.lng.toFixed(5)}
          </p>
          <Button type="submit" disabled={save.isPending}>
            {save.isPending ? 'Saving…' : 'Save settings'}
          </Button>
        </Card>
      </form>
    </div>
  );
}
