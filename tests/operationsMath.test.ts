import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    calculateOperationsSummary,
    escapeHtml,
    sanitizeImageUrl,
    formatAndValidatePlate,
    guessPlateFormat,
    normalizeArabicSimple,
    getServiceRequestStatusInfo,
    buildDriverTicketText,
    computePeakAndBranchPerformance,
    computeVatBreakdown,
    normalizePricingQuery,
    parseCompanyPricesExcelRows,
    parseChatContentBlocks,
    matchPricesFromTranscript,
    buildWhatsAppPriceMessage,
} from '../src/utils/operationsMath.ts';
import { detectAppMode } from '../src/utils/appMode.ts';
import type { Branch, ServiceRequest, WorkerOperation } from '../src/types/index.ts';

describe('calculateOperationsSummary', () => {
    it('computes cash, network, credit, worker debt, expenses, tips, and cash loans accurately', () => {
        const ops: WorkerOperation[] = [
            {
                id: 'op-1',
                workerId: 'w1',
                workerName: 'Ali',
                branchId: 'b1',
                serviceType: 'غسيل',
                price: 100,
                paymentMethod: 'cash',
                hasInvoice: true,
                tipAmount: 10,
                expenseAmount: 0,
                createdAt: 1000,
            },
            {
                id: 'op-2',
                workerId: 'w1',
                workerName: 'Ali',
                branchId: 'b1',
                serviceType: 'تغيير زيت',
                price: 200,
                paymentMethod: 'network',
                hasInvoice: true,
                tipAmount: 0,
                expenseAmount: 0,
                createdAt: 2000,
            },
            {
                id: 'op-3',
                workerId: 'w2',
                workerName: 'Omar',
                branchId: 'b1',
                serviceType: 'بنشر',
                price: 150,
                paymentMethod: 'credit',
                hasInvoice: true,
                tipAmount: 0,
                expenseAmount: 0,
                createdAt: 3000,
            },
            {
                id: 'op-4',
                workerId: 'w2',
                workerName: 'Omar',
                branchId: 'b1',
                serviceType: 'دين عامل',
                price: 50,
                paymentMethod: 'credit',
                hasInvoice: false,
                tipAmount: 0,
                expenseAmount: 0,
                createdAt: 4000,
            },
            {
                id: 'op-5',
                workerId: 'w1',
                workerName: 'Ali',
                branchId: 'b1',
                serviceType: 'أخرى',
                price: 0,
                paymentMethod: 'cash',
                hasInvoice: false,
                tipAmount: 0,
                expenseAmount: 25,
                expenseReason: 'صابون',
                createdAt: 5000,
            },
            {
                id: 'op-6',
                workerId: 'w2',
                workerName: 'Omar',
                branchId: 'b1',
                serviceType: 'سلفة',
                price: 40,
                paymentMethod: 'credit',
                hasInvoice: false,
                tipAmount: 0,
                expenseAmount: 40,
                isCashLoan: true,
                createdAt: 6000,
            },
        ];

        const summary = calculateOperationsSummary(ops);

        assert.equal(summary.totalIncome, 500);
        assert.equal(summary.totalWithInvoice, 450);
        assert.equal(summary.totalWithoutInvoice, 50);
        assert.equal(summary.totalCashSales, 100);
        assert.equal(summary.totalNetwork, 200);
        assert.equal(summary.totalCredit, 150);
        assert.equal(summary.totalWorkerDebt, 50);
        assert.equal(summary.totalNormalExpenses, 35);
        assert.equal(summary.totalCashLoans, 40);
        assert.equal(summary.totalExpenses, 75);
        // expectedCash = 500 - 200 - 150 - 50 - 75 = 25
        assert.equal(summary.expectedCash, 25);
    });
});

describe('XSS sanitization helpers', () => {
    it('escapes dangerous HTML characters', () => {
        assert.equal(escapeHtml('<img src=x onerror="alert(1)">'), '&lt;img src=x onerror=&quot;alert(1)&quot;&gt;');
    });

    it('blocks javascript: and non-image data URIs', () => {
        assert.equal(sanitizeImageUrl('javascript:alert(1)'), null);
        assert.equal(sanitizeImageUrl('data:text/html;base64,PHNjcmlwdD4='), null);
        assert.equal(sanitizeImageUrl('https://example.com/photo.jpg'), 'https://example.com/photo.jpg');
    });
});

