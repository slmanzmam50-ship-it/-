import { applyCorsHeaders, safeFetchWithRedirects, validateExternalUrl } from './_security.js';

function isValidLocalCoordinate(lat, lng) {
    return (
        Number.isFinite(lat) &&
        Number.isFinite(lng) &&
        lat !== 0 &&
        lng !== 0 &&
        lat > 10 &&
        lat < 40 &&
        lng > 30 &&
        lng < 65
    );
}

function extractCoordsFromText(text) {
    if (!text) return null;
    const decoded = String(text).replace(/\\u0026|&amp;/g, '&').replace(/%2C/gi, ',');

    const patterns = [
        // Exact Google Maps protobuf pin: !3dLAT!4dLNG or !2dLNG!3dLAT
        { rx: /!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/, latIdx: 1, lngIdx: 2 },
        { rx: /!2d(-?\d+\.\d+)!3d(-?\d+\.\d+)/, latIdx: 2, lngIdx: 1 },
        // @lat,lng or %40lat,lng
        { rx: /(?:@|%40)(-?\d+\.\d+),\s*\+?(-?\d+\.\d+)/, latIdx: 1, lngIdx: 2 },
        // Path coordinates such as /maps/search/17.554295,+44.301171 or /dir/lat,lng
        { rx: /\/(?:search|place|dir)\/(-?\d+\.\d+),\s*\+?(-?\d+\.\d+)/i, latIdx: 1, lngIdx: 2 },
        // Query parameters: ll=lat,lng | center=lat,lng | q=lat,lng | query=lat,lng | markers=lat,lng
        { rx: /[?&](?:ll|center|q|query|sll|cp|cbll|markers)=(-?\d+\.\d+),\s*\+?(-?\d+\.\d+)/i, latIdx: 1, lngIdx: 2 },
        // JSON hydration array inside Google Maps HTML: [null,null,24.7136,46.6753]
        { rx: /\[null,\s*null,\s*(1\d\.\d{4,}|2\d\.\d{4,}|3\d\.\d{4,}),\s*(3\d\.\d{4,}|4\d\.\d{4,}|5\d\.\d{4,}|6\d\.\d{4,})\]/, latIdx: 1, lngIdx: 2 },
    ];

    for (const p of patterns) {
        const m = decoded.match(p.rx);
        if (m) {
            const lat = parseFloat(m[p.latIdx]);
            const lng = parseFloat(m[p.lngIdx]);
            if (isValidLocalCoordinate(lat, lng)) {
                return { latitude: lat, longitude: lng };
            }
        }
    }
    return null;
}

function extractPlaceName(finalUrl, html) {
    const placeMatch = finalUrl.match(/\/place\/([^/?]+)/);
    if (placeMatch) {
        try {
            const decoded = decodeURIComponent(placeMatch[1].replace(/\+/g, ' '))
                .replace(/^[A-Z0-9]{4}\+[A-Z0-9]{2,3}\s*/, '')
                .trim();
            if (decoded && !decoded.startsWith('http')) return decoded;
        } catch {
            // fall through
        }
    }

    const qParam = (() => {
        try {
            const u = new URL(finalUrl);
            return u.searchParams.get('q') || u.searchParams.get('query') || '';
        } catch {
            return '';
        }
    })();
    if (qParam && !/^-?\d+\.\d+,\s*-?\d+\.\d+$/.test(qParam.trim())) {
        return qParam.trim();
    }

    const titleMatch =
        html.match(/property="og:title"\s+content="([^"]+)"/i) ||
        html.match(/content="([^"]+)"\s+property="og:title"/i) ||
        html.match(/<title[^>]*>([^<]+)<\/title>/i);
    if (titleMatch?.[1]) {
        const cleaned = titleMatch[1]
            .replace(/\s*[-–|·]\s*(?:Google Maps|خرائط Google).*$/i, '')
            .replace(/&amp;/g, '&')
            .trim();
        if (cleaned && cleaned !== 'Google Maps' && cleaned !== 'خرائط Google') {
            return cleaned;
        }
    }
    return null;
}

export default async function handler(req, res) {
    applyCorsHeaders(res, 'GET,OPTIONS');

    if (req.method === 'OPTIONS') {
        res.status(200).end();
        return;
    }

    const { url } = req.query;
    if (!url || typeof url !== 'string' || url.length > 2048) {
        return res.status(400).json({ error: 'Missing or invalid url parameter' });
    }

    try {
        const headers = {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
            'Accept-Language': 'ar-SA,ar;q=0.9,en-US;q=0.8,en;q=0.7',
        };

        let { response, finalUrl } = await safeFetchWithRedirects(url, { headers });
        let html = await response.text();

        // Check meta refresh or JS dynamic-link redirect if no coords yet
        let coords = extractCoordsFromText(finalUrl) || extractCoordsFromText(html);
        if (!coords) {
            const metaRefresh = html.match(/<meta[^>]*http-equiv=["']refresh["'][^>]*content=["']\d+;\s*url=([^"']+)["']/i);
            const ogUrl = html.match(/property="og:url"\s+content="([^"]+)"/i) || html.match(/content="([^"]+)"\s+property="og:url"/i);
            const secondaryTarget = (metaRefresh?.[1] || ogUrl?.[1] || '').replace(/&amp;/g, '&');
            if (secondaryTarget && secondaryTarget !== finalUrl && validateExternalUrl(secondaryTarget)) {
                try {
                    const sec = await safeFetchWithRedirects(secondaryTarget, { headers });
                    finalUrl = sec.finalUrl;
                    html = await sec.response.text();
                    coords = extractCoordsFromText(finalUrl) || extractCoordsFromText(html);
                } catch {
                    // keep first attempt results
                }
            }
        }

        const placeName = extractPlaceName(finalUrl, html);
        if (coords) {
            return res.status(200).json({
                latitude: coords.latitude,
                longitude: coords.longitude,
                finalUrl,
                placeName,
            });
        }

        // Fallback cleanly to placeName search if coordinates didn't appear inline
        if (placeName) {
            try {
                const nomRes = await fetch(
                    `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(placeName)}`,
                    { headers: { 'User-Agent': 'SalmanZemamServiceMap/2.0' } }
                );
                if (nomRes.ok) {
                    const nomData = await nomRes.json();
                    const first = Array.isArray(nomData) ? nomData[0] : null;
                    if (first) {
                        const lat = parseFloat(first.lat);
                        const lng = parseFloat(first.lon);
                        if (isValidLocalCoordinate(lat, lng)) {
                            return res.status(200).json({
                                latitude: lat,
                                longitude: lng,
                                finalUrl,
                                placeName,
                                matchedByPlaceName: true,
                            });
                        }
                    }
                }
            } catch {
                // return soft resolution with placeName
            }
        }

        return res.status(200).json({
            latitude: null,
            longitude: null,
            finalUrl,
            placeName,
            unresolved: true,
        });
    } catch (error) {
        const status = error.message === 'Blocked or invalid target URL' ? 403 : 500;
        console.error('Error resolving short URL:', error);
        return res.status(status).json({ error: error.message });
    }
}
