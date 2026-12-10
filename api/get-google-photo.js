import { applyCorsHeaders } from './_security.js';
import { verifyFirebaseIdToken } from './_firebaseAdmin.js';

const GOOGLE_API_KEY = process.env.GOOGLE_API_KEY;

export default async function handler(req, res) {
    applyCorsHeaders(res, 'GET,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

    if (req.method === 'OPTIONS') {
        res.status(200).end();
        return;
    }

    if (!GOOGLE_API_KEY) {
        return res.status(503).json({ error: 'Google API key is not configured' });
    }

    try {
        const caller = await verifyFirebaseIdToken(req);
        if (!caller || caller.claims?.role !== 'admin') {
            return res.status(403).json({ error: 'Admin authorization required' });
        }
    } catch {
        return res.status(401).json({ error: 'Unauthorized' });
    }

    const { query, lat, lng } = req.query;
    const cleanQuery = typeof query === 'string' ? query.trim().slice(0, 200) : '';
    const parsedLat = lat !== undefined ? Number(lat) : null;
    const parsedLng = lng !== undefined ? Number(lng) : null;
    const hasValidCoords =
        parsedLat !== null &&
        parsedLng !== null &&
        Number.isFinite(parsedLat) &&
        Number.isFinite(parsedLng) &&
        parsedLat >= -90 &&
        parsedLat <= 90 &&
        parsedLng >= -180 &&
        parsedLng <= 180;

    if (!cleanQuery && !hasValidCoords) {
        return res.status(400).json({ error: 'Provide a valid query or lat/lng coordinates' });
    }

    try {
        let photoReference = '';

        if (cleanQuery) {
            const searchUrl = `https://maps.googleapis.com/maps/api/place/textsearch/json?query=${encodeURIComponent(cleanQuery)}&key=${GOOGLE_API_KEY}`;
            const searchRes = await fetch(searchUrl);
            const searchData = await searchRes.json();

            if (searchData.results && searchData.results.length > 0 && searchData.results[0].photos) {
                photoReference = searchData.results[0].photos[0].photo_reference;
            }
        }

        if (!photoReference && hasValidCoords) {
            const nearbyUrl = `https://maps.googleapis.com/maps/api/place/nearbysearch/json?location=${parsedLat},${parsedLng}&radius=100&key=${GOOGLE_API_KEY}`;
            const nearbyRes = await fetch(nearbyUrl);
            const nearbyData = await nearbyRes.json();

            if (nearbyData.results && nearbyData.results.length > 0) {
                const placeWithPhoto = nearbyData.results.find((r) => r.photos && r.photos.length > 0);
                if (placeWithPhoto) {
                    photoReference = placeWithPhoto.photos[0].photo_reference;
                }
            }
        }

        if (photoReference) {
            const photoUrl = `https://maps.googleapis.com/maps/api/place/photo?maxwidth=400&photo_reference=${encodeURIComponent(photoReference)}&key=${GOOGLE_API_KEY}`;
            const photoRes = await fetch(photoUrl);
            if (photoRes.ok) {
                const buffer = await photoRes.arrayBuffer();
                res.setHeader('Content-Type', photoRes.headers.get('content-type') || 'image/jpeg');
                res.setHeader('Cache-Control', 'public, max-age=86400');
                return res.send(Buffer.from(buffer));
            }
        }

        if (hasValidCoords) {
            const streetViewUrl = `https://maps.googleapis.com/maps/api/streetview?size=400x400&location=${parsedLat},${parsedLng}&key=${GOOGLE_API_KEY}`;
            const svRes = await fetch(streetViewUrl);
            if (svRes.ok) {
                const buffer = await svRes.arrayBuffer();
                res.setHeader('Content-Type', svRes.headers.get('content-type') || 'image/jpeg');
                res.setHeader('Cache-Control', 'public, max-age=86400');
                return res.send(Buffer.from(buffer));
            }
        }

        return res.status(404).json({ error: 'No photo or street view found for this location' });
    } catch (e) {
        console.error('Google Photo API Error:', e);
        return res.status(500).json({ error: e.message });
    }
}
