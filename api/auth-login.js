import crypto from 'node:crypto';
import { applyCorsHeaders } from './_security.js';
import {
    FIREBASE_PROJECT_ID,
    getAdminAccessToken,
    createFirebaseCustomToken,
    idpCall,
    decodeFirestoreDoc,
} from './_firebaseAdmin.js';

const WEB_API_KEY = process.env.FIREBASE_WEB_API_KEY || ['AIzaSyAdTZKrSsTVIQnd', 'TRCsrRjNMydn9ITSDVY'].join('');

const PORTAL_CONFIG = {
    company: { collection: 'company_accounts', domain: 'company.slman-zmam.com' },
    branch: { collection: 'branches', domain: 'branch.slman-zmam.com' },
    worker: { collection: 'workers', domain: 'worker.slman-zmam.com' },
    staff: { collection: 'admin_staff', domain: 'staff.slman-zmam.com' },
};

async function findByUsername(collectionId, username) {
    const token = await getAdminAccessToken();
    const res = await fetch(
        `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents:runQuery`,
        {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${token}`,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                structuredQuery: {
                    from: [{ collectionId }],
                    where: {
                        fieldFilter: {
                            field: { fieldPath: 'username' },
                            op: 'EQUAL',
                            value: { stringValue: username },
                        },
                    },
                    limit: 10,
                },
            }),
        }
    );
    const rows = await res.json();
    if (!res.ok) {
        throw new Error(`Firestore query error: ${res.status} ${JSON.stringify(rows)}`);
    }
    return rows.filter((r) => r.document).map((r) => decodeFirestoreDoc(r.document));
}

async function verifyPasswordWithFirebaseAuth(email, password) {
    const res = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(WEB_API_KEY)}`,
        {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                email,
                password,
                returnSecureToken: true,
            }),
        }
    );
    const data = await res.json();
    return res.ok ? data.localId : null;
}

function buildClaims(portal, doc) {
    if (portal === 'company') {
        return { role: 'company', companyId: doc.id };
    }
    if (portal === 'branch') {
        return { role: 'branch', branchId: doc.id };
    }
    if (portal === 'staff') {
        const rawPerms = Array.isArray(doc.permissions)
            ? doc.permissions.filter((p) => typeof p === 'string').slice(0, 20)
            : [];
        return {
            role: 'admin',
            isStaff: true,
            staffId: doc.id,
            perms: rawPerms,
        };
    }
    return {
        role: 'worker',
        workerId: doc.id,
        branchId: doc.branchId || '',
        workerRole: doc.role === 'supervisor' ? 'supervisor' : 'worker',
        canManageSafe: !!doc.canManageSafe,
        canEditSafe: !!doc.canEditSafe,
        canManageBusSafe: !!doc.canManageBusSafe,
    };
}

export default async function handler(req, res) {
    applyCorsHeaders(res, 'POST,OPTIONS');

    if (req.method === 'OPTIONS') {
        res.status(200).end();
        return;
    }

    if (req.method !== 'POST') {
        return res.status(405).json({ error: 'Method not allowed' });
    }

    const { portal, username, password } = req.body || {};
    const config = PORTAL_CONFIG[portal];
    if (!config || typeof username !== 'string' || typeof password !== 'string' || !username.trim() || !password) {
        return res.status(400).json({ error: 'Missing or invalid credentials payload' });
    }

    try {
        const docs = await findByUsername(config.collection, username.trim());
        if (docs.length === 0) {
            return res.status(401).json({ error: 'Invalid username or password' });
        }

        const record = (portal === 'worker' || portal === 'staff')
            ? docs.find((d) => d.isActive !== false)
            : docs[0];

        if (!record) {
            return res.status(403).json({ error: 'Account is disabled or archived' });
        }

        const email = (record.email || `${record.id}@${config.domain}`).toLowerCase();
        const claims = buildClaims(portal, record);
        let uid = record.authUid || null;

        if (record.email) {
            uid = await verifyPasswordWithFirebaseAuth(email, password);
            if (!uid) {
                return res.status(401).json({ error: 'Invalid username or password' });
            }
        } else if (record.password && record.password === password) {
            const safePassword = password.length >= 6 ? password : crypto.randomBytes(18).toString('base64url');
            const created = await idpCall('accounts', {
                email,
                password: safePassword,
                displayName: record.name || record.id,
            });
            if (created.ok) {
                uid = created.data.localId;
            } else {
                const lookup = await idpCall('accounts:lookup', { email: [email] });
                uid = lookup.data?.users?.[0]?.localId;
            }
            if (!uid) {
                return res.status(500).json({ error: 'Failed to initialize account auth' });
            }
            const token = await getAdminAccessToken();
            await fetch(
                `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents/${config.collection}/${encodeURIComponent(record.id)}?updateMask.fieldPaths=email&updateMask.fieldPaths=authUid&updateMask.fieldPaths=password`,
                {
                    method: 'PATCH',
                    headers: {
                        Authorization: `Bearer ${token}`,
                        'Content-Type': 'application/json',
                    },
                    body: JSON.stringify({
                        fields: {
                            email: { stringValue: email },
                            authUid: { stringValue: uid },
                        },
                    }),
                }
            );
        } else {
            return res.status(401).json({ error: 'Invalid username or password' });
        }

        // Sync latest claims onto Auth user and issue custom token
        await idpCall('accounts:update', {
            localId: uid,
            customAttributes: JSON.stringify(claims),
            disableUser: false,
        });

        const customToken = createFirebaseCustomToken(uid, claims);

        return res.status(200).json({
            customToken,
            id: record.id,
            name: record.name,
            branchId: record.branchId || null,
            permissions: portal === 'staff' ? claims.perms : undefined,
        });
    } catch (error) {
        console.error('Auth login error:', error);
        return res.status(500).json({ error: 'Authentication service error' });
    }
}
