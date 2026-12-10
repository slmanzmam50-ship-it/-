import type {
    Branch,
    NavigationIntent,
    Category,
    ServiceRequest,
    CompanyAccount,
    OperatingCompany,
    Worker,
    WorkerOperation,
    SafeTransaction,
    PricingCompany,
    PriceProduct,
    CompanyProductPrice,
    PriceAuditLog,
    PriceAuditSource,
    StaffAccount,
    AdminPermission,
} from '../types';
import { normalizePricingQuery, type ParsedExcelPriceRow } from '../utils/operationsMath';
import { db, storage, auth } from './firebase';
import { signInWithCustomToken } from 'firebase/auth';
import {
    collection,
    onSnapshot,
    query,
    where,
    orderBy,
    limit,
    getDocs,
    updateDoc,
    deleteDoc,
    doc,
    setDoc,
    getDoc,
    writeBatch,
    addDoc,
    type QueryConstraint,
    type DocumentData,
} from 'firebase/firestore';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';

const COLLECTION_NAME = 'branches';
const CATEGORIES_COLLECTION = 'categories';
const INTENTS_COLLECTION = 'active_navigators';
const COMPANIES_COLLECTION = 'company_accounts';
const REQUESTS_COLLECTION = 'service_requests';
const OPERATING_COMPANIES_COLLECTION = 'operating_companies';

function stripUndefined<T extends Record<string, unknown>>(obj: T): Partial<T> {
    const result: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(obj)) {
        if (value !== undefined) {
            result[key] = value;
        }
    }
    return result as Partial<T>;
}

async function adminManageUser<T = { uid?: string; email?: string }>(payload: Record<string, unknown>): Promise<T> {
    const idToken = await auth.currentUser?.getIdToken();
    if (!idToken) {
        throw new Error('يجب تسجيل الدخول بحساب الإدارة لإدارة الحسابات');
    }
    const res = await fetch('/api/admin-users', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
        throw new Error(data.error || 'فشل تنفيذ العملية على حساب المستخدم');
    }
    return data as T;
}

async function portalLogin(
    portal: 'company' | 'branch' | 'worker' | 'staff',
    username: string,
    password: string
): Promise<{ id: string; token: string; name: string; branchId: string | null; permissions?: AdminPermission[] } | null> {
    const res = await fetch('/api/auth-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ portal, username, password }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (!data.customToken) return null;
    await signInWithCustomToken(auth, data.customToken);
    return {
        id: data.id,
        token: 'firebase-auth',
        name: data.name,
        branchId: data.branchId || null,
        permissions: Array.isArray(data.permissions) ? (data.permissions as AdminPermission[]) : undefined,
    };
}

// --- Security Utilities ---
export const generateSecureId = (prefix: string = '', length: number = 20): string => {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    let result = prefix;
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
        const array = new Uint8Array(length);
        crypto.getRandomValues(array);
        for (let i = 0; i < length; i++) {
            result += chars[array[i] % chars.length];
        }
    } else {
        for (let i = 0; i < length; i++) {
            result += chars[Math.floor(Math.random() * chars.length)];
        }
    }
    return result;
};

// --- Authentication ---
export const loginCompanyAccount = async (username: string, password: string): Promise<{ id: string; token: string; name: string } | null> => {
    const result = await portalLogin('company', username, password);
    return result ? { id: result.id, token: result.token, name: result.name } : null;
};

export const loginBranchAccount = async (username: string, password: string): Promise<{ id: string; token: string; name: string } | null> => {
    const result = await portalLogin('branch', username, password);
    return result ? { id: result.id, token: result.token, name: result.name } : null;
};

export const validateCompanySession = async (id: string, token: string): Promise<boolean> => {
    if (!id || !token) return false;
    await auth.authStateReady();
    if (!auth.currentUser) return false;
    try {
        const tokenResult = await auth.currentUser.getIdTokenResult();
        return tokenResult.claims.role === 'company' && tokenResult.claims.companyId === id;
    } catch {
        return false;
    }
};

export const validateBranchSession = async (id: string, token: string): Promise<boolean> => {
    if (!id || !token) return false;
    await auth.authStateReady();
    if (!auth.currentUser) return false;
    try {
        const tokenResult = await auth.currentUser.getIdTokenResult();
        return tokenResult.claims.role === 'branch' && tokenResult.claims.branchId === id;
    } catch {
        return false;
    }
};

// --- Branches Real-time Sync ---
export const subscribeToBranches = (callback: (branches: Branch[]) => void) => {
    return onSnapshot(
        collection(db, COLLECTION_NAME),
        (snapshot) => {
            const branches: Branch[] = [];
            snapshot.forEach((d) => {
                branches.push({ id: d.id, ...d.data() } as Branch);
            });
            callback(branches);
        },
        (error) => {
            console.error('Error subscribing to branches:', error);
            callback([]);
        }
    );
};

export const subscribeToCategories = (callback: (categories: Category[]) => void) => {
    return onSnapshot(
        collection(db, CATEGORIES_COLLECTION),
        (snapshot) => {
            const categories: Category[] = [];
            snapshot.forEach((d) => {
                categories.push({ id: d.id, ...d.data() } as Category);
            });
            callback(categories);
        },
        (error) => {
            console.error('Error subscribing to categories:', error);
            callback([]);
        }
    );
};

export const subscribeToBranch = (id: string, callback: (branch: Branch | null) => void) => {
    return onSnapshot(
        doc(db, COLLECTION_NAME, id),
        (docSnap) => {
            if (docSnap.exists()) {
                callback({ id: docSnap.id, ...docSnap.data() } as Branch);
            } else {
                callback(null);
            }
        },
        (error) => {
            console.error('Error subscribing to branch:', error);
            callback(null);
        }
    );
};

// --- Branches CRUD ---
export const getBranches = async (): Promise<Branch[]> => {
    try {
        const querySnapshot = await getDocs(collection(db, COLLECTION_NAME));
        const branches: Branch[] = [];
        querySnapshot.forEach((d) => {
            branches.push({ id: d.id, ...d.data() } as Branch);
        });
        return branches;
    } catch (error) {
        console.error('Error fetching branches:', error);
        return [];
    }
};

export const addBranch = async (branch: Omit<Branch, 'id'>): Promise<Branch> => {
    const newId = generateSecureId('BR-', 16);
    const email = `${newId.toLowerCase()}@branch.slman-zmam.com`;
    let authUid: string | undefined;

    if (branch.password) {
        if (branch.password.length < 6) {
            throw new Error('كلمة مرور الفرع يجب أن تكون 6 أحرف أو أرقام على الأقل');
        }
        const created = await adminManageUser({
            action: 'createUser',
            email,
            password: branch.password,
            displayName: branch.name,
            claims: { role: 'branch', branchId: newId },
        });
        authUid = created.uid;
    }

    const cleanData = stripUndefined({ ...branch } as Record<string, unknown>);
    delete cleanData.password;

    const newBranch: Branch = {
        ...(cleanData as Omit<Branch, 'id'>),
        id: newId,
        email,
        ...(authUid ? { authUid } : {}),
    };
    await setDoc(doc(db, COLLECTION_NAME, newId), newBranch);
    return newBranch;
};

