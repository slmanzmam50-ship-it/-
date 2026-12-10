import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { auth } from '../services/firebase';
import { onAuthStateChanged, signInWithEmailAndPassword, signOut } from 'firebase/auth';
import { loginBranchAccount, loginWorkerAccount, loginStaffAccount } from '../services/storage';
import { resolveStaffSession, canReadCompanyPrices, canWriteCompanyPrices } from '../utils/staffPermissions';
import CompanyPricesView from '../components/CompanyPricesView';
import { Tag, Shield, Store, Lock, User, Loader2, Eye, EyeOff, LogOut, Copy, Map as MapIcon } from 'lucide-react';
import toast from 'react-hot-toast';

type PricesAccessRole = 'loading' | 'guest' | 'admin' | 'readonly' | 'denied';

const PricesPortal: React.FC = () => {
    const [accessRole, setAccessRole] = useState<PricesAccessRole>('loading');
    const [loginTab, setLoginTab] = useState<'staff' | 'admin'>('staff');
    const [username, setUsername] = useState('');
    const [password, setPassword] = useState('');
    const [showPassword, setShowPassword] = useState(false);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [errorMsg, setErrorMsg] = useState('');

    useEffect(() => {
        const unsub = onAuthStateChanged(auth, async (user) => {
            if (!user) {
                setAccessRole('guest');
                return;
            }
            try {
                const tokenResult = await user.getIdTokenResult();
                const claims = tokenResult.claims as Record<string, unknown>;
                if (claims.role === 'admin') {
                    const staffSession = resolveStaffSession(claims);
                    localStorage.setItem('isAuthenticated', 'true');
                    localStorage.setItem('staff_is_super', staffSession.isSuperAdmin ? '1' : '0');
                    localStorage.setItem('staff_permissions', JSON.stringify(staffSession.permissions));
                    if (canWriteCompanyPrices(staffSession)) {
                        setAccessRole('admin');
                    } else if (canReadCompanyPrices(staffSession)) {
                        setAccessRole('readonly');
                    } else {
                        setAccessRole('denied');
                    }
                } else if (claims.role === 'branch' || claims.workerRole === 'supervisor') {
                    setAccessRole('readonly');
                } else {
                    setAccessRole('denied');
                }
            } catch {
                setAccessRole('guest');
            }
        });
        return () => unsub();
    }, []);

    const normalizeDigits = (str: string) =>
        str
            .replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d).toString())
            .replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d).toString());

    const handleLogin = async (e: React.FormEvent) => {
        e.preventDefault();
        setErrorMsg('');
        setIsSubmitting(true);

        const u = normalizeDigits(username.trim());
        const p = normalizeDigits(password.trim());

        try {
            if (loginTab === 'admin') {
                if (!u.includes('@')) {
                    setErrorMsg('يرجى إدخال البريد الإلكتروني للإدارة');
                    return;
                }
                const cred = await signInWithEmailAndPassword(auth, u, p);
                const tokenRes = await cred.user.getIdTokenResult(true);
                const staffSession = resolveStaffSession(tokenRes.claims as Record<string, unknown>);
                if (!staffSession.isAdminAuth || !canReadCompanyPrices(staffSession)) {
                    await signOut(auth);
                    setErrorMsg('هذا الحساب لا يملك صلاحية أسعار الشركات');
                    return;
                }
                localStorage.removeItem('logged_branch_id');
                localStorage.removeItem('branch_session_token');
                localStorage.removeItem('logged_company_id');
                localStorage.removeItem('company_session_token');
                localStorage.removeItem('logged_worker_id');
                localStorage.removeItem('worker_session_token');
                localStorage.setItem('staff_is_super', staffSession.isSuperAdmin ? '1' : '0');
                localStorage.setItem('staff_permissions', JSON.stringify(staffSession.permissions));
                localStorage.setItem('isAuthenticated', 'true');
                toast.success(canWriteCompanyPrices(staffSession) ? 'تم الدخول بصلاحية الإدارة الكاملة' : 'تم الدخول بوضع القراءة للأسعار');
                return;
            }

            if (!u || !p) {
                setErrorMsg('يرجى إدخال اسم المستخدم وكلمة المرور');
                return;
            }

            // Try Admin Staff first, then Branch, then Supervisor worker cleanly
            const staffRes = await loginStaffAccount(u, p);
            if (staffRes) {
                const tokenRes = await auth.currentUser?.getIdTokenResult(true);
                const staffSession = resolveStaffSession(tokenRes?.claims as Record<string, unknown>);
                if (canReadCompanyPrices(staffSession)) {
                    localStorage.setItem('staff_is_super', staffSession.isSuperAdmin ? '1' : '0');
                    localStorage.setItem('staff_permissions', JSON.stringify(staffSession.permissions));
                    localStorage.setItem('isAuthenticated', 'true');
                    setAccessRole(canWriteCompanyPrices(staffSession) ? 'admin' : 'readonly');
                    toast.success(`مرحباً ${staffRes.name} — تم فتح بوابة الأسعار`);
                    return;
                }
                await signOut(auth);
                setErrorMsg('حسابك الإداري لا يملك صلاحية الوصول إلى أسعار الشركات');
                return;
            }

            const branchRes = await loginBranchAccount(u, p);
            if (branchRes) {
                const tokenRes = await auth.currentUser?.getIdTokenResult(true);
                if (tokenRes?.claims.role === 'branch') {
                    localStorage.removeItem('isAuthenticated');
                    localStorage.setItem('logged_branch_id', branchRes.id);
                    localStorage.setItem('branch_session_token', branchRes.token);
                    toast.success(`مرحباً ${branchRes.name} — تم فتح بوابة الأسعار والفرع معاً`);
                    setAccessRole('readonly');
                    return;
                }
            }

            const workerRes = await loginWorkerAccount(u, p);
            if (workerRes) {
                const tokenRes = await auth.currentUser?.getIdTokenResult(true);
                if (tokenRes?.claims.workerRole === 'supervisor') {
                    localStorage.removeItem('isAuthenticated');
                    localStorage.setItem('logged_worker_id', workerRes.id);
                    localStorage.setItem('worker_session_token', workerRes.token);
                    toast.success(`مرحباً ${workerRes.name} — تم فتح بوابة الأسعار`);
                    setAccessRole('readonly');
                    return;
                }
                await signOut(auth);
                setErrorMsg('هذا الرابط متاح للإدارة أو الفروع أو المشرفين فقط');
                return;
            }

            setErrorMsg('اسم المستخدم أو كلمة المرور غير صحيحة');
        } catch {
            setErrorMsg('بيانات الدخول غير صحيحة أو تعذر الاتصال');
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleCopyPortalLink = async () => {
        try {
            await navigator.clipboard.writeText(`${window.location.origin}/prices`);
            toast.success('تم نسخ رابط بوابة الأسعار (/prices)');
        } catch {
            toast.error('تعذر النسخ التلقائي');
        }
    };

    const handleSignOut = async () => {
        await signOut(auth).catch(() => {});
        localStorage.removeItem('isAuthenticated');
        localStorage.removeItem('staff_permissions');
        localStorage.removeItem('staff_is_super');
        localStorage.removeItem('logged_branch_id');
        localStorage.removeItem('branch_session_token');
        localStorage.removeItem('logged_worker_id');
        localStorage.removeItem('worker_session_token');
        setAccessRole('guest');
        toast.success('تم تسجيل الخروج من بوابة الأسعار');
    };

    if (accessRole === 'loading') {
        return (
            <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '70vh' }}>
                <Loader2 className="animate-spin" size={38} color="var(--primary-color)" />
            </div>
        );
    }

    if (accessRole === 'guest' || accessRole === 'denied') {
        return (
            <div style={{ maxWidth: '440px', margin: '36px auto', padding: '0 16px', direction: 'rtl' }}>
                <div className="glass animate-scale-up" style={{ background: 'var(--surface-color)', border: '1px solid var(--border-color)', borderRadius: '22px', padding: '24px 20px', boxShadow: '0 12px 32px rgba(0,0,0,0.08)' }}>
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: '8px', marginBottom: '20px' }}>
                        <div style={{ width: '52px', height: '52px', borderRadius: '15px', background: 'linear-gradient(135deg, #7c3aed 0%, #2563eb 100%)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 8px 20px rgba(124,58,237,0.28)' }}>
                            <Tag size={26} />
                        </div>
                        <h2 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 900 }}>بوابة أسعار الشركات AI</h2>
                        <p style={{ margin: 0, fontSize: '12.5px', color: 'var(--text-secondary)' }}>
                            دخول مباشر ومستقل لمعرفة الأسعار وإصدار الفواتير بسرعة
                        </p>
                    </div>

                    {accessRole === 'denied' && (
                        <div style={{ marginBottom: '14px', padding: '10px 12px', borderRadius: '11px', background: 'rgba(239, 68, 68, 0.1)', border: '1px solid rgba(239, 68, 68, 0.3)', color: 'var(--error)', fontSize: '12.5px', textAlign: 'center', fontWeight: 700 }}>
                            الحساب المسجل حالياً لا يملك صلاحية عرض الأسعار — سجّل دخولك بحساب فرع أو مشرف أو إدارة.
                        </div>
                    )}

                    <div className="segmented-toggle" style={{ width: '100%', marginBottom: '16px', height: '42px' }}>
                        <button
                            type="button"
                            className={`toggle-btn ${loginTab === 'staff' ? 'active' : ''}`}
                            style={{ flex: 1, fontSize: '12.5px', fontWeight: 800 }}
                            onClick={() => {
                                setLoginTab('staff');
                                setErrorMsg('');
                            }}
                        >
                            <Store size={14} /> موظف / فرع (للفواتير)
                        </button>
                        <button
                            type="button"
                            className={`toggle-btn ${loginTab === 'admin' ? 'active' : ''}`}
                            style={{ flex: 1, fontSize: '12.5px', fontWeight: 800 }}
                            onClick={() => {
                                setLoginTab('admin');
                                setErrorMsg('');
                            }}
                        >
                            <Shield size={14} /> الإدارة
                        </button>
                    </div>

                    <form onSubmit={(e) => void handleLogin(e)} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                        <div>
                            <label style={{ display: 'block', marginBottom: '5px', fontSize: '12.5px', fontWeight: 700 }}>
                                {loginTab === 'admin' ? 'البريد الإلكتروني للإدارة' : 'اسم مستخدم الفرع أو المشرف'}
                            </label>
                            <div style={{ position: 'relative' }}>
                                <User size={16} color="var(--text-secondary)" style={{ position: 'absolute', right: '12px', top: '50%', transform: 'translateY(-50%)' }} />
                                <input
                                    type={loginTab === 'admin' ? 'email' : 'text'}
                                    required
                                    value={username}
                                    onChange={(e) => setUsername(e.target.value)}
                                    placeholder={loginTab === 'admin' ? 'admin@example.com' : 'أدخل اسم المستخدم'}
                                    style={{ width: '100%', padding: '11px 36px 11px 12px', borderRadius: '11px', border: '1px solid var(--border-color)', background: 'var(--bg-color)', color: 'var(--text-primary)', fontSize: '15px' }}
                                />
                            </div>
                        </div>

                        <div>
                            <label style={{ display: 'block', marginBottom: '5px', fontSize: '12.5px', fontWeight: 700 }}>كلمة المرور</label>
                            <div style={{ position: 'relative' }}>
                                <Lock size={16} color="var(--text-secondary)" style={{ position: 'absolute', right: '12px', top: '50%', transform: 'translateY(-50%)' }} />
                                <input
                                    type={showPassword ? 'text' : 'password'}
                                    required
                                    value={password}
                                    onChange={(e) => setPassword(e.target.value)}
                                    placeholder="••••••••"
                                    style={{ width: '100%', padding: '11px 36px', borderRadius: '11px', border: '1px solid var(--border-color)', background: 'var(--bg-color)', color: 'var(--text-primary)', fontSize: '15px' }}
                                />
                                <button
                                    type="button"
                                    onClick={() => setShowPassword((v) => !v)}
                                    style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', background: 'transparent', border: 'none', color: 'var(--text-secondary)', padding: '4px' }}
                                    aria-label="إظهار أو إخفاء كلمة المرور"
                                >
                                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                                </button>
                            </div>
                        </div>

                        {errorMsg && (
                            <div style={{ padding: '9px 12px', borderRadius: '10px', background: 'rgba(239, 68, 68, 0.1)', color: 'var(--error)', fontSize: '12.5px', fontWeight: 700 }}>
                                {errorMsg}
                            </div>
                        )}

                        <button
                            type="submit"
                            disabled={isSubmitting}
                            style={{
                                marginTop: '4px',
                                background: 'linear-gradient(135deg, #7c3aed 0%, #2563eb 100%)',
                                color: '#fff',
                                border: 'none',
                                padding: '12px',
                                borderRadius: '12px',
                                fontWeight: 800,
                                fontSize: '14.5px',
                            }}
                        >
                            {isSubmitting ? 'جاري التحقق...' : 'دخول إلى أسعار الشركات'}
                        </button>
                    </form>
                </div>
            </div>
        );
    }

    return (
        <div style={{ maxWidth: '1060px', margin: '0 auto', padding: '10px 10px 20px', direction: 'rtl', display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap', padding: '8px 12px', borderRadius: '14px', background: 'var(--surface-color)', border: '1px solid var(--border-color)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
                    <Tag size={16} color="#7c3aed" />
                    <strong style={{ fontSize: '13.5px' }}>بوابة أسعار الفوترة</strong>
                    <span style={{ fontSize: '10.5px', fontWeight: 800, padding: '2px 7px', borderRadius: '999px', background: accessRole === 'admin' ? 'rgba(37, 99, 235, 0.12)' : 'rgba(16, 185, 129, 0.14)', color: accessRole === 'admin' ? 'var(--primary-color)' : 'var(--success)' }}>
                        {accessRole === 'admin' ? 'تحكم كامل' : 'قراءة فقط'}
                    </span>
                </div>

                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
                    {accessRole === 'admin' && (
                        <Link
                            to="/admin"
                            style={{ background: 'rgba(37, 99, 235, 0.12)', color: 'var(--primary-color)', padding: '6px 10px', borderRadius: '9px', fontSize: '11.5px', fontWeight: 800, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                        >
                            <Shield size={13} /> الإدارة
                        </Link>
                    )}
                    {accessRole === 'readonly' && localStorage.getItem('logged_branch_id') && (
                        <Link
                            to="/branch"
                            style={{ background: 'rgba(16, 185, 129, 0.12)', color: 'var(--success)', padding: '6px 10px', borderRadius: '9px', fontSize: '11.5px', fontWeight: 800, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                        >
                            <Store size={13} /> الفرع
                        </Link>
                    )}
                    <Link
                        to="/map?type=prices"
                        style={{ background: 'var(--bg-color)', color: 'var(--text-primary)', border: '1px solid var(--border-color)', padding: '6px 9px', borderRadius: '9px', fontSize: '11.5px', fontWeight: 700, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                    >
                        <MapIcon size={13} /> الخريطة
                    </Link>
                    <button
                        type="button"
                        onClick={() => void handleCopyPortalLink()}
                        style={{ background: 'var(--bg-color)', color: 'var(--text-primary)', border: '1px solid var(--border-color)', padding: '6px 9px', borderRadius: '9px', fontSize: '11.5px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                    >
                        <Copy size={12} /> <span className="mobile-hide">نسخ</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => void handleSignOut()}
                        style={{ background: 'rgba(239, 68, 68, 0.1)', color: 'var(--error)', border: 'none', padding: '6px 9px', borderRadius: '9px', fontSize: '11.5px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                    >
                        <LogOut size={12} /> خروج
                    </button>
                </div>
            </div>

            <CompanyPricesView readOnly={accessRole !== 'admin'} />
        </div>
    );
};

export default PricesPortal;
