import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { CompanyProductPrice } from '../src/types/index.ts';
import {
    buildBundleSuggestion,
    buildComparisonSummary,
    detectMotionProductKind,
    extractProductSpecBadge,
    parseBundleQuantityForKind,
    resolveMessagePriceVisuals,
} from '../src/utils/chatPriceCards.ts';
import {
    detectBatteryPolarityWarning,
    expandCompactCodeTokens,
    matchPricesFromTranscript,
    normalizeCompanySearchName,
    normalizePricingQuery,
} from '../src/utils/operationsMath.ts';

const SAMPLE_CATALOG: CompanyProductPrice[] = [
    {
        id: 'p1',
        productId: 'pr1',
        productName: '195/65R15 برجستون',
        companyId: 'c1',
        companyName: 'بالحمر',
        category: 'كفرات',
        tierLabel: 'الافتراضي',
        price: 230,
        includesVat: true,
        updatedAt: 1000,
    },
    {
        id: 'p2',
        productId: 'pr1',
        productName: '195/65R15 برجستون',
        companyId: 'c2',
        companyName: 'ون تايم',
        category: 'كفرات',
        tierLabel: 'الافتراضي',
        price: 200,
        includesVat: false, // 230 with VAT (tied or compare against higher)
        updatedAt: 1000,
    },
    {
        id: 'p3',
        productId: 'pr1',
        productName: '195/65R15 برجستون',
        companyId: 'c3',
        companyName: 'ساسكو',
        category: 'كفرات',
        tierLabel: 'الافتراضي',
        price: 264.5,
        includesVat: true,
        updatedAt: 1000,
    },
    {
        id: 'p4',
        productId: 'pr2',
        productName: 'زيت شل 5W30 تخليقي',
        companyId: 'c1',
        companyName: 'بالحمر',
        category: 'زيوت',
        tierLabel: 'الافتراضي',
        price: 115,
        includesVat: true,
        updatedAt: 1000,
    },
    {
        id: 'p5',
        productId: 'pr3',
        productName: 'بطارية هانكوك 70AH',
        companyId: 'c1',
        companyName: 'بالحمر',
        category: 'خدمات',
        tierLabel: 'الافتراضي',
        price: 345,
        includesVat: true,
        updatedAt: 1000,
    },
];

