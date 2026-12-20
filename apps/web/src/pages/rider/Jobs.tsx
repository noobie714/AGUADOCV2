import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { NotificationView, OrderView, TripLeg } from '@aguadoc/shared';
import {
  Ban,
  Bell,
  Bike,
  Camera,
  CheckCircle2,
  ChevronRight,
  ExternalLink,
  Handshake,
  LocateFixed,
  LogOut,
  MapPin,
  Navigation,
  Package,
  Phone,
  Radio,
  RefreshCw,
  X,
} from 'lucide-react';
import { MapView } from '@/components/MapView';
import { PodImageModal } from '@/components/PodImageModal';
import { api, apiForm, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatEta, formatKm, formatPHP } from '@/lib/format';
import { mediaUrl } from '@/lib/media';

type Board = 'active' | 'open' | 'history';

const REFILL_LEGS: { id: TripLeg; label: string }[] = [
  { id: 'pickup', label: 'Pickup' },
  { id: 'to_station', label: 'Station' },
  { id: 'deliver', label: 'Return' },
];

const STATUS_PILL: Record<string, string> = {
  Pending: 'bg-amber-400/20 text-amber-100 ring-1 ring-amber-300/30',
  Assigned: 'bg-indigo-400/20 text-indigo-100 ring-1 ring-indigo-300/30',
  Accepted: 'bg-sky-400/20 text-sky-100 ring-1 ring-sky-300/30',
  'Out for Delivery': 'bg-emerald-400/20 text-emerald-100 ring-1 ring-emerald-300/30',
  Delivered: 'bg-white/10 text-white/70 ring-1 ring-white/15',
  Cancelled: 'bg-rose-500/20 text-rose-100 ring-1 ring-rose-400/30',
};

function isRefill(order: OrderView) {
  return order.lines.some((l) => l.kind === 'refill');
}

function payLabel(order: OrderView) {
  if (order.paymentStatus === 'paid') return { text: 'Paid online', tone: 'paid' as const };
  if (order.paymentMode === 'cod') return { text: 'Cash on delivery', tone: 'cod' as const };
  if (order.paymentMode === 'walk_in') return { text: 'Walk-in pay', tone: 'cod' as const };
  if (order.paymentMode === 'ledger') return { text: 'On account', tone: 'other' as const };
  return { text: order.paymentMode.toUpperCase(), tone: 'other' as const };
}

function navDestination(
  order: OrderView | null | undefined,
  store: { lat: number; lng: number; name: string } | null | undefined,
) {
  if (!order) return null;
  if (isRefill(order) && (order.tripLeg || 'pickup') === 'to_station' && store) {
    return { lat: store.lat, lng: store.lng, label: store.name, kind: 'station' as const };
  }
  if (order.lat == null || order.lng == null) return null;
  const leg = order.tripLeg || (isRefill(order) ? 'pickup' : 'deliver');
  return {
    lat: order.lat,
    lng: order.lng,
    label: order.address || 'Customer',
    kind: leg === 'pickup' ? ('pickup' as const) : ('deliver' as const),
  };
}

function tripLegLabel(order: OrderView) {
  const leg = order.tripLeg || 'pickup';
  return REFILL_LEGS.find((s) => s.id === leg)?.label || leg;
}

