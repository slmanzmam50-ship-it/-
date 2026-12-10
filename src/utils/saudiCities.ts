import type { Branch } from '../types';

export const SAUDI_CITIES: string[] = [
    'الرياض',
    'جدة',
    'مكة المكرمة',
    'المدينة المنورة',
    'الدمام',
    'الخبر',
    'الظهران',
    'القطيف',
    'سيهات',
    'الجبيل',
    'الأحساء',
    'الهفوف',
    'المبرز',
    'بقيق',
    'الخفجي',
    'رأس تنورة',
    'النعيرية',
    'حفر الباطن',
    'الطائف',
    'ينبع',
    'تبوك',
    'بريدة',
    'عنيزة',
    'الرس',
    'حائل',
    'أبها',
    'خميس مشيط',
    'محايل عسير',
    'رجال ألمع',
    'بيشة',
    'نجران',
    'شرورة',
    'جازان',
    'صبيا',
    'عرعر',
    'سكاكا',
    'القريات',
    'طريف',
    'رفحاء',
    'دومة الجندل',
    'أملج',
    'ضباء',
    'الوجه',
    'العلا',
    'الخرج',
    'وادي الدواسر',
    'السليل',
    'حوطة بني تميم',
    'الدوادمي',
    'الزلفي',
    'المجمعة',
    'شقراء',
    'الأفلاج',
    'القنفذة',
    'الليث',
    'رابغ',
    'الباحة',
    'بلجرشي',
];

interface CitySpec {
    canonical: string;
    lat: number;
    lng: number;
    radiusKm: number;
    aliases: string[];
    /** District or landmark aliases within this city (checked after explicit city names) */
    subAliases?: string[];
}

