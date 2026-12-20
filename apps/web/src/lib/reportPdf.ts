import { formatPHP } from '@aguadoc/shared';
import { formatDate } from '@/lib/format';

export type ReportPdfInput = {
  stationName: string;
  stationAddress?: string;
  categoryLabel: string;
  title: string;
  description?: string;
  range: string;
  since: string;
  generatedAt: string;
  summary?: Array<{ label: string; value?: number | string; valueCentavos?: number }>;
  columns: string[];
  rows: Array<Array<string | number>>;
};

function escapeHtml(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function cellDisplay(col: string, value: string | number) {
  if (
    typeof value === 'number' &&
    /amount|sales|total|balance|collected|qty|delta|threshold|liters|gallons/i.test(col)
  ) {
    if (
      /qty|quantity|count|orders|units|threshold|delta|after|liters|gallons/i.test(col) &&
      !/amount|sales|total|balance|collected/i.test(col)
    ) {
      return new Intl.NumberFormat('en-PH').format(value);
    }
    if (/amount|sales|total|balance|collected/i.test(col)) return formatPHP(value);
  }
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value)) return formatDate(value);
  return String(value);
}

/** Build printable HTML for an AguaDoc report (browser → Save as PDF). */
export function buildReportPdfHtml(input: ReportPdfInput) {
  const summaryHtml =
    input.summary && input.summary.length
      ? `<section class="summary">
          <h2>Summary</h2>
          <div class="kpi-grid">
            ${input.summary
              .map((s) => {
                const value =
                  s.valueCentavos != null ? formatPHP(s.valueCentavos) : String(s.value ?? '—');
                return `<div class="kpi"><div class="kpi-label">${escapeHtml(s.label)}</div><div class="kpi-value">${escapeHtml(value)}</div></div>`;
              })
              .join('')}
          </div>
        </section>`
      : '';

  const tableRows =
    input.rows.length === 0
      ? `<tr><td colspan="${Math.max(1, input.columns.length)}" class="empty">No data for this report and range.</td></tr>`
      : input.rows
          .map(
            (row) =>
              `<tr>${row
                .map(
                  (cell, idx) =>
                    `<td>${escapeHtml(cellDisplay(input.columns[idx] ?? '', cell))}</td>`,
                )
                .join('')}</tr>`,
          )
          .join('');

  const periodLabel = `${input.range.charAt(0).toUpperCase()}${input.range.slice(1)} · since ${formatDate(input.since)}`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(input.title)} · AguaDoc</title>
  <style>
    @page { margin: 14mm 12mm; size: A4; }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      background: #ffffff !important;
      color: #0a2540 !important;
      font-family: "Segoe UI", Helvetica, Arial, sans-serif;
      font-size: 11px;
      line-height: 1.45;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    body { padding: 8px; }
    .header {
      display: flex;
      justify-content: space-between;
      gap: 16px;
      border-bottom: 3px solid #0d3d82;
      padding-bottom: 12px;
      margin-bottom: 16px;
    }
    .brand { font-size: 20px; font-weight: 700; color: #0d3d82; letter-spacing: -0.02em; }
    .station { margin-top: 2px; color: #3d5266; font-size: 11px; }
    .meta { text-align: right; color: #3d5266; font-size: 10px; }
    .meta strong { color: #0a2540; }
    h1 { margin: 0 0 4px; font-size: 16px; }
    .desc { margin: 0 0 14px; color: #5a7088; }
    .summary { margin-bottom: 16px; }
    .summary h2, .details h2 {
      margin: 0 0 8px;
      font-size: 12px;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: #0d3d82;
    }
    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 8px;
    }
    .kpi {
      border: 1px solid #d7e4f2;
      border-radius: 8px;
      padding: 8px 10px;
      background: #f8fbfe;
    }
    .kpi-label { font-size: 9px; text-transform: uppercase; letter-spacing: 0.05em; color: #7a90a8; }
    .kpi-value { margin-top: 2px; font-size: 14px; font-weight: 700; }
    table {
      width: 100%;
      border-collapse: collapse;
      margin-top: 4px;
    }
    th, td {
      border-bottom: 1px solid #e4eef8;
      padding: 6px 7px;
      text-align: left;
      vertical-align: top;
    }
    th {
      background: #eef4ff;
      color: #3d5266;
      font-size: 9px;
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }
    tr:nth-child(even) td { background: #fbfcfe; }
    .empty { text-align: center; color: #7a90a8; padding: 18px !important; }
    .footer {
      margin-top: 18px;
      padding-top: 10px;
      border-top: 1px solid #d7e4f2;
      color: #7a90a8;
      font-size: 9px;
      display: flex;
      justify-content: space-between;
      gap: 12px;
    }
    @media print {
      html, body { background: #ffffff !important; }
      .kpi-grid { grid-template-columns: repeat(4, minmax(0, 1fr)); }
      a { color: inherit; text-decoration: none; }
      thead { display: table-header-group; }
      tr { break-inside: avoid; }
    }
  </style>
</head>
<body>
  <header class="header">
    <div>
      <div class="brand">AguaDoc</div>
      <div class="station">
        ${escapeHtml(input.stationName)}
        ${input.stationAddress ? `<br/>${escapeHtml(input.stationAddress)}` : ''}
      </div>
    </div>
    <div class="meta">
      <div><strong>Category:</strong> ${escapeHtml(input.categoryLabel)}</div>
      <div><strong>Period:</strong> ${escapeHtml(periodLabel)}</div>
      <div><strong>Generated:</strong> ${escapeHtml(formatDate(input.generatedAt))}</div>
      <div><strong>Rows:</strong> ${input.rows.length}</div>
    </div>
  </header>

  <h1>${escapeHtml(input.title)}</h1>
  ${input.description ? `<p class="desc">${escapeHtml(input.description)}</p>` : ''}

  ${summaryHtml}

  <section class="details">
    <h2>Report details</h2>
    <table>
      <thead>
        <tr>${input.columns.map((col) => `<th>${escapeHtml(col)}</th>`).join('')}</tr>
      </thead>
      <tbody>${tableRows}</tbody>
    </table>
  </section>

  <footer class="footer">
    <span>Confidential · For AguaDoc station use only</span>
    <span>Printed from Admin Reports</span>
  </footer>
</body>
</html>`;
}

/**
 * Print via a same-origin hidden iframe so content paints before the dialog.
 * (window.open + document.write often yields a blank PDF in Chromium.)
 */
export function exportReportPdf(input: ReportPdfInput) {
  const html = buildReportPdfHtml(input);

  const existing = document.getElementById('aguadoc-report-print-frame');
  if (existing) existing.remove();

  const iframe = document.createElement('iframe');
  iframe.id = 'aguadoc-report-print-frame';
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.cssText =
    'position:fixed;right:0;bottom:0;width:0;height:0;border:0;opacity:0;pointer-events:none;';

  document.body.appendChild(iframe);

  const frameWindow = iframe.contentWindow;
  const frameDoc = frameWindow?.document;
  if (!frameWindow || !frameDoc) {
    iframe.remove();
    throw new Error('Could not create print frame for PDF export.');
  }

  frameDoc.open();
  frameDoc.write(html);
  frameDoc.close();

  let printed = false;
  const cleanup = () => {
    window.setTimeout(() => {
      iframe.remove();
    }, 1000);
  };

  const triggerPrint = () => {
    if (printed) return;
    printed = true;
    try {
      frameWindow.focus();
      frameWindow.print();
    } finally {
      cleanup();
    }
  };

  // Wait for layout/paint so Chromium does not print a blank page.
  const run = () => {
    requestAnimationFrame(() => {
      window.setTimeout(triggerPrint, 200);
    });
  };

  iframe.onload = () => run();
  // document.write often completes synchronously without a reliable onload
  if (frameDoc.readyState === 'complete') {
    run();
  } else {
    window.setTimeout(run, 300);
  }
}
