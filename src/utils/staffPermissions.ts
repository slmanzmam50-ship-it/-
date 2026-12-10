import type { AdminPermission, AdminTabId } from '../types';

export interface StaffPermissionOption {
    id: AdminPermission;
    label: string;
    description: string;
    group: 'القيادة' | 'العمليات والأسعار' | 'المالية' | 'الإدارة والنظام';
}

export interface StaffRolePreset {
    id: string;
    label: string;
    description: string;
    permissions: AdminPermission[];
}

export interface ResolvedStaffSession {
    isAdminAuth: boolean;
    isSuperAdmin: boolean;
    isStaff: boolean;
    staffId: string | null;
    permissions: AdminPermission[];
}

export const ALL_ADMIN_PERMISSION_IDS: readonly AdminPermission[] = [
    '*',
    'branches',
    'companies-op',
    'categories',
    'companies',
    'requests',
    'company_prices_read',
    'company_prices_write',
    'workers',
    'safes',
    'bus_safes',
    'expenses',
    'debts',
    'analytics',
    'settings',
];

export const STAFF_PERMISSION_OPTIONS: StaffPermissionOption[] = [
    {
        id: '*',
        label: 'مدير كامل (كافة الصلاحيات)',
        description: 'وصول كامل لجميع الأقسام بما فيها إضافة وتعديل وحذف الموظفين والإعدادات',
        group: 'القيادة',
    },
    {
        id: 'company_prices_read',
        label: 'أسعار الشركات AI (عرض فقط للفواتير)',
        description: 'الاستعلام عن الأسعار والبحث الصوتي/النصي بدون تعديل أو حذف',
        group: 'العمليات والأسعار',
    },
    {
        id: 'company_prices_write',
        label: 'أسعار الشركات AI (إدارة وتعديل)',
        description: 'إضافة وتعديل وحذف أسعار الشركات واستيراد الإكسل وصور الفواتير',
        group: 'العمليات والأسعار',
    },
    {
        id: 'requests',
        label: 'سجل الطلبات',
        description: 'إنشاء ومتابعة وتعديل طلبات الصيانة اليومية',
        group: 'العمليات والأسعار',
    },
    {
        id: 'analytics',
        label: 'مؤشرات الذروة والأداء',
        description: 'عرض إحصائيات الفروع وساعات الذروة والأداء',
        group: 'العمليات والأسعار',
    },
    {
        id: 'branches',
        label: 'الفروع',
        description: 'إضافة وتعديل الفروع وحسابات دخول الفروع',
        group: 'الإدارة والنظام',
    },
    {
        id: 'companies-op',
        label: 'الشركات التشغيلية',
        description: 'إدارة الشركات التشغيلية وربط الفروع بها وتقاريرها',
        group: 'الإدارة والنظام',
    },
    {
        id: 'companies',
        label: 'الشركات المتعاقدة (B2B)',
        description: 'إدارة حسابات شركات العملاء ومراقبة فواتيرها',
        group: 'الإدارة والنظام',
    },
    {
        id: 'categories',
        label: 'الأقسام والتصنيفات',
        description: 'إضافة وتعديل أقسام الخدمات الظاهرة بالخريطة',
        group: 'الإدارة والنظام',
    },
    {
        id: 'workers',
        label: 'العمال والمشرفين',
        description: 'إدارة حسابات العمال وتفعيلهم وتعديل صلاحياتهم',
        group: 'الإدارة والنظام',
    },
    {
        id: 'safes',
        label: 'صناديق الفروع',
        description: 'متابعة الوارد والمصروف داخل صناديق الفروع',
        group: 'المالية',
    },
    {
        id: 'bus_safes',
        label: 'صندوق الباص',
        description: 'إدارة ومراجعة حركات صندوق الباص',
        group: 'المالية',
    },
    {
        id: 'expenses',
        label: 'سجل الخرج والمصروفات',
        description: 'استعراض ومراجعة خرج العمليات اليومية',
        group: 'المالية',
    },
    {
        id: 'debts',
        label: 'ديون العمال والعهد',
        description: 'متابعة مديونيات العمال والسلف المالية',
        group: 'المالية',
    },
    {
        id: 'settings',
        label: 'الإعدادات وصيانة البيانات',
        description: 'الوصول لأدوات التصدير والنسخ الاحتياطي وتصفية البيانات',
        group: 'الإدارة والنظام',
    },
];