const CITY_SPECS: CitySpec[] = [
    { canonical: 'الرياض', lat: 24.7136, lng: 46.6753, radiusKm: 65, aliases: ['الرياض', 'riyadh'], subAliases: ['وادي لبن', 'الملقا', 'الحمراء'] },
    { canonical: 'جدة', lat: 21.5433, lng: 39.1728, radiusKm: 50, aliases: ['جده', 'جدة', 'jeddah', 'jiddah'] },
    { canonical: 'مكة المكرمة', lat: 21.3891, lng: 39.8579, radiusKm: 45, aliases: ['مكة المكرمة', 'مكه المكرمه', 'مكة', 'مكه', 'makkah', 'mecca'] },
    { canonical: 'المدينة المنورة', lat: 24.5247, lng: 39.5692, radiusKm: 60, aliases: ['المدينة المنورة', 'المدينه المنوره', 'المدينة', 'المدينه', 'madinah', 'medina'] },
    { canonical: 'الدمام', lat: 26.4207, lng: 50.0888, radiusKm: 30, aliases: ['الدمام', 'dammam'], subAliases: ['الخضرية', 'الخضريه', 'المريكبات'] },
    { canonical: 'الخبر', lat: 26.2172, lng: 50.1971, radiusKm: 20, aliases: ['الخبر', 'khobar', 'al khobar'], subAliases: ['الثقبة', 'الثقبه'] },
    { canonical: 'الظهران', lat: 26.2886, lng: 50.1140, radiusKm: 12, aliases: ['الظهران', 'dhahran'] },
    { canonical: 'سيهات', lat: 26.4750, lng: 50.0417, radiusKm: 8, aliases: ['سيهات', 'saihat'] },
    { canonical: 'القطيف', lat: 26.5652, lng: 50.0089, radiusKm: 18, aliases: ['القطيف', 'qatif', 'al qatif'], subAliases: ['الجارودية', 'الجاروديه', 'تاروت', 'صفوى', 'صفوي'] },
    { canonical: 'الجبيل', lat: 27.0112, lng: 49.6583, radiusKm: 45, aliases: ['الجبيل', 'jubail', 'al jubail'] },
    { canonical: 'الأحساء', lat: 25.3833, lng: 49.5867, radiusKm: 50, aliases: ['الأحساء', 'الاحساء', 'احساء', 'al ahsa', 'al-ahsa', 'ahsa'] },
    { canonical: 'الهفوف', lat: 25.3800, lng: 49.5888, radiusKm: 20, aliases: ['الهفوف', 'hofuf', 'al hofuf', 'al-hofuf'] },
    { canonical: 'المبرز', lat: 25.4077, lng: 49.5903, radiusKm: 15, aliases: ['المبرز', 'mubarraz', 'al mubarraz'] },
    { canonical: 'بقيق', lat: 25.9372, lng: 49.6606, radiusKm: 40, aliases: ['بقيق', 'abqaiq', 'buqayq'] },
    { canonical: 'الخفجي', lat: 28.4394, lng: 48.4914, radiusKm: 50, aliases: ['الخفجي', 'khafji', 'al khafji'] },
    { canonical: 'رأس تنورة', lat: 26.7069, lng: 50.0622, radiusKm: 18, aliases: ['رأس تنورة', 'راس تنورة', 'راس تنوره', 'ras tanura'] },
    { canonical: 'النعيرية', lat: 27.4694, lng: 48.4864, radiusKm: 50, aliases: ['النعيرية', 'النعيريه', 'nairyah', 'al nairyah', 'nairiyah'] },
    { canonical: 'حفر الباطن', lat: 28.4328, lng: 45.9708, radiusKm: 60, aliases: ['حفر الباطن', 'حفرالباطن', 'hafr al batin', 'hafr al-batin', 'hafar al batin'] },
    { canonical: 'الطائف', lat: 21.2703, lng: 40.4158, radiusKm: 55, aliases: ['الطائف', 'الطايف', 'taif', 'al taif'] },
    { canonical: 'ينبع', lat: 24.0895, lng: 38.0618, radiusKm: 45, aliases: ['ينبع', 'yanbu'] },
    { canonical: 'تبوك', lat: 28.3835, lng: 36.5662, radiusKm: 60, aliases: ['تبوك', 'tabuk'] },
    { canonical: 'بريدة', lat: 26.3260, lng: 43.9750, radiusKm: 35, aliases: ['بريدة', 'بريده', 'buraydah', 'buraidah'] },
    { canonical: 'عنيزة', lat: 26.0840, lng: 43.9935, radiusKm: 30, aliases: ['عنيزة', 'عنيزه', 'unaizah', 'onizah'] },
    { canonical: 'الرس', lat: 25.8694, lng: 43.4973, radiusKm: 35, aliases: ['الرس', 'ar rass', 'al rass'] },
    { canonical: 'حائل', lat: 27.5114, lng: 41.7208, radiusKm: 60, aliases: ['حائل', 'حايل', 'hail'] },
    { canonical: 'أبها', lat: 18.2164, lng: 42.5053, radiusKm: 30, aliases: ['أبها', 'ابها', 'abha'] },
    { canonical: 'خميس مشيط', lat: 18.3000, lng: 42.7333, radiusKm: 35, aliases: ['خميس مشيط', 'khamis mushait', 'khamis mushayt'] },
    { canonical: 'محايل عسير', lat: 18.5430, lng: 42.0490, radiusKm: 45, aliases: ['محايل عسير', 'محايل', 'muhayil', 'muhayil asir'] },
    { canonical: 'رجال ألمع', lat: 18.2094, lng: 42.2756, radiusKm: 35, aliases: ['رجال ألمع', 'رجال المع', 'rijal alma', 'rijal almaa'] },
    { canonical: 'بيشة', lat: 19.9985, lng: 42.6052, radiusKm: 55, aliases: ['بيشة', 'بيشه', 'bisha'] },
    { canonical: 'نجران', lat: 17.4933, lng: 44.1277, radiusKm: 60, aliases: ['نجران', 'najran'] },
    { canonical: 'شرورة', lat: 17.4850, lng: 47.1100, radiusKm: 55, aliases: ['شرورة', 'شروره', 'sharurah'] },
    { canonical: 'جازان', lat: 16.8892, lng: 42.5511, radiusKm: 45, aliases: ['جازان', 'جيزان', 'jazan', 'jizan'] },
    { canonical: 'صبيا', lat: 17.1495, lng: 42.6254, radiusKm: 25, aliases: ['صبيا', 'sabya'] },
    { canonical: 'عرعر', lat: 30.9753, lng: 41.0381, radiusKm: 60, aliases: ['عرعر', 'arar'] },
    { canonical: 'سكاكا', lat: 29.9697, lng: 40.2064, radiusKm: 55, aliases: ['سكاكا', 'sakaka'] },
    { canonical: 'القريات', lat: 31.3318, lng: 37.3428, radiusKm: 50, aliases: ['القريات', 'qurayyat', 'al qurayyat'] },
    { canonical: 'طريف', lat: 31.6725, lng: 38.6637, radiusKm: 50, aliases: ['طريف', 'turaif'] },
    { canonical: 'رفحاء', lat: 29.6386, lng: 43.4945, radiusKm: 55, aliases: ['رفحاء', 'رفحا', 'rafha'] },
    { canonical: 'دومة الجندل', lat: 29.8114, lng: 39.8669, radiusKm: 35, aliases: ['دومة الجندل', 'دومه الجندل', 'dumat al jandal'] },
    { canonical: 'أملج', lat: 25.0497, lng: 37.2650, radiusKm: 45, aliases: ['أملج', 'املج', 'umluj'] },
    { canonical: 'ضباء', lat: 27.3500, lng: 35.6900, radiusKm: 45, aliases: ['ضباء', 'ضبا', 'duba'] },
    { canonical: 'الوجه', lat: 26.2367, lng: 36.4539, radiusKm: 45, aliases: ['الوجه', 'al wajh'] },
    { canonical: 'العلا', lat: 26.6085, lng: 37.9232, radiusKm: 55, aliases: ['العلا', 'al ula', 'alula'] },
    { canonical: 'الخرج', lat: 24.1556, lng: 47.3120, radiusKm: 45, aliases: ['الخرج', 'al kharj', 'kharj'] },
    { canonical: 'وادي الدواسر', lat: 20.4667, lng: 44.7833, radiusKm: 55, aliases: ['وادي الدواسر', 'wadi ad dawasir', 'wadi al dawasir'] },
    { canonical: 'السليل', lat: 20.4600, lng: 45.5736, radiusKm: 45, aliases: ['السليل', 'as sulayyil', 'sulayyil'] },
    { canonical: 'حوطة بني تميم', lat: 23.5167, lng: 46.8667, radiusKm: 40, aliases: ['حوطة بني تميم', 'حوطه بني تميم'] },
    { canonical: 'الدوادمي', lat: 24.5071, lng: 44.3924, radiusKm: 50, aliases: ['الدوادمي', 'ad dawadimi', 'dawadmi'] },
    { canonical: 'الزلفي', lat: 26.2995, lng: 44.8154, radiusKm: 40, aliases: ['الزلفي', 'az zulfi', 'zulfi'] },
    { canonical: 'المجمعة', lat: 25.9038, lng: 45.3456, radiusKm: 45, aliases: ['المجمعة', 'المجمعه', 'al majmaah', 'majmaah'] },
    { canonical: 'شقراء', lat: 25.2481, lng: 45.2528, radiusKm: 40, aliases: ['شقراء', 'شقرا', 'shaqra'] },
    { canonical: 'الأفلاج', lat: 22.2925, lng: 46.7275, radiusKm: 50, aliases: ['الأفلاج', 'الافلاج', 'ليلى', 'aflaj'] },
    { canonical: 'القنفذة', lat: 19.1264, lng: 41.0789, radiusKm: 50, aliases: ['القنفذة', 'القنفذه', 'al qunfudhah', 'qunfudhah'] },
    { canonical: 'الليث', lat: 20.1500, lng: 40.2667, radiusKm: 50, aliases: ['الليث', 'al lith', 'lith'] },
    { canonical: 'رابغ', lat: 22.7986, lng: 39.0349, radiusKm: 45, aliases: ['رابغ', 'rabigh'] },
    { canonical: 'الباحة', lat: 20.0129, lng: 41.4677, radiusKm: 45, aliases: ['الباحة', 'الباحه', 'al bahah', 'baha'] },
    { canonical: 'بلجرشي', lat: 19.8594, lng: 41.5572, radiusKm: 30, aliases: ['بلجرشي', 'baljurashi'] },
];

