export type BranchCategory = string;
export type BranchStatus = 'مفتوح' | 'مغلق' | 'تحت الصيانة';
export type CongestionLevel = 'متاح' | 'متوسط' | 'مزدحم';

export interface WorkingHours {
    start: string; // e.g., "08:00"
    end: string;   // e.g., "22:00"
    is24Hours?: boolean;
}

export interface Branch {
    id: string;
    name: string;
    latitude: number;
    longitude: number;
    categories: BranchCategory[];
    status: BranchStatus;
    workingHours: WorkingHours;
    address: string;
    city?: string;
    phone: string;
    mapUrl?: string; // Original Google Maps link or source
    imageUrl?: string; // Photo of the branch
    maxCapacity?: number;
    actualLoad?: number;
    managerName?: string;
    username?: string;
    password?: string;
    email?: string; // Auto-generated for Firebase Auth
    authUid?: string;
}

export interface NavigationIntent {
    id: string;
    branchId: string;
    createdAt: number; // ms timestamp
    etaMinutes: number;
    expiresAt: number; // ms timestamp (createdAt + (etaMinutes + 10) * 60000)
}

export interface Category {
    id: string;
    name: string;
    imageUrl?: string;
}

export interface ServiceRequest {
    id: string; // Request ID (e.g. RQ-1002 or random string)
    companyId: string;
    companyName: string;
    plateNumber: string;
    serviceDescription: string;
    status: 'active' | 'completed' | 'transferred' | 'rejected' | 'partial';
    createdAt: number;
    completedAt?: number;
    branchId?: string;
    branchName?: string;
    targetBranchIds: string[]; // Specific branch IDs, or ['all']
    rejectionReason?: string;
    remainingServices?: string;
    rating?: number;
    ratingComment?: string;
    ratedAt?: number;
    companyHiddenBranchIds?: string[];
}

export interface CompanyAccount {
    id: string;
    name: string;
    phone?: string;
    managerName?: string;
    createdAt: number;
    username?: string;
    password?: string;
    email?: string; // Auto-generated for Firebase Auth
    authUid?: string;
    hiddenBranchIds?: string[];
}

export interface OperatingCompany {
    id: string;
    name: string;
    logo?: string;
    branchIds: string[];
    createdAt: number;
}

export type WorkerServiceType = 'غسيل' | 'تغيير زيت' | 'بنشر' | 'ميكانيكا' | 'كهرباء' | 'تلميع' | 'أخرى';

export interface Worker {
    id: string;
    name: string;
    branchId: string;
    username: string;
    password?: string;
    email?: string;
    authUid?: string;
    isActive: boolean;
    role?: 'worker' | 'supervisor';
    canManageSafe?: boolean;
    canEditSafe?: boolean;
    canManageBusSafe?: boolean;
    createdAt: number;
}

export interface EditRequest {
    requestedAt: number;
    price?: number;
    paymentMethod?: 'cash' | 'network' | 'credit';
    hasInvoice?: boolean;
    tipAmount?: number;
    expenseAmount?: number;
    expenseReason?: string;
    status: 'pending' | 'approved' | 'rejected';
}

export interface WorkerOperation {
    id: string;
    workerId: string;
    workerName: string;
    branchId: string;
    serviceType: WorkerServiceType | string;
    price: number;
    paymentMethod?: 'cash' | 'network' | 'credit';
    hasInvoice: boolean;
    tipAmount: number;
    expenseAmount: number;
    expenseReason?: string;
    createdAt: number;
    pendingEditRequest?: EditRequest;
    paidAmount?: number;
    addedByAdmin?: boolean;
    isCashLoan?: boolean;
}

export interface SafeTransaction {
    id: string;
    branchId: string;
    type: 'income' | 'expense';
    amount: number;
    description: string;
    addedBy: 'admin' | 'supervisor';
    createdAt: number;
}

export type PriceCategory = 'زيوت' | 'كفرات' | 'خدمات';

export interface PricingCompany {
    id: string;
    name: string;
    notes?: string;
    createdAt: number;
}

export interface PriceProduct {
    id: string;
    name: string;
    category: PriceCategory | string;
    sku?: string;
    createdAt: number;
}

export interface CompanyProductPrice {
    id: string;
    companyId: string;
    companyName: string;
    productId: string;
    productName: string;
    category: PriceCategory | string;
    tierLabel: string;
    price: number;
    includesVat: boolean;
    notes?: string;
    updatedAt: number;
}

export type PriceAuditAction = 'create' | 'update' | 'delete' | 'bulk_import' | 'undo';
export type PriceAuditSource = 'ai_chat' | 'ai_live' | 'vision' | 'manual' | 'excel';

export interface PriceAuditLog {
    id: string;
    action: PriceAuditAction;
    source: PriceAuditSource;
    companyName: string;
    productName: string;
    category?: string;
    tierLabel?: string;
    priceId?: string;
    previousSnapshot?: CompanyProductPrice | null;
    newSnapshot?: CompanyProductPrice | null;
    summary: string;
    createdAt: number;
    revertedAt?: number;
}

export type AdminTabId =
    | 'branches'
    | 'companies-op'
    | 'categories'
    | 'companies'
    | 'company_prices'
    | 'requests'
    | 'analytics'
    | 'staff'
    | 'settings'
    | 'workers'
    | 'expenses'
    | 'debts'
    | 'safes'
    | 'bus_safes';

export type AdminPermission =
    | '*'
    | 'branches'
    | 'companies-op'
    | 'categories'
    | 'companies'
    | 'requests'
    | 'company_prices_read'
    | 'company_prices_write'
    | 'workers'
    | 'safes'
    | 'bus_safes'
    | 'expenses'
    | 'debts'
    | 'analytics'
    | 'settings';

export interface StaffAccount {
    id: string;
    name: string;
    username: string;
    password?: string;
    email?: string;
    authUid?: string;
    permissions: AdminPermission[];
    isActive: boolean;
    notes?: string;
    createdAt: number;
    updatedAt?: number;
}
