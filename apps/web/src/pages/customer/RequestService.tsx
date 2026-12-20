import { useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import type { CatalogProduct, OrderView } from '@aguadoc/shared';
import { multiplyMoney, addMoney } from '@aguadoc/shared';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { MapView } from '@/components/MapView';
import { Button, Card, Input, PageHeader, Select, Spinner, Textarea } from '@/components/ui';
import { formatPHP } from '@/lib/format';
import { CalendarClock, Crosshair } from 'lucide-react';

type Step = 1 | 2 | 3;
type Timing = 'asap' | 'schedule';

function toLocalInputValue(d: Date) {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function defaultScheduleValue() {
  const d = new Date();
  d.setHours(d.getHours() + 2, 0, 0, 0);
  return toLocalInputValue(d);
}

function minScheduleValue() {
  const d = new Date();
  d.setMinutes(d.getMinutes() + 30);
  return toLocalInputValue(d);
}

export function RequestServicePage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [step, setStep] = useState<Step>(1);
  const [type, setType] = useState<'delivery' | 'walk_in'>('delivery');
  const [productId, setProductId] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [timing, setTiming] = useState<Timing>('asap');
  const [scheduledLocal, setScheduledLocal] = useState(defaultScheduleValue);
  const [address, setAddress] = useState(user?.address ?? '');
  const [notes, setNotes] = useState('');
  const [phone, setPhone] = useState(user?.phone ?? '');
  const [lat, setLat] = useState<number | null>(null);
  const [lng, setLng] = useState<number | null>(null);
  const [flyTo, setFlyTo] = useState<{ lat: number; lng: number; zoom?: number } | null>(null);
  const [paymentMode, setPaymentMode] = useState<'cod' | 'online' | 'walk_in'>('cod');
  const [error, setError] = useState('');
  const [gpsAccuracy, setGpsAccuracy] = useState<number | null>(null);
  const placingRef = useRef(false);

  const { data, isLoading } = useQuery({
    queryKey: ['catalog'],
    queryFn: () =>
      api<{ products: CatalogProduct[]; deliveryFeeCentavos: number }>('/api/catalog/products'),
  });

  const products = data?.products ?? [];
  const selected = products.find((p) => p.id === productId) ?? products[0];
  const effectiveProductId = productId || selected?.id || '';

  const subtotal = selected ? multiplyMoney(selected.priceCentavos, quantity) : 0;
  const deliveryFee = type === 'delivery' ? (data?.deliveryFeeCentavos ?? 0) : 0;
  const total = addMoney(subtotal, deliveryFee);

  const scheduledForIso =
    timing === 'schedule' && scheduledLocal
      ? new Date(scheduledLocal).toISOString()
      : null;

  const createMutation = useMutation({
    mutationFn: async () => {
      const orderRes = await api<{ order: OrderView }>('/api/orders', {
        method: 'POST',
        json: {
          type,
          paymentMode: type === 'walk_in' ? 'walk_in' : paymentMode,
          lines: [{ productId: effectiveProductId, quantity }],
          address: type === 'delivery' ? address : null,
          notes,
          phone,
          lat: type === 'delivery' ? lat : null,
          lng: type === 'delivery' ? lng : null,
          scheduledFor: scheduledForIso,
        },
      });
      if (type === 'delivery' && paymentMode === 'online') {
        const checkout = await api<{ checkoutUrl: string; demo?: boolean }>(
          `/api/orders/${orderRes.order.id}/checkout`,
          { method: 'POST' },
        );
        return { order: orderRes.order, checkout };
      }
      return { order: orderRes.order, checkout: null };
    },
    onSuccess: async (result) => {
      await qc.invalidateQueries({ queryKey: ['my-orders'] });
      if (result.checkout?.checkoutUrl) {
        window.location.href = result.checkout.checkoutUrl;
        return;
      }
      navigate('/app/orders');
    },
    onError: (err) => {
      placingRef.current = false;
      setError(err instanceof ApiError ? err.message : 'Could not place order');
    },
  });

  function placeOrder() {
    if (placingRef.current || createMutation.isPending) return;
    placingRef.current = true;
    setError('');
    createMutation.mutate();
  }

  const markers = useMemo(
    () =>
      lat != null && lng != null
        ? [{ id: 'pin', lat, lng, color: '#0d3d82', draggable: true, label: 'You' }]
        : [],
    [lat, lng],
  );

  async function useMyGps() {
    if (!navigator.geolocation) {
      setError('Geolocation is not available on this device');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const nextLat = pos.coords.latitude;
        const nextLng = pos.coords.longitude;
        setLat(nextLat);
        setLng(nextLng);
        setGpsAccuracy(pos.coords.accuracy);
        setFlyTo({ lat: nextLat, lng: nextLng, zoom: 17 });
        try {
          const geo = await api<{ formatted: string }>(
            `/api/maps/reverse?lat=${nextLat}&lng=${nextLng}`,
          );
          setAddress(geo.formatted);
        } catch {
          /* keep manual address */
        }
      },
      () => setError('Location permission denied. You can still tap the map to pin.'),
      { enableHighAccuracy: true, timeout: 12000 },
    );
  }

  if (isLoading) return <Spinner />;

  const stepLabels = ['Service', type === 'delivery' ? 'Location' : 'Schedule', 'Review'];

  return (
    <div>
      <PageHeader
        title="Request service"
        subtitle="Choose product, schedule a time, and confirm payment."
      />

      <div className="mb-6 grid grid-cols-3 gap-2">
        {[1, 2, 3].map((n) => (
          <div key={n} className="text-center">
            <div
              className={`mx-auto mb-1.5 h-1.5 w-full rounded-full ${
                step >= n ? 'bg-[#0d3d82]' : 'bg-[#e4eef8]'
              }`}
            />
            <span className={`text-[11px] font-semibold ${step >= n ? 'text-[#0d3d82]' : 'text-muted'}`}>
              {stepLabels[n - 1]}
            </span>
          </div>
        ))}
      </div>

      {step === 1 ? (
        <Card className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-2">
            {(
              [
                { id: 'delivery' as const, title: 'Delivery', body: 'Pin your door — we bring it to you.' },
                {
                  id: 'walk_in' as const,
                  title: 'Walk-in',
                  body: 'Station pickup only — we prepare it, you collect & pay at the counter.',
                },
              ]
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setType(opt.id);
                  setPaymentMode(opt.id === 'walk_in' ? 'walk_in' : 'cod');
                }}
                className={`rounded-2xl border p-4 text-left transition ${
                  type === opt.id
                    ? 'border-[#0d3d82] bg-[#eef4ff] shadow-sm'
                    : 'border-[#e4eef8] bg-white hover:border-[#c9daf0]'
                }`}
              >
                <div className="font-semibold text-[#0f1c2e]">{opt.title}</div>
                <div className="mt-1 text-sm text-muted">{opt.body}</div>
              </button>
            ))}
          </div>

          <Select
            label="Product"
            value={effectiveProductId}
            onChange={(e) => setProductId(e.target.value)}
          >
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} — {formatPHP(p.priceCentavos)}
              </option>
            ))}
          </Select>

          <Input
            label="Quantity"
            type="number"
            min={1}
            max={50}
            value={quantity}
            onChange={(e) => setQuantity(Number(e.target.value))}
          />

          <div>
            <div className="label flex items-center gap-1.5">
              <CalendarClock className="h-3.5 w-3.5" /> Schedule
            </div>
            <div className="mt-1.5 grid gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setTiming('asap')}
                className={`rounded-2xl border px-4 py-3 text-left text-sm transition ${
                  timing === 'asap'
                    ? 'border-[#0d3d82] bg-[#eef4ff] font-semibold text-[#0d3d82]'
                    : 'border-[#e4eef8] text-[#3d5266] hover:border-[#c9daf0]'
                }`}
              >
                As soon as possible
              </button>
              <button
                type="button"
                onClick={() => setTiming('schedule')}
                className={`rounded-2xl border px-4 py-3 text-left text-sm transition ${
                  timing === 'schedule'
                    ? 'border-[#0d3d82] bg-[#eef4ff] font-semibold text-[#0d3d82]'
                    : 'border-[#e4eef8] text-[#3d5266] hover:border-[#c9daf0]'
                }`}
              >
                Pick date & time
              </button>
            </div>
            {timing === 'schedule' ? (
              <Input
                className="mt-3"
                label="Preferred date & time"
                type="datetime-local"
                min={minScheduleValue()}
                value={scheduledLocal}
                onChange={(e) => setScheduledLocal(e.target.value)}
                required
              />
            ) : null}
          </div>

          <Button onClick={() => setStep(type === 'delivery' ? 2 : 3)}>Continue</Button>
        </Card>
      ) : null}

      {step === 2 ? (
        <div className="grid gap-4 lg:grid-cols-[1.2fr_0.8fr]">
          <Card className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-xl">Drop pin</h2>
                <p className="text-sm text-muted">Tap or drag. Use GPS to fly to your location.</p>
              </div>
              <Button variant="secondary" onClick={useMyGps}>
                <Crosshair className="h-4 w-4" /> Use my GPS
              </Button>
            </div>
            <MapView
              className="h-[420px]"
              markers={markers}
              flyTo={flyTo}
              onMapClick={(la, ln) => {
                setLat(la);
                setLng(ln);
                setFlyTo(null);
                api<{ formatted: string }>(`/api/maps/reverse?lat=${la}&lng=${ln}`)
                  .then((g) => setAddress(g.formatted))
                  .catch(() => undefined);
              }}
              onMarkerDrag={(_id, la, ln) => {
                setLat(la);
                setLng(ln);
              }}
            />
            {gpsAccuracy != null ? (
              <p className="text-xs text-muted">GPS accuracy ±{Math.round(gpsAccuracy)} m</p>
            ) : null}
          </Card>
          <Card className="space-y-4">
            <Input label="Address" value={address} onChange={(e) => setAddress(e.target.value)} />
            <Input label="Phone" value={phone} onChange={(e) => setPhone(e.target.value)} />
            <Textarea label="Delivery notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => setStep(1)}>
                Back
              </Button>
              <Button
                onClick={() => {
                  if (lat == null || lng == null || address.trim().length < 5) {
                    setError('Pin and address are required for delivery');
                    return;
                  }
                  setError('');
                  setStep(3);
                }}
              >
                Review
              </Button>
            </div>
          </Card>
        </div>
      ) : null}

      {step === 3 ? (
        <Card className="space-y-4">
          <h2 className="font-display text-xl">
            {type === 'walk_in' ? 'Review walk-in pickup' : 'Review & pay'}
          </h2>
          <div className="rounded-2xl bg-[#f4f8fc] p-4 text-sm">
            <div className="flex justify-between py-1">
              <span>
                {selected?.name} × {quantity}
              </span>
              <span>{formatPHP(subtotal)}</span>
            </div>
            {type === 'delivery' ? (
              <div className="flex justify-between py-1">
                <span>Delivery fee</span>
                <span>{formatPHP(deliveryFee)}</span>
              </div>
            ) : (
              <div className="flex justify-between py-1 text-[#0d3d82]">
                <span>Fulfillment</span>
                <span className="font-medium">Station pickup</span>
              </div>
            )}
            <div className="flex justify-between py-1 text-[#0d3d82]">
              <span>Schedule</span>
              <span className="font-medium">
                {timing === 'asap'
                  ? 'As soon as possible'
                  : new Date(scheduledLocal).toLocaleString('en-PH', {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })}
              </span>
            </div>
            <div className="mt-2 flex justify-between border-t border-[#dce8f4] pt-2 font-semibold">
              <span>Total</span>
              <span>{formatPHP(total)}</span>
            </div>
          </div>
          {type === 'delivery' ? (
            <Select
              label="Payment"
              value={paymentMode}
              onChange={(e) => setPaymentMode(e.target.value as 'cod' | 'online')}
            >
              <option value="cod">Cash on Delivery</option>
              <option value="online">Pay online (Xendit / GCash / Maya)</option>
            </Select>
          ) : (
            <div className="space-y-3">
              <Input label="Phone (for ready SMS)" value={phone} onChange={(e) => setPhone(e.target.value)} />
              <Textarea
                label="Notes for the station (optional)"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
              <p className="rounded-xl bg-[#eef4ff] px-3 py-2 text-sm text-[#0d3d82]">
                No rider or delivery pin. We prepare your order at the station — you collect and pay at the
                counter when it shows Ready.
              </p>
            </div>
          )}
          {error ? <p className="text-sm text-rose-600">{error}</p> : null}
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => setStep(type === 'delivery' ? 2 : 1)}>
              Back
            </Button>
            <Button disabled={createMutation.isPending || placingRef.current} onClick={placeOrder}>
              {createMutation.isPending ? 'Placing…' : 'Place order'}
            </Button>
          </div>
        </Card>
      ) : null}

      {error && step !== 3 ? <p className="mt-3 text-sm text-rose-600">{error}</p> : null}
    </div>
  );
}
