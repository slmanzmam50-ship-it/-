import type { Branch, PriceCategory, ServiceRequest, WorkerOperation } from '../types';

export interface OperationsSummary {
    totalIncome: number;
    totalWithInvoice: number;
    totalWithoutInvoice: number;
    totalNormalExpenses: number;
    totalCashLoans: number;
    totalExpenses: number;
    totalNetwork: number;
    totalCredit: number;
    totalWorkerDebt: number;
    totalCashSales: number;
    expectedCash: number;
}

/** Computes consistent daily/period financial totals across supervisor, admin, and reconciliation views. */
export function calculateOperationsSummary(operations: WorkerOperation[]): OperationsSummary {
    let totalIncome = 0;
    let totalWithInvoice = 0;
    let totalWithoutInvoice = 0;
    let totalNormalExpenses = 0;
    let totalCashLoans = 0;
    let totalNetwork = 0;
    let totalCredit = 0;
    let totalWorkerDebt = 0;
    let totalCashSales = 0;

    for (const op of operations) {
        const price = op.price || 0;
        const expense = op.expenseAmount || 0;
        const tip = op.tipAmount || 0;

        if (op.isCashLoan) {
            totalCashLoans += expense;
            continue;
        }

        totalIncome += price;
        if (op.hasInvoice) {
            totalWithInvoice += price;
        } else {
            totalWithoutInvoice += price;
        }

        totalNormalExpenses += expense + tip;

        if (op.paymentMethod === 'network') {
            totalNetwork += price;
        } else if (op.paymentMethod === 'credit') {
            if (op.hasInvoice) {
                totalCredit += price;
            } else {
                totalWorkerDebt += price;
            }
        } else if (op.paymentMethod === 'cash') {
            totalCashSales += price;
        }
    }

    const totalExpenses = totalNormalExpenses + totalCashLoans;
    const expectedCash = totalIncome - totalNetwork - totalCredit - totalWorkerDebt - totalExpenses;

    return {
        totalIncome,
        totalWithInvoice,
        totalWithoutInvoice,
        totalNormalExpenses,
        totalCashLoans,
        totalExpenses,
        totalNetwork,
        totalCredit,
        totalWorkerDebt,
        totalCashSales,
        expectedCash,
    };
}

