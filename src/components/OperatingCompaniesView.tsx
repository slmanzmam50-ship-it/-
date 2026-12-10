import React, { useState, useEffect, useRef } from 'react';
import { Plus, Building2, Trash2, X, FileText, FileSpreadsheet, ArrowRight, MapPin, Upload, Share2, Map as MapIcon, Settings, Edit2, Check, Search } from 'lucide-react';
import type { Branch, OperatingCompany } from '../types';
import { subscribeToOperatingCompanies, addOperatingCompany, updateOperatingCompany, deleteOperatingCompany, uploadImage } from '../services/storage';
import toast from 'react-hot-toast';
import ExportPreviewModal from './ExportPreviewModal';
import { isBranchCurrentlyOpen as isCurrentlyOpen, formatWorkingHoursLabel } from '../utils/workingHours';
import { resolveBranchCity } from '../utils/saudiCities';

import { MapContainer, TileLayer, Marker, Popup, useMap } from 'react-leaflet';
import MarkerClusterGroup from 'react-leaflet-cluster';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import 'leaflet.markercluster/dist/MarkerCluster.css';
import 'leaflet.markercluster/dist/MarkerCluster.Default.css';

// Fix typical React Leaflet icon issue
delete (L.Icon.Default.prototype as { _getIconUrl?: unknown })._getIconUrl;
L.Icon.Default.mergeOptions({
    iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon-2x.png',
    iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon.png',
    shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png',
});

const createBranchIcon = (branch: Branch, isOpen: boolean) => {
    const statusColor = branch.status === 'تحت الصيانة' ? '#f97316' : (isOpen ? '#10b981' : '#ef4444');
    
    const placeholderSvg = `
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="${statusColor}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="width: 16px; height: 16px; display: block;">
            <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path>
            <polyline points="9 22 9 12 15 12 15 22"></polyline>
        </svg>
    `;

    const htmlContent = `
        <div class="custom-branch-marker-container">
            <div class="marker-circle" style="border-color: ${statusColor};">
                ${branch.imageUrl 
                    ? `<img src="${branch.imageUrl}" alt="${branch.name}" class="marker-img" />`
                    : `<div class="marker-placeholder">${placeholderSvg}</div>`
                }
            </div>
            <div class="marker-pin" style="background-color: ${statusColor};"></div>
        </div>
    `;

    return L.divIcon({
        className: 'custom-branch-leaflet-icon',
        html: htmlContent,
        iconSize: [36, 46],
        iconAnchor: [18, 46],
        popupAnchor: [0, -46]
    });
};

// Branch open helper imported from ../utils/workingHours

const MapAutoCenter: React.FC<{ branches: Branch[]; invalidateKey?: string }> = ({ branches, invalidateKey }) => {
    const map = useMap();
    useEffect(() => {
        const timer = window.setTimeout(() => {
            map.invalidateSize();
            if (branches.length > 0) {
                const lats = branches.map(b => b.latitude).filter(l => !isNaN(l) && l !== 0);
                const lngs = branches.map(b => b.longitude).filter(l => !isNaN(l) && l !== 0);
                if (lats.length > 0 && lngs.length > 0) {
                    const minLat = Math.min(...lats);
                    const maxLat = Math.max(...lats);
                    const minLng = Math.min(...lngs);
                    const maxLng = Math.max(...lngs);

                    const bounds = L.latLngBounds(
                        [minLat - 0.05, minLng - 0.05],
                        [maxLat + 0.05, maxLng + 0.05]
                    );
                    map.fitBounds(bounds, { animate: true, duration: 0.8, paddingTopLeft: [24, 72], paddingBottomRight: [24, 24] });
                }
            }
        }, 120);
        return () => window.clearTimeout(timer);
    }, [branches, map, invalidateKey]);
    return null;
};

interface Props {
    onBack: () => void;
    branches: Branch[];
    onAddNewBranch?: (companyId: string) => void;
}