function bearingDeg(from: { lat: number; lng: number }, to: { lat: number; lng: number }) {
  const φ1 = (from.lat * Math.PI) / 180;
  const φ2 = (to.lat * Math.PI) / 180;
  const Δλ = ((to.lng - from.lng) * Math.PI) / 180;
  const y = Math.sin(Δλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

function riderArrowHtml(mapRotated = false, heading = 0) {
  // Map already rotated to heading → keep chevron screen-up; otherwise rotate marker.
  const rotate = mapRotated ? 0 : heading;
  return `<div style="width:56px;height:56px;display:flex;align-items:center;justify-content:center;transform:rotate(${rotate}deg);filter:drop-shadow(0 4px 10px rgba(0,200,255,.45));">
    <svg width="44" height="44" viewBox="0 0 44 44">
      <defs>
        <linearGradient id="navArrow" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#7DF9FF"/>
          <stop offset="100%" stop-color="#1AC6FF"/>
        </linearGradient>
      </defs>
      <circle cx="22" cy="22" r="13" fill="rgba(26,198,255,0.2)"/>
      <path d="M22 4 L36 38 L22 30 L8 38 Z" fill="url(#navArrow)" stroke="#fff" stroke-width="2.4" stroke-linejoin="round"/>
    </svg>
  </div>`;
}

const dropHtml = `<div style="width:36px;height:36px;border-radius:12px;background:#0f172a;display:flex;align-items:center;justify-content:center;border:2px solid #fff;box-shadow:0 6px 16px rgba(15,23,42,.35);font-size:15px;">📍</div>`;

function dataUrlToFile(dataUrl: string, filename: string) {
  const [meta, b64] = dataUrl.split(',');
  const mime = /data:(.*?);/.exec(meta)?.[1] || 'image/jpeg';
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return new File([bytes], filename, { type: mime });
}

function compressDataUrl(dataUrl: string, maxSide = 960, quality = 0.72) {
  return new Promise<string>((resolve, reject) => {
    const img = new Image();
    img.onerror = () => reject(new Error('Invalid image'));
    img.onload = () => {
      const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas unavailable'));
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      resolve(canvas.toDataURL('image/jpeg', quality));
    };
    img.src = dataUrl;
  });
}

function PodCameraCapture({
  photo,
  onCapture,
  onClear,
  onPreview,
}: {
  photo: string | null;
  onCapture: (dataUrl: string) => void;
  onClear: () => void;
  onPreview?: (src: string) => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [live, setLive] = useState(false);

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setLive(false);
  }, []);

  const startCamera = useCallback(async () => {
    setCameraError(null);
    setStarting(true);
    stopCamera();
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Camera is not supported on this device/browser.');
      }
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: true });
      }
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
      }
      setLive(true);
    } catch (err) {
      setCameraError(err instanceof Error ? err.message : 'Could not open camera.');
      setLive(false);
    } finally {
      setStarting(false);
    }
  }, [stopCamera]);

  useEffect(() => {
    if (!photo) void startCamera();
    return () => stopCamera();
  }, [photo, startCamera, stopCamera]);

  async function takePhoto() {
    const video = videoRef.current;
    if (!video?.videoWidth) {
      setCameraError('Camera is not ready yet.');
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0);
    try {
      const compressed = await compressDataUrl(canvas.toDataURL('image/jpeg', 0.92));
      stopCamera();
      onCapture(compressed);
    } catch (err) {
      setCameraError(err instanceof Error ? err.message : 'Could not capture photo');
    }
  }

  return (
    <div>
      <span className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-slate-600">
        <Camera size={13} /> Delivery photo
      </span>
      {photo ? (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-900">
          <button
            type="button"
            onClick={() => onPreview?.(photo)}
            className="block w-full text-left"
            aria-label="Zoom proof of delivery photo"
          >
            <img src={photo} alt="Proof of delivery" className="h-48 w-full object-cover" />
          </button>
          <div className="bg-white p-2">
            <button
              type="button"
              onClick={onClear}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Retake with camera
            </button>
          </div>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-950">
          <div className="relative aspect-[4/3] bg-black">
            <video ref={videoRef} playsInline muted autoPlay className="h-full w-full object-cover" />
            {!live && !cameraError ? (
              <div className="absolute inset-0 grid place-items-center bg-slate-900/80 text-xs font-medium text-white/80">
                {starting ? 'Opening camera…' : 'Starting camera…'}
              </div>
            ) : null}
          </div>
          {cameraError ? (
            <div className="space-y-2 bg-white p-3">
              <p className="text-xs font-medium text-rose-600">{cameraError}</p>
              <button
                type="button"
                onClick={() => void startCamera()}
                className="w-full rounded-lg bg-slate-900 px-3 py-2 text-xs font-bold text-white"
              >
                Retry camera
              </button>
            </div>
          ) : (
            <div className="flex justify-center bg-white px-3 py-3">
              <button
                type="button"
                disabled={!live || starting}
                onClick={() => void takePhoto()}
                className="inline-flex items-center gap-2 rounded-full bg-slate-900 px-5 py-2.5 text-xs font-bold text-white disabled:opacity-50"
              >
                <Camera size={16} /> Take photo
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function RiderJobsPage() {
  const { user, logout } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const qc = useQueryClient();

  const [tab, setTab] = useState<Board>('active');
  const [activeId, setActiveId] = useState<string | null>(searchParams.get('job'));
  const [navOpen, setNavOpen] = useState(false);
  const [follow, setFollow] = useState(true);
  const [sharing, setSharing] = useState(false);
  const [gps, setGps] = useState<{ lat: number; lng: number; heading: number | null } | null>(null);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [showNotifs, setShowNotifs] = useState(false);
  const [toast, setToast] = useState<{ text: string; type: 'ok' | 'err' } | null>(null);
  const [podOrder, setPodOrder] = useState<OrderView | null>(null);
  const [podNote, setPodNote] = useState('');
  const [podCash, setPodCash] = useState('');
  const [podPhoto, setPodPhoto] = useState<string | null>(null);
  const [podBusy, setPodBusy] = useState(false);
  const [podPreview, setPodPreview] = useState<{ src: string; alt: string } | null>(null);

  const watchRef = useRef<number | null>(null);
  const autoNavRef = useRef(false);
  const locationTargetRef = useRef<{ id: string; status: string } | null>(null);

  const showToast = useCallback((text: string, type: 'ok' | 'err' = 'ok') => {
    setToast({ text, type });
    window.setTimeout(() => setToast(null), 2800);
  }, []);

  const openQ = useQuery({
    queryKey: ['rider-board', 'open'],
    queryFn: () => api<{ items: OrderView[] }>('/api/orders/rider/board?board=open'),
    refetchInterval: 8000,
  });
  const activeQ = useQuery({
    queryKey: ['rider-board', 'active'],
    queryFn: () => api<{ items: OrderView[] }>('/api/orders/rider/board?board=active'),
    refetchInterval: 5000,
  });
  const historyQ = useQuery({
    queryKey: ['rider-board', 'history'],
    queryFn: () => api<{ items: OrderView[] }>('/api/orders/rider/board?board=history'),
    refetchInterval: 15000,
  });
  const notifsQ = useQuery({
    queryKey: ['notifications'],
    queryFn: () => api<{ notifications: NotificationView[] }>('/api/notifications'),
    refetchInterval: 10000,
  });
  const mapsQ = useQuery({
    queryKey: ['maps-config'],
    queryFn: () => api<{ config: { store: { lat: number; lng: number; name: string } } }>('/api/settings/maps'),
    staleTime: 60_000,
  });

  const available = openQ.data?.items ?? [];
  const mine = activeQ.data?.items ?? [];
  const done = historyQ.data?.items ?? [];
  const notifications = notifsQ.data?.notifications ?? [];
  const unreadNotifs = notifications.filter((n) => !n.read).length;
  const store = mapsQ.data?.config.store ?? null;
  const loading = openQ.isLoading || activeQ.isLoading;

  const invalidateBoards = () => {
    void qc.invalidateQueries({ queryKey: ['rider-board'] });
  };

  const activeOrder = useMemo(() => {
    if (activeId) {
      return (
        mine.find((o) => o.id === activeId) ||
        available.find((o) => o.id === activeId) ||
        done.find((o) => o.id === activeId) ||
        null
      );
    }
    return mine.find((o) => o.status === 'Out for Delivery') || mine[0] || null;
  }, [activeId, mine, available, done]);

  useEffect(() => {
    locationTargetRef.current = activeOrder
      ? { id: activeOrder.id, status: activeOrder.status }
      : null;
  }, [activeOrder]);

  useEffect(() => {
    if (mine.length && !activeId) {
      const out = mine.find((o) => o.status === 'Out for Delivery');
      setActiveId((out || mine[0]).id);
    }
  }, [mine, activeId]);

  useEffect(() => {
    const job = searchParams.get('job');
    if (job) {
      setActiveId(job);
      setTab('active');
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const stopGps = useCallback(() => {
    if (watchRef.current != null) {
      navigator.geolocation.clearWatch(watchRef.current);
      watchRef.current = null;
    }
    setSharing(false);
  }, []);

  const startGps = useCallback(() => {
    if (!navigator.geolocation) {
      setGpsError('Geolocation not supported on this device');
      return;
    }
    if (watchRef.current != null) return;
    setSharing(true);
    setGpsError(null);
    watchRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        const next = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          heading: Number.isFinite(pos.coords.heading) ? Number(pos.coords.heading) : null,
        };
        setGps(next);
        const target = locationTargetRef.current;
        if (target && ['Assigned', 'Accepted', 'Out for Delivery'].includes(target.status)) {
          void api(`/api/orders/${target.id}/location`, {
            method: 'POST',
            json: {
              lat: next.lat,
              lng: next.lng,
              heading: next.heading,
              speed: pos.coords.speed,
            },
          }).catch(() => null);
        }
      },
      (err) => {
        setGpsError(err.message || 'GPS permission denied');
        setSharing(false);
        watchRef.current = null;
      },
      { enableHighAccuracy: true, maximumAge: 3000, timeout: 15000 },
    );
  }, []);

  useEffect(() => () => stopGps(), [stopGps]);

  useEffect(() => {
    const delivering = mine.some((o) => o.status === 'Out for Delivery');
    if (delivering && !sharing) startGps();
    if (delivering && !autoNavRef.current) {
      autoNavRef.current = true;
      setNavOpen(true);
      setFollow(true);
    }
  }, [mine, sharing, startGps]);

  const activeDest = useMemo(() => navDestination(activeOrder, store), [activeOrder, store]);

  const routeQ = useQuery({
    queryKey: ['rider-route', activeOrder?.id, activeDest?.kind, gps?.lat, gps?.lng, activeDest?.lat],
    queryFn: () =>
      api<{ route: { distanceMeters: number; durationSeconds: number; geometry: GeoJSON.LineString } }>(
        '/api/maps/route',
        { method: 'POST', json: { from: gps, to: activeDest } },
      ),
    enabled: !!gps && !!activeDest,
    refetchInterval: 12000,
  });

  const claim = useMutation({
    mutationFn: (id: string) => api(`/api/orders/${id}/claim`, { method: 'POST' }),
    onSuccess: (_d, id) => {
      showToast('Job claimed');
      setTab('active');
      setActiveId(id);
      invalidateBoards();
    },
    onError: (e) => showToast(e instanceof ApiError ? e.message : 'Claim failed', 'err'),
  });

  const decline = useMutation({
    mutationFn: (id: string) =>
      api(`/api/orders/${id}/decline`, {
        method: 'POST',
        json: { reason: 'Unable to take this job right now' },
      }),
    onSuccess: () => {
      showToast('Job declined');
      invalidateBoards();
    },
    onError: (e) => showToast(e instanceof ApiError ? e.message : 'Decline failed', 'err'),
  });

  const accept = useMutation({
    mutationFn: (id: string) => api(`/api/orders/${id}/accept`, { method: 'POST' }),
    onSuccess: () => {
      showToast('Delivery accepted');
      invalidateBoards();
    },
    onError: (e) => showToast(e instanceof ApiError ? e.message : 'Accept failed', 'err'),
  });

  const startDelivery = useMutation({
    mutationFn: (id: string) => api(`/api/orders/${id}/out-for-delivery`, { method: 'POST' }),
    onSuccess: (_d, id) => {
      showToast('Delivery started');
      setActiveId(id);
      startGps();
      setNavOpen(true);
      setFollow(true);
      invalidateBoards();
    },
    onError: (e) => showToast(e instanceof ApiError ? e.message : 'Could not start', 'err'),
  });

  const advanceLeg = useMutation({
    mutationFn: ({ id, tripLeg }: { id: string; tripLeg: TripLeg }) =>
      api(`/api/orders/${id}/trip-leg`, { method: 'POST', json: { tripLeg } }),
    onSuccess: (_d, vars) => {
      showToast(vars.tripLeg === 'to_station' ? 'Heading to station' : 'Returning to customer');
      setActiveId(vars.id);
      setNavOpen(true);
      setFollow(true);
      invalidateBoards();
    },
    onError: (e) => showToast(e instanceof ApiError ? e.message : 'Could not advance trip', 'err'),
  });

  const markNotif = useMutation({
    mutationFn: (id: string) => api(`/api/notifications/${id}/read`, { method: 'POST' }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['notifications'] }),
  });
  const markAllNotifs = useMutation({
    mutationFn: () => api('/api/notifications/read-all', { method: 'POST' }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['notifications'] }),
  });

  async function submitPod() {
    if (!podOrder) return;
    setPodBusy(true);
    try {
      const form = new FormData();
      if (podNote) form.append('note', podNote);
      if (podCash !== '') {
        form.append('codCollectedCentavos', String(Math.round(Number(podCash) * 100)));
      }
      if (podPhoto) {
        form.append('photo', dataUrlToFile(podPhoto, `pod-${podOrder.id}.jpg`));
      }
      await apiForm(`/api/orders/${podOrder.id}/pod`, form);
      showToast(`${podOrder.orderNumber} delivered`);
      setPodOrder(null);
      setNavOpen(false);
      invalidateBoards();
    } catch (e) {
      showToast(e instanceof ApiError ? e.message : 'POD failed', 'err');
    } finally {
      setPodBusy(false);
    }
  }

  function openPod(order: OrderView) {
    const pay = payLabel(order);
    setPodOrder(order);
    setPodNote('');
    setPodCash(pay.tone === 'cod' ? String((order.totalCentavos / 100).toFixed(2)) : '');
    setPodPhoto(null);
  }

  function openNavigation(order: OrderView) {
    setActiveId(order.id);
    setFollow(true);
    setNavOpen(true);
    if (!sharing) startGps();
  }

  const list = tab === 'open' ? available : tab === 'active' ? mine : done;
  const navigating = navOpen && Boolean(activeOrder);
  const route = routeQ.data?.route;

  const navBearing = useMemo(() => {
    if (!gps) return 0;
    if (gps.heading != null && Number.isFinite(gps.heading)) return gps.heading;
    const coords = route?.geometry?.coordinates;
    if (coords && coords.length >= 2) {
      // Point along the route a bit ahead of the rider
      const ahead = coords[Math.min(3, coords.length - 1)];
      return bearingDeg(gps, { lng: ahead[0], lat: ahead[1] });
    }
    if (activeDest) return bearingDeg(gps, activeDest);
    return 0;
  }, [gps?.lat, gps?.lng, gps?.heading, route?.geometry, activeDest?.lat, activeDest?.lng]);

  const markers = [
    gps
      ? {
          id: 'rider',
          lat: gps.lat,
          lng: gps.lng,
          html: riderArrowHtml(navigating && follow, navBearing),
        }
      : null,
    activeDest
      ? {
          id: 'dest',
          lat: activeDest.lat,
          lng: activeDest.lng,
          html: dropHtml,
        }
      : null,
  ].filter(Boolean) as Array<{ id: string; lat: number; lng: number; html: string }>;

  const followCamera = useMemo(() => {
    if (!(navigating && follow && gps)) return null;
    return {
      lat: gps.lat,
      lng: gps.lng,
      bearing: navBearing,
      pitch: 62,
      zoom: 17.8,
      bottomBias: 0.3,
    };
  }, [navigating, follow, gps?.lat, gps?.lng, navBearing]);

  const flyTo = useMemo(() => {
    if (navigating) return null;
    if (activeDest) {
      return { lat: activeDest.lat, lng: activeDest.lng, zoom: 14.5, bearing: 0, pitch: 0 };
    }
    return null;
  }, [navigating, activeDest?.lat, activeDest?.lng, activeOrder?.id]);

  const fitPoints = useMemo(
    () => (navigating && !follow ? [gps, activeDest] : null),
    [navigating, follow, gps?.lat, gps?.lng, activeDest?.lat, activeDest?.lng],
  );

  const mapsUrl = activeDest
    ? `https://www.google.com/maps/dir/?api=1&destination=${activeDest.lat},${activeDest.lng}&travelmode=driving`
    : null;

  const destKindLabel =
    activeDest?.kind === 'station' ? 'Station' : activeDest?.kind === 'pickup' ? 'Pickup' : 'Drop-off';

  return (
    <div
      className={`relative h-dvh w-full overflow-hidden ${
        navigating ? 'bg-[#eef1f3] text-slate-900' : 'bg-[#07111f] text-white'
      }`}
    >
      {!navigating ? (
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,_rgba(13,61,130,0.35),_transparent_55%),radial-gradient(ellipse_at_bottom_right,_rgba(26,143,199,0.18),_transparent_45%)]" />
      ) : null}

      <div className="absolute inset-0">
        <MapView
          className="h-full w-full rounded-none border-0"
          center={gps ? [gps.lng, gps.lat] : store ? [store.lng, store.lat] : undefined}
          zoom={14}
          markers={markers}
          routeGeoJson={route?.geometry ?? null}
          routeColor="#1AC6FF"
          showControls={false}
          flyTo={flyTo}
          followCamera={followCamera}
          fitPoints={fitPoints}
          onUserInteract={() => {
            if (navigating) setFollow(false);
          }}
        />
      </div>

      {!navigating ? (
        <header className="absolute inset-x-0 top-0 z-[1000] p-3 sm:p-4">
          <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#0b1628]/80 px-3 py-2.5 shadow-2xl backdrop-blur-xl">
            <div className="flex min-w-0 items-center gap-3">
              <div className="grid h-10 w-10 place-items-center rounded-xl bg-gradient-to-br from-[#1a8fc7] to-[#0d3d82] shadow-lg shadow-sky-500/25">
                <Bike size={20} />
              </div>
              <div className="min-w-0">
                <p className="truncate font-display text-sm font-bold tracking-tight">
                  {user?.fullName || 'Rider'}
                </p>
                <p className="flex items-center gap-1 text-[11px] text-white/50">
                  <span
                    className={`inline-block h-1.5 w-1.5 rounded-full ${
                      sharing ? 'animate-pulse bg-emerald-400' : 'bg-white/30'
                    }`}
                  />
                  {sharing ? 'Live location sharing' : 'Location idle'} · AguaDoc Rider
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowNotifs((v) => !v)}
                className="relative rounded-xl p-2 text-white/70 transition hover:bg-white/10 hover:text-white"
                aria-label="Notifications"
              >
                <Bell size={16} />
                {unreadNotifs > 0 ? (
                  <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] font-bold text-white">
                    {unreadNotifs}
                  </span>
                ) : null}
              </button>
              <button
                type="button"
                onClick={() => invalidateBoards()}
                className="rounded-xl p-2 text-white/70 transition hover:bg-white/10 hover:text-white"
                aria-label="Refresh"
              >
                <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
              </button>
              <button
                type="button"
                onClick={sharing ? stopGps : startGps}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition ${
                  sharing
                    ? 'bg-emerald-500/20 text-emerald-200 ring-1 ring-emerald-400/40'
                    : 'bg-white/10 text-white/80 hover:bg-white/15'
                }`}
              >
                <Radio size={14} />
                {sharing ? 'Sharing' : 'Share GPS'}
              </button>
              <button
                type="button"
                onClick={() => logout()}
                className="rounded-xl p-2 text-white/60 transition hover:bg-white/10 hover:text-white"
                aria-label="Log out"
              >
                <LogOut size={16} />
              </button>
            </div>
          </div>
          {gpsError ? (
            <p className="mx-auto mt-2 max-w-3xl rounded-xl bg-red-500/20 px-3 py-2 text-center text-xs text-red-100 ring-1 ring-red-400/30">
              {gpsError}
            </p>
          ) : null}
        </header>
      ) : null}

      {navigating ? (
        <div className="absolute inset-x-0 top-0 z-[1000] px-3 pt-3">
          <div className="mx-auto flex max-w-xl items-center gap-3 rounded-2xl bg-[#188038] px-4 py-3 text-white shadow-[0_10px_28px_rgba(24,128,56,0.35)]">
            <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-white/15">
              <Navigation size={22} />
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[17px] font-bold leading-tight tracking-tight">
                {route ? formatEta(route.durationSeconds) : 'Getting route…'}
                {activeDest ? ` · ${destKindLabel}` : ''}
              </p>
              <p className="truncate text-sm text-white/85">
                {activeOrder?.orderNumber} · {activeDest?.label || 'Destination'}
              </p>
            </div>
            {mapsUrl ? (
              <a
                href={mapsUrl}
                target="_blank"
                rel="noreferrer"
                className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white text-slate-700 shadow-sm"
                aria-label="Open Google Maps"
              >
                <ExternalLink size={16} />
              </a>
            ) : null}
          </div>
          {gpsError ? (
            <p className="mx-auto mt-2 max-w-xl rounded-xl bg-red-50 px-3 py-2 text-center text-xs font-medium text-red-700 ring-1 ring-red-200">
              {gpsError}
            </p>
          ) : null}
          {!gps && !gpsError ? (
            <p className="mx-auto mt-2 max-w-xl rounded-xl bg-white/90 px-3 py-2 text-center text-xs font-medium text-slate-600 shadow-sm">
              Waiting for GPS so we can draw your route…
            </p>
          ) : null}
        </div>
      ) : null}

      {navigating && follow && activeDest ? (
        <div className="pointer-events-none absolute inset-x-0 bottom-[9.5rem] z-[999] flex justify-center px-4">
          <div className="rounded-full bg-black/75 px-3.5 py-1.5 text-xs font-semibold text-white shadow-lg backdrop-blur-sm">
            {destKindLabel}: {activeDest.label}
          </div>
        </div>
      ) : null}

      {navigating && !follow ? (
        <button
          type="button"
          onClick={() => setFollow(true)}
          className="absolute bottom-40 left-1/2 z-[1000] inline-flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-[#1AC6FF] px-4 py-2.5 text-sm font-bold text-[#042033] shadow-[0_8px_24px_rgba(26,198,255,0.45)]"
        >
          <LocateFixed size={16} /> Re-center on path
        </button>
      ) : null}

      {navigating ? (
        <div className="absolute inset-x-0 bottom-0 z-[1000] px-3 pb-3">
          {activeOrder && isRefill(activeOrder) && activeOrder.status === 'Out for Delivery' ? (
            <div className="mx-auto mb-2 max-w-xl rounded-2xl bg-white/95 px-3 py-2.5 shadow-lg ring-1 ring-slate-200">
              <p className="mb-2 text-[10px] font-bold uppercase tracking-wide text-slate-400">
                Refill round-trip · {activeDest?.label || 'Next stop'}
              </p>
              <div className="flex gap-1">
                {REFILL_LEGS.map((step, idx) => {
                  const current = activeOrder.tripLeg || 'pickup';
                  const curIdx = REFILL_LEGS.findIndex((s) => s.id === current);
                  const doneStep = idx < curIdx;
                  const activeStep = idx === curIdx;
                  return (
                    <div
                      key={step.id}
                      className={`flex-1 rounded-lg px-1.5 py-1.5 text-center ${
                        activeStep
                          ? 'bg-emerald-600 text-white'
                          : doneStep
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-slate-100 text-slate-400'
                      }`}
                    >
                      <p className="text-[10px] font-bold leading-tight">
                        {idx + 1}. {step.label}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}

          <div className="mx-auto flex max-w-xl items-center gap-3 rounded-2xl bg-white px-3 py-3 shadow-[0_-8px_30px_rgba(15,42,74,0.12)]">
            <button
              type="button"
              onClick={() => setNavOpen(false)}
              className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-slate-500 hover:bg-slate-100"
              aria-label="Close navigation"
            >
              <X size={22} />
            </button>
            <div className="min-w-0 flex-1 text-center">
              <p className="text-[22px] font-bold leading-none text-emerald-700">
                {route ? formatEta(route.durationSeconds) : '—'}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {route ? formatKm(route.distanceMeters) : 'No route yet'}
                {activeDest ? ` · ${destKindLabel}` : ''}
              </p>
            </div>
            {mapsUrl ? (
              <a
                href={mapsUrl}
                target="_blank"
                rel="noreferrer"
                className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-slate-500 hover:bg-slate-100"
                aria-label="External maps"
              >
                <ExternalLink size={18} />
              </a>
            ) : (
              <span className="h-11 w-11" />
            )}
          </div>

          {activeOrder?.status === 'Out for Delivery' ? (
            <div className="mx-auto mt-2 max-w-xl">
              {isRefill(activeOrder) && (activeOrder.tripLeg || 'pickup') === 'pickup' ? (
                <button
                  type="button"
                  disabled={advanceLeg.isPending}
                  onClick={() => advanceLeg.mutate({ id: activeOrder.id, tripLeg: 'to_station' })}
                  className="w-full rounded-xl bg-sky-600 px-3 py-2.5 text-xs font-bold text-white disabled:opacity-60"
                >
                  Container collected · go to station
                </button>
              ) : null}
              {isRefill(activeOrder) && activeOrder.tripLeg === 'to_station' ? (
                <button
                  type="button"
                  disabled={advanceLeg.isPending}
                  onClick={() => advanceLeg.mutate({ id: activeOrder.id, tripLeg: 'deliver' })}
                  className="w-full rounded-xl bg-violet-600 px-3 py-2.5 text-xs font-bold text-white disabled:opacity-60"
                >
                  Refilled · return to customer
                </button>
              ) : null}
              {(!isRefill(activeOrder) || activeOrder.tripLeg === 'deliver') ? (
                <button
                  type="button"
                  onClick={() => openPod(activeOrder)}
                  className="w-full rounded-xl bg-slate-900 px-3 py-2.5 text-xs font-bold text-white"
                >
                  Mark delivered
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {!navigating ? (
        <div className="absolute inset-x-0 bottom-0 z-[1000]">
          <div className="mx-auto max-w-3xl rounded-t-3xl border border-white/10 bg-[#0b1628]/92 shadow-[0_-20px_60px_rgba(0,0,0,.45)] backdrop-blur-2xl">
            <div className="mx-auto mt-2 h-1 w-10 rounded-full bg-white/20" />

            <div className="flex gap-1 px-3 pt-3">
              {(
                [
                  { id: 'active' as const, label: 'Mine', count: mine.length, icon: Navigation },
                  { id: 'open' as const, label: 'Open', count: available.length, icon: Handshake },
                  { id: 'history' as const, label: 'Done', count: done.length, icon: CheckCircle2 },
                ] as const
              ).map(({ id, label, count, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTab(id)}
                  className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl px-2 py-2.5 text-xs font-semibold transition ${
                    tab === id
                      ? 'bg-gradient-to-r from-[#1560b8] to-[#0d3d82] text-white shadow-lg shadow-sky-900/30'
                      : 'text-white/55 hover:bg-white/5 hover:text-white/80'
                  }`}
                >
                  <Icon size={14} />
                  {label}
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] ${
                      tab === id ? 'bg-white/20' : 'bg-white/10'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              ))}
            </div>

            <div className="max-h-[42vh] space-y-2 overflow-y-auto overscroll-contain px-3 pb-5 pt-3">
              {loading ? <p className="py-8 text-center text-sm text-white/40">Loading jobs…</p> : null}
              {!loading && list.length === 0 ? (
                <div className="py-10 text-center">
                  <MapPin className="mx-auto mb-2 text-white/25" size={28} />
                  <p className="text-sm text-white/45">
                    {tab === 'active' && 'No deliveries yet — claim Open jobs or wait for dispatch'}
                    {tab === 'open' && 'No open jobs right now'}
                    {tab === 'history' && 'No completed deliveries yet'}
                  </p>
                </div>
              ) : null}

              {list.map((order) => {
                const selected = activeOrder?.id === order.id;
                const pay = payLabel(order);
                const dest = navDestination(order, store);
                const extMaps = dest
                  ? `https://www.google.com/maps/dir/?api=1&destination=${dest.lat},${dest.lng}&travelmode=driving`
                  : null;
                return (
                  <article
                    key={order.id}
                    className={`rounded-2xl border p-3.5 transition ${
                      selected
                        ? 'border-sky-400/40 bg-sky-500/10 shadow-lg shadow-sky-900/20'
                        : 'border-white/8 bg-white/5 hover:border-white/15 hover:bg-white/[0.07]'
                    }`}
                  >
                    <button
                      type="button"
                      className="flex w-full items-start gap-3 text-left"
                      onClick={() => setActiveId(order.id)}
                    >
                      <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-white/10">
                        <Package size={18} className="text-sky-300" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="truncate font-semibold tracking-tight">{order.orderNumber}</p>
                          <span
                            className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                              STATUS_PILL[order.status] || STATUS_PILL.Pending
                            }`}
                          >
                            {order.status}
                          </span>
                          <span
                            className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                              pay.tone === 'paid'
                                ? 'bg-emerald-500/20 text-emerald-100 ring-1 ring-emerald-400/30'
                                : pay.tone === 'cod'
                                  ? 'bg-amber-500/20 text-amber-100 ring-1 ring-amber-400/30'
                                  : 'bg-white/10 text-white/70'
                            }`}
                          >
                            {pay.text}
                          </span>
                        </div>
                        <p className="mt-0.5 truncate text-xs text-white/55">
                          {order.customerName || 'Customer'} ·{' '}
                          {order.lines.map((l) => `${l.productName} ×${l.quantity}`).join(', ')} ·{' '}
                          {formatPHP(order.totalCentavos)}
                        </p>
                        <p className="mt-1 flex items-start gap-1 text-xs text-white/40">
                          <MapPin size={12} className="mt-0.5 shrink-0" />
                          <span className="line-clamp-2">{order.address || 'Walk-in / no pin'}</span>
                        </p>
                        {isRefill(order) ? (
                          <p className="mt-1 text-[11px] font-semibold text-amber-200/90">
                            Round-trip refill
                            {order.status === 'Out for Delivery'
                              ? ` · ${tripLegLabel(order)}`
                              : ' · pickup → station → return'}
                          </p>
                        ) : null}
                        {order.notes ? (
                          <p className="mt-1 line-clamp-2 text-[11px] text-sky-100/70">Note: {order.notes}</p>
                        ) : null}
                        {tab === 'history' && order.status === 'Delivered' && order.podPhotoUrl ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setPodPreview({
                                src: mediaUrl(order.podPhotoUrl) ?? order.podPhotoUrl!,
                                alt: `Proof of delivery · ${order.orderNumber}`,
                              });
                            }}
                            className="mt-2 block w-full overflow-hidden rounded-xl border border-white/10 text-left"
                            aria-label={`Zoom proof of delivery for ${order.orderNumber}`}
                          >
                            <img
                              src={mediaUrl(order.podPhotoUrl) ?? order.podPhotoUrl}
                              alt={`POD ${order.orderNumber}`}
                              className="h-28 w-full object-cover"
                            />
                          </button>
                        ) : null}
                      </div>
                      <ChevronRight size={16} className="mt-1 shrink-0 text-white/25" />
                    </button>

                    <div className="mt-3 flex flex-wrap gap-2">
                      {order.customerPhone ? (
                        <a
                          href={`tel:${order.customerPhone}`}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-3 py-2 text-xs font-semibold text-white/80 transition hover:bg-white/15"
                        >
                          <Phone size={13} /> Call
                        </a>
                      ) : null}

                      {tab === 'open' ? (
                        <button
                          type="button"
                          disabled={claim.isPending}
                          onClick={() => claim.mutate(order.id)}
                          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-violet-500 to-indigo-600 px-3 py-2 text-xs font-bold text-white shadow-md disabled:opacity-60"
                        >
                          <Handshake size={14} /> Claim job
                        </button>
                      ) : null}

                      {tab === 'active' && order.status === 'Assigned' ? (
                        <button
                          type="button"
                          disabled={accept.isPending}
                          onClick={() => accept.mutate(order.id)}
                          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 px-3 py-2 text-xs font-bold text-white shadow-md shadow-sky-500/25 disabled:opacity-60"
                        >
                          <CheckCircle2 size={14} /> Accept delivery
                        </button>
                      ) : null}

                      {tab === 'active' && ['Assigned', 'Accepted'].includes(order.status) ? (
                        <button
                          type="button"
                          disabled={decline.isPending}
                          onClick={() => {
                            if (window.confirm(`Decline ${order.orderNumber}? It goes back to open jobs.`)) {
                              decline.mutate(order.id);
                            }
                          }}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-3 py-2 text-xs font-semibold text-rose-200 transition hover:bg-rose-500/20"
                        >
                          <Ban size={13} /> Decline
                        </button>
                      ) : null}

                      {tab === 'active' && order.status === 'Accepted' ? (
                        <button
                          type="button"
                          disabled={startDelivery.isPending}
                          onClick={() => startDelivery.mutate(order.id)}
                          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 px-3 py-2 text-xs font-bold text-white shadow-md shadow-emerald-500/25 disabled:opacity-60"
                        >
                          <Navigation size={14} />
                          {isRefill(order) ? 'Start pickup' : 'Start delivery'}
                        </button>
                      ) : null}

                      {tab === 'active' &&
                      order.status === 'Out for Delivery' &&
                      isRefill(order) &&
                      (order.tripLeg || 'pickup') === 'pickup' ? (
                        <button
                          type="button"
                          disabled={advanceLeg.isPending}
                          onClick={() => advanceLeg.mutate({ id: order.id, tripLeg: 'to_station' })}
                          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-sky-500 px-3 py-2 text-xs font-bold text-white disabled:opacity-60"
                        >
                          Container collected
                        </button>
                      ) : null}

                      {tab === 'active' &&
                      order.status === 'Out for Delivery' &&
                      isRefill(order) &&
                      order.tripLeg === 'to_station' ? (
                        <button
                          type="button"
                          disabled={advanceLeg.isPending}
                          onClick={() => advanceLeg.mutate({ id: order.id, tripLeg: 'deliver' })}
                          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-violet-500 px-3 py-2 text-xs font-bold text-white disabled:opacity-60"
                        >
                          Refilled · return
                        </button>
                      ) : null}

                      {tab === 'active' &&
                      order.status === 'Out for Delivery' &&
                      (!isRefill(order) || order.tripLeg === 'deliver') ? (
                        <button
                          type="button"
                          onClick={() => openPod(order)}
                          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-white to-slate-100 px-3 py-2 text-xs font-bold text-slate-900"
                        >
                          <CheckCircle2 size={14} /> Mark delivered
                        </button>
                      ) : null}

                      {dest && tab !== 'open' ? (
                        <button
                          type="button"
                          onClick={() => openNavigation(order)}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-3 py-2 text-xs font-semibold text-white/80 transition hover:bg-white/15"
                        >
                          <Navigation size={13} /> Navigate
                        </button>
                      ) : null}
                      {extMaps ? (
                        <a
                          href={extMaps}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-3 py-2 text-xs font-semibold text-white/80 transition hover:bg-white/15"
                        >
                          <ExternalLink size={13} /> Maps
                        </a>
                      ) : null}
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        </div>
      ) : null}

      {showNotifs && !navigating ? (
        <div className="absolute right-3 top-20 z-[1100] w-[min(100%-1.5rem,22rem)] overflow-hidden rounded-2xl border border-white/10 bg-[#0b1628]/95 shadow-2xl backdrop-blur-xl">
          <div className="flex items-center justify-between border-b border-white/10 px-3 py-2.5">
            <p className="text-sm font-semibold">Notifications</p>
            <div className="flex items-center gap-1">
              {unreadNotifs > 0 ? (
                <button
                  type="button"
                  className="rounded-lg px-2 py-1 text-[11px] text-sky-200 hover:bg-white/10"
                  onClick={() => markAllNotifs.mutate()}
                >
                  Mark all read
                </button>
              ) : null}
              <button
                type="button"
                className="rounded-lg p-1.5 text-white/50 hover:bg-white/10"
                onClick={() => setShowNotifs(false)}
              >
                <X size={14} />
              </button>
            </div>
          </div>
          <div className="max-h-64 overflow-y-auto">
            {notifications.length === 0 ? (
              <p className="px-3 py-6 text-center text-xs text-white/40">No notifications yet</p>
            ) : (
              notifications.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  className={`block w-full border-b border-white/5 px-3 py-2.5 text-left text-xs ${
                    n.read ? 'text-white/45' : 'bg-sky-500/10 text-white/90'
                  }`}
                  onClick={() => !n.read && markNotif.mutate(n.id)}
                >
                  <span className="font-semibold">{n.title}</span>
                  <span className="mt-0.5 block text-white/50">{n.body}</span>
                </button>
              ))
            )}
          </div>
        </div>
      ) : null}

      {podOrder ? (
        <div className="absolute inset-0 z-[1200] flex items-end justify-center bg-black/55 p-3 sm:items-center">
          <div className="w-full max-w-md overflow-hidden rounded-2xl bg-white text-slate-900 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
              <div>
                <p className="text-sm font-bold">Proof of delivery</p>
                <p className="text-xs text-slate-500">
                  {podOrder.orderNumber} · {podOrder.customerName || 'Customer'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPodOrder(null)}
                className="rounded-full p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X size={16} />
              </button>
            </div>
            <div className="space-y-3 px-4 py-3">
              {payLabel(podOrder).tone === 'cod' ? (
                <label className="block">
                  <span className="mb-1 block text-xs font-semibold text-slate-600">Cash collected (₱)</span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={podCash}
                    onChange={(e) => setPodCash(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-sky-400"
                    placeholder={String((podOrder.totalCentavos / 100).toFixed(2))}
                  />
                </label>
              ) : null}
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-slate-600">Delivery note (optional)</span>
                <textarea
                  value={podNote}
                  onChange={(e) => setPodNote(e.target.value)}
                  rows={2}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-sky-400"
                  placeholder="Gate code, left with guard, etc."
                />
              </label>
              <PodCameraCapture
                photo={podPhoto}
                onCapture={setPodPhoto}
                onClear={() => setPodPhoto(null)}
                onPreview={(src) =>
                  setPodPreview({
                    src,
                    alt: `Proof of delivery · ${podOrder.orderNumber}`,
                  })
                }
              />
            </div>
            <div className="flex gap-2 border-t border-slate-100 px-4 py-3">
              <button
                type="button"
                onClick={() => setPodOrder(null)}
                className="flex-1 rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-semibold text-slate-600"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={podBusy || !podPhoto}
                onClick={() => void submitPod()}
                className="flex-1 rounded-xl bg-[#0d3d82] px-3 py-2.5 text-sm font-bold text-white disabled:opacity-50"
              >
                {podBusy ? 'Submitting…' : 'Confirm delivered'}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {podPreview ? (
        <PodImageModal
          src={podPreview.src}
          alt={podPreview.alt}
          onClose={() => setPodPreview(null)}
        />
      ) : null}

      {toast ? (
        <div
          className={`absolute left-1/2 top-24 z-[1300] -translate-x-1/2 rounded-full px-4 py-2 text-xs font-semibold shadow-xl ${
            toast.type === 'err' ? 'bg-rose-600 text-white' : 'bg-emerald-600 text-white'
          }`}
        >
          {toast.text}
        </div>
      ) : null}
    </div>
  );
}
