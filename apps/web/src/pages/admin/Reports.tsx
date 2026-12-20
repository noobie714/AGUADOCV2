import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '@/lib/api';
import { Badge, Button, Card, PageHeader, Spinner, Stat } from '@/components/ui';
import { formatDate, formatPesosCurrency, formatPHP } from '@/lib/format';
import { exportReportPdf } from '@/lib/reportPdf';
import { Download, FileText } from 'lucide-react';

type ReportCategory = 'sales' | 'receivable' | 'debt' | 'delivery' | 'inventory';
type ReportRange = 'daily' | 'weekly' | 'monthly' | 'annual';

type CatalogCategory = {
  id: ReportCategory;
  label: string;
  reports: Array<{ id: string; title: string; description: string }>;
};

type ReportResult = {
  category: ReportCategory;
  reportId: string;
  title: string;
  description: string;
  range: ReportRange;
  since: string;
  generatedAt: string;
  summary?: Array<{ label: string; value?: number | string; valueCentavos?: number }>;
  series?: Array<{ date?: string; label?: string; amountCentavos: number; quantity?: number; count?: number }>;
  columns: string[];
  rows: Array<Array<string | number>>;
};

const RANGES: ReportRange[] = ['daily', 'weekly', 'monthly', 'annual'];

function isMoneyColumn(col: string) {
  return /amount|sales|total|balance|collected/i.test(col);
}

function isQtyColumn(col: string) {
  return /qty|quantity|count|orders|units|threshold|delta|after|liters|gallons/i.test(col);
}

function cellDisplay(col: string, value: string | number) {
  if (typeof value === 'number' && /amount|sales|total|balance|collected|qty|delta|threshold|liters|gallons/i.test(col)) {
    if (isQtyColumn(col) && !isMoneyColumn(col)) {
      return new Intl.NumberFormat('en-PH').format(value);
    }
    if (isMoneyColumn(col)) return formatPHP(value);
  }
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value)) return formatDate(value);
  return String(value);
}

function chartLooksLikeMoney(amounts: number[]) {
  return amounts.some((a) => a >= 50);
}

