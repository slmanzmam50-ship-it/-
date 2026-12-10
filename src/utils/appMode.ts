export type AppMode = 'admin' | 'company' | 'branch' | 'public';

/** Detects the portal mode from the subdomain or fallback `?appMode=` query parameter. */
export function detectAppMode(hostname: string = window.location.hostname, search: string = window.location.search): AppMode {
    if (hostname.startsWith('admin.') || hostname.includes('admin')) {
        return 'admin';
    }
    if (hostname.startsWith('b2b.') || hostname.startsWith('company.') || hostname.includes('company') || hostname.includes('b2b')) {
        return 'company';
    }
    if (hostname.startsWith('branch.') || hostname.startsWith('workshop.') || hostname.includes('branch') || hostname.includes('workshop')) {
        return 'branch';
    }
    const modeParam = new URLSearchParams(search).get('appMode');
    if (modeParam === 'admin' || modeParam === 'company' || modeParam === 'branch') {
        return modeParam;
    }
    return 'public';
}
