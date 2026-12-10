import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate, useOutletContext } from 'react-router-dom';
import { collection, getCountFromServer } from 'firebase/firestore';
import { db } from '../services/firebase';
import { 
    addBranch, 
    updateBranch, 
    deleteBranch, 
    addCategory, 
    updateCategory, 
    deleteCategory, 
    subscribeToBranches, 
    subscribeToCategories,
    uploadImage,
    subscribeToCompanies,
    addCompany,
    deleteCompany,
    updateCompany,
    subscribeToServiceRequests,
    addServiceRequest,
    clearServiceRequestRatings,
    deleteServiceRequestsByIds,
    addBranchToOperatingCompany,
    subscribeToOperatingCompanies,
    fetchOldServiceRequests,
    fetchRatedServiceRequests
} from '../services/storage';
import { escapeHtml, getServiceRequestStatusInfo } from '../utils/operationsMath';
import { formatWorkingHoursLabel } from '../utils/workingHours';
import { resolveBranchCity } from '../utils/saudiCities';
import {
    canAccessAdminTab,
    canWriteCompanyPrices,
    getFirstAllowedTab,
    type ResolvedStaffSession,
} from '../utils/staffPermissions';
import { useBackTrap } from '../hooks/useBackTrap';
import { useRequestStatusAlerts } from '../hooks/useRequestStatusAlerts';
import type { AdminTabId, Branch, Category, CompanyAccount, OperatingCompany, ServiceRequest } from '../types';
import BranchForm from '../components/BranchForm';
import OperatingCompaniesView from '../components/OperatingCompaniesView';
import WorkersView from '../components/WorkersView';
import ExpensesReportView from '../components/ExpensesReportView';
import WorkersDebtsView from '../components/WorkersDebtsView';
import ExportPreviewModal from '../components/ExportPreviewModal';
import type { ColumnDef } from '../components/ExportPreviewModal';
import SafeView from '../components/SafeView';
import BusSafeView from '../components/BusSafeView';
import BranchPerformanceAnalytics from '../components/BranchPerformanceAnalytics';
import CompanyPricesView from '../components/CompanyPricesView';
import StaffAccountsView from '../components/StaffAccountsView';
import { Plus, Edit2, Trash2, Loader2, Search, Check, X as CloseIcon, AlertCircle, FileDown, Layers, Database, Image as ImageIcon, FileText, Car, Wrench, MapPin, Globe, Flame, Settings, PlusCircle, ChevronDown, ChevronUp, Building2, Users, Wallet, Bus, BarChart2, Bell, BellOff, Tag, LayoutGrid, PanelRightClose, PanelRightOpen, Copy, ExternalLink, ShieldCheck, List, Sliders } from 'lucide-react';
import toast from 'react-hot-toast';
import firestoreRulesRaw from '../../firestore.rules?raw';

interface AdminNavItem {
    id: AdminTabId;
    label: string;
    shortLabel?: string;
    icon: React.ComponentType<{ size?: number; color?: string }>;
    accent?: 'gradient' | 'orange';
}

interface AdminNavGroup {
    title: string;
    items: AdminNavItem[];
}

const ADMIN_NAV_GROUPS: AdminNavGroup[] = [
    {
        title: 'العمليات والذكاء',
        items: [
            { id: 'requests', label: 'سجل الطلبات', shortLabel: 'الطلبات', icon: FileText },
            { id: 'company_prices', label: 'أسعار الشركات AI', shortLabel: 'أسعار AI', icon: Tag, accent: 'gradient' },
            { id: 'analytics', label: 'مؤشرات الذروة والأداء', shortLabel: 'المؤشرات', icon: BarChart2 },
        ],
    },
    {
        title: 'المالية والصناديق',
        items: [
            { id: 'safes', label: 'صناديق الفروع', shortLabel: 'الصناديق', icon: Wallet },
            { id: 'bus_safes', label: 'صندوق الباص', shortLabel: 'الباص', icon: Bus, accent: 'orange' },
            { id: 'expenses', label: 'سجل الخرج', shortLabel: 'الخرج', icon: AlertCircle },
            { id: 'debts', label: 'ديون العمال', shortLabel: 'الديون', icon: Database },
        ],
    },
    {
        title: 'الإدارة والشركات',
        items: [
            { id: 'branches', label: 'الفروع', shortLabel: 'الفروع', icon: MapPin },
            { id: 'companies', label: 'الشركات (طلبات)', shortLabel: 'الشركات', icon: Building2 },
            { id: 'companies-op', label: 'الشركات التشغيلية', shortLabel: 'التشغيلية', icon: Building2 },
            { id: 'categories', label: 'الأقسام', shortLabel: 'الأقسام', icon: Layers },
            { id: 'workers', label: 'العمال', shortLabel: 'العمال', icon: Users },
        ],
    },
    {
        title: 'النظام',
        items: [
            { id: 'staff', label: 'الموظفون والصلاحيات', shortLabel: 'الصلاحيات', icon: ShieldCheck, accent: 'gradient' },
            { id: 'settings', label: 'الإعدادات', shortLabel: 'الإعدادات', icon: Settings },
        ],
    },
];

const MOBILE_BOTTOM_TAB_IDS: AdminTabId[] = ['branches', 'companies-op', 'company_prices', 'requests'];