export const STAFF_ROLE_PRESETS: StaffRolePreset[] = [
    {
        id: 'super_admin',
        label: 'مدير كامل',
        description: 'كل الصلاحيات',
        permissions: ['*'],
    },
    {
        id: 'prices_viewer',
        label: 'أسعار فقط (قراءة)',
        description: 'عرض الأسعار والذكاء الاصطناعي للفواتير',
        permissions: ['company_prices_read'],
    },
    {
        id: 'prices_editor',
        label: 'مسؤول أسعار (تعديل)',
        description: 'إضافة وتعديل الأسعار كاملة',
        permissions: ['company_prices_write'],
    },
    {
        id: 'branches_only',
        label: 'فروع فقط',
        description: 'إدارة الفروع فقط',
        permissions: ['branches'],
    },
    {
        id: 'branches_and_prices',
        label: 'فروع + أسعار',
        description: 'إدارة الفروع مع تعديل الأسعار',
        permissions: ['branches', 'company_prices_write'],
    },
    {
        id: 'op_companies_only',
        label: 'شركات تشغيلية فقط',
        description: 'إدارة الشركات التشغيلية والفروع التابعة',
        permissions: ['companies-op'],
    },
    {
        id: 'operations_manager',
        label: 'تشغيل وطلبات',
        description: 'الطلبات والفروع والشركات والعمال',
        permissions: ['requests', 'branches', 'companies', 'companies-op', 'workers'],
    },
];

export function sanitizePermissions(raw: unknown): AdminPermission[] {
    if (!Array.isArray(raw)) return [];
    const validSet = new Set<string>(ALL_ADMIN_PERMISSION_IDS);
    const cleaned: AdminPermission[] = [];
    for (const item of raw) {
        if (typeof item === 'string' && validSet.has(item) && !cleaned.includes(item as AdminPermission)) {
            cleaned.push(item as AdminPermission);
        }
    }
    return cleaned;
}

export function resolveStaffSession(claims: Record<string, unknown> | null | undefined): ResolvedStaffSession {
    if (!claims || claims.role !== 'admin') {
        return {
            isAdminAuth: false,
            isSuperAdmin: false,
            isStaff: false,
            staffId: null,
            permissions: [],
        };
    }

    const isStaff = claims.isStaff === true;
    const permissions = sanitizePermissions(claims.perms);
    const isSuperAdmin = !isStaff || permissions.includes('*');

    return {
        isAdminAuth: true,
        isSuperAdmin,
        isStaff,
        staffId: typeof claims.staffId === 'string' ? claims.staffId : null,
        permissions: isSuperAdmin ? ['*'] : permissions,
    };
}

export function canReadCompanyPrices(session: ResolvedStaffSession): boolean {
    if (!session.isAdminAuth) return false;
    if (session.isSuperAdmin) return true;
    return session.permissions.includes('company_prices_read') || session.permissions.includes('company_prices_write');
}

export function canWriteCompanyPrices(session: ResolvedStaffSession): boolean {
    if (!session.isAdminAuth) return false;
    if (session.isSuperAdmin) return true;
    return session.permissions.includes('company_prices_write');
}

export function canAccessAdminTab(session: ResolvedStaffSession, tabId: AdminTabId): boolean {
    if (!session.isAdminAuth) return false;
    if (tabId === 'staff') return session.isSuperAdmin;
    if (session.isSuperAdmin) return true;
    if (tabId === 'company_prices') return canReadCompanyPrices(session);
    return session.permissions.includes(tabId);
}

export function getFirstAllowedTab(session: ResolvedStaffSession, orderedTabIds: readonly AdminTabId[]): AdminTabId {
    for (const tabId of orderedTabIds) {
        if (canAccessAdminTab(session, tabId)) {
            return tabId;
        }
    }
    return 'branches';
}

export function getPermissionLabel(perm: AdminPermission): string {
    return STAFF_PERMISSION_OPTIONS.find((opt) => opt.id === perm)?.label || perm;
}
