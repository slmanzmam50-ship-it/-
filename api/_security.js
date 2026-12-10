const ALLOWED_EXACT_HOSTS = new Set([
    'goo.gl',
    'maps.app.goo.gl',
    'app.goo.gl',
    'g.co',
    'google.com',
    'www.google.com',
    'maps.google.com',
    'consent.google.com',
    'google.com.sa',
    'www.google.com.sa',
    'maps.googleapis.com',
    'streetviewpixels-pa.googleapis.com',
]);

const ALLOWED_SUFFIX_HOSTS = [
    '.googleusercontent.com',
    '.ggpht.com',
    '.gstatic.com',
    '.google.com',
    '.google.com.sa',
];

export function isAllowedExternalHost(hostname) {
    const host = (hostname || '').toLowerCase();
    if (!host) return false;
    // Block IP literals and localhost
    if (host === 'localhost' || /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':')) {
        return false;
    }
    if (ALLOWED_EXACT_HOSTS.has(host)) return true;
    return ALLOWED_SUFFIX_HOSTS.some((suffix) => host.endsWith(suffix));
}

export function validateExternalUrl(rawUrl) {
    let parsed;
    try {
        parsed = new URL(rawUrl);
    } catch {
        return null;
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        return null;
    }
    if (parsed.username || parsed.password) {
        return null;
    }
    if (!isAllowedExternalHost(parsed.hostname)) {
        return null;
    }
    return parsed;
}

export async function safeFetchWithRedirects(rawUrl, options = {}, maxRedirects = 8) {
    let currentUrl = rawUrl;
    for (let i = 0; i <= maxRedirects; i++) {
        const parsed = validateExternalUrl(currentUrl);
        if (!parsed) {
            throw new Error('Blocked or invalid target URL');
        }
        // Unwrap Google Consent Gate redirects directly to the target Google Maps URL
        if (parsed.hostname === 'consent.google.com') {
            const cont = parsed.searchParams.get('continue');
            if (cont) {
                currentUrl = cont;
                continue;
            }
        }
        const response = await fetch(parsed.toString(), {
            ...options,
            redirect: 'manual',
        });
        if (response.status >= 300 && response.status < 400) {
            const location = response.headers.get('location');
            if (!location) break;
            currentUrl = new URL(location, parsed.toString()).toString();
            continue;
        }
        return { response, finalUrl: parsed.toString() };
    }
    throw new Error('Too many redirects');
}

export function applyCorsHeaders(res, methods = 'GET,OPTIONS') {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', methods);
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}