export const updateBranch = async (updatedBranch: Branch): Promise<void> => {
    const branchRef = doc(db, COLLECTION_NAME, updatedBranch.id);
    const dataToUpdate = stripUndefined({ ...updatedBranch } as Record<string, unknown>);
    delete dataToUpdate.id;
    delete dataToUpdate.password;
    await updateDoc(branchRef, dataToUpdate as DocumentData);

    if (updatedBranch.password && updatedBranch.password.length >= 6) {
        const email = (updatedBranch.email || `${updatedBranch.id}@branch.slman-zmam.com`).toLowerCase();
        await adminManageUser({
            action: 'updateUser',
            uid: updatedBranch.authUid,
            email,
            password: updatedBranch.password,
            claims: { role: 'branch', branchId: updatedBranch.id },
        }).catch((err) => console.error('Branch password sync error:', err));
    }
};

export const deleteBranch = async (id: string): Promise<void> => {
    const snap = await getDoc(doc(db, COLLECTION_NAME, id));
    const data = snap.exists() ? (snap.data() as Branch) : null;
    await deleteDoc(doc(db, COLLECTION_NAME, id));
    if (data?.authUid || data?.email) {
        adminManageUser({
            action: 'deleteUser',
            uid: data.authUid,
            email: data.email,
        }).catch(() => {});
    }
};

// --- Navigation Intents (Optimized) ---
export const addNavigationIntent = async (branchId: string, etaMinutes: number): Promise<string> => {
    const id = generateSecureId('NAV-', 16);
    const now = Date.now();
    const expiresAt = now + (etaMinutes + 10) * 60000;

    const intent: NavigationIntent = {
        id,
        branchId,
        createdAt: now,
        etaMinutes,
        expiresAt,
    };

    await setDoc(doc(db, INTENTS_COLLECTION, id), intent);
    return id;
};

export const subscribeToActiveNavigators = (branchId: string, callback: (count: number) => void) => {
    const now = Date.now();
    const q = query(
        collection(db, INTENTS_COLLECTION),
        where('branchId', '==', branchId),
        where('expiresAt', '>', now)
    );

    return onSnapshot(
        q,
        (snapshot) => {
            callback(snapshot.size);
        },
        (error) => {
            console.error('Error subscribing to navigators:', error);
        }
    );
};

/** Single-listener subscription for all active navigation intents grouped by branchId. */
export const subscribeToAllActiveNavigators = (callback: (countsByBranch: Record<string, number>) => void) => {
    const now = Date.now();
    const q = query(collection(db, INTENTS_COLLECTION), where('expiresAt', '>', now));

    return onSnapshot(
        q,
        (snapshot) => {
            const currentNow = Date.now();
            const counts: Record<string, number> = {};
            snapshot.forEach((d) => {
                const intent = d.data() as NavigationIntent;
                if (intent.branchId && intent.expiresAt > currentNow) {
                    counts[intent.branchId] = (counts[intent.branchId] || 0) + 1;
                }
            });
            callback(counts);
        },
        (error) => {
            console.error('Error subscribing to all navigators:', error);
        }
    );
};

export const getActiveNavigatorsCount = async (branchId: string): Promise<number> => {
    const now = Date.now();
    const q = query(
        collection(db, INTENTS_COLLECTION),
        where('branchId', '==', branchId),
        where('expiresAt', '>', now)
    );
    const snapshot = await getDocs(q);
    return snapshot.size;
};

// --- Category CRUD ---
export const getCategories = async (): Promise<Category[]> => {
    try {
        const querySnapshot = await getDocs(collection(db, CATEGORIES_COLLECTION));
        const categories: Category[] = [];
        querySnapshot.forEach((d) => {
            categories.push({ id: d.id, ...d.data() } as Category);
        });
        return categories;
    } catch (error) {
        console.error('Error fetching categories:', error);
        return [];
    }
};

export const addCategory = async (name: string, imageUrl?: string): Promise<Category> => {
    const id = generateSecureId('CAT-', 16);
    const newCat: Category = imageUrl !== undefined ? { id, name, imageUrl } : { id, name };
    await setDoc(doc(db, CATEGORIES_COLLECTION, id), newCat);
    return newCat;
};

export const updateCategory = async (category: Category, oldName?: string): Promise<void> => {
    const catRef = doc(db, CATEGORIES_COLLECTION, category.id);
    const updateData: Partial<Category> = { name: category.name };
    if (category.imageUrl !== undefined) {
        updateData.imageUrl = category.imageUrl;
    }
    await updateDoc(catRef, updateData as DocumentData);

    if (oldName && oldName !== category.name) {
        const branchesQuery = query(collection(db, COLLECTION_NAME), where('categories', 'array-contains', oldName));
        const snapshot = await getDocs(branchesQuery);

        if (!snapshot.empty) {
            const batch = writeBatch(db);
            snapshot.forEach((branchDoc) => {
                const data = branchDoc.data();
                const branchCats: string[] = data.categories || [];
                const newCats = branchCats.map((c) => (c === oldName ? category.name : c));
                batch.update(branchDoc.ref, { categories: newCats });
            });
            await batch.commit();
        }
    }
};

export const deleteCategory = async (id: string): Promise<void> => {
    await deleteDoc(doc(db, CATEGORIES_COLLECTION, id));
};

export const seedDatabaseIfNeeded = async () => {};

// Helper to compress image client-side using Canvas
const compressImage = (file: File, maxWidth = 1200, maxHeight = 1200, quality = 0.85): Promise<File> => {
    return new Promise((resolve) => {
        if (!file.type.startsWith('image/')) {
            resolve(file);
            return;
        }

        const reader = new FileReader();
        reader.readAsDataURL(file);
        reader.onload = (event) => {
            const img = new Image();
            img.src = event.target?.result as string;
            img.onload = () => {
                const canvas = document.createElement('canvas');
                let width = img.width;
                let height = img.height;

                if (width > height) {
                    if (width > maxWidth) {
                        height = Math.round((height * maxWidth) / width);
                        width = maxWidth;
                    }
                } else if (height > maxHeight) {
                    width = Math.round((width * maxHeight) / height);
                    height = maxHeight;
                }

                canvas.width = width;
                canvas.height = height;

                const ctx = canvas.getContext('2d');
                if (!ctx) {
                    resolve(file);
                    return;
                }

                ctx.drawImage(img, 0, 0, width, height);

                canvas.toBlob(
                    (blob) => {
                        if (blob) {
                            const compressedFile = new File([blob], file.name.replace(/\.[^/.]+$/, '') + '.jpg', {
                                type: 'image/jpeg',
                                lastModified: Date.now(),
                            });
                            resolve(compressedFile);
                        } else {
                            resolve(file);
                        }
                    },
                    'image/jpeg',
                    quality
                );
            };
            img.onerror = () => resolve(file);
        };
        reader.onerror = () => resolve(file);
    });
};

const fileToBase64 = (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.readAsDataURL(file);
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = (error) => reject(error);
    });
};