/** Escapes HTML special characters to prevent XSS when building HTML strings (map markers, Word exports). */
export function escapeHtml(value: string | undefined | null): string {
    if (!value) return '';
    return String(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

/** Ensures image URLs use http(s) or image data URIs before embedding into HTML strings. */
export function sanitizeImageUrl(url: string | undefined | null): string | null {
    if (!url) return null;
    const trimmed = url.trim();
    if (/^https?:\/\//i.test(trimmed) || /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(trimmed)) {
        return escapeHtml(trimmed);
    }
    return null;
}

const ARABIC_TO_ENG_DIGITS: Record<string, string> = {
    '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4',
    '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
};

export function formatAndValidatePlate(input: string): { formatted: string; isValid: boolean } {
    const clean = input.replace(/[\s\-|\\/,_.]/g, '');
    const digitsMatch = clean.match(/[0-9\u0660-\u0669]/g) || [];
    const lettersMatch = clean.match(/[\u0621-\u064Aa-zA-Z]/g) || [];

    if (digitsMatch.length !== 4 || lettersMatch.length !== 3) {
        return {
            formatted: input.trim(),
            isValid: false,
        };
    }

    const normalizedDigits = digitsMatch.map((d) => ARABIC_TO_ENG_DIGITS[d] || d).join('');
    const formattedLetters = lettersMatch.join(' ');

    return {
        formatted: `${formattedLetters} | ${normalizedDigits}`,
        isValid: true,
    };
}

export function guessPlateFormat(input: string): string {
    const clean = input.replace(/[\s\-|\\/,_.]/g, '');
    const digitsMatch = clean.match(/[0-9\u0660-\u0669]/g) || [];
    const lettersMatch = clean.match(/[\u0621-\u064Aa-zA-Z]/g) || [];

    const normalizedDigits = digitsMatch.map((d) => ARABIC_TO_ENG_DIGITS[d] || d).join('');
    const formattedLetters = lettersMatch.join(' ');

    if (formattedLetters && normalizedDigits) {
        return `${formattedLetters} | ${normalizedDigits}`;
    }
    return input.trim();
}

export function normalizeArabicSimple(str: string): string {
    if (!str) return '';
    return str
        .toLowerCase()
        .replace(/[أإآ]/g, 'ا')
        .replace(/ة/g, 'ه')
        .replace(/ى/g, 'ي')
        .replace(/[\u064B-\u0652]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

export function getServiceRequestStatusInfo(status: ServiceRequest['status']): {
    label: string;
    detailedLabel: string;
    color: string;
    bgRgba: string;
} {
    switch (status) {
        case 'active':
            return {
                label: 'نشط',
                detailedLabel: 'نشط (قيد الانتظار)',
                color: '#f59e0b',
                bgRgba: 'rgba(245, 158, 11, 0.12)',
            };
        case 'completed':
            return {
                label: 'مكتمل',
                detailedLabel: 'مكتمل ومستلم',
                color: 'var(--success)',
                bgRgba: 'rgba(16, 185, 129, 0.12)',
            };
        case 'transferred':
            return {
                label: 'محول',
                detailedLabel: 'محول لكافة الفروع',
                color: 'var(--primary-color)',
                bgRgba: 'rgba(59, 130, 246, 0.12)',
            };
        case 'partial':
            return {
                label: 'إنجاز جزئي',
                detailedLabel: 'خدمات ناقصة',
                color: 'var(--accent-orange)',
                bgRgba: 'rgba(249, 115, 22, 0.12)',
            };
        case 'rejected':
            return {
                label: 'مرفوض',
                detailedLabel: 'مرفوض',
                color: 'var(--error)',
                bgRgba: 'rgba(239, 68, 68, 0.12)',
            };
    }
}

export function buildDriverTicketText(
    request: ServiceRequest,
    origin: string,
    branches: Branch[] = []
): string {
    const qrUrl = `${origin}/qr?id=${encodeURIComponent(request.id)}`;
    const mapUrl = `${origin}/map?request=${encodeURIComponent(request.id)}`;

    let targetLine = '';
    if (request.targetBranchIds?.includes('all')) {
        targetLine = '📍 الفروع المتاحة: جميع فروع الشبكة';
    } else if (request.targetBranchIds?.length) {
        const names = request.targetBranchIds
            .slice(0, 3)
            .map((id) => branches.find((b) => b.id === id)?.name || id)
            .join(' • ');
        const extra = request.targetBranchIds.length > 3 ? ` (+${request.targetBranchIds.length - 3})` : '';
        targetLine = `📍 الفروع المحددة: ${names}${extra}`;
    }

    return [
        '🚗 *مراكز خدمة سلمان زمام الخالدي*',
        `🎫 *تذكرة طلب صيانة:* #${request.id}`,
        `🚘 *اللوحة:* ${request.plateNumber}`,
        `🔧 *الخدمة:* ${request.serviceDescription}`,
        targetLine,
        '',
        '🗺️ *التوجيه للخريطة وأقرب فرع:*',
        mapUrl,
        '',
        '📱 *عرض الباركود (QR) للمسح بالفرع:*',
        qrUrl,
    ]
        .filter((line) => line !== undefined && line !== '')
        .join('\n');
}

export interface BranchPerformanceRow {
    branchId: string;
    branchName: string;
    totalHandled: number;
    completedCount: number;
    rejectedCount: number;
    transferredCount: number;
    avgMinutes: number | null;
}

export interface ServiceDemandRow {
    service: string;
    count: number;
    percentage: number;
}

export interface PeakHourRow {
    hour: number;
    label: string;
    count: number;
}

export interface PeakAndPerformanceStats {
    totalRequests: number;
    completedCount: number;
    activeCount: number;
    completionRate: number;
    avgCompletionMinutes: number | null;
    peakHour: PeakHourRow | null;
    peakHours: PeakHourRow[];
    topBranches: BranchPerformanceRow[];
    topServices: ServiceDemandRow[];
}

export function computePeakAndBranchPerformance(
    requests: ServiceRequest[],
    branches: Branch[] = []
): PeakAndPerformanceStats {
    const branchNameMap = new Map<string, string>();
    for (const b of branches) {
        branchNameMap.set(b.id, b.name);
    }

    const totalRequests = requests.length;
    let completedCount = 0;
    let activeCount = 0;
    let durationSumMins = 0;
    let durationSamples = 0;

    const hourCounts = new Array<number>(24).fill(0);
    const serviceMap = new Map<string, number>();
    const branchAgg = new Map<
        string,
        {
            branchId: string;
            branchName: string;
            totalHandled: number;
            completedCount: number;
            rejectedCount: number;
            transferredCount: number;
            durationSum: number;
            durationCount: number;
        }
    >();

    for (const r of requests) {
        if (r.status === 'completed') completedCount += 1;
        if (r.status === 'active') activeCount += 1;

        if (r.createdAt) {
            const hour = new Date(r.createdAt).getHours();
            if (hour >= 0 && hour < 24) {
                hourCounts[hour] += 1;
            }
        }

        if (r.status === 'completed' && r.completedAt && r.createdAt && r.completedAt > r.createdAt) {
            const mins = (r.completedAt - r.createdAt) / 60000;
            durationSumMins += mins;
            durationSamples += 1;
        }

        const rawServices = (r.serviceDescription || '')
            .split(/[,،+|/\n]+/)
            .map((s) => s.trim())
            .filter(Boolean);
        const serviceTokens = rawServices.length > 0 ? rawServices : ['خدمة عامة'];
        for (const token of serviceTokens) {
            serviceMap.set(token, (serviceMap.get(token) || 0) + 1);
        }

        if (r.branchId) {
            const existing = branchAgg.get(r.branchId) || {
                branchId: r.branchId,
                branchName: r.branchName || branchNameMap.get(r.branchId) || r.branchId,
                totalHandled: 0,
                completedCount: 0,
                rejectedCount: 0,
                transferredCount: 0,
                durationSum: 0,
                durationCount: 0,
            };
            existing.totalHandled += 1;
            if (r.status === 'completed') {
                existing.completedCount += 1;
                if (r.completedAt && r.createdAt && r.completedAt > r.createdAt) {
                    existing.durationSum += (r.completedAt - r.createdAt) / 60000;
                    existing.durationCount += 1;
                }
            } else if (r.status === 'rejected') {
                existing.rejectedCount += 1;
            } else if (r.status === 'transferred') {
                existing.transferredCount += 1;
            }
            branchAgg.set(r.branchId, existing);
        }
    }

    const peakHours: PeakHourRow[] = hourCounts.map((count, hour) => ({
        hour,
        label: `${hour}:00`,
        count,
    }));

    let peakHour: PeakHourRow | null = null;
    for (const row of peakHours) {
        if (row.count > 0 && (!peakHour || row.count > peakHour.count)) {
            peakHour = row;
        }
    }

    const topBranches: BranchPerformanceRow[] = Array.from(branchAgg.values())
        .map((b) => ({
            branchId: b.branchId,
            branchName: b.branchName,
            totalHandled: b.totalHandled,
            completedCount: b.completedCount,
            rejectedCount: b.rejectedCount,
            transferredCount: b.transferredCount,
            avgMinutes: b.durationCount > 0 ? Math.round(b.durationSum / b.durationCount) : null,
        }))
        .sort((a, b) => b.totalHandled - a.totalHandled);

    const totalServiceMentions = Array.from(serviceMap.values()).reduce((sum, n) => sum + n, 0) || 1;
    const topServices: ServiceDemandRow[] = Array.from(serviceMap.entries())
        .map(([service, count]) => ({
            service,
            count,
            percentage: Math.round((count / totalServiceMentions) * 100),
        }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 8);

    return {
        totalRequests,
        completedCount,
        activeCount,
        completionRate: totalRequests > 0 ? Math.round((completedCount / totalRequests) * 100) : 0,
        avgCompletionMinutes: durationSamples > 0 ? Math.round(durationSumMins / durationSamples) : null,
        peakHour,
        peakHours,
        topBranches,
        topServices,
    };
}

export interface VatBreakdown {
    beforeVat: number;
    vatAmount: number;
    withVat: number;
}

const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

/** Computes 15% VAT breakdown whether the entered price is tax-inclusive or tax-exclusive. */
export function computeVatBreakdown(price: number, includesVat: boolean): VatBreakdown {
    const safePrice = Number.isFinite(price) && price > 0 ? price : 0;
    if (includesVat) {
        const withVat = round2(safePrice);
        const beforeVat = round2(withVat / 1.15);
        const vatAmount = round2(withVat - beforeVat);
        return { beforeVat, vatAmount, withVat };
    }
    const beforeVat = round2(safePrice);
    const vatAmount = round2(beforeVat * 0.15);
    const withVat = round2(beforeVat + vatAmount);
    return { beforeVat, vatAmount, withVat };
}

/** Normalizes voice STT & typo variants into canonical Arabic/alphanumeric automotive tokens. */
export function normalizeVoicePhonetics(str: string): string {
    if (!str) return '';
    return str
        // Spoken Arabic viscosity / battery letters
        .replace(/(^|\s)(?:دبليو|w)(?=\s|$)/gi, '$1w')
        .replace(/(^|\s)خمسه\s+w\s+ثلاثين(?=\s|$)/g, '$15w30')
        .replace(/(^|\s)عشره\s+w\s+ثلاثين(?=\s|$)/g, '$110w30')
        .replace(/(^|\s)عشرين\s+w\s+خمسين(?=\s|$)/g, '$120w50')
        .replace(/(^|\s)(\d+)\s+دي\s+(\d+)\s+ال(?=\s|$)/g, '$1$2d$3l')
        .replace(/(^|\s)(\d+)\s+دي\s+(\d+)\s+ار(?=\s|$)/g, '$1$2d$3r')
        // Brand & shop STT tolerances
        .replace(/(^|\s)(?:بريجستون|برجيستون|بريدجستون)(?=\s|$)/g, '$1برجستون')
        .replace(/(^|\s)(?:ميشيلان|مشلان|ميشلين)(?=\s|$)/g, '$1ميشلان')
        .replace(/(^|\s)(?:هنكوك|هان كوك)(?=\s|$)/g, '$1هانكوك')
        .replace(/(^|\s)(?:بالاحمر|بن حمر|بن الحمر|با لحمر)(?=\s|$)/g, '$1بالحمر')
        .replace(/(^|\s)(?:وان تايم|ونتايم|1 تايم)(?=\s|$)/g, '$1ون تايم')
        .replace(/(^|\s)(?:دنلب|دانلوب)(?=\s|$)/g, '$1دنلوب')
        .replace(/(^|\s)(?:سيفون)(?=\s|$)/g, '$1سيفون فلتر زيت')
        .replace(/(^|\s)(?:فحمات|اقمشه|تيل)(?=\s|$)/g, '$1فحمات اقمشه فرامل')
        .replace(/(^|\s)(?:رن فلات|رين فلات|ران فلات)(?=\s|$)/g, '$1رن فلات runflat')
        .replace(/(^|\s)(?:بلوف|بلف)(?=\s|$)/g, '$1بلف صمام')
        .replace(/(^|\s)(?:مويه رديتر|ماء رديتر|مويه لديتر)(?=\s|$)/g, '$1مويه رديتر تبريد')
        .replace(/(^|\s)(?:بواجي|شمعات)(?=\s|$)/g, '$1بواجي شمعات');
}

/** Normalizes Arabic letters and Arabic-Indic digits so tire sizes & product names match seamlessly. */
export function normalizePricingQuery(str: string): string {
    if (!str) return '';
    const base = str
        .replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d).toString())
        .replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d).toString())
        .toLowerCase()
        .replace(/[أإآ]/g, 'ا')
        .replace(/ة/g, 'ه')
        .replace(/ى/g, 'ي')
        .replace(/[\u064B-\u0652]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
    return normalizeVoicePhonetics(base).replace(/\s+/g, ' ').trim();
}

/** Strips common corporate prefixes ("شركة", "مؤسسة", "الجديدة") for resilient partial/fuzzy matching. */
export function normalizeCompanySearchName(name: string): string {
    return normalizePricingQuery(name)
        .replace(/^(?:شركه|شركة|مؤسسه|مؤسسة|مجموعه|مجموعة|مصنع|مركز)\s+/g, '')
        .replace(/\b(?:شركه|مؤسسه|الجديده)\b/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

/** Produces normalized canonical tokens so `195/65/15`, `80d 26 l`, and `5w-30` match cleanly. */
export function expandCompactCodeTokens(text: string): string[] {
    const norm = normalizePricingQuery(text);
    const out = new Set<string>();

    // Tire variants: 195/65/15 -> 195/65/15, 195/65r15, 195, 65, 15
    for (const m of norm.matchAll(/\b(\d{3})\s*[/-]\s*(\d{2,3})(?:\s*[/r-]\s*(\d{2}))?\b/g)) {
        const w = m[1];
        const a = m[2];
        const r = m[3];
        out.add(w);
        out.add(a);
        if (r) {
            out.add(r);
            out.add(`${w}/${a}/${r}`);
            out.add(`${w}/${a}r${r}`);
            out.add(`${w}/${r}`);
        } else {
            out.add(`${w}/${a}`);
        }
    }

    // Battery JIS spaced codes: "80d 26 l" -> "80d26l"
    for (const m of norm.matchAll(/\b(\d{2,3})\s*([a-d])\s*(\d{2})\s*([lr])\b/g)) {
        out.add(`${m[1]}${m[2]}${m[3]}${m[4]}`);
    }

    // Oil SAE spaced/dashed codes: "5w-30", "20w 50" -> "5w30", "20w50"
    for (const m of norm.matchAll(/\b(0|5|10|15|20|25|75|80|85)\s*w\s*[-]?\s*(\d{2})\b/g)) {
        out.add(`${m[1]}w${m[2]}`);
    }

    return Array.from(out);
}

export function inferPriceCategory(productName: string, explicitCategory?: string): PriceCategory {
    const catNorm = normalizePricingQuery(explicitCategory || '');
    if (catNorm.includes('زيت') || catNorm.includes('oil') || catNorm.includes('فلتر')) return 'زيوت';
    if (catNorm.includes('كفر') || catNorm.includes('اطار') || catNorm.includes('tire') || catNorm.includes('tyre')) return 'كفرات';
    if (catNorm.includes('خدم') || catNorm.includes('صيان') || catNorm.includes('service') || catNorm.includes('غسيل')) return 'خدمات';

    const nameNorm = normalizePricingQuery(productName);
    if (
        nameNorm.includes('كفر') ||
        nameNorm.includes('اطار') ||
        nameNorm.includes('برجستون') ||
        nameNorm.includes('ميشلان') ||
        nameNorm.includes('هانكوك') ||
        nameNorm.includes('يوكوهاما') ||
        nameNorm.includes('دنلوب') ||
        /\b\d{3}\s*[/\-r]\s*\d{2,3}(?:\s*[/\-r]\s*\d{2})?\b/.test(nameNorm)
    ) {
        return 'كفرات';
    }
    if (
        nameNorm.includes('زيت') ||
        nameNorm.includes('فلتر') ||
        nameNorm.includes('سيفون') ||
        nameNorm.includes('بترومين') ||
        nameNorm.includes('شل') ||
        /\b(0|5|10|15|20|25|75|80|85)\s*w\s*[-]?\s*\d{2}\b/.test(nameNorm)
    ) {
        return 'زيوت';
    }
    return 'خدمات';
}

/** Warns clearly if a battery inquiry/result carries L (Left) or R (Right) terminal polarity. */
export function detectBatteryPolarityWarning(
    queryText: string,
    productNames: string[] = []
): string | null {
    const combined = normalizePricingQuery(`${queryText} ${productNames.join(' ')}`);
    const matches = Array.from(combined.matchAll(/\b\d{2,3}\s*[a-d]\s*\d{2}\s*([lr])\b/gi));
    if (matches.length === 0) return null;
    const sides = new Set(matches.map((m) => m[1].toUpperCase()));
    if (sides.has('L') && sides.has('R')) {
        return 'تنبيه القطب: توجد بطاريات بقطب يسار (L) ويمين (R) — تأكد من مطابقة اتجاه أصابع البطارية للسيارة.';
    }
    if (sides.has('L')) {
        return 'تنبيه القطب: هذا الكود ينتهي بحرف (L) أي قطب يسار — تأكد قبل التركيب أن السيارة ليست (R) يمين.';
    }
    return 'تنبيه القطب: هذا الكود ينتهي بحرف (R) أي قطب يمين — تأكد قبل التركيب أن السيارة ليست (L) يسار.';
}

export interface ParsedExcelPriceRow {
    productName: string;
    category: PriceCategory;
    companyName: string;
    tierLabel: string;
    price: number;
    includesVat: boolean;
    notes?: string;
}

export function parseCompanyPricesExcelRows(
    rawRows: Record<string, unknown>[],
    defaultIncludesVat = true
): { rows: ParsedExcelPriceRow[]; skippedCount: number } {
    const pickField = (row: Record<string, unknown>, candidates: string[]): string => {
        const entries = Object.entries(row);
        for (const candidate of candidates) {
            const cNorm = normalizePricingQuery(candidate);
            const found = entries.find(([k]) => normalizePricingQuery(k).includes(cNorm));
            if (found && found[1] !== undefined && found[1] !== null && String(found[1]).trim() !== '') {
                return String(found[1]).trim();
            }
        }
        return '';
    };

    const parseBooleanVat = (raw: string): boolean => {
        const v = normalizePricingQuery(raw);
        if (!v) return defaultIncludesVat;
        if (v.includes('لا') || v.includes('قبل') || v === 'no' || v === 'false' || v === '0') return false;
        if (v.includes('نعم') || v.includes('شامل') || v === 'yes' || v === 'true' || v === '1') return true;
        return defaultIncludesVat;
    };

    const rows: ParsedExcelPriceRow[] = [];
    let skippedCount = 0;

    for (const raw of rawRows) {
        const productName = pickField(raw, ['المنتج', 'اسم المنتج', 'الصنف', 'product', 'item']);
        const companyName = pickField(raw, ['الشركة', 'اسم الشركة', 'company']);
        const rawPriceStr = pickField(raw, ['السعر', 'سعر', 'price', 'amount'])
            .replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d).toString())
            .replace(/[^\d.]/g, '');
        const price = parseFloat(rawPriceStr);

        if (!productName || !companyName || !Number.isFinite(price) || price <= 0) {
            skippedCount += 1;
            continue;
        }

        const explicitCategory = pickField(raw, ['القسم', 'التصنيف', 'category', 'type']);
        const tierLabel = pickField(raw, ['الفئة', 'فئة السعر', 'النوع', 'tier', 'variant']) || 'الافتراضي';
        const rawVat = pickField(raw, ['شامل الضريبة', 'الضريبة', 'vat', 'tax']);
        const notes = pickField(raw, ['ملاحظات', 'ملاحظة', 'notes', 'note']) || undefined;

        rows.push({
            productName,
            category: inferPriceCategory(productName, explicitCategory),
            companyName,
            tierLabel,
            price: round2(price),
            includesVat: parseBooleanVat(rawVat),
            notes,
        });
    }

    return { rows, skippedCount };
}

export type ChatContentBlock =
    | { type: 'text'; text: string }
    | { type: 'table'; headers: string[]; rows: string[][] };

/** Splits Markdown text into prose blocks and structured Markdown tables for clean rendering. */
export function parseChatContentBlocks(rawText: string): ChatContentBlock[] {
    const lines = String(rawText || '').replace(/\r\n/g, '\n').split('\n');
    const blocks: ChatContentBlock[] = [];
    let textBuf: string[] = [];

    const flushText = () => {
        if (textBuf.length > 0) {
            blocks.push({ type: 'text', text: textBuf.join('\n') });
            textBuf = [];
        }
    };

    const parsePipeRow = (line: string): string[] => {
        const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
        return trimmed.split('|').map((c) => c.trim());
    };

    const isSeparatorRow = (line: string): boolean => {
        const cells = parsePipeRow(line);
        return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c));
    };

    let i = 0;
    while (i < lines.length) {
        const cur = lines[i];
        const next = i + 1 < lines.length ? lines[i + 1] : '';
        if (cur.includes('|') && next.includes('|') && isSeparatorRow(next)) {
            flushText();
            const headers = parsePipeRow(cur);
            const rows: string[][] = [];
            i += 2;
            while (i < lines.length && lines[i].includes('|') && lines[i].trim().length > 0) {
                if (!isSeparatorRow(lines[i])) {
                    rows.push(parsePipeRow(lines[i]));
                }
                i += 1;
            }
            blocks.push({ type: 'table', headers, rows });
            continue;
        }
        textBuf.push(cur);
        i += 1;
    }

    flushText();
    return blocks;
}

