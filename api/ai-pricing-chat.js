import crypto from 'node:crypto';
import { applyCorsHeaders } from './_security.js';
import { FIREBASE_PROJECT_ID, getAdminAccessToken, verifyFirebaseIdToken } from './_firebaseAdmin.js';

const FIRESTORE_BASE = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents`;
const PREFERRED_GEMINI_MODELS = [
    'gemini-3.5-flash-lite',
    'gemini-3-flash-preview',
    'gemini-3.6-flash',
    'gemini-3.8-flash',
    'gemini-3.1-flash-lite',
    'gemini-flash-latest',
    'gemini-2.5-flash',
];

const FALLBACK_LIVE_MODELS = [
    'gemini-4-live',
    'gemini-3.8-live',
    'gemini-3-live',
    'gemini-2.5-flash-native-audio-preview-09-2025',
    'gemini-2.5-flash-native-audio-preview',
];

let cachedWorkingModel = '';
let cachedWorkingLiveModel = '';
let cachedDiscoveredModels = [];
let cachedDiscoveredAt = 0;

function generateId(prefix) {
    return `${prefix}${crypto.randomBytes(6).toString('hex')}`;
}

function round2(n) {
    return Math.round((n + Number.EPSILON) * 100) / 100;
}

function computeVatBreakdown(price, includesVat) {
    const safePrice = Number.isFinite(price) && price > 0 ? price : 0;
    if (includesVat) {
        const withVat = round2(safePrice);
        const beforeVat = round2(withVat / 1.15);
        return { beforeVat, vatAmount: round2(withVat - beforeVat), withVat };
    }
    const beforeVat = round2(safePrice);
    const vatAmount = round2(beforeVat * 0.15);
    return { beforeVat, vatAmount, withVat: round2(beforeVat + vatAmount) };
}

function normalizeVoicePhonetics(str) {
    if (!str) return '';
    return str
        .replace(/(^|\s)(?:دبليو|w)(?=\s|$)/gi, '$1w')
        .replace(/(^|\s)خمسه\s+w\s+ثلاثين(?=\s|$)/g, '$15w30')
        .replace(/(^|\s)عشره\s+w\s+ثلاثين(?=\s|$)/g, '$110w30')
        .replace(/(^|\s)عشرين\s+w\s+خمسين(?=\s|$)/g, '$120w50')
        .replace(/(^|\s)(\d+)\s+دي\s+(\d+)\s+ال(?=\s|$)/g, '$1$2d$3l')
        .replace(/(^|\s)(\d+)\s+دي\s+(\d+)\s+ار(?=\s|$)/g, '$1$2d$3r')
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

function normalizeQuery(str) {
    if (!str) return '';
    const base = String(str)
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

function normalizeCompanyNameForMatch(name) {
    return normalizeQuery(name)
        .replace(/^(?:شركه|شركة|مؤسسه|مؤسسة|مجموعه|مجموعة|مصنع|مركز)\s+/g, '')
        .replace(/\b(?:شركه|مؤسسه|الجديده)\b/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

function expandCodeVariants(str) {
    const norm = normalizeQuery(str);
    const out = new Set();
    for (const m of norm.matchAll(/\b(\d{3})\s*[/\-]\s*(\d{2,3})(?:\s*[/\-r]\s*(\d{2}))?\b/g)) {
        out.add(m[1]);
        out.add(m[2]);
        if (m[3]) {
            out.add(m[3]);
            out.add(`${m[1]}/${m[2]}/${m[3]}`);
            out.add(`${m[1]}/${m[2]}r${m[3]}`);
            out.add(`${m[1]}/${m[3]}`);
        } else {
            out.add(`${m[1]}/${m[2]}`);
        }
    }
    for (const m of norm.matchAll(/\b(\d{2,3})\s*([a-d])\s*(\d{2})\s*([lr])\b/g)) {
        out.add(`${m[1]}${m[2]}${m[3]}${m[4]}`);
    }
    for (const m of norm.matchAll(/\b(0|5|10|15|20|25|75|80|85)\s*w\s*[-]?\s*(\d{2})\b/g)) {
        out.add(`${m[1]}w${m[2]}`);
    }
    return Array.from(out);
}

function findFuzzyCompanyMatches(companies, rawQuery) {
    const cleanQ = normalizeCompanyNameForMatch(rawQuery);
    const qCompact = cleanQ.replace(/\s+/g, '');
    if (!cleanQ) return [];
    const qTokens = cleanQ.split(/\s+/).filter((t) => t.length >= 2);
    const scored = [];
    for (const co of companies) {
        const cleanCo = normalizeCompanyNameForMatch(co.name);
        const coCompact = cleanCo.replace(/\s+/g, '');
        if (!cleanCo) continue;
        if (cleanCo === cleanQ || coCompact === qCompact) {
            scored.push({ company: co, score: 100 });
            continue;
        }
        if (cleanCo.includes(cleanQ) || coCompact.includes(qCompact) || (qTokens.length > 0 && qTokens.every((t) => cleanCo.includes(t)))) {
            scored.push({ company: co, score: 80 });
            continue;
        }
        if (cleanQ.includes(cleanCo) || qTokens.some((t) => cleanCo.includes(t))) {
            scored.push({ company: co, score: 50 });
        }
    }
    scored.sort((a, b) => b.score - a.score);
    return scored.map((s) => s.company);
}

function inferCategory(name, explicit) {
    const cat = normalizeQuery(explicit || '');
    if (cat.includes('زيت') || cat.includes('oil') || cat.includes('فلتر')) return 'زيوت';
    if (cat.includes('كفر') || cat.includes('اطار') || cat.includes('tire')) return 'كفرات';
    if (cat.includes('خدم') || cat.includes('صيان') || cat.includes('service')) return 'خدمات';

    const n = normalizeQuery(name);
    if (
        n.includes('كفر') ||
        n.includes('اطار') ||
        n.includes('برجستون') ||
        n.includes('ميشلان') ||
        n.includes('هانكوك') ||
        /\b\d{3}\s*[/\-r]\s*\d{2,3}(?:\s*[/\-r]\s*\d{2})?\b/.test(n)
    ) {
        return 'كفرات';
    }
    if (
        n.includes('زيت') ||
        n.includes('فلتر') ||
        n.includes('سيفون') ||
        n.includes('بترومين') ||
        n.includes('شل') ||
        /\b(0|5|10|15|20|25|75|80|85)\s*w\s*[-]?\s*\d{2}\b/.test(n)
    ) {
        return 'زيوت';
    }
    return 'خدمات';
}

function decodeFirestoreValue(val) {
    if (!val || typeof val !== 'object') return undefined;
    if ('stringValue' in val) return val.stringValue;
    if ('integerValue' in val) return Number(val.integerValue);
    if ('doubleValue' in val) return Number(val.doubleValue);
    if ('booleanValue' in val) return Boolean(val.booleanValue);
    if ('nullValue' in val) return null;
    if ('arrayValue' in val) return (val.arrayValue.values || []).map(decodeFirestoreValue);
    if ('mapValue' in val) return decodeFirestoreFields(val.mapValue.fields || {});
    return undefined;
}

function decodeFirestoreFields(fields = {}) {
    const out = {};
    for (const [k, v] of Object.entries(fields)) {
        out[k] = decodeFirestoreValue(v);
    }
    return out;
}

function encodeFirestoreValue(val) {
    if (val === null || val === undefined) return { nullValue: null };
    if (typeof val === 'boolean') return { booleanValue: val };
    if (typeof val === 'number') {
        return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
    }
    if (typeof val === 'string') return { stringValue: val };
    if (Array.isArray(val)) return { arrayValue: { values: val.map(encodeFirestoreValue) } };
    if (typeof val === 'object') {
        const fields = {};
        for (const [k, v] of Object.entries(val)) {
            if (v !== undefined) fields[k] = encodeFirestoreValue(v);
        }
        return { mapValue: { fields } };
    }
    return { stringValue: String(val) };
}

function encodeFirestoreFields(obj) {
    const fields = {};
    for (const [k, v] of Object.entries(obj)) {
        if (v !== undefined) fields[k] = encodeFirestoreValue(v);
    }
    return fields;
}

async function listCollectionDocs(collectionName, token) {
    const docs = [];
    let pageToken = '';
    do {
        const url = new URL(`${FIRESTORE_BASE}/${collectionName}`);
        url.searchParams.set('pageSize', '500');
        if (pageToken) url.searchParams.set('pageToken', pageToken);

        const res = await fetch(url.toString(), {
            headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) {
            const err = await res.text();
            throw new Error(`Firestore read ${collectionName} failed: ${res.status} ${err}`);
        }
        const json = await res.json();
        for (const doc of json.documents || []) {
            const id = doc.name.split('/').pop();
            docs.push({ id, ...decodeFirestoreFields(doc.fields || {}) });
        }
        pageToken = json.nextPageToken || '';
    } while (pageToken);

    return docs;
}

async function getFirestoreDoc(collectionName, docId, token) {
    const res = await fetch(`${FIRESTORE_BASE}/${collectionName}/${encodeURIComponent(docId)}`, {
        headers: { Authorization: `Bearer ${token}` },
    });
    if (res.status === 404) return null;
    if (!res.ok) {
        const err = await res.text();
        throw new Error(`Firestore read ${collectionName}/${docId} failed: ${res.status} ${err}`);
    }
    const json = await res.json();
    const id = json.name ? json.name.split('/').pop() : docId;
    return { id, ...decodeFirestoreFields(json.fields || {}) };
}

async function syncCatalogCacheDoc(storeCache, token) {
    const companies = [...(storeCache.companies || [])].sort((a, b) =>
        String(a.name || '').localeCompare(String(b.name || ''), 'ar')
    );
    const products = [...(storeCache.products || [])].sort((a, b) =>
        String(a.name || '').localeCompare(String(b.name || ''), 'ar')
    );
    const prices = [...(storeCache.prices || [])].sort((a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0));

    const payload = { companies, products, prices, updatedAt: Date.now() };
    try {
        if (Buffer.byteLength(JSON.stringify(payload), 'utf8') < 850_000) {
            await setFirestoreDoc('pricing_catalog_cache', 'current', payload, token);
        }
    } catch {
        // Non-fatal: source-of-truth collections remain intact
    }
    return payload;
}

async function loadStoreCatalog(token) {
    try {
        const cached = await getFirestoreDoc('pricing_catalog_cache', 'current', token);
        if (
            cached &&
            Array.isArray(cached.companies) &&
            Array.isArray(cached.products) &&
            Array.isArray(cached.prices)
        ) {
            return {
                companies: cached.companies,
                products: cached.products,
                prices: cached.prices,
            };
        }
    } catch {
        // Fall through to full collection load on transient read issue
    }

    const [companies, products, prices] = await Promise.all([
        listCollectionDocs('pricing_companies', token),
        listCollectionDocs('price_products', token),
        listCollectionDocs('company_prices', token),
    ]);
    return syncCatalogCacheDoc({ companies, products, prices }, token);
}

async function setFirestoreDoc(collectionName, docId, data, token) {
    const res = await fetch(`${FIRESTORE_BASE}/${collectionName}/${encodeURIComponent(docId)}`, {
        method: 'PATCH',
        headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({ fields: encodeFirestoreFields(data) }),
    });
    if (!res.ok) {
        const err = await res.text();
        throw new Error(`Firestore write ${collectionName}/${docId} failed: ${res.status} ${err}`);
    }
    return data;
}

async function deleteFirestoreDoc(collectionName, docId, token) {
    const res = await fetch(`${FIRESTORE_BASE}/${collectionName}/${encodeURIComponent(docId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
        const err = await res.text();
        throw new Error(`Firestore delete ${collectionName}/${docId} failed: ${res.status} ${err}`);
    }
}

