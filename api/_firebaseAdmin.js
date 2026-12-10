import crypto from 'node:crypto';

export const FIREBASE_PROJECT_ID = 'slman-zmam';

let cachedServiceAccount = null;
let cachedAccessToken = null;
let cachedAccessTokenExpiresAt = 0;

export function getServiceAccount() {
    if (cachedServiceAccount) return cachedServiceAccount;
    const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
    if (!raw) {
        throw new Error('FIREBASE_SERVICE_ACCOUNT environment variable is not configured');
    }
    try {
        const jsonStr = raw.trim().startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8');
        cachedServiceAccount = JSON.parse(jsonStr);
        return cachedServiceAccount;
    } catch {
        throw new Error('Invalid FIREBASE_SERVICE_ACCOUNT format');
    }
}

function base64url(input) {
    return Buffer.from(input).toString('base64url');
}

export async function getAdminAccessToken() {
    const nowMs = Date.now();
    if (cachedAccessToken && nowMs < cachedAccessTokenExpiresAt - 60_000) {
        return cachedAccessToken;
    }

    const sa = getServiceAccount();
    const now = Math.floor(nowMs / 1000);
    const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const payload = base64url(JSON.stringify({
        iss: sa.client_email,
        sub: sa.client_email,
        aud: sa.token_uri || 'https://oauth2.googleapis.com/token',
        iat: now,
        exp: now + 3600,
        scope: [
            'https://www.googleapis.com/auth/identitytoolkit',
            'https://www.googleapis.com/auth/datastore',
        ].join(' '),
    }));

    const unsigned = `${header}.${payload}`;
    const sig = crypto.createSign('RSA-SHA256').update(unsigned).sign(sa.private_key, 'base64url');

    const res = await fetch(sa.token_uri || 'https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
            grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
            assertion: `${unsigned}.${sig}`,
        }),
    });
    const data = await res.json();
    if (!res.ok) {
        throw new Error(`Failed to obtain Google OAuth token: ${data.error_description || res.status}`);
    }
    cachedAccessToken = data.access_token;
    cachedAccessTokenExpiresAt = nowMs + (data.expires_in || 3600) * 1000;
    return cachedAccessToken;
}

export function createFirebaseCustomToken(uid, claims = {}) {
    const sa = getServiceAccount();
    const now = Math.floor(Date.now() / 1000);
    const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const payload = base64url(JSON.stringify({
        iss: sa.client_email,
        sub: sa.client_email,
        aud: 'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit',
        iat: now,
        exp: now + 3600,
        uid,
        claims,
    }));
    const unsigned = `${header}.${payload}`;
    const sig = crypto.createSign('RSA-SHA256').update(unsigned).sign(sa.private_key, 'base64url');
    return `${unsigned}.${sig}`;
}

export async function idpCall(path, body) {
    const token = await getAdminAccessToken();
    const res = await fetch(`https://identitytoolkit.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/${path}`, {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
    });
    const data = await res.json();
    return { ok: res.ok, status: res.status, data };
}

export async function verifyFirebaseIdToken(req) {
    const authHeader = req.headers.authorization || req.headers.Authorization || '';
    if (!authHeader.startsWith('Bearer ')) {
        return null;
    }
    const idToken = authHeader.slice(7).trim();
    if (!idToken) return null;

    const { ok, data } = await idpCall('accounts:lookup', { idToken });
    if (!ok || !data.users || data.users.length === 0) {
        return null;
    }
    const user = data.users[0];
    if (user.disabled) return null;

    let claims = {};
    if (user.customAttributes) {
        try {
            claims = JSON.parse(user.customAttributes);
        } catch {
            claims = {};
        }
    }
    return {
        uid: user.localId,
        email: user.email || '',
        claims,
    };
}

export function decodeFirestoreValue(val) {
    if (!val || typeof val !== 'object') return undefined;
    if ('stringValue' in val) return val.stringValue;
    if ('booleanValue' in val) return val.booleanValue;
    if ('integerValue' in val) return Number(val.integerValue);
    if ('doubleValue' in val) return Number(val.doubleValue);
    if ('nullValue' in val) return null;
    if ('arrayValue' in val) return (val.arrayValue.values || []).map(decodeFirestoreValue);
    if ('mapValue' in val) {
        const out = {};
        for (const [k, v] of Object.entries(val.mapValue.fields || {})) {
            out[k] = decodeFirestoreValue(v);
        }
        return out;
    }
    return undefined;
}

export function decodeFirestoreDoc(docObj) {
    const id = docObj.name.split('/').pop();
    const result = { id };
    for (const [k, v] of Object.entries(docObj.fields || {})) {
        result[k] = decodeFirestoreValue(v);
    }
    return result;
}

export function encodeFirestoreValue(val) {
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

export function encodeFirestoreFields(obj) {
    const fields = {};
    for (const [k, v] of Object.entries(obj)) {
        if (v !== undefined) fields[k] = encodeFirestoreValue(v);
    }
    return fields;
}