describe('Plate validation & formatting', () => {
    it('normalizes Arabic digits and formats valid 3-letter 4-digit plates', () => {
        const res = formatAndValidatePlate('أ ب ج ١٢٣٤');
        assert.equal(res.isValid, true);
        assert.equal(res.formatted, 'أ ب ج | 1234');
    });

    it('marks incomplete plates invalid and guesses format', () => {
        const res = formatAndValidatePlate('ا ب 12');
        assert.equal(res.isValid, false);
        assert.equal(guessPlateFormat('ا ب ١٢'), 'ا ب | 12');
    });
});

describe('Arabic normalization and request statuses', () => {
    it('normalizes alef, teh marbuta, alef maksura, and diacritics', () => {
        assert.equal(normalizeArabicSimple('  الإِدَارَةُ الفَنِّيَّةُ  '), 'الاداره الفنيه');
    });

    it('returns distinct labels for every service request status', () => {
        assert.equal(getServiceRequestStatusInfo('rejected').label, 'مرفوض');
        assert.equal(getServiceRequestStatusInfo('partial').label, 'إنجاز جزئي');
        assert.equal(getServiceRequestStatusInfo('transferred').label, 'محول');
    });
});

describe('detectAppMode', () => {
    it('detects subdomains and query param fallbacks', () => {
        assert.equal(detectAppMode('admin.example.com', ''), 'admin');
        assert.equal(detectAppMode('b2b.example.com', ''), 'company');
        assert.equal(detectAppMode('branch.example.com', ''), 'branch');
        assert.equal(detectAppMode('localhost', '?appMode=company'), 'company');
        assert.equal(detectAppMode('localhost', ''), 'public');
    });
});

describe('buildDriverTicketText', () => {
    it('formats WhatsApp share ticket with map route, QR link, and branch names', () => {
        const req: ServiceRequest = {
            id: 'RQ-1042',
            companyId: 'c1',
            companyName: 'Test Co',
            plateNumber: 'أ ب ج | 1234',
            serviceDescription: 'تغيير زيت',
            status: 'active',
            createdAt: 1000,
            targetBranchIds: ['b1', 'b2'],
        };
        const branches = [
            { id: 'b1', name: 'فرع الرياض' },
            { id: 'b2', name: 'فرع الدمام' },
        ] as Branch[];

        const text = buildDriverTicketText(req, 'https://example.com', branches);
        assert.ok(text.includes('#RQ-1042'));
        assert.ok(text.includes('أ ب ج | 1234'));
        assert.ok(text.includes('https://example.com/map?request=RQ-1042'));
        assert.ok(text.includes('https://example.com/qr?id=RQ-1042'));
        assert.ok(text.includes('فرع الرياض • فرع الدمام'));
    });
});

describe('computePeakAndBranchPerformance', () => {
    it('computes peak hour, top branches, top services, and avg completion time', () => {
        const baseMorning = new Date(2026, 0, 1, 10, 0, 0).getTime();
        const baseNoon = new Date(2026, 0, 1, 14, 0, 0).getTime();

        const reqs: ServiceRequest[] = [
            {
                id: 'r1',
                companyId: 'c1',
                companyName: 'C1',
                plateNumber: 'P1',
                serviceDescription: 'تغيير زيت، غسيل',
                status: 'completed',
                createdAt: baseMorning,
                completedAt: baseMorning + 20 * 60000,
                branchId: 'b1',
                branchName: 'فرع الرياض',
                targetBranchIds: ['b1'],
            },
            {
                id: 'r2',
                companyId: 'c1',
                companyName: 'C1',
                plateNumber: 'P2',
                serviceDescription: 'تغيير زيت',
                status: 'completed',
                createdAt: baseMorning + 10 * 60000,
                completedAt: baseMorning + 50 * 60000,
                branchId: 'b1',
                branchName: 'فرع الرياض',
                targetBranchIds: ['b1'],
            },
            {
                id: 'r3',
                companyId: 'c1',
                companyName: 'C1',
                plateNumber: 'P3',
                serviceDescription: 'بنشر',
                status: 'rejected',
                createdAt: baseNoon,
                branchId: 'b2',
                branchName: 'فرع الدمام',
                targetBranchIds: ['b2'],
            },
        ];

        const stats = computePeakAndBranchPerformance(reqs, []);
        assert.equal(stats.totalRequests, 3);
        assert.equal(stats.completedCount, 2);
        assert.equal(stats.completionRate, 67);
        assert.equal(stats.avgCompletionMinutes, 30);
        assert.equal(stats.peakHour?.hour, 10);
        assert.equal(stats.peakHour?.count, 2);
        assert.equal(stats.topBranches[0].branchName, 'فرع الرياض');
        assert.equal(stats.topBranches[0].avgMinutes, 30);
        assert.equal(stats.topServices[0].service, 'تغيير زيت');
        assert.equal(stats.topServices[0].count, 2);
    });
});