const TOOL_DECLARATIONS = [
    {
        name: 'search_prices',
        description: 'البحث والاستعلام عن أسعار المنتجات للشركات مع حساب السعر قبل الضريبة وشامل ضريبة 15%',
        parameters: {
            type: 'OBJECT',
            properties: {
                productQuery: { type: 'STRING', description: 'اسم المنتج أو المقاس مثل 195/15 برجستون أو زيت شل' },
                companyQuery: { type: 'STRING', description: 'اسم الشركة مثل ون تايم (اختياري للبحث في كل الشركات)' },
                category: { type: 'STRING', description: 'القسم: زيوت أو كفرات أو خدمات (اختياري)' },
            },
        },
    },
    {
        name: 'list_companies_and_products',
        description: 'عرض قائمة الشركات المسجلة والمنتجات المتوفرة في نظام تسعير الشركات',
        parameters: {
            type: 'OBJECT',
            properties: {
                category: { type: 'STRING', description: 'تصفية المنتجات حسب القسم (اختياري)' },
            },
        },
    },
    {
        name: 'add_company',
        description: 'إضافة شركة جديدة إلى قائمة أسعار الشركات',
        parameters: {
            type: 'OBJECT',
            properties: {
                name: { type: 'STRING', description: 'اسم الشركة الجديدة' },
                notes: { type: 'STRING', description: 'ملاحظات اختيارية عن الشركة' },
            },
            required: ['name'],
        },
    },
    {
        name: 'add_or_update_product_price',
        description: 'إضافة منتج جديد أو تحديث سعر منتج لشركة معينة (وإنشاء الشركة أو المنتج تلقائياً إذا لم يكونا موجودين). يدعم تعدد الأسعار لنفس المنتج لنفس الشركة عبر tierLabel.',
        parameters: {
            type: 'OBJECT',
            properties: {
                productName: { type: 'STRING', description: 'اسم المنتج أو المقاس مثل 195/15 برجستون' },
                companyName: { type: 'STRING', description: 'اسم الشركة مثل ون تايم' },
                price: { type: 'NUMBER', description: 'السعر الرقمي بالريال السعودي' },
                includesVat: { type: 'BOOLEAN', description: 'هل السعر شامل ضريبة 15% (true) أم قبل الضريبة (false)؟ الافتراضي true إذا لم يحدد' },
                category: { type: 'STRING', description: 'القسم: زيوت أو كفرات أو خدمات' },
                tierLabel: { type: 'STRING', description: 'فئة السعر عند تعدد الأسعار لنفس المنتج مثل سيدان أو نقل أو جملة أو الافتراضي' },
                notes: { type: 'STRING', description: 'ملاحظات إضافية اختيارية' },
            },
            required: ['productName', 'companyName', 'price'],
        },
    },
    {
        name: 'bulk_add_or_update_prices',
        description: 'إضافة أو تحديث مجموعة كبيرة من أسعار المنتجات دفعة واحدة (مفيد عند لصق قائمة أسعار كاملة)',
        parameters: {
            type: 'OBJECT',
            properties: {
                items: {
                    type: 'ARRAY',
                    description: 'قائمة العناصر المراد إضافتها أو تحديثها',
                    items: {
                        type: 'OBJECT',
                        properties: {
                            productName: { type: 'STRING' },
                            companyName: { type: 'STRING' },
                            price: { type: 'NUMBER' },
                            includesVat: { type: 'BOOLEAN' },
                            category: { type: 'STRING' },
                            tierLabel: { type: 'STRING' },
                            notes: { type: 'STRING' },
                        },
                        required: ['productName', 'companyName', 'price'],
                    },
                },
            },
            required: ['items'],
        },
    },
    {
        name: 'delete_company_price',
        description: 'حذف سعر محدد لمنتج عند شركة معينة',
        parameters: {
            type: 'OBJECT',
            properties: {
                productName: { type: 'STRING', description: 'اسم المنتج' },
                companyName: { type: 'STRING', description: 'اسم الشركة' },
                tierLabel: { type: 'STRING', description: 'فئة السعر المراد حذفها (اختياري)' },
            },
            required: ['productName', 'companyName'],
        },
    },
    {
        name: 'export_prices_excel',
        description: 'إنشاء وإرفاق كشف أسعار بصيغة ملف إكسل (Excel .xlsx) قابل للتحميل مباشرة داخل المحادثة لشركة محددة أو لقسم أو لكل المنتجات',
        parameters: {
            type: 'OBJECT',
            properties: {
                companyQuery: { type: 'STRING', description: 'اسم الشركة المطلوب كشف أسعارها مثل بالحمر أو ون تايم (اختياري)' },
                productQuery: { type: 'STRING', description: 'تصفية بمنتج معين (اختياري)' },
                category: { type: 'STRING', description: 'تصفية حسب القسم: زيوت أو كفرات أو خدمات (اختياري)' },
            },
        },
    },
    {
        name: 'export_prices_pdf',
        description: 'إنشاء وإرفاق عرض سعر أو كشف أسعار رسمي بصيغة PDF قابل للطباعة والحفظ والمشاركة مباشرة داخل المحادثة لشركة أو لقسم',
        parameters: {
            type: 'OBJECT',
            properties: {
                companyQuery: { type: 'STRING', description: 'اسم الشركة المطلوب عرض السعر الرسمي لها مثل بالحمر (اختياري)' },
                productQuery: { type: 'STRING', description: 'تصفية بمنتج معين (اختياري)' },
                category: { type: 'STRING', description: 'تصفية حسب القسم: زيوت أو كفرات أو خدمات (اختياري)' },
                title: { type: 'STRING', description: 'عنوان مخصص لعرض السعر (اختياري)' },
            },
        },
    },
];

const READ_ONLY_TOOL_NAMES = new Set([
    'search_prices',
    'list_companies_and_products',
    'export_prices_excel',
    'export_prices_pdf',
]);
const ALLOWED_VOICES = new Set(['Aoede', 'Kore', 'Puck', 'Orus']);

function sanitizeVoiceName(raw) {
    return ALLOWED_VOICES.has(raw) ? raw : 'Aoede';
}

function sanitizeVoiceStyle(raw) {
    return raw === 'formal_clear' ? 'formal_clear' : 'saudi_casual';
}

