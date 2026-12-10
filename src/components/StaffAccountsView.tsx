import React, { useEffect, useState } from 'react';
import type { AdminPermission, StaffAccount } from '../types';
import {
    subscribeToStaffAccounts,
    addStaffAccount,
    updateStaffAccount,
    resetStaffPassword,
    deleteStaffAccount,
} from '../services/storage';
import {
    STAFF_PERMISSION_OPTIONS,
    STAFF_ROLE_PRESETS,
    getPermissionLabel,
} from '../utils/staffPermissions';
import {
    ShieldCheck,
    Plus,
    Edit2,
    Trash2,
    Key,
    Search,
    Copy,
    Check,
    X,
    Loader2,
    Ban,
    CheckCircle2,
    Eye,
    EyeOff,
} from 'lucide-react';
import toast from 'react-hot-toast';

const StaffAccountsView: React.FC = () => {
    const [staffList, setStaffList] = useState<StaffAccount[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [searchQuery, setSearchQuery] = useState('');

    // Add / Edit modal
    const [isFormOpen, setIsFormOpen] = useState(false);
    const [editingStaff, setEditingStaff] = useState<StaffAccount | null>(null);
    const [name, setName] = useState('');
    const [username, setUsername] = useState('');
    const [password, setPassword] = useState('');
    const [showPassword, setShowPassword] = useState(false);
    const [notes, setNotes] = useState('');
    const [isActive, setIsActive] = useState(true);
    const [permissions, setPermissions] = useState<AdminPermission[]>(['company_prices_read']);
    const [isSaving, setIsSaving] = useState(false);

    // Reset password modal
    const [passwordModalStaff, setPasswordModalStaff] = useState<StaffAccount | null>(null);
    const [newPassword, setNewPassword] = useState('');
    const [isUpdatingPassword, setIsUpdatingPassword] = useState(false);

    useEffect(() => {
        const unsub = subscribeToStaffAccounts((list) => {
            setStaffList(list);
            setIsLoading(false);
        });
        return () => unsub();
    }, []);

    const openCreateModal = () => {
        setEditingStaff(null);
        setName('');
        setUsername('');
        setPassword('');
        setShowPassword(false);
        setNotes('');
        setIsActive(true);
        setPermissions(['company_prices_read']);
        setIsFormOpen(true);
    };

    const openEditModal = (staff: StaffAccount) => {
        setEditingStaff(staff);
        setName(staff.name);
        setUsername(staff.username);
        setPassword('');
        setShowPassword(false);
        setNotes(staff.notes || '');
        setIsActive(staff.isActive !== false);
        setPermissions(Array.isArray(staff.permissions) ? staff.permissions : []);
        setIsFormOpen(true);
    };

    const togglePermission = (perm: AdminPermission) => {
        if (perm === '*') {
            setPermissions((prev) => (prev.includes('*') ? [] : ['*']));
            return;
        }
        setPermissions((prev) => {
            const withoutStar = prev.filter((p) => p !== '*');
            if (withoutStar.includes(perm)) {
                return withoutStar.filter((p) => p !== perm);
            }
            const next = [...withoutStar, perm];
            // If selecting write for company prices, no need to keep redundant read-only flag
            if (perm === 'company_prices_write') {
                return next.filter((p) => p !== 'company_prices_read');
            }
            if (perm === 'company_prices_read' && next.includes('company_prices_write')) {
                return next.filter((p) => p !== 'company_prices_write');
            }
            return next;
        });
    };

    const applyPreset = (presetPerms: AdminPermission[]) => {
        setPermissions([...presetPerms]);
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!name.trim()) {
            toast.error('يرجى إدخال اسم الموظف');
            return;
        }
        if (permissions.length === 0) {
            toast.error('يرجى اختيار صلاحية واحدة على الأقل للموظف');
            return;
        }

        setIsSaving(true);
        try {
            if (editingStaff) {
                await updateStaffAccount({
                    ...editingStaff,
                    name: name.trim(),
                    notes: notes.trim() || undefined,
                    isActive,
                    permissions,
                });
                toast.success('تم تحديث بيانات وصلاحيات الموظف بنجاح ✅');
            } else {
                await addStaffAccount({
                    name: name.trim(),
                    username: username.trim(),
                    password: password.trim(),
                    notes: notes.trim() || undefined,
                    isActive,
                    permissions,
                });
                toast.success('تم إنشاء حساب الموظف وتفعيل صلاحياته بنجاح 🎉');
            }
            setIsFormOpen(false);
        } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : 'تعذر حفظ بيانات الموظف';
            toast.error(msg);
        } finally {
            setIsSaving(false);
        }
    };

    const handleToggleActive = async (staff: StaffAccount) => {
        try {
            const nextActive = staff.isActive === false;
            await updateStaffAccount({ ...staff, isActive: nextActive });
            toast.success(nextActive ? `تم تفعيل حساب ${staff.name}` : `تم إيقاف حساب ${staff.name}`);
        } catch {
            toast.error('تعذر تغيير حالة الحساب');
        }
    };

    const handleDelete = async (staff: StaffAccount) => {
        if (!window.confirm(`هل أنت متأكد من حذف حساب الموظف "${staff.name}" نهائياً؟`)) {
            return;
        }
        try {
            await deleteStaffAccount(staff);
            toast.success('تم حذف حساب الموظف بنجاح');
        } catch {
            toast.error('تعذر حذف الحساب');
        }
    };

    const handleResetPassword = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!passwordModalStaff) return;
        setIsUpdatingPassword(true);
        try {
            await resetStaffPassword(passwordModalStaff, newPassword.trim());
            toast.success(`تم تحديث كلمة مرور ${passwordModalStaff.name} ✅`);
            setPasswordModalStaff(null);
            setNewPassword('');
        } catch (err: unknown) {
            toast.error(err instanceof Error ? err.message : 'تعذر تحديث كلمة المرور');
        } finally {
            setIsUpdatingPassword(false);
        }
    };

    const filteredStaff = staffList.filter((s) => {
        const q = searchQuery.trim().toLowerCase();
        if (!q) return true;
        return (
            s.name.toLowerCase().includes(q) ||
            s.username.toLowerCase().includes(q) ||
            (s.notes || '').toLowerCase().includes(q)
        );
    });

    const permissionGroups: Array<'القيادة' | 'العمليات والأسعار' | 'الإدارة والنظام' | 'المالية'> = [
        'القيادة',
        'العمليات والأسعار',
        'الإدارة والنظام',
        'المالية',
    ];

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
            {/* Top Banner & Action Bar */}
            <div
                className="glass animate-slide-up"
                style={{
                    padding: '20px',
                    borderRadius: '18px',
                    background: 'var(--surface-color)',
                    border: '1px solid var(--border-color)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '14px',
                }}
            >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <div
                            style={{
                                width: '44px',
                                height: '44px',
                                borderRadius: '13px',
                                background: 'linear-gradient(135deg, #2563eb 0%, #7c3aed 100%)',
                                color: '#fff',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                            }}
                        >
                            <ShieldCheck size={22} />
                        </div>
                        <div>
                            <h2 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 900, color: 'var(--text-primary)' }}>
                                الموظفون الإداريون والصلاحيات ({staffList.length})
                            </h2>
                            <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-secondary)' }}>
                                أنشئ حساباً لكل موظف وحدد بدقة الأقسام التي يستطيع فتحها أو تعديلها فقط.
                            </p>
                        </div>
                    </div>

                    <button
                        type="button"
                        onClick={openCreateModal}
                        style={{
                            background: 'linear-gradient(135deg, #2563eb 0%, #7c3aed 100%)',
                            color: '#fff',
                            border: 'none',
                            padding: '11px 16px',
                            borderRadius: '12px',
                            fontWeight: 800,
                            fontSize: '13.5px',
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '7px',
                            boxShadow: '0 6px 18px rgba(37, 99, 235, 0.25)',
                        }}
                    >
                        <Plus size={18} /> إضافة موظف وصلاحياته
                    </button>
                </div>

                <div
                    style={{
                        padding: '10px 14px',
                        borderRadius: '11px',
                        background: 'rgba(59, 130, 246, 0.08)',
                        border: '1px solid rgba(59, 130, 246, 0.2)',
                        fontSize: '12.5px',
                        color: 'var(--text-primary)',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: '10px',
                    }}
                >
                    <span>
                        🔐 يدخل الموظف عبر رابط الإدارة (<code dir="ltr">/admin</code>) أو رابط الأسعار (<code dir="ltr">/prices</code>) باستخدام <strong>اسم المستخدم</strong> وكلمة المرور، وتُبنى قائمته تلقائياً حسب صلاحياته فقط.
                    </span>
                    <button
                        type="button"
                        onClick={() => {
                            navigator.clipboard?.writeText(`${window.location.origin}/login?type=admin`);
                            toast.success('تم نسخ رابط دخول الموظفين والإدارة');
                        }}
                        style={{
                            background: 'var(--surface-color)',
                            border: '1px solid var(--border-color)',
                            color: 'var(--primary-color)',
                            borderRadius: '8px',
                            padding: '6px 10px',
                            fontSize: '12px',
                            fontWeight: 800,
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '5px',
                        }}
                    >
                        <Copy size={13} /> نسخ رابط الدخول
                    </button>
                </div>

                <div style={{ position: 'relative', maxWidth: '380px' }}>
                    <Search size={16} color="var(--text-secondary)" style={{ position: 'absolute', right: '12px', top: '50%', transform: 'translateY(-50%)' }} />
                    <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="ابحث بالاسم أو اسم المستخدم..."
                        style={{
                            width: '100%',
                            padding: '10px 36px 10px 12px',
                            borderRadius: '10px',
                            border: '1px solid var(--border-color)',
                            background: 'var(--bg-color)',
                            color: 'var(--text-primary)',
                            fontSize: '13.5px',
                        }}
                    />
                </div>
            </div>

            {/* Staff Cards Grid */}
            {isLoading ? (
                <div style={{ display: 'flex', justifyContent: 'center', padding: '48px' }}>
                    <Loader2 className="animate-spin" size={32} color="var(--primary-color)" />
                </div>
            ) : filteredStaff.length === 0 ? (
                <div
                    className="glass"
                    style={{
                        padding: '36px 20px',
                        borderRadius: '16px',
                        textAlign: 'center',
                        background: 'var(--surface-color)',
                        border: '1px solid var(--border-color)',
                        color: 'var(--text-secondary)',
                    }}
                >
                    <ShieldCheck size={40} style={{ opacity: 0.35, marginBottom: '10px' }} />
                    <div style={{ fontWeight: 800, fontSize: '15px', color: 'var(--text-primary)', marginBottom: '6px' }}>
                        لا يوجد موظفون مضافون حتى الآن
                    </div>
                    <div style={{ fontSize: '13px' }}>
                        اضغط على "إضافة موظف وصلاحياته" لإنشاء حساب لمدير مساعد أو موظف أسعار أو مسؤول فروع أو شركات تشغيلية.
                    </div>
                </div>
            ) : (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(310px, 1fr))', gap: '14px' }}>
                    {filteredStaff.map((staff) => {
                        const active = staff.isActive !== false;
                        const isFull = staff.permissions?.includes('*');
                        return (
                            <div
                                key={staff.id}
                                className="glass animate-slide-up"
                                style={{
                                    padding: '18px',
                                    borderRadius: '16px',
                                    background: 'var(--surface-color)',
                                    border: active ? '1px solid var(--border-color)' : '1px solid rgba(239,68,68,0.35)',
                                    opacity: active ? 1 : 0.78,
                                    display: 'flex',
                                    flexDirection: 'column',
                                    gap: '12px',
                                }}
                            >
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                                    <div>
                                        <div style={{ fontWeight: 900, fontSize: '1rem', color: 'var(--text-primary)' }}>{staff.name}</div>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '4px' }}>
                                            <code dir="ltr" style={{ fontSize: '12px', padding: '2px 7px', borderRadius: '6px', background: 'var(--bg-color)', border: '1px solid var(--border-color)', color: 'var(--primary-color)', fontWeight: 700 }}>
                                                {staff.username}
                                            </code>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    navigator.clipboard?.writeText(staff.username);
                                                    toast.success('تم نسخ اسم المستخدم');
                                                }}
                                                style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', padding: '2px' }}
                                                title="نسخ اسم المستخدم"
                                            >
                                                <Copy size={13} />
                                            </button>
                                        </div>
                                    </div>
                                    <span
                                        style={{
                                            fontSize: '11px',
                                            fontWeight: 800,
                                            padding: '3px 9px',
                                            borderRadius: '999px',
                                            background: active ? 'rgba(16, 185, 129, 0.12)' : 'rgba(239, 68, 68, 0.12)',
                                            color: active ? 'var(--success)' : 'var(--error)',
                                            display: 'inline-flex',
                                            alignItems: 'center',
                                            gap: '4px',
                                        }}
                                    >
                                        {active ? <CheckCircle2 size={12} /> : <Ban size={12} />}
                                        {active ? 'مفعّل' : 'موقوف'}
                                    </span>
                                </div>

                                {staff.notes && (
                                    <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>{staff.notes}</div>
                                )}

                                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                                    {(staff.permissions || []).map((perm) => (
                                        <span
                                            key={perm}
                                            style={{
                                                fontSize: '11.5px',
                                                fontWeight: 700,
                                                padding: '4px 9px',
                                                borderRadius: '8px',
                                                background: isFull || perm === '*'
                                                    ? 'rgba(124, 58, 237, 0.14)'
                                                    : 'rgba(59, 130, 246, 0.1)',
                                                color: isFull || perm === '*' ? '#7c3aed' : 'var(--primary-color)',
                                            }}
                                        >
                                            {getPermissionLabel(perm)}
                                        </span>
                                    ))}
                                </div>

                                <div style={{ display: 'flex', gap: '8px', marginTop: 'auto', paddingTop: '6px', borderTop: '1px solid var(--border-color)' }}>
                                    <button
                                        type="button"
                                        onClick={() => openEditModal(staff)}
                                        style={{ flex: 1, padding: '8px', borderRadius: '9px', border: '1px solid var(--border-color)', background: 'var(--bg-color)', color: 'var(--text-primary)', fontWeight: 700, fontSize: '12px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '5px' }}
                                    >
                                        <Edit2 size={13} /> الصلاحيات
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setPasswordModalStaff(staff);
                                            setNewPassword('');
                                        }}
                                        style={{ padding: '8px 10px', borderRadius: '9px', border: '1px solid var(--border-color)', background: 'var(--bg-color)', color: 'var(--text-primary)', fontWeight: 700, fontSize: '12px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                                        title="تغيير كلمة المرور"
                                    >
                                        <Key size={13} />
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => void handleToggleActive(staff)}
                                        style={{ padding: '8px 10px', borderRadius: '9px', border: 'none', background: active ? 'rgba(245, 158, 11, 0.12)' : 'rgba(16, 185, 129, 0.12)', color: active ? 'var(--accent-orange)' : 'var(--success)', fontWeight: 700, fontSize: '12px', cursor: 'pointer' }}
                                        title={active ? 'إيقاف الحساب مؤقتاً' : 'إعادة تفعيل الحساب'}
                                    >
                                        {active ? <Ban size={13} /> : <Check size={13} />}
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => void handleDelete(staff)}
                                        style={{ padding: '8px 10px', borderRadius: '9px', border: 'none', background: 'rgba(239, 68, 68, 0.1)', color: 'var(--error)', fontWeight: 700, fontSize: '12px', cursor: 'pointer' }}
                                        title="حذف الحساب نهائياً"
                                    >
                                        <Trash2 size={13} />
                                    </button>
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}

            {/* Add / Edit Staff Modal */}
            {isFormOpen && (
                <div
                    onClick={() => setIsFormOpen(false)}
                    style={{
                        position: 'fixed',
                        inset: 0,
                        background: 'rgba(15, 23, 42, 0.7)',
                        backdropFilter: 'blur(6px)',
                        zIndex: 9999,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        padding: '14px',
                    }}
                >
                    <div
                        onClick={(e) => e.stopPropagation()}
                        className="glass animate-scale-up"
                        style={{
                            width: '100%',
                            maxWidth: '660px',
                            maxHeight: '90dvh',
                            overflowY: 'auto',
                            background: 'var(--surface-color)',
                            border: '1px solid var(--border-color)',
                            borderRadius: '20px',
                            padding: '22px',
                            direction: 'rtl',
                        }}
                    >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
                            <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 900 }}>
                                {editingStaff ? `تعديل صلاحيات: ${editingStaff.name}` : 'إضافة موظف جديد بصلاحيات مخصصة'}
                            </h3>
                            <button
                                type="button"
                                onClick={() => setIsFormOpen(false)}
                                style={{ background: 'var(--bg-color)', border: '1px solid var(--border-color)', borderRadius: '50%', width: '34px', height: '34px', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                            >
                                <X size={17} />
                            </button>
                        </div>

                        <form onSubmit={(e) => void handleSubmit(e)} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '12px' }}>
                                <div>
                                    <label style={{ display: 'block', marginBottom: '5px', fontSize: '12.5px', fontWeight: 700 }}>اسم الموظف الكامل</label>
                                    <input
                                        type="text"
                                        required
                                        value={name}
                                        onChange={(e) => setName(e.target.value)}
                                        placeholder="مثال: أحمد محمد"
                                        style={{ width: '100%', padding: '10px 12px', borderRadius: '10px', border: '1px solid var(--border-color)', background: 'var(--bg-color)', color: 'var(--text-primary)' }}
                                    />
                                </div>

                                <div>
                                    <label style={{ display: 'block', marginBottom: '5px', fontSize: '12.5px', fontWeight: 700 }}>اسم المستخدم للدخول</label>
                                    <input
                                        type="text"
                                        required
                                        disabled={!!editingStaff}
                                        value={username}
                                        onChange={(e) => setUsername(e.target.value)}
                                        placeholder="مثال: ahmed_prices"
                                        dir="ltr"
                                        style={{ width: '100%', padding: '10px 12px', borderRadius: '10px', border: '1px solid var(--border-color)', background: editingStaff ? 'rgba(148,163,184,0.12)' : 'var(--bg-color)', color: 'var(--text-primary)' }}
                                    />
                                </div>

                                {!editingStaff && (
                                    <div>
                                        <label style={{ display: 'block', marginBottom: '5px', fontSize: '12.5px', fontWeight: 700 }}>كلمة المرور (6 أحرف فأكثر)</label>
                                        <div style={{ position: 'relative' }}>
                                            <input
                                                type={showPassword ? 'text' : 'password'}
                                                required
                                                minLength={6}
                                                value={password}
                                                onChange={(e) => setPassword(e.target.value)}
                                                placeholder="••••••"
                                                style={{ width: '100%', padding: '10px 12px 10px 36px', borderRadius: '10px', border: '1px solid var(--border-color)', background: 'var(--bg-color)', color: 'var(--text-primary)' }}
                                            />
                                            <button
                                                type="button"
                                                onClick={() => setShowPassword((v) => !v)}
                                                style={{ position: 'absolute', left: '8px', top: '50%', transform: 'translateY(-50%)', background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer' }}
                                            >
                                                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                                            </button>
                                        </div>
                                    </div>
                                )}

                                <div>
                                    <label style={{ display: 'block', marginBottom: '5px', fontSize: '12.5px', fontWeight: 700 }}>ملاحظة / المسمى الوظيفي</label>
                                    <input
                                        type="text"
                                        value={notes}
                                        onChange={(e) => setNotes(e.target.value)}
                                        placeholder="مثال: كاشير / مشرف فروع"
                                        style={{ width: '100%', padding: '10px 12px', borderRadius: '10px', border: '1px solid var(--border-color)', background: 'var(--bg-color)', color: 'var(--text-primary)' }}
                                    />
                                </div>
                            </div>

                            {/* Role Presets */}
                            <div style={{ padding: '12px', borderRadius: '12px', background: 'var(--bg-color)', border: '1px solid var(--border-color)' }}>
                                <div style={{ fontSize: '12.5px', fontWeight: 800, marginBottom: '8px', color: 'var(--primary-color)' }}>
                                    قوالب صلاحيات جاهزة (اضغط للاختيار السريع):
                                </div>
                                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '7px' }}>
                                    {STAFF_ROLE_PRESETS.map((preset) => (
                                        <button
                                            key={preset.id}
                                            type="button"
                                            onClick={() => applyPreset(preset.permissions)}
                                            style={{
                                                padding: '6px 11px',
                                                borderRadius: '999px',
                                                border: '1px solid var(--border-color)',
                                                background: 'var(--surface-color)',
                                                color: 'var(--text-primary)',
                                                fontSize: '12px',
                                                fontWeight: 700,
                                                cursor: 'pointer',
                                            }}
                                            title={preset.description}
                                        >
                                            {preset.label}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            {/* Individual Permissions */}
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                                {permissionGroups.map((group) => {
                                    const groupItems = STAFF_PERMISSION_OPTIONS.filter((opt) => opt.group === group);
                                    const hasStar = permissions.includes('*');
                                    return (
                                        <div key={group} style={{ border: '1px solid var(--border-color)', borderRadius: '12px', padding: '12px' }}>
                                            <div style={{ fontSize: '12px', fontWeight: 900, color: 'var(--text-secondary)', marginBottom: '8px' }}>
                                                {group}
                                            </div>
                                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: '8px' }}>
                                                {groupItems.map((opt) => {
                                                    const checked = opt.id === '*' ? hasStar : hasStar || permissions.includes(opt.id);
                                                    const disabled = opt.id !== '*' && hasStar;
                                                    return (
                                                        <label
                                                            key={opt.id}
                                                            style={{
                                                                display: 'flex',
                                                                alignItems: 'flex-start',
                                                                gap: '9px',
                                                                padding: '9px 10px',
                                                                borderRadius: '10px',
                                                                background: checked ? 'rgba(59, 130, 246, 0.08)' : 'var(--bg-color)',
                                                                border: checked ? '1px solid var(--primary-color)' : '1px solid var(--border-color)',
                                                                cursor: disabled ? 'not-allowed' : 'pointer',
                                                                opacity: disabled ? 0.65 : 1,
                                                            }}
                                                        >
                                                            <input
                                                                type="checkbox"
                                                                checked={checked}
                                                                disabled={disabled}
                                                                onChange={() => togglePermission(opt.id)}
                                                                style={{ marginTop: '3px', width: '16px', height: '16px', accentColor: 'var(--primary-color)' }}
                                                            />
                                                            <div>
                                                                <div style={{ fontSize: '12.5px', fontWeight: 800, color: 'var(--text-primary)' }}>{opt.label}</div>
                                                                <div style={{ fontSize: '11px', color: 'var(--text-secondary)', lineHeight: 1.4 }}>{opt.description}</div>
                                                            </div>
                                                        </label>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>

                            <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', fontWeight: 700, cursor: 'pointer' }}>
                                <input
                                    type="checkbox"
                                    checked={isActive}
                                    onChange={(e) => setIsActive(e.target.checked)}
                                    style={{ width: '17px', height: '17px', accentColor: 'var(--success)' }}
                                />
                                الحساب مفعّل ويمكن للموظف تسجيل الدخول الآن
                            </label>

                            <div style={{ display: 'flex', gap: '10px', marginTop: '6px' }}>
                                <button
                                    type="submit"
                                    disabled={isSaving}
                                    style={{
                                        flex: 1,
                                        background: 'linear-gradient(135deg, #2563eb 0%, #7c3aed 100%)',
                                        color: '#fff',
                                        border: 'none',
                                        padding: '12px',
                                        borderRadius: '12px',
                                        fontWeight: 800,
                                        fontSize: '14px',
                                        cursor: isSaving ? 'not-allowed' : 'pointer',
                                    }}
                                >
                                    {isSaving ? 'جاري الحفظ...' : editingStaff ? 'حفظ التعديلات' : 'إنشاء الحساب وحفظ الصلاحيات'}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setIsFormOpen(false)}
                                    style={{
                                        padding: '12px 18px',
                                        borderRadius: '12px',
                                        border: '1px solid var(--border-color)',
                                        background: 'var(--bg-color)',
                                        color: 'var(--text-primary)',
                                        fontWeight: 700,
                                        cursor: 'pointer',
                                    }}
                                >
                                    إلغاء
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Reset Password Modal */}
            {passwordModalStaff && (
                <div
                    onClick={() => setPasswordModalStaff(null)}
                    style={{
                        position: 'fixed',
                        inset: 0,
                        background: 'rgba(15, 23, 42, 0.7)',
                        zIndex: 9999,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        padding: '16px',
                    }}
                >
                    <div
                        onClick={(e) => e.stopPropagation()}
                        className="glass animate-scale-up"
                        style={{
                            width: '100%',
                            maxWidth: '400px',
                            background: 'var(--surface-color)',
                            border: '1px solid var(--border-color)',
                            borderRadius: '18px',
                            padding: '20px',
                            direction: 'rtl',
                        }}
                    >
                        <h3 style={{ margin: '0 0 10px', fontSize: '1.05rem', fontWeight: 900 }}>
                            تغيير كلمة مرور: {passwordModalStaff.name}
                        </h3>
                        <form onSubmit={(e) => void handleResetPassword(e)} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                            <input
                                type="password"
                                required
                                minLength={6}
                                value={newPassword}
                                onChange={(e) => setNewPassword(e.target.value)}
                                placeholder="كلمة المرور الجديدة (6 أحرف فأكثر)"
                                style={{ width: '100%', padding: '10px 12px', borderRadius: '10px', border: '1px solid var(--border-color)', background: 'var(--bg-color)', color: 'var(--text-primary)' }}
                            />
                            <div style={{ display: 'flex', gap: '8px' }}>
                                <button
                                    type="submit"
                                    disabled={isUpdatingPassword}
                                    style={{ flex: 1, background: 'var(--primary-color)', color: '#fff', border: 'none', padding: '10px', borderRadius: '10px', fontWeight: 800, cursor: 'pointer' }}
                                >
                                    {isUpdatingPassword ? 'جاري التحديث...' : 'تحديث كلمة المرور'}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setPasswordModalStaff(null)}
                                    style={{ padding: '10px 14px', borderRadius: '10px', border: '1px solid var(--border-color)', background: 'var(--bg-color)', color: 'var(--text-primary)', fontWeight: 700, cursor: 'pointer' }}
                                >
                                    إلغاء
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
};

export default StaffAccountsView;