// --- Storage Upload ---
export const uploadImage = async (file: File, path: string): Promise<string> => {
    const compressedFile = await compressImage(file);

    try {
        const fileExt = compressedFile.name.split('.').pop();
        const fileName = `${Date.now()}_${Math.random().toString(36).substring(7)}.${fileExt}`;
        const storageRef = ref(storage, `${path}/${fileName}`);

        const uploadPromise = uploadBytes(storageRef, compressedFile);
        const timeoutPromise = new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('Firebase Storage upload timed out')), 10000)
        );

        const snapshot = await Promise.race([uploadPromise, timeoutPromise]);
        return await getDownloadURL(snapshot.ref);
    } catch (storageError) {
        console.warn('Firebase Storage failed or timed out, falling back to Base64:', storageError);
        return await fileToBase64(compressedFile);
    }
};

// --- Company Accounts CRUD ---
export const subscribeToCompanies = (callback: (companies: CompanyAccount[]) => void) => {
    return onSnapshot(
        collection(db, COMPANIES_COLLECTION),
        (snapshot) => {
            const companies: CompanyAccount[] = [];
            snapshot.forEach((d) => {
                companies.push({ id: d.id, ...d.data() } as CompanyAccount);
            });
            callback(companies.sort((a, b) => b.createdAt - a.createdAt));
        },
        (error) => {
            console.error('Error subscribing to companies:', error);
            callback([]);
        }
    );
};

export const subscribeToCompany = (id: string, callback: (company: CompanyAccount | null) => void) => {
    return onSnapshot(
        doc(db, COMPANIES_COLLECTION, id),
        (docSnap) => {
            if (docSnap.exists()) {
                callback({ id: docSnap.id, ...docSnap.data() } as CompanyAccount);
            } else {
                callback(null);
            }
        },
        (error) => {
            console.error('Error subscribing to company:', error);
            callback(null);
        }
    );
};

export const addCompany = async (company: Omit<CompanyAccount, 'id' | 'createdAt'>): Promise<CompanyAccount> => {
    const id = generateSecureId('CO-', 16);
    const email = `${id.toLowerCase()}@company.slman-zmam.com`;
    let authUid: string | undefined;

    if (company.password) {
        if (company.password.length < 6) {
            throw new Error('كلمة مرور الشركة يجب أن تكون 6 أحرف أو أرقام على الأقل');
        }
        const created = await adminManageUser({
            action: 'createUser',
            email,
            password: company.password,
            displayName: company.name,
            claims: { role: 'company', companyId: id },
        });
        authUid = created.uid;
    }

    const newCompany: CompanyAccount = {
        ...company,
        id,
        email,
        ...(authUid ? { authUid } : {}),
        createdAt: Date.now(),
    };

    delete newCompany.password;

    await setDoc(doc(db, COMPANIES_COLLECTION, id), newCompany);
    return newCompany;
};

export const deleteCompany = async (id: string): Promise<void> => {
    const snap = await getDoc(doc(db, COMPANIES_COLLECTION, id));
    const data = snap.exists() ? (snap.data() as CompanyAccount) : null;
    await deleteDoc(doc(db, COMPANIES_COLLECTION, id));
    if (data?.authUid || data?.email) {
        adminManageUser({
            action: 'deleteUser',
            uid: data.authUid,
            email: data.email,
        }).catch(() => {});
    }
};

export const updateCompany = async (updatedCompany: CompanyAccount): Promise<void> => {
    const compRef = doc(db, COMPANIES_COLLECTION, updatedCompany.id);
    const dataToUpdate = stripUndefined({ ...updatedCompany } as Record<string, unknown>);
    delete dataToUpdate.id;
    delete dataToUpdate.password;
    await updateDoc(compRef, dataToUpdate as DocumentData);
};

// --- Operating Companies CRUD ---
export const subscribeToOperatingCompanies = (callback: (companies: OperatingCompany[]) => void) => {
    return onSnapshot(
        collection(db, OPERATING_COMPANIES_COLLECTION),
        (snapshot) => {
            const companies: OperatingCompany[] = [];
            snapshot.forEach((d) => {
                companies.push({ id: d.id, ...d.data() } as OperatingCompany);
            });
            callback(companies.sort((a, b) => b.createdAt - a.createdAt));
        },
        (error) => {
            console.error('Error subscribing to operating companies:', error);
            callback([]);
        }
    );
};

export const addOperatingCompany = async (company: Omit<OperatingCompany, 'id' | 'createdAt'>): Promise<OperatingCompany> => {
    const id = generateSecureId('OP-', 16);
    const newCompany: OperatingCompany = {
        ...company,
        id,
        createdAt: Date.now(),
    };
    await setDoc(doc(db, OPERATING_COMPANIES_COLLECTION, id), newCompany);
    return newCompany;
};

export const deleteOperatingCompany = async (id: string): Promise<void> => {
    await deleteDoc(doc(db, OPERATING_COMPANIES_COLLECTION, id));
};

export const updateOperatingCompany = async (updatedCompany: OperatingCompany): Promise<void> => {
    const compRef = doc(db, OPERATING_COMPANIES_COLLECTION, updatedCompany.id);
    const dataToUpdate = stripUndefined({ ...updatedCompany } as Record<string, unknown>);
    delete dataToUpdate.id;
    await updateDoc(compRef, dataToUpdate as DocumentData);
};

export const addBranchToOperatingCompany = async (branchId: string, companyId: string): Promise<void> => {
    const docSnap = await getDoc(doc(db, OPERATING_COMPANIES_COLLECTION, companyId));
    if (docSnap.exists()) {
        const opComp = docSnap.data() as OperatingCompany;
        const branchIds = opComp.branchIds || [];
        if (!branchIds.includes(branchId)) {
            await updateDoc(doc(db, OPERATING_COMPANIES_COLLECTION, companyId), {
                branchIds: [...branchIds, branchId],
            });
        }
    }
};

// --- Service Requests CRUD ---
export const subscribeToServiceRequests = (callback: (requests: ServiceRequest[]) => void) => {
    const q = query(collection(db, REQUESTS_COLLECTION), orderBy('createdAt', 'desc'), limit(150));
    return onSnapshot(
        q,
        (snapshot) => {
            const requests: ServiceRequest[] = [];
            snapshot.forEach((d) => {
                requests.push({ id: d.id, ...d.data() } as ServiceRequest);
            });
            callback(requests);
        },
        (error) => {
            console.error('Error subscribing to service requests:', error);
            callback([]);
        }
    );
};

/** Subscribes to a single service request by ID (used by QR view and driver tracking links). */
export const subscribeToServiceRequest = (requestId: string, callback: (request: ServiceRequest | null) => void) => {
    return onSnapshot(
        doc(db, REQUESTS_COLLECTION, requestId),
        (docSnap) => {
            if (docSnap.exists()) {
                callback({ id: docSnap.id, ...docSnap.data() } as ServiceRequest);
            } else {
                callback(null);
            }
        },
        (error) => {
            console.error('Error subscribing to service request:', error);
            callback(null);
        }
    );
};

/** Subscribes to all requests belonging to a specific company (for invoicing/admin). */
export const subscribeToAllCompanyRequests = (companyId: string, callback: (requests: ServiceRequest[]) => void) => {
    const q = query(collection(db, REQUESTS_COLLECTION), where('companyId', '==', companyId));
    return onSnapshot(
        q,
        (snapshot) => {
            const requests = snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as ServiceRequest));
            requests.sort((a, b) => b.createdAt - a.createdAt);
            callback(requests);
        },
        (error) => {
            console.error('Error subscribing to company requests:', error);
            callback([]);
        }
    );
};