const OperatingCompaniesView: React.FC<Props> = ({ branches, onAddNewBranch, onBack }) => {
    const [companies, setCompanies] = useState<OperatingCompany[]>([]);
    const [selectedCompanyId, setSelectedCompanyId] = useState<string | null>(null);
    const [showManagementPanel, setShowManagementPanel] = useState(false);
    const [isExportModalOpen, setIsExportModalOpen] = useState(false);
    const [newCompanyName, setNewCompanyName] = useState('');
    const [newCompanyLogoFile, setNewCompanyLogoFile] = useState<File | null>(null);
    const [isUploading, setIsUploading] = useState(false);
    const [branchesToAdd, setBranchesToAdd] = useState<string[]>([]);
    const [editingCompany, setEditingCompany] = useState<OperatingCompany | null>(null);
    const [editCompanyName, setEditCompanyName] = useState('');
    const [editCompanyLogoFile, setEditCompanyLogoFile] = useState<File | null>(null);
    const [isSavingEdit, setIsSavingEdit] = useState(false);

    const [activeTab, setActiveTab] = useState<'linked' | 'available'>('linked');
    const [branchSearch, setBranchSearch] = useState('');
    const [companySearch, setCompanySearch] = useState('');
    const [companySort, setCompanySort] = useState<'newest' | 'branches' | 'alpha'>('newest');
    const [mobilePane, setMobilePane] = useState<'list' | 'map'>('list');

    const fileInputRef = useRef<HTMLInputElement>(null);
    const editFileInputRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        const unsubscribe = subscribeToOperatingCompanies(setCompanies);
        return () => unsubscribe();
    }, []);

    useEffect(() => {
        if (selectedCompanyId) {
            setActiveTab('linked');
            setBranchesToAdd([]);
            setBranchSearch('');
        }
    }, [selectedCompanyId]);

    const selectedCompany = companies.find(c => c.id === selectedCompanyId);
    
    const availableBranches = branches.filter(b => !(selectedCompany?.branchIds || []).includes(b.id));
    const filteredAvailableBranches = availableBranches.filter(b =>
        b.name.toLowerCase().includes(branchSearch.toLowerCase()) ||
        b.address.toLowerCase().includes(branchSearch.toLowerCase()) ||
        resolveBranchCity(b).toLowerCase().includes(branchSearch.toLowerCase())
    );

    const handleShare = async (branch: Branch) => {
        const mapsUrl = branch.mapUrl || `https://www.google.com/maps/search/?api=1&query=${branch.latitude},${branch.longitude}`;
        
        const lines = [
            `🛠️ *${branch.name}*`,
            `📍 *العنوان:* ${branch.address}`,
            branch.phone ? `📞 *الجوال:* ${branch.phone}` : '',
            branch.managerName ? `👤 *المسؤول:* ${branch.managerName}` : '',
            branch.workingHours ? `⏰ *الدوام:* ${formatWorkingHoursLabel(branch.workingHours, 'ar')}` : '',
            branch.categories && branch.categories.length > 0 ? `⚙️ *الخدمات:* ${branch.categories.join(' - ')}` : '',
            `\nسلمان زمام الخالدي لخدمة السيارات`
        ].filter(Boolean);

        const shareData = {
            title: branch.name,
            text: lines.join('\n'),
            url: mapsUrl
        };
        
        try {
            if (navigator.share) {
                await navigator.share(shareData);
            } else {
                await navigator.clipboard.writeText(`${shareData.text}\n${shareData.url}`);
                toast.success('تم نسخ بيانات الفرع بنجاح!');
            }
        } catch (e) {
            console.error(e);
        }
    };

    const handleAddCompany = async () => {
        if (!newCompanyName.trim()) return;
        setIsUploading(true);
        try {
            let logoUrl = '';
            if (newCompanyLogoFile) {
                toast.loading('جاري رفع الشعار...', { id: 'logoUpload' });
                logoUrl = await uploadImage(newCompanyLogoFile, 'companies');
                toast.success('تم رفع الشعار بنجاح', { id: 'logoUpload' });
            }

            await addOperatingCompany({ name: newCompanyName.trim(), branchIds: [], logo: logoUrl });
            setNewCompanyName('');
            setNewCompanyLogoFile(null);
            toast.success('تمت إضافة الشركة بنجاح');
        } catch (e) {
            console.error(e);
            toast.error('حدث خطأ أثناء إضافة الشركة');
        } finally {
            setIsUploading(false);
            toast.dismiss('logoUpload');
        }
    };

    const openEditCompanyModal = (comp: OperatingCompany, e?: React.MouseEvent) => {
        if (e) e.stopPropagation();
        setEditingCompany(comp);
        setEditCompanyName(comp.name);
        setEditCompanyLogoFile(null);
        if (editFileInputRef.current) editFileInputRef.current.value = '';
    };

    const handleSaveCompanyEdit = async () => {
        if (!editingCompany) return;
        const trimmedName = editCompanyName.trim();
        if (!trimmedName) {
            toast.error('يرجى إدخال اسم الشركة');
            return;
        }
        const duplicate = companies.some(
            (c) => c.id !== editingCompany.id && c.name.trim().toLowerCase() === trimmedName.toLowerCase()
        );
        if (duplicate) {
            toast.error('توجد شركة أخرى بنفس الاسم بالفعل');
            return;
        }

        setIsSavingEdit(true);
        try {
            let logoUrl: string | undefined = editingCompany.logo;
            if (editCompanyLogoFile) {
                toast.loading('جاري تحديث الشعار...', { id: 'editLogoUpload' });
                logoUrl = await uploadImage(editCompanyLogoFile, 'companies');
                toast.success('تم رفع الشعار الجديد', { id: 'editLogoUpload' });
            }

            await updateOperatingCompany({
                ...editingCompany,
                name: trimmedName,
                ...(logoUrl ? { logo: logoUrl } : {}),
            });
            setEditingCompany(null);
            setEditCompanyLogoFile(null);
            toast.success('تم تحديث بيانات الشركة بنجاح');
        } catch (err) {
            console.error(err);
            toast.error('حدث خطأ أثناء تعديل الشركة');
        } finally {
            setIsSavingEdit(false);
            toast.dismiss('editLogoUpload');
        }
    };

    const getOtherCompaniesForBranch = (branchId: string, currentCompanyId: string) => {
        return companies.filter((c) => c.id !== currentCompanyId && (c.branchIds || []).includes(branchId));
    };

    const getCoveredCitiesCount = (comp: OperatingCompany) => {
        const ids = new Set(comp.branchIds || []);
        const citySet = new Set<string>();
        branches.forEach((b) => {
            if (ids.has(b.id)) {
                citySet.add(resolveBranchCity(b));
            }
        });
        return citySet.size;
    };

    const displayedCompanies = companies
        .filter((c) => !companySearch.trim() || c.name.toLowerCase().includes(companySearch.trim().toLowerCase()))
        .slice()
        .sort((a, b) => {
            if (companySort === 'branches') {
                return (b.branchIds?.length || 0) - (a.branchIds?.length || 0);
            }
            if (companySort === 'alpha') {
                return a.name.localeCompare(b.name, 'ar');
            }
            return (b.createdAt || 0) - (a.createdAt || 0);
        });

    const handleDeleteCompany = async (id: string, e: React.MouseEvent) => {
        e.stopPropagation();
        if (window.confirm('هل أنت متأكد من حذف هذه الشركة التشغيلية؟ لن يتم حذف الفروع بل سيتم إزالة ارتباطها فقط.')) {
            try {
                await deleteOperatingCompany(id);
                if (selectedCompanyId === id) setSelectedCompanyId(null);
                toast.success('تم الحذف بنجاح');
            } catch {
                toast.error('حدث خطأ أثناء الحذف');
            }
        }
    };

    const handleAddBranchesToCompany = async () => {
        if (!selectedCompany || branchesToAdd.length === 0) return;

        try {
            await updateOperatingCompany({
                ...selectedCompany,
                branchIds: [...(selectedCompany.branchIds || []), ...branchesToAdd]
            });
            setBranchesToAdd([]);
            setActiveTab('linked');
            toast.success('تم ربط الفروع بالشركة بنجاح');
        } catch {
            toast.error('حدث خطأ أثناء الربط');
        }
    };

    const handleRemoveBranchFromCompany = async (branchId: string) => {
        if (!selectedCompany) return;
        if (window.confirm('هل أنت متأكد من إزالة هذا الفرع من الشركة؟ لن يتم حذفه من النظام الكلي.')) {
            try {
                await updateOperatingCompany({
                    ...selectedCompany,
                    branchIds: (selectedCompany.branchIds || []).filter(id => id !== branchId)
                });
                toast.success('تم إزالة الفرع من الشركة');
            } catch {
                toast.error('حدث خطأ أثناء الإزالة');
            }
        }
    };

    
    const branchColumns: import('./ExportPreviewModal').ColumnDef[] = [
        { id: 'city', label: 'المدينة' },
        { id: 'name', label: 'اسم الفرع' },
        { id: 'managerName', label: 'اسم المسؤول' },
        { id: 'phone', label: 'رقم التواصل' },
        { id: 'address', label: 'العنوان' },
        { id: 'mapUrl', label: 'رابط خرائط جوجل' }
    ];

    const getPreviewData = () => {
        if (!selectedCompany || !selectedCompany.branchIds) return [];
        let companyBranches = selectedCompany.branchIds.map(id => branches.find(b => b.id === id)).filter(Boolean) as Branch[];
        companyBranches = companyBranches.sort((a, b) => resolveBranchCity(a).localeCompare(resolveBranchCity(b), 'ar'));
        return companyBranches.map(b => ({
            city: resolveBranchCity(b),
            name: b.name,
            managerName: b.managerName || 'غير محدد',
            phone: b.phone || 'غير محدد',
            address: b.address,
            mapUrl: b.mapUrl || `https://www.google.com/maps/search/?api=1&query=${b.latitude},${b.longitude}`
        }));
    };

    const handleConfirmExportExcel = async (orderedVisibleColumns: import('./ExportPreviewModal').ColumnDef[]) => {
        const previewData = getPreviewData();
        if (previewData.length === 0) {
            toast.error('لا يوجد فروع لتصديرها');
            return;
        }

        const headers = ['م', ...orderedVisibleColumns.map(c => c.label)];
        const data = previewData.map((b, index) => {
            const row: Record<string, string | number> = { 'م': index + 1 };
            orderedVisibleColumns.forEach(c => {
                row[c.label] = b[c.id as keyof typeof b];
            });
            return row;
        });

        const XLSX = await import('xlsx');
        const ws = XLSX.utils.json_to_sheet(data, { header: headers });
        ws['!dir'] = 'rtl';
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, "الفروع التابعة");
        XLSX.writeFile(wb, `${selectedCompany?.name}_branches.xlsx`);
        toast.success('تم تصدير الإكسل بنجاح');
    };

    const handleExportWord = () => {
        if (!selectedCompany || !selectedCompany.branchIds) {
            toast.error('لا توجد فروع لتصديرها');
            return;
        }
        
        let companyBranches = selectedCompany.branchIds.map(id => branches.find(b => b.id === id)).filter(Boolean) as Branch[];
        if (companyBranches.length === 0) {
            toast.error('لا توجد فروع لتصديرها');
            return;
        }

        companyBranches = companyBranches.sort((a, b) => (a.city || '').localeCompare(b.city || '', 'ar'));

        const htmlContent = `
            <html xmlns:o='urn:schemas-microsoft-com:office:office' xmlns:w='urn:schemas-microsoft-com:office:word' xmlns='http://www.w3.org/TR/REC-html40'>
            <head>
                <meta charset="utf-8">
                <title>فروع ${selectedCompany.name}</title>
                <style>
                    body { font-family: 'Arial', sans-serif; direction: rtl; }
                    table { border-collapse: collapse; width: 100%; margin-top: 20px; }
                    th, td { border: 1px solid #000; padding: 10px; text-align: right; }
                    th { background-color: #f2f2f2; font-weight: bold; }
                    h1 { color: #2563eb; text-align: center; border-bottom: 2px solid #2563eb; padding-bottom: 10px; }
                    .footer { margin-top: 30px; text-align: center; color: #666; font-size: 12px; }
                    a { color: #2563eb; text-decoration: none; font-weight: bold; }
                </style>
            </head>
            <body>
                <h1>قائمة الفروع التابعة لشركة: ${selectedCompany.name}</h1>
                <p>إجمالي عدد الفروع: <strong>${companyBranches.length}</strong></p>
                <table>
                    <tr>
                        <th>م</th>
                        <th>المدينة</th>
                        <th>اسم الفرع</th>
                        <th>اسم المستلم</th>
                        <th>رقم الهاتف</th>
                        <th>العنوان</th>
                        <th>موقع الفرع</th>
                    </tr>
                    ${companyBranches.map((b, i) => `
                        <tr>
                            <td>${i + 1}</td>
                            <td>${resolveBranchCity(b)}</td>
                            <td>${b.name}</td>
                            <td>${b.managerName || 'غير محدد'}</td>
                            <td dir="ltr" style="text-align: right;">${b.phone || 'غير محدد'}</td>
                            <td>${b.address}</td>
                            <td><a href="https://www.google.com/maps/search/?api=1&query=${b.latitude},${b.longitude}">عرض في خرائط قوقل</a></td>
                        </tr>
                    `).join('')}
                </table>
                <div class="footer">تم التصدير من نظام إدارة الفروع</div>
            </body>
            </html>
        `;

        const blob = new Blob(['\ufeff', htmlContent], {
            type: 'application/msword'
        });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `فروع_${selectedCompany.name}.doc`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
        toast.success('تم تصدير ملف وورد بنجاح');
    };

    const companyBranchesList = selectedCompany?.branchIds?.map(id => branches.find(b => b.id === id)).filter(Boolean) as Branch[] || [];

    const displayedMapBranches = selectedCompany ? companyBranchesList : branches;

    return (
        <div className="ocv-root">
            {/* Mobile Top Navigation Bar */}
            <div className="ocv-mobile-nav">
                <button
                    type="button"
                    onClick={onBack}
                    style={{
                        background: 'var(--bg-color)',
                        border: '1px solid var(--border-color)',
                        color: 'var(--text-primary)',
                        padding: '8px 12px',
                        borderRadius: '10px',
                        fontWeight: 800,
                        fontSize: '12.5px',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        cursor: 'pointer',
                    }}
                >
                    <ArrowRight size={16} /> رجوع
                </button>

                <div style={{ display: 'flex', gap: '4px', padding: '3px', borderRadius: '11px', background: 'var(--bg-color)', border: '1px solid var(--border-color)' }}>
                    <button
                        type="button"
                        onClick={() => setMobilePane('list')}
                        style={{
                            border: 'none',
                            padding: '6px 12px',
                            borderRadius: '8px',
                            fontSize: '12px',
                            fontWeight: 800,
                            cursor: 'pointer',
                            background: mobilePane === 'list' ? 'var(--primary-color)' : 'transparent',
                            color: mobilePane === 'list' ? '#fff' : 'var(--text-secondary)',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '5px',
                        }}
                    >
                        <Building2 size={14} /> الشركات ({companies.length})
                    </button>
                    <button
                        type="button"
                        onClick={() => setMobilePane('map')}
                        style={{
                            border: 'none',
                            padding: '6px 12px',
                            borderRadius: '8px',
                            fontSize: '12px',
                            fontWeight: 800,
                            cursor: 'pointer',
                            background: mobilePane === 'map' ? 'var(--primary-color)' : 'transparent',
                            color: mobilePane === 'map' ? '#fff' : 'var(--text-secondary)',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '5px',
                        }}
                    >
                        <MapIcon size={14} /> الخريطة ({displayedMapBranches.length})
                    </button>
                </div>
            </div>

            {/* Sidebar */}
            <div className={`ocv-sidebar custom-scrollbar ${mobilePane !== 'list' ? 'is-hidden-mobile' : ''}`}>
                <div style={{ padding: '18px 16px', borderBottom: '1px solid var(--border-color)' }}>
                    <button 
                        type="button"
                        className="mobile-hide"
                        onClick={onBack}
                        style={{
                            background: 'transparent',
                            border: 'none',
                            padding: '6px 0',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '8px',
                            fontWeight: 800,
                            color: 'var(--text-secondary)',
                            marginBottom: '16px',
                            transition: 'all 0.2s',
                            fontSize: '14.5px'
                        }}
                        onMouseEnter={e => e.currentTarget.style.color = 'var(--primary-color)'}
                        onMouseLeave={e => e.currentTarget.style.color = 'var(--text-secondary)'}
                    >
                        <ArrowRight size={18} /> العودة للوحة التحكم
                    </button>
                    
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '14px' }}>
                        <div style={{ background: 'rgba(37, 99, 235, 0.12)', color: 'var(--primary-color)', padding: '9px', borderRadius: '11px' }}>
                            <Building2 size={21} />
                        </div>
                        <h2 style={{ fontSize: '1.25rem', fontWeight: 900, margin: 0, color: 'var(--text-primary)' }}>الشركات التشغيلية</h2>
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                        <input 
                            type="text" 
                            placeholder="اسم الشركة الجديدة..." 
                            value={newCompanyName}
                            onChange={e => setNewCompanyName(e.target.value)}
                            style={{
                                padding: '14px 16px',
                                borderRadius: '12px',
                                border: '1px solid var(--border-color)',
                                background: 'var(--bg-color)',
                                outline: 'none',
                                color: 'var(--text-primary)',
                                fontSize: '14px',
                                fontWeight: 600
                            }}
                        />
                        
                        <div style={{ display: 'flex', gap: '8px' }}>
                            <button 
                                onClick={() => fileInputRef.current?.click()}
                                style={{
                                    background: newCompanyLogoFile ? 'rgba(16, 185, 129, 0.1)' : 'transparent',
                                    color: newCompanyLogoFile ? '#10b981' : 'var(--text-secondary)',
                                    border: '1px dashed ' + (newCompanyLogoFile ? '#10b981' : 'var(--border-color)'),
                                    borderRadius: '12px',
                                    padding: '12px',
                                    cursor: 'pointer',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    transition: 'all 0.2s',
                                    flex: 1
                                }}
                                title="إرفاق شعار"
                            >
                                <Upload size={18} />
                            </button>
                            <input 
                                type="file" 
                                ref={fileInputRef}
                                style={{ display: 'none' }}
                                accept="image/png, image/jpeg, image/webp"
                                onChange={e => {
                                    if (e.target.files && e.target.files[0]) {
                                        setNewCompanyLogoFile(e.target.files[0]);
                                    }
                                }}
                            />
                            <button 
                                onClick={handleAddCompany}
                                disabled={!newCompanyName.trim() || isUploading}
                                style={{
                                    background: 'var(--primary-color)',
                                    color: 'white',
                                    border: 'none',
                                    borderRadius: '12px',
                                    padding: '0 24px',
                                    cursor: newCompanyName.trim() && !isUploading ? 'pointer' : 'not-allowed',
                                    opacity: newCompanyName.trim() && !isUploading ? 1 : 0.5,
                                    transition: 'all 0.2s',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    gap: '6px',
                                    fontWeight: 'bold',
                                    flex: 2
                                }}
                            >
                                {isUploading ? <div style={{width: 18, height: 18, border: '2px solid white', borderTopColor: 'transparent', borderRadius: '50%', animation: 'spin 1s linear infinite'}} /> : <><Plus size={18} /> إضافة</>}
                            </button>
                        </div>
                    </div>
                </div>

                <div style={{ padding: '12px 16px 0', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <div style={{ position: 'relative' }}>
                        <Search size={15} color="var(--text-secondary)" style={{ position: 'absolute', right: '11px', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }} />
                        <input
                            type="text"
                            placeholder="بحث عن شركة مشغلة..."
                            value={companySearch}
                            onChange={(e) => setCompanySearch(e.target.value)}
                            style={{
                                width: '100%',
                                padding: '9px 34px 9px 12px',
                                borderRadius: '11px',
                                border: '1px solid var(--border-color)',
                                background: 'var(--bg-color)',
                                color: 'var(--text-primary)',
                                fontSize: '13px',
                                outline: 'none',
                            }}
                        />
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '4px', padding: '3px', borderRadius: '10px', background: 'var(--bg-color)', border: '1px solid var(--border-color)' }}>
                        {[
                            { id: 'newest' as const, label: 'الأحدث' },
                            { id: 'branches' as const, label: 'الأكثر فروعاً' },
                            { id: 'alpha' as const, label: 'أبجدياً' },
                        ].map((opt) => (
                            <button
                                key={opt.id}
                                type="button"
                                onClick={() => setCompanySort(opt.id)}
                                style={{
                                    border: 'none',
                                    padding: '6px 4px',
                                    borderRadius: '7px',
                                    fontSize: '11.5px',
                                    fontWeight: 800,
                                    cursor: 'pointer',
                                    background: companySort === opt.id ? 'var(--primary-color)' : 'transparent',
                                    color: companySort === opt.id ? '#fff' : 'var(--text-secondary)',
                                }}
                            >
                                {opt.label}
                            </button>
                        ))}
                    </div>
                </div>

                <div style={{ padding: '12px 16px 16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    {displayedCompanies.map(comp => {
                        const isSelected = selectedCompanyId === comp.id;
                        const coveredCitiesCount = getCoveredCitiesCount(comp);
                        return (
                            <div 
                                key={comp.id}
                                onClick={() => {
                                    setSelectedCompanyId(comp.id);
                                    if (selectedCompanyId !== comp.id) {
                                        setShowManagementPanel(false);
                                    }
                                }}
                                onDoubleClick={() => {
                                    setSelectedCompanyId(comp.id);
                                    setShowManagementPanel(true);
                                }}
                                style={{
                                    padding: '13px',
                                    borderRadius: '16px',
                                    background: isSelected ? 'rgba(37, 99, 235, 0.08)' : 'var(--bg-color)',
                                    border: `1.5px solid ${isSelected ? 'var(--primary-color)' : 'var(--border-color)'}`,
                                    cursor: 'pointer',
                                    display: 'flex',
                                    flexDirection: 'column',
                                    transition: 'all 0.2s',
                                    gap: '10px'
                                }}
                            >
                                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                                    {comp.logo ? (
                                        <div style={{ width: '44px', height: '44px', borderRadius: '11px', background: '#ffffff', padding: '4px', display: 'flex', alignItems: 'center', justifyContent: 'center', border: '1px solid var(--border-color)', flexShrink: 0 }}>
                                            <img src={comp.logo} alt={comp.name} style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
                                        </div>
                                    ) : (
                                        <div style={{ width: '44px', height: '44px', borderRadius: '11px', background: 'rgba(37, 99, 235, 0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                                            <Building2 size={20} color="var(--primary-color)" />
                                        </div>
                                    )}
                                    <div style={{ flex: 1, minWidth: 0 }}>
                                        <div style={{ fontWeight: 800, fontSize: '14.5px', color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{comp.name}</div>
                                        <div style={{ fontSize: '12px', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '6px', marginTop: '3px', flexWrap: 'wrap' }}>
                                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                                                <MapPin size={12} color="var(--primary-color)" /> {comp.branchIds?.length || 0} فرع
                                            </span>
                                            {coveredCitiesCount > 0 && (
                                                <span style={{ background: 'rgba(16, 185, 129, 0.12)', color: 'var(--success)', padding: '1px 7px', borderRadius: '999px', fontSize: '10.5px', fontWeight: 800 }}>
                                                    تغطي {coveredCitiesCount} {coveredCitiesCount === 1 ? 'مدينة' : coveredCitiesCount === 2 ? 'مدينتين' : coveredCitiesCount <= 10 ? 'مدن' : 'مدينة'}
                                                </span>
                                            )}
                                        </div>
                                    </div>
                                    <div style={{ display: 'flex', gap: '5px', flexShrink: 0 }}>
                                        <button
                                            type="button"
                                            onClick={(e) => openEditCompanyModal(comp, e)}
                                            style={{
                                                background: 'rgba(37, 99, 235, 0.1)',
                                                border: 'none',
                                                padding: '8px',
                                                borderRadius: '9px',
                                                cursor: 'pointer',
                                                color: 'var(--primary-color)',
                                                flexShrink: 0,
                                            }}
                                            title="تعديل اسم أو شعار الشركة"
                                        >
                                            <Edit2 size={15} />
                                        </button>
                                        <button 
                                            type="button"
                                            onClick={(e) => handleDeleteCompany(comp.id, e)}
                                            style={{
                                                background: 'rgba(239, 68, 68, 0.1)',
                                                border: 'none',
                                                padding: '8px',
                                                borderRadius: '9px',
                                                cursor: 'pointer',
                                                color: 'var(--error)',
                                                flexShrink: 0,
                                            }}
                                            title="حذف الشركة"
                                        >
                                            <Trash2 size={15} />
                                        </button>
                                    </div>
                                </div>

                                {/* Clear Touch Action Buttons (works cleanly on mobile & desktop) */}
                                <div style={{ display: 'flex', gap: '6px' }}>
                                    <button
                                        type="button"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            setSelectedCompanyId(comp.id);
                                            setShowManagementPanel(true);
                                        }}
                                        style={{
                                            flex: 1,
                                            padding: '7px 10px',
                                            borderRadius: '10px',
                                            border: '1px solid rgba(37, 99, 235, 0.25)',
                                            background: 'rgba(37, 99, 235, 0.1)',
                                            color: 'var(--primary-color)',
                                            fontWeight: 800,
                                            fontSize: '12px',
                                            display: 'inline-flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            gap: '5px',
                                            cursor: 'pointer',
                                        }}
                                    >
                                        <Settings size={13} /> إدارة الفروع
                                    </button>
                                    <button
                                        type="button"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            setSelectedCompanyId(comp.id);
                                            setShowManagementPanel(false);
                                            setMobilePane('map');
                                        }}
                                        style={{
                                            flex: 1,
                                            padding: '7px 10px',
                                            borderRadius: '10px',
                                            border: '1px solid rgba(16, 185, 129, 0.25)',
                                            background: 'rgba(16, 185, 129, 0.1)',
                                            color: 'var(--success)',
                                            fontWeight: 800,
                                            fontSize: '12px',
                                            display: 'inline-flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            gap: '5px',
                                            cursor: 'pointer',
                                        }}
                                    >
                                        <MapIcon size={13} /> عرض الخريطة
                                    </button>
                                </div>
                            </div>
                        );
                    })}
                    {displayedCompanies.length === 0 && (
                        <div style={{ textAlign: 'center', padding: '36px 10px', color: 'var(--text-secondary)', fontSize: '13.5px' }}>
                            {companies.length === 0 ? 'لا توجد شركات حتى الآن.' : 'لا توجد شركات مطابقة للبحث.'}
                        </div>
                    )}
                </div>
            </div>

            {/* Main Content Area */}
            <div className={`ocv-map-area ${mobilePane !== 'map' ? 'is-hidden-mobile' : ''}`}>
                {/* Floating Context Pill on Mobile Map */}
                <div className="ocv-map-pill">
                    <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 800, fontSize: '13px', color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {selectedCompany ? selectedCompany.name : 'جميع الفروع المسجلة'}
                        </div>
                        <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
                            {displayedMapBranches.length} فرع على الخريطة
                        </div>
                    </div>
                    <div style={{ display: 'flex', gap: '6px', flexShrink: 0 }}>
                        {selectedCompany && (
                            <button
                                type="button"
                                onClick={() => setShowManagementPanel(true)}
                                style={{
                                    border: 'none',
                                    background: 'var(--primary-color)',
                                    color: '#fff',
                                    padding: '7px 11px',
                                    borderRadius: '9px',
                                    fontSize: '12px',
                                    fontWeight: 800,
                                    cursor: 'pointer',
                                }}
                            >
                                الفروع ({companyBranchesList.length})
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={() => setMobilePane('list')}
                            style={{
                                border: '1px solid var(--border-color)',
                                background: 'var(--bg-color)',
                                color: 'var(--text-primary)',
                                padding: '7px 10px',
                                borderRadius: '9px',
                                fontSize: '12px',
                                fontWeight: 700,
                                cursor: 'pointer',
                            }}
                        >
                            تغيير
                        </button>
                    </div>
                </div>

                <MapContainer 
                    center={[24.7136, 46.6753]} 
                    zoom={5} 
                    style={{ height: '100%', width: '100%', background: '#1e293b', zIndex: 1 }}
                    zoomControl={false}
                >
                    <TileLayer
                        attribution='&copy; Google Maps'
                        url="https://mt1.google.com/vt/lyrs=m&x={x}&y={y}&z={z}&hl=ar"
                    />
                    <MarkerClusterGroup chunkedLoading maxClusterRadius={40}>
                    {displayedMapBranches.map(branch => {
                        const isOpen = isCurrentlyOpen(branch);
                        return (
                        <Marker 
                            key={branch.id} 
                            position={[branch.latitude || 24.7136, branch.longitude || 46.6753]}
                            icon={createBranchIcon(branch, isOpen)}
                        >
                            <Popup>
                                <div style={{ padding: '8px', textAlign: 'right', direction: 'rtl' }}>
                                    <h4 style={{ margin: '0 0 4px', fontWeight: 800 }}>{branch.name}</h4>
                                    <p style={{ margin: '0 0 12px', fontSize: '12px', color: '#666' }}>{branch.address}</p>
                                    <button 
                                        onClick={() => handleShare(branch)}
                                        style={{ width: '100%', background: 'var(--primary-color)', color: 'white', border: 'none', padding: '6px', borderRadius: '8px', fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', cursor: 'pointer' }}
                                    >
                                        <Share2 size={14} /> مشاركة
                                    </button>
                                </div>
                            </Popup>
                        </Marker>
                        );
                    })}
                    </MarkerClusterGroup>
                    <MapAutoCenter
                        branches={displayedMapBranches}
                        invalidateKey={`${selectedCompanyId || 'all'}-${mobilePane}-${showManagementPanel}`}
                    />
                </MapContainer>

                {/* Responsive Floating Sidebar / Bottom-Sheet for Selected Company */}
                {selectedCompany && showManagementPanel && (
                    <div className="ocv-drawer animate-fade-in">
                        <div style={{ padding: '18px 18px 14px', borderBottom: '1px solid var(--border-color)' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px', gap: '10px' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
                                    {selectedCompany.logo && (
                                        <div style={{ width: '48px', height: '48px', borderRadius: '14px', background: '#ffffff', padding: '5px', border: '1px solid var(--border-color)', flexShrink: 0 }}>
                                            <img src={selectedCompany.logo} alt={selectedCompany.name} style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
                                        </div>
                                    )}
                                    <h2 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 900, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                        {selectedCompany.name}
                                    </h2>
                                </div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                                    <button
                                        type="button"
                                        onClick={() => openEditCompanyModal(selectedCompany)}
                                        style={{ background: 'rgba(37, 99, 235, 0.1)', color: 'var(--primary-color)', border: '1px solid rgba(37, 99, 235, 0.25)', width: '36px', height: '36px', borderRadius: '10px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', flexShrink: 0 }}
                                        title="تعديل اسم أو شعار الشركة"
                                    >
                                        <Edit2 size={16} />
                                    </button>
                                    <button 
                                        type="button"
                                        onClick={() => setShowManagementPanel(false)}
                                        style={{ background: 'var(--bg-color)', color: 'var(--text-secondary)', border: '1px solid var(--border-color)', width: '36px', height: '36px', borderRadius: '10px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', flexShrink: 0 }}
                                        title="إغلاق النافذة"
                                    >
                                        <X size={18} />
                                    </button>
                                </div>
                            </div>
                            
                            <div style={{ display: 'flex', gap: '8px', marginBottom: '14px' }}>
                                <button 
                                    type="button"
                                    onClick={() => setIsExportModalOpen(true)}
                                    style={{ flex: 1, background: 'rgba(16, 185, 129, 0.12)', color: 'var(--success)', border: '1px solid rgba(16, 185, 129, 0.25)', padding: '9px', borderRadius: '11px', fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', cursor: 'pointer', fontSize: '13px' }}
                                >
                                    <FileSpreadsheet size={16} /> إكسل
                                </button>
                                <button 
                                    type="button"
                                    onClick={handleExportWord}
                                    style={{ flex: 1, background: 'rgba(37, 99, 235, 0.12)', color: 'var(--primary-color)', border: '1px solid rgba(37, 99, 235, 0.25)', padding: '9px', borderRadius: '11px', fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', cursor: 'pointer', fontSize: '13px' }}
                                >
                                    <FileText size={16} /> وورد
                                </button>
                            </div>

                            <div style={{ display: 'flex', gap: '6px', background: 'var(--bg-color)', padding: '4px', borderRadius: '13px', border: '1px solid var(--border-color)' }}>
                                <button 
                                    type="button"
                                    onClick={() => setActiveTab('linked')}
                                    style={{ flex: 1, background: activeTab === 'linked' ? 'var(--surface-color)' : 'transparent', color: activeTab === 'linked' ? 'var(--primary-color)' : 'var(--text-secondary)', border: 'none', padding: '9px', borderRadius: '10px', fontWeight: 800, cursor: 'pointer', fontSize: '13px', boxShadow: activeTab === 'linked' ? 'var(--shadow-sm)' : 'none' }}
                                >
                                    الفروع ({companyBranchesList.length})
                                </button>
                                <button 
                                    type="button"
                                    onClick={() => setActiveTab('available')}
                                    style={{ flex: 1, background: activeTab === 'available' ? 'var(--surface-color)' : 'transparent', color: activeTab === 'available' ? 'var(--primary-color)' : 'var(--text-secondary)', border: 'none', padding: '9px', borderRadius: '10px', fontWeight: 800, cursor: 'pointer', fontSize: '13px', boxShadow: activeTab === 'available' ? 'var(--shadow-sm)' : 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}
                                >
                                    إضافة المزيد
                                    {branchesToAdd.length > 0 && <span style={{ background: 'var(--primary-color)', color: '#fff', padding: '2px 7px', borderRadius: '999px', fontSize: '11px' }}>{branchesToAdd.length}</span>}
                                </button>
                            </div>
                        </div>

                        <div style={{ flex: 1, overflowY: 'auto', padding: '14px 18px' }} className="custom-scrollbar">
                            {activeTab === 'linked' && (
                                <div className="animate-fade-in" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                                    {companyBranchesList.map(branch => {
                                        const otherCompanies = getOtherCompaniesForBranch(branch.id, selectedCompany.id);
                                        return (
                                        <div key={branch.id} style={{ padding: '13px', borderRadius: '14px', border: '1px solid var(--border-color)', background: 'var(--bg-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
                                            <div style={{ minWidth: 0 }}>
                                                <div style={{ fontWeight: 800, fontSize: '13.5px', color: 'var(--text-primary)', marginBottom: '2px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{branch.name}</div>
                                                <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>{resolveBranchCity(branch)}</div>
                                                {otherCompanies.length > 0 && (
                                                    <div style={{ fontSize: '11px', color: 'var(--primary-color)', marginTop: '4px', fontWeight: 700 }}>
                                                        مشترك أيضاً مع: {otherCompanies.map(c => c.name).join('، ')}
                                                    </div>
                                                )}
                                            </div>
                                            <div style={{ display: 'flex', gap: '6px', flexShrink: 0 }}>
                                                <button 
                                                    type="button"
                                                    onClick={() => handleShare(branch)}
                                                    style={{ background: 'rgba(37, 99, 235, 0.1)', color: 'var(--primary-color)', border: 'none', width: '34px', height: '34px', borderRadius: '9px', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                                                    title="مشاركة"
                                                >
                                                    <Share2 size={15} />
                                                </button>
                                                <button 
                                                    type="button"
                                                    onClick={() => handleRemoveBranchFromCompany(branch.id)}
                                                    style={{ background: 'rgba(239, 68, 68, 0.1)', color: 'var(--error)', border: 'none', width: '34px', height: '34px', borderRadius: '9px', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                                                    title="إزالة الفرع من الشركة"
                                                >
                                                    <X size={15} />
                                                </button>
                                            </div>
                                        </div>
                                        );
                                    })}
                                    {companyBranchesList.length === 0 && (
                                        <div style={{ textAlign: 'center', padding: '32px 16px', color: 'var(--text-secondary)', fontSize: '13.5px' }}>
                                            لا توجد فروع مرتبطة حالياً.
                                        </div>
                                    )}
                                    
                                    {onAddNewBranch && (
                                        <button
                                            type="button"
                                            onClick={() => onAddNewBranch(selectedCompany.id)}
                                            style={{ marginTop: '6px', background: 'var(--bg-color)', color: 'var(--primary-color)', border: '1.5px dashed var(--border-color)', padding: '13px', borderRadius: '14px', fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', cursor: 'pointer', fontSize: '13.5px' }}
                                        >
                                            <Plus size={17} /> إنشاء فرع جديد للشركة
                                        </button>
                                    )}
                                </div>
                            )}

                            {activeTab === 'available' && (
                                <div className="animate-fade-in" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                                        <input 
                                            type="text" 
                                            placeholder="ابحث بالاسم أو المدينة..." 
                                            value={branchSearch}
                                            onChange={e => setBranchSearch(e.target.value)}
                                            style={{ width: '100%', padding: '11px 14px', borderRadius: '11px', border: '1px solid var(--border-color)', background: 'var(--bg-color)', color: 'var(--text-primary)', outline: 'none', fontSize: '13.5px' }}
                                        />
                                        <button 
                                            type="button"
                                            onClick={handleAddBranchesToCompany}
                                            disabled={branchesToAdd.length === 0}
                                            style={{ width: '100%', background: 'var(--success)', color: '#fff', border: 'none', padding: '11px', borderRadius: '11px', fontWeight: 800, cursor: branchesToAdd.length > 0 ? 'pointer' : 'not-allowed', opacity: branchesToAdd.length > 0 ? 1 : 0.5, fontSize: '13.5px' }}
                                        >
                                            تأكيد الربط ({branchesToAdd.length})
                                        </button>
                                    </div>

                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '4px' }}>
                                        {filteredAvailableBranches.map(b => {
                                            const isSelected = branchesToAdd.includes(b.id);
                                            const otherCompanies = getOtherCompaniesForBranch(b.id, selectedCompany.id);
                                            return (
                                                <div 
                                                    key={b.id} 
                                                    onClick={() => {
                                                        if (isSelected) setBranchesToAdd(branchesToAdd.filter(id => id !== b.id));
                                                        else setBranchesToAdd([...branchesToAdd, b.id]);
                                                    }}
                                                    style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '12px', cursor: 'pointer', borderRadius: '12px', border: `1.5px solid ${isSelected ? 'var(--primary-color)' : 'var(--border-color)'}`, background: isSelected ? 'rgba(37, 99, 235, 0.08)' : 'var(--bg-color)', transition: 'all 0.18s' }}
                                                >
                                                    <div style={{ width: '20px', height: '20px', borderRadius: '6px', border: `2px solid ${isSelected ? 'var(--primary-color)' : 'var(--border-color)'}`, background: isSelected ? 'var(--primary-color)' : 'transparent', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                                                        {isSelected && <svg width="12" height="8" viewBox="0 0 14 10" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M1.5 5L5 8.5L12.5 1" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>}
                                                    </div>
                                                    <div style={{ minWidth: 0 }}>
                                                        <div style={{ fontWeight: 700, fontSize: '13.5px', color: 'var(--text-primary)' }}>{b.name}</div>
                                                        <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)' }}>{resolveBranchCity(b)}</div>
                                                        {otherCompanies.length > 0 && (
                                                            <div style={{ fontSize: '11px', color: '#0369a1', marginTop: '3px', fontWeight: 700 }}>
                                                                مربوط حالياً بـ: {otherCompanies.map(c => c.name).join('، ')} (يمكن ربطه هنا أيضاً)
                                                            </div>
                                                        )}
                                                    </div>
                                                </div>
                                            );
                                        })}
                                        {filteredAvailableBranches.length === 0 && (
                                            <div style={{ textAlign: 'center', padding: '20px', color: 'var(--text-secondary)', fontSize: '13.5px' }}>
                                                لا توجد فروع مطابقة.
                                            </div>
                                        )}
                                    </div>
                                </div>
                            )}
                        </div>
                    </div>
                )}
            </div>

            <ExportPreviewModal 
                isOpen={isExportModalOpen} 
                onClose={() => setIsExportModalOpen(false)} 
                title={selectedCompany?.name ? `فروع ${selectedCompany.name}` : 'الفروع'}
                columns={branchColumns}
                data={getPreviewData()}
                onExport={handleConfirmExportExcel}
            />

            {editingCompany && (
                <div
                    onClick={() => !isSavingEdit && setEditingCompany(null)}
                    style={{
                        position: 'fixed',
                        inset: 0,
                        background: 'rgba(15, 23, 42, 0.55)',
                        backdropFilter: 'blur(4px)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        padding: '16px',
                        zIndex: 1300,
                    }}
                >
                    <div
                        onClick={(e) => e.stopPropagation()}
                        dir="rtl"
                        style={{
                            width: '100%',
                            maxWidth: '420px',
                            background: 'var(--surface-color)',
                            borderRadius: '20px',
                            border: '1px solid var(--border-color)',
                            boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.28)',
                            padding: '20px',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '14px',
                        }}
                    >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 900, color: 'var(--text-primary)' }}>
                                تعديل الشركة التشغيلية
                            </h3>
                            <button
                                type="button"
                                onClick={() => !isSavingEdit && setEditingCompany(null)}
                                style={{ background: 'var(--bg-color)', border: '1px solid var(--border-color)', color: 'var(--text-secondary)', width: '32px', height: '32px', borderRadius: '9px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
                            >
                                <X size={16} />
                            </button>
                        </div>

                        <div>
                            <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                                اسم الشركة
                            </label>
                            <input
                                type="text"
                                value={editCompanyName}
                                onChange={(e) => setEditCompanyName(e.target.value)}
                                onKeyDown={(e) => e.key === 'Enter' && !isSavingEdit && handleSaveCompanyEdit()}
                                placeholder="أدخل اسم الشركة..."
                                style={{ width: '100%', padding: '11px 13px', borderRadius: '11px', border: '1px solid var(--border-color)', background: 'var(--bg-color)', color: 'var(--text-primary)', outline: 'none', fontSize: '14px', fontWeight: 700 }}
                            />
                        </div>

                        <div>
                            <input
                                type="file"
                                accept="image/*"
                                ref={editFileInputRef}
                                style={{ display: 'none' }}
                                onChange={(e) => {
                                    if (e.target.files && e.target.files[0]) setEditCompanyLogoFile(e.target.files[0]);
                                }}
                            />
                            <button
                                type="button"
                                onClick={() => editFileInputRef.current?.click()}
                                style={{ width: '100%', padding: '10px 12px', borderRadius: '11px', border: '1px dashed var(--border-color)', background: 'var(--bg-color)', color: editCompanyLogoFile ? 'var(--success)' : 'var(--text-secondary)', fontWeight: 700, fontSize: '13px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', cursor: 'pointer' }}
                            >
                                <Upload size={15} />
                                {editCompanyLogoFile ? editCompanyLogoFile.name : (editingCompany.logo ? 'تغيير الشعار الحالي (اختياري)' : 'إضافة شعار للشركة (اختياري)')}
                            </button>
                        </div>

                        <div style={{ fontSize: '12px', color: 'var(--text-secondary)', background: 'rgba(37, 99, 235, 0.07)', padding: '9px 12px', borderRadius: '10px', lineHeight: 1.5 }}>
                            سيتم تحديث الاسم والشعار مع الحفاظ على جميع الفروع المرتبطة حالياً ({editingCompany.branchIds?.length || 0} فرع).
                        </div>

                        <div style={{ display: 'flex', gap: '8px', marginTop: '4px' }}>
                            <button
                                type="button"
                                onClick={() => setEditingCompany(null)}
                                disabled={isSavingEdit}
                                style={{ flex: 1, padding: '10px', borderRadius: '11px', border: '1px solid var(--border-color)', background: 'var(--bg-color)', color: 'var(--text-secondary)', fontWeight: 800, cursor: 'pointer' }}
                            >
                                إلغاء
                            </button>
                            <button
                                type="button"
                                onClick={handleSaveCompanyEdit}
                                disabled={!editCompanyName.trim() || isSavingEdit}
                                style={{ flex: 2, padding: '10px', borderRadius: '11px', border: 'none', background: 'var(--primary-color)', color: '#fff', fontWeight: 800, cursor: editCompanyName.trim() && !isSavingEdit ? 'pointer' : 'not-allowed', opacity: editCompanyName.trim() && !isSavingEdit ? 1 : 0.6, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}
                            >
                                <Check size={16} />
                                {isSavingEdit ? 'جاري الحفظ...' : 'حفظ التعديلات'}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default OperatingCompaniesView;