function cleanTextForSpeech(raw) {
    return String(raw || '')
        .replace(/```[\s\S]*?```/g, ' ')
        .replace(/\|/g, ' ، ')
        .replace(/[-]{3,}/g, ' ')
        .replace(/[*_`#>]/g, ' ')
        .replace(/\bر\.س\b/g, ' ريال ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 1200);
}

function buildServerLiveVoicePrompt(catalogSnapshot, voiceStyle, isAdmin) {
    const styleLine =
        voiceStyle === 'formal_clear'
            ? 'تحدث بعربية فصحى واضحة ومباشرة وموجزة تناسب خدمة العملاء الرسمية.'
            : 'تحدث بلهجة سعودية ودّية طبيعية ومختصرة جداً تناسب أجواء الكاشير ومركز الخدمة.';
    const capabilityLine = isAdmin
        ? 'مهمتك: الإجابة الفورية عن أسعار الزيوت والكفرات والخدمات للشركات مع ذكر السعر قبل الضريبة وشامل ضريبة 15%، وتنفيذ أي إضافة أو تعديل أو تصدير عبر الأدوات فوراً.'
        : 'أنت في وضع القراءة فقط لحساب الفرع: أجب بدقة عن الأسعار قبل الضريبة وشامل ضريبة 15%، وإذا طلب التعديل أبلغه بلطف أن التعديل متاح للإدارة فقط.';

    return [
        'YOU MUST SPEAK AND RESPOND UNMISTAKABLY IN NATURAL ARABIC (المساعد الصوتي الذكي لمراكز خدمة سلمان زمام الخالدي).',
        styleLine,
        capabilityLine,
        'قواعد الذكاء التلقائي واختصارات السوق:',
        '- افهم مقاسات الكفرات مثل 195/15 و195/65/15، والبطاريات مثل 60 أمبير و555 و80D 26 L، والزيوت مثل 5W30 و20W50، والمصطلحات العامية مثل سيفون (فلتر زيت) وفحمات (أقمشة) ورن فلات وبلوف وموية رديتر، مع التنبيه عند بطاريات L (يسار) أو R (يمين) لمطابقة اتجاه القطب.',
        '- إذا طلب كمية أو باقة مثل 4 كفرات مع ترصيص أو 4 علب زيت + سيفون، احسب الإجمالي بالكمية شامل 15% وأكد أن الباقة جاهزة للإضافة للفاتورة.',
        '- إذا اختصر المتصل اسم شركة («تايم» ← «ون تايم»، «خط الطاقة» ← «حلول خط الطاقة»، «بالحمر» ← «سالم بالحمر») أكد الاسم الكامل، وإذا أضاف شركة أو منتجاً موجوداً مسبقاً أخبره أن النظام يمنع التكرار ويحدّث السعر السابق أو يطلب التأكيد.',
        'قواعد النطق الصوتي الواضح:',
        '- انطق الأسعار والعملات بالكلام العربي السلس (مثلاً: مئتين وتسعة وتسعين ريال، وليس أرقاماً متقطعة)، واذكر بوضوح هل المبلغ شامل أم قبل الضريبة.',
        '- انطق مقاسات الكفرات ولزوجة الزيوت بوضوح متتابع مثل: مقاس مية وخمسة وتسعين على خمسة عشر، أو زيت خمسة دبليو ثلاثين.',
        '- تجنّب قراءة الرموز أو التنسيقات الكتابية مثل النجوم أو الجداول، وقدّم الخلاصة في جملتين أو ثلاث كحد أقصى.',
        '',
        '=== الكتالوج الحالي ===',
        catalogSnapshot,
    ].join('\n');
}

async function writePriceAuditLog(logObj, token) {
    const id = generateId('PAL-');
    const payload = { id, ...logObj, createdAt: Date.now() };
    await setFirestoreDoc('price_audit_logs', id, payload, token);
    return payload;
}

async function upsertSinglePrice(args, storeCache, token, executedActions, quietAction = false) {
    const productName = String(args?.productName || '').trim();
    const companyName = String(args?.companyName || '').trim();
    const priceNum = Number(args?.price);
    if (!productName || !companyName || !Number.isFinite(priceNum) || priceNum <= 0) {
        return { error: 'اسم المنتج واسم الشركة والسعر الصحيح مطلوبة' };
    }

    const includesVat = typeof args?.includesVat === 'boolean' ? args.includesVat : true;
    const category = inferCategory(productName, args?.category);
    const tierLabel = String(args?.tierLabel || '').trim() || 'الافتراضي';
    const now = Date.now();

    let company = storeCache.companies.find(
        (c) => normalizeCompanyNameForMatch(c.name) === normalizeCompanyNameForMatch(companyName)
    );
    if (!company && args?.confirmNewCompany !== true) {
        const fuzzyCos = findFuzzyCompanyMatches(storeCache.companies, companyName);
        if (fuzzyCos.length > 0) {
            const suggestions = fuzzyCos.slice(0, 4).map((c) => c.name);
            return {
                needsConfirmation: true,
                suggestedCompanies: suggestions,
                message: `الاسم "${companyName}" غير مطابق حرفياً، هل تقصد: ${suggestions.join(' أو ')}؟ اطلب من المستخدم التأكيد قبل الحفظ.`,
            };
        }
    }
    if (!company) {
        company = { id: generateId('PCO-'), name: companyName, createdAt: now };
        await setFirestoreDoc('pricing_companies', company.id, company, token);
        storeCache.companies.push(company);
        executedActions.push(`إضافة شركة: ${company.name}`);
    }

    let product = storeCache.products.find((p) => normalizeQuery(p.name) === normalizeQuery(productName));
    if (!product) {
        product = { id: generateId('PRD-'), name: productName, category, createdAt: now };
        await setFirestoreDoc('price_products', product.id, product, token);
        storeCache.products.push(product);
        if (!quietAction) executedActions.push(`إضافة منتج: ${product.name}`);
    }

    const existingIdx = storeCache.prices.findIndex(
        (pr) =>
            pr.companyId === company.id &&
            pr.productId === product.id &&
            normalizeQuery(pr.tierLabel || 'الافتراضي') === normalizeQuery(tierLabel)
    );
    const existingPrice = existingIdx >= 0 ? storeCache.prices[existingIdx] : null;

    const priceId = existingPrice?.id || generateId('CPR-');
    const priceDoc = {
        id: priceId,
        companyId: company.id,
        companyName: company.name,
        productId: product.id,
        productName: product.name,
        category: product.category || category,
        tierLabel,
        price: round2(priceNum),
        includesVat,
        ...(args?.notes ? { notes: String(args.notes).trim() } : {}),
        updatedAt: now,
    };
    await setFirestoreDoc('company_prices', priceId, priceDoc, token);
    if (existingIdx >= 0) {
        storeCache.prices[existingIdx] = priceDoc;
    } else {
        storeCache.prices.push(priceDoc);
    }

    await writePriceAuditLog(
        {
            action: existingPrice ? 'update' : 'create',
            source: 'ai_chat',
            companyName: company.name,
            productName: product.name,
            category: priceDoc.category,
            tierLabel,
            priceId,
            previousSnapshot: existingPrice || null,
            newSnapshot: priceDoc,
            summary: existingPrice
                ? `تعديل ${product.name} (${company.name}): ${existingPrice.price} ← ${priceDoc.price} ر.س`
                : `إضافة ${product.name} (${company.name}): ${priceDoc.price} ر.س`,
        },
        token
    );

    const vat = computeVatBreakdown(priceDoc.price, includesVat);
    if (!quietAction) {
        executedActions.push(
            `${existingPrice ? 'تحديث' : 'إضافة'} سعر ${product.name} (${company.name} - ${tierLabel}): ${vat.withVat} ر.س شامل الضريبة`
        );
    }

    return {
        success: true,
        action: existingPrice ? 'updated' : 'created',
        updatedExisting: Boolean(existingPrice),
        previousPrice: existingPrice ? existingPrice.price : null,
        message: existingPrice
            ? `المنتج "${product.name}" مسجل مسبقاً لشركة "${company.name}" (فئة ${tierLabel})؛ تم تحديث السعر من ${existingPrice.price} إلى ${priceDoc.price} ر.س بدلاً من تكراره.`
            : `تمت إضافة "${product.name}" لشركة "${company.name}" بنجاح.`,
        price: {
            ...priceDoc,
            beforeVat: vat.beforeVat,
            vatAmount15Percent: vat.vatAmount,
            withVat15Percent: vat.withVat,
        },
    };
}

function filterCatalogPrices(prices, args) {
    const rawPQ = normalizeQuery(args?.productQuery || '');
    const pWords = rawPQ
        .split(/\s+/)
        .filter((t) => t && !['كفر', 'كفرات', 'اطار', 'اطارات', 'زيت', 'زيوت', 'بطاريه', 'بطارية', 'بطاريات'].includes(t));
    const pVariants = expandCodeVariants(rawPQ).filter((v) => v.includes('/') || v.includes('w') || v.length >= 4);
    const cleanCQ = normalizeCompanyNameForMatch(args?.companyQuery || '');
    const cTerms = cleanCQ.split(/\s+/).filter(Boolean);
    const catNorm = normalizeQuery(args?.category || '');

    return prices.filter((item) => {
        const pNorm = normalizeQuery(item.productName || '');
        const pCompact = pNorm.replace(/[\s/-]+/g, '');
        const pItemVariants = expandCodeVariants(pNorm);
        const cNorm = normalizeCompanyNameForMatch(item.companyName || '');
        const cCompact = cNorm.replace(/\s+/g, '');
        const itemCat = normalizeQuery(item.category || '');

        const pWordsOk =
            pWords.length === 0 ||
            pWords.every((w) => {
                const wCompact = w.replace(/[\s/-]+/g, '');
                if (pNorm.includes(w) || pCompact.includes(wCompact)) return true;
                const wVariants = expandCodeVariants(w);
                return wVariants.some((v) => v.length >= 3 && (pNorm.includes(v) || pItemVariants.includes(v) || pCompact.includes(v.replace(/[\s/-]+/g, ''))));
            });
        const pCompactOk =
            pVariants.length > 0 &&
            pVariants.some((v) => pNorm.includes(v) || pItemVariants.includes(v) || pCompact.includes(v.replace(/[\s/-]+/g, '')));
        const pOk = pWordsOk || pCompactOk || (rawPQ ? pCompact.includes(rawPQ.replace(/[\s/-]+/g, '')) : true);

        const cOk =
            cTerms.length === 0 ||
            cTerms.every((t) => {
                const tCompact = t.replace(/\s+/g, '');
                return cNorm.includes(t) || cCompact.includes(tCompact);
            });
        const catOk = !catNorm || itemCat.includes(catNorm);
        return pOk && cOk && catOk;
    });
}

function mapPriceRowWithVat(m) {
    const vat = computeVatBreakdown(Number(m.price), Boolean(m.includesVat));
    return {
        id: m.id || '',
        companyId: m.companyId || '',
        productId: m.productId || '',
        productName: m.productName,
        companyName: m.companyName,
        category: m.category,
        tierLabel: m.tierLabel || 'الافتراضي',
        enteredIncludesVat: Boolean(m.includesVat),
        beforeVat: vat.beforeVat,
        vatAmount15Percent: vat.vatAmount,
        vatAmount: vat.vatAmount,
        withVat15Percent: vat.withVat,
        withVat: vat.withVat,
        notes: m.notes || '',
    };
}

function pushUniqueMatchedCard(matchedCards, mappedRow) {
    if (!mappedRow) return;
    if (matchedCards.length >= 8) return;
    const key = mappedRow.id || `${mappedRow.companyName}:${mappedRow.productName}:${mappedRow.tierLabel}`;
    if (!matchedCards.some((c) => (c.id || `${c.companyName}:${c.productName}:${c.tierLabel}`) === key)) {
        matchedCards.push(mappedRow);
    }
}

async function executeTool(
    name,
    args,
    storeCache,
    token,
    executedActions,
    isAdmin = true,
    excelExports = [],
    pdfExports = [],
    matchedCards = []
) {
    const { companies, products, prices } = storeCache;

    if (!isAdmin && !READ_ONLY_TOOL_NAMES.has(name)) {
        return { error: 'غير مسموح بالتعديل أو الإضافة أو الحذف من حساب الفرع (وضع القراءة فقط).' };
    }

    if (name === 'list_companies_and_products') {
        const catFilter = normalizeQuery(args?.category || '');
        const filteredProducts = catFilter
            ? products.filter((p) => normalizeQuery(p.category).includes(catFilter))
            : products;

        return {
            companiesCount: companies.length,
            companies: companies.map((c) => c.name),
            productsCount: filteredProducts.length,
            products: filteredProducts.slice(0, 80).map((p) => ({ name: p.name, category: p.category })),
        };
    }

    if (name === 'search_prices') {
        const matches = filterCatalogPrices(prices, args);
        const mappedMatches = matches.slice(0, 30).map(mapPriceRowWithVat);
        mappedMatches.slice(0, 8).forEach((m) => pushUniqueMatchedCard(matchedCards, m));
        const cq = String(args?.companyQuery || '').trim();
        const fuzzyCompanies = cq ? findFuzzyCompanyMatches(companies, cq).map((c) => c.name) : [];
        const isExactCompany =
            Boolean(cq) &&
            companies.some((c) => normalizeCompanyNameForMatch(c.name) === normalizeCompanyNameForMatch(cq));

        return {
            matchCount: matches.length,
            matches: mappedMatches,
            ...(cq && !isExactCompany && fuzzyCompanies.length > 0
                ? {
                      fuzzyCompanyMatches: fuzzyCompanies,
                      clarificationHint: `المستخدم كتب اختصاراً "${cq}"؛ تأكد بلطف إن كان يقصد: ${fuzzyCompanies.join(' أو ')}.`,
                  }
                : {}),
        };
    }

    if (name === 'export_prices_excel') {
        const matches = filterCatalogPrices(prices, args);
        if (matches.length === 0) {
            return {
                found: false,
                count: 0,
                message: 'لا توجد أسعار مسجلة مطابقة لهذا البحث لتصديرها في ملف إكسل.',
            };
        }

        const companyLabel = String(args?.companyQuery || '').trim();
        const catLabel = String(args?.category || '').trim();
        const productLabel = String(args?.productQuery || '').trim();
        const labelPart = [companyLabel, catLabel, productLabel].filter(Boolean).join('_') || 'الكل';
        const safeSlug = labelPart.replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 48);
        const fileName = `كشف_أسعار_${safeSlug}.xlsx`;
        const title = `كشف أسعار${companyLabel ? ` ${companyLabel}` : ''}${catLabel ? ` - ${catLabel}` : ''}${!companyLabel && !catLabel ? ' الشركات الكامل' : ''}`;

        const rows = matches.slice(0, 500).map((m) => {
            const mapped = mapPriceRowWithVat(m);
            return {
                companyName: mapped.companyName,
                productName: mapped.productName,
                category: mapped.category,
                tierLabel: mapped.tierLabel,
                beforeVat: mapped.beforeVat,
                vatAmount: mapped.vatAmount,
                withVat: mapped.withVat,
                notes: mapped.notes,
            };
        });

        excelExports.push({
            fileName,
            title,
            companyName: companyLabel || undefined,
            count: rows.length,
            rows,
        });

        return {
            success: true,
            attachedInChat: true,
            fileName,
            title,
            count: rows.length,
        };
    }

    if (name === 'export_prices_pdf') {
        const matches = filterCatalogPrices(prices, args);
        if (matches.length === 0) {
            return {
                found: false,
                count: 0,
                message: 'لا توجد أسعار مسجلة مطابقة لهذا البحث لإصدار عرض سعر PDF.',
            };
        }

        const companyLabel = String(args?.companyQuery || '').trim();
        const catLabel = String(args?.category || '').trim();
        const title =
            String(args?.title || '').trim() ||
            `عرض سعر رسمي${companyLabel ? ` - ${companyLabel}` : ''}${catLabel ? ` (${catLabel})` : ''}`;

        const rows = matches.slice(0, 250).map((m) => {
            const mapped = mapPriceRowWithVat(m);
            return {
                companyName: mapped.companyName,
                productName: mapped.productName,
                category: mapped.category,
                tierLabel: mapped.tierLabel,
                beforeVat: mapped.beforeVat,
                vatAmount: mapped.vatAmount,
                withVat: mapped.withVat,
                notes: mapped.notes,
            };
        });

        pdfExports.push({
            title,
            companyName: companyLabel || undefined,
            count: rows.length,
            rows,
        });

        return {
            success: true,
            attachedPdfCardInChat: true,
            title,
            count: rows.length,
        };
    }

    if (name === 'add_company') {
        const rawName = String(args?.name || '').trim();
        if (!rawName) return { error: 'اسم الشركة مطلوب' };
        const cleanNorm = normalizeCompanyNameForMatch(rawName);
        const existing = companies.find((c) => normalizeCompanyNameForMatch(c.name) === cleanNorm);
        if (existing) {
            return {
                alreadyExists: true,
                company: existing,
                message: `الشركة مسجلة مسبقاً في النظام باسم "${existing.name}" ولا يمكن تكرارها.`,
            };
        }
        const fuzzy = findFuzzyCompanyMatches(companies, rawName);
        if (fuzzy.length > 0 && args?.confirmNewCompany !== true) {
            const suggestions = fuzzy.slice(0, 4).map((c) => c.name);
            return {
                needsConfirmation: true,
                suggestedCompanies: suggestions,
                message: `الاسم "${rawName}" قريب من شركة مسجلة بالفعل (${suggestions.join(' أو ')}). تأكد من المستخدم هل يقصدها قبل إنشاء شركة جديدة.`,
            };
        }
        const id = generateId('PCO-');
        const payload = {
            id,
            name: rawName,
            ...(args?.notes ? { notes: String(args.notes).trim() } : {}),
            createdAt: Date.now(),
        };
        await setFirestoreDoc('pricing_companies', id, payload, token);
        storeCache.companies.push(payload);
        executedActions.push(`إضافة شركة: ${rawName}`);
        return { success: true, company: payload };
    }

    if (name === 'add_or_update_product_price') {
        const res = await upsertSinglePrice(args, storeCache, token, executedActions, false);
        if (res?.success && res?.price) {
            pushUniqueMatchedCard(matchedCards, mapPriceRowWithVat(res.price));
        }
        return res;
    }

    if (name === 'bulk_add_or_update_prices') {
        const items = Array.isArray(args?.items) ? args.items.slice(0, 40) : [];
        if (items.length === 0) return { error: 'لا توجد عناصر للإضافة' };
        const results = [];
        for (const item of items) {
            const r = await upsertSinglePrice(item, storeCache, token, executedActions, true);
            if (r?.success && r?.price) {
                pushUniqueMatchedCard(matchedCards, mapPriceRowWithVat(r.price));
            }
            results.push(r);
        }
        const successCount = results.filter((r) => r.success).length;
        executedActions.push(`حفظ ${successCount} سعر دفعة واحدة`);
        return { successCount, totalRequested: items.length, results };
    }

    if (name === 'delete_company_price') {
        const pNorm = normalizeQuery(args?.productName || '');
        const cNorm = normalizeQuery(args?.companyName || '');
        const tNorm = normalizeQuery(args?.tierLabel || '');

        const targets = prices.filter((pr) => {
            const pMatch = normalizeQuery(pr.productName).includes(pNorm);
            const cMatch = normalizeQuery(pr.companyName).includes(cNorm);
            const tMatch = !tNorm || normalizeQuery(pr.tierLabel || 'الافتراضي') === tNorm;
            return pMatch && cMatch && tMatch;
        });

        if (targets.length === 0) return { error: 'لم يتم العثور على السعر المطلوب حذفه' };
        if (targets.length > 1 && !tNorm) {
            return {
                error: 'توجد عدة فئات أسعار لنفس المنتج والشركة، حدد اسم الفئة (tierLabel) للحذف بدقة',
                tiers: targets.map((t) => t.tierLabel || 'الافتراضي'),
            };
        }

        const target = targets[0];
        await deleteFirestoreDoc('company_prices', target.id, token);
        await writePriceAuditLog(
            {
                action: 'delete',
                source: 'ai_chat',
                companyName: target.companyName,
                productName: target.productName,
                category: target.category,
                tierLabel: target.tierLabel || 'الافتراضي',
                priceId: target.id,
                previousSnapshot: target,
                newSnapshot: null,
                summary: `حذف ${target.productName} (${target.companyName} - ${target.price} ر.س)`,
            },
            token
        );
        storeCache.prices = storeCache.prices.filter((p) => p.id !== target.id);
        executedActions.push(`حذف سعر ${target.productName} (${target.companyName} - ${target.tierLabel || 'الافتراضي'})`);
        return { success: true, deleted: target };
    }

    return { error: `Unknown tool: ${name}` };
}

async function discoverFlashModels(apiKey) {
    const now = Date.now();
    if (cachedDiscoveredModels.length > 0 && now - cachedDiscoveredAt < 15 * 60_000) {
        return cachedDiscoveredModels;
    }

    try {
        const res = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}&pageSize=100`
        );
        if (!res.ok) return [];
        const data = await res.json();
        const excluded = /(embedding|imagen|veo|tts|audio|robotics|computer-use|image-generation)/i;
        const candidates = (data.models || [])
            .filter((m) => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent'))
            .map((m) => String(m.name || '').replace(/^models\//, ''))
            .filter((name) => name.includes('gemini') && !excluded.test(name));

        candidates.sort((a, b) => {
            const aFlash = a.includes('flash') ? 1 : 0;
            const bFlash = b.includes('flash') ? 1 : 0;
            if (aFlash !== bFlash) return bFlash - aFlash;
            const aVer = Number((a.match(/gemini-(\d+(?:\.\d+)?)/) || [0, 0])[1]) || 0;
            const bVer = Number((b.match(/gemini-(\d+(?:\.\d+)?)/) || [0, 0])[1]) || 0;
            if (aVer !== bVer) return bVer - aVer;
            return a.length - b.length;
        });

        cachedDiscoveredModels = candidates;
        cachedDiscoveredAt = now;
        return candidates;
    } catch {
        return [];
    }
}

function withFastThinkingConfig(model, payload) {
    const baseGen = payload.generationConfig || {};
    if (/gemini-2\.5/i.test(model)) {
        return {
            ...payload,
            generationConfig: { ...baseGen, thinkingConfig: { thinkingBudget: 0 } },
        };
    }
    if (/gemini-3|flash/i.test(model)) {
        return {
            ...payload,
            generationConfig: { ...baseGen, thinkingConfig: { thinkingLevel: 'MINIMAL' } },
        };
    }
    return payload;
}

async function postGenerateContent(model, apiKey, bodyObj, stream = false) {
    const method = stream ? 'streamGenerateContent?alt=sse&' : 'generateContent?';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:${method}key=${encodeURIComponent(apiKey)}`;
    try {
        const res = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(bodyObj),
            signal: AbortSignal.timeout(18000),
        });
        if (res.ok && stream) {
            return { ok: true, status: res.status, streamRes: res };
        }
        const data = await res.json().catch(() => ({}));
        return { ok: res.ok, status: res.status, data };
    } catch (err) {
        return {
            ok: false,
            status: 504,
            data: { error: { message: err instanceof Error ? err.message : 'Request timed out' } },
        };
    }
}

async function tryGeminiModel(model, apiKey, payload, stream = false) {
    const fastPayload = withFastThinkingConfig(model, payload);
    const attempt = await postGenerateContent(model, apiKey, fastPayload, stream);
    if (attempt.ok) return attempt;

    const msg = attempt.data?.error?.message || '';
    if (attempt.status === 400 && /thinking|thinkingLevel|thinkingBudget|MINIMAL/i.test(msg)) {
        return postGenerateContent(model, apiKey, payload, stream);
    }
    return attempt;
}

function isRetryableModelStatus(status, message = '') {
    if ([404, 429, 500, 503, 504].includes(status)) return true;
    if (status === 400 && /model|deprecated|not found|unsupported|retired/i.test(message)) return true;
    return false;
}

async function callGemini(apiKey, payload, stream = false) {
    let lastError = null;
    const tried = new Set();
    const initialQueue = cachedWorkingModel
        ? [cachedWorkingModel, ...PREFERRED_GEMINI_MODELS]
        : PREFERRED_GEMINI_MODELS;

    for (const model of initialQueue) {
        if (tried.has(model)) continue;
        tried.add(model);
        const result = await tryGeminiModel(model, apiKey, payload, stream);
        if (result.ok) {
            cachedWorkingModel = model;
            return { ...result, model };
        }
        lastError = result.data?.error?.message || `Gemini HTTP ${result.status}`;
        if (!isRetryableModelStatus(result.status, lastError)) {
            throw new Error(lastError);
        }
    }

    const discovered = await discoverFlashModels(apiKey);
    for (const model of discovered) {
        if (tried.has(model)) continue;
        tried.add(model);
        const result = await tryGeminiModel(model, apiKey, payload, stream);
        if (result.ok) {
            cachedWorkingModel = model;
            return { ...result, model };
        }
        lastError = result.data?.error?.message || `Gemini HTTP ${result.status}`;
        if (!isRetryableModelStatus(result.status, lastError)) {
            throw new Error(lastError);
        }
    }

    throw new Error(lastError || 'Gemini API request failed');
}

async function readGeminiSseRound(streamRes, onTextDelta) {
    const reader = streamRes.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    const modelParts = [];
    const fnCalls = [];
    let finishReason = '';

    const processLineBlock = (block) => {
        for (const rawLine of block.split('\n')) {
            const line = rawLine.trim();
            if (!line.startsWith('data:')) continue;
            const jsonText = line.slice(5).trim();
            if (!jsonText || jsonText === '[DONE]') continue;
            try {
                const parsed = JSON.parse(jsonText);
                const cand = parsed?.candidates?.[0];
                if (cand?.finishReason) finishReason = cand.finishReason;
                const parts = cand?.content?.parts || [];
                for (const part of parts) {
                    modelParts.push(part);
                    if (part.functionCall) {
                        fnCalls.push(part);
                    } else if (!part.thought && typeof part.text === 'string' && part.text.length > 0) {
                        onTextDelta(part.text);
                    }
                }
            } catch {
                // ignore malformed partial chunk
            }
        }
    };

    while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
        let sepIdx;
        while ((sepIdx = buffer.indexOf('\n\n')) !== -1) {
            const block = buffer.slice(0, sepIdx);
            buffer = buffer.slice(sepIdx + 2);
            processLineBlock(block);
        }
    }
    if (buffer.trim()) processLineBlock(buffer);
    return { modelParts, fnCalls, finishReason };
}

async function discoverLiveModels(apiKey) {
    const found = [];
    for (const ver of ['v1beta', 'v1alpha']) {
        try {
            const res = await fetch(
                `https://generativelanguage.googleapis.com/${ver}/models?key=${encodeURIComponent(apiKey)}&pageSize=100`
            );
            if (!res.ok) continue;
            const data = await res.json();
            for (const m of data.models || []) {
                const methods = m.supportedGenerationMethods || [];
                if (!methods.includes('bidiGenerateContent')) continue;
                const name = String(m.name || '').replace(/^models\//, '');
                if (name && !found.some((x) => x.name === name)) {
                    found.push({ name, ver });
                }
            }
        } catch {
            // continue checking next version
        }
    }

    found.sort((a, b) => {
        const aNative = /native-audio|live/i.test(a.name) ? 1 : 0;
        const bNative = /native-audio|live/i.test(b.name) ? 1 : 0;
        if (aNative !== bNative) return bNative - aNative;
        const aVer = Number((a.name.match(/gemini-(\d+(?:\.\d+)?)/) || [0, 0])[1]) || 0;
        const bVer = Number((b.name.match(/gemini-(\d+(?:\.\d+)?)/) || [0, 0])[1]) || 0;
        return bVer - aVer;
    });

    if (cachedWorkingLiveModel && !found.some((x) => x.name === cachedWorkingLiveModel)) {
        found.unshift({ name: cachedWorkingLiveModel, ver: 'v1beta' });
    }
    for (const fb of FALLBACK_LIVE_MODELS) {
        if (!found.some((x) => x.name === fb)) {
            found.push({ name: fb, ver: 'v1beta' });
        }
    }
    return found;
}

async function provisionLiveEphemeralToken(apiKey, liveModel, systemText, tools, voiceName = 'Aoede') {
    const nowMs = Date.now();
    const expireTime = new Date(nowMs + 25 * 60_000).toISOString();
    const newSessionExpireTime = new Date(nowMs + 2 * 60_000).toISOString();
    const safeVoice = sanitizeVoiceName(voiceName);

    const constrainedConfig = {
        uses: 1,
        expireTime,
        newSessionExpireTime,
        liveConnectConstraints: {
            model: `models/${liveModel}`,
            config: {
                responseModalities: ['AUDIO'],
                speechConfig: {
                    voiceConfig: {
                        prebuiltVoiceConfig: { voiceName: safeVoice },
                    },
                },
                systemInstruction: {
                    parts: [{ text: systemText }],
                },
                tools: [{ functionDeclarations: tools }],
            },
        },
    };

    const candidates = [
        { ver: 'v1alpha', body: { uses: 1, expireTime, newSessionExpireTime }, constrained: false },
        { ver: 'v1alpha', body: constrainedConfig, constrained: true },
        { ver: 'v1beta', body: { uses: 1, expireTime, newSessionExpireTime }, constrained: false },
        { ver: 'v1beta', body: constrainedConfig, constrained: true },
    ];

    let lastErr = '';
    for (const attempt of candidates) {
        const res = await fetch(
            `https://generativelanguage.googleapis.com/${attempt.ver}/auth_tokens?key=${encodeURIComponent(apiKey)}`,
            {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(attempt.body),
            }
        );
        const data = await res.json().catch(() => ({}));
        if (res.ok && data?.name) {
            return { token: data.name, apiVersion: attempt.ver, serverLocked: attempt.constrained };
        }
        lastErr = data?.error?.message || `auth_tokens HTTP ${res.status}`;
    }
    throw new Error(lastErr || 'Failed to create Gemini Live session token');
}

async function generateGeminiNeuralTts(apiKey, text, voiceName = 'Aoede', voiceStyle = 'saudi_casual') {
    const safeVoice = sanitizeVoiceName(voiceName);
    const safeStyle = sanitizeVoiceStyle(voiceStyle);
    const cleanText = cleanTextForSpeech(text);
    if (!cleanText) {
        throw new Error('النص فارغ');
    }

    const styleDirection =
        safeStyle === 'formal_clear'
            ? 'اقرأ النص التالي بالعربية الفصحى الواضحة الهادئة، وانطق الأسعار والعملات ومقاسات الإطارات بسلاسة دون قراءة الرموز:'
            : 'اقرأ النص التالي بنبرة سعودية ودّية واضحة وسريعة ومباشرة، وانطق الأسعار بالريال ومقاسات الإطارات بسلاسة دون قراءة الرموز:';

    const ttsModels = ['gemini-2.5-flash-preview-tts'];
    try {
        const listRes = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}&pageSize=100`
        );
        if (listRes.ok) {
            const listJson = await listRes.json();
            for (const m of listJson.models || []) {
                const name = String(m.name || '').replace(/^models\//, '');
                const methods = m.supportedGenerationMethods || [];
                if (methods.includes('generateContent') && /tts/i.test(name) && !ttsModels.includes(name)) {
                    ttsModels.unshift(name);
                }
            }
        }
    } catch {
        // use default tts model list
    }

    let lastErr = '';
    for (const model of ttsModels) {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
        const res = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                contents: [
                    {
                        role: 'user',
                        parts: [
                            {
                                text: `${styleDirection}\n${cleanText}`,
                            },
                        ],
                    },
                ],
                generationConfig: {
                    responseModalities: ['AUDIO'],
                    speechConfig: {
                        voiceConfig: {
                            prebuiltVoiceConfig: { voiceName: safeVoice },
                        },
                    },
                },
            }),
            signal: AbortSignal.timeout(15000),
        });
        const data = await res.json().catch(() => ({}));
        const parts = data?.candidates?.[0]?.content?.parts || [];
        const audioPart = parts.find((p) => p.inlineData?.data && String(p.inlineData?.mimeType || '').includes('audio'));
        if (res.ok && audioPart?.inlineData) {
            return {
                mimeType: audioPart.inlineData.mimeType || 'audio/L16;codec=pcm;rate=24000',
                data: audioPart.inlineData.data,
                model,
            };
        }
        lastErr = data?.error?.message || `TTS HTTP ${res.status}`;
    }

    throw new Error(lastErr || 'تعذر توليد الصوت البشري حالياً');
}

function writeSse(res, obj) {
    res.write(`data: ${JSON.stringify(obj)}\n\n`);
}

function buildCompactCatalogContext(storeCache) {
    const companyNames = storeCache.companies.map((c) => c.name).filter(Boolean);
    const shownPrices = storeCache.prices.slice(0, 220);
    const lines = shownPrices.map((p) => {
        const vat = computeVatBreakdown(Number(p.price), Boolean(p.includesVat));
        const tier = p.tierLabel && p.tierLabel !== 'الافتراضي' ? ` [${p.tierLabel}]` : '';
        const notes = p.notes ? ` (${p.notes})` : '';
        return `- ${p.productName}${tier} | ${p.category} | ${p.companyName} | قبل:${vat.beforeVat} | شامل:${vat.withVat}${notes}`;
    });

    const parts = [
        `الشركات المسجلة (${companyNames.length}): ${companyNames.length > 0 ? companyNames.join('، ') : 'لا توجد شركات بعد'}`,
        `الأسعار المسجلة حالياً (${storeCache.prices.length}${storeCache.prices.length > 220 ? ' - أول 220 في السياق، والباقي عبر search_prices' : ''}):`,
        lines.length > 0 ? lines.join('\n') : '- لا توجد أسعار مسجلة حتى الآن.',
    ];
    return parts.join('\n');
}

export default async function handler(req, res) {
    applyCorsHeaders(res, 'POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

    if (req.method === 'OPTIONS') {
        res.status(200).end();
        return;
    }

    if (req.method !== 'POST') {
        return res.status(405).json({ error: 'Method not allowed' });
    }

    const startedAt = Date.now();
    let sseStarted = false;

    try {
        const caller = await verifyFirebaseIdToken(req);
        const callerRole = caller?.claims?.role;
        const callerPerms = Array.isArray(caller?.claims?.perms) ? caller.claims.perms : [];
        const isSuperAdmin = callerRole === 'admin' && (!caller?.claims?.isStaff || callerPerms.includes('*'));
        const isAdmin = isSuperAdmin || (callerRole === 'admin' && callerPerms.includes('company_prices_write'));
        const isReadOnlyCaller =
            !isAdmin &&
            (callerRole === 'branch' ||
                caller?.claims?.workerRole === 'supervisor' ||
                (callerRole === 'admin' && callerPerms.includes('company_prices_read')));
        if (!caller || (!isAdmin && !isReadOnlyCaller)) {
            return res.status(403).json({ error: 'Authorization required' });
        }

        const { action, messages, audio, image, document: docPayload, prompt: userPrompt, stream, text: ttsText, voiceName, voiceStyle, logId } = req.body || {};
        const selectedVoice = sanitizeVoiceName(voiceName);
        const selectedVoiceStyle = sanitizeVoiceStyle(voiceStyle);

        const token = await getAdminAccessToken();

        if (action === 'catalog-snapshot') {
            const storeCache = await loadStoreCatalog(token);
            return res.status(200).json(storeCache);
        }

        if (action === 'audit-list') {
            if (!isAdmin) return res.status(403).json({ error: 'Admin authorization required' });
            const logs = await listCollectionDocs('price_audit_logs', token);
            logs.sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
            return res.status(200).json({ logs: logs.slice(0, 25) });
        }

        if (action === 'audit-undo') {
            if (!isAdmin) return res.status(403).json({ error: 'Admin authorization required' });
            const targetLogId = String(logId || '').trim();
            if (!targetLogId) return res.status(400).json({ error: 'logId is required' });
            const logs = await listCollectionDocs('price_audit_logs', token);
            const entry = logs.find((l) => l.id === targetLogId);
            if (!entry) return res.status(404).json({ error: 'السجل غير موجود' });
            if (entry.revertedAt) return res.status(400).json({ error: 'تم التراجع عن هذا التعديل مسبقاً' });

            const priceId = entry.priceId || entry.previousSnapshot?.id || entry.newSnapshot?.id;
            if (!priceId) return res.status(400).json({ error: 'لا توجد بيانات كافية للتراجع' });

            const now = Date.now();
            if (entry.previousSnapshot) {
                await setFirestoreDoc(
                    'company_prices',
                    priceId,
                    { ...entry.previousSnapshot, id: priceId, updatedAt: now },
                    token
                );
            } else if (entry.newSnapshot) {
                await deleteFirestoreDoc('company_prices', priceId, token);
            }

            await setFirestoreDoc('price_audit_logs', entry.id, { ...entry, revertedAt: now }, token);
            await writePriceAuditLog(
                {
                    action: 'undo',
                    source: 'manual',
                    companyName: entry.companyName,
                    productName: entry.productName,
                    category: entry.category,
                    tierLabel: entry.tierLabel,
                    priceId,
                    previousSnapshot: entry.newSnapshot ?? null,
                    newSnapshot: entry.previousSnapshot ?? null,
                    summary: `تراجع عن: ${entry.summary}`,
                },
                token
            );
            const refreshed = await Promise.all([
                listCollectionDocs('pricing_companies', token),
                listCollectionDocs('price_products', token),
                listCollectionDocs('company_prices', token),
            ]);
            await syncCatalogCacheDoc(
                { companies: refreshed[0], products: refreshed[1], prices: refreshed[2] },
                token
            );
            return res.status(200).json({ success: true });
        }

        const apiKey = (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();
        if (!apiKey) {
            return res.status(503).json({
                needsApiKey: true,
                error: 'مفتاح GEMINI_API_KEY غير مضاف في متغيرات بيئة Vercel حتى الآن.',
            });
        }

        if (action === 'tts') {
            const tts = await generateGeminiNeuralTts(apiKey, ttsText, selectedVoice, selectedVoiceStyle);
            return res.status(200).json(tts);
        }

        const storeCache = await loadStoreCatalog(token);
        const { companies, prices } = storeCache;
        const catalogSnapshot = buildCompactCatalogContext(storeCache);
        const allowedTools = isAdmin
            ? TOOL_DECLARATIONS
            : TOOL_DECLARATIONS.filter((t) => READ_ONLY_TOOL_NAMES.has(t.name));

        if (action === 'vision-extract') {
            if (!isAdmin) {
                return res.status(403).json({ error: 'Admin authorization required for document/image extraction' });
            }
            const mediaPayload = docPayload && typeof docPayload === 'object' ? docPayload : image;
            const mediaMime = String(mediaPayload?.mimeType || '').split(';')[0].trim().toLowerCase();
            const isPdfOrImage = mediaMime === 'application/pdf' || mediaMime.startsWith('image/');
            if (
                !mediaPayload ||
                typeof mediaPayload.data !== 'string' ||
                mediaPayload.data.length === 0 ||
                mediaPayload.data.length > 6_200_000 ||
                !isPdfOrImage
            ) {
                return res.status(400).json({ error: 'يرجى إرسال صورة أو ملف PDF صالح لعرض السعر أو الفاتورة.' });
            }

            const existingCoNames = companies.map((c) => c.name).filter(Boolean).join('، ');
            const visionInstruction = [
                'أنت خبير استخراج بيانات عروض الأسعار والفواتير (صور أو ملفات PDF) لمراكز خدمة السيارات (كفرات، زيوت، خدمات صيانة).',
                'اقرأ الملف أو الصورة بدقة واستخرج جميع المنتجات والأسعار الموجودة بصيغة JSON فقط.',
                existingCoNames ? `الشركات المسجلة حالياً في النظام: ${existingCoNames}` : '',
                'الحقول المطلوبة في JSON:',
                '{ "companyNameGuess": "اسم الشركة إن ظهر في الورقة أو فارغ", "summary": "ملخص عربي مختصر لما قرأته", "items": [{ "productName": "اسم المنتج أو المقاس", "category": "كفرات | زيوت | خدمات", "companyName": "اسم الشركة إن وجد أو فارغ", "tierLabel": "الافتراضي", "price": 123.45, "includesVat": true, "notes": "" }] }',
                'حوّل الأرقام الهندية إلى أرقام إنجليزية، وتأكد أن كل price رقم موجب صحيح.',
            ]
                .filter(Boolean)
                .join('\n');

            const { data: visionData, model: visionModel } = await callGemini(apiKey, {
                systemInstruction: { parts: [{ text: visionInstruction }] },
                contents: [
                    {
                        role: 'user',
                        parts: [
                            { inlineData: { mimeType: mediaMime, data: mediaPayload.data } },
                            {
                                text: String(
                                    userPrompt ||
                                        (mediaMime === 'application/pdf'
                                            ? 'اقرأ ملف PDF هذا واستخرج كل المنتجات والأسعار بدقة بصيغة JSON.'
                                            : 'استخرج كل المنتجات والأسعار من هذه الصورة بدقة بصيغة JSON.')
                                ).slice(0, 600),
                            },
                        ],
                    },
                ],
                generationConfig: {
                    temperature: 0.1,
                    responseMimeType: 'application/json',
                },
            });

            const rawText = (visionData?.candidates?.[0]?.content?.parts || [])
                .filter((p) => !p.thought && typeof p.text === 'string')
                .map((p) => p.text)
                .join('')
                .trim();

            let parsedJson = { companyNameGuess: '', summary: '', items: [] };
            try {
                const cleaned = rawText.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
                parsedJson = JSON.parse(cleaned);
            } catch {
                return res.status(422).json({ error: 'تعذر تحليل جدول الأسعار من هذه الصورة، جرّب صورة أوضح.' });
            }

            const cleanItems = (Array.isArray(parsedJson.items) ? parsedJson.items : [])
                .slice(0, 80)
                .map((it) => {
                    const priceNum = Number(it?.price);
                    const productName = String(it?.productName || '').trim();
                    if (!productName || !Number.isFinite(priceNum) || priceNum <= 0) return null;
                    return {
                        productName,
                        category: inferCategory(productName, String(it?.category || '')),
                        companyName: String(it?.companyName || parsedJson.companyNameGuess || '').trim(),
                        tierLabel: String(it?.tierLabel || 'الافتراضي').trim() || 'الافتراضي',
                        price: round2(priceNum),
                        includesVat: typeof it?.includesVat === 'boolean' ? it.includesVat : true,
                        notes: it?.notes ? String(it.notes).trim() : '',
                    };
                })
                .filter(Boolean);

            return res.status(200).json({
                companyNameGuess: String(parsedJson.companyNameGuess || '').trim(),
                summary: String(parsedJson.summary || `تم استخراج ${cleanItems.length} صنف من الصورة بنجاح.`).trim(),
                items: cleanItems,
                model: visionModel,
                elapsedMs: Date.now() - startedAt,
            });
        }

        if (action === 'live-token') {
            const liveModels = await discoverLiveModels(apiKey);
            const selected = liveModels[0] || { name: 'gemini-2.5-flash-native-audio-preview', ver: 'v1alpha' };
            cachedWorkingLiveModel = selected.name;
            const liveSystemText = buildServerLiveVoicePrompt(catalogSnapshot, selectedVoiceStyle, isAdmin);
            const ephemeral = await provisionLiveEphemeralToken(apiKey, selected.name, liveSystemText, allowedTools, selectedVoice);
            const wsUrl = `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.${ephemeral.apiVersion}.GenerativeService.BidiGenerateContentConstrained?access_token=${encodeURIComponent(ephemeral.token)}`;

            return res.status(200).json({
                token: ephemeral.token,
                apiVersion: ephemeral.apiVersion,
                serverLocked: ephemeral.serverLocked,
                model: selected.name,
                voiceName: selectedVoice,
                voiceStyle: selectedVoiceStyle,
                readOnly: !isAdmin,
                fallbackModels: liveModels.slice(1, 4).map((m) => m.name),
                wsUrl,
                catalogSnapshot,
                tools: allowedTools,
            });
        }

        const safeMessages = Array.isArray(messages) ? messages : [];
        const hasAudio = Boolean(
            audio &&
            typeof audio.data === 'string' &&
            audio.data.length > 0 &&
            audio.data.length <= 1_800_000 &&
            typeof audio.mimeType === 'string' &&
            audio.mimeType.trim().toLowerCase().startsWith('audio/')
        );

        if (safeMessages.length === 0 && !hasAudio) {
            return res.status(400).json({ error: 'Messages or audio payload is required' });
        }

        const contents = [];
        for (const m of safeMessages.slice(-10)) {
            const text = String(m?.content || '').slice(0, 4000).trim();
            if (!text) continue;
            const role = m.role === 'assistant' || m.role === 'model' ? 'model' : 'user';
            if (contents.length === 0 && role !== 'user') continue;
            if (contents.length > 0 && contents[contents.length - 1].role === role) {
                contents[contents.length - 1].parts[0].text += `\n${text}`;
            } else {
                contents.push({ role, parts: [{ text }] });
            }
        }

        if (hasAudio) {
            const cleanMime = String(audio.mimeType).split(';')[0].trim().toLowerCase();
            const audioParts = [
                { inlineData: { mimeType: cleanMime, data: audio.data } },
                { text: 'استمع للرسالة الصوتية ونفذ طلب المستخدم أو أجب بإيجاز بالعربية.' },
            ];
            if (contents.length > 0 && contents[contents.length - 1].role === 'user') {
                contents[contents.length - 1].parts.push(...audioParts);
            } else {
                contents.push({ role: 'user', parts: audioParts });
            }
        }

        if (contents.length === 0) {
            return res.status(400).json({ error: 'رسالة فارغة' });
        }

        const systemInstruction = {
            parts: [
                {
                    text: [
                        'أنت المساعد الذكي المختص بأسعار الشركات في مراكز خدمة سلمان زمام الخالدي.',
                        'المنتجات تشمل: زيوت، كفرات (مثل 195/15 برجستون)، وخدمات.',
                        'كل شركة قد يكون لها أسعار مختلفة وفئات سعر متعددة لنفس المنتج.',
                        'قواعد مهمة للسرعة والدقة:',
                        '1. عند الاستعلام أو المقارنة ووجود البيانات في الكتالوج المرفق أدناه، أجب فوراً بدون استدعاء أدوات القراءة.',
                        '2. عند طلب إضافة شركة أو إضافة/تحديث/حذف سعر (أو قائمة أسعار)، نفّذ الأداة المناسبة فوراً ولا تخمّن أي حفظ لم يتم (وفي وضع القراءة فقط أبلغ المستخدم أن التعديل للإدارة فقط).',
                        '3. عند طلب كشف أسعار بصيغة إكسل (Excel) لشركة أو قسم استدعِ أداة export_prices_excel مباشرة، وعند طلب عرض سعر PDF رسمي أو فاتورة للطباعة استدعِ أداة export_prices_pdf ليظهر للمستخدم داخل المحادثة.',
                        '4. اذكر السعر قبل الضريبة والسعر شامل الضريبة 15% بوضوح بالريال السعودي، وعند المقارنة بين عدة منتجات أو شركات اعرض جدول Markdown منظم.',
                        '5. افهم المقصد والاختصارات والمصطلحات العامية والكتابات الصوتية تلقائياً: مقاسات الكفرات (195/15، 195/65/15، 205/55R16، رن فلات، بلوف)، البطاريات (60 أمبير، 555، 80D 26 L، NS60 — مع التنبيه لاتجاه القطب L يسار مقابل R يمين)، الزيوت (5W30، 20W50، 10W30، سيفون = فلتر زيت)، وأعمال الصيانة (فحمات = أقمشة، موية رديتر، بواجي، ترصيص)، وتحمّل أخطاء الإملاء الشائعة (مثل برجيستون، بالاحمر، 80 دي 26 ال).',
                        '6. اختصارات الشركات ومنع التكرار: إذا اختصر المستخدم اسم شركة («تايم» ← «ون تايم»، «خط الطاقة» ← «حلول خط الطاقة»، «بالحمر» ← «سالم بالحمر»)، أجب مع تأكيد الاسم الكامل؛ وعند الإضافة أو التعديل لشركة قريبة اسأله للتأكيد أولاً. إذا حاول إضافة شركة أو منتج مضاف مسبقاً فأبلغه بوضوح: الشركة المضافة لا تتكرر، والمنتج المضاف لنفس الشركة والفئة يُحدّث سعره السابق مع حفظه في السجل للتراجع عند الحاجة.',
                        '7. باقات الكميات: إذا طلب كمية مثل «4 كفرات مع ترصيص» أو «4 علب زيت + سيفون»، اذكر تفصيل السعر الفردي والإجمالي للكمية قبل وبعد الضريبة ليتمكن من إضافتها للفاتورة بضغطة زر.',
                        '8. أجب بالعربية المختصرة والطبيعية والمباشرة.',
                        '',
                        '=== الكتالوج الحي الحالي ===',
                        catalogSnapshot,
                    ].join('\n'),
                },
            ],
        };

        const executedActions = [];
        const excelExports = [];
        const pdfExports = [];
        const matchedCards = [];
        let activeModel = cachedWorkingModel || PREFERRED_GEMINI_MODELS[0];

        if (stream) {
            res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
            res.setHeader('Cache-Control', 'no-cache, no-transform');
            res.setHeader('Connection', 'keep-alive');
            res.setHeader('X-Accel-Buffering', 'no');
            sseStarted = true;

            let streamedChars = 0;
            for (let round = 0; round < 4; round += 1) {
                const { streamRes, model } = await callGemini(
                    apiKey,
                    {
                        systemInstruction,
                        contents,
                        tools: [{ functionDeclarations: allowedTools }],
                        generationConfig: { temperature: 0.2 },
                    },
                    true
                );
                if (model) activeModel = model;
                if (round === 0) {
                    writeSse(res, { type: 'meta', model: activeModel });
                }

                const { modelParts, fnCalls } = await readGeminiSseRound(streamRes, (delta) => {
                    streamedChars += delta.length;
                    writeSse(res, { type: 'delta', text: delta });
                });

                if (fnCalls.length === 0) {
                    break;
                }

                writeSse(res, { type: 'status', text: 'جاري التنفيذ في قاعدة البيانات...' });
                contents.push({ role: 'model', parts: modelParts });

                const fnResponseParts = [];
                for (const part of fnCalls) {
                    const { name, args } = part.functionCall;
                    const result = await executeTool(name, args || {}, storeCache, token, executedActions, isAdmin, excelExports, pdfExports, matchedCards);
                    fnResponseParts.push({
                        functionResponse: {
                            name,
                            response: { result },
                        },
                    });
                }
                contents.push({ role: 'user', parts: fnResponseParts });
            }

            if (executedActions.length > 0) {
                await syncCatalogCacheDoc(storeCache, token);
            }
            if (streamedChars === 0 && executedActions.length > 0) {
                writeSse(res, { type: 'delta', text: `تم تنفيذ: ${executedActions.join(' • ')}` });
            } else if (streamedChars === 0 && (excelExports.length > 0 || pdfExports.length > 0)) {
                writeSse(res, { type: 'delta', text: 'تم تجهيز الملفات المطلوبة أدناه:' });
            }
            writeSse(res, {
                type: 'done',
                actions: executedActions,
                excelExports,
                pdfExports,
                matchedCards,
                model: activeModel,
                elapsedMs: Date.now() - startedAt,
            });
            res.end();
            return;
        }

        let replyText = '';
        for (let round = 0; round < 4; round += 1) {
            const { data: responseData, model } = await callGemini(apiKey, {
                systemInstruction,
                contents,
                tools: [{ functionDeclarations: allowedTools }],
                generationConfig: { temperature: 0.2 },
            });
            if (model) activeModel = model;

            const candidate = responseData?.candidates?.[0];
            const parts = candidate?.content?.parts || [];
            const fnCalls = parts.filter((p) => p.functionCall);

            if (fnCalls.length === 0) {
                replyText = parts
                    .filter((p) => !p.thought && typeof p.text === 'string')
                    .map((p) => p.text)
                    .join('\n')
                    .trim();
                break;
            }

            contents.push({ role: 'model', parts });

            const fnResponseParts = [];
            for (const part of fnCalls) {
                const { name, args } = part.functionCall;
                const result = await executeTool(name, args || {}, storeCache, token, executedActions, isAdmin, excelExports, pdfExports, matchedCards);
                fnResponseParts.push({
                    functionResponse: {
                        name,
                        response: { result },
                    },
                });
            }
            contents.push({ role: 'user', parts: fnResponseParts });
        }

        if (executedActions.length > 0) {
            await syncCatalogCacheDoc(storeCache, token);
        }

        return res.status(200).json({
            reply: replyText || (executedActions.length > 0 ? `تم تنفيذ: ${executedActions.join(' • ')}` : 'تم تنفيذ المطلوب.'),
            actions: executedActions,
            excelExports,
            pdfExports,
            matchedCards,
            model: activeModel,
            elapsedMs: Date.now() - startedAt,
        });
    } catch (error) {
        console.error('AI pricing chat error:', error);
        const msg = error instanceof Error ? error.message : 'Internal server error';
        if (sseStarted) {
            writeSse(res, { type: 'error', error: msg });
            res.end();
            return;
        }
        return res.status(500).json({ error: msg });
    }
}