/** Fetches all service requests older than `cutoffTimestamp` for archiving/deletion. */
export const fetchOldServiceRequests = async (cutoffTimestamp: number): Promise<ServiceRequest[]> => {
    const q = query(collection(db, REQUESTS_COLLECTION), where('createdAt', '<', cutoffTimestamp));
    const snapshot = await getDocs(q);
    return snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as ServiceRequest));
};

/** Fetches all rated service requests for monthly export/clearing. */
export const fetchRatedServiceRequests = async (): Promise<ServiceRequest[]> => {
    const q = query(collection(db, REQUESTS_COLLECTION), where('rating', '>', 0));
    const snapshot = await getDocs(q);
    return snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as ServiceRequest));
};

export const subscribeToCompanyRequests = (
    companyId: string,
    callback: (active: ServiceRequest[], completed: ServiceRequest[]) => void,
    onError: (errorMsg: string) => void
) => {
    const qActive = query(
        collection(db, REQUESTS_COLLECTION),
        where('companyId', '==', companyId),
        where('status', 'in', ['active', 'partial', 'rejected'])
    );

    const qCompleted = query(
        collection(db, REQUESTS_COLLECTION),
        where('companyId', '==', companyId),
        where('status', '==', 'completed'),
        orderBy('createdAt', 'desc'),
        limit(20)
    );

    let activeReqs: ServiceRequest[] = [];
    let completedReqs: ServiceRequest[] = [];

    const triggerCallback = () => {
        const sortedActive = [...activeReqs].sort((a, b) => b.createdAt - a.createdAt);
        callback(sortedActive, completedReqs);
    };

    const unsubActive = onSnapshot(
        qActive,
        (snapshot) => {
            activeReqs = snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as ServiceRequest));
            triggerCallback();
        },
        (error: Error) => {
            console.error('Error fetching active requests:', error);
            if (error.message?.includes('index')) onError(error.message);
        }
    );

    const unsubCompleted = onSnapshot(
        qCompleted,
        (snapshot) => {
            completedReqs = snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as ServiceRequest));
            triggerCallback();
        },
        (error: Error) => {
            console.error('Error fetching completed requests:', error);
            if (error.message?.includes('index')) onError(error.message);
        }
    );

    return () => {
        unsubActive();
        unsubCompleted();
    };
};

export const subscribeToBranchRequests = (
    branchId: string,
    callback: (requests: ServiceRequest[]) => void,
    onError: (errorMsg: string) => void
) => {
    const qTarget = query(
        collection(db, REQUESTS_COLLECTION),
        where('targetBranchIds', 'array-contains', branchId),
        where('status', 'in', ['active', 'partial'])
    );

    const qAll = query(
        collection(db, REQUESTS_COLLECTION),
        where('targetBranchIds', 'array-contains', 'all'),
        where('status', 'in', ['active', 'partial'])
    );

    const qCompleted = query(
        collection(db, REQUESTS_COLLECTION),
        where('branchId', '==', branchId),
        where('status', '==', 'completed'),
        orderBy('createdAt', 'desc'),
        limit(20)
    );

    let targetReqs: ServiceRequest[] = [];
    let allReqs: ServiceRequest[] = [];
    let compReqs: ServiceRequest[] = [];

    const triggerCallback = () => {
        const map = new Map<string, ServiceRequest>();
        [...targetReqs, ...allReqs, ...compReqs].forEach((req) => map.set(req.id, req));
        const merged = Array.from(map.values()).sort((a, b) => b.createdAt - a.createdAt);
        callback(merged);
    };

    const handleErr = (error: Error) => {
        if (error.message?.includes('index')) onError(error.message);
    };

    const unsubTarget = onSnapshot(
        qTarget,
        (snap) => {
            targetReqs = snap.docs.map((d) => ({ id: d.id, ...d.data() } as ServiceRequest));
            triggerCallback();
        },
        handleErr
    );

    const unsubAll = onSnapshot(
        qAll,
        (snap) => {
            allReqs = snap.docs.map((d) => ({ id: d.id, ...d.data() } as ServiceRequest));
            triggerCallback();
        },
        handleErr
    );

    const unsubComp = onSnapshot(
        qCompleted,
        (snap) => {
            compReqs = snap.docs.map((d) => ({ id: d.id, ...d.data() } as ServiceRequest));
            triggerCallback();
        },
        handleErr
    );

    return () => {
        unsubTarget();
        unsubAll();
        unsubComp();
    };
};

export const addServiceRequest = async (request: Omit<ServiceRequest, 'id' | 'status' | 'createdAt'>): Promise<ServiceRequest> => {
    const id = generateSecureId('REQ-', 12);
    const newRequest: ServiceRequest = {
        ...request,
        id,
        status: 'active',
        createdAt: Date.now(),
    };
    await setDoc(doc(db, REQUESTS_COLLECTION, id), newRequest);
    return newRequest;
};

export const updateServiceRequestStatus = async (
    requestId: string,
    status: 'active' | 'completed' | 'transferred' | 'rejected' | 'partial',
    branchId?: string,
    branchName?: string,
    rejectionReason?: string,
    remainingServices?: string
): Promise<void> => {
    const reqRef = doc(db, REQUESTS_COLLECTION, requestId);
    const updates: Partial<ServiceRequest> = { status };

    if (status === 'completed' || status === 'transferred' || status === 'rejected' || status === 'partial') {
        updates.completedAt = Date.now();
        if (branchId) updates.branchId = branchId;
        if (branchName) updates.branchName = branchName;
    }
    if (status === 'transferred') {
        updates.targetBranchIds = ['all'];
    } else if (status === 'rejected' && rejectionReason) {
        updates.rejectionReason = rejectionReason;
    } else if (status === 'partial' && remainingServices) {
        updates.remainingServices = remainingServices;
    }

    await updateDoc(reqRef, updates as DocumentData);
};

export const updateServiceRequestBranch = async (requestId: string, targetBranchIds: string[]): Promise<void> => {
    const reqRef = doc(db, REQUESTS_COLLECTION, requestId);
    await updateDoc(reqRef, {
        targetBranchIds,
        status: 'active',
        rejectionReason: '',
    });
};

export const addServiceRequestRating = async (requestId: string, rating: number, ratingComment: string): Promise<void> => {
    const reqRef = doc(db, REQUESTS_COLLECTION, requestId);
    await updateDoc(reqRef, {
        rating,
        ratingComment,
        ratedAt: Date.now(),
    });
};

export const clearServiceRequestRatings = async (requestIds: string[]): Promise<void> => {
    const batchPromises = requestIds.map(async (id) => {
        const docRef = doc(db, REQUESTS_COLLECTION, id);
        await updateDoc(docRef, {
            rating: null,
            ratingComment: null,
            ratedAt: null,
        });
    });
    await Promise.all(batchPromises);
};

export const deleteServiceRequest = async (id: string): Promise<void> => {
    await deleteDoc(doc(db, REQUESTS_COLLECTION, id));
};

export const deleteServiceRequestsByIds = async (ids: string[]): Promise<void> => {
    const batchPromises = ids.map((id) => deleteDoc(doc(db, REQUESTS_COLLECTION, id)));
    await Promise.all(batchPromises);
};

// ==================== WORKER MANAGEMENT ==================== //

