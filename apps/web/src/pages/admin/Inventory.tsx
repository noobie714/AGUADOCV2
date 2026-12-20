import { FormEvent, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { InventorySkuView, TankView } from '@aguadoc/shared';
import { api } from '@/lib/api';
import { Badge, Button, Card, Input, PageHeader, Select, Spinner, Textarea } from '@/components/ui';

export function AdminInventoryPage() {
  const qc = useQueryClient();
  const tank = useQuery({
    queryKey: ['tank'],
    queryFn: () => api<{ tank: TankView }>('/api/inventory/tank'),
  });
  const skus = useQuery({
    queryKey: ['skus'],
    queryFn: () => api<{ skus: InventorySkuView[] }>('/api/inventory/skus'),
  });
  const [logPage, setLogPage] = useState(1);
  const logs = useQuery({
    queryKey: ['restock-logs', logPage],
    queryFn: () =>
      api<{
        logs: Array<{
          id: string;
          skuName: string;
          quantityDelta: number;
          notes: string | null;
          createdAt: string;
        }>;
        page: number;
        totalPages: number;
        total: number;
      }>(`/api/inventory/restock-logs?page=${logPage}&pageSize=15`),
  });

  const [restock, setRestock] = useState({ skuId: '', quantityDelta: 10, notes: '' });
  const [tankForm, setTankForm] = useState({
    currentLiters: '',
    readyGallonsSlim: '',
    readyGallonsSquare: '',
    readyGallonsRound: '',
  });
  const [tankError, setTankError] = useState('');

  const saveTank = useMutation({
    mutationFn: () => {
      const capacity = tank.data?.tank.capacityLiters ?? 0;
      const current = tankForm.currentLiters ? Number(tankForm.currentLiters) : undefined;
      if (current != null && Number.isFinite(current) && current > capacity) {
        throw new Error(`Current liters cannot exceed capacity (${capacity} L)`);
      }
      const parseReady = (raw: string) => {
        const t = raw.trim();
        if (t === '') return undefined;
        const n = Number(t);
        return Number.isFinite(n) ? n : undefined;
      };
      const slim = parseReady(tankForm.readyGallonsSlim);
      const square = parseReady(tankForm.readyGallonsSquare);
      const round = parseReady(tankForm.readyGallonsRound);
      return api('/api/inventory/tank', {
        method: 'PATCH',
        json: {
          ...(current != null && Number.isFinite(current) ? { currentLiters: current } : {}),
          ...(slim != null ? { readyGallonsSlim: slim } : {}),
          ...(square != null ? { readyGallonsSquare: square } : {}),
          ...(round != null ? { readyGallonsRound: round } : {}),
        },
      });
    },
    onSuccess: () => {
      setTankError('');
      setTankForm({
        currentLiters: '',
        readyGallonsSlim: '',
        readyGallonsSquare: '',
        readyGallonsRound: '',
      });
      void qc.invalidateQueries({ queryKey: ['tank'] });
      void qc.invalidateQueries({ queryKey: ['inventory-tank'] });
    },
    onError: (err) => {
      setTankError(err instanceof Error ? err.message : 'Could not update tank');
    },
  });

  const doRestock = useMutation({
    mutationFn: () =>
      api('/api/inventory/restock', {
        method: 'POST',
        json: {
          skuId: restock.skuId,
          quantityDelta: Number(restock.quantityDelta),
          notes: restock.notes || null,
        },
      }),
    onSuccess: () => {
      setLogPage(1);
      qc.invalidateQueries({ queryKey: ['skus'] });
      qc.invalidateQueries({ queryKey: ['restock-logs'] });
    },
  });

  const repairConsumes = useMutation({
    mutationFn: () =>
      api<{ checked: number; repaired: number }>('/api/inventory/repair-consumes', { method: 'POST' }),
    onSuccess: () => {
      setLogPage(1);
      qc.invalidateQueries({ queryKey: ['skus'] });
      qc.invalidateQueries({ queryKey: ['restock-logs'] });
    },
  });

  if (tank.isLoading || skus.isLoading) return <Spinner />;

  const fillPct = tank.data
    ? Math.min(100, Math.round((tank.data.tank.currentLiters / Math.max(1, tank.data.tank.capacityLiters)) * 100))
    : 0;

  return (
    <div>
      <PageHeader
        eyebrow="Operations"
        title="Inventory & stocks"
        subtitle="Monitor tank levels, SKU quantities, and restock activity."
        action={
          <Button
            variant="secondary"
            disabled={repairConsumes.isPending}
            onClick={() => repairConsumes.mutate()}
          >
            {repairConsumes.isPending
              ? 'Repairing…'
              : repairConsumes.data
                ? `Repaired ${repairConsumes.data.repaired}/${repairConsumes.data.checked}`
                : 'Repair caps/seals'}
          </Button>
        }
      />

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="admin-section-title">Station tank</h2>
              <p className="mt-0.5 text-xs text-muted">Live capacity snapshot</p>
            </div>
            <Badge tone={fillPct < 25 ? 'warn' : 'tide'}>{fillPct}% full</Badge>
          </div>
          <div className="mt-4 h-2.5 overflow-hidden rounded-full bg-[#eef4ff]">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#0d3d82] to-[#1a8fc7] transition-all"
              style={{ width: `${fillPct}%` }}
            />
          </div>
          <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
            {(
              [
                ['Current', `${tank.data?.tank.currentLiters} L`],
                ['Capacity', `${tank.data?.tank.capacityLiters} L`],
                ['L / gallon', String(tank.data?.tank.litersPerGallon)],
                ['Ready total', String(tank.data?.tank.readyGallons ?? 0)],
              ] as const
            ).map(([label, value]) => (
              <div key={label} className="rounded-xl border border-[#eef3f9] bg-[#f8fbfe] p-3">
                <div className="text-xs font-semibold uppercase tracking-wide text-muted">{label}</div>
                <div className="mt-1 font-display text-2xl font-semibold text-[#0a2540]">{value}</div>
              </div>
            ))}
          </div>

          <div className="mt-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted">Ready gallons</p>
            <div className="mt-2 grid gap-2">
              {(
                [
                  ['Slim containers', tank.data?.tank.readyGallonsSlim ?? 0],
                  ['Square containers', tank.data?.tank.readyGallonsSquare ?? 0],
                  ['Round containers', tank.data?.tank.readyGallonsRound ?? 0],
                ] as const
              ).map(([label, value]) => (
                <div
                  key={label}
                  className="flex items-center justify-between rounded-xl border border-[#eef3f9] bg-[#f8fbfe] px-3 py-2.5 text-sm"
                >
                  <span className="font-medium text-[#0a2540]">{label}</span>
                  <span className="font-display text-lg font-semibold text-[#0d3d82]">{value}</span>
                </div>
              ))}
            </div>
          </div>

          <form
            className="mt-4 grid gap-3 sm:grid-cols-2"
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              saveTank.mutate();
            }}
          >
            <Input
              label={`Set current liters (max ${tank.data?.tank.capacityLiters ?? '—'} L)`}
              type="number"
              min={0}
              max={tank.data?.tank.capacityLiters}
              step="any"
              value={tankForm.currentLiters}
              onChange={(e) => {
                setTankError('');
                setTankForm({ ...tankForm, currentLiters: e.target.value });
              }}
            />
            <div className="hidden sm:block" />
            <Input
              label="Slim containers"
              type="number"
              min={0}
              step={1}
              placeholder={String(tank.data?.tank.readyGallonsSlim ?? 0)}
              value={tankForm.readyGallonsSlim}
              onChange={(e) => {
                setTankError('');
                setTankForm({ ...tankForm, readyGallonsSlim: e.target.value });
              }}
            />
            <Input
              label="Square containers"
              type="number"
              min={0}
              step={1}
              placeholder={String(tank.data?.tank.readyGallonsSquare ?? 0)}
              value={tankForm.readyGallonsSquare}
              onChange={(e) => {
                setTankError('');
                setTankForm({ ...tankForm, readyGallonsSquare: e.target.value });
              }}
            />
            <Input
              label="Round containers"
              type="number"
              min={0}
              step={1}
              placeholder={String(tank.data?.tank.readyGallonsRound ?? 0)}
              value={tankForm.readyGallonsRound}
              onChange={(e) => {
                setTankError('');
                setTankForm({ ...tankForm, readyGallonsRound: e.target.value });
              }}
            />
            <p className="text-xs text-muted sm:col-span-2">
              Increasing any ready-gallon count deducts from tank current (
              {tank.data?.tank.litersPerGallon ?? '—'} L per gallon). Lowering does not put water back
              into the tank.
            </p>
            {tankError ? <p className="text-sm text-rose-600 sm:col-span-2">{tankError}</p> : null}
            <Button type="submit" disabled={saveTank.isPending}>
              {saveTank.isPending ? 'Saving…' : 'Update'}
            </Button>
          </form>
        </Card>

        <Card>
          <h2 className="admin-section-title">Restock</h2>
          <p className="mt-0.5 text-xs text-muted">Add or deduct SKU quantities</p>
          <form
            className="mt-4 space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              doRestock.mutate();
            }}
          >
            <Select
              label="SKU"
              value={restock.skuId}
              onChange={(e) => setRestock({ ...restock, skuId: e.target.value })}
              required
            >
              <option value="">Select…</option>
              {skus.data?.skus.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.quantity})
                </option>
              ))}
            </Select>
            <Input
              label="Quantity delta (+/-)"
              type="number"
              value={restock.quantityDelta}
              onChange={(e) => setRestock({ ...restock, quantityDelta: Number(e.target.value) })}
            />
            <Textarea
              label="Notes"
              value={restock.notes}
              onChange={(e) => setRestock({ ...restock, notes: e.target.value })}
            />
            <Button type="submit" disabled={doRestock.isPending}>
              {doRestock.isPending ? 'Applying…' : 'Apply restock'}
            </Button>
          </form>
        </Card>
      </div>

      <h2 className="admin-section-title mt-8 mb-3">SKU levels</h2>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {skus.data?.skus.map((s) => {
          const low = s.quantity <= s.lowStockThreshold;
          return (
            <Card key={s.id} className={low ? '!border-amber-200 !bg-amber-50/40' : ''}>
              <div className="flex items-start justify-between gap-2">
                <div className="text-xs font-semibold uppercase tracking-wide text-muted">{s.category}</div>
                {low ? <Badge tone="warn">Low stock</Badge> : null}
              </div>
              <div className="mt-1 font-display text-xl font-semibold text-[#0a2540]">{s.name}</div>
              <div className="mt-3 text-2xl font-semibold text-[#0d3d82]">
                {s.quantity} <span className="text-sm font-normal text-muted">{s.unit}</span>
              </div>
              <p className="mt-1 text-xs text-muted">Threshold {s.lowStockThreshold}</p>
            </Card>
          );
        })}
      </div>

      <Card className="mt-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="admin-section-title">Activity log</h2>
          {logs.data?.total != null ? (
            <p className="text-xs text-muted">{logs.data.total} entries</p>
          ) : null}
        </div>
        <div className="mt-4 divide-y divide-[#eef3f9]">
          {logs.isLoading ? (
            <div className="py-6">
              <Spinner />
            </div>
          ) : (logs.data?.logs.length ?? 0) === 0 ? (
            <p className="py-6 text-center text-sm text-muted">No restock activity yet.</p>
          ) : null}
          {logs.data?.logs.map((l) => (
            <div key={l.id} className="flex justify-between gap-3 py-3 text-sm">
              <span>
                <span className="font-semibold text-[#0a2540]">{l.skuName}</span>
                <span className="text-muted">
                  : {l.quantityDelta > 0 ? '+' : ''}
                  {l.quantityDelta}
                  {l.notes ? ` · ${l.notes}` : ''}
                </span>
              </span>
              <span className="shrink-0 text-muted">{new Date(l.createdAt).toLocaleString('en-PH')}</span>
            </div>
          ))}
        </div>
        {(logs.data?.totalPages ?? 1) > 1 || logPage > 1 ? (
          <div className="mt-4 flex items-center justify-between gap-3 border-t border-[#eef3f9] pt-4">
            <Button
              variant="secondary"
              disabled={logPage <= 1 || logs.isFetching}
              onClick={() => setLogPage((p) => Math.max(1, p - 1))}
            >
              Previous
            </Button>
            <span className="text-sm text-muted">
              Page {logPage} / {logs.data?.totalPages ?? 1}
            </span>
            <Button
              variant="secondary"
              disabled={logPage >= (logs.data?.totalPages ?? 1) || logs.isFetching}
              onClick={() => setLogPage((p) => p + 1)}
            >
              Next
            </Button>
          </div>
        ) : null}
      </Card>
    </div>
  );
}