describe('Company pricing VAT & Excel helpers', () => {
    it('computes 15% VAT accurately for both tax-exclusive and tax-inclusive prices', () => {
        const ex = computeVatBreakdown(200, false);
        assert.equal(ex.beforeVat, 200);
        assert.equal(ex.vatAmount, 30);
        assert.equal(ex.withVat, 230);

        const inc = computeVatBreakdown(230, true);
        assert.equal(inc.withVat, 230);
        assert.equal(inc.beforeVat, 200);
        assert.equal(inc.vatAmount, 30);
    });

    it('normalizes Arabic-Indic digits and parses Excel pricing rows cleanly', () => {
        assert.equal(normalizePricingQuery('١٩٥/١٥ برجستون'), '195/15 برجستون');

        const { rows, skippedCount } = parseCompanyPricesExcelRows(
            [
                {
                    'المنتج': '195/15 برجستون',
                    'الشركة': 'ون تايم',
                    'السعر': '299',
                    'شامل الضريبة': 'نعم',
                    'الفئة': 'سيدان',
                },
                {
                    'المنتج': 'زيت شل 5W30',
                    'الشركة': 'ون تايم',
                    'السعر': '١٠٠',
                    'شامل الضريبة': 'قبل الضريبة',
                },
                {
                    'المنتج': '',
                    'الشركة': 'ون تايم',
                    'السعر': '0',
                },
            ],
            true
        );

        assert.equal(skippedCount, 1);
        assert.equal(rows.length, 2);
        assert.equal(rows[0].category, 'كفرات');
        assert.equal(rows[0].tierLabel, 'سيدان');
        assert.equal(rows[0].includesVat, true);
        assert.equal(rows[1].category, 'زيوت');
        assert.equal(rows[1].price, 100);
        assert.equal(rows[1].includesVat, false);
    });

    it('parses Markdown pricing tables and matches spoken transcripts cleanly', () => {
        const blocks = parseChatContentBlocks(
            'مقارنة الأسعار:\n| الشركة | قبل | شامل |\n| --- | --- | --- |\n| ون تايم | 260 | 299 |\n| أرامكو | 250 | 287.5 |\nتم التحديث.'
        );
        assert.equal(blocks.length, 3);
        assert.equal(blocks[0].type, 'text');
        assert.equal(blocks[1].type, 'table');
        if (blocks[1].type === 'table') {
            assert.deepEqual(blocks[1].headers, ['الشركة', 'قبل', 'شامل']);
            assert.equal(blocks[1].rows.length, 2);
            assert.equal(blocks[1].rows[0][0], 'ون تايم');
        }
        assert.equal(blocks[2].type, 'text');

        const catalog = [
            { productName: '195/15 برجستون', companyName: 'ون تايم', tierLabel: 'سيدان' },
            { productName: 'زيت شل 5W30', companyName: 'ون تايم', tierLabel: 'الافتراضي' },
            { productName: '195/15 برجستون', companyName: 'أرامكو', tierLabel: 'نقل' },
        ];
        const matched = matchPricesFromTranscript('كم سعر الكفر 195/15 برجستون لشركة ون تايم', catalog, 4);
        assert.equal(matched[0].productName, '195/15 برجستون');
        assert.equal(matched[0].companyName, 'ون تايم');

        const waMsg = buildWhatsAppPriceMessage({
            productName: '195/15 برجستون',
            companyName: 'ون تايم',
            tierLabel: 'سيدان',
            price: 299,
            includesVat: true,
        });
        assert.ok(waMsg.includes('195/15 برجستون (سيدان)'));
        assert.ok(waMsg.includes('260.00 ر.س'));
        assert.ok(waMsg.includes('299.00 ر.س'));
    });
});