export const loginWorkerAccount = async (
    username: string,
    password: string
): Promise<{ id: string; token: string; name: string; branchId: string } | null> => {
    try {
        const result = await portalLogin('worker', username, password);
        if (!result || !result.branchId) return null;
        return {
            id: result.id,
            token: result.token,
            name: result.name,
            branchId: result.branchId,
        };
    } catch (e) {
        console.error('Error logging in worker:', e);
        return null;
    }
};

export const subscribeToWorkers = (callback: (workers: Worker[]) => void, branchId?: string) => {
    const q = branchId
        ? query(collection(db, 'workers'), where('branchId', '==', branchId))
        : query(collection(db, 'workers'));
    return onSnapshot(q, (snapshot) => {
        const workers = snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as Worker));
        callback(workers);
    });
};

function buildWorkerClaims(worker: Pick<Worker, 'id' | 'branchId' | 'role' | 'canManageSafe' | 'canEditSafe' | 'canManageBusSafe'>) {
    return {
        role: 'worker',
        workerId: worker.id,
        branchId: worker.branchId || '',
        workerRole: worker.role === 'supervisor' ? 'supervisor' : 'worker',
        canManageSafe: !!worker.canManageSafe,
        canEditSafe: !!worker.canEditSafe,
        canManageBusSafe: !!worker.canManageBusSafe,
    };
}

export const addWorker = async (worker: Omit<Worker, 'id' | 'createdAt'>): Promise<Worker> => {
    const id = generateSecureId('wk-', 8);
    const email = `${id.toLowerCase()}@worker.slman-zmam.com`;

    if (!worker.password || worker.password.length < 6) {
        throw new Error('كلمة مرور العامل يجب أن تكون 6 أحرف أو أرقام على الأقل');
    }

    const created = await adminManageUser({
        action: 'createUser',
        email,
        password: worker.password,
        displayName: worker.name,
        disabled: worker.isActive === false,
        claims: buildWorkerClaims({
            id,
            branchId: worker.branchId,
            role: worker.role,
            canManageSafe: worker.canManageSafe,
            canEditSafe: worker.canEditSafe,
            canManageBusSafe: worker.canManageBusSafe,
        }),
    });

    const cleanWorker = stripUndefined({ ...worker } as Record<string, unknown>);
    delete cleanWorker.password;

    const newWorker: Worker = {
        ...(cleanWorker as Omit<Worker, 'id' | 'createdAt'>),
        id,
        email,
        ...(created.uid ? { authUid: created.uid } : {}),
        createdAt: Date.now(),
    };
    await setDoc(doc(db, 'workers', newWorker.id), newWorker);
    return newWorker;
};

export const updateWorker = async (worker: Worker): Promise<void> => {
    const cleanWorker = stripUndefined({ ...worker } as Record<string, unknown>);
    delete cleanWorker.password;
    await setDoc(doc(db, 'workers', worker.id), cleanWorker, { merge: true });

    const email = (worker.email || `${worker.id}@worker.slman-zmam.com`).toLowerCase();
    await adminManageUser({
        action: 'updateUser',
        uid: worker.authUid,
        email,
        disabled: worker.isActive === false,
        claims: buildWorkerClaims(worker),
    }).catch((err) => console.error('Failed syncing worker auth claims:', err));
};

export const resetWorkerPassword = async (worker: Worker, newPassword: string): Promise<void> => {
    const email = (worker.email || `${worker.id}@worker.slman-zmam.com`).toLowerCase();
    await adminManageUser({
        action: 'updateUser',
        uid: worker.authUid,
        email,
        password: newPassword,
        claims: buildWorkerClaims(worker),
    });
};

export const deleteWorker = async (id: string): Promise<void> => {
    const snap = await getDoc(doc(db, 'workers', id));
    const data = snap.exists() ? (snap.data() as Worker) : null;
    await setDoc(doc(db, 'workers', id), { isActive: false }, { merge: true });
    const email = (data?.email || `${id}@worker.slman-zmam.com`).toLowerCase();
    await adminManageUser({
        action: 'updateUser',
        uid: data?.authUid,
        email,
        disabled: true,
    }).catch(() => {});
};

// ==================== WORKER OPERATIONS ==================== //

export interface OperationFilters {
    startTime?: number;
    endTime?: number;
    branchId?: string;
}

export const subscribeToWorkerOperations = (filters: OperationFilters | null, callback: (operations: WorkerOperation[]) => void) => {
    // When scoped to a branch (e.g. supervisor), query by branchId directly to satisfy Firestore Rules
    // without requiring a composite index on (branchId, createdAt).
    if (filters?.branchId) {
        const q = query(collection(db, 'worker_operations'), where('branchId', '==', filters.branchId));
        return onSnapshot(q, (snapshot) => {
            let operations = snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as WorkerOperation));
            if (filters.startTime) operations = operations.filter((op) => op.createdAt >= filters.startTime!);
            if (filters.endTime) operations = operations.filter((op) => op.createdAt <= filters.endTime!);
            operations.sort((a, b) => b.createdAt - a.createdAt);
            callback(operations);
        });
    }

    const constraints: QueryConstraint[] = [];
    if (filters?.startTime) constraints.push(where('createdAt', '>=', filters.startTime));
    if (filters?.endTime) constraints.push(where('createdAt', '<=', filters.endTime));
    constraints.push(orderBy('createdAt', 'desc'));

    const q = query(collection(db, 'worker_operations'), ...constraints);
    return onSnapshot(q, (snapshot) => {
        const operations = snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as WorkerOperation));
        callback(operations);
    });
};

export const subscribeToWorkerOperationsByWorker = (workerId: string, callback: (operations: WorkerOperation[]) => void) => {
    const q = query(collection(db, 'worker_operations'), where('workerId', '==', workerId));
    return onSnapshot(q, (snapshot) => {
        const operations = snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as WorkerOperation));
        operations.sort((a, b) => b.createdAt - a.createdAt);
        callback(operations);
    });
};

export const addWorkerOperation = async (operation: Omit<WorkerOperation, 'id' | 'createdAt'>): Promise<WorkerOperation> => {
    const newOp: WorkerOperation = {
        ...operation,
        id: generateSecureId('op-', 12),
        createdAt: Date.now(),
    };
    await setDoc(doc(db, 'worker_operations', newOp.id), newOp);
    return newOp;
};

export const updateWorkerOperation = async (operation: WorkerOperation): Promise<void> => {
    await setDoc(doc(db, 'worker_operations', operation.id), operation, { merge: true });
};

export const deleteWorkerOperation = async (id: string): Promise<void> => {
    await deleteDoc(doc(db, 'worker_operations', id));
};

// --- Safe Transactions (Shared helper for branch safe & bus safe) ---
function subscribeToSafeCollection(
    collectionName: string,
    branchId: string | undefined,
    callback: (transactions: SafeTransaction[]) => void
) {
    const constraints: QueryConstraint[] = [];
    if (branchId) constraints.push(where('branchId', '==', branchId));

    const q = query(collection(db, collectionName), ...constraints);
    return onSnapshot(q, (snapshot) => {
        const txs = snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as SafeTransaction));
        txs.sort((a, b) => b.createdAt - a.createdAt);
        callback(txs);
    });
}

