import { computeVatBreakdown, escapeHtml } from './operationsMath.ts';

export interface QuotePdfLine {
    productName: string;
    companyName?: string;
    category?: string;
    tierLabel?: string;
    quantity?: number;
    beforeVat: number;
    vatAmount: number;
    withVat: number;
    notes?: string;
}

export interface PrintableQuotePayload {
    title: string;
    companyName?: string;
    customerRef?: string;
    notes?: string;
    lines: QuotePdfLine[];
}

function round2(n: number): number {
    return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function buildQuoteTotals(lines: QuotePdfLine[]): {
    totalBeforeVat: number;
    totalVat: number;
    totalWithVat: number;
    totalQty: number;
} {
    let totalBeforeVat = 0;
    let totalVat = 0;
    let totalWithVat = 0;
    let totalQty = 0;

    for (const line of lines) {
        const qty = Math.max(1, Number(line.quantity || 1));
        totalQty += qty;
        totalBeforeVat += Number(line.beforeVat || 0) * qty;
        totalVat += Number(line.vatAmount || 0) * qty;
        totalWithVat += Number(line.withVat || 0) * qty;
    }

    return {
        totalBeforeVat: round2(totalBeforeVat),
        totalVat: round2(totalVat),
        totalWithVat: round2(totalWithVat),
        totalQty,
    };
}

export function buildPrintableQuoteHtml(payload: PrintableQuotePayload): string {
    const totals = buildQuoteTotals(payload.lines);
    const nowStr = new Date().toLocaleString('ar-SA', {
        dateStyle: 'medium',
        timeStyle: 'short',
    });
    const refNo = `QT-${String(Date.now()).slice(-6)}`;
    const logoUrl = typeof window !== 'undefined' ? `${window.location.origin}/logo.png` : '/logo.png';

    const rowsHtml = payload.lines
        .map((line, index) => {
            const qty = Math.max(1, Number(line.quantity || 1));
            const lineTotalBefore = round2(Number(line.beforeVat || 0) * qty);
            const lineTotalVat = round2(Number(line.vatAmount || 0) * qty);
            const lineTotalWith = round2(Number(line.withVat || 0) * qty);
            return `
                <tr>
                    <td>${index + 1}</td>
                    <td>
                        <div class="prod">${escapeHtml(line.productName)}</div>
                        ${line.companyName ? `<div class="sub">${escapeHtml(line.companyName)}${line.tierLabel ? ` • ${escapeHtml(line.tierLabel)}` : ''}</div>` : ''}
                    </td>
                    <td>${escapeHtml(line.category || '-')}</td>
                    <td>${qty}</td>
                    <td>${Number(line.beforeVat || 0).toFixed(2)}</td>
                    <td>${lineTotalBefore.toFixed(2)}</td>
                    <td>${lineTotalVat.toFixed(2)}</td>
                    <td class="strong">${lineTotalWith.toFixed(2)} ر.س</td>
                </tr>
            `;
        })
        .join('');

    return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(payload.title)}</title>
<style>
  @page { size: A4; margin: 14mm; }
  * { box-sizing: border-box; }
  body {
    font-family: 'Segoe UI', Tahoma, Arial, sans-serif;
    direction: rtl;
    color: #0f172a;
    margin: 0;
    padding: 20px;
    background: #ffffff;
  }
  .sheet {
    max-width: 820px;
    margin: 0 auto;
  }
  .header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    border-bottom: 2px solid #1e3a8a;
    padding-bottom: 14px;
    margin-bottom: 16px;
    gap: 16px;
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .brand img {
    width: 56px;
    height: 56px;
    border-radius: 12px;
    object-fit: cover;
    border: 1px solid #cbd5e1;
  }
  .brand h1 {
    margin: 0;
    font-size: 18px;
    color: #0f172a;
  }
  .brand p {
    margin: 2px 0 0;
    font-size: 12px;
    color: #475569;
  }
  .meta {
    text-align: left;
    font-size: 12px;
    color: #334155;
    line-height: 1.7;
  }
  .meta strong { color: #0f172a; }
  .banner {
    background: #f8fafc;
    border: 1px solid #cbd5e1;
    border-radius: 10px;
    padding: 12px 14px;
    margin-bottom: 14px;
    display: flex;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 10px;
    font-size: 13px;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    margin-bottom: 16px;
    font-size: 12px;
  }
  th {
    background: #1e293b;
    color: #ffffff;
    padding: 9px 7px;
    text-align: right;
    font-weight: 700;
  }
  td {
    border-bottom: 1px solid #e2e8f0;
    padding: 8px 7px;
    vertical-align: middle;
  }
  tr:nth-child(even) td { background: #f8fafc; }
  .prod { font-weight: 700; color: #0f172a; }
  .sub { font-size: 11px; color: #475569; margin-top: 2px; }
  .strong { font-weight: 800; color: #047857; }
  .summary {
    margin-right: auto;
    width: 310px;
    max-width: 100%;
    border: 1px solid #cbd5e1;
    border-radius: 10px;
    overflow: hidden;
  }
  .summary-row {
    display: flex;
    justify-content: space-between;
    padding: 9px 12px;
    font-size: 13px;
    border-bottom: 1px solid #e2e8f0;
  }
  .summary-row.total {
    background: #ecfdf5;
    color: #065f46;
    font-weight: 900;
    font-size: 15px;
    border-bottom: none;
  }
  .footer-note {
    margin-top: 20px;
    padding-top: 10px;
    border-top: 1px dashed #cbd5e1;
    font-size: 11.5px;
    color: #64748b;
    display: flex;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 8px;
  }
  .no-print {
    display: flex;
    gap: 8px;
    margin-bottom: 14px;
  }
  .print-btn {
    background: #2563eb;
    color: #fff;
    border: none;
    padding: 9px 18px;
    border-radius: 8px;
    font-weight: 700;
    font-size: 13px;
    cursor: pointer;
  }
  @media print {
    .no-print { display: none !important; }
    body { padding: 0; }
  }
</style>
</head>
<body>
  <div class="sheet">
    <div class="no-print">
      <button class="print-btn" onclick="window.print()">طباعة / حفظ كملف PDF</button>
    </div>
    <div class="header">
      <div class="brand">
        <img src="${escapeHtml(logoUrl)}" alt="شعار المركز" />
        <div>
          <h1>مراكز خدمة سلمان زمام الخالدي</h1>
          <p>${escapeHtml(payload.title)}</p>
        </div>
      </div>
      <div class="meta">
        <div>رقم المرجع: <strong>${refNo}</strong></div>
        <div>التاريخ: <strong>${escapeHtml(nowStr)}</strong></div>
        <div>عدد البنود: <strong>${payload.lines.length}</strong> (الكمية: ${totals.totalQty})</div>
      </div>
    </div>

    <div class="banner">
      <div><strong>الشركة / العميل:</strong> ${escapeHtml(payload.companyName || 'عملاء الشركات والمراكز')}</div>
      ${payload.customerRef ? `<div><strong>اللوحة / المرجع:</strong> ${escapeHtml(payload.customerRef)}</div>` : ''}
      ${payload.notes ? `<div><strong>ملاحظة:</strong> ${escapeHtml(payload.notes)}</div>` : ''}
    </div>

    <table>
      <thead>
        <tr>
          <th>#</th>
          <th>المنتج / الخدمة</th>
          <th>القسم</th>
          <th>الكمية</th>
          <th>سعر الوحدة (قبل)</th>
          <th>الإجمالي (قبل)</th>
          <th>الضريبة 15%</th>
          <th>الإجمالي شامل الضريبة</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
      </tbody>
    </table>

    <div class="summary">
      <div class="summary-row">
        <span>الإجمالي قبل الضريبة</span>
        <strong>${totals.totalBeforeVat.toFixed(2)} ر.س</strong>
      </div>
      <div class="summary-row">
        <span>ضريبة القيمة المضافة (15%)</span>
        <strong>${totals.totalVat.toFixed(2)} ر.س</strong>
      </div>
      <div class="summary-row total">
        <span>الإجمالي النهائي شامل الضريبة</span>
        <span>${totals.totalWithVat.toFixed(2)} ر.س</span>
      </div>
    </div>

    <div class="footer-note">
      <span>الأسعار بالريال السعودي شاملة ضريبة القيمة المضافة 15%</span>
      <span>مراكز خدمة سلمان زمام الخالدي لصيانة السيارات</span>
    </div>
  </div>
  <script>
    setTimeout(function () { try { window.print(); } catch (e) {} }, 350);
  </script>
</body>
</html>`;
}

export function openPrintableQuotePdf(payload: PrintableQuotePayload): boolean {
    if (typeof window === 'undefined' || payload.lines.length === 0) return false;
    const html = buildPrintableQuoteHtml(payload);

    const popup = window.open('', '_blank', 'width=900,height=720');
    if (popup) {
        popup.document.open();
        popup.document.write(html);
        popup.document.close();
        return true;
    }

    // Fallback hidden iframe when popups are blocked on mobile browsers
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '-9999px';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);
    const doc = iframe.contentWindow?.document;
    if (!doc) {
        document.body.removeChild(iframe);
        return false;
    }
    doc.open();
    doc.write(html);
    doc.close();
    setTimeout(() => {
        try {
            iframe.contentWindow?.focus();
            iframe.contentWindow?.print();
        } finally {
            setTimeout(() => {
                if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
            }, 3000);
        }
    }, 450);
    return true;
}

export function lineFromRawPrice(
    price: number,
    includesVat: boolean,
    meta: Omit<QuotePdfLine, 'beforeVat' | 'vatAmount' | 'withVat'>
): QuotePdfLine {
    const vat = computeVatBreakdown(price, includesVat);
    return {
        ...meta,
        beforeVat: vat.beforeVat,
        vatAmount: vat.vatAmount,
        withVat: vat.withVat,
    };
}