/** Matches prices relevant to spoken or typed AI conversation text cleanly. */
export function matchPricesFromTranscript<
    T extends { productName: string; companyName: string; tierLabel?: string; category?: string }
>(transcript: string, prices: T[], maxResults = 4): T[] {
    const q = normalizePricingQuery(transcript);
    if (!q || prices.length === 0) return [];

    const stopWords = new Set([
        'كم', 'سعر', 'شركه', 'شركة', 'مؤسسه', 'كفر', 'زيت', 'بطاريه',
        'الضريبه', 'شامل', 'قبل', 'ريال', 'ر.س', 'لشركه', 'عن', 'مع', 'في', 'من', 'جديده',
    ]);
    const rawTokens = q
        .split(/\s+/)
        .map((t) => t.replace(/[^\u0600-\u06FFa-z0-9/.-]/gi, ''))
        .filter((t) => t.length >= 2 && !stopWords.has(t));
    const expanded = expandCompactCodeTokens(q);
    const tokens = Array.from(new Set([...rawTokens, ...expanded]));

    if (tokens.length === 0) return [];

    const scored: Array<{ item: T; score: number }> = [];
    for (const item of prices) {
        const pNorm = normalizePricingQuery(item.productName);
        const pCompact = pNorm.replace(/[\s/-]+/g, '');
        const pExpanded = expandCompactCodeTokens(item.productName);
        const cNorm = normalizeCompanySearchName(item.companyName);
        const cCompact = cNorm.replace(/\s+/g, '');

        let score = 0;
        let matchedProduct = false;
        let matchedCompany = false;

        for (const tok of tokens) {
            const tokCompact = tok.replace(/[\s/-]+/g, '');
            if (pNorm.includes(tok) || pExpanded.includes(tok) || (tokCompact.length >= 3 && pCompact.includes(tokCompact))) {
                score += /\d/.test(tok) ? 5 : 3;
                matchedProduct = true;
            }
            if (cNorm.includes(tok) || (tokCompact.length >= 3 && cCompact.includes(tokCompact))) {
                score += 4;
                matchedCompany = true;
            }
        }
        if (matchedProduct && matchedCompany) score += 6;
        if (score >= 4) {
            scored.push({ item, score });
        }
    }

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, maxResults).map((s) => s.item);
}

/** Formats a clean Arabic WhatsApp quote snippet for a company price entry. */
export function buildWhatsAppPriceMessage(entry: {
    productName: string;
    companyName: string;
    tierLabel?: string;
    price: number;
    includesVat: boolean;
    notes?: string;
}): string {
    const vat = computeVatBreakdown(entry.price, entry.includesVat);
    const tier = entry.tierLabel && entry.tierLabel !== 'الافتراضي' ? ` (${entry.tierLabel})` : '';
    const lines = [
        `*عرض سعر - مراكز خدمة سلمان زمام الخالدي*`,
        `• *المنتج:* ${entry.productName}${tier}`,
        `• *الشركة:* ${entry.companyName}`,
        `• *قبل الضريبة:* ${vat.beforeVat.toFixed(2)} ر.س`,
        `• *الضريبة (15%):* ${vat.vatAmount.toFixed(2)} ر.س`,
        `• *الإجمالي شامل الضريبة:* ${vat.withVat.toFixed(2)} ر.س`,
    ];
    if (entry.notes) lines.push(`• *ملاحظات:* ${entry.notes}`);
    return lines.join('\n');
}