async function addSafeCollectionTx(collectionName: string, tx: Omit<SafeTransaction, 'id' | 'createdAt'>): Promise<SafeTransaction> {
    const newTx = { ...tx, createdAt: Date.now() };
    const docRef = doc(collection(db, collectionName));
    await setDoc(docRef, newTx);
    return { id: docRef.id, ...newTx };
}

export const subscribeToSafeTransactions = (branchId: string | undefined, callback: (transactions: SafeTransaction[]) => void) =>
    subscribeToSafeCollection('safe_transactions', branchId, callback);

export const addSafeTransaction = (tx: Omit<SafeTransaction, 'id' | 'createdAt'>): Promise<SafeTransaction> =>
    addSafeCollectionTx('safe_transactions', tx);

export const deleteSafeTransaction = async (id: string): Promise<void> => {
    await deleteDoc(doc(db, 'safe_transactions', id));
};

export const updateSafeTransaction = async (id: string, updates: Partial<SafeTransaction>): Promise<void> => {
    await setDoc(doc(db, 'safe_transactions', id), updates, { merge: true });
};

export interface Reconciliation {
    id?: string;
    branchId: string;
    workerId: string;
    date: string;
    createdAt: number;
    salesWithInvoice: number;
    salesWithoutInvoice: number;
    totalSales: number;
    totalNetwork: number;
    totalCashSales: number;
    totalCredit: number;
    expensesList: { reason: string; amount: number; hasInvoice?: boolean; workerName?: string }[];
    totalExpenses: number;
    expectedCash: number;
    actualCash: number;
    cashDiff: number;
    cashStatus: 'matched' | 'shortage' | 'excess';
    actualNetwork: number;
    networkDiff: number;
    networkStatus: 'matched' | 'shortage' | 'excess';
    totalDiff: number;
    status: 'matched' | 'shortage' | 'excess';
    note?: string;
}

export const saveReconciliation = async (rec: Omit<Reconciliation, 'id' | 'createdAt'>): Promise<string> => {
    const docRef = await addDoc(collection(db, 'reconciliations'), {
        ...rec,
        createdAt: Date.now(),
    });
    return docRef.id;
};

export const updateReconciliation = async (id: string, updates: Partial<Reconciliation>): Promise<void> => {
    await setDoc(doc(db, 'reconciliations', id), updates, { merge: true });
};

export const subscribeToReconciliations = (branchId: string, callback: (recs: Reconciliation[]) => void) => {
    const q = query(collection(db, 'reconciliations'), where('branchId', '==', branchId));
    return onSnapshot(q, (snapshot) => {
        const recs = snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as Reconciliation));
        recs.sort((a, b) => b.createdAt - a.createdAt);
        callback(recs);
    });
};

// --- Bus Safe Transactions ---
export const subscribeToBusSafeTransactions = (branchId: string | undefined, callback: (transactions: SafeTransaction[]) => void) =>
    subscribeToSafeCollection('bus_safe_transactions', branchId, callback);

export const addBusSafeTransaction = (tx: Omit<SafeTransaction, 'id' | 'createdAt'>): Promise<SafeTransaction> =>
    addSafeCollectionTx('bus_safe_transactions', tx);

export const deleteBusSafeTransaction = async (id: string): Promise<void> => {
    await deleteDoc(doc(db, 'bus_safe_transactions', id));
};

export const updateBusSafeTransaction = async (id: string, updates: Partial<SafeTransaction>): Promise<void> => {
    await setDoc(doc(db, 'bus_safe_transactions', id), updates, { merge: true });
};

// --- Company Pricing Catalog & Matrix ---
const PRICING_COMPANIES_COLLECTION = 'pricing_companies';
const PRICE_PRODUCTS_COLLECTION = 'price_products';
const COMPANY_PRICES_COLLECTION = 'company_prices';
const PRICE_AUDIT_LOGS_COLLECTION = 'price_audit_logs';
const PRICING_CATALOG_CACHE_COLLECTION = 'pricing_catalog_cache';
const PRICING_CATALOG_CACHE_DOC = 'current';

export interface PricingCatalogCachePayload {
    companies: PricingCompany[];
    products: PriceProduct[];
    prices: CompanyProductPrice[];
    updatedAt: number;
}

export const rebuildPricingCatalogCache = async (): Promise<PricingCatalogCachePayload | null> => {
    try {
        const [coSnap, prSnap, priceSnap] = await Promise.all([
            getDocs(collection(db, PRICING_COMPANIES_COLLECTION)),
            getDocs(collection(db, PRICE_PRODUCTS_COLLECTION)),
            getDocs(collection(db, COMPANY_PRICES_COLLECTION)),
        ]);
        const companies = coSnap.docs.map((d) => ({ id: d.id, ...d.data() } as PricingCompany));
        companies.sort((a, b) => a.name.localeCompare(b.name, 'ar'));
        const products = prSnap.docs.map((d) => ({ id: d.id, ...d.data() } as PriceProduct));
        products.sort((a, b) => a.name.localeCompare(b.name, 'ar'));
        const prices = priceSnap.docs.map((d) => ({ id: d.id, ...d.data() } as CompanyProductPrice));
        prices.sort((a, b) => b.updatedAt - a.updatedAt);

        const payload: PricingCatalogCachePayload = {
            companies,
            products,
            prices,
            updatedAt: Date.now(),
        };
        if (JSON.stringify(payload).length < 850_000) {
            await setDoc(doc(db, PRICING_CATALOG_CACHE_COLLECTION, PRICING_CATALOG_CACHE_DOC), payload);
        }
        return payload;
    } catch {
        return null;
    }
};

export const subscribeToPricingCatalogCache = (
    callback: (catalog: PricingCatalogCachePayload | null) => void,
    onError?: (err: unknown) => void
) => {
    return onSnapshot(
        doc(db, PRICING_CATALOG_CACHE_COLLECTION, PRICING_CATALOG_CACHE_DOC),
        (snap) => {
            if (!snap.exists()) {
                callback(null);
                return;
            }
            const data = snap.data() as Partial<PricingCatalogCachePayload>;
            callback({
                companies: Array.isArray(data.companies) ? data.companies : [],
                products: Array.isArray(data.products) ? data.products : [],
                prices: Array.isArray(data.prices) ? data.prices : [],
                updatedAt: typeof data.updatedAt === 'number' ? data.updatedAt : Date.now(),
            });
        },
        onError
    );
};

export const subscribeToPricingCompanies = (
    callback: (companies: PricingCompany[]) => void,
    onError?: (err: unknown) => void
) => {
    return onSnapshot(
        collection(db, PRICING_COMPANIES_COLLECTION),
        (snapshot) => {
            const list = snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as PricingCompany));
            list.sort((a, b) => a.name.localeCompare(b.name, 'ar'));
            callback(list);
        },
        onError
    );
};

export const subscribeToPriceProducts = (
    callback: (products: PriceProduct[]) => void,
    onError?: (err: unknown) => void
) => {
    return onSnapshot(
        collection(db, PRICE_PRODUCTS_COLLECTION),
        (snapshot) => {
            const list = snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as PriceProduct));
            list.sort((a, b) => a.name.localeCompare(b.name, 'ar'));
            callback(list);
        },
        onError
    );
};