export function AdminReportsPage() {
  const catalog = useQuery({
    queryKey: ['reports-catalog'],
    queryFn: () => api<{ categories: CatalogCategory[] }>('/api/admin/reports/catalog'),
  });

  const settings = useQuery({
    queryKey: ['settings'],
    queryFn: () =>
      api<{ settings: { store: { name: string; address: string } } }>('/api/settings'),
  });

  const [category, setCategory] = useState<ReportCategory>('sales');
  const [reportId, setReportId] = useState('sales_period');
  const [range, setRange] = useState<ReportRange>('weekly');
  const [exportError, setExportError] = useState('');
  const categoryMeta = useMemo(
    () => catalog.data?.categories.find((c) => c.id === category) ?? null,
    [catalog.data, category],
  );

  const report = useQuery({
    queryKey: ['report-run', category, reportId, range],
    queryFn: () =>
      api<ReportResult>(
        `/api/admin/reports/run?category=${category}&reportId=${reportId}&range=${range}`,
      ),
    enabled: Boolean(reportId),
  });

  function selectCategory(id: ReportCategory) {
    setCategory(id);
    const first = catalog.data?.categories.find((c) => c.id === id)?.reports[0]?.id;
    if (first) setReportId(first);
  }

  function exportCsv() {
    const data = report.data;
    if (!data) return;
    setExportError('');
    const escape = (v: string) => {
      return v.includes(',') || v.includes('"') || v.includes('\n')
        ? `"${v.replaceAll('"', '""')}"`
        : v;
    };
    const header = data.columns.map(escape).join(',');
    const body = data.rows
      .map((row) =>
        row
          .map((cell, idx) => escape(cellDisplay(data.columns[idx] ?? '', cell)))
          .join(','),
      )
      .join('\n');
    const blob = new Blob([`${header}\n${body}`], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `aguadoc-${data.reportId}-${data.range}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function exportPdf() {
    const data = report.data;
    if (!data) return;
    setExportError('');
    try {
      exportReportPdf({
        stationName: settings.data?.settings.store.name || 'AguaDoc Water Refilling Station',
        stationAddress: settings.data?.settings.store.address,
        categoryLabel: categoryMeta?.label || data.category,
        title: data.title,
        description: data.description,
        range: data.range,
        since: data.since,
        generatedAt: data.generatedAt,
        summary: data.summary,
        columns: data.columns,
        rows: data.rows,
      });
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Could not export PDF');
    }
  }

  const chartData =
    report.data?.series?.map((s) => ({
      label: s.label || (s.date ? s.date.slice(5) : ''),
      amount: (s.amountCentavos ?? 0) / 100,
    })) ?? [];

  if (catalog.isLoading) return <Spinner />;

  return (
    <div>
      <PageHeader
        eyebrow="Finance"
        title="Reports"
        subtitle="Sales, receivables, debt, delivery, and inventory reports for AguaDoc operations."
        action={
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={exportCsv} disabled={!report.data}>
              <Download className="h-3.5 w-3.5" /> Export CSV
            </Button>
            <Button onClick={exportPdf} disabled={!report.data}>
              <FileText className="h-3.5 w-3.5" /> Export PDF
            </Button>          </div>
        }
      />

      {exportError ? (
        <p className="mb-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">
          {exportError}
        </p>
      ) : null}

      <div className="mb-4 flex flex-wrap gap-2">
        {(catalog.data?.categories ?? []).map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => selectCategory(c.id)}
            className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
              category === c.id
                ? 'bg-[#0d3d82] text-white'
                : 'bg-[#eef4ff] text-[#0d3d82] hover:bg-[#e0ebf8]'
            }`}
          >
            {c.label}
          </button>
        ))}
      </div>

      <div className="admin-toolbar mb-4 flex flex-col gap-3 lg:flex-row lg:items-end">
        <div className="min-w-0 flex-1">
          <label className="label mb-1 block">Report</label>
          <select
            className="w-full rounded-xl border border-[#d7e4f2] bg-white px-3 py-2.5 text-sm outline-none focus:border-[#1a8fc7]"
            value={reportId}
            onChange={(e) => setReportId(e.target.value)}
          >
            {(categoryMeta?.reports ?? []).map((r) => (
              <option key={r.id} value={r.id}>
                {r.title}
              </option>
            ))}
          </select>
          {categoryMeta?.reports.find((r) => r.id === reportId)?.description ? (
            <p className="mt-1 text-xs text-muted">
              {categoryMeta.reports.find((r) => r.id === reportId)?.description}
            </p>
          ) : null}
        </div>
        <div className="admin-seg">
          {RANGES.map((r) => (
            <button
              key={r}
              type="button"
              className="admin-seg-btn capitalize"
              data-active={range === r}
              onClick={() => setRange(r)}
            >
              {r}
            </button>
          ))}
        </div>
      </div>

      {report.isLoading || report.isFetching ? (
        <Spinner />
      ) : report.data ? (
        <>
          {(report.data.summary?.length ?? 0) > 0 ? (
            <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {report.data.summary!.map((s) => (
                <Stat
                  key={s.label}
                  label={s.label}
                  value={
                    s.valueCentavos != null
                      ? formatPHP(s.valueCentavos)
                      : String(s.value ?? '—')
                  }
                />
              ))}
            </div>
          ) : null}

          {chartData.length > 0 ? (
            <Card className="mb-4">
              <div className="mb-3 flex items-center justify-between gap-2">
                <h2 className="admin-section-title">{report.data.title}</h2>
                <Badge tone="tide">{report.data.range}</Badge>
              </div>
              <div className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e4eef8" />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#7a90a8' }} interval="preserveStartEnd" />
                    <YAxis
                      tick={{ fontSize: 12, fill: '#7a90a8' }}
                      tickFormatter={(v: number) =>
                        chartLooksLikeMoney(chartData.map((d) => d.amount))
                          ? new Intl.NumberFormat('en-PH', {
                              notation: 'compact',
                              maximumFractionDigits: 1,
                            }).format(Number(v))
                          : new Intl.NumberFormat('en-PH').format(Number(v))
                      }
                    />
                    <Tooltip
                      formatter={(v: number) =>
                        chartLooksLikeMoney(chartData.map((d) => d.amount))
                          ? formatPesosCurrency(Number(v))
                          : new Intl.NumberFormat('en-PH').format(Number(v))
                      }
                    />
                    <Bar dataKey="amount" fill="#0d3d82" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>
          ) : null}

          <Card>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="admin-section-title">{report.data.title}</h2>
                <p className="mt-0.5 text-xs text-muted">
                  {report.data.rows.length} rows · since {formatDate(report.data.since)}
                </p>
              </div>
            </div>
            {report.data.rows.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted">No data for this report and range.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-left text-sm">
                  <thead className="border-b border-[#e4eef8] text-xs uppercase tracking-wide text-muted">
                    <tr>
                      {report.data.columns.map((col) => (
                        <th key={col} className="px-2 py-2 font-semibold">
                          {col}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {report.data.rows.map((row, idx) => (
                      <tr key={idx} className="border-b border-[#eef3f9]">
                        {row.map((cell, cidx) => (
                          <td key={cidx} className="px-2 py-2.5 text-[#0a2540]">
                            {cellDisplay(report.data!.columns[cidx] ?? '', cell)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      ) : (
        <Card className="py-10 text-center text-sm text-muted">Select a report to view.</Card>
      )}
    </div>
  );
}
