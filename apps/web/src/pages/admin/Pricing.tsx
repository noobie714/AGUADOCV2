import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CatalogProduct } from '@aguadoc/shared';
import { ApiError, api } from '@/lib/api';
import { Badge, Button, Card, Input, PageHeader, Spinner } from '@/components/ui';
import { formatPHP } from '@/lib/format';

function kindLabel(kind: CatalogProduct['kind']) {
  return kind === 'refill' ? 'Refill' : 'New gallon';
}

function shapeLabel(shape: CatalogProduct['shape']) {
  if (shape === 'square') return 'Square';
  if (shape === 'round') return 'Round';
  return 'Slim';
}

export function AdminPricingPage() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ['catalog-products-all'],
    queryFn: () => api<{ products: CatalogProduct[] }>('/api/catalog/products/all'),
  });

  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [savedId, setSavedId] = useState<string | null>(null);

  useEffect(() => {
    if (!data?.products) return;
    const next: Record<string, string> = {};
    for (const p of data.products) {
      next[p.id] = (p.priceCentavos / 100).toFixed(2);
    }
    setDrafts(next);
  }, [data?.products]);

  const save = useMutation({
    mutationFn: ({ id, pricePesos }: { id: string; pricePesos: number }) =>
      api<{ product: CatalogProduct }>(`/api/catalog/products/${id}`, {
        method: 'PATCH',
        json: { priceCentavos: Math.round(pricePesos * 100) },
      }),
    onSuccess: (res) => {
      setError('');
      setSavedId(res.product.id);
      void qc.invalidateQueries({ queryKey: ['catalog-products-all'] });
      void qc.invalidateQueries({ queryKey: ['catalog'] });
      void qc.invalidateQueries({ queryKey: ['catalog-products'] });
    },
    onError: (err) => {
      setSavedId(null);
      setError(err instanceof ApiError || err instanceof Error ? err.message : 'Could not save price');
    },
  });

  if (isLoading) return <Spinner />;

  const products = data?.products ?? [];
  const refill = products.filter((p) => p.kind === 'refill');
  const neu = products.filter((p) => p.kind === 'new');

  function renderGroup(title: string, rows: CatalogProduct[]) {
    if (!rows.length) return null;
    return (
      <Card className="mb-4">
        <h2 className="admin-section-title">{title}</h2>
        <p className="mt-0.5 text-xs text-muted">Prices shown in pesos (₱). Changes apply to new orders only.</p>
        <div className="mt-4 space-y-3">
          {rows.map((p) => {
            const draft = drafts[p.id] ?? '';
            const parsed = Number(draft);
            const dirty =
              draft.trim() !== '' &&
              Number.isFinite(parsed) &&
              Math.round(parsed * 100) !== p.priceCentavos;
            const busy = save.isPending && save.variables?.id === p.id;
            return (
              <div
                key={p.id}
                className="flex flex-wrap items-end justify-between gap-3 rounded-xl border border-[#eef3f9] bg-[#f8fbfe] px-3.5 py-3"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-[#0a2540]">{p.name}</span>
                    <Badge tone="tide">{shapeLabel(p.shape)}</Badge>
                    <Badge tone={p.active ? 'ok' : 'sand'}>{p.active ? 'Active' : 'Inactive'}</Badge>
                  </div>
                  <p className="mt-1 text-xs text-muted">
                    Current: {formatPHP(p.priceCentavos)} · {kindLabel(p.kind)}
                  </p>
                </div>
                <div className="flex flex-wrap items-end gap-2">
                  <Input
                    label="Price (₱)"
                    type="number"
                    min={0.01}
                    step="0.01"
                    className="w-32"
                    value={draft}
                    onChange={(e) => setDrafts((prev) => ({ ...prev, [p.id]: e.target.value }))}
                  />
                  <Button
                    disabled={busy || !dirty || !Number.isFinite(parsed) || parsed <= 0}
                    onClick={() => save.mutate({ id: p.id, pricePesos: parsed })}
                  >
                    {busy ? 'Saving…' : savedId === p.id && !dirty ? 'Saved' : 'Save'}
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      </Card>
    );
  }

  return (
    <div>
      <PageHeader
        eyebrow="Finance"
        title="Gallon pricing"
        subtitle="Update refill and new-container prices used on customer orders and debt charges."
      />

      {error ? (
        <p className="mb-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">
          {error}
        </p>
      ) : null}

      {products.length === 0 ? (
        <Card>
          <p className="py-10 text-center text-sm text-muted">No gallon products found.</p>
        </Card>
      ) : (
        <>
          {renderGroup('Refill gallons', refill)}
          {renderGroup('New containers', neu)}
        </>
      )}
    </div>
  );
}