export const subscribeToCompanyPrices = (
    callback: (prices: CompanyProductPrice[]) => void,
    onError?: (err: unknown) => void
) => {
    return onSnapshot(
        collection(db, COMPANY_PRICES_COLLECTION),
        (snapshot) => {
            const list = snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as CompanyProductPrice));
            list.sort((a, b) => b.updatedAt - a.updatedAt);
            callback(list);
        },
        onError
    );
};

export const addPricingCompany = async (name: string, notes?: string): Promise<PricingCompany> => {
    const cleanName = name.trim();
    const id = generateSecureId('PCO-', 10);
    const payload = stripUndefined({ id, name: cleanName, notes: notes?.trim(), createdAt: Date.now() }) as PricingCompany;
    await setDoc(doc(db, PRICING_COMPANIES_COLLECTION, id), payload);
    void rebuildPricingCatalogCache();
    return payload;
};

export const deletePricingCompany = async (companyId: string): Promise<void> => {
    const snap = await getDocs(query(collection(db, COMPANY_PRICES_COLLECTION), where('companyId', '==', companyId)));
    const batch = writeBatch(db);
    batch.delete(doc(db, PRICING_COMPANIES_COLLECTION, companyId));
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
    void rebuildPricingCatalogCache();
};

export const addPriceProduct = async (name: string, category: string, sku?: string): Promise<PriceProduct> => {
    const id = generateSecureId('PRD-', 10);
    const payload = stripUndefined({
        id,
        name: name.trim(),
        category: category.trim() || 'خدمات',
        sku: sku?.trim(),
        createdAt: Date.now(),
    }) as PriceProduct;
    await setDoc(doc(db, PRICE_PRODUCTS_COLLECTION, id), payload);
    void rebuildPricingCatalogCache();
    return payload;
};

export const deletePriceProduct = async (productId: string): Promise<void> => {
    const snap = await getDocs(query(collection(db, COMPANY_PRICES_COLLECTION), where('productId', '==', productId)));
    const batch = writeBatch(db);
    batch.delete(doc(db, PRICE_PRODUCTS_COLLECTION, productId));
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
    void rebuildPricingCatalogCache();
};

export const subscribeToPriceAuditLogs = (
    callback: (logs: PriceAuditLog[]) => void,
    maxItems = 25,
    onError?: (err: unknown) => void
) => {
    const q = query(collection(db, PRICE_AUDIT_LOGS_COLLECTION), orderBy('createdAt', 'desc'), limit(maxItems));
    return onSnapshot(
        q,
        (snapshot) => {
            const list = snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as PriceAuditLog));
            callback(list);
        },
        onError
    );
};

export const addPriceAuditLog = async (
    entry: Omit<PriceAuditLog, 'id' | 'createdAt'>
): Promise<PriceAuditLog> => {
    const id = generateSecureId('PAL-', 12);
    const payload = stripUndefined({
        ...entry,
        id,
        createdAt: Date.now(),
    }) as PriceAuditLog;
    try {
        await setDoc(doc(db, PRICE_AUDIT_LOGS_COLLECTION, id), payload);
    } catch {
        // Silently ignore if client rules are not yet published; backend AI routes also log server-side
    }
    return payload;
};

export const undoPriceAuditLog = async (logEntry: PriceAuditLog): Promise<void> => {
    if (logEntry.revertedAt) {
        throw new Error('تم التراجع عن هذا التعديل مسبقاً');
    }

    const targetId = logEntry.priceId || logEntry.previousSnapshot?.id || logEntry.newSnapshot?.id;
    if (!targetId) {
        throw new Error('لا توجد بيانات كافية للتراجع عن هذا التعديل');
    }

    const now = Date.now();
    const batch = writeBatch(db);

    if (logEntry.previousSnapshot) {
        const restored = stripUndefined({
            ...logEntry.previousSnapshot,
            id: targetId,
            updatedAt: now,
        }) as CompanyProductPrice;
        batch.set(doc(db, COMPANY_PRICES_COLLECTION, targetId), restored);
    } else if (logEntry.newSnapshot) {
        batch.delete(doc(db, COMPANY_PRICES_COLLECTION, targetId));
    }

    batch.set(doc(db, PRICE_AUDIT_LOGS_COLLECTION, logEntry.id), { revertedAt: now }, { merge: true });

    const undoLogId = generateSecureId('PAL-', 12);
    const undoLog = stripUndefined({
        id: undoLogId,
        action: 'undo',
        source: 'manual',
        companyName: logEntry.companyName,
        productName: logEntry.productName,
        category: logEntry.category,
        tierLabel: logEntry.tierLabel,
        priceId: targetId,
        previousSnapshot: logEntry.newSnapshot ?? null,
        newSnapshot: logEntry.previousSnapshot ?? null,
        summary: `تراجع عن: ${logEntry.summary}`,
        createdAt: now,
    }) as PriceAuditLog;
    batch.set(doc(db, PRICE_AUDIT_LOGS_COLLECTION, undoLogId), undoLog);

    await batch.commit();
    void rebuildPricingCatalogCache();
};

export const upsertCompanyPrice = async (
    entry: Omit<CompanyProductPrice, 'id' | 'updatedAt'> & { id?: string },
    auditMeta?: { source?: PriceAuditSource; previousSnapshot?: CompanyProductPrice | null }
): Promise<CompanyProductPrice> => {
    const id = entry.id || generateSecureId('CPR-', 12);
    const payload = stripUndefined({
        ...entry,
        id,
        tierLabel: entry.tierLabel.trim() || 'الافتراضي',
        updatedAt: Date.now(),
    }) as CompanyProductPrice;
    await setDoc(doc(db, COMPANY_PRICES_COLLECTION, id), payload, { merge: true });

    if (auditMeta) {
        const prev = auditMeta.previousSnapshot ?? null;
        await addPriceAuditLog({
            action: prev ? 'update' : 'create',
            source: auditMeta.source || 'manual',
            companyName: payload.companyName,
            productName: payload.productName,
            category: payload.category,
            tierLabel: payload.tierLabel,
            priceId: id,
            previousSnapshot: prev,
            newSnapshot: payload,
            summary: prev
                ? `تعديل ${payload.productName} (${payload.companyName}): ${prev.price} ← ${payload.price} ر.س`
                : `إضافة ${payload.productName} (${payload.companyName}): ${payload.price} ر.س`,
        });
    }

    void rebuildPricingCatalogCache();
    return payload;
};

export const deleteCompanyPrice = async (
    priceId: string,
    auditMeta?: { source?: PriceAuditSource; previousSnapshot?: CompanyProductPrice | null }
): Promise<void> => {
    await deleteDoc(doc(db, COMPANY_PRICES_COLLECTION, priceId));
    if (auditMeta?.previousSnapshot) {
        const prev = auditMeta.previousSnapshot;
        await addPriceAuditLog({
            action: 'delete',
            source: auditMeta.source || 'manual',
            companyName: prev.companyName,
            productName: prev.productName,
            category: prev.category,
            tierLabel: prev.tierLabel,
            priceId,
            previousSnapshot: prev,
            newSnapshot: null,
            summary: `حذف ${prev.productName} (${prev.companyName} - ${prev.price} ر.س)`,
        });
    }
    void rebuildPricingCatalogCache();
};

