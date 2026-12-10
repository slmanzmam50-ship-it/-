import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    buildPrintableQuoteHtml,
    buildQuoteTotals,
    lineFromRawPrice,
    type QuotePdfLine,
} from '../src/utils/quotePdf.ts';

describe('quotePdf utilities', () => {
    it('computes line VAT breakdown from inclusive and exclusive prices accurately', () => {
        const inclusive = lineFromRawPrice(115, true, {
            productName: 'زيت شل 5W30',
            companyName: 'ون تايم',
            quantity: 2,
        });
        assert.equal(inclusive.beforeVat, 100);
        assert.equal(inclusive.vatAmount, 15);
        assert.equal(inclusive.withVat, 115);

        const exclusive = lineFromRawPrice(200, false, {
            productName: 'إطار برجستون',
            companyName: 'بالحمر',
            quantity: 3,
        });
        assert.equal(exclusive.beforeVat, 200);
        assert.equal(exclusive.vatAmount, 30);
        assert.equal(exclusive.withVat, 230);
    });

    it('sums totals across quantities cleanly', () => {
        const lines: QuotePdfLine[] = [
            lineFromRawPrice(115, true, { productName: 'صنف أ', quantity: 2 }),
            lineFromRawPrice(100, false, { productName: 'صنف ب', quantity: 3 }),
        ];
        const totals = buildQuoteTotals(lines);
        assert.equal(totals.totalQty, 5);
        assert.equal(totals.totalBeforeVat, 500);
        assert.equal(totals.totalVat, 75);
        assert.equal(totals.totalWithVat, 575);
    });

    it('renders safe RTL A4 HTML escaping user-supplied fields', () => {
        const html = buildPrintableQuoteHtml({
            title: 'عرض سعر <script>alert(1)</script>',
            companyName: 'شركة "الاختبار"',
            customerRef: 'أ ب ج 1234',
            lines: [lineFromRawPrice(115, true, { productName: '<b>صنف</b>', quantity: 2 })],
        });

        assert.equal(html.includes('dir="rtl"'), true);
        assert.equal(html.includes('<script>alert(1)</script>'), false);
        assert.equal(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'), true);
        assert.equal(html.includes('&lt;b&gt;صنف&lt;/b&gt;'), true);
        assert.equal(html.includes('230.00 ر.س'), true);
    });
});
