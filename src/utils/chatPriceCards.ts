import type { CompanyProductPrice } from '../types/index.ts';
import {
    computeVatBreakdown,
    detectBatteryPolarityWarning,
    matchPricesFromTranscript,
    normalizePricingQuery,
} from './operationsMath.ts';

export type MotionProductKind = 'tire' | 'oil' | 'battery' | 'service';

export interface ComparisonOffer {
    item: CompanyProductPrice;
    beforeVat: number;
    vatAmount: number;
    withVat: number;
    diffAmount: number;
    diffPercent: number;
    isBest: boolean;
}

export interface PriceComparisonSummary {
    title: string;
    offers: ComparisonOffer[];
    bestPriceWithVat: number;
    maxSavings: number;
}

export interface BundleLineItem {
    item: CompanyProductPrice;
    quantity: number;
    unitBeforeVat: number;
    unitVat: number;
    unitWithVat: number;
    lineWithVat: number;
}

export interface DetectedPriceBundle {
    title: string;
    lines: BundleLineItem[];
    totalQty: number;
    totalBeforeVat: number;
    totalVat: number;
    totalWithVat: number;
}

function round2(n: number): number {
    return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function detectMotionProductKind(productName: string, category?: string): MotionProductKind {
    const raw = normalizePricingQuery(`${productName || ''} ${category || ''}`);

    if (
        /\b\d{2,3}\s*(?:ah|امبير|v)\b/i.test(raw) ||
        /\b\d{2,3}\s*[a-d]\s*\d{2}\s*[lr]\b/i.test(raw) ||
        /\b(?:din\s*\d+|ns\s*\d+|mf\s*\d+|5\d{2}|5\d{4})\b/i.test(raw) ||
        /بطار|فولت|امبير|اشتراك|12v/.test(raw)
    ) {
        return 'battery';
    }
    if (
        normalizePricingQuery(category || '') === 'كفرات' ||
        /\b\d{3}\s*[/\-r]\s*\d{2,3}(?:\s*[/\-r]\s*\d{2})?\b/i.test(raw) ||
        /كفر|اطار|برجستون|ميشلان|هانكوك|دنلوب|تويو|قودير|جنط/.test(raw)
    ) {
        return 'tire';
    }
    if (
        normalizePricingQuery(category || '') === 'زيوت' ||
        /\b(?:0|5|10|15|20|25|75|80|85)\s*w\s*[-]?\s*\d{2}\b/i.test(raw) ||
        /زيت|فلتر|سيفون|بترومين|شل|كاسترول|موبيل|توتال|فوكس|هيدروليك|قير/.test(raw)
    ) {
        return 'oil';
    }
    return 'service';
}

export function extractProductSpecBadge(productName: string, kind: MotionProductKind): string | null {
    const text = normalizePricingQuery(productName || '').toUpperCase();
    if (kind === 'tire') {
        const m = text.match(/\b(\d{3}\s*[/-]\s*\d{2,3}(?:\s*[/R-]\s*\d{2})?)\b/);
        return m ? m[1].replace(/\s+/g, '') : null;
    }
    if (kind === 'oil') {
        const m = text.match(/\b((?:0|5|10|15|20|25|75|80|85)\s*W\s*-?\s*\d{2})\b/);
        return m ? m[1].replace(/\s+/g, '') : null;
    }
    if (kind === 'battery') {
        const jis = text.match(/\b(\d{2,3})\s*([A-D])\s*(\d{2})\s*([LR])\b/);
        if (jis) return `${jis[1]}${jis[2]}${jis[3]}${jis[4]}`;
        const amp = text.match(/\b(\d{2,3})\s*(AH|امبير|V)\b/);
        if (amp) return `${amp[1]}${amp[2] === 'امبير' ? 'AH' : amp[2]}`;
        const din = text.match(/\b(DIN\s*\d+|NS\s*\d+|MF\s*\d+|5\d{2}|5\d{4})\b/);
        if (din) return din[1].replace(/\s+/g, '');
    }
    return null;
}

export function buildComparisonSummary(items: CompanyProductPrice[]): PriceComparisonSummary | null {
    if (items.length < 2) return null;

    // Pick unique best entry per company to avoid duplicate company tiers noise unless distinct companies exist
    const bestByCompany = new Map<string, { item: CompanyProductPrice; beforeVat: number; vatAmount: number; withVat: number }>();
    for (const item of items) {
        const vat = computeVatBreakdown(item.price, item.includesVat);
        const existing = bestByCompany.get(item.companyId);
        if (!existing || vat.withVat < existing.withVat) {
            bestByCompany.set(item.companyId, { item, ...vat });
        }
    }

    if (bestByCompany.size < 2) return null;

    const sorted = Array.from(bestByCompany.values()).sort((a, b) => a.withVat - b.withVat);
    const bestPriceWithVat = sorted[0].withVat;
    const highestPrice = sorted[sorted.length - 1].withVat;

    const offers: ComparisonOffer[] = sorted.map((entry, idx) => {
        const diffAmount = round2(Math.max(0, entry.withVat - bestPriceWithVat));
        const diffPercent =
            bestPriceWithVat > 0 ? round2((diffAmount / bestPriceWithVat) * 100) : 0;
        return {
            item: entry.item,
            beforeVat: entry.beforeVat,
            vatAmount: entry.vatAmount,
            withVat: entry.withVat,
            diffAmount,
            diffPercent,
            isBest: idx === 0 || diffAmount === 0,
        };
    });

    return {
        title: sorted[0].item.productName,
        offers,
        bestPriceWithVat,
        maxSavings: round2(Math.max(0, highestPrice - bestPriceWithVat)),
    };
}

function hydrateServerItem(
    raw: Record<string, unknown>,
    catalogPrices: CompanyProductPrice[]
): CompanyProductPrice | null {
    const rawId = typeof raw.id === 'string' ? raw.id : '';
    if (rawId) {
        const fromCatalog = catalogPrices.find((p) => p.id === rawId);
        if (fromCatalog) return fromCatalog;
    }
    const pName = String(raw.productName || '').trim();
    const cName = String(raw.companyName || '').trim();
    if (!pName || !cName) return null;

    const byName = catalogPrices.find(
        (p) =>
            normalizePricingQuery(p.productName) === normalizePricingQuery(pName) &&
            normalizePricingQuery(p.companyName) === normalizePricingQuery(cName)
    );
    if (byName) return byName;

    const price = Number(raw.withVat ?? raw.price ?? 0);
    if (!Number.isFinite(price) || price <= 0) return null;
    const cat = raw.category === 'زيوت' || raw.category === 'كفرات' || raw.category === 'خدمات' ? raw.category : 'خدمات';

    return {
        id: rawId || `srv-${pName}-${cName}`,
        productId: String(raw.productId || ''),
        productName: pName,
        companyId: String(raw.companyId || cName),
        companyName: cName,
        category: cat,
        tierLabel: String(raw.tierLabel || 'الافتراضي'),
        price,
        includesVat: true,
        notes: typeof raw.notes === 'string' ? raw.notes : '',
        updatedAt: Date.now(),
    };
}

export function parseBundleQuantityForKind(userText: string, kind: MotionProductKind): number {
    const q = normalizePricingQuery(userText);
    if (!q) return 1;

    const kindTerms =
        kind === 'tire'
            ? '(?:كفر|كفرات|كفرين|اطار|اطارات|اطارين|طقم)'
            : kind === 'oil'
                ? '(?:علبه|علب|علبتين|زيت|زيوت|لتر|جالون)'
                : kind === 'battery'
                    ? '(?:بطاريه|بطاريات|بطاريتين)'
                    : '(?:خدمه|خدمات|ترصيص|بلف|بلوف)';

    if (kind === 'tire' && /(?:^|\s)طقم(?=\s|$)/.test(q)) return 4;

    // Dual forms (e.g., كفرين, علبتين, بطاريتين, حبتين)
    const dualRegex = /(?:^|\s)(?:كفرين|اطارين|علبتين|بطاريتين|حبتين|قطعتين)(?=\s|$)/;
    if ((kind === 'tire' && /كفرين|اطارين/.test(q)) || (kind === 'oil' && /علبتين/.test(q)) || (kind === 'battery' && /بطاريتين/.test(q))) {
        return 2;
    }
    if (dualRegex.test(q) && kind !== 'service') return 2;

    const arabicQtyWords: Array<[RegExp, number]> = [
        [new RegExp(`(?:اربع|اربعه|4)\\s+${kindTerms}`), 4],
        [new RegExp(`(?:ثلاث|ثلاثه|3)\\s+${kindTerms}`), 3],
        [new RegExp(`(?:خمس|خمسه|5)\\s+${kindTerms}`), 5],
        [new RegExp(`(?:ست|سته|6)\\s+${kindTerms}`), 6],
        [new RegExp(`(?:اثنين|2)\\s+${kindTerms}`), 2],
        [new RegExp(`\\b(\\d{1,2})\\s+${kindTerms}`), 0],
    ];
    for (const [rx, fixedQty] of arabicQtyWords) {
        const m = q.match(rx);
        if (m) {
            const qty = fixedQty > 0 ? fixedQty : Number(m[1]);
            if (Number.isFinite(qty) && qty >= 2 && qty <= 24) return qty;
        }
    }

    // Generic standalone pattern like "اربع حبات" / "4 حبات"
    const generic = q.match(/(?:^|\s)(2|3|4|5|6|8|12)\s+(?:حبه|حبات|قطع|قطعه)(?=\s|$)/);
    if (generic && kind !== 'service') {
        return Number(generic[1]);
    }
    return 1;
}

export function buildBundleSuggestion(
    userText: string,
    cards: CompanyProductPrice[]
): DetectedPriceBundle | null {
    if (cards.length === 0) return null;

    // Select distinct products only (avoid adding two competing companies for the same product)
    const distinctProducts: CompanyProductPrice[] = [];
    const seenProdNorms = new Set<string>();
    for (const c of cards) {
        const pNorm = normalizePricingQuery(c.productName);
        if (!seenProdNorms.has(pNorm)) {
            seenProdNorms.add(pNorm);
            distinctProducts.push(c);
        }
    }

    const lines: BundleLineItem[] = distinctProducts.map((item) => {
        const kind = detectMotionProductKind(item.productName, item.category);
        const quantity = parseBundleQuantityForKind(userText, kind);
        const vat = computeVatBreakdown(item.price, item.includesVat);
        return {
            item,
            quantity,
            unitBeforeVat: vat.beforeVat,
            unitVat: vat.vatAmount,
            unitWithVat: vat.withVat,
            lineWithVat: round2(vat.withVat * quantity),
        };
    });

    const totalQty = lines.reduce((s, l) => s + l.quantity, 0);
    if (totalQty < 2 && lines.length < 2) return null;

    const totalBeforeVat = round2(lines.reduce((s, l) => s + l.unitBeforeVat * l.quantity, 0));
    const totalVat = round2(lines.reduce((s, l) => s + l.unitVat * l.quantity, 0));
    const totalWithVat = round2(lines.reduce((s, l) => s + l.unitWithVat * l.quantity, 0));

    return {
        title: lines.length > 1 ? `باقة فاتورة جاهزة (${lines.length} أصناف)` : `حساب كمية (${lines[0].quantity}×)`,
        lines,
        totalQty,
        totalBeforeVat,
        totalVat,
        totalWithVat,
    };
}

export function resolveMessagePriceVisuals(params: {
    userText: string;
    assistantText: string;
    serverMatched?: Array<Record<string, unknown>>;
    catalogPrices: CompanyProductPrice[];
    maxCards?: number;
}): {
    cards: CompanyProductPrice[];
    comparison: PriceComparisonSummary | null;
    bundle: DetectedPriceBundle | null;
    polarityWarning: string | null;
} {
    const { userText, assistantText, serverMatched = [], catalogPrices, maxCards = 4 } = params;
    const combinedText = `${userText || ''} ${assistantText || ''}`.trim();
    const qNorm = normalizePricingQuery(combinedText);
    const userNorm = normalizePricingQuery(userText || '');

    const cardMap = new Map<string, CompanyProductPrice>();
    for (const raw of serverMatched) {
        const hydrated = hydrateServerItem(raw, catalogPrices);
        if (hydrated && !cardMap.has(hydrated.id)) {
            cardMap.set(hydrated.id, hydrated);
        }
    }

    const isComparisonIntent = /قارن|مقارن|ارخص|اوفر|الفرق بين|كل الشركات|جميع الشركات/.test(userNorm);
    const hasPriceSignalInReply = /\d+(?:\.\d+)?/.test(assistantText || '') || /ريال|ر\.س|ضريب|شامل|سعر/.test(qNorm);

    if (cardMap.size === 0 && (hasPriceSignalInReply || isComparisonIntent)) {
        const transcriptMatches = matchPricesFromTranscript(combinedText, catalogPrices, isComparisonIntent ? 8 : 6);
        for (const item of transcriptMatches) {
            if (!cardMap.has(item.id)) {
                cardMap.set(item.id, item);
            }
        }
    }

    const allCards = Array.from(cardMap.values());
    if (allCards.length === 0) {
        return {
            cards: [],
            comparison: null,
            bundle: null,
            polarityWarning: detectBatteryPolarityWarning(userText),
        };
    }

    // Check if the first top-matched product appears across multiple companies in comparison/multi-result cases
    const topProductNorm = normalizePricingQuery(allCards[0].productName);
    const sameProductOffers = allCards.filter((c) => {
        const cProd = normalizePricingQuery(c.productName);
        return cProd === topProductNorm || cProd.includes(topProductNorm) || topProductNorm.includes(cProd);
    });

    const comparison =
        isComparisonIntent || sameProductOffers.length >= 2
            ? buildComparisonSummary(sameProductOffers.length >= 2 ? sameProductOffers : allCards)
            : null;

    const bundle = !isComparisonIntent && !comparison ? buildBundleSuggestion(userText, allCards.slice(0, maxCards)) : null;
    const polarityWarning = detectBatteryPolarityWarning(
        userText,
        allCards.map((c) => c.productName)
    );

    return {
        cards: allCards.slice(0, maxCards),
        comparison,
        bundle,
        polarityWarning,
    };
}