export const bulkImportCompanyPrices = async (
    parsedRows: ParsedExcelPriceRow[],
    existingCompanies: PricingCompany[],
    existingProducts: PriceProduct[],
    existingPrices: CompanyProductPrice[],
    auditSource: PriceAuditSource = 'excel'
): Promise<{ createdCompanies: number; createdProducts: number; upsertedPrices: number }> => {
    const companyMap = new Map<string, PricingCompany>();
    existingCompanies.forEach((c) => companyMap.set(normalizePricingQuery(c.name), c));

    const productMap = new Map<string, PriceProduct>();
    existingProducts.forEach((p) => productMap.set(normalizePricingQuery(p.name), p));

    const priceMap = new Map<string, CompanyProductPrice>();
    existingPrices.forEach((pr) => {
        const key = `${pr.companyId}::${pr.productId}::${normalizePricingQuery(pr.tierLabel || 'الافتراضي')}`;
        priceMap.set(key, pr);
    });

    const ops: Array<{ ref: ReturnType<typeof doc>; data: Record<string, unknown>; merge?: boolean }> = [];
    let createdCompanies = 0;
    let createdProducts = 0;
    let upsertedPrices = 0;
    const now = Date.now();

    for (const row of parsedRows) {
        const coKey = normalizePricingQuery(row.companyName);
        let company = companyMap.get(coKey);
        if (!company) {
            company = { id: generateSecureId('PCO-', 10), name: row.companyName.trim(), createdAt: now };
            companyMap.set(coKey, company);
            ops.push({ ref: doc(db, PRICING_COMPANIES_COLLECTION, company.id), data: { ...company } });
            createdCompanies += 1;
        }

        const prKey = normalizePricingQuery(row.productName);
        let product = productMap.get(prKey);
        if (!product) {
            product = {
                id: generateSecureId('PRD-', 10),
                name: row.productName.trim(),
                category: row.category,
                createdAt: now,
            };
            productMap.set(prKey, product);
            ops.push({ ref: doc(db, PRICE_PRODUCTS_COLLECTION, product.id), data: { ...product } });
            createdProducts += 1;
        }

        const tierLabel = row.tierLabel.trim() || 'الافتراضي';
        const priceKey = `${company.id}::${product.id}::${normalizePricingQuery(tierLabel)}`;
        const existingPrice = priceMap.get(priceKey);
        const priceId = existingPrice?.id || generateSecureId('CPR-', 12);

        const priceDoc = stripUndefined({
            id: priceId,
            companyId: company.id,
            companyName: company.name,
            productId: product.id,
            productName: product.name,
            category: row.category,
            tierLabel,
            price: row.price,
            includesVat: row.includesVat,
            notes: row.notes,
            updatedAt: now,
        }) as CompanyProductPrice;

        priceMap.set(priceKey, priceDoc);
        ops.push({ ref: doc(db, COMPANY_PRICES_COLLECTION, priceId), data: { ...priceDoc }, merge: true });
        upsertedPrices += 1;

        if (ops.length < 360) {
            const logId = generateSecureId('PAL-', 12);
            const logPayload = stripUndefined({
                id: logId,
                action: existingPrice ? 'update' : 'create',
                source: auditSource,
                companyName: company.name,
                productName: product.name,
                category: row.category,
                tierLabel,
                priceId,
                previousSnapshot: existingPrice ?? null,
                newSnapshot: priceDoc,
                summary: existingPrice
                    ? `استيراد وتعديل ${product.name} (${company.name}): ${existingPrice.price} ← ${priceDoc.price} ر.س`
                    : `استيراد ${product.name} (${company.name}): ${priceDoc.price} ر.س`,
                createdAt: now,
            }) as PriceAuditLog;
            ops.push({ ref: doc(db, PRICE_AUDIT_LOGS_COLLECTION, logId), data: { ...logPayload } });
        }
    }

    const CHUNK = 400;
    for (let i = 0; i < ops.length; i += CHUNK) {
        const batch = writeBatch(db);
        const slice = ops.slice(i, i + CHUNK);
        for (const op of slice) {
            if (op.merge) {
                batch.set(op.ref, op.data, { merge: true });
            } else {
                batch.set(op.ref, op.data);
            }
        }
        await batch.commit();
    }

    await rebuildPricingCatalogCache();
    return { createdCompanies, createdProducts, upsertedPrices };
};

// ==================== ADMIN STAFF & PERMISSIONS (RBAC) ==================== //

const staffListSubscribers = new Set<(list: StaffAccount[]) => void>();

export const loginStaffAccount = async (
    username: string,
    password: string
): Promise<{ id: string; name: string; permissions: AdminPermission[] } | null> => {
    try {
        const result = await portalLogin('staff', username, password);
        if (!result) return null;
        return {
            id: result.id,
            name: result.name,
            permissions: result.permissions || [],
        };
    } catch (e) {
        console.error('Error logging in staff account:', e);
        return null;
    }
};

export const fetchStaffAccounts = async (): Promise<StaffAccount[]> => {
    const res = await adminManageUser<{ staffList?: StaffAccount[] }>({ action: 'listStaff' });
    return Array.isArray(res.staffList) ? res.staffList : [];
};

async function refreshStaffSubscribers(): Promise<void> {
    try {
        const list = await fetchStaffAccounts();
        staffListSubscribers.forEach((cb) => cb(list));
    } catch (error) {
        console.error('Error refreshing staff subscribers:', error);
    }
}

export const subscribeToStaffAccounts = (callback: (staffList: StaffAccount[]) => void) => {
    staffListSubscribers.add(callback);
    fetchStaffAccounts()
        .then((list) => callback(list))
        .catch((error) => {
            console.error('Error fetching staff accounts:', error);
            callback([]);
        });

    return () => {
        staffListSubscribers.delete(callback);
    };
};

export const addStaffAccount = async (
    staff: Omit<StaffAccount, 'id' | 'createdAt' | 'updatedAt'>
): Promise<StaffAccount> => {
    const cleanUsername = staff.username.trim();
    if (!cleanUsername) {
        throw new Error('يرجى إدخال اسم المستخدم للموظف');
    }
    if (!staff.password || staff.password.length < 6) {
        throw new Error('كلمة مرور الموظف يجب أن تكون 6 أحرف أو أرقام على الأقل');
    }

    const res = await adminManageUser<{ staff: StaffAccount }>({
        action: 'createStaff',
        staff: {
            ...staff,
            name: staff.name.trim(),
            username: cleanUsername,
        },
    });
    await refreshStaffSubscribers();
    return res.staff;
};

export const updateStaffAccount = async (staff: StaffAccount): Promise<void> => {
    await adminManageUser({
        action: 'updateStaff',
        staff,
    });
    await refreshStaffSubscribers();
};

export const resetStaffPassword = async (staff: StaffAccount, newPassword: string): Promise<void> => {
    if (!newPassword || newPassword.length < 6) {
        throw new Error('كلمة المرور يجب أن تكون 6 أحرف أو أرقام على الأقل');
    }
    await adminManageUser({
        action: 'updateStaff',
        staff,
        password: newPassword,
    });
    await refreshStaffSubscribers();
};

export const deleteStaffAccount = async (staff: StaffAccount): Promise<void> => {
    await adminManageUser({
        action: 'deleteStaff',
        id: staff.id,
        uid: staff.authUid,
        staff,
    });
    await refreshStaffSubscribers();
};
