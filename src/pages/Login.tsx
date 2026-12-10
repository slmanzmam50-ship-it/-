import React, { useState, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Lock, User, Building2, Store, ArrowRight, Shield, Loader2, Eye, EyeOff, Tag } from 'lucide-react';
import { loginCompanyAccount, loginBranchAccount, loginWorkerAccount, loginStaffAccount } from '../services/storage';
import { detectAppMode } from '../utils/appMode';
import { auth } from '../services/firebase';
import { signInWithEmailAndPassword, sendPasswordResetEmail, signOut } from 'firebase/auth';
import toast from 'react-hot-toast';

const Login: React.FC = () => {
    const [searchParams] = useSearchParams();
    const typeParam = searchParams.get('type') as 'admin' | 'company' | 'branch' | 'worker';
    
    // Subdomain / App Mode detection
    const mode = detectAppMode();
    
    // Portal selection state
    const isWorkerLoginPath = window.location.pathname.includes('/worker-login');
    const computedType = isWorkerLoginPath ? 'worker' : typeParam;

    const [selectedPortal, setSelectedPortal] = useState<'admin' | 'company' | 'branch' | 'worker' | null>(() => {
        if (mode !== 'public') return mode;
        if (computedType === 'company' || computedType === 'branch' || computedType === 'admin' || computedType === 'worker') return computedType;
        return null;
    });

    const [username, setUsername] = useState('');
    const [password, setPassword] = useState('');
    const [showPassword, setShowPassword] = useState(false);
    const [error, setError] = useState('');
    const navigate = useNavigate();

    const [isLoading, setIsLoading] = useState(false);

    // If query parameters or mode changes, update selected portal
    useEffect(() => {
        if (computedType === 'worker') localStorage.setItem('is_worker_device', 'true');
        if (mode !== 'public') {
            setSelectedPortal(mode);
        } else if (computedType === 'company' || computedType === 'branch' || computedType === 'admin' || computedType === 'worker') {
            setSelectedPortal(computedType);
        } else {
            setSelectedPortal(null);
        }
    }, [computedType, mode]);

    // Auto-login redirection if session already exists
    useEffect(() => {
        const storedCompanyId = localStorage.getItem('logged_company_id');
        
        const storedBranchId = localStorage.getItem('logged_branch_id');
        const storedWorkerId = localStorage.getItem('logged_worker_id');
        
        const isAdminAuth = localStorage.getItem('isAuthenticated') === 'true';
        if (isAdminAuth && selectedPortal === 'admin') {
            navigate('/admin');
        } else if (storedCompanyId && selectedPortal === 'company') {
            navigate('/company');
        } else if (storedBranchId && selectedPortal === 'branch') {
            navigate('/branch');
        } else if (storedWorkerId && selectedPortal === 'worker') {
            navigate('/worker');
        }
    
    }, [selectedPortal, navigate]);

    const handleLogin = async (e: React.FormEvent) => {
        e.preventDefault();
        setError('');
        setIsLoading(true);

        try {
            const normalizeDigits = (str: string) =>
                str.replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d).toString())
                   .replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d).toString());

            const u = normalizeDigits(username.trim());
            const p = normalizeDigits(password.trim());

            if (selectedPortal === 'admin') {
                if (!u || !p) {
                    setError('يرجى إدخال البريد الإلكتروني أو اسم المستخدم وكلمة المرور');
                    toast.error('يرجى إدخال بيانات الدخول');
                    setIsLoading(false);
                    return;
                }

                const clearOtherPortalSessions = () => {
                    localStorage.removeItem('is_worker_device');
                    localStorage.removeItem('logged_branch_id');
                    localStorage.removeItem('branch_session_token');
                    localStorage.removeItem('logged_company_id');
                    localStorage.removeItem('company_session_token');
                    localStorage.removeItem('logged_worker_id');
                    localStorage.removeItem('worker_session_token');
                };

                if (u.includes('@')) {
                    try {
                        const cred = await signInWithEmailAndPassword(auth, u, p);
                        const tokenResult = await cred.user.getIdTokenResult(true);
                        if (tokenResult.claims.role !== 'admin') {
                            await signOut(auth);
                            setError('هذا الحساب لا يملك صلاحيات الإدارة العامة ❌');
                            toast.error('لا تملك صلاحية الإدارة');
                            return;
                        }
                        clearOtherPortalSessions();
                        const rawPerms = Array.isArray(tokenResult.claims.perms) ? tokenResult.claims.perms : ['*'];
                        const isSuper = tokenResult.claims.isStaff !== true || rawPerms.includes('*');
                        localStorage.setItem('staff_is_super', isSuper ? '1' : '0');
                        localStorage.setItem('staff_permissions', JSON.stringify(isSuper ? ['*'] : rawPerms));
                        localStorage.setItem('isAuthenticated', 'true');
                        toast.success('مرحباً بك! تم تسجيل الدخول للإدارة 👋');
                        navigate('/admin');
                        return;
                    } catch (err: unknown) {
                        const authErr = err as { message?: string; code?: string };
                        setError('البريد الإلكتروني أو كلمة المرور غير صحيحة ❌');
                        toast.error(`فشل تسجيل الدخول: ${authErr?.code || 'تحقق من البيانات'}`);
                    }
                } else {
                    const staffRes = await loginStaffAccount(u, p);
                    if (staffRes) {
                        clearOtherPortalSessions();
                        const isSuper = staffRes.permissions.includes('*');
                        localStorage.setItem('staff_is_super', isSuper ? '1' : '0');
                        localStorage.setItem('staff_permissions', JSON.stringify(staffRes.permissions));
                        localStorage.setItem('isAuthenticated', 'true');
                        toast.success(`مرحباً ${staffRes.name}! تم تسجيل الدخول بصلاحياتك المخصصة 👋`);
                        navigate('/admin');
                        return;
                    }
                    setError('اسم مستخدم الموظف أو كلمة المرور غير صحيحة — أو تم تعطيل الحساب ❌');
                    toast.error('فشل تسجيل دخول الموظف — تحقق من البيانات');
                }
            } else if (selectedPortal === 'company') {
                if (!u || !p) {
                    toast.error('الرجاء إدخال اسم المستخدم وكلمة المرور');
                    setIsLoading(false);
                    return;
                }
                const result = await loginCompanyAccount(u, p);
                if (result) {
                    localStorage.setItem('logged_company_id', result.id);
                    localStorage.setItem('company_session_token', result.token);
                    toast.success(`مرحباً بك! تم تسجيل الدخول لـ ${result.name} 👋`);
                    navigate('/company');
                } else {
                    setError('اسم المستخدم أو كلمة المرور غير صحيحة ❌');
                    toast.error('اسم المستخدم أو كلمة المرور غير صحيحة ❌');
                }
            } else if (selectedPortal === 'worker') {
                if (!u || !p) {
                    toast.error('الرجاء إدخال اسم المستخدم وكلمة المرور');
                    setIsLoading(false);
                    return;
                }
                const result = await loginWorkerAccount(u, p);
                if (result) {
                    localStorage.setItem('logged_worker_id', result.id);
                    localStorage.setItem('worker_session_token', result.token);
                    localStorage.setItem('is_worker_device', 'true');
                    toast.success(`مرحباً بك! تم تسجيل الدخول كـ ${result.name} 🎉`);
                    navigate('/worker');
                } else {
                    setError('اسم المستخدم أو كلمة المرور غير صحيحة ⚠️  — تأكد من أن الحساب مفعّل من الإدارة');
                    toast.error('فشل تسجيل الدخول — تحقق من البيانات');
                }
            } else if (selectedPortal === 'branch') {
                if (!u || !p) {
                    toast.error('الرجاء إدخال اسم المستخدم وكلمة المرور');
                    setIsLoading(false);
                    return;
                }
                const result = await loginBranchAccount(u, p);
                if (result) {
                    localStorage.setItem('logged_branch_id', result.id);
                    localStorage.setItem('branch_session_token', result.token);
                    toast.success(`مرحباً بك! تم تسجيل الدخول لـ ${result.name} 👋`);
                    navigate('/branch');
                } else {
                    setError('اسم المستخدم أو كلمة المرور غير صحيحة ❌');
                    toast.error('اسم المستخدم أو كلمة المرور غير صحيحة ❌');
                }
            }
        } catch (error: unknown) {
            console.error('Login error:', error);
            const errObj = error as { code?: string; message?: string };
            const errDetails = errObj?.code ? ` (${errObj.code}: ${errObj.message})` : '';
            setError(`حدث خطأ أثناء الاتصال بقاعدة البيانات. تأكد من اتصالك بالإنترنت.${errDetails}`);
            toast.error(`حدث خطأ في النظام: ${errObj?.message || String(error)}`);
        } finally {
            setIsLoading(false);
        }
    };

    // Card Selection Screen Render
    if (selectedPortal === null) {
        return (
            <div className="login-page-shell" style={{ padding: '20px 14px', direction: 'rtl' }}>
                <div style={{ textAlign: 'center', marginBottom: '24px', maxWidth: '560px' }}>
                    <h2 style={{
                        marginBottom: '6px',
                        fontSize: 'clamp(1.35rem, 4.5vw, 1.75rem)',
                        fontWeight: 900,
                        background: 'linear-gradient(135deg, var(--text-primary) 0%, var(--primary-color) 100%)',
                        WebkitBackgroundClip: 'text',
                        WebkitTextFillColor: 'transparent'
                    }}>
                        بوابات تسجيل الدخول الإلكترونية
                    </h2>
                    <p style={{
                        color: 'var(--text-secondary)',
                        fontSize: '13.5px',
                        margin: 0
                    }}>
                        الرجاء تحديد القسم أو البوابة التابع لها للبدء بالعمل
                    </p>
                </div>

                <div className="login-portals-grid">
                    {/* Admin Portal Card */}
                    <div
                        onClick={() => setSelectedPortal('admin')}
                        className="hover-scale tap-effect login-portal-card"
                        style={{
                            background: 'linear-gradient(135deg, #1e293b 0%, #0f172a 100%)',
                            boxShadow: '0 12px 28px rgba(15, 23, 42, 0.22)'
                        }}
                    >
                        <div className="login-portal-icon" style={{ background: 'rgba(255,255,255,0.12)', color: '#cbd5e1' }}>
                            <Shield size={28} />
                        </div>
                        <div className="login-portal-meta">
                            <h3>بوابة الإدارة العامة</h3>
                            <p>إدارة الفروع، التحكم بصلاحيات الشركات، والتقارير المالية والتحليلية.</p>
                        </div>
                    </div>

                    {/* Company Portal Card */}
                    <div
                        onClick={() => setSelectedPortal('company')}
                        className="hover-scale tap-effect login-portal-card"
                        style={{
                            background: 'linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%)',
                            boxShadow: '0 12px 28px rgba(37, 99, 235, 0.24)'
                        }}
                    >
                        <div className="login-portal-icon" style={{ background: 'rgba(255,255,255,0.16)', color: '#ffffff' }}>
                            <Building2 size={28} />
                        </div>
                        <div className="login-portal-meta">
                            <h3>بوابة حسابات الشركات</h3>
                            <p>إنشاء طلبات الخدمة الجديدة، مراجعة الفواتير وإدارة أسطول السيارات.</p>
                        </div>
                    </div>

                    {/* Branch Portal Card */}
                    <div
                        onClick={() => setSelectedPortal('branch')}
                        className="hover-scale tap-effect login-portal-card"
                        style={{
                            background: 'linear-gradient(135deg, #f59e0b 0%, #d97706 100%)',
                            boxShadow: '0 12px 28px rgba(245, 158, 11, 0.24)'
                        }}
                    >
                        <div className="login-portal-icon" style={{ background: 'rgba(255,255,255,0.18)', color: '#ffffff' }}>
                            <Store size={28} />
                        </div>
                        <div className="login-portal-meta">
                            <h3>بوابة الفروع والورش</h3>
                            <p>مسح باركودات الخدمات بالكاميرا، تأكيد واستقبال طلبات الصيانة الموجهة.</p>
                        </div>
                    </div>

                    {/* Worker Portal Card */}
                    <div
                        onClick={() => setSelectedPortal('worker')}
                        className="hover-scale tap-effect login-portal-card"
                        style={{
                            background: 'linear-gradient(135deg, #10b981 0%, #059669 100%)',
                            boxShadow: '0 12px 28px rgba(16, 185, 129, 0.24)'
                        }}
                    >
                        <div className="login-portal-icon" style={{ background: 'rgba(255,255,255,0.16)', color: '#ffffff' }}>
                            <User size={28} />
                        </div>
                        <div className="login-portal-meta">
                            <h3>بوابة العمال</h3>
                            <p>تسجيل العمليات اليومية، متابعة الأرباح والرسوم البيانية للمنجزات.</p>
                        </div>
                    </div>

                    {/* AI Prices Portal Card */}
                    <div
                        onClick={() => navigate('/prices')}
                        className="hover-scale tap-effect login-portal-card"
                        style={{
                            background: 'linear-gradient(135deg, #7c3aed 0%, #4f46e5 100%)',
                            boxShadow: '0 12px 28px rgba(124, 58, 237, 0.24)'
                        }}
                    >
                        <div className="login-portal-icon" style={{ background: 'rgba(255,255,255,0.16)', color: '#ffffff' }}>
                            <Tag size={28} />
                        </div>
                        <div className="login-portal-meta">
                            <h3>أسعار الشركات AI (للفواتير)</h3>
                            <p>بوابة مستقلة لمعرفة تسعيرات الشركات بالذكاء الاصطناعي وتجهيز الفواتير بسرعة.</p>
                        </div>
                    </div>
                </div>
            </div>
        );
    }

    const portalTitles = {
        admin: 'بوابة الإدارة العامة',
        company: 'بوابة حسابات الشركات',
        branch: 'بوابة الفروع والورش',
        worker: 'بوابة العمال'
    };

    const portalColors = {
        admin: 'var(--text-primary)',
        company: 'var(--primary-color)',
        branch: 'var(--accent-orange)',
        worker: 'var(--success)'
    };

    return (
        <div className="login-page-shell" style={{ padding: '16px', direction: 'rtl' }}>
            <div className="glass animate-scale-up login-form-card">
                <div style={{
                    background: 'rgba(59, 130, 246, 0.1)', color: portalColors[selectedPortal], width: '60px', height: '60px',
                    borderRadius: '18px', display: 'flex', justifyContent: 'center', alignItems: 'center',
                    margin: '0 auto 1.15rem'
                }}>
                    {selectedPortal === 'admin' && <Shield size={28} />}
                    {selectedPortal === 'company' && <Building2 size={28} />}
                    {selectedPortal === 'branch' && <Store size={28} />}
                    {selectedPortal === 'worker' && <User size={28} />}
                </div>

                <h2 style={{ marginBottom: '4px', fontSize: '1.4rem', fontWeight: 900, color: 'var(--text-primary)' }}>تسجيل الدخول</h2>
                <p style={{ marginBottom: '1.5rem', fontSize: '13px', color: 'var(--text-secondary)', fontWeight: 700 }}>
                    {portalTitles[selectedPortal]}
                </p>

                {selectedPortal === 'admin' && (localStorage.getItem('logged_branch_id') || localStorage.getItem('logged_company_id') || localStorage.getItem('logged_worker_id')) && (
                    <div style={{
                        background: 'rgba(59, 130, 246, 0.1)',
                        color: 'var(--primary-color)',
                        padding: '0.75rem 0.9rem',
                        borderRadius: '12px',
                        marginBottom: '1rem',
                        fontWeight: 700,
                        fontSize: '12.5px',
                        border: '1px solid rgba(59, 130, 246, 0.25)',
                        lineHeight: 1.5
                    }}>
                        هذا المتصفح مسجّل حالياً بحساب قسم فرعي (فرع/شركة/عامل). أدخل بريد وكلمة مرور الإدارة للانتقال لحساب الإدارة الشامل.
                    </div>
                )}

                {error && (
                    <div style={{
                        background: 'rgba(239, 68, 68, 0.1)', color: 'var(--error)', padding: '0.8rem',
                        borderRadius: '12px', marginBottom: '1.25rem', fontWeight: 700, fontSize: '13.5px',
                        border: '1px solid rgba(239, 68, 68, 0.25)'
                    }}>
                        {error}
                    </div>
                )}

                <form onSubmit={handleLogin} style={{ display: 'flex', flexDirection: 'column', gap: '1.1rem' }}>
                    <div style={{ textAlign: 'right' }}>
                        <label style={{ display: 'block', marginBottom: '0.45rem', fontWeight: 800, fontSize: '13px', color: 'var(--text-secondary)' }}>
                            {selectedPortal === 'admin' ? 'بريد الإدارة أو اسم مستخدم الموظف' : 'اسم المستخدم'}
                        </label>
                        <div style={{ position: 'relative' }}>
                            <User size={18} style={{ position: 'absolute', right: '13px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-secondary)', pointerEvents: 'none' }} />
                            <input
                                type="text"
                                value={username}
                                onChange={(e) => setUsername(e.target.value)}
                                placeholder={selectedPortal === 'admin' ? 'بريد المدير أو اسم مستخدم الموظف' : 'أدخل اسم المستخدم للقسم'}
                                required
                                className="login-input"
                            />
                        </div>
                    </div>

                    <div style={{ textAlign: 'right' }}>
                        <label style={{ display: 'block', marginBottom: '0.45rem', fontWeight: 800, fontSize: '13px', color: 'var(--text-secondary)' }}>كلمة المرور</label>
                        <div style={{ position: 'relative' }}>
                            <Lock size={18} style={{ position: 'absolute', right: '13px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-secondary)', pointerEvents: 'none' }} />
                            <input
                                type={showPassword ? 'text' : 'password'}
                                value={password}
                                onChange={(e) => setPassword(e.target.value)}
                                placeholder="أدخل كلمة المرور السرية"
                                required
                                className="login-input"
                                style={{ paddingLeft: '2.8rem' }}
                            />
                            <button
                                type="button"
                                onClick={() => setShowPassword(v => !v)}
                                aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                                style={{
                                    position: 'absolute',
                                    left: '10px',
                                    top: '50%',
                                    transform: 'translateY(-50%)',
                                    background: 'transparent',
                                    border: 'none',
                                    color: 'var(--text-secondary)',
                                    padding: '4px'
                                }}
                            >
                                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                            </button>
                        </div>
                    </div>

                    <button type="submit" disabled={isLoading} style={{
                        marginTop: '0.35rem', padding: '0.95rem', background: selectedPortal === 'branch' ? 'var(--grad-accent)' : 'var(--grad-primary)',
                        color: 'white', border: 'none', borderRadius: '14px', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '8px',
                        fontSize: '15.5px', fontWeight: 800, cursor: isLoading ? 'not-allowed' : 'pointer', transition: 'all 0.2s', opacity: isLoading ? 0.7 : 1,
                        boxShadow: `0 8px 20px -4px ${selectedPortal === 'branch' ? 'rgba(245, 158, 11, 0.35)' : 'rgba(37, 99, 235, 0.35)'}`
                    }}>
                        {isLoading ? <Loader2 className="animate-spin" size={20} /> : null}
                        {isLoading ? 'جاري التحقق...' : 'دخول البوابة 🔓'}
                    </button>

                    {selectedPortal === 'admin' && (
                        <button
                            type="button"
                            onClick={async () => {
                                const email = username.trim();
                                if (!email || !email.includes('@')) {
                                    toast.error('اكتب البريد الإلكتروني أولاً لإرسال رابط استعادة كلمة المرور');
                                    return;
                                }
                                try {
                                    await sendPasswordResetEmail(auth, email);
                                    toast.success('تم إرسال رابط استعادة كلمة المرور لبريدك الإلكتروني ✉️');
                                } catch {
                                    toast.error('تعذر إرسال رابط الاستعادة، تأكد من البريد الإلكتروني');
                                }
                            }}
                            style={{
                                background: 'transparent',
                                border: 'none',
                                color: 'var(--primary-color)',
                                fontSize: '13px',
                                fontWeight: 700,
                                cursor: 'pointer',
                                textDecoration: 'underline',
                            }}
                        >
                            نسيت كلمة المرور؟ إرسال رابط إعادة التعيين
                        </button>
                    )}
                </form>

                {/* Back button to choose another portal */}
                {mode === 'public' && (
                    <button
                        type="button"
                        onClick={() => {
                            localStorage.removeItem('is_worker_device');
                            setSelectedPortal(null);
                            setError('');
                            setUsername('');
                            setPassword('');
                            navigate('/login', { replace: true });
                        }}
                        style={{
                            marginTop: '20px',
                            background: 'var(--bg-color)',
                            border: '1px solid var(--border-color)',
                            borderRadius: '12px',
                            padding: '8px 14px',
                            color: 'var(--text-secondary)',
                            fontWeight: 700,
                            fontSize: '13px',
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '6px'
                        }}
                    >
                        <ArrowRight size={16} /> العودة لاختيار البوابات (الأقسام)
                    </button>
                )}
            </div>
        </div>
    );
};

export default Login;
