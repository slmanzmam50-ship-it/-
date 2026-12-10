import crypto from 'node:crypto';
import { applyCorsHeaders } from './_security.js';
import {
    FIREBASE_PROJECT_ID,
    verifyFirebaseIdToken,
    idpCall,
    getAdminAccessToken,
    decodeFirestoreDoc,
    encodeFirestoreFields,
} from './_firebaseAdmin.js';

const FIRESTORE_BASE = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents`;
const STAFF_ACTIONS = new Set(['listStaff', 'createStaff', 'updateStaff', 'deleteStaff']);

async function listStaffDocs(token) {
    const res = await fetch(`${FIRESTORE_BASE}/admin_staff?pageSize=250`, {
        headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
        const txt = await res.text();
        throw new Error(`Firestore read admin_staff failed: ${res.status} ${txt}`);
    }
    const json = await res.json();
    const list = (json.documents || []).map(decodeFirestoreDoc);
    list.sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
    return list;
}

async function saveStaffDoc(docId, data, token) {
    const res = await fetch(`${FIRESTORE_BASE}/admin_staff/${encodeURIComponent(docId)}`, {
        method: 'PATCH',
        headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({ fields: encodeFirestoreFields(data) }),
    });
    if (!res.ok) {
        const txt = await res.text();
        throw new Error(`Firestore write admin_staff/${docId} failed: ${res.status} ${txt}`);
    }
}

async function deleteStaffDoc(docId, token) {
    const res = await fetch(`${FIRESTORE_BASE}/admin_staff/${encodeURIComponent(docId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok && res.status !== 404) {
        const txt = await res.text();
        throw new Error(`Firestore delete admin_staff/${docId} failed: ${res.status} ${txt}`);
    }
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

    try {
        const caller = await verifyFirebaseIdToken(req);
        if (!caller || caller.claims?.role !== 'admin') {
            return res.status(403).json({ error: 'Admin authorization required' });
        }

        const callerPerms = Array.isArray(caller.claims?.perms) ? caller.claims.perms : [];
        const isSuperAdmin = !caller.claims?.isStaff || callerPerms.includes('*');
        const { action, email, password, displayName, claims, disabled, uid, staff, id } = req.body || {};

        if (STAFF_ACTIONS.has(action)) {
            if (!isSuperAdmin) {
                return res.status(403).json({ error: 'لا تملك صلاحية إدارة حسابات الموظفين' });
            }

            const fsToken = await getAdminAccessToken();

            if (action === 'listStaff') {
                const staffList = await listStaffDocs(fsToken);
                return res.status(200).json({ staffList });
            }

            if (action === 'createStaff') {
                const cleanName = String(staff?.name || '').trim();
                const cleanUsername = String(staff?.username || '').trim();
                const cleanPassword = String(staff?.password || '').trim();
                const perms = Array.isArray(staff?.permissions)
                    ? staff.permissions.filter((p) => typeof p === 'string').slice(0, 20)
                    : [];

                if (!cleanName) return res.status(400).json({ error: 'يرجى إدخال اسم الموظف' });
                if (!cleanUsername) return res.status(400).json({ error: 'يرجى إدخال اسم المستخدم للموظف' });
                if (cleanPassword.length < 6) {
                    return res.status(400).json({ error: 'كلمة مرور الموظف يجب أن تكون 6 أحرف أو أرقام على الأقل' });
                }
                if (perms.length === 0) {
                    return res.status(400).json({ error: 'يرجى اختيار صلاحية واحدة على الأقل للموظف' });
                }

                const existing = await listStaffDocs(fsToken);
                if (existing.some((s) => String(s.username || '').trim().toLowerCase() === cleanUsername.toLowerCase())) {
                    return res.status(400).json({ error: 'اسم المستخدم مسجل مسبقاً لموظف آخر، اختر اسماً مختلفاً' });
                }

                const newId = `stf-${crypto.randomBytes(5).toString('hex')}`;
                const staffEmail = `${newId}@staff.slman-zmam.com`.toLowerCase();
                const staffClaims = {
                    role: 'admin',
                    isStaff: true,
                    staffId: newId,
                    perms,
                };

                const created = await idpCall('accounts', {
                    email: staffEmail,
                    password: cleanPassword,
                    displayName: cleanName,
                    disabled: staff?.isActive === false,
                });
                if (!created.ok) {
                    return res.status(400).json({ error: created.data?.error?.message || 'تعذر إنشاء حساب المصادقة للموظف' });
                }

                const authUid = created.data.localId;
                await idpCall('accounts:update', {
                    localId: authUid,
                    customAttributes: JSON.stringify(staffClaims),
                });

                const staffDoc = {
                    id: newId,
                    name: cleanName,
                    username: cleanUsername,
                    email: staffEmail,
                    authUid,
                    permissions: perms,
                    isActive: staff?.isActive !== false,
                    ...(staff?.notes ? { notes: String(staff.notes).trim() } : {}),
                    createdAt: Date.now(),
                };
                await saveStaffDoc(newId, staffDoc, fsToken);
                return res.status(200).json({ staff: staffDoc });
            }

            if (action === 'updateStaff') {
                const targetId = String(staff?.id || '').trim();
                if (!targetId) return res.status(400).json({ error: 'معرّف الموظف مطلوب' });
                const perms = Array.isArray(staff?.permissions)
                    ? staff.permissions.filter((p) => typeof p === 'string').slice(0, 20)
                    : [];
                if (perms.length === 0) {
                    return res.status(400).json({ error: 'يرجى اختيار صلاحية واحدة على الأقل' });
                }

                const staffEmail = String(staff?.email || `${targetId}@staff.slman-zmam.com`).toLowerCase();
                let targetAuthUid = staff?.authUid;
                if (!targetAuthUid) {
                    const lookup = await idpCall('accounts:lookup', { email: [staffEmail] });
                    targetAuthUid = lookup.data?.users?.[0]?.localId;
                }
                if (targetAuthUid) {
                    const authPatch = {
                        localId: targetAuthUid,
                        customAttributes: JSON.stringify({
                            role: 'admin',
                            isStaff: true,
                            staffId: targetId,
                            perms,
                        }),
                        disableUser: staff?.isActive === false,
                    };
                    if (staff?.name) authPatch.displayName = String(staff.name).trim();
                    if (password && String(password).length >= 6) authPatch.password = String(password);
                    await idpCall('accounts:update', authPatch);
                }

                const updatedDoc = {
                    id: targetId,
                    name: String(staff?.name || '').trim(),
                    username: String(staff?.username || '').trim(),
                    email: staffEmail,
                    ...(targetAuthUid ? { authUid: targetAuthUid } : {}),
                    permissions: perms,
                    isActive: staff?.isActive !== false,
                    ...(staff?.notes ? { notes: String(staff.notes).trim() } : {}),
                    createdAt: Number(staff?.createdAt || Date.now()),
                    updatedAt: Date.now(),
                };
                await saveStaffDoc(targetId, updatedDoc, fsToken);
                return res.status(200).json({ staff: updatedDoc });
            }

            if (action === 'deleteStaff') {
                const targetId = String(id || staff?.id || '').trim();
                if (!targetId) return res.status(400).json({ error: 'معرّف الموظف مطلوب' });
                await deleteStaffDoc(targetId, fsToken);

                const staffEmail = String(staff?.email || `${targetId}@staff.slman-zmam.com`).toLowerCase();
                let targetAuthUid = uid || staff?.authUid;
                if (!targetAuthUid) {
                    const lookup = await idpCall('accounts:lookup', { email: [staffEmail] });
                    targetAuthUid = lookup.data?.users?.[0]?.localId;
                }
                if (targetAuthUid) {
                    await idpCall('accounts:delete', { localId: targetAuthUid }).catch(() => {});
                }
                return res.status(200).json({ deleted: true, id: targetId });
            }
        }

        const requestedRole = claims && typeof claims === 'object' ? claims.role : undefined;
        const canManageTargetRole = (() => {
            if (isSuperAdmin) return true;
            if (!claims || requestedRole === 'admin' || claims?.isStaff === true) {
                return false;
            }
            if (requestedRole === 'branch') return callerPerms.includes('branches');
            if (requestedRole === 'company') return callerPerms.includes('companies');
            if (requestedRole === 'worker') return callerPerms.includes('workers');
            return false;
        })();

        if (!canManageTargetRole) {
            return res.status(403).json({ error: 'لا تملك صلاحية إدارة هذا النوع من الحسابات' });
        }

        if (action === 'createUser') {
            if (!email || !password || password.length < 6) {
                return res.status(400).json({ error: 'Valid email and password (min 6 chars) are required' });
            }
            const created = await idpCall('accounts', {
                email: String(email).toLowerCase(),
                password: String(password),
                displayName: displayName || undefined,
                disabled: !!disabled,
            });
            if (!created.ok) {
                return res.status(400).json({ error: created.data?.error?.message || 'Failed to create user' });
            }
            const newUid = created.data.localId;
            if (claims) {
                await idpCall('accounts:update', {
                    localId: newUid,
                    customAttributes: JSON.stringify(claims),
                });
            }
            return res.status(200).json({ uid: newUid, email: created.data.email });
        }

        let targetUid = uid;
        if (!targetUid && email) {
            const lookup = await idpCall('accounts:lookup', { email: [String(email).toLowerCase()] });
            targetUid = lookup.data?.users?.[0]?.localId;
        }
        if (!targetUid) {
            return res.status(404).json({ error: 'Target auth user not found' });
        }

        if (action === 'updateUser') {
            const payload = { localId: targetUid };
            if (typeof disabled === 'boolean') payload.disableUser = disabled;
            if (displayName) payload.displayName = displayName;
            if (password && String(password).length >= 6) payload.password = String(password);
            if (claims) payload.customAttributes = JSON.stringify(claims);

            const updated = await idpCall('accounts:update', payload);
            if (!updated.ok) {
                return res.status(400).json({ error: updated.data?.error?.message || 'Failed to update user' });
            }
            return res.status(200).json({ uid: targetUid, updated: true });
        }

        if (action === 'deleteUser') {
            const deleted = await idpCall('accounts:delete', { localId: targetUid });
            if (!deleted.ok) {
                return res.status(400).json({ error: deleted.data?.error?.message || 'Failed to delete user' });
            }
            return res.status(200).json({ uid: targetUid, deleted: true });
        }

        return res.status(400).json({ error: 'Unsupported action' });
    } catch (error) {
        console.error('Admin user management error:', error);
        return res.status(500).json({ error: 'Internal server error' });
    }
}