const AdminDashboard: React.FC = () => {
    const navigate = useNavigate();
    const outletStaffSession = useOutletContext<ResolvedStaffSession | undefined>();
    const staffSession: ResolvedStaffSession = useMemo(
        () =>
            outletStaffSession || {
                isAdminAuth: true,
                isSuperAdmin: true,
                isStaff: false,
                staffId: null,
                permissions: ['*'],
            },
        [outletStaffSession]
    );

    const visibleNavGroups = useMemo(
        () =>
            ADMIN_NAV_GROUPS.map((group) => ({
                ...group,
                items: group.items.filter((item) => canAccessAdminTab(staffSession, item.id)),
            })).filter((group) => group.items.length > 0),
        [staffSession]
    );

    const allowedNavItems = useMemo(() => visibleNavGroups.flatMap((g) => g.items), [visibleNavGroups]);
    const defaultTab = useMemo(
        () => getFirstAllowedTab(staffSession, ['branches', ...allowedNavItems.map((i) => i.id)]),
        [staffSession, allowedNavItems]
    );

    const [branches, setBranches] = useState<Branch[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [searchTerm, setSearchTerm] = useState('');
    const [filterCity, setFilterCity] = useState('all');
    const [isFormOpen, setIsFormOpen] = useState(false);
    const [editingBranch, setEditingBranch] = useState<Branch | undefined>(undefined);
    const [categories, setCategories] = useState<Category[]>([]);
    const [newCategoryName, setNewCategoryName] = useState('');
    const [isAddingCategory, setIsAddingCategory] = useState(false);
    const [activeTab, setActiveTab] = useState<AdminTabId>(() => defaultTab);
    const [sidebarCollapsed, setSidebarCollapsed] = useState(() => localStorage.getItem('admin_sidebar_collapsed') === 'true');
    const [adminViewMode, setAdminViewMode] = useState<'table' | 'cards'>(() => {
        const saved = localStorage.getItem('admin_list_view_mode');
        if (saved === 'table' || saved === 'cards') return saved;
        return typeof window !== 'undefined' && window.innerWidth <= 768 ? 'cards' : 'table';
    });
    const [groupBranchesByCity, setGroupBranchesByCity] = useState(() => localStorage.getItem('admin_group_branches_by_city') === 'true');
    const [collapsedCities, setCollapsedCities] = useState<Record<string, boolean>>({});
    const [customBottomTabIds, setCustomBottomTabIds] = useState<AdminTabId[]>(() => {
        try {
            const raw = localStorage.getItem('admin_bottom_tabs_v1');
            if (raw) {
                const parsed = JSON.parse(raw);
                if (Array.isArray(parsed) && parsed.length > 0) return parsed as AdminTabId[];
            }
        } catch {
            // ignore storage errors
        }
        return MOBILE_BOTTOM_TAB_IDS;
    });
    const [isCustomizingBottomBar, setIsCustomizingBottomBar] = useState(false);
    const [isQuickSearchOpen, setIsQuickSearchOpen] = useState(false);
    const [quickSearchQuery, setQuickSearchQuery] = useState('');
    const [operatingCompanies, setOperatingCompanies] = useState<OperatingCompany[]>([]);
    const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
    const [editingCategoryId, setEditingCategoryId] = useState<string | null>(null);
    const [categoryEditName, setCategoryEditName] = useState('');
    const [newCategoryImageUrl, setNewCategoryImageUrl] = useState('');
    const [newCategoryFile, setNewCategoryFile] = useState<File | null>(null);
    const [categoryEditImageUrl, setCategoryEditImageUrl] = useState('');
    const [categoryEditFile, setCategoryEditFile] = useState<File | null>(null);
    const [lang, setLang] = useState<'ar' | 'en'>(() => (localStorage.getItem('lang') as 'ar' | 'en') || 'ar');

    // Settings tab states for data deletion and MS Word exports
    const [ratingsDownloaded, setRatingsDownloaded] = useState(false);
    const [requestsDownloaded, setRequestsDownloaded] = useState(false);
    const [isClearingRatings, setIsClearingRatings] = useState(false);
    const [isClearingRequests, setIsClearingRequests] = useState(false);
    const [isExportBranchesModalOpen, setIsExportBranchesModalOpen] = useState(false);
    const [isExportRequestsModalOpen, setIsExportRequestsModalOpen] = useState(false);
    const [opsCount, setOpsCount] = useState<number | null>(null);
    const [oldRequestsCount, setOldRequestsCount] = useState<number>(0);
    const [showRulesPreview, setShowRulesPreview] = useState(false);

    // New corporate/request states
    const [companies, setCompanies] = useState<CompanyAccount[]>([]);
    const [newCompanyName, setNewCompanyName] = useState('');
    const [newCompanyPhone, setNewCompanyPhone] = useState('');
    const [newCompanyManager, setNewCompanyManager] = useState('');
    const [newCompanyUsername, setNewCompanyUsername] = useState('');
    const [newCompanyPassword, setNewCompanyPassword] = useState('');
    const [isAddingCompany, setIsAddingCompany] = useState(false);
    const [managingHiddenBranchCompany, setManagingHiddenBranchCompany] = useState<CompanyAccount | null>(null);
    const [tempHiddenBranchIds, setTempHiddenBranchIds] = useState<string[]>([]);

        const [targetOperatingCompanyId, setTargetOperatingCompanyId] = useState<string | undefined>(undefined);

    const [requests, setRequests] = useState<ServiceRequest[]>([]);
    const { alertsEnabled, permissionState, toggleBrowserAlerts } = useRequestStatusAlerts(requests, 'admin');
    const [requestSearch, setRequestSearch] = useState('');
    const [requestStatusFilter, setRequestStatusFilter] = useState<'all' | 'active' | 'completed'>('all');

    // Admin acting on behalf of corporations to create requests
    const [isAdminCreatingRequest, setIsAdminCreatingRequest] = useState(false);
    const [adminSelectedCompanyId, setAdminSelectedCompanyId] = useState('');
    const [adminPlateNumber, setAdminPlateNumber] = useState('');
    const [adminServiceDescription, setAdminServiceDescription] = useState('');
    const [adminTargetBranchIds, setAdminTargetBranchIds] = useState<string[]>(['all']);
    const [isAdminSubmittingRequest, setIsAdminSubmittingRequest] = useState(false);
    const [adminBranchSearch, setAdminBranchSearch] = useState('');

    const getAdminBranchScore = (branchId: string) => {
        if (!adminSelectedCompanyId) return 0;
        const companyReqs = requests.filter(r => r.companyId === adminSelectedCompanyId);
        const completedCount = companyReqs.filter(r => r.branchId === branchId && r.status === 'completed').length;
        const targetedCount = companyReqs.filter(r => r.targetBranchIds?.includes(branchId)).length;
        return completedCount * 3 + targetedCount;
    };

    useEffect(() => {
        const handleLangChange = () => {
            const currentLang = (localStorage.getItem('lang') as 'ar' | 'en') || 'ar';
            setLang(currentLang);
        };
        window.addEventListener('langChange', handleLangChange);
        return () => window.removeEventListener('langChange', handleLangChange);
    }, []);

    useEffect(() => {
        if (activeTab === 'settings') {
            const fetchSettingsStats = async () => {
                try {
                    const coll = collection(db, 'worker_operations');
                    const snapshot = await getCountFromServer(coll);
                    setOpsCount(snapshot.data().count);
                    const sixMonthsAgo = Date.now() - (6 * 30 * 24 * 60 * 60 * 1000);
                    const oldReqs = await fetchOldServiceRequests(sixMonthsAgo);
                    setOldRequestsCount(oldReqs.length);
                } catch (e) {
                    console.error('Error fetching settings stats', e);
                }
            };
            fetchSettingsStats();
        }
    }, [activeTab]);

    useEffect(() => {
        setIsLoading(true);
        const unsubBranches = subscribeToBranches((data) => {
            setBranches(data);
            setIsLoading(false);
        });
        const unsubCats = subscribeToCategories(setCategories);
        const unsubCompanies = subscribeToCompanies(setCompanies);
        const unsubRequests = subscribeToServiceRequests(setRequests);
        const unsubOpCompanies = subscribeToOperatingCompanies(setOperatingCompanies);
        return () => {
             unsubBranches();
             unsubCats();
             unsubCompanies();
             unsubRequests();
             unsubOpCompanies();
        };
    }, []);

    useEffect(() => {
        const onOpenQuickSearch = () => {
            setQuickSearchQuery('');
            setIsQuickSearchOpen(true);
        };
        const onKeyDown = (e: KeyboardEvent) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
                e.preventDefault();
                setQuickSearchQuery('');
                setIsQuickSearchOpen((v) => !v);
            } else if (e.key === 'Escape' && isQuickSearchOpen) {
                setIsQuickSearchOpen(false);
            }
        };
        window.addEventListener('open-admin-quick-search', onOpenQuickSearch);
        window.addEventListener('keydown', onKeyDown);
        return () => {
            window.removeEventListener('open-admin-quick-search', onOpenQuickSearch);
            window.removeEventListener('keydown', onKeyDown);
        };
    }, [isQuickSearchOpen]);

    useEffect(() => {
        if (!canAccessAdminTab(staffSession, activeTab)) {
            setActiveTab(defaultTab);
        }
    }, [staffSession, activeTab, defaultTab]);

    const stateRef = React.useRef({ activeTab, defaultTab, isFormOpen, isAddingCategory, editingCategoryId, isAddingCompany, managingHiddenBranchCompany, isAdminCreatingRequest, isMobileMenuOpen, isQuickSearchOpen });
    stateRef.current = { activeTab, defaultTab, isFormOpen, isAddingCategory, editingCategoryId, isAddingCompany, managingHiddenBranchCompany, isAdminCreatingRequest, isMobileMenuOpen, isQuickSearchOpen };

    const depth = (activeTab !== defaultTab ? 1 : 0) + 
                  ((isFormOpen || isAddingCategory || editingCategoryId !== null || isAddingCompany || managingHiddenBranchCompany !== null || isAdminCreatingRequest || isMobileMenuOpen || isQuickSearchOpen) ? 1 : 0);

    useBackTrap(depth, () => {
        const s = stateRef.current;
        if (s.isQuickSearchOpen) {
            setIsQuickSearchOpen(false);
        } else if (s.isMobileMenuOpen) {
            setIsMobileMenuOpen(false);
            setIsCustomizingBottomBar(false);
        } else if (s.isFormOpen || s.isAddingCategory || s.editingCategoryId !== null || s.isAddingCompany || s.managingHiddenBranchCompany !== null || s.isAdminCreatingRequest) {
            setIsFormOpen(false);
            setIsAddingCategory(false);
            setEditingCategoryId(null);
            setIsAddingCompany(false);
            setManagingHiddenBranchCompany(null);
            setIsAdminCreatingRequest(false);
        } else if (s.activeTab !== s.defaultTab) {
            setActiveTab(s.defaultTab);
        }
    });

    const uniqueCities = Array.from(new Set(branches.map(b => resolveBranchCity(b)))).sort((a, b) => a.localeCompare(b, 'ar'));

    const filteredBranches = branches.filter(b => {
        const matchesSearch = b.name.toLowerCase().includes(searchTerm.toLowerCase()) || 
                              b.address.toLowerCase().includes(searchTerm.toLowerCase());
        const branchCity = resolveBranchCity(b);
        const matchesCity = filterCity === 'all' || branchCity === filterCity;
        return matchesSearch && matchesCity;
    });

    const totalBranches = branches.length;
    const openBranchesCount = branches.filter(b => b.status === 'مفتوح').length;

    const handleSaveBranch = async (branchData: Omit<Branch, 'id'> | Branch) => {
        try {
            if ('id' in branchData) {
                await updateBranch(branchData as Branch);
                toast.success('تم تعديل الفرع بنجاح ✅');
            } else {
                // Check for duplicates
                const isDuplicate = branches.some(b => 
                    b.name.trim().toLowerCase() === branchData.name.trim().toLowerCase() ||
                    (Math.abs(b.latitude - branchData.latitude) < 0.0001 && Math.abs(b.longitude - branchData.longitude) < 0.0001)
                );

                if (isDuplicate) {
                    toast.error(lang === 'ar' ? 'هذا الفرع موجود مسبقاً (تطابق في الاسم أو الموقع) ❌' : 'This branch already exists ❌');
                    return; // Stop execution, don't close form
                }

                const newBranch = await addBranch(branchData);
                if (targetOperatingCompanyId) {
                    await addBranchToOperatingCompany(newBranch.id, targetOperatingCompanyId);
                    setTargetOperatingCompanyId(undefined);
                }
                toast.success('تم إنشاء الفرع بنجاح');
            }
            setIsFormOpen(false);
            setEditingBranch(undefined);
        } catch {
            toast.error('فشل في حفظ البيانات');
        }
    };

    const handleDelete = async (id: string, name: string) => {
        if (window.confirm(lang === 'ar' ? `هل أنت متأكد من حذف فرع "${name}"؟` : `Are you sure you want to delete branch "${name}"?`)) {
            try {
                await deleteBranch(id);
                toast.success(lang === 'ar' ? 'تم حذف الفرع بنجاح' : 'Branch deleted successfully');
            } catch {
                toast.error('حدث خطأ أثناء الحذف');
            }
        }
    };

    const handleAddCategory = async () => {
        const name = newCategoryName.trim();
        if (!name) return;
        setIsAddingCategory(true);
        try {
            let finalImageUrl = newCategoryImageUrl;
            if (newCategoryFile) {
                toast.loading('جاري رفع الصورة...', { id: 'catUpload' });
                finalImageUrl = await uploadImage(newCategoryFile, 'categories');
                toast.success('تم رفع الصورة بنجاح', { id: 'catUpload' });
            }
            await addCategory(name, finalImageUrl);
            setNewCategoryName('');
            setNewCategoryImageUrl('');
            setNewCategoryFile(null);
            toast.success('تم إضافة القسم بنجاح');
        } catch {
            toast.error('حدث خطأ أثناء إضافة القسم', { id: 'catUpload' });
        } finally {
            setIsAddingCategory(false);
        }
    };

    const handleUpdateCategory = async (id: string) => {
        try {
            const oldCat = categories.find(c => c.id === id);
            const oldName = oldCat ? oldCat.name : undefined;

            let finalImageUrl = categoryEditImageUrl;
            if (categoryEditFile) {
                toast.loading('جاري رفع الصورة...', { id: 'catUpload' });
                finalImageUrl = await uploadImage(categoryEditFile, 'categories');
                toast.success('تم الرفع بنجاح', { id: 'catUpload' });
            }
            await updateCategory({ id, name: categoryEditName, imageUrl: finalImageUrl }, oldName);
            setEditingCategoryId(null);
            setCategoryEditFile(null);
            toast.success('تم التحديث');
        } catch {
            toast.error('فشل التحديث', { id: 'catUpload' });
        }
    };

    
    const branchColumns: ColumnDef[] = [
        { id: 'city', label: 'المدينة' },
        { id: 'name', label: 'اسم الفرع' },
        { id: 'address', label: 'العنوان' },
        { id: 'phone', label: 'رقم الجوال' },
        { id: 'status', label: 'الحالة' },
        { id: 'manager', label: 'المدير' },
        { id: 'categories', label: 'الأقسام' },
        { id: 'mapUrl', label: 'رابط قوقل ماب' },
        { id: 'coordinates', label: 'الإحداثيات' }
    ];

    const branchesPreviewData = filteredBranches.map(b => ({
        city: resolveBranchCity(b),
        name: b.name,
        address: b.address,
        phone: b.phone || "",
        status: b.status,
        manager: b.managerName || "",
        categories: b.categories?.join(" | ") || "",
        mapUrl: b.mapUrl || "",
        coordinates: `${b.latitude || ''}, ${b.longitude || ''}`
    })).sort((a, b) => {
        const cityCompare = a.city.localeCompare(b.city, 'ar');
        if (cityCompare !== 0) return cityCompare;
        return a.name.localeCompare(b.name, 'ar', { numeric: true });
    });

    const handleConfirmExportBranches = async (orderedVisibleColumns: ColumnDef[]) => {
        const headers = orderedVisibleColumns.map(c => c.label);
        const rows = branchesPreviewData.map(r => orderedVisibleColumns.map(c => r[c.id as keyof typeof r]));

        const { utils, writeFile } = await import('xlsx');
        const worksheet = utils.aoa_to_sheet([headers, ...rows]);
        worksheet['!dir'] = 'rtl';

        const workbook = utils.book_new();
        utils.book_append_sheet(workbook, worksheet, "الفروع");

        writeFile(workbook, `branches_${new Date().toISOString().split('T')[0]}.xlsx`);
        toast.success(lang === 'ar' ? 'تم تصدير الإكسل بنجاح' : 'Excel exported successfully');
    };

    const handleDeleteCategory = async (id: string, name: string) => {
        const category = categories.find(c => c.id === id);
        if (!category) return;
        if (branches.some(b => b.categories?.includes(category.name))) {
            toast.error(lang === 'ar' ? 'لا يمكن حذف قسم مرتبط بفروع' : 'Cannot delete category linked to branches');
            return;
        }
        if (window.confirm(lang === 'ar' ? `هل أنت متأكد من حذف تصنيف "${name}"؟` : `Are you sure you want to delete category "${name}"?`)) {
            try {
                await deleteCategory(id);
                toast.success(lang === 'ar' ? 'تم حذف التصنيف بنجاح' : 'Category deleted successfully');
            } catch {
                toast.error('فشل الحذف');
            }
        }
    };



    const getBranchCountByCategory = (catName: string) => branches.filter(b => b.categories?.includes(catName)).length;

    // --- Companies helpers ---
    const handleAddCompany = async () => {
        const name = newCompanyName.trim();
        const usernameVal = newCompanyUsername.trim();
        const passwordVal = newCompanyPassword.trim();
        
        if (!name) {
            toast.error('الرجاء إدخال اسم الشركة');
            return;
        }
        if (!usernameVal || !passwordVal) {
            toast.error('الرجاء إدخال اسم المستخدم وكلمة المرور للشركة');
            return;
        }

        setIsAddingCompany(true);
        try {
            await addCompany({
                name,
                phone: newCompanyPhone.trim(),
                managerName: newCompanyManager.trim(),
                username: usernameVal,
                password: passwordVal
            });
            setNewCompanyName('');
            setNewCompanyPhone('');
            setNewCompanyManager('');
            setNewCompanyUsername('');
            setNewCompanyPassword('');
            toast.success('تم إضافة الشركة ببيانات الدخول بنجاح ✅');
        } catch (error) {
            console.error(error);
            toast.error('حدث خطأ أثناء إضافة الشركة');
        } finally {
            setIsAddingCompany(false);
        }
    };

    const handleDeleteCompany = async (id: string, name: string) => {
        if (window.confirm(`هل أنت متأكد من حذف شركة "${name}"؟ جميع طلباتها ستظل محفوظة للإرشيف.`)) {
            try {
                await deleteCompany(id);
                toast.success('تم حذف الشركة بنجاح');
            } catch (error) {
                console.error(error);
                toast.error('فشل حذف الشركة');
            }
        }
    };

    const openManageHiddenBranchesModal = (company: CompanyAccount) => {
        setManagingHiddenBranchCompany(company);
        setTempHiddenBranchIds(company.hiddenBranchIds || []);
    };

    const handleSaveHiddenBranches = async () => {
        if (!managingHiddenBranchCompany) return;
        try {
            const updated: CompanyAccount = {
                ...managingHiddenBranchCompany,
                hiddenBranchIds: tempHiddenBranchIds
            };
            await updateCompany(updated);
            toast.success(`تم تحديث قائمة الفروع المخفية لشركة ${managingHiddenBranchCompany.name} بنجاح! 💾`);
            setManagingHiddenBranchCompany(null);
        } catch (error) {
            console.error(error);
            toast.error('حدث خطأ أثناء حفظ الفروع المخفية');
        }
    };

    // --- Service Requests Excel Export ---
    
    const requestColumns: ColumnDef[] = [
        { id: 'date', label: 'التاريخ' },
        { id: 'id', label: 'رقم الطلب' },
        { id: 'companyName', label: 'اسم الشركة' },
        { id: 'plateNumber', label: 'رقم اللوحة' },
        { id: 'serviceDescription', label: 'وصف الخدمة' },
        { id: 'branchName', label: 'اسم الفرع' },
        { id: 'status', label: 'الحالة' }
    ];

    const requestsPreviewData = requests.map(r => ({
        date: new Date(r.createdAt).toLocaleDateString('ar-SA'),
        id: r.id,
        companyName: r.companyName,
        plateNumber: r.plateNumber,
        serviceDescription: r.serviceDescription,
        branchName: r.branchName || 'غير محدد',
        status: r.status === 'active' ? 'نشط' : (r.status === 'completed' ? 'مكتمل' : (r.status === 'transferred' ? 'محول' : (r.status === 'partial' ? 'إنجاز جزئي' : 'مرفوض')))
    }));

    const handleConfirmExportRequests = async (orderedVisibleColumns: ColumnDef[]) => {
        const headers = orderedVisibleColumns.map(c => c.label);
        const rows = requestsPreviewData.map(r => orderedVisibleColumns.map(c => r[c.id as keyof typeof r]));

        const { utils, writeFile } = await import('xlsx');
        const worksheet = utils.aoa_to_sheet([headers, ...rows]);
        worksheet['!dir'] = 'rtl';
        const workbook = utils.book_new();
        utils.book_append_sheet(workbook, worksheet, "الطلبات");
        writeFile(workbook, `requests_${new Date().toISOString().split('T')[0]}.xlsx`);
        toast.success(lang === 'ar' ? 'تم تصدير الطلبات بنجاح' : 'Requests exported successfully');
    };

    const handleAdminCreateRequest = async (e: React.FormEvent) => {
        e.preventDefault();
        const compId = adminSelectedCompanyId;
        const pNum = adminPlateNumber.trim();
        const sDesc = adminServiceDescription.trim();

        if (!compId) {
            toast.error('الرجاء اختيار الشركة أولاً');
            return;
        }
        if (!pNum) {
            toast.error('الرجاء إدخال رقم اللوحة');
            return;
        }
        if (!sDesc) {
            toast.error('الرجاء إدخال الخدمة المطلوبة');
            return;
        }
        if (adminTargetBranchIds.length === 0) {
            toast.error('الرجاء تحديد فرع واحد على الأقل أو اختيار "الكل"');
            return;
        }

        const compObj = companies.find(c => c.id === compId);
        if (!compObj) {
            toast.error('الشركة المحددة غير موجودة');
            return;
        }

        setIsAdminSubmittingRequest(true);
        try {
            const visibleBranches = branches.filter(b => !compObj.hiddenBranchIds?.includes(b.id));
            const finalBranchIds = adminTargetBranchIds.includes('all')
                ? visibleBranches.map(b => b.id)
                : adminTargetBranchIds;

            const newReq = await addServiceRequest({
                companyId: compId,
                companyName: compObj.name,
                plateNumber: pNum,
                serviceDescription: sDesc,
                targetBranchIds: finalBranchIds,
                companyHiddenBranchIds: compObj.hiddenBranchIds || []
            });
            toast.success(`تم إنشاء الطلب بنجاح للشركة ${compObj.name}! رقم الطلب: ${newReq.id} 🎉`);
            setAdminSelectedCompanyId('');
            setAdminPlateNumber('');
            setAdminServiceDescription('');
            setAdminTargetBranchIds(['all']);
            setIsAdminCreatingRequest(false);
        } catch (error) {
            console.error(error);
            toast.error('حدث خطأ أثناء إنشاء الطلب بالنيابة عن الشركة');
        } finally {
            setIsAdminSubmittingRequest(false);
        }
    };

    const handleExportRatingsDoc = async () => {
        const ratedReqs = await fetchRatedServiceRequests();
        if (ratedReqs.length === 0) {
            toast.error("لا توجد تقييمات لتصديرها حالياً.");
            return;
        }
        
        let htmlContent = `
        <html xmlns:o='urn:schemas-microsoft-com:office:office' xmlns:w='urn:schemas-microsoft-com:office:word' xmlns='http://www.w3.org/TR/REC-html40'>
        <head><meta charset='utf-8'><title>تقرير التقييمات الشهري</title>
        <style>
            body { font-family: 'Arial', sans-serif; direction: rtl; text-align: right; }
            h1 { text-align: center; color: #1e293b; }
            table { width: 100%; border-collapse: collapse; margin-top: 20px; }
            th, td { border: 1px solid #cbd5e1; padding: 10px; text-align: right; }
            th { background-color: #0f172a; color: white; }
        </style>
        </head>
        <body>
        <h1>مراكز خدمة سلمان زمام الخالدي</h1>
        <h2>تقرير تقييمات العملاء والسائقين الشهري - تاريخ التصدير: ${new Date().toLocaleDateString('ar-SA')}</h2>
        <table>
            <thead>
                <tr>
                    <th>رقم الطلب</th>
                    <th>الشركة</th>
                    <th>رقم اللوحة</th>
                    <th>الفرع المنفذ</th>
                    <th>التقييم</th>
                    <th>تعليق السائق</th>
                    <th>تاريخ التقييم</th>
                </tr>
            </thead>
            <tbody>
        `;
        
        ratedReqs.forEach(r => {
            htmlContent += `
                <tr>
                    <td>${escapeHtml(r.id)}</td>
                    <td>${escapeHtml(r.companyName)}</td>
                    <td>${escapeHtml(r.plateNumber)}</td>
                    <td>${escapeHtml(r.branchName || '-')}</td>
                    <td>${'★'.repeat(r.rating || 0)}${'☆'.repeat(5 - (r.rating || 0))}</td>
                    <td>${escapeHtml(r.ratingComment || '-')}</td>
                    <td>${r.ratedAt ? new Date(r.ratedAt).toLocaleDateString('ar-SA') : '-'}</td>
                </tr>
            `;
        });
        
        htmlContent += `
            </tbody>
        </table>
        </body>
        </html>
        `;
        
        const blob = new Blob(['\ufeff' + htmlContent], { type: 'application/msword' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `تقييمات_العملاء_${new Date().getMonth() + 1}_${new Date().getFullYear()}.doc`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        setRatingsDownloaded(true);
        toast.success("✅ تم تصدير ملف الوورد بنجاح! تم تفعيل زر الحذف الآن.");
    };

    const handleClearRatingsDb = async () => {
        if (!ratingsDownloaded) {
            toast.error("⚠️ يرجى تنزيل ملف الوورد وحفظ نسخة احتياطية أولاً قبل تأكيد الحذف!");
            return;
        }
        const ratedReqs = await fetchRatedServiceRequests();
        if (ratedReqs.length === 0) {
            toast.error("لا توجد تقييمات لحذفها.");
            return;
        }
        
        if (!window.confirm(`هل أنت متأكد من حذف وإفراغ جميع التقييمات الحالية (${ratedReqs.length} تقييم)؟ لن تتمكن من التراجع عن هذه الخطوة!`)) {
            return;
        }
        
        setIsClearingRatings(true);
        try {
            await clearServiceRequestRatings(ratedReqs.map(r => r.id));
            toast.success("✅ تم حذف وإفراغ جميع التقييمات في قاعدة البيانات بنجاح!");
            setRatingsDownloaded(false);
        } catch (error) {
            console.error(error);
            toast.error("حدث خطأ أثناء حذف التقييمات.");
        } finally {
            setIsClearingRatings(false);
        }
    };

    const getOldRequestsCount = () => oldRequestsCount;

    const handleExportOldRequestsDoc = async () => {
        const sixMonthsAgo = Date.now() - (6 * 30 * 24 * 60 * 60 * 1000);
        const oldReqs = await fetchOldServiceRequests(sixMonthsAgo);
        setOldRequestsCount(oldReqs.length);
        
        if (oldReqs.length === 0) {
            toast.error("لا توجد طلبات قديمة (أكبر من 6 أشهر) لتصديرها.");
            return;
        }
        
        let htmlContent = `
        <html xmlns:o='urn:schemas-microsoft-com:office:office' xmlns:w='urn:schemas-microsoft-com:office:word' xmlns='http://www.w3.org/TR/REC-html40'>
        <head><meta charset='utf-8'><title>أرشيف الطلبات الدوري</title>
        <style>
            body { font-family: 'Arial', sans-serif; direction: rtl; text-align: right; }
            h1 { text-align: center; color: #1e293b; }
            table { width: 100%; border-collapse: collapse; margin-top: 20px; }
            th, td { border: 1px solid #cbd5e1; padding: 8px; text-align: right; font-size: 12px; }
            th { background-color: #0f172a; color: white; }
        </style>
        </head>
        <body>
        <h1>مراكز خدمة سلمان زمام الخالدي</h1>
        <h2>أرشيف طلبات صيانة الشركات (كل 6 أشهر) - تاريخ الأرشفة: ${new Date().toLocaleDateString('ar-SA')}</h2>
        <table>
            <thead>
                <tr>
                    <th>رقم الطلب</th>
                    <th>الشركة</th>
                    <th>رقم اللوحة</th>
                    <th>الخدمة المطلوبة</th>
                    <th>الفرع المنفذ</th>
                    <th>الحالة</th>
                    <th>تاريخ الإنشاء</th>
                    <th>تاريخ التنفيذ</th>
                </tr>
            </thead>
            <tbody>
        `;
        
        oldReqs.forEach(r => {
            htmlContent += `
                <tr>
                    <td>${escapeHtml(r.id)}</td>
                    <td>${escapeHtml(r.companyName)}</td>
                    <td>${escapeHtml(r.plateNumber)}</td>
                    <td>${escapeHtml(r.serviceDescription)}</td>
                    <td>${escapeHtml(r.branchName || '-')}</td>
                    <td>${escapeHtml(r.status === 'completed' ? 'منفذ' : r.status === 'rejected' ? 'مرفوض' : r.status)}</td>
                    <td>${new Date(r.createdAt).toLocaleDateString('ar-SA')}</td>
                    <td>${r.completedAt ? new Date(r.completedAt).toLocaleDateString('ar-SA') : '-'}</td>
                </tr>
            `;
        });
        
        htmlContent += `
            </tbody>
        </table>
        </body>
        </html>
        `;
        
        const blob = new Blob(['\ufeff' + htmlContent], { type: 'application/msword' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `أرشيف_طلبات_الشركات_${new Date().toLocaleDateString('ar-SA')}.doc`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        setRequestsDownloaded(true);
        toast.success("✅ تم تصدير أرشيف الطلبات الدوري بنجاح! تم تفعيل زر الحذف الآن.");
    };

    const handleClearOldRequestsDb = async () => {
        if (!requestsDownloaded) {
            toast.error("⚠️ يرجى تنزيل ملف الوورد وحفظ نسخة احتياطية أولاً قبل تأكيد الحذف!");
            return;
        }
        const sixMonthsAgo = Date.now() - (6 * 30 * 24 * 60 * 60 * 1000);
        const oldReqs = await fetchOldServiceRequests(sixMonthsAgo);
        
        if (oldReqs.length === 0) {
            toast.error("لا توجد طلبات قديمة لحذفها.");
            return;
        }
        
        if (!window.confirm(`هل أنت متأكد من حذف وإفراغ جميع الطلبات القديمة (${oldReqs.length} طلب) بشكل نهائي؟ لن تتمكن من استرجاعها!`)) {
            return;
        }
        
        setIsClearingRequests(true);
        try {
            await deleteServiceRequestsByIds(oldReqs.map(r => r.id));
            setOldRequestsCount(0);
            toast.success("✅ تم حذف جميع الطلبات التاريخية القديمة بنجاح من قاعدة البيانات!");
            setRequestsDownloaded(false);
        } catch (error) {
            console.error(error);
            toast.error("حدث خطأ أثناء تصفية الطلبات القديمة.");
        } finally {
            setIsClearingRequests(false);
        }
    };

    if (activeTab === 'companies-op' && canAccessAdminTab(staffSession, 'companies-op')) {
        return (
            <OperatingCompaniesView 
                branches={branches}
                onAddNewBranch={
                    canAccessAdminTab(staffSession, 'branches')
                        ? (companyId) => {
                              setTargetOperatingCompanyId(companyId);
                              setIsFormOpen(true);
                          }
                        : undefined
                }
                onBack={() => setActiveTab(defaultTab)}
            />
        );
    }

    const activeNavItem = allowedNavItems.find((item) => item.id === activeTab) || allowedNavItems[0] || { id: defaultTab, label: 'لوحة التحكم', icon: Building2 };
    const visibleBottomTabs = customBottomTabIds.filter((tabId) => canAccessAdminTab(staffSession, tabId)).slice(0, 4);
    const showMobileBottomNav = allowedNavItems.length > 1;
    const hasOverflowTabs = allowedNavItems.some((item) => !visibleBottomTabs.includes(item.id));
    const canManageRequests = canAccessAdminTab(staffSession, 'requests');
    const activePendingRequestsCount = requests.filter(
        (r) => r.status === 'active' || r.status === 'transferred' || r.status === 'partial'
    ).length;

    const handleSelectTab = (tabId: AdminTabId) => {
        if (!canAccessAdminTab(staffSession, tabId)) return;
        setActiveTab(tabId);
        setIsMobileMenuOpen(false);
        setIsCustomizingBottomBar(false);
    };

    const handleChangeViewMode = (mode: 'table' | 'cards') => {
        setAdminViewMode(mode);
        localStorage.setItem('admin_list_view_mode', mode);
    };

    const handleToggleGroupByCity = () => {
        setGroupBranchesByCity((prev) => {
            const next = !prev;
            localStorage.setItem('admin_group_branches_by_city', String(next));
            return next;
        });
    };

    const toggleBottomPinnedTab = (tabId: AdminTabId) => {
        setCustomBottomTabIds((prev) => {
            const exists = prev.includes(tabId);
            let next: AdminTabId[];
            if (exists) {
                if (prev.length <= 2) {
                    toast.error('يجب الإبقاء على زرّين على الأقل في الشريط السفلي');
                    return prev;
                }
                next = prev.filter((id) => id !== tabId);
            } else {
                if (prev.length >= 4) {
                    next = [...prev.slice(1), tabId];
                } else {
                    next = [...prev, tabId];
                }
            }
            localStorage.setItem('admin_bottom_tabs_v1', JSON.stringify(next));
            return next;
        });
    };

    const toggleSidebarCollapsed = () => {
        setSidebarCollapsed((prev) => {
            const next = !prev;
            localStorage.setItem('admin_sidebar_collapsed', String(next));
            return next;
        });
    };

    return (
        <div className="admin-layout" style={{ display: 'flex', height: '100vh', width: '100vw', overflow: 'hidden', background: 'var(--bg-color)', direction: 'rtl' }}>
            {/* Desktop Grouped & Collapsible Sidebar */}
            <aside className={`admin-sidebar ${sidebarCollapsed ? 'collapsed' : ''}`}>
                <div className="admin-sidebar-brand">
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                        <div style={{ background: 'var(--grad-primary)', color: 'white', padding: '8px', borderRadius: '11px', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                            <Building2 size={20} />
                        </div>
                        {!sidebarCollapsed && (
                            <div style={{ minWidth: 0 }}>
                                <h2 style={{ fontSize: '1.05rem', fontWeight: 900, margin: 0, color: 'var(--text-primary)', whiteSpace: 'nowrap' }}>سلمان الخالدي</h2>
                                <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                                    {staffSession.isStaff && !staffSession.isSuperAdmin ? 'صلاحيات موظف' : 'لوحة الإدارة'}
                                </div>
                            </div>
                        )}
                    </div>
                    <button
                        type="button"
                        onClick={toggleSidebarCollapsed}
                        className="admin-collapse-btn"
                        title={sidebarCollapsed ? 'توسيع القائمة' : 'تصغير القائمة'}
                        aria-label={sidebarCollapsed ? 'توسيع القائمة' : 'تصغير القائمة'}
                    >
                        {sidebarCollapsed ? <PanelRightOpen size={17} /> : <PanelRightClose size={17} />}
                    </button>
                </div>

                <nav className="custom-scrollbar admin-sidebar-nav">
                    {visibleNavGroups.map((group) => (
                        <div key={group.title} className="admin-nav-group">
                            {!sidebarCollapsed && <div className="admin-nav-group-title">{group.title}</div>}
                            {group.items.map((item) => {
                                const IconComp = item.icon;
                                const isActive = activeTab === item.id;
                                const activeBg =
                                    item.accent === 'gradient'
                                        ? 'linear-gradient(135deg, #7c3aed 0%, #2563eb 100%)'
                                        : item.accent === 'orange'
                                            ? 'var(--accent-orange)'
                                            : 'var(--primary-color)';
                                return (
                                    <button
                                        key={item.id}
                                        type="button"
                                        onClick={() => handleSelectTab(item.id)}
                                        title={sidebarCollapsed ? item.label : undefined}
                                        className={`admin-nav-btn ${isActive ? 'active' : ''}`}
                                        style={{
                                            background: isActive ? activeBg : 'transparent',
                                            color: isActive ? '#ffffff' : 'var(--text-secondary)',
                                            justifyContent: sidebarCollapsed ? 'center' : 'flex-start',
                                        }}
                                    >
                                        <IconComp size={19} />
                                        {!sidebarCollapsed && <span style={{ flex: 1 }}>{item.label}</span>}
                                        {!sidebarCollapsed && item.id === 'requests' && activePendingRequestsCount > 0 && (
                                            <span
                                                style={{
                                                    fontSize: '11px',
                                                    fontWeight: 800,
                                                    padding: '1px 7px',
                                                    borderRadius: '999px',
                                                    background: isActive ? 'rgba(255,255,255,0.22)' : 'rgba(59, 130, 246, 0.14)',
                                                    color: isActive ? '#ffffff' : 'var(--primary-color)',
                                                }}
                                            >
                                                {activePendingRequestsCount}
                                            </span>
                                        )}
                                    </button>
                                );
                            })}
                        </div>
                    ))}
                </nav>
            </aside>

            {/* Main Content Area */}
            <div style={{ flex: 1, height: '100%', overflowY: 'auto', padding: '24px 28px', display: 'flex', flexDirection: 'column' }} className="custom-scrollbar admin-main-content">
                <div style={{ display: 'block' }}>

                {/* Unified Slim Top Bar (Mobile + Desktop) */}
                <div className="admin-topbar">
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                        <div className="admin-mobile-brand-dot">
                            <Building2 size={17} />
                        </div>
                        <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: '11px', color: 'var(--text-secondary)', fontWeight: 700 }} className="mobile-only-inline">
                                {staffSession.isStaff && !staffSession.isSuperAdmin ? 'سلمان الخالدي • صلاحيات موظف' : 'سلمان الخالدي • لوحة الإدارة'}
                            </div>
                            <div style={{ fontSize: '15.5px', fontWeight: 900, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {activeNavItem.label}
                            </div>
                        </div>
                    </div>

                    <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexShrink: 0 }}>
                        <button
                            type="button"
                            onClick={() => {
                                setQuickSearchQuery('');
                                setIsQuickSearchOpen(true);
                            }}
                            style={{
                                background: 'var(--bg-color)',
                                border: '1px solid var(--border-color)',
                                color: 'var(--text-secondary)',
                                borderRadius: '11px',
                                padding: '8px 11px',
                                fontSize: '12.5px',
                                fontWeight: 700,
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '6px',
                                cursor: 'pointer',
                            }}
                            title="بحث سريع في الفروع، الشركات، الطلبات والأقسام (Ctrl+K)"
                        >
                            <Search size={15} color="var(--primary-color)" />
                            <span className="mobile-hide">بحث سريع</span>
                            <kbd className="mobile-hide" style={{ fontSize: '10px', padding: '1px 5px', borderRadius: '5px', background: 'var(--surface-color)', border: '1px solid var(--border-color)', color: 'var(--text-secondary)' }}>Ctrl+K</kbd>
                        </button>

                        {canManageRequests && (
                            <>
                                <button
                                    type="button"
                                    onClick={toggleBrowserAlerts}
                                    className={`alerts-pill-btn ${alertsEnabled && permissionState === 'granted' ? 'enabled' : ''}`}
                                    style={{ borderRadius: '11px', padding: '8px 11px', fontSize: '12.5px' }}
                                    title={alertsEnabled && permissionState === 'granted' ? 'إشعارات الطلبات مفعّلة' : 'تفعيل إشعارات الطلبات'}
                                >
                                    {alertsEnabled && permissionState === 'granted' ? <Bell size={16} /> : <BellOff size={16} />}
                                    <span className="mobile-hide">
                                        {permissionState === 'granted'
                                            ? (alertsEnabled ? 'الإشعارات مفعّلة' : 'الإشعارات مكتومة')
                                            : 'تفعيل الإشعارات'}
                                    </span>
                                </button>

                                <button
                                    type="button"
                                    onClick={() => setIsAdminCreatingRequest(true)}
                                    style={{
                                        background: 'linear-gradient(135deg, var(--primary-color) 0%, var(--primary-hover) 100%)',
                                        color: 'white',
                                        padding: '9px 14px',
                                        borderRadius: '11px',
                                        border: 'none',
                                        fontWeight: 800,
                                        fontSize: '13px',
                                        cursor: 'pointer',
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: '6px',
                                        boxShadow: '0 4px 14px rgba(59, 130, 246, 0.28)',
                                    }}
                                    className="hover-scale tap-effect"
                                >
                                    <PlusCircle size={17} />
                                    <span>طلب جديد</span>
                                </button>
                            </>
                        )}
                    </div>
                </div>


            {activeTab === 'branches' && canAccessAdminTab(staffSession, 'branches') && (
                <>
                    <div className="admin-header-row" style={{ gap: '12px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                            <h2 style={{ fontSize: '1.45rem', fontWeight: 900, margin: 0 }}>إدارة الفروع</h2>
                            <span style={{ background: 'rgba(37, 99, 235, 0.1)', color: 'var(--primary-color)', padding: '4px 12px', borderRadius: '999px', fontSize: '0.82rem', fontWeight: 800 }}>
                                {totalBranches} فرع
                            </span>
                        </div>
                        <div className="admin-actions" style={{ display: 'flex', gap: '0.65rem', flexWrap: 'wrap', alignItems: 'center' }}>
                            <div style={{ position: 'relative', flex: '1 1 200px' }}>
                                <Search style={{ position: 'absolute', right: '12px', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }} size={16} color="var(--text-secondary)" />
                                <input 
                                    type="text" 
                                    placeholder={lang === 'ar' ? "بحث بالاسم أو العنوان..." : "Search branches..."}
                                    value={searchTerm} 
                                    onChange={(e) => setSearchTerm(e.target.value)} 
                                    style={{ 
                                        padding: '10px 36px 10px 12px', 
                                        borderRadius: '12px', 
                                        border: '1px solid var(--border-color)', 
                                        width: '100%',
                                        background: 'var(--surface-color)',
                                        fontSize: '14px',
                                        color: 'var(--text-primary)',
                                        height: '42px',
                                    }} 
                                />
                            </div>
                            <div style={{ position: 'relative', flex: '1 1 150px' }}>
                                <select
                                    value={filterCity}
                                    onChange={(e) => setFilterCity(e.target.value)}
                                    style={{
                                        padding: '10px 12px 10px 34px', 
                                        borderRadius: '12px', 
                                        border: '1px solid var(--border-color)', 
                                        width: '100%',
                                        background: 'var(--surface-color)',
                                        fontSize: '14px',
                                        fontWeight: 700,
                                        color: 'var(--text-primary)',
                                        appearance: 'none',
                                        height: '42px',
                                        cursor: 'pointer',
                                    }}
                                >
                                    <option value="all">{lang === 'ar' ? "كل المدن" : "All Cities"}</option>
                                    {uniqueCities.map(city => (
                                        <option key={city} value={city}>{city}</option>
                                    ))}
                                </select>
                                <ChevronDown size={16} color="var(--text-secondary)" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }} />
                            </div>
                            <button 
                                type="button"
                                onClick={() => setIsExportBranchesModalOpen(true)} 
                                style={{ 
                                    background: 'rgba(16, 185, 129, 0.12)',
                                    color: 'var(--success)', 
                                    padding: '0 14px', 
                                    height: '42px',
                                    borderRadius: '12px', 
                                    border: '1px solid rgba(16, 185, 129, 0.3)', 
                                    fontWeight: 800, 
                                    cursor: 'pointer', 
                                    display: 'inline-flex', 
                                    alignItems: 'center', 
                                    justifyContent: 'center',
                                    gap: '6px',
                                    fontSize: '13.5px',
                                    flexShrink: 0,
                                }}
                            >
                                <FileDown size={17} />
                                <span>{lang === 'ar' ? 'تصدير Excel' : 'Export Excel'}</span>
                            </button>
                            <button 
                                type="button"
                                onClick={() => setIsFormOpen(true)} 
                                style={{ 
                                    background: 'var(--grad-primary)',
                                    color: 'white', 
                                    padding: '0 16px', 
                                    height: '42px',
                                    borderRadius: '12px', 
                                    border: 'none', 
                                    fontWeight: 800, 
                                    cursor: 'pointer', 
                                    display: 'inline-flex', 
                                    alignItems: 'center', 
                                    justifyContent: 'center',
                                    gap: '6px',
                                    fontSize: '13.5px',
                                    flexShrink: 0,
                                    boxShadow: '0 6px 16px rgba(37, 99, 235, 0.24)',
                                }}
                            >
                                <Plus size={18} /> 
                                <span>{lang === 'ar' ? 'إضافة فرع' : 'Add Branch'}</span>
                            </button>
                        </div>
                    </div>

                    <div className="admin-stats-grid">
                        <div className="glass admin-stats-card hover-scale tap-effect">
                            <div>
                                <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', marginBottom: '4px' }}>إجمالي الفروع</p>
                                <strong style={{ fontSize: '1.5rem', color: 'var(--primary-color)' }}>{totalBranches}</strong>
                            </div>
                            <div style={{ background: 'rgba(59, 130, 246, 0.1)', padding: '10px', borderRadius: '12px' }}>
                                <Database size={46} color="var(--primary-color)" />
                            </div>
                        </div>
                        <div className="glass admin-stats-card hover-scale tap-effect">
                            <div>
                                <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', marginBottom: '4px' }}>مفتوح الآن</p>
                                <strong style={{ fontSize: '1.5rem', color: 'var(--success)' }}>{openBranchesCount}</strong>
                            </div>
                            <div style={{ background: 'rgba(16, 185, 129, 0.1)', padding: '10px', borderRadius: '12px' }}>
                                <Check size={46} color="var(--success)" />
                            </div>
                        </div>
                    </div>

                    {/* Organization & View Mode Controls (#4 + #5) */}
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap', marginBottom: '12px' }}>
                        <div className="admin-view-controls">
                            <button
                                type="button"
                                onClick={() => handleChangeViewMode('cards')}
                                className={`admin-pill-chip ${adminViewMode === 'cards' ? 'active' : ''}`}
                            >
                                <LayoutGrid size={14} /> بطاقات
                            </button>
                            <button
                                type="button"
                                onClick={() => handleChangeViewMode('table')}
                                className={`admin-pill-chip ${adminViewMode === 'table' ? 'active' : ''}`}
                            >
                                <List size={14} /> جدول مضغوط
                            </button>
                            <button
                                type="button"
                                onClick={handleToggleGroupByCity}
                                className={`admin-pill-chip ${groupBranchesByCity ? 'active' : ''}`}
                            >
                                <MapPin size={14} /> تجميع حسب المدينة
                            </button>
                        </div>

                        {groupBranchesByCity && filteredBranches.length > 0 && (
                            <div style={{ display: 'flex', gap: '6px' }}>
                                <button
                                    type="button"
                                    onClick={() => setCollapsedCities({})}
                                    className="admin-pill-chip"
                                    style={{ height: '32px', fontSize: '11.5px' }}
                                >
                                    فتح الكل
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        const allClosed: Record<string, boolean> = {};
                                        filteredBranches.forEach((b) => {
                                            allClosed[resolveBranchCity(b)] = true;
                                        });
                                        setCollapsedCities(allClosed);
                                    }}
                                    className="admin-pill-chip"
                                    style={{ height: '32px', fontSize: '11.5px' }}
                                >
                                    طيّ الكل
                                </button>
                            </div>
                        )}
                    </div>

                    {isLoading ? (
                        <div style={{ display: 'grid', gap: '1rem', marginTop: '1rem' }}>
                            {[1, 2, 3].map(i => (
                                <div key={i} className="glass" style={{ height: '80px', display: 'flex', alignItems: 'center', padding: '0 1.5rem' }}>
                                    <div className="skeleton skeleton-title" style={{ width: '30%', marginBottom: 0 }}></div>
                                    <div className="skeleton skeleton-text" style={{ width: '40%', marginBottom: 0, marginInlineStart: 'auto' }}></div>
                                </div>
                            ))}
                        </div>
                    ) : filteredBranches.length === 0 ? (
                        <div className="mobile-data-card" style={{ textAlign: 'center', color: 'var(--text-secondary)', padding: '2.5rem' }}>
                            <AlertCircle size={34} style={{ margin: '0 auto 8px', opacity: 0.45 }} />
                            <div style={{ fontWeight: 800 }}>{lang === 'ar' ? 'لا توجد فروع مطابقة' : 'No matching branches'}</div>
                        </div>
                    ) : (() => {
                        const renderBranchTable = (items: Branch[]) => (
                            <div className="admin-compact-wrap">
                                <table className="admin-table" style={{ minWidth: '540px' }}>
                                    <thead>
                                        <tr>
                                            <th>اسم الفرع</th>
                                            <th>العنوان / الدوام</th>
                                            <th>الحالة</th>
                                            <th>الإجراءات</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {items.map((b) => (
                                            <tr key={b.id} className="animate-fade-in">
                                                <td>
                                                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                                        <div style={{ width: '36px', height: '36px', borderRadius: '10px', overflow: 'hidden', background: 'var(--bg-color)', border: '1px solid var(--border-color)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                                                            {b.imageUrl ? (
                                                                <img src={b.imageUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                                                            ) : (
                                                                <ImageIcon size={15} color="var(--text-secondary)" style={{ opacity: 0.5 }} />
                                                            )}
                                                        </div>
                                                        <div>
                                                            <div style={{ fontWeight: 800, fontSize: '0.92rem' }}>{b.name}</div>
                                                            <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>{resolveBranchCity(b)}</div>
                                                        </div>
                                                    </div>
                                                </td>
                                                <td style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', maxWidth: '260px' }}>
                                                    <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{b.address}</div>
                                                    <div style={{ fontSize: '0.74rem', color: 'var(--primary-color)', fontWeight: 700, marginTop: '2px' }}>
                                                        {formatWorkingHoursLabel(b.workingHours, lang)}
                                                    </div>
                                                </td>
                                                <td>
                                                    <span style={{
                                                        padding: '4px 10px',
                                                        borderRadius: '999px',
                                                        background: b.status === 'مفتوح' ? 'rgba(16, 185, 129, 0.1)' : b.status === 'تحت الصيانة' ? 'rgba(249, 115, 22, 0.1)' : 'rgba(239, 68, 68, 0.1)',
                                                        color: b.status === 'مفتوح' ? 'var(--success)' : b.status === 'تحت الصيانة' ? '#f97316' : 'var(--error)',
                                                        fontSize: '0.75rem',
                                                        fontWeight: 800,
                                                        whiteSpace: 'nowrap',
                                                    }}>
                                                        {b.status}
                                                    </span>
                                                </td>
                                                <td style={{ textAlign: 'left' }}>
                                                    <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
                                                        <button
                                                            type="button"
                                                            onClick={() => { setEditingBranch(b); setIsFormOpen(true); }}
                                                            style={{ background: 'rgba(59, 130, 246, 0.1)', border: 'none', color: 'var(--primary-color)', cursor: 'pointer', padding: '8px', borderRadius: '10px' }}
                                                            title="تعديل"
                                                        >
                                                            <Edit2 size={16} />
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => handleDelete(b.id, b.name)}
                                                            style={{ background: 'rgba(239, 68, 68, 0.1)', border: 'none', color: 'var(--error)', cursor: 'pointer', padding: '8px', borderRadius: '10px' }}
                                                            title="حذف"
                                                        >
                                                            <Trash2 size={16} />
                                                        </button>
                                                    </div>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        );

                        const renderBranchCards = (items: Branch[]) => (
                            <div className="admin-cards-grid">
                                {items.map((b) => (
                                    <div key={b.id} className="admin-data-card animate-fade-in">
                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '10px' }}>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                                                <div style={{ width: '40px', height: '40px', borderRadius: '11px', overflow: 'hidden', background: 'var(--bg-color)', border: '1px solid var(--border-color)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                                                    {b.imageUrl ? (
                                                        <img src={b.imageUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                                                    ) : (
                                                        <MapPin size={16} color="var(--primary-color)" />
                                                    )}
                                                </div>
                                                <div style={{ minWidth: 0 }}>
                                                    <div style={{ fontSize: '14.5px', fontWeight: 800, color: 'var(--text-primary)' }}>{b.name}</div>
                                                    <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>{resolveBranchCity(b)}</div>
                                                </div>
                                            </div>
                                            <span style={{
                                                padding: '4px 10px',
                                                borderRadius: '999px',
                                                background: b.status === 'مفتوح' ? 'rgba(16, 185, 129, 0.1)' : b.status === 'تحت الصيانة' ? 'rgba(249, 115, 22, 0.1)' : 'rgba(239, 68, 68, 0.1)',
                                                color: b.status === 'مفتوح' ? 'var(--success)' : b.status === 'تحت الصيانة' ? '#f97316' : 'var(--error)',
                                                fontSize: '11.5px',
                                                fontWeight: 800,
                                                flexShrink: 0,
                                            }}>
                                                {b.status}
                                            </span>
                                        </div>
                                        <div style={{ fontSize: '12.5px', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                                            {b.address || '-'}
                                        </div>
                                        <div style={{ fontSize: '11.5px', fontWeight: 700, color: 'var(--primary-color)', background: 'rgba(37, 99, 235, 0.07)', padding: '5px 9px', borderRadius: '9px', width: 'fit-content' }}>
                                            {formatWorkingHoursLabel(b.workingHours, lang)}
                                        </div>
                                        <div style={{ display: 'flex', gap: '8px', paddingTop: '4px', borderTop: '1px solid var(--border-color)' }}>
                                            <button
                                                type="button"
                                                onClick={() => { setEditingBranch(b); setIsFormOpen(true); }}
                                                style={{ flex: 1, background: 'rgba(59, 130, 246, 0.1)', border: 'none', color: 'var(--primary-color)', padding: '8px 10px', borderRadius: '10px', fontSize: '12.5px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '5px', cursor: 'pointer' }}
                                            >
                                                <Edit2 size={14} /> تعديل
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => handleDelete(b.id, b.name)}
                                                style={{ background: 'rgba(239, 68, 68, 0.1)', border: 'none', color: 'var(--error)', padding: '8px 14px', borderRadius: '10px', fontSize: '12.5px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '5px', cursor: 'pointer' }}
                                            >
                                                <Trash2 size={14} /> حذف
                                            </button>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        );

                        if (!groupBranchesByCity) {
                            return adminViewMode === 'cards'
                                ? renderBranchCards(filteredBranches)
                                : renderBranchTable(filteredBranches);
                        }

                        const grouped = new Map<string, Branch[]>();
                        filteredBranches.forEach((b) => {
                            const city = resolveBranchCity(b);
                            const arr = grouped.get(city) || [];
                            arr.push(b);
                            grouped.set(city, arr);
                        });
                        const sortedCities = Array.from(grouped.entries()).sort((a, b) => a[0].localeCompare(b[0], 'ar'));

                        return (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                                {sortedCities.map(([city, cityItems]) => {
                                    const isCollapsed = !!collapsedCities[city];
                                    const openInCity = cityItems.filter((x) => x.status === 'مفتوح').length;
                                    return (
                                        <div key={city} className="city-accordion-card">
                                            <button
                                                type="button"
                                                onClick={() => setCollapsedCities((prev) => ({ ...prev, [city]: !prev[city] }))}
                                                className="city-accordion-header"
                                            >
                                                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                                                    <MapPin size={17} color="var(--primary-color)" />
                                                    <span style={{ fontWeight: 900, fontSize: '15px' }}>{city}</span>
                                                    <span style={{ fontSize: '11.5px', fontWeight: 800, padding: '2px 9px', borderRadius: '999px', background: 'rgba(37, 99, 235, 0.12)', color: 'var(--primary-color)' }}>
                                                        {cityItems.length} فرع
                                                    </span>
                                                    <span style={{ fontSize: '11.5px', fontWeight: 800, padding: '2px 9px', borderRadius: '999px', background: 'rgba(16, 185, 129, 0.12)', color: 'var(--success)' }}>
                                                        {openInCity} مفتوح
                                                    </span>
                                                </div>
                                                {isCollapsed ? <ChevronDown size={18} color="var(--text-secondary)" /> : <ChevronUp size={18} color="var(--text-secondary)" />}
                                            </button>
                                            {!isCollapsed && (
                                                <div style={{ padding: '12px' }}>
                                                    {adminViewMode === 'cards' ? renderBranchCards(cityItems) : renderBranchTable(cityItems)}
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        );
                    })()}
                </>
            )}

            {activeTab === 'categories' && (
                <div className="glass" style={{ padding: '1.5rem', borderRadius: '16px' }}>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '2rem' }}>
                        <input 
                            type="text" 
                            value={newCategoryName} 
                            onChange={(e) => setNewCategoryName(e.target.value)} 
                            placeholder="اسم القسم الجديد (مثلاً: كفرات)" 
                            style={{ flex: 1, minWidth: '200px', padding: '0.85rem', borderRadius: '10px', border: '1px solid var(--border-color)', background: 'var(--bg-color)' }} 
                        />
                        <label style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '0.85rem', borderRadius: '10px', border: '1px dashed var(--primary-color)', background: 'var(--surface-color)', color: 'var(--primary-color)', cursor: 'pointer', flex: 1, minWidth: '200px' }}>
                            <ImageIcon size={18} />
                            <span style={{ fontSize: '14px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {newCategoryFile ? newCategoryFile.name : 'صورة القسم (اختياري)'}
                            </span>
                            <input 
                                type="file" 
                                accept="image/*" 
                                style={{ display: 'none' }} 
                                onChange={(e) => {
                                    if (e.target.files && e.target.files[0]) {
                                        setNewCategoryFile(e.target.files[0]);
                                    }
                                }} 
                            />
                        </label>
                        <button 
                            onClick={handleAddCategory} 
                            disabled={isAddingCategory} 
                            style={{ background: 'var(--success)', color: 'white', padding: '0 2rem', height: '64px', borderRadius: '10px', border: 'none', fontWeight: 700, cursor: 'pointer', minWidth: '100px' }}
                        >
                            {isAddingCategory ? <Loader2 className="animate-spin" size={20} /> : 'إضافة'}
                        </button>
                    </div>
                    
                    {categories.length === 0 ? (
                        <div className="empty-state-container" style={{ padding: '3rem 0' }}>
                            <AlertCircle className="empty-state-icon" style={{ width: 40, height: 40 }} />
                            <div className="empty-state-title" style={{ fontSize: '1rem' }}>
                                {lang === 'ar' ? 'لا توجد تصنيفات حالياً' : 'No categories yet'}
                            </div>
                        </div>
                    ) : (
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '1.5rem' }}>
                            {categories.map(c => (
                                <div key={c.id} className="category-card animate-fade-in" style={{ 
                                    background: 'var(--surface-color)', 
                                    padding: '1.25rem', 
                                    borderRadius: '16px', 
                                    display: 'flex', 
                                    flexDirection: 'column', 
                                    gap: '1rem', 
                                    position: 'relative',
                                    border: '1px solid var(--border-color)',
                                    boxShadow: '0 4px 6px -1px rgba(0,0,0,0.1), 0 2px 4px -1px rgba(0,0,0,0.06)'
                                }}>
                                    <div style={{ position: 'absolute', top: '1rem', left: lang === 'ar' ? '1rem' : 'auto', right: lang !== 'ar' ? '1rem' : 'auto', display: 'flex', gap: '8px', zIndex: 10 }}>
                                        <button onClick={() => { 
                                    setEditingCategoryId(c.id); 
                                    setCategoryEditName(c.name); 
                                    setCategoryEditImageUrl(c.imageUrl || ''); 
                                    setCategoryEditFile(null);
                                }} style={{ background: 'var(--bg-color)', border: 'none', color: 'var(--primary-color)', cursor: 'pointer', padding: '6px', borderRadius: '8px', boxShadow: '0 2px 4px rgba(0,0,0,0.1)' }}><Edit2 size={14} /></button>
                                        <button onClick={() => handleDeleteCategory(c.id, c.name)} style={{ background: 'var(--bg-color)', border: 'none', color: 'var(--error)', cursor: 'pointer', padding: '6px', borderRadius: '8px', boxShadow: '0 2px 4px rgba(0,0,0,0.1)' }}><Trash2 size={14} /></button>
                                    </div>
                                    
                                    {editingCategoryId === c.id ? (
                                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', marginTop: '2rem' }}>
                                            <input value={categoryEditName} onChange={e => setCategoryEditName(e.target.value)} style={{ padding: '10px', borderRadius: '8px', border: '1px solid var(--primary-color)', background: 'var(--bg-color)', outline: 'none' }} placeholder="اسم القسم" />
                                            <label style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '10px', borderRadius: '8px', border: '1px dashed var(--primary-color)', background: 'var(--surface-color)', color: 'var(--primary-color)', cursor: 'pointer' }}>
                                                <ImageIcon size={16} />
                                                <span style={{ fontSize: '14.5px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                                    {categoryEditFile ? categoryEditFile.name : (categoryEditImageUrl ? 'تغيير الصورة' : 'إرفاق صورة')}
                                                </span>
                                                <input 
                                                    type="file" 
                                                    accept="image/*" 
                                                    style={{ display: 'none' }} 
                                                    onChange={(e) => {
                                                        if (e.target.files && e.target.files[0]) {
                                                            setCategoryEditFile(e.target.files[0]);
                                                        }
                                                    }} 
                                                />
                                            </label>
                                            <div style={{ display: 'flex', gap: '0.5rem' }}>
                                                <button onClick={() => handleUpdateCategory(c.id)} style={{ flex: 1, border: 'none', background: 'var(--success)', color: 'white', padding: '8px', borderRadius: '8px', cursor: 'pointer' }}><Check size={18} /></button>
                                                <button onClick={() => setEditingCategoryId(null)} style={{ flex: 1, border: 'none', background: 'var(--error)', color: 'white', padding: '8px', borderRadius: '8px', cursor: 'pointer' }}><CloseIcon size={18} /></button>
                                            </div>
                                        </div>
                                    ) : (
                                        <>
                                            <div onClick={() => setActiveTab('branches')} style={{ height: '140px', borderRadius: '12px', background: 'var(--bg-color)', display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', cursor: 'pointer' }}>
                                                {c.imageUrl ? (
                                                    <img src={c.imageUrl} alt={c.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                                                ) : (
                                                    <Layers size={48} color="var(--primary-color)" style={{ opacity: 0.5 }} />
                                                )}
                                            </div>
                                            <div style={{ textAlign: 'center', display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 'auto' }}>
                                                <h3 style={{ margin: 0, fontSize: '1.2rem', fontWeight: 800 }}>{c.name}</h3>
                                                <span style={{ background: 'rgba(59, 130, 246, 0.1)', color: 'var(--primary-color)', padding: '6px 14px', borderRadius: '20px', fontSize: '0.85rem', fontWeight: 700 }}>
                                                    {getBranchCountByCategory(c.name)} فرع
                                                </span>
                                            </div>
                                        </>
                                    )}
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            )}

            {activeTab === 'companies' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
                    {/* Add Company Card */}
                    <div className="glass" style={{ padding: '1.5rem', borderRadius: '16px' }}>
                        <h3 style={{ margin: '0 0 16px', fontSize: '1.2rem', fontWeight: 800 }}>➕ إضافة حساب شركة جديد</h3>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px', marginBottom: '16px' }}>
                            <input 
                                type="text"
                                placeholder="اسم الشركة (مثال: أرامكو)"
                                value={newCompanyName}
                                onChange={(e) => setNewCompanyName(e.target.value)}
                                style={{ padding: '12px', borderRadius: '10px', border: '1px solid var(--border-color)', background: 'var(--bg-color)', color: 'var(--text-primary)' }}
                            />
                            <input 
                                type="text"
                                placeholder="رقم الجوال (اختياري)"
                                value={newCompanyPhone}
                                onChange={(e) => setNewCompanyPhone(e.target.value)}
                                style={{ padding: '12px', borderRadius: '10px', border: '1px solid var(--border-color)', background: 'var(--bg-color)', color: 'var(--text-primary)' }}
                            />
                            <input 
                                type="text"
                                placeholder="المسؤول/المدير (اختياري)"
                                value={newCompanyManager}
                                onChange={(e) => setNewCompanyManager(e.target.value)}
                                style={{ padding: '12px', borderRadius: '10px', border: '1px solid var(--border-color)', background: 'var(--bg-color)', color: 'var(--text-primary)' }}
                            />
                            <input 
                                type="text"
                                placeholder="اسم المستخدم للدخول (مطلوب)"
                                value={newCompanyUsername}
                                onChange={(e) => setNewCompanyUsername(e.target.value)}
                                style={{ padding: '12px', borderRadius: '10px', border: '1px solid var(--border-color)', background: 'var(--bg-color)', color: 'var(--text-primary)' }}
                            />
                            <input 
                                type="text"
                                placeholder="كلمة المرور (مطلوب)"
                                value={newCompanyPassword}
                                onChange={(e) => setNewCompanyPassword(e.target.value)}
                                style={{ padding: '12px', borderRadius: '10px', border: '1px solid var(--border-color)', background: 'var(--bg-color)', color: 'var(--text-primary)' }}
                            />
                        </div>
                        <button 
                            onClick={handleAddCompany}
                            disabled={isAddingCompany}
                            style={{ background: 'var(--success)', color: 'white', padding: '12px 24px', borderRadius: '10px', border: 'none', fontWeight: 700, cursor: 'pointer', display: 'block', width: 'fit-content' }}
                        >
                            {isAddingCompany ? <Loader2 className="animate-spin" size={18} /> : 'إضافة الشركة ببيانات الدخول'}
                        </button>
                    </div>

                    {/* Companies List Table (Desktop) */}
                    <div className="responsive-table-container glass desktop-table-only">
                        <table className="admin-table">
                            <thead>
                                <tr>
                                    <th>اسم الشركة</th>
                                    <th>اسم المستخدم</th>
                                    <th>كلمة المرور</th>
                                    <th>رقم الجوال</th>
                                    <th>المسؤول</th>
                                    <th>تاريخ التسجيل</th>
                                    <th>الإجراءات</th>
                                </tr>
                            </thead>
                            <tbody>
                                {companies.length === 0 ? (
                                    <tr>
                                        <td colSpan={7} style={{ textAlign: 'center', padding: '2.5rem', color: 'var(--text-secondary)' }}>
                                            لا توجد شركات مسجلة حالياً.
                                        </td>
                                    </tr>
                                ) : (
                                    companies.map(c => (
                                        <tr key={c.id}>
                                            <td style={{ fontWeight: 700 }}>{c.name}</td>
                                            <td style={{ fontFamily: 'monospace', color: 'var(--primary-color)', fontWeight: 600 }}>{c.username || '-'}</td>
                                            <td style={{ fontFamily: 'monospace' }}>{c.password || '-'}</td>
                                            <td>{c.phone || '-'}</td>
                                            <td>{c.managerName || '-'}</td>
                                            <td style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                                                {new Date(c.createdAt).toLocaleDateString('ar-SA')}
                                            </td>
                                            <td>
                                                <button 
                                                    onClick={() => navigate(`/admin/company-invoices/${c.id}`)}
                                                    style={{ background: 'rgba(59, 130, 246, 0.1)', border: 'none', color: 'var(--primary-color)', cursor: 'pointer', padding: '6px 12px', borderRadius: '8px', fontSize: '12px', fontWeight: 700, marginInlineEnd: '8px' }}
                                                >
                                                    <FileText size={14} style={{ display: 'inline', marginInlineEnd: '4px' }} /> الفواتير
                                                </button>
                                                <button 
                                                    onClick={() => openManageHiddenBranchesModal(c)}
                                                    style={{ background: 'rgba(245, 158, 11, 0.1)', border: 'none', color: 'var(--accent-orange)', cursor: 'pointer', padding: '6px 12px', borderRadius: '8px', fontSize: '12px', fontWeight: 700, marginInlineEnd: '8px' }}
                                                >
                                                    <Settings size={14} style={{ display: 'inline', marginInlineEnd: '4px' }} /> إخفاء الفروع
                                                </button>
                                                <button 
                                                    onClick={() => handleDeleteCompany(c.id, c.name)} 
                                                    style={{ background: 'rgba(239, 68, 68, 0.1)', border: 'none', color: 'var(--error)', cursor: 'pointer', padding: '6px 12px', borderRadius: '8px', fontSize: '12px', fontWeight: 700 }}
                                                >
                                                    <Trash2 size={14} style={{ display: 'inline', marginInlineEnd: '4px' }} /> حذف
                                                </button>
                                            </td>
                                        </tr>
                                    ))
                                )}
                            </tbody>
                        </table>
                    </div>

                    {/* Companies Cards (Mobile) */}
                    <div className="mobile-cards-list">
                        {companies.length === 0 ? (
                            <div className="mobile-data-card" style={{ textAlign: 'center', color: 'var(--text-secondary)', padding: '2rem' }}>
                                لا توجد شركات مسجلة حالياً.
                            </div>
                        ) : (
                            companies.map(c => (
                                <div key={c.id} className="mobile-data-card">
                                    <div className="mobile-card-header">
                                        <span style={{ fontWeight: 800, fontSize: '15px' }}>{c.name}</span>
                                        <span style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
                                            {new Date(c.createdAt).toLocaleDateString('ar-SA')}
                                        </span>
                                    </div>
                                    <div className="mobile-card-row">
                                        <span className="mobile-card-label">اسم المستخدم</span>
                                        <span className="mobile-card-val" style={{ fontFamily: 'monospace', color: 'var(--primary-color)' }}>{c.username || '-'}</span>
                                    </div>
                                    <div className="mobile-card-row">
                                        <span className="mobile-card-label">كلمة المرور</span>
                                        <span className="mobile-card-val" style={{ fontFamily: 'monospace' }}>{c.password || '-'}</span>
                                    </div>
                                    <div className="mobile-card-row">
                                        <span className="mobile-card-label">الجوال / المسؤول</span>
                                        <span className="mobile-card-val">{c.phone || '-'} {c.managerName ? `• ${c.managerName}` : ''}</span>
                                    </div>
                                    <div className="mobile-card-actions">
                                        <button
                                            onClick={() => navigate(`/admin/company-invoices/${c.id}`)}
                                            style={{ flex: 1, background: 'rgba(59, 130, 246, 0.1)', border: 'none', color: 'var(--primary-color)', padding: '9px 10px', borderRadius: '10px', fontSize: '12.5px', fontWeight: 700 }}
                                        >
                                            <FileText size={14} /> الفواتير
                                        </button>
                                        <button
                                            onClick={() => openManageHiddenBranchesModal(c)}
                                            style={{ flex: 1, background: 'rgba(245, 158, 11, 0.1)', border: 'none', color: 'var(--accent-orange)', padding: '9px 10px', borderRadius: '10px', fontSize: '12.5px', fontWeight: 700 }}
                                        >
                                            <Settings size={14} /> الفروع
                                        </button>
                                        <button
                                            onClick={() => handleDeleteCompany(c.id, c.name)}
                                            style={{ background: 'rgba(239, 68, 68, 0.1)', border: 'none', color: 'var(--error)', padding: '9px 12px', borderRadius: '10px', fontSize: '12.5px', fontWeight: 700 }}
                                            aria-label="حذف"
                                        >
                                            <Trash2 size={14} />
                                        </button>
                                    </div>
                                </div>
                            ))
                        )}
                    </div>
                </div>
            )}

            
            {activeTab === 'workers' && (
                <WorkersView branches={branches} />
            )}

            {activeTab === 'expenses' && (
                <ExpensesReportView />
            )}
            {activeTab === 'debts' && (
                <WorkersDebtsView />
            )}
            
            {activeTab === 'safes' && (
                <SafeView role="admin" branches={branches} />
            )}
            
            {activeTab === 'bus_safes' && (
                <BusSafeView role="admin" branches={branches} />
            )}
            
            {activeTab === 'requests' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                    {/* Filters & Export Header */}
                    <div className="admin-header-row" style={{ margin: 0, gap: '12px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                            <h2 style={{ fontSize: '1.45rem', fontWeight: 900, margin: 0 }}>سجل طلبات الصيانة العام</h2>
                            <span style={{ background: 'rgba(37, 99, 235, 0.1)', color: 'var(--primary-color)', padding: '4px 12px', borderRadius: '999px', fontSize: '0.82rem', fontWeight: 800 }}>
                                {requests.length} طلب
                            </span>
                        </div>
                        <div className="admin-actions" style={{ display: 'flex', gap: '0.65rem', flexWrap: 'wrap', alignItems: 'center' }}>
                            <div style={{ position: 'relative', flex: '1 1 220px' }}>
                                <Search style={{ position: 'absolute', right: '12px', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }} size={16} color="var(--text-secondary)" />
                                <input 
                                    type="text" 
                                    placeholder="بحث برقم اللوحة أو رقم الطلب..." 
                                    value={requestSearch} 
                                    onChange={(e) => setRequestSearch(e.target.value)} 
                                    style={{ 
                                        padding: '10px 38px 10px 12px', 
                                        borderRadius: '12px', 
                                        border: '1px solid var(--border-color)', 
                                        width: '100%',
                                        height: '42px',
                                        background: 'var(--surface-color)',
                                        fontSize: '14px'
                                    }} 
                                />
                            </div>
                            <select 
                                value={requestStatusFilter}
                                onChange={(e) => setRequestStatusFilter(e.target.value as 'all' | 'active' | 'completed')}
                                style={{
                                    padding: '10px 14px',
                                    borderRadius: '12px',
                                    border: '1px solid var(--border-color)',
                                    background: 'var(--surface-color)',
                                    color: 'var(--text-primary)',
                                    fontSize: '13.5px',
                                    fontWeight: 700,
                                    outline: 'none',
                                    height: '42px'
                                }}
                            >
                                <option value="all">كل الحالات</option>
                                <option value="active">نشطة (قيد الانتظار)</option>
                                <option value="transferred">محولة (عامة)</option>
                                <option value="completed">مكتملة ومستلمة</option>
                                <option value="rejected">مرفوضة</option>
                            </select>
                            <button 
                                type="button"
                                onClick={() => setIsAdminCreatingRequest(true)}
                                style={{ 
                                    background: 'var(--grad-primary)', 
                                    color: 'white', 
                                    padding: '0 16px', 
                                    borderRadius: '12px', 
                                    border: 'none', 
                                    fontWeight: 800, 
                                    cursor: 'pointer', 
                                    display: 'inline-flex', 
                                    alignItems: 'center', 
                                    gap: '6px',
                                    fontSize: '13.5px',
                                    height: '42px',
                                    boxShadow: '0 6px 16px rgba(37, 99, 235, 0.24)'
                                }}
                            >
                                <Plus size={16} /> <span>إنشاء طلب لشركة</span>
                            </button>
                            <button 
                                type="button"
                                onClick={() => setIsExportRequestsModalOpen(true)} 
                                style={{ 
                                    background: 'rgba(16, 185, 129, 0.12)', 
                                    color: 'var(--success)', 
                                    padding: '0 14px', 
                                    borderRadius: '12px', 
                                    border: '1px solid rgba(16, 185, 129, 0.3)', 
                                    fontWeight: 800, 
                                    cursor: 'pointer', 
                                    display: 'inline-flex', 
                                    alignItems: 'center', 
                                    gap: '6px',
                                    fontSize: '13.5px',
                                    height: '42px'
                                }}
                            >
                                <FileDown size={16} />
                                <span>تصدير الطلبات</span>
                            </button>
                            <div className="admin-view-controls">
                                <button
                                    type="button"
                                    onClick={() => handleChangeViewMode('cards')}
                                    className={`admin-pill-chip ${adminViewMode === 'cards' ? 'active' : ''}`}
                                    style={{ height: '42px' }}
                                >
                                    <LayoutGrid size={14} /> بطاقات
                                </button>
                                <button
                                    type="button"
                                    onClick={() => handleChangeViewMode('table')}
                                    className={`admin-pill-chip ${adminViewMode === 'table' ? 'active' : ''}`}
                                    style={{ height: '42px' }}
                                >
                                    <List size={14} /> جدول مضغوط
                                </button>
                            </div>
                        </div>
                    </div>

                    {(() => {
                        const filtered = requests.filter(r => {
                            const matchesQuery = r.plateNumber.toLowerCase().includes(requestSearch.toLowerCase()) || r.id.toLowerCase().includes(requestSearch.toLowerCase());
                            const matchesStatus = requestStatusFilter === 'all' || r.status === requestStatusFilter;
                            return matchesQuery && matchesStatus;
                        });
                        const getBranchNamesStr = (ids: string[]) => {
                            if (!ids || ids.includes('all')) return 'الكل';
                            return ids.map(id => branches.find(b => b.id === id)?.name || id).join('، ');
                        };

                        if (adminViewMode === 'cards') {
                            return filtered.length === 0 ? (
                                <div className="mobile-data-card" style={{ textAlign: 'center', color: 'var(--text-secondary)', padding: '2rem' }}>
                                    لا توجد طلبات مطابقة للبحث.
                                </div>
                            ) : (
                                <div className="admin-cards-grid">
                                    {filtered.map(r => {
                                        const info = getServiceRequestStatusInfo(r.status);
                                        return (
                                            <div key={r.id} className="admin-data-card">
                                                <div className="mobile-card-header">
                                                    <div>
                                                        <div style={{ fontWeight: 900, fontSize: '14.5px', color: 'var(--primary-color)' }}>#{r.id}</div>
                                                        <div style={{ fontWeight: 800, fontSize: '13.5px', marginTop: '2px' }}>{r.companyName} • {r.plateNumber}</div>
                                                    </div>
                                                    <span style={{ padding: '4px 10px', borderRadius: '8px', background: info.bgRgba, color: info.color, fontSize: '11.5px', fontWeight: 800, whiteSpace: 'nowrap' }}>
                                                        {info.label}
                                                    </span>
                                                </div>
                                                <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)', lineHeight: 1.45 }}>
                                                    {r.serviceDescription}
                                                </div>
                                                <div className="mobile-card-row">
                                                    <span className="mobile-card-label">الفروع الموجهة</span>
                                                    <span className="mobile-card-val" style={{ color: 'var(--primary-color)' }}>{getBranchNamesStr(r.targetBranchIds)}</span>
                                                </div>
                                                <div className="mobile-card-row">
                                                    <span className="mobile-card-label">الفرع المنفّذ</span>
                                                    <span className="mobile-card-val">{r.branchName || '—'}</span>
                                                </div>
                                                <div className="mobile-card-row">
                                                    <span className="mobile-card-label">التاريخ</span>
                                                    <span className="mobile-card-val" style={{ fontSize: '11.5px', color: 'var(--text-secondary)' }}>
                                                        {new Date(r.createdAt).toLocaleString('ar-SA')}
                                                    </span>
                                                </div>
                                                {r.status === 'rejected' && r.rejectionReason && (
                                                    <div style={{ fontSize: '12px', color: 'var(--error)', background: 'rgba(239,68,68,0.08)', padding: '6px 10px', borderRadius: '8px' }}>
                                                        سبب الرفض: {r.rejectionReason}
                                                    </div>
                                                )}
                                                {r.rating && (
                                                    <div className="mobile-card-row">
                                                        <span className="mobile-card-label">التقييم</span>
                                                        <span className="mobile-card-val" style={{ color: '#eab308' }}>
                                                            {'★'.repeat(r.rating)}{'☆'.repeat(5 - r.rating)} {r.ratingComment ? `— ${r.ratingComment}` : ''}
                                                        </span>
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>
                            );
                        }

                        return (
                            <div className="admin-compact-wrap">
                                <table className="admin-table" style={{ minWidth: '860px' }}>
                                    <thead>
                                        <tr>
                                            <th>رقم الطلب</th>
                                            <th>الشركة</th>
                                            <th>رقم اللوحة</th>
                                            <th>الخدمة المطلوبة</th>
                                            <th>الفروع الموجهة</th>
                                            <th>الحالة</th>
                                            <th>تاريخ الإنشاء</th>
                                            <th>تاريخ التنفيذ</th>
                                            <th>الفرع المنفذ</th>
                                            <th>التقييم</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {filtered.length === 0 ? (
                                            <tr>
                                                <td colSpan={10} style={{ textAlign: 'center', padding: '2.5rem', color: 'var(--text-secondary)' }}>
                                                    لا توجد طلبات مطابقة للبحث.
                                                </td>
                                            </tr>
                                        ) : filtered.map(r => (
                                            <tr key={r.id}>
                                                <td style={{ fontWeight: 800, color: 'var(--primary-color)' }}>{r.id}</td>
                                                <td style={{ fontWeight: 700 }}>{r.companyName}</td>
                                                <td style={{ fontWeight: 700 }}>{r.plateNumber}</td>
                                                <td style={{ fontSize: '14px' }}>{r.serviceDescription}</td>
                                                <td style={{ fontSize: '12px', color: 'var(--primary-color)', fontWeight: 600 }}>
                                                    {getBranchNamesStr(r.targetBranchIds)}
                                                </td>
                                                <td>
                                                    {(() => {
                                                        const info = getServiceRequestStatusInfo(r.status);
                                                        return (
                                                            <span style={{ padding: '4px 10px', borderRadius: '8px', background: info.bgRgba, color: info.color, fontSize: '0.75rem', fontWeight: 800 }}>
                                                                {info.label}
                                                            </span>
                                                        );
                                                    })()}
                                                    {r.status === 'rejected' && r.rejectionReason && (
                                                        <div style={{ fontSize: '10px', color: 'var(--error)', marginTop: '4px', maxWidth: '150px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={r.rejectionReason}>
                                                            السبب: {r.rejectionReason}
                                                        </div>
                                                    )}
                                                </td>
                                                <td style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
                                                    {new Date(r.createdAt).toLocaleString('ar-SA')}
                                                </td>
                                                <td style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
                                                    {r.completedAt ? new Date(r.completedAt).toLocaleString('ar-SA') : '-'}
                                                </td>
                                                <td style={{ fontWeight: 700, fontSize: '14px' }}>{r.branchName || '-'}</td>
                                                <td>
                                                    {r.rating ? (
                                                        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '2px' }}>
                                                            <div style={{ display: 'flex', gap: '2px', color: '#eab308' }}>
                                                                {[1, 2, 3, 4, 5].map(star => (
                                                                    <span key={star} style={{ fontSize: '14px' }}>
                                                                        {star <= r.rating! ? '★' : '☆'}
                                                                    </span>
                                                                ))}
                                                            </div>
                                                            {r.ratingComment && (
                                                                <span style={{ fontSize: '10px', color: 'var(--text-secondary)', maxWidth: '120px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={r.ratingComment}>
                                                                    {r.ratingComment}
                                                                </span>
                                                            )}
                                                        </div>
                                                    ) : (
                                                        <span style={{ color: 'var(--text-secondary)', fontSize: '12px' }}>-</span>
                                                    )}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        );
                    })()}

                    {/* Admin B2B Order Creation Modal */}
                    {isAdminCreatingRequest && (
                        <div style={{
                            position: 'fixed',
                            top: 0, left: 0, right: 0, bottom: 0,
                            background: 'rgba(0,0,0,0.6)',
                            backdropFilter: 'blur(10px)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            zIndex: 10000,
                            padding: '16px',
                            direction: 'rtl'
                        }}>
                            <div className="glass animate-scale-up" style={{
                                background: 'var(--surface-color)',
                                border: '1px solid var(--border-color)',
                                borderRadius: '24px',
                                width: '100%',
                                maxWidth: '500px',
                                padding: '24px',
                                position: 'relative',
                                boxShadow: '0 20px 40px rgba(0,0,0,0.3)',
                                textAlign: 'right'
                            }}>
                                <button 
                                    onClick={() => setIsAdminCreatingRequest(false)}
                                    style={{
                                        position: 'absolute',
                                        top: '16px',
                                        right: '16px',
                                        background: 'rgba(255,255,255,0.05)',
                                        border: '1px solid var(--border-color)',
                                        borderRadius: '50%',
                                        width: '36px',
                                        height: '36px',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        color: 'var(--text-primary)',
                                        cursor: 'pointer'
                                    }}
                                >
                                    <CloseIcon size={18} />
                                </button>

                                <h3 style={{ margin: '0 0 8px', fontSize: '1.25rem', fontWeight: 800, color: 'var(--primary-color)' }}>
                                    ➕ إنشاء طلب صيانة بالنيابة عن شركة
                                </h3>
                                <p style={{ margin: '0 0 20px', fontSize: '14.5px', color: 'var(--text-secondary)' }}>
                                    يمكنك تعبئة هذا النموذج لرفع طلب مركبة لشركة مفوض عنها مباشرة.
                                </p>

                                <form onSubmit={handleAdminCreateRequest} style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
                                    {/* Company Selector */}
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                        <label style={{ fontWeight: 700, fontSize: '14.5px', color: 'var(--text-secondary)' }}>🏢 الشركة صاحبة الطلب:</label>
                                        <select
                                            value={adminSelectedCompanyId}
                                            onChange={(e) => setAdminSelectedCompanyId(e.target.value)}
                                            style={{
                                                padding: '12px 14px',
                                                borderRadius: '12px',
                                                border: '2px solid var(--border-color)',
                                                background: 'var(--bg-color)',
                                                color: 'var(--text-primary)',
                                                fontSize: '14px',
                                                fontWeight: 600,
                                                outline: 'none',
                                                transition: 'all 0.3s ease'
                                            }}
                                            onFocus={(e) => {
                                                e.target.style.borderColor = 'var(--primary-color)';
                                            }}
                                            onBlur={(e) => {
                                                e.target.style.borderColor = 'var(--border-color)';
                                            }}
                                        >
                                            <option value="">-- اختر الشركة --</option>
                                            {companies.map(c => (
                                                <option key={c.id} value={c.id}>{c.name}</option>
                                            ))}
                                        </select>
                                    </div>

                                    {/* Inputs Grid */}
                                    <div className="actions-grid">
                                        {/* Plate Number */}
                                        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                            <label style={{ fontWeight: 700, fontSize: '14.5px', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '4px' }}>
                                                <Car size={14} /> رقم لوحة السيارة:
                                            </label>
                                            <input 
                                                type="text" 
                                                placeholder="أ ب ج 1 2 3"
                                                value={adminPlateNumber}
                                                onChange={(e) => setAdminPlateNumber(e.target.value)}
                                                style={{
                                                    padding: '12px 14px',
                                                    borderRadius: '12px',
                                                    border: '2px solid var(--border-color)',
                                                    background: 'var(--bg-color)',
                                                    color: 'var(--text-primary)',
                                                    fontSize: '14.5px',
                                                    fontWeight: 700,
                                                    outline: 'none',
                                                    transition: 'all 0.3s ease'
                                                }}
                                                onFocus={(e) => {
                                                    e.target.style.borderColor = 'var(--primary-color)';
                                                }}
                                                onBlur={(e) => {
                                                    e.target.style.borderColor = 'var(--border-color)';
                                                }}
                                            />
                                        </div>
                                        {/* Service Description */}
                                        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                            <label style={{ fontWeight: 700, fontSize: '14.5px', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '4px' }}>
                                                <Wrench size={14} /> الخدمة المطلوبة:
                                            </label>
                                            <input 
                                                type="text" 
                                                placeholder="مثال: غيار زيت"
                                                value={adminServiceDescription}
                                                onChange={(e) => setAdminServiceDescription(e.target.value)}
                                                style={{
                                                    padding: '12px 14px',
                                                    borderRadius: '12px',
                                                    border: '2px solid var(--border-color)',
                                                    background: 'var(--bg-color)',
                                                    color: 'var(--text-primary)',
                                                    fontSize: '14.5px',
                                                    fontWeight: 700,
                                                    outline: 'none',
                                                    transition: 'all 0.3s ease'
                                                }}
                                                onFocus={(e) => {
                                                    e.target.style.borderColor = 'var(--primary-color)';
                                                }}
                                                onBlur={(e) => {
                                                    e.target.style.borderColor = 'var(--border-color)';
                                                }}
                                            />
                                        </div>
                                    </div>

                                    {/* Branch Selector Chip Grid */}
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                        <label style={{ fontWeight: 800, fontSize: '14.5px', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                            <MapPin size={16} color="var(--primary-color)" /> الفروع الموجه إليها الطلب:
                                        </label>

                                        {/* Search Filter Input */}
                                        <div style={{ position: 'relative', display: 'flex', alignItems: 'center', maxWidth: '100%', marginBottom: '4px' }}>
                                            <Search style={{ position: 'absolute', right: '12px', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }} size={15} color="var(--text-secondary)" />
                                            <input
                                                type="text"
                                                placeholder="ابحث عن فرع..."
                                                value={adminBranchSearch}
                                                onChange={(e) => setAdminBranchSearch(e.target.value)}
                                                style={{
                                                    padding: '8px 36px 8px 36px',
                                                    borderRadius: '10px',
                                                    border: '1.5px solid var(--border-color)',
                                                    background: 'var(--bg-color)',
                                                    color: 'var(--text-primary)',
                                                    fontSize: '14.5px',
                                                    fontWeight: 600,
                                                    width: '100%',
                                                    outline: 'none',
                                                    transition: 'all 0.3s ease'
                                                }}
                                                onFocus={(e) => {
                                                    e.target.style.borderColor = 'var(--primary-color)';
                                                    e.target.style.boxShadow = '0 0 0 3px rgba(59, 130, 246, 0.1)';
                                                }}
                                                onBlur={(e) => {
                                                    e.target.style.borderColor = 'var(--border-color)';
                                                    e.target.style.boxShadow = 'none';
                                                }}
                                            />
                                            {adminBranchSearch && (
                                                <button
                                                    type="button"
                                                    onClick={() => setAdminBranchSearch('')}
                                                    style={{ 
                                                        position: 'absolute', 
                                                        left: '12px', 
                                                        background: 'none', 
                                                        border: 'none', 
                                                        cursor: 'pointer', 
                                                        padding: 0,
                                                        display: 'flex',
                                                        alignItems: 'center',
                                                        justifyContent: 'center'
                                                    }}
                                                >
                                                    <CloseIcon size={15} color="var(--text-secondary)" />
                                                </button>
                                            )}
                                        </div>
                                        
                                        <div style={{ 
                                             maxHeight: '260px', 
                                             overflowY: 'auto', 
                                             padding: '10px', 
                                             border: '1px solid var(--border-color)', 
                                             borderRadius: '16px', 
                                             background: 'rgba(0,0,0,0.02)',
                                             display: 'grid', 
                                             gridTemplateColumns: 'repeat(auto-fill, minmax(130px, 1fr))', 
                                             gap: '10px', 
                                             marginTop: '4px',
                                             scrollbarWidth: 'thin'
                                         }}>
                                            {/* "All" Option Badge */}
                                            {(!adminBranchSearch || 'جميع الفروع (الكل)'.includes(adminBranchSearch)) && (
                                                <button
                                                    type="button"
                                                    onClick={() => setAdminTargetBranchIds(['all'])}
                                                    style={{
                                                        padding: '10px 16px',
                                                        borderRadius: '12px',
                                                        fontSize: '12.5px',
                                                        fontWeight: 800,
                                                        cursor: 'pointer',
                                                        border: '2px solid ' + (adminTargetBranchIds.includes('all') ? 'var(--primary-color)' : 'var(--border-color)'),
                                                        background: adminTargetBranchIds.includes('all') ? 'linear-gradient(135deg, rgba(59, 130, 246, 0.12) 0%, rgba(37, 99, 235, 0.06) 100%)' : 'var(--bg-color)',
                                                        color: adminTargetBranchIds.includes('all') ? 'var(--primary-color)' : 'var(--text-primary)',
                                                        boxShadow: adminTargetBranchIds.includes('all') ? '0 6px 14px -4px rgba(59, 130, 246, 0.25)' : 'none',
                                                        transform: adminTargetBranchIds.includes('all') ? 'scale(1.02)' : 'none',
                                                        transition: 'all 0.2s cubic-bezier(0.16, 1, 0.3, 1)',
                                                        userSelect: 'none',
                                                        display: 'flex',
                                                        alignItems: 'center',
                                                        justifyContent: 'center',
                                                        gap: '6px'
                                                    }}
                                                >
                                                    <Globe size={14} />
                                                    <span>جميع الفروع (الكل)</span>
                                                    {adminTargetBranchIds.includes('all') && <Check size={14} strokeWidth={3} />}
                                                </button>
                                            )}

                                            {/* Individual Branch Badges */}
                                            {(() => {
                                                const compObj = companies.find(c => c.id === adminSelectedCompanyId);
                                                const visibleBranches = branches.filter(b => !compObj?.hiddenBranchIds?.includes(b.id));
                                                const sorted = [...visibleBranches].sort((a, b) => getAdminBranchScore(b.id) - getAdminBranchScore(a.id));
                                                const filtered = sorted.filter(b => b.name.toLowerCase().includes(adminBranchSearch.toLowerCase()));
                                                return filtered.map(b => {
                                                    const isSelected = adminTargetBranchIds.includes(b.id);
                                                    const score = getAdminBranchScore(b.id);
                                                    const isTopUsed = score > 0;
                                                    return (
                                                        <button
                                                            key={b.id}
                                                            type="button"
                                                            onClick={() => {
                                                                if (adminTargetBranchIds.includes('all')) {
                                                                    setAdminTargetBranchIds([b.id]);
                                                                } else {
                                                                    if (isSelected) {
                                                                        const filteredIds = adminTargetBranchIds.filter(id => id !== b.id);
                                                                        setAdminTargetBranchIds(filteredIds.length === 0 ? ['all'] : filteredIds);
                                                                    } else {
                                                                        setAdminTargetBranchIds([...adminTargetBranchIds, b.id]);
                                                                    }
                                                                }
                                                            }}
                                                            style={{
                                                                padding: '10px 16px',
                                                                borderRadius: '12px',
                                                                fontSize: '12.5px',
                                                                fontWeight: 800,
                                                                cursor: 'pointer',
                                                                border: '2px solid ' + (isSelected ? 'var(--primary-color)' : 'var(--border-color)'),
                                                                background: isSelected ? 'linear-gradient(135deg, rgba(59, 130, 246, 0.12) 0%, rgba(37, 99, 235, 0.06) 100%)' : 'var(--bg-color)',
                                                                color: isSelected ? 'var(--primary-color)' : 'var(--text-primary)',
                                                                boxShadow: isSelected ? '0 6px 14px -4px rgba(59, 130, 246, 0.25)' : 'none',
                                                                transform: isSelected ? 'scale(1.02)' : 'none',
                                                                transition: 'all 0.2s cubic-bezier(0.16, 1, 0.3, 1)',
                                                                userSelect: 'none',
                                                                display: 'flex',
                                                                flexDirection: 'column',
                                                                alignItems: 'center',
                                                                justifyContent: 'center',
                                                                gap: '4px'
                                                            }}
                                                    >
                                                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', width: '100%', justifyContent: 'center' }}>
                                                            <MapPin size={14} color={isSelected ? 'var(--primary-color)' : 'var(--text-secondary)'} />
                                                            <span>{b.name}</span>
                                                            {isSelected && <Check size={14} strokeWidth={3} style={{ marginLeft: 'auto' }} />}
                                                        </div>
                                                        {isTopUsed && (
                                                            <span style={{ 
                                                                fontSize: '8.5px', 
                                                                background: isSelected ? 'rgba(245, 158, 11, 0.25)' : 'rgba(245, 158, 11, 0.12)', 
                                                                color: 'var(--accent-orange)', 
                                                                padding: '2px 6px', 
                                                                borderRadius: '4px', 
                                                                display: 'inline-flex', 
                                                                alignItems: 'center', 
                                                                gap: '2px', 
                                                                fontWeight: 800,
                                                                marginTop: '1px'
                                                            }}>
                                                                <Flame size={8} fill="var(--accent-orange)" /> مفضل
                                                            </span>
                                                        )}
                                                    </button>
                                                );
                                            });
                                         })()}
                                         </div>
                                        <span style={{ fontSize: '11.5px', color: 'var(--text-secondary)', marginTop: '6px', display: 'block' }}>
                                            * يمكنك توجيه الطلب لجميع الفروع بالضغط على "جميع الفروع (الكل)"، أو تحديد فروع معينة بلمسها مباشرة لتفعيلها أو إلغائها.
                                        </span>
                                    </div>

                                    <div style={{ display: 'flex', gap: '12px', marginTop: '10px' }}>
                                        <button
                                            type="submit"
                                            disabled={isAdminSubmittingRequest}
                                            style={{
                                                flex: 1,
                                                background: 'var(--primary-color)',
                                                color: 'white',
                                                border: 'none',
                                                padding: '12px 16px',
                                                borderRadius: '12px',
                                                fontWeight: 800,
                                                fontSize: '14px',
                                                cursor: 'pointer',
                                                display: 'flex',
                                                alignItems: 'center',
                                                justifyContent: 'center',
                                                gap: '8px',
                                                boxShadow: '0 4px 12px rgba(59, 130, 246, 0.2)'
                                            }}
                                        >
                                            {isAdminSubmittingRequest ? 'جاري الحفظ والإنشاء...' : 'إرسال وإنشاء الطلب'}
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setIsAdminCreatingRequest(false)}
                                            style={{
                                                flex: 1,
                                                background: 'rgba(255,255,255,0.05)',
                                                border: '1px solid var(--border-color)',
                                                color: 'var(--text-primary)',
                                                padding: '12px 16px',
                                                borderRadius: '12px',
                                                fontWeight: 800,
                                                fontSize: '14px',
                                                cursor: 'pointer'
                                            }}
                                        >
                                            إلغاء
                                        </button>
                                    </div>
                                </form>
                            </div>
                        </div>
                    )}
                </div>
            )}

            {activeTab === 'company_prices' && (
                <CompanyPricesView readOnly={!canWriteCompanyPrices(staffSession)} />
            )}

            {activeTab === 'staff' && staffSession.isSuperAdmin && (
                <StaffAccountsView />
            )}

            {activeTab === 'analytics' && (
                <BranchPerformanceAnalytics requests={requests} branches={branches} />
            )}

            {activeTab === 'settings' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
                    {/* Direct Portal Links Directory */}
                    <div className="glass animate-slide-up" style={{ padding: '24px', borderRadius: '16px', background: 'var(--surface-color)', border: '1px solid var(--border-color)' }}>
                        <h2 style={{ fontSize: '1.35rem', fontWeight: 800, margin: '0 0 8px', display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--primary-color)' }}>
                            <Globe size={22} /> دليل الروابط المباشرة للنظام (كل بوابة برابط مستقل)
                        </h2>
                        <p style={{ color: 'var(--text-secondary)', fontSize: '14px', margin: '0 0 18px', lineHeight: 1.6 }}>
                            تم فصل كل بوابة في مسار مستقل تماماً لمنع التداخل بين الإدارة والخريطة والشركات. يمكنك نسخ أو فتح أي رابط مباشرة وإرساله للموظف أو العميل المناسب:
                        </p>

                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: '14px' }}>
                            {[
                                {
                                    title: 'بوابة أسعار الذكاء الاصطناعي (للموظفين والفواتير)',
                                    path: '/prices',
                                    badge: 'جديد ومخصص للفوترة',
                                    color: '#3b82f6',
                                    bg: 'rgba(59, 130, 246, 0.08)',
                                    desc: 'رابط مستقل وآمن يفتحه الموظف أو الكاشير لاستخراج أسعار الشركات عبر AI وإصدار الفواتير (صلاحية قراءة فقط).'
                                },
                                {
                                    title: 'خريطة الفروع العامة (للعملاء)',
                                    path: '/map',
                                    badge: 'والرابط الرئيسي /',
                                    color: '#10b981',
                                    bg: 'rgba(16, 185, 129, 0.08)',
                                    desc: 'يعرض الخريطة والفروع للعملاء دائماً دون تحويلهم إلى لوحة الإدارة أو الفروع.'
                                },
                                {
                                    title: 'لوحة الإدارة العامة',
                                    path: '/admin',
                                    badge: 'الأدمن فقط',
                                    color: '#8b5cf6',
                                    bg: 'rgba(139, 92, 246, 0.08)',
                                    desc: 'التحكم الكامل بالفروع، التسعيرات، المحاسبة، المصروفات، وتقارير الأداء.'
                                },
                                {
                                    title: 'بوابة الشركات المتعاقدة (B2B)',
                                    path: '/company',
                                    badge: 'للشركات',
                                    color: '#f59e0b',
                                    bg: 'rgba(245, 158, 11, 0.08)',
                                    desc: 'دخول مناديب الشركات لطلب الخدمة ومتابعة مركباتهم وفواتيرهم.'
                                },
                                {
                                    title: 'بوابة الفروع والورش',
                                    path: '/branch',
                                    badge: 'للفروع',
                                    color: '#ec4899',
                                    bg: 'rgba(236, 72, 153, 0.08)',
                                    desc: 'تشغيل طلبات الصيانة اليومية وإدارة المهام داخل كل فرع.'
                                },
                                {
                                    title: 'بوابة العمال الميدانيين',
                                    path: '/worker',
                                    badge: 'للعمال',
                                    color: '#06b6d4',
                                    bg: 'rgba(6, 182, 212, 0.08)',
                                    desc: 'متابعة طلبات العامل اليومية وتحصيل العهد والمصروفات.'
                                }
                            ].map((portal) => {
                                const fullUrl = `${window.location.origin}${portal.path}`;
                                return (
                                    <div
                                        key={portal.path}
                                        style={{
                                            padding: '16px',
                                            borderRadius: '14px',
                                            background: 'var(--bg-color)',
                                            border: '1px solid var(--border-color)',
                                            display: 'flex',
                                            flexDirection: 'column',
                                            gap: '10px'
                                        }}
                                    >
                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                            <strong style={{ fontSize: '0.96rem', color: 'var(--text-primary)' }}>{portal.title}</strong>
                                            <span style={{ fontSize: '0.72rem', fontWeight: 800, padding: '3px 9px', borderRadius: '999px', background: portal.bg, color: portal.color }}>
                                                {portal.badge}
                                            </span>
                                        </div>
                                        <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-secondary)', lineHeight: 1.55 }}>
                                            {portal.desc}
                                        </p>
                                        <div
                                            dir="ltr"
                                            style={{
                                                padding: '8px 10px',
                                                borderRadius: '8px',
                                                background: 'var(--surface-color)',
                                                border: '1px dashed var(--border-color)',
                                                fontFamily: 'monospace',
                                                fontSize: '0.78rem',
                                                color: 'var(--text-primary)',
                                                overflow: 'hidden',
                                                textOverflow: 'ellipsis',
                                                whiteSpace: 'nowrap'
                                            }}
                                        >
                                            {fullUrl}
                                        </div>
                                        <div style={{ display: 'flex', gap: '8px', marginTop: 'auto' }}>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    navigator.clipboard?.writeText(fullUrl);
                                                    toast.success(`تم نسخ رابط: ${portal.path}`);
                                                }}
                                                className="btn-secondary"
                                                style={{ flex: 1, padding: '8px 10px', borderRadius: '8px', fontSize: '0.82rem', fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}
                                            >
                                                <Copy size={14} /> نسخ الرابط
                                            </button>
                                            <a
                                                href={portal.path}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="btn-primary"
                                                style={{ flex: 1, padding: '8px 10px', borderRadius: '8px', fontSize: '0.82rem', fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '6px', textDecoration: 'none' }}
                                            >
                                                <ExternalLink size={14} /> فتح
                                            </a>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>

                    <div className="glass animate-slide-up" style={{ padding: '24px', borderRadius: '16px', background: 'var(--surface-color)', border: '1px solid var(--border-color)' }}>
                        <h2 style={{ fontSize: '1.4rem', fontWeight: 800, margin: '0 0 8px', display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--primary-color)' }}>
                            <Settings size={22} /> إعدادات صيانة وتصفية البيانات
                        </h2>
                        <p style={{ color: 'var(--text-secondary)', fontSize: '14.5px', margin: '0 0 24px' }}>
                            أدوات مخصصة لتنظيف قاعدة البيانات بشكل دوري والحفاظ عليها من التراكم، مع نظام تأمين صارم يفرض حفظ نسخة احتياطية أولاً قبل تصفية أي سجلات.
                        </p>

                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px', flexWrap: 'wrap' }}>
                            {/* Card 1: Ratings cleanup (Monthly) */}
                            <div style={{ padding: '20px', background: 'var(--bg-color)', borderRadius: '14px', border: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', gap: '14px' }}>
                                <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--accent-orange)' }}>
                                    ⭐ تصفية تقييمات العملاء الدورية (شهري)
                                </h3>
                                <p style={{ fontSize: '12.5px', color: 'var(--text-secondary)', margin: 0, lineHeight: '1.5' }}>
                                    تقوم هذه العملية بحذف كافة النجوم والتعليقات الخاصة بالسائقين من السجل، لتقليل حجم البيانات وحماية الخصوصية. يتطلب النظام حفظها في ملف Word مسبقاً.
                                </p>
                                <div style={{ background: 'rgba(245, 158, 11, 0.05)', padding: '10px 14px', borderRadius: '8px', border: '1px solid rgba(245, 158, 11, 0.15)', fontSize: '14.5px' }}>
                                    📊 عدد التقييمات المخزنة حالياً: <strong>{requests.filter(r => r.rating).length} تقييم</strong>
                                </div>
                                <div style={{ display: 'flex', gap: '10px', marginTop: 'auto' }}>
                                    <button
                                        onClick={handleExportRatingsDoc}
                                        style={{
                                            flex: 1,
                                            background: 'var(--primary-color)',
                                            color: 'white',
                                            border: 'none',
                                            padding: '10px',
                                            borderRadius: '8px',
                                            fontWeight: 700,
                                            fontSize: '12.5px',
                                            cursor: 'pointer',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            gap: '6px'
                                        }}
                                    >
                                        <FileDown size={15} /> 1. تصدير ملف Word
                                    </button>
                                    <button
                                        onClick={handleClearRatingsDb}
                                        disabled={!ratingsDownloaded || isClearingRatings}
                                        style={{
                                            flex: 1,
                                            background: ratingsDownloaded ? 'var(--error)' : 'rgba(239, 68, 68, 0.15)',
                                            color: ratingsDownloaded ? 'white' : 'var(--error)',
                                            border: '1px solid ' + (ratingsDownloaded ? 'transparent' : 'rgba(239, 68, 68, 0.25)'),
                                            padding: '10px',
                                            borderRadius: '8px',
                                            fontWeight: 700,
                                            fontSize: '12.5px',
                                            cursor: ratingsDownloaded ? 'pointer' : 'not-allowed',
                                            opacity: isClearingRatings ? 0.7 : 1,
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            gap: '6px'
                                        }}
                                    >
                                        {isClearingRatings ? <Loader2 className="animate-spin" size={15} /> : <Trash2 size={15} />} 2. حذف نهائي
                                    </button>
                                </div>
                                {!ratingsDownloaded && (
                                    <span style={{ fontSize: '11px', color: 'var(--accent-orange)', fontWeight: 700 }}>
                                        * يجب تصدير التقييمات وحفظها بملف Word لتفعيل زر الحذف النهائي.
                                    </span>
                                )}
                            </div>

                            {/* Card 2: Service requests cleanup (6 Months) */}
                            <div style={{ padding: '20px', background: 'var(--bg-color)', borderRadius: '14px', border: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', gap: '14px' }}>
                                <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--accent-orange)' }}>
                                    📅 تصفية وحذف الطلبات القديمة (كل 6 أشهر)
                                </h3>
                                <p style={{ fontSize: '12.5px', color: 'var(--text-secondary)', margin: 0, lineHeight: '1.5' }}>
                                    حذف وتصفية كافة طلبات صيانة السيارات القديمة الصادرة من الشركات المتعاقدة والتي تجاوز عمرها 6 أشهر بالكامل. يتطلب تنزيل وحفظ نسخة إكسل/وورد أولاً.
                                </p>
                                <div style={{ background: 'rgba(245, 158, 11, 0.05)', padding: '10px 14px', borderRadius: '8px', border: '1px solid rgba(245, 158, 11, 0.15)', fontSize: '14.5px' }}>
                                    📊 عدد الطلبات التاريخية (الأقدم من 6 أشهر): <strong>{getOldRequestsCount()} طلب</strong>
                                </div>
                                <div style={{ display: 'flex', gap: '10px', marginTop: 'auto' }}>
                                    <button
                                        onClick={handleExportOldRequestsDoc}
                                        style={{
                                            flex: 1,
                                            background: 'var(--primary-color)',
                                            color: 'white',
                                            border: 'none',
                                            padding: '10px',
                                            borderRadius: '8px',
                                            fontWeight: 700,
                                            fontSize: '12.5px',
                                            cursor: 'pointer',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            gap: '6px'
                                        }}
                                    >
                                        <FileDown size={15} /> 1. تصدير الأرشيف (.doc)
                                    </button>
                                    <button
                                        onClick={handleClearOldRequestsDb}
                                        disabled={!requestsDownloaded || isClearingRequests}
                                        style={{
                                            flex: 1,
                                            background: requestsDownloaded ? 'var(--error)' : 'rgba(239, 68, 68, 0.15)',
                                            color: requestsDownloaded ? 'white' : 'var(--error)',
                                            border: '1px solid ' + (requestsDownloaded ? 'transparent' : 'rgba(239, 68, 68, 0.25)'),
                                            padding: '10px',
                                            borderRadius: '8px',
                                            fontWeight: 700,
                                            fontSize: '12.5px',
                                            cursor: requestsDownloaded ? 'pointer' : 'not-allowed',
                                            opacity: isClearingRequests ? 0.7 : 1,
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            gap: '6px'
                                        }}
                                    >
                                        {isClearingRequests ? <Loader2 className="animate-spin" size={15} /> : <Trash2 size={15} />} 2. حذف نهائي
                                    </button>
                                </div>
                                {!requestsDownloaded && (
                                    <span style={{ fontSize: '11px', color: 'var(--accent-orange)', fontWeight: 700 }}>
                                        * يجب تصدير الطلبات التاريخية وتنزيلها أولاً لتفعيل خيار الحذف الآمن.
                                    </span>
                                )}
                            </div>
                        </div>
                    </div>

                    {/* Card 3: Link sharing dashboard */}
                    <div className="glass animate-slide-up" style={{ padding: '24px', borderRadius: '16px', background: 'var(--surface-color)', border: '1px solid var(--border-color)' }}>
                        <h3 style={{ fontSize: '1.2rem', fontWeight: 800, margin: '0 0 8px', display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--primary-color)' }}>
                            🔗 روابط البوابات والأقسام الرسمية للمشاركة
                        </h3>
                        <p style={{ color: 'var(--text-secondary)', fontSize: '14.5px', margin: '0 0 20px' }}>
                            انسخ وشارك روابط تسجيل الدخول المباشرة لأي قسم مع المدراء، الشركات، الفروع، أو السائقين بنقرة واحدة:
                        </p>

                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '16px' }}>
                            {/* B2B Companies */}
                            <div style={{ padding: '16px', background: 'var(--bg-color)', borderRadius: '12px', border: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                                <h4 style={{ margin: 0, fontSize: '14px', fontWeight: 800, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                    💼 بوابة الشركات والمؤسسات (B2B)
                                </h4>
                                <input 
                                    type="text" 
                                    readOnly 
                                    value={`${window.location.origin}/login?type=company`} 
                                    style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--surface-color)', color: 'var(--text-secondary)', fontSize: '12px', fontFamily: 'monospace', width: '100%', outline: 'none' }}
                                />
                                <button
                                    onClick={() => {
                                        navigator.clipboard.writeText(`${window.location.origin}/login?type=company`);
                                        toast.success("تم نسخ رابط بوابة الشركات! 💼");
                                    }}
                                    style={{ background: 'var(--primary-color)', color: 'white', border: 'none', padding: '8px 12px', borderRadius: '8px', fontSize: '12.5px', fontWeight: 700, cursor: 'pointer' }}
                                >
                                    نسخ الرابط
                                </button>
                            </div>

                            {/* Branches */}
                            <div style={{ padding: '16px', background: 'var(--bg-color)', borderRadius: '12px', border: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                                <h4 style={{ margin: 0, fontSize: '14px', fontWeight: 800, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                    🛠️ بوابة مسؤولي الفروع والورش
                                </h4>
                                <input 
                                    type="text" 
                                    readOnly 
                                    value={`${window.location.origin}/login?type=branch`} 
                                    style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--surface-color)', color: 'var(--text-secondary)', fontSize: '12px', fontFamily: 'monospace', width: '100%', outline: 'none' }}
                                />
                                <button
                                    onClick={() => {
                                        navigator.clipboard.writeText(`${window.location.origin}/login?type=branch`);
                                        toast.success("تم نسخ رابط بوابة الفروع! 🛠️");
                                    }}
                                    style={{ background: 'var(--primary-color)', color: 'white', border: 'none', padding: '8px 12px', borderRadius: '8px', fontSize: '12.5px', fontWeight: 700, cursor: 'pointer' }}
                                >
                                    نسخ الرابط
                                </button>
                            </div>

                            {/* Drivers / Workers */}
                            <div style={{ padding: '16px', background: 'var(--bg-color)', borderRadius: '12px', border: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                                <h4 style={{ margin: 0, fontSize: '14px', fontWeight: 800, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                    📍 رابط السائقين والعمال (الخريطة)
                                </h4>
                                <input 
                                    type="text" 
                                    readOnly 
                                    value={`${window.location.origin}/`} 
                                    style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--surface-color)', color: 'var(--text-secondary)', fontSize: '12px', fontFamily: 'monospace', width: '100%', outline: 'none' }}
                                />
                                <button
                                    onClick={() => {
                                        navigator.clipboard.writeText(`${window.location.origin}/`);
                                        toast.success("تم نسخ رابط الخريطة العامة! 📍");
                                    }}
                                    style={{ background: 'var(--primary-color)', color: 'white', border: 'none', padding: '8px 12px', borderRadius: '8px', fontSize: '12.5px', fontWeight: 700, cursor: 'pointer' }}
                                >
                                    نسخ الرابط
                                </button>
                            </div>

                            {/* Admin */}
                            <div style={{ padding: '16px', background: 'var(--bg-color)', borderRadius: '12px', border: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                                <h4 style={{ margin: 0, fontSize: '14px', fontWeight: 800, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                    ⚙️ رابط لوحة الإدارة والتحكم (Admin)
                                </h4>
                                <input 
                                    type="text" 
                                    readOnly 
                                    value={`${window.location.origin}/login?type=admin`} 
                                    style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--surface-color)', color: 'var(--text-secondary)', fontSize: '12px', fontFamily: 'monospace', width: '100%', outline: 'none' }}
                                />
                                <button
                                    onClick={() => {
                                        navigator.clipboard.writeText(`${window.location.origin}/login?type=admin`);
                                        toast.success("تم نسخ رابط لوحة الإدارة! ⚙️");
                                    }}
                                    style={{ background: 'var(--primary-color)', color: 'white', border: 'none', padding: '8px 12px', borderRadius: '8px', fontSize: '12.5px', fontWeight: 700, cursor: 'pointer' }}
                                >
                                    نسخ الرابط
                                </button>
                            </div>
                        </div>
                    </div>

                    {/* Firestore Security Rules Card (One-Click Copy for Firebase Console) */}
                    <div className="glass animate-slide-up" style={{ padding: '24px', borderRadius: '20px', background: 'var(--surface-color)', border: '1px solid var(--border-color)' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap', marginBottom: '12px' }}>
                            <h2 style={{ fontSize: '1.3rem', fontWeight: 900, margin: 0, display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--primary-color)' }}>
                                <ShieldCheck size={22} /> قواعد أمان قاعدة البيانات (firestore.rules)
                            </h2>
                            <span style={{ background: 'rgba(16, 185, 129, 0.12)', color: 'var(--success)', padding: '4px 12px', borderRadius: '999px', fontSize: '12px', fontWeight: 800 }}>
                                محدثة بصلاحيات الموظفين (staff_rbac)
                            </span>
                        </div>
                        <p style={{ color: 'var(--text-secondary)', fontSize: '13.5px', margin: '0 0 14px', lineHeight: 1.65 }}>
                            لنشر قواعد الأمان المحدثة على مشروع Firebase: اضغط <strong>نسخ القواعد</strong> ثم افتح تبويب <strong>Rules</strong> داخل Firestore في لوحة جوجل، الصق الكود واضغط <strong>Publish</strong>.
                        </p>
                        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                            <button
                                type="button"
                                onClick={() => {
                                    void navigator.clipboard?.writeText(firestoreRulesRaw);
                                    toast.success('تم نسخ ملف firestore.rules بالكامل! الصقه في Firebase Console > Rules');
                                }}
                                style={{
                                    background: 'var(--grad-primary)',
                                    color: '#fff',
                                    border: 'none',
                                    padding: '10px 18px',
                                    borderRadius: '12px',
                                    fontWeight: 800,
                                    fontSize: '13.5px',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '7px',
                                    cursor: 'pointer',
                                }}
                            >
                                <Copy size={16} /> نسخ كود القواعد كاملاً
                            </button>
                            <a
                                href="https://console.firebase.google.com/"
                                target="_blank"
                                rel="noopener noreferrer"
                                style={{
                                    background: 'var(--bg-color)',
                                    color: 'var(--text-primary)',
                                    border: '1px solid var(--border-color)',
                                    padding: '10px 16px',
                                    borderRadius: '12px',
                                    fontWeight: 700,
                                    fontSize: '13.5px',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '6px',
                                    textDecoration: 'none',
                                }}
                            >
                                <ExternalLink size={15} /> فتح Firebase Console
                            </a>
                            <button
                                type="button"
                                onClick={() => setShowRulesPreview((prev) => !prev)}
                                style={{
                                    background: 'var(--bg-color)',
                                    color: 'var(--text-secondary)',
                                    border: '1px solid var(--border-color)',
                                    padding: '10px 14px',
                                    borderRadius: '12px',
                                    fontWeight: 700,
                                    fontSize: '13px',
                                    cursor: 'pointer',
                                }}
                            >
                                {showRulesPreview ? 'إخفاء المعاينة' : 'معاينة القواعد'}
                            </button>
                        </div>
                        {showRulesPreview && (
                            <pre
                                dir="ltr"
                                style={{
                                    marginTop: '14px',
                                    padding: '14px',
                                    borderRadius: '12px',
                                    background: 'var(--bg-color)',
                                    border: '1px solid var(--border-color)',
                                    fontSize: '11.5px',
                                    lineHeight: 1.55,
                                    maxHeight: '280px',
                                    overflow: 'auto',
                                    textAlign: 'left',
                                }}
                            >
                                {firestoreRulesRaw}
                            </pre>
                        )}
                    </div>

                    {/* Database Storage Card */}
                    <div className="glass animate-slide-up" style={{ padding: '24px', borderRadius: '16px', background: 'var(--surface-color)', border: '1px solid var(--border-color)' }}>
                        <h2 style={{ fontSize: '1.4rem', fontWeight: 800, margin: '0 0 8px', display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--primary-color)' }}>
                            <Database size={22} /> حالة قاعدة البيانات (مؤشر الاستهلاك)
                        </h2>
                        <p style={{ color: 'var(--text-secondary)', fontSize: '14.5px', margin: '0 0 24px', lineHeight: '1.5' }}>
                            بسبب قيود الأمان من جوجل، لا يمكن عرض الاستهلاك المباشر بدقة 100% من داخل التطبيق. نعرض هنا <strong>مؤشراً تقريبياً</strong> يعتمد على عدد العمليات المسجلة.
                            <br />
                            الخطة المجانية تتيح لك 1 جيجابايت مجاناً، وهذه المساحة تتسع لما يقارب <strong>2 مليون عملية مالية</strong>.
                        </p>
                        
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', background: 'var(--bg-color)', padding: '20px', borderRadius: '14px', border: '1px solid var(--border-color)' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                <span style={{ fontWeight: 700, color: 'var(--text-primary)', fontSize: '14.5px' }}>الفروع المسجلة:</span>
                                <span style={{ fontWeight: 900 }}>{branches.length}</span>
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                <span style={{ fontWeight: 700, color: 'var(--text-primary)', fontSize: '14.5px' }}>الشركات التشغيلية:</span>
                                <span style={{ fontWeight: 900 }}>{companies.length}</span>
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                <span style={{ fontWeight: 700, color: 'var(--text-primary)', fontSize: '14.5px' }}>العمليات المالية المسجلة (منذ التأسيس):</span>
                                <span style={{ fontWeight: 900, color: 'var(--accent-orange)' }}>
                                    {opsCount === null ? 'جاري الحساب...' : opsCount.toLocaleString()} عملية
                                </span>
                            </div>
                            
                            {opsCount !== null && (
                                <div style={{ marginTop: '16px' }}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', fontWeight: 700, marginBottom: '8px', color: 'var(--text-secondary)' }}>
                                        <span>مؤشر مساحة النصوص (1GB مجاناً):</span>
                                        <span>{((opsCount / 2000000) * 100).toFixed(4)}% من المجاني</span>
                                    </div>
                                    <div style={{ width: '100%', height: '12px', background: 'var(--surface-color)', borderRadius: '6px', overflow: 'hidden', border: '1px solid var(--border-color)' }}>
                                        <div style={{ height: '100%', width: `${Math.max(1, Math.min(100, (opsCount / 2000000) * 100))}%`, background: ((opsCount / 2000000) * 100) > 80 ? 'var(--error)' : 'var(--success)' }}></div>
                                    </div>
                                    {((opsCount / 2000000) * 100) > 80 && (
                                        <div style={{ marginTop: '12px', fontSize: '13px', color: 'var(--error)', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '6px' }}>
                                            <AlertCircle size={16} /> تنبيه: اقتربت من استهلاك الحد المجاني لقاعدة البيانات! يرجى المراجعة من لوحة تحكم جوجل.
                                        </div>
                                    )}
                                </div>
                            )}

                            <div style={{ width: '100%', height: '1px', background: 'var(--border-color)', margin: '8px 0' }}></div>
                            
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                <span style={{ fontWeight: 700, color: 'var(--text-primary)', fontSize: '14.5px' }}>الصور المرفوعة (لوجوهات وصور فروع):</span>
                                <span style={{ fontWeight: 900, color: 'var(--accent-blue)' }}>
                                    {branches.length + categories.length + companies.length} صورة تقريباً
                                </span>
                            </div>
                            <div style={{ marginTop: '8px' }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', fontWeight: 700, marginBottom: '8px', color: 'var(--text-secondary)' }}>
                                    <span>مؤشر مساحة الصور (5GB مجاناً):</span>
                                    <span>{(((branches.length + categories.length + companies.length) / 50000) * 100).toFixed(4)}% من المجاني</span>
                                </div>
                                <div style={{ width: '100%', height: '12px', background: 'var(--surface-color)', borderRadius: '6px', overflow: 'hidden', border: '1px solid var(--border-color)' }}>
                                    <div style={{ height: '100%', width: `${Math.max(1, Math.min(100, (((branches.length + categories.length + companies.length) / 50000) * 100)))}%`, background: (((branches.length + categories.length + companies.length) / 50000) * 100) > 80 ? 'var(--error)' : 'var(--accent-blue)' }}></div>
                                </div>
                                <p style={{ fontSize: '11px', color: 'var(--text-secondary)', marginTop: '6px', lineHeight: '1.4' }}>
                                    مساحة 5GB المجانية تتسع لما يقارب <strong>50,000 صورة مضغوطة</strong>. أنت بعيد جداً عن الحد الأقصى.
                                </p>
                            </div>

                            <a href="https://console.firebase.google.com/" target="_blank" rel="noopener noreferrer" style={{ marginTop: '12px', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '8px', padding: '12px', background: 'var(--surface-color)', color: 'var(--text-primary)', border: '1px solid var(--border-color)', borderRadius: '8px', fontWeight: 700, textDecoration: 'none', transition: '0.2s', cursor: 'pointer' }}>
                                <Globe size={18} /> فتح لوحة تحكم جوجل (Firebase Console)
                            </a>
                        </div>
                    </div>

                </div>
            )}
            {isFormOpen && <BranchForm branch={editingBranch} onSave={handleSaveBranch} onClose={() => { setIsFormOpen(false); setEditingBranch(undefined); setTargetOperatingCompanyId(undefined); }} categories={categories} existingBranches={branches} />}

            

            {/* Manage Hidden Branches Modal */}
            {managingHiddenBranchCompany && (
                <div style={{
                    position: 'fixed',
                    top: 0, left: 0, right: 0, bottom: 0,
                    background: 'rgba(0,0,0,0.6)',
                    backdropFilter: 'blur(10px)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    zIndex: 10000,
                    padding: '16px'
                }}>
                    <div className="glass animate-scale-up" style={{
                        background: 'var(--surface-color)',
                        border: '1px solid var(--border-color)',
                        borderRadius: '24px',
                        width: '100%',
                        maxWidth: '480px',
                        padding: '24px',
                        position: 'relative',
                        boxShadow: '0 20px 40px rgba(0,0,0,0.3)',
                        direction: 'rtl'
                    }}>
                        <button 
                            onClick={() => setManagingHiddenBranchCompany(null)}
                            style={{
                                position: 'absolute',
                                top: '16px',
                                right: '16px',
                                background: 'rgba(255,255,255,0.05)',
                                border: '1px solid var(--border-color)',
                                borderRadius: '50%',
                                width: '36px',
                                height: '36px',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                color: 'var(--text-primary)',
                                cursor: 'pointer'
                            }}
                        >
                            <CloseIcon size={18} />
                        </button>

                        <h3 style={{ margin: '0 0 8px', fontSize: '1.25rem', fontWeight: 800 }}>🚫 إخفاء الفروع عن الشركة</h3>
                        <p style={{ margin: '0 0 20px', fontSize: '14.5px', color: 'var(--text-secondary)' }}>
                            حدد الفروع التي ترغب في **إخفائها** عن شركة <strong style={{ color: 'var(--primary-color)' }}>{managingHiddenBranchCompany.name}</strong> وسائقيها. الفروع المحددة لن تظهر لهم مطلقاً.
                        </p>

                        <div style={{
                            maxHeight: '300px',
                            overflowY: 'auto',
                            padding: '10px',
                            border: '1px solid var(--border-color)',
                            borderRadius: '16px',
                            background: 'rgba(0,0,0,0.02)',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '10px',
                            marginBottom: '24px',
                            scrollbarWidth: 'thin',
                            textAlign: 'right'
                        }}>
                            {branches.map(b => {
                                const isHidden = tempHiddenBranchIds.includes(b.id);
                                return (
                                    <label 
                                        key={b.id}
                                        style={{
                                            display: 'flex',
                                            alignItems: 'center',
                                            gap: '12px',
                                            padding: '10px 14px',
                                            borderRadius: '10px',
                                            background: isHidden ? 'rgba(239, 68, 68, 0.08)' : 'var(--bg-color)',
                                            border: '1.5px solid ' + (isHidden ? 'var(--error)' : 'var(--border-color)'),
                                            cursor: 'pointer',
                                            transition: 'all 0.2s',
                                            userSelect: 'none'
                                        }}
                                    >
                                        <input 
                                            type="checkbox"
                                            checked={isHidden}
                                            onChange={() => {
                                                if (isHidden) {
                                                    setTempHiddenBranchIds(tempHiddenBranchIds.filter(id => id !== b.id));
                                                } else {
                                                    setTempHiddenBranchIds([...tempHiddenBranchIds, b.id]);
                                                }
                                            }}
                                            style={{ width: '18px', height: '18px', cursor: 'pointer' }}
                                        />
                                        <div>
                                            <span style={{ fontWeight: 700, fontSize: '14px', color: isHidden ? 'var(--error)' : 'var(--text-primary)' }}>{b.name}</span>
                                            <span style={{ display: 'block', fontSize: '11px', color: 'var(--text-secondary)' }}>{b.address}</span>
                                        </div>
                                    </label>
                                );
                            })}
                        </div>

                        <div style={{ display: 'flex', gap: '12px' }}>
                            <button
                                onClick={handleSaveHiddenBranches}
                                style={{
                                    flex: 1,
                                    background: 'var(--primary-color)',
                                    color: 'white',
                                    border: 'none',
                                    padding: '12px 16px',
                                    borderRadius: '12px',
                                    fontWeight: 800,
                                    fontSize: '14px',
                                    cursor: 'pointer',
                                    boxShadow: '0 4px 12px rgba(59, 130, 246, 0.2)'
                                }}
                            >
                                حفظ الإعدادات 💾
                            </button>
                            <button
                                onClick={() => setManagingHiddenBranchCompany(null)}
                                style={{
                                    flex: 1,
                                    background: 'rgba(255,255,255,0.05)',
                                    border: '1px solid var(--border-color)',
                                    color: 'var(--text-primary)',
                                    padding: '12px 16px',
                                    borderRadius: '12px',
                                    fontWeight: 800,
                                    fontSize: '14px',
                                    cursor: 'pointer'
                                }}
                            >
                                إلغاء
                            </button>
                        </div>
                    </div>
                </div>
            )}
                </div>
            </div>

            {/* Export Modals */}
            <ExportPreviewModal 
                isOpen={isExportBranchesModalOpen} 
                onClose={() => setIsExportBranchesModalOpen(false)} 
                title="الفروع"
                columns={branchColumns}
                data={branchesPreviewData}
                onExport={handleConfirmExportBranches}
            />
            
            <ExportPreviewModal 
                isOpen={isExportRequestsModalOpen} 
                onClose={() => setIsExportRequestsModalOpen(false)} 
                title="طلبات الصيانة"
                columns={requestColumns}
                data={requestsPreviewData}
                onExport={handleConfirmExportRequests}
            />

            {/* Mobile Fixed Bottom Navigation Bar (only when user has 2+ permitted sections) */}
            {showMobileBottomNav && (
                <nav
                    className="admin-bottom-nav"
                    aria-label="التنقل الرئيسي"
                    style={{ gridTemplateColumns: `repeat(${Math.max(2, visibleBottomTabs.length + (hasOverflowTabs ? 1 : 0))}, 1fr)` }}
                >
                    {visibleBottomTabs.map((tabId) => {
                        const item = allowedNavItems.find((x) => x.id === tabId)!;
                        const IconComp = item.icon;
                        const isActive = activeTab === item.id && !isMobileMenuOpen;
                        const isCenterPrices = tabId === 'company_prices';
                        return (
                            <button
                                key={tabId}
                                type="button"
                                onClick={() => handleSelectTab(tabId)}
                                className={`admin-bottom-btn ${isActive ? 'active' : ''}`}
                            >
                                <div
                                    style={{
                                        position: 'relative',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        ...(isCenterPrices
                                            ? {
                                                  width: '34px',
                                                  height: '26px',
                                                  borderRadius: '9px',
                                                  background: isActive
                                                      ? 'linear-gradient(135deg, #7c3aed 0%, #2563eb 100%)'
                                                      : 'linear-gradient(135deg, rgba(124, 58, 237, 0.16), rgba(37, 99, 235, 0.14))',
                                                  color: isActive ? '#ffffff' : '#7c3aed',
                                                  boxShadow: isActive ? '0 3px 10px rgba(124, 58, 237, 0.28)' : 'none',
                                              }
                                            : {}),
                                    }}
                                >
                                    <IconComp size={isCenterPrices ? 18 : 20} />
                                    {tabId === 'requests' && activePendingRequestsCount > 0 && (
                                        <span className="admin-bottom-badge">{activePendingRequestsCount}</span>
                                    )}
                                </div>
                                <span style={isCenterPrices ? { color: isActive ? '#7c3aed' : 'var(--text-primary)', fontWeight: 800 } : undefined}>
                                    {item.shortLabel || item.label}
                                </span>
                            </button>
                        );
                    })}
                    {hasOverflowTabs && (
                        <button
                            type="button"
                            onClick={() => setIsMobileMenuOpen((v) => !v)}
                            className={`admin-bottom-btn ${isMobileMenuOpen || !visibleBottomTabs.includes(activeTab) ? 'active' : ''}`}
                        >
                            <LayoutGrid size={20} />
                            <span>القائمة</span>
                        </button>
                    )}
                </nav>
            )}

            {/* Mobile Organized Categorized Sections Sheet */}
            {isMobileMenuOpen && (
                <div
                    className="admin-drawer-backdrop"
                    onClick={(e) => {
                        if (e.target === e.currentTarget) setIsMobileMenuOpen(false);
                    }}
                >
                    <div className="admin-drawer-sheet animate-slide-up">
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', gap: '8px' }}>
                            <div>
                                <div style={{ fontWeight: 900, fontSize: '16px', color: 'var(--text-primary)' }}>
                                    {isCustomizingBottomBar
                                        ? 'اختر حتى 4 أزرار للشريط السفلي'
                                        : staffSession.isStaff && !staffSession.isSuperAdmin
                                            ? 'الأقسام المتاحة لك'
                                            : 'جميع أقسام الإدارة'}
                                </div>
                                <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)' }}>
                                    {isCustomizingBottomBar ? `مختار الآن: ${visibleBottomTabs.length} / 4` : 'اختر القسم للانتقال السريع'}
                                </div>
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                <button
                                    type="button"
                                    onClick={() => setIsCustomizingBottomBar((v) => !v)}
                                    style={{
                                        border: '1px solid var(--border-color)',
                                        background: isCustomizingBottomBar ? 'rgba(37, 99, 235, 0.12)' : 'var(--bg-color)',
                                        color: isCustomizingBottomBar ? 'var(--primary-color)' : 'var(--text-secondary)',
                                        padding: '6px 10px',
                                        borderRadius: '10px',
                                        fontSize: '11.5px',
                                        fontWeight: 800,
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '4px',
                                    }}
                                >
                                    <Sliders size={13} />
                                    {isCustomizingBottomBar ? 'تم' : 'تخصيص الشريط'}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setIsMobileMenuOpen(false);
                                        setIsCustomizingBottomBar(false);
                                    }}
                                    className="sheet-close-btn"
                                    aria-label="إغلاق القائمة"
                                >
                                    <CloseIcon size={17} />
                                </button>
                            </div>
                        </div>

                        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', overflowY: 'auto', maxHeight: '68dvh', paddingBottom: '6px' }}>
                            {visibleNavGroups.map((group) => (
                                <div key={group.title}>
                                    <div style={{ fontSize: '11.5px', fontWeight: 800, color: 'var(--text-secondary)', marginBottom: '7px' }}>
                                        {group.title}
                                    </div>
                                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '8px' }}>
                                        {group.items.map((item) => {
                                            const IconComp = item.icon;
                                            const isActive = activeTab === item.id;
                                            const isPinned = visibleBottomTabs.includes(item.id);
                                            const activeBg =
                                                item.accent === 'gradient'
                                                    ? 'linear-gradient(135deg, #7c3aed 0%, #2563eb 100%)'
                                                    : item.accent === 'orange'
                                                        ? 'var(--accent-orange)'
                                                        : 'var(--primary-color)';
                                            return (
                                                <button
                                                    key={item.id}
                                                    type="button"
                                                    onClick={() => (isCustomizingBottomBar ? toggleBottomPinnedTab(item.id) : handleSelectTab(item.id))}
                                                    style={{
                                                        display: 'flex',
                                                        alignItems: 'center',
                                                        gap: '9px',
                                                        padding: '12px',
                                                        borderRadius: '13px',
                                                        border: isCustomizingBottomBar
                                                            ? (isPinned ? '1.5px solid var(--primary-color)' : '1px solid var(--border-color)')
                                                            : (isActive ? 'none' : '1px solid var(--border-color)'),
                                                        background: isCustomizingBottomBar
                                                            ? (isPinned ? 'rgba(37, 99, 235, 0.1)' : 'var(--bg-color)')
                                                            : (isActive ? activeBg : 'var(--bg-color)'),
                                                        color: isCustomizingBottomBar
                                                            ? (isPinned ? 'var(--primary-color)' : 'var(--text-primary)')
                                                            : (isActive ? '#ffffff' : 'var(--text-primary)'),
                                                        fontWeight: 800,
                                                        fontSize: '12.5px',
                                                        textAlign: 'right',
                                                    }}
                                                >
                                                    <IconComp size={18} />
                                                    <span style={{ flex: 1 }}>{item.label}</span>
                                                    {isCustomizingBottomBar && isPinned && <Check size={15} />}
                                                    {!isCustomizingBottomBar && item.id === 'requests' && activePendingRequestsCount > 0 && (
                                                        <span style={{ fontSize: '10.5px', padding: '1px 6px', borderRadius: '999px', background: isActive ? 'rgba(255,255,255,0.22)' : 'rgba(59,130,246,0.15)', color: isActive ? '#fff' : 'var(--primary-color)' }}>
                                                            {activePendingRequestsCount}
                                                        </span>
                                                    )}
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
            )}

            {/* Global Quick Search Palette (#7) */}
            {isQuickSearchOpen && (
                <div
                    className="quick-search-overlay animate-fade-in"
                    onClick={(e) => {
                        if (e.target === e.currentTarget) setIsQuickSearchOpen(false);
                    }}
                >
                    <div className="quick-search-card animate-scale-up" dir="rtl">
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '12px 14px', borderBottom: '1px solid var(--border-color)' }}>
                            <Search size={18} color="var(--primary-color)" />
                            <input
                                autoFocus
                                type="text"
                                placeholder="ابحث عن فرع، شركة مشغلة، لوحة طلب، أو قسم..."
                                value={quickSearchQuery}
                                onChange={(e) => setQuickSearchQuery(e.target.value)}
                                style={{ flex: 1, border: 'none', background: 'transparent', color: 'var(--text-primary)', fontSize: '14.5px', fontWeight: 700, outline: 'none' }}
                            />
                            <button
                                type="button"
                                onClick={() => setIsQuickSearchOpen(false)}
                                style={{ background: 'var(--bg-color)', border: '1px solid var(--border-color)', color: 'var(--text-secondary)', width: '32px', height: '32px', borderRadius: '9px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
                            >
                                <CloseIcon size={15} />
                            </button>
                        </div>

                        <div style={{ padding: '12px 14px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '12px' }} className="custom-scrollbar">
                            {(() => {
                                const q = quickSearchQuery.trim().toLowerCase();
                                const matchedTabs = allowedNavItems.filter((item) => !q || item.label.toLowerCase().includes(q) || (item.shortLabel || '').toLowerCase().includes(q)).slice(0, q ? 6 : 5);
                                const matchedBranches = canAccessAdminTab(staffSession, 'branches')
                                    ? branches.filter((b) => !q || b.name.toLowerCase().includes(q) || b.address.toLowerCase().includes(q) || (b.city || '').toLowerCase().includes(q)).slice(0, q ? 6 : 4)
                                    : [];
                                const matchedOpCompanies = canAccessAdminTab(staffSession, 'companies-op')
                                    ? operatingCompanies.filter((c) => !q || c.name.toLowerCase().includes(q)).slice(0, q ? 5 : 3)
                                    : [];
                                const matchedRequests = canManageRequests && q
                                    ? requests.filter((r) => r.plateNumber.toLowerCase().includes(q) || r.id.toLowerCase().includes(q) || r.companyName.toLowerCase().includes(q)).slice(0, 5)
                                    : [];

                                if (matchedTabs.length === 0 && matchedBranches.length === 0 && matchedOpCompanies.length === 0 && matchedRequests.length === 0) {
                                    return (
                                        <div style={{ textAlign: 'center', padding: '28px 12px', color: 'var(--text-secondary)', fontSize: '13.5px' }}>
                                            لا توجد نتائج مطابقة للبحث «{quickSearchQuery}».
                                        </div>
                                    );
                                }

                                return (
                                    <>
                                        {matchedTabs.length > 0 && (
                                            <div>
                                                <div style={{ fontSize: '11px', fontWeight: 800, color: 'var(--text-secondary)', marginBottom: '6px' }}>الأقسام</div>
                                                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                                    {matchedTabs.map((item) => {
                                                        const IconComp = item.icon;
                                                        return (
                                                            <button
                                                                key={item.id}
                                                                type="button"
                                                                className="quick-search-item"
                                                                onClick={() => {
                                                                    handleSelectTab(item.id);
                                                                    setIsQuickSearchOpen(false);
                                                                }}
                                                            >
                                                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontWeight: 800, fontSize: '13.5px' }}>
                                                                    <IconComp size={16} color="var(--primary-color)" /> {item.label}
                                                                </span>
                                                                <span style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>فتح القسم</span>
                                                            </button>
                                                        );
                                                    })}
                                                </div>
                                            </div>
                                        )}

                                        {matchedBranches.length > 0 && (
                                            <div>
                                                <div style={{ fontSize: '11px', fontWeight: 800, color: 'var(--text-secondary)', marginBottom: '6px' }}>الفروع</div>
                                                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                                    {matchedBranches.map((b) => (
                                                        <button
                                                            key={b.id}
                                                            type="button"
                                                            className="quick-search-item"
                                                            onClick={() => {
                                                                setSearchTerm(b.name);
                                                                setFilterCity('all');
                                                                setActiveTab('branches');
                                                                setIsQuickSearchOpen(false);
                                                            }}
                                                        >
                                                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                                                                <MapPin size={15} color="var(--success)" />
                                                                <span style={{ fontWeight: 800, fontSize: '13.5px' }}>{b.name}</span>
                                                                <span style={{ fontSize: '11.5px', color: 'var(--text-secondary)' }}>{resolveBranchCity(b)}</span>
                                                            </span>
                                                            <span style={{ fontSize: '11px', color: b.status === 'مفتوح' ? 'var(--success)' : 'var(--text-secondary)', fontWeight: 700 }}>{b.status}</span>
                                                        </button>
                                                    ))}
                                                </div>
                                            </div>
                                        )}

                                        {matchedOpCompanies.length > 0 && (
                                            <div>
                                                <div style={{ fontSize: '11px', fontWeight: 800, color: 'var(--text-secondary)', marginBottom: '6px' }}>الشركات التشغيلية</div>
                                                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                                    {matchedOpCompanies.map((c) => (
                                                        <button
                                                            key={c.id}
                                                            type="button"
                                                            className="quick-search-item"
                                                            onClick={() => {
                                                                setActiveTab('companies-op');
                                                                setIsQuickSearchOpen(false);
                                                            }}
                                                        >
                                                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontWeight: 800, fontSize: '13.5px' }}>
                                                                <Building2 size={15} color="var(--primary-color)" /> {c.name}
                                                            </span>
                                                            <span style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>{c.branchIds?.length || 0} فرع</span>
                                                        </button>
                                                    ))}
                                                </div>
                                            </div>
                                        )}

                                        {matchedRequests.length > 0 && (
                                            <div>
                                                <div style={{ fontSize: '11px', fontWeight: 800, color: 'var(--text-secondary)', marginBottom: '6px' }}>الطلبات</div>
                                                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                                    {matchedRequests.map((r) => (
                                                        <button
                                                            key={r.id}
                                                            type="button"
                                                            className="quick-search-item"
                                                            onClick={() => {
                                                                setRequestSearch(r.plateNumber || r.id);
                                                                setRequestStatusFilter('all');
                                                                setActiveTab('requests');
                                                                setIsQuickSearchOpen(false);
                                                            }}
                                                        >
                                                            <span style={{ fontWeight: 800, fontSize: '13px' }}>#{r.id} • {r.companyName} ({r.plateNumber})</span>
                                                            <span style={{ fontSize: '11px', color: 'var(--primary-color)' }}>عرض الطلب</span>
                                                        </button>
                                                    ))}
                                                </div>
                                            </div>
                                        )}
                                    </>
                                );
                            })()}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default AdminDashboard;