export const normalizeCityText = (value: string): string => {
    return value
        .toLowerCase()
        .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
        .replace(/[أإآ]/g, 'ا')
        .replace(/ة/g, 'ه')
        .replace(/ى/g, 'ي')
        .replace(/[-_,،/|.+()]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
};

const haversineKm = (lat1: number, lon1: number, lat2: number, lon2: number): number => {
    const toRad = (deg: number) => (deg * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
    return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
};

const findAliasMatch = (normalizedText: string, useSubAliases: boolean): string | null => {
    if (!normalizedText) return null;
    const padded = ` ${normalizedText} `;
    let bestMatch: { canonical: string; index: number; length: number } | null = null;

    for (const spec of CITY_SPECS) {
        const list = useSubAliases ? spec.subAliases || [] : spec.aliases;
        for (const alias of list) {
            const normAlias = normalizeCityText(alias);
            if (!normAlias) continue;
            const idx = padded.indexOf(` ${normAlias} `);
            if (idx !== -1) {
                if (
                    !bestMatch ||
                    idx < bestMatch.index ||
                    (idx === bestMatch.index && normAlias.length > bestMatch.length)
                ) {
                    bestMatch = { canonical: spec.canonical, index: idx, length: normAlias.length };
                }
            }
        }
    }

    return bestMatch ? bestMatch.canonical : null;
};

export const detectCityFromCoordinates = (latitude?: number, longitude?: number): string | null => {
    if (
        typeof latitude !== 'number' ||
        typeof longitude !== 'number' ||
        !Number.isFinite(latitude) ||
        !Number.isFinite(longitude) ||
        (latitude === 0 && longitude === 0)
    ) {
        return null;
    }

    let closest: { canonical: string; distanceKm: number } | null = null;
    for (const spec of CITY_SPECS) {
        const dist = haversineKm(latitude, longitude, spec.lat, spec.lng);
        if (dist <= spec.radiusKm && (!closest || dist < closest.distanceKm)) {
            closest = { canonical: spec.canonical, distanceKm: dist };
        }
    }
    return closest ? closest.canonical : null;
};

export const extractCityFromAddress = (
    address?: string,
    branchName?: string,
    latitude?: number,
    longitude?: number
): string => {
    const normAddress = normalizeCityText(address || '');

    // 1. Explicit city name in address (earliest occurrence wins)
    const directAddressMatch = findAliasMatch(normAddress, false);
    if (directAddressMatch) return directAddressMatch;

    // 2. Known district / neighborhood in address (e.g. الثقبة -> الخبر، الخضرية -> الدمام، وادي لبن -> الرياض)
    const districtAddressMatch = findAliasMatch(normAddress, true);
    if (districtAddressMatch) return districtAddressMatch;

    // 3. Nearest Saudi city by GPS coordinates (handles addresses like "طريق الملك خالد" or DMS coordinates)
    const coordMatch = detectCityFromCoordinates(latitude, longitude);
    if (coordMatch) return coordMatch;

    // 4. Fallback to branch name if it contains an explicit city name
    const normName = normalizeCityText(branchName || '');
    const nameMatch = findAliasMatch(normName, false);
    if (nameMatch) return nameMatch;

    return 'أخرى';
};

const isUnsetCity = (city?: string): boolean => {
    const trimmed = (city || '').trim();
    if (!trimmed) return true;
    const norm = normalizeCityText(trimmed);
    return norm === 'اخري' || norm === 'other' || norm === 'غير محدد';
};

export const resolveBranchCity = (
    branch: Pick<Branch, 'city' | 'address' | 'name' | 'latitude' | 'longitude'>
): string => {
    if (!isUnsetCity(branch.city)) {
        return branch.city!.trim();
    }
    return extractCityFromAddress(branch.address, branch.name, branch.latitude, branch.longitude);
};

export const getAllCityOptions = (existingBranches: Array<Pick<Branch, 'city'>> = []): string[] => {
    const seen = new Set<string>(SAUDI_CITIES);
    const extras: string[] = [];
    for (const b of existingBranches) {
        const c = (b.city || '').trim();
        if (c && !isUnsetCity(c) && !seen.has(c)) {
            seen.add(c);
            extras.push(c);
        }
    }
    extras.sort((a, b) => a.localeCompare(b, 'ar'));
    return [...SAUDI_CITIES, ...extras];
};