describe('chatPriceCards helpers', () => {
    it('detects motion product kinds and extracts clean technical specs', () => {
        assert.equal(detectMotionProductKind('195/65R15 برجستون', 'كفرات'), 'tire');
        assert.equal(detectMotionProductKind('زيت شل 5W30', 'زيوت'), 'oil');
        assert.equal(detectMotionProductKind('بطارية هانكوك 70AH', 'خدمات'), 'battery');
        assert.equal(detectMotionProductKind('غسيل بخار كامل', 'خدمات'), 'service');

        assert.equal(extractProductSpecBadge('195/65R15 برجستون', 'tire'), '195/65R15');
        assert.equal(extractProductSpecBadge('زيت شل 5w-30 تخليقي', 'oil'), '5W-30');
        assert.equal(extractProductSpecBadge('بطارية 70AH أصلية', 'battery'), '70AH');
    });

    it('builds sorted comparison summary with best offer and percentage diffs', () => {
        const comp = buildComparisonSummary([SAMPLE_CATALOG[2], SAMPLE_CATALOG[0]]);
        assert.ok(comp);
        assert.equal(comp.offers.length, 2);
        assert.equal(comp.offers[0].item.companyName, 'بالحمر');
        assert.equal(comp.offers[0].isBest, true);
        assert.equal(comp.offers[1].item.companyName, 'ساسكو');
        assert.equal(comp.offers[1].diffAmount, 34.5);
        assert.equal(comp.offers[1].diffPercent, 15);
        assert.equal(comp.maxSavings, 34.5);
    });

    it('resolves product cards & comparison from query/server matches and ignores plain greetings', () => {
        const greeting = resolveMessagePriceVisuals({
            userText: 'مرحبا كيف حالك',
            assistantText: 'أهلاً بك! كيف أساعدك؟',
            catalogPrices: SAMPLE_CATALOG,
        });
        assert.equal(greeting.cards.length, 0);
        assert.equal(greeting.comparison, null);

        const compared = resolveMessagePriceVisuals({
            userText: 'قارن سعر كفر 195/65R15 بين الشركات',
            assistantText: 'بالحمر 230 ريال وساسكو 264.50 ريال شامل الضريبة.',
            serverMatched: [
                { id: 'p1', productName: '195/65R15 برجستون', companyName: 'بالحمر' },
                { id: 'p3', productName: '195/65R15 برجستون', companyName: 'ساسكو' },
            ],
            catalogPrices: SAMPLE_CATALOG,
        });
        assert.equal(compared.cards.length, 2);
        assert.ok(compared.comparison);
        assert.equal(compared.comparison.bestPriceWithVat, 230);
    });

    it('detects bare tire/battery/oil codes and shortened company names automatically', () => {
        // Tire bare codes without "كفر"
        assert.equal(detectMotionProductKind('195/15'), 'tire');
        assert.equal(detectMotionProductKind('195/65/15'), 'tire');
        assert.equal(extractProductSpecBadge('195/65/15', 'tire'), '195/65/15');

        // Battery codes without "بطارية": 60 امبير, 555, 80d 26 l
        assert.equal(detectMotionProductKind('60 امبير'), 'battery');
        assert.equal(detectMotionProductKind('555'), 'battery');
        assert.equal(detectMotionProductKind('80d 26 l'), 'battery');
        assert.equal(extractProductSpecBadge('80d 26 l', 'battery'), '80D26L');
        assert.equal(extractProductSpecBadge('555', 'battery'), '555');

        // Oil viscosities without "زيت": 5w30, 20w50, 10w30
        assert.equal(detectMotionProductKind('5w30'), 'oil');
        assert.equal(detectMotionProductKind('20w50'), 'oil');
        assert.equal(detectMotionProductKind('10w30'), 'oil');
        assert.equal(extractProductSpecBadge('20w50', 'oil'), '20W50');

        // Compact code expansion & shortened company matching
        assert.equal(expandCompactCodeTokens('195/65/15').includes('195/65r15'), true);
        assert.equal(expandCompactCodeTokens('80d 26 l').includes('80d26l'), true);
        assert.equal(normalizeCompanySearchName('شركة حلول خط الطاقة'), 'حلول خط الطاقه');

        const customCatalog: CompanyProductPrice[] = [
            {
                id: 'c-taim',
                productId: 'pr-b1',
                productName: '80D26L',
                companyId: 'co1',
                companyName: 'شركة ون تايم',
                category: 'خدمات',
                tierLabel: 'الافتراضي',
                price: 310,
                includesVat: true,
                updatedAt: 1000,
            },
            {
                id: 'c-line',
                productId: 'pr-o1',
                productName: '20W-50',
                companyId: 'co2',
                companyName: 'حلول خط الطاقة',
                category: 'زيوت',
                tierLabel: 'الافتراضي',
                price: 95,
                includesVat: true,
                updatedAt: 1000,
            },
        ];

        const m1 = matchPricesFromTranscript('كم سعر 80d 26 l شركة تايم', customCatalog, 4);
        assert.equal(m1[0]?.id, 'c-taim');
        const m2 = matchPricesFromTranscript('سعر 20w50 خط الطاقة', customCatalog, 4);
        assert.equal(m2[0]?.id, 'c-line');
    });

    it('handles Saudi workshop slang, STT typos, battery polarity warnings, and quantity bundles', () => {
        // Slang & STT typo tolerance
        assert.equal(normalizePricingQuery('برجيستون بالاحمر').includes('برجستون'), true);
        assert.equal(normalizePricingQuery('برجيستون بالاحمر').includes('بالحمر'), true);
        assert.equal(normalizePricingQuery('80 دي 26 ال').includes('80d26l'), true);
        assert.equal(normalizePricingQuery('سيفون').includes('فلتر زيت'), true);
        assert.equal(normalizePricingQuery('فحمات').includes('فرامل'), true);

        // Battery L/R polarity warning
        const warnL = detectBatteryPolarityWarning('80d 26 l');
        assert.ok(warnL && warnL.includes('(L)'));
        const warnR = detectBatteryPolarityWarning('', ['بطارية 80D26R']);
        assert.ok(warnR && warnR.includes('(R)'));

        // Quantities & Bundle building
        assert.equal(parseBundleQuantityForKind('أربع كفرات 195/15', 'tire'), 4);
        assert.equal(parseBundleQuantityForKind('كفرين مع ترصيص', 'tire'), 2);
        assert.equal(parseBundleQuantityForKind('4 علب زيت 5W30 + سيفون', 'oil'), 4);

        const bundleCatalog: CompanyProductPrice[] = [
            SAMPLE_CATALOG[0], // 195/65R15 بالحمر 230 with VAT
            {
                id: 'svc-bal',
                productId: 'pr-svc',
                productName: 'ترصيص ليزر',
                companyId: 'c1',
                companyName: 'بالحمر',
                category: 'خدمات',
                tierLabel: 'الافتراضي',
                price: 50,
                includesVat: true,
                updatedAt: 1000,
            },
        ];

        const bundle = buildBundleSuggestion('4 كفرات 195/65R15 بالحمر مع ترصيص', bundleCatalog);
        assert.ok(bundle);
        assert.equal(bundle.totalQty, 5);
        assert.equal(bundle.totalWithVat, 970);
    });
});
