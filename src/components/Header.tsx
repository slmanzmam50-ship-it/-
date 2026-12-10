import React from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { auth } from '../services/firebase';
import { signOut } from 'firebase/auth';
import { LogOut, Map, Sun, Moon, Share2, Building2, Store, Sliders, X, ArrowLeft, ArrowRight, LayoutGrid, Tag, User as UserIcon, Search } from 'lucide-react';
import toast from 'react-hot-toast';
import { detectAppMode } from '../utils/appMode';

const Header: React.FC = () => {
    const location = useLocation();
    const navigate = useNavigate();
    const appMode = detectAppMode();
    const isAdminRoute = appMode === 'admin' || location.pathname.startsWith('/admin');
    const isCompanyRoute = appMode === 'company' || location.pathname.startsWith('/company');
    const isBranchRoute = appMode === 'branch' || location.pathname.startsWith('/branch');
    const isWorkerRoute = location.pathname.startsWith('/worker');
    const isPricesRoute = location.pathname.startsWith('/prices') || location.pathname.startsWith('/ai-prices');
    const [lang, setLang] = React.useState<'ar' | 'en'>(() => (localStorage.getItem('lang') as 'ar' | 'en') || 'ar');
    const [showOptionsModal, setShowOptionsModal] = React.useState(false);

    const [theme, setTheme] = React.useState<'light' | 'dark'>(() => {
        const saved = localStorage.getItem('theme');
        if (saved) return saved as 'light' | 'dark';
        return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    });

    React.useEffect(() => {
        document.documentElement.lang = lang;
        document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
        localStorage.setItem('lang', lang);
    }, [lang]);

    React.useEffect(() => {
        if (theme === 'dark') {
            document.documentElement.classList.add('dark');
            document.documentElement.classList.remove('light');
        } else {
            document.documentElement.classList.add('light');
            document.documentElement.classList.remove('dark');
        }
        localStorage.setItem('theme', theme);
    }, [theme]);

    const toggleLang = () => {
        const newLang = lang === 'ar' ? 'en' : 'ar';
        setLang(newLang);
        localStorage.setItem('lang', newLang);
        window.dispatchEvent(new CustomEvent('langChange'));
    };
    const toggleTheme = () => setTheme(prev => prev === 'light' ? 'dark' : 'light');

    const handleLogout = async () => {
        try {
            await signOut(auth);
        } catch (error) {
            console.error("Error signing out from Firebase:", error);
        }
        localStorage.removeItem('isAuthenticated');
        localStorage.removeItem('staff_permissions');
        localStorage.removeItem('staff_is_super');
        localStorage.removeItem('logged_company_id');
        localStorage.removeItem('logged_branch_id');
        localStorage.removeItem('company_session_token');
        localStorage.removeItem('branch_session_token');
        localStorage.removeItem('logged_worker_id');
        localStorage.removeItem('worker_session_token');

        if (isAdminRoute) {
            navigate('/login?type=admin');
        } else if (isCompanyRoute) {
            navigate('/login?type=company');
        } else if (isBranchRoute) {
            navigate('/login?type=branch');
        } else if (isWorkerRoute) {
            navigate('/login?type=worker');
        } else if (isPricesRoute) {
            navigate('/prices');
        } else {
            navigate('/');
        }
    };

    const handleShareApp = async () => {
        const shareData = {
            title: 'Salman Zamam Al-Khalidi',
            text: lang === 'ar' ? 'اكتشف أقرب فروع صيانة السيارات والملاحة إليها' : 'Discover the nearest auto service branches and navigate to them',
            url: window.location.origin
        };

        if (navigator.share) {
            try {
                await navigator.share(shareData);
            } catch (err) {
                console.log('Share failed', err);
            }
        } else {
            navigator.clipboard.writeText(shareData.url);
            toast.success(lang === 'ar' ? 'تم نسخ رابط التطبيق' : 'App link copied');
        }
    };

    const isAr = lang === 'ar';

    const portalBadgeLabel = React.useMemo(() => {
        if (location.pathname === '/map' || (location.pathname === '/' && appMode === 'public')) {
            return isAr ? 'خريطة الفروع' : 'Map';
        }
        if (isPricesRoute) return isAr ? 'أسعار الشركات AI' : 'Prices AI';
        if (isAdminRoute) return isAr ? 'الإدارة' : 'Admin';
        if (isCompanyRoute) return isAr ? 'الشركات' : 'Company';
        if (isBranchRoute) return isAr ? 'الفروع' : 'Branch';
        if (isWorkerRoute) return isAr ? 'العمال' : 'Worker';
        return '';
    }, [location.pathname, appMode, isPricesRoute, isAdminRoute, isCompanyRoute, isBranchRoute, isWorkerRoute, isAr]);

    const showAdminQuickSearchBtn =
        isAdminRoute &&
        localStorage.getItem('isAuthenticated') === 'true' &&
        location.pathname !== '/map';

    const longPressTimer = React.useRef<NodeJS.Timeout | null>(null);
    const isLongPress = React.useRef(false);
    const v2TapArmedRef = React.useRef(false);
    const v2TapResetTimerRef = React.useRef<NodeJS.Timeout | null>(null);
    const [openedViaShortcut, setOpenedViaShortcut] = React.useState(false);

    const handleV2Click = (e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        clearLongPress();
        if (v2TapArmedRef.current) {
            v2TapArmedRef.current = false;
            if (v2TapResetTimerRef.current) {
                clearTimeout(v2TapResetTimerRef.current);
                v2TapResetTimerRef.current = null;
            }
            localStorage.removeItem('is_worker_device');
            setOpenedViaShortcut(true);
            setShowOptionsModal(true);
            return;
        }
        v2TapArmedRef.current = true;
        if (v2TapResetTimerRef.current) clearTimeout(v2TapResetTimerRef.current);
        v2TapResetTimerRef.current = setTimeout(() => {
            v2TapArmedRef.current = false;
            v2TapResetTimerRef.current = null;
        }, 450);
    };

    const startLongPress = () => {
        isLongPress.current = false;
        longPressTimer.current = setTimeout(() => {
            isLongPress.current = true;
            localStorage.removeItem('is_worker_device');
            navigate('/login');
        }, 3000); // 3 seconds
    };

    const clearLongPress = () => {
        if (longPressTimer.current) {
            clearTimeout(longPressTimer.current);
            longPressTimer.current = null;
        }
    };

    const handleLogoClick = (e: React.MouseEvent) => {
        e.preventDefault();
        if (isLongPress.current) {
            isLongPress.current = false;
            return; // Ignore click if it was a long press
        }
        if (location.pathname === '/map') {
            navigate('/map');
            return;
        }
        if (isAdminRoute) {
            navigate(appMode === 'admin' ? '/' : '/admin');
        } else if (isCompanyRoute) {
            navigate(appMode === 'company' ? '/' : '/company');
        } else if (isBranchRoute) {
            navigate(appMode === 'branch' ? '/' : '/branch');
        } else if (isPricesRoute) {
            navigate('/prices');
        } else if (isWorkerRoute) {
            navigate('/worker');
        } else {
            navigate('/');
        }
    };

    const getMapLink = () => {
        if (isAdminRoute) {
            return '/map?type=admin';
        }
        if (isCompanyRoute) {
            return '/map?type=company';
        }
        if (isBranchRoute) {
            return '/map?type=branch';
        }
        if (isPricesRoute) {
            return '/map?type=prices';
        }
        return '/map';
    };

    return (
        <>
            <header className="glass app-header">
                <div 
                    onClick={handleLogoClick}
                    onMouseDown={startLongPress}
                    onMouseUp={clearLongPress}
                    onMouseLeave={clearLongPress}
                    onTouchStart={startLongPress}
                    onTouchEnd={clearLongPress}
                    onTouchCancel={clearLongPress}
                    onContextMenu={(e) => e.preventDefault()}
                    className="app-logo-link" 
                    style={{ 
                        cursor: 'pointer', 
                        userSelect: 'none', 
                        WebkitUserSelect: 'none',
                        WebkitTouchCallout: 'none'
                    }}
                >
                    <img 
                        src="/logo.png" 
                        alt="Logo" 
                        className="app-logo-img"
                    />
                    <h2 className="app-logo-text" style={{ fontSize: '15px', fontWeight: 800, whiteSpace: 'nowrap', display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <span className="mobile-hide">{isAr ? 'سلمان زمام الخالدي' : 'Salman Al-Khalidi'}</span>
                        <span className="desktop-hide">{isAr ? 'سلمان الخالدي' : 'Al-Khalidi'}</span>
                        <span
                            onClick={handleV2Click}
                            onMouseDown={(e) => e.stopPropagation()}
                            onTouchStart={(e) => e.stopPropagation()}
                            style={{
                                fontSize: '10px',
                                fontWeight: 900,
                                padding: '3px 7px',
                                borderRadius: '999px',
                                background: 'rgba(59, 130, 246, 0.14)',
                                color: 'var(--primary-color)',
                                lineHeight: 1.2,
                                touchAction: 'manipulation',
                                cursor: 'pointer',
                            }}
                        >
                            V2
                        </span>
                        {portalBadgeLabel && (
                            <span className="header-route-pill mobile-hide">
                                {portalBadgeLabel}
                            </span>
                        )}
                    </h2>
                </div>

                <nav className="header-nav">

                    {showAdminQuickSearchBtn && (
                        <button
                            type="button"
                            onClick={() => window.dispatchEvent(new CustomEvent('open-admin-quick-search'))}
                            className="theme-toggle-btn header-icon-btn"
                            title={isAr ? 'بحث سريع في النظام (Ctrl+K)' : 'Quick Search (Ctrl+K)'}
                            aria-label={isAr ? 'بحث سريع' : 'Quick Search'}
                            style={{ gap: '5px' }}
                        >
                            <Search size={16} />
                            <span className="mobile-hide" style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-secondary)' }}>
                                {isAr ? 'بحث' : 'Search'}
                            </span>
                        </button>
                    )}

                    <button
                        onClick={toggleTheme}
                        className="theme-toggle-btn header-icon-btn"
                        title={isAr ? 'تبديل المظهر' : 'Toggle Theme'}
                        aria-label={isAr ? 'تبديل المظهر' : 'Toggle Theme'}
                    >
                        {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
                    </button>

                    <button
                        onClick={toggleLang}
                        className="lang-toggle-btn header-icon-btn"
                        title={isAr ? 'تغيير اللغة' : 'Change Language'}
                    >
                        <span className="mobile-hide">{isAr ? 'English' : 'عربي'}</span>
                        <span className="desktop-hide">{isAr ? 'EN' : 'AR'}</span>
                    </button>

                    <button
                        onClick={handleShareApp}
                        className="share-btn-header header-icon-btn"
                        title={isAr ? 'مشاركة التطبيق' : 'Share App'}
                        aria-label={isAr ? 'مشاركة التطبيق' : 'Share App'}
                    >
                        <Share2 size={17} />
                    </button>

                    {(
                        localStorage.getItem('isAuthenticated') === 'true' &&
                        localStorage.getItem('staff_is_super') !== '0' &&
                        (isAdminRoute || isPricesRoute) &&
                        location.pathname !== '/map' &&
                        !(location.pathname === '/' && appMode === 'public')
                    ) && (
                        <button
                            onClick={() => {
                                setOpenedViaShortcut(false);
                                setShowOptionsModal(true);
                            }}
                            className="header-icon-btn"
                            title={isAr ? 'أقسام وبوابات النظام' : 'System Portals'}
                            aria-label={isAr ? 'أقسام وبوابات النظام' : 'System Portals'}
                        >
                            <LayoutGrid size={17} />
                        </button>
                    )}

                    {location.pathname !== '/map' && location.pathname !== '/' && !(isAdminRoute && localStorage.getItem('staff_is_super') === '0') && (
                        <Link to={getMapLink()} className="header-link" style={{ display: 'flex', alignItems: 'center', gap: '6px', textDecoration: 'none', color: 'var(--text-primary)', fontWeight: 700 }}>
                            <Map size={18} /> {isAr ? 'الخريطة' : 'Map'}
                        </Link>
                    )}
                    {(location.pathname === '/map' || (location.pathname === '/' && appMode === 'public')) && (
                        (() => {
                            const searchParams = new URLSearchParams(location.search);
                            const typeParam = searchParams.get('type');

                            let backUrl = '';
                            let label = '';
                            if (location.pathname === '/map' && appMode === 'admin') {
                                backUrl = '/';
                                label = isAr ? 'لوحة الإدارة' : 'Admin Panel';
                            } else if (location.pathname === '/map' && appMode === 'company') {
                                backUrl = '/';
                                label = isAr ? 'لوحة التحكم' : 'Dashboard';
                            } else if (location.pathname === '/map' && appMode === 'branch') {
                                backUrl = '/';
                                label = isAr ? 'بوابة الفروع' : 'Branch Panel';
                            } else if (typeParam === 'prices') {
                                backUrl = '/prices';
                                label = isAr ? 'العودة للأسعار AI' : 'Back to Prices AI';
                            } else if (typeParam === 'admin') {
                                backUrl = '/admin';
                                label = isAr ? 'لوحة الإدارة' : 'Admin Panel';
                            } else if (typeParam === 'company') {
                                backUrl = '/company';
                                label = isAr ? 'لوحة التحكم' : 'Dashboard';
                            } else if (typeParam === 'branch') {
                                backUrl = '/branch';
                                label = isAr ? 'بوابة الفروع' : 'Branch Panel';
                            }

                            if (!backUrl) return null;

                            return (
                                <Link
                                    to={backUrl}
                                    className="header-link header-portal-pill"
                                    style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', textDecoration: 'none', color: 'var(--primary-color)', fontWeight: 800 }}
                                >
                                    {isAr ? <ArrowRight size={16} /> : <ArrowLeft size={16} />}
                                    <span>{label}</span>
                                </Link>
                            );
                        })()
                    )}
                     {(
                        (isAdminRoute && localStorage.getItem('isAuthenticated') === 'true' && location.pathname !== '/map') ||
                        (isCompanyRoute && !!localStorage.getItem('logged_company_id') && location.pathname !== '/map') ||
                        (isBranchRoute && !!localStorage.getItem('logged_branch_id') && location.pathname !== '/map')
                     ) && (
                        <button onClick={handleLogout} className="logout-btn" style={{ display: 'flex', alignItems: 'center', gap: '4px', background: 'transparent', border: 'none', color: 'var(--error)', cursor: 'pointer', fontWeight: 700 }} title={isAr ? 'تسجيل الخروج' : 'Logout'}>
                            <LogOut size={18} /> <span className="mobile-hide">{isAr ? 'خروج' : 'Logout'}</span>
                        </button>
                    )}
                </nav>
            </header>

            {showOptionsModal && (
                <div
                    onClick={() => setShowOptionsModal(false)}
                    style={{
                        position: 'fixed',
                        inset: 0,
                        background: 'rgba(15, 23, 42, 0.72)',
                        backdropFilter: 'blur(8px)',
                        WebkitBackdropFilter: 'blur(8px)',
                        zIndex: 99999,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        padding: '16px',
                        animation: 'fadeIn 0.2s ease'
                    }}
                >
                    <div
                        onClick={(e) => e.stopPropagation()}
                        className="glass animate-scale-in"
                        style={{
                            width: '100%',
                            maxWidth: '500px',
                            maxHeight: '90vh',
                            overflowY: 'auto',
                            background: 'var(--surface-elevated)',
                            borderRadius: '24px',
                            padding: '24px 20px',
                            border: '1px solid var(--border-color)',
                            position: 'relative',
                            boxShadow: 'var(--shadow-xl)',
                            textAlign: 'center'
                        }}
                    >
                        <button
                            onClick={() => setShowOptionsModal(false)}
                            aria-label={isAr ? 'إغلاق' : 'Close'}
                            style={{
                                position: 'absolute',
                                top: '16px',
                                left: isAr ? '16px' : 'auto',
                                right: isAr ? 'auto' : '16px',
                                background: 'var(--bg-color)',
                                border: '1px solid var(--border-color)',
                                color: 'var(--text-primary)',
                                borderRadius: '50%',
                                width: '36px',
                                height: '36px',
                                cursor: 'pointer',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center'
                            }}
                        >
                            <X size={18} />
                        </button>

                        <h3 style={{ margin: '8px 0 6px', fontSize: '1.2rem', fontWeight: 800, color: 'var(--text-primary)' }}>
                            {isAr ? 'أقسام وبوابات النظام' : 'System Portals'}
                        </h3>
                        <p style={{ margin: '0 0 18px', fontSize: '12.5px', color: 'var(--text-secondary)' }}>
                            {isAr ? 'تنقّل مباشرة بين الخريطة وأسعار AI والإدارة وباقي الأقسام' : 'Switch seamlessly between Map, AI Prices, Admin, and portals'}
                        </p>

                        <div className="options-modal-grid">
                            {/* Option 1: Management (إدارة) - Admin session or V2 secret shortcut */}
                            {(openedViaShortcut || localStorage.getItem('isAuthenticated') === 'true' || isAdminRoute) && (
                                <div
                                    onClick={() => {
                                        setShowOptionsModal(false);
                                        navigate('/admin');
                                    }}
                                    className="option-card"
                                    style={{
                                        background: 'rgba(59, 130, 246, 0.08)',
                                        border: localStorage.getItem('isAuthenticated') === 'true' ? '2px solid var(--primary-color)' : '1px solid rgba(59, 130, 246, 0.2)',
                                        borderRadius: '16px',
                                        padding: '14px 10px',
                                        cursor: 'pointer',
                                        display: 'flex',
                                        flexDirection: 'column',
                                        alignItems: 'center',
                                        gap: '8px',
                                        transition: 'all 0.2s ease'
                                    }}
                                >
                                    <div style={{
                                        background: 'var(--grad-primary)',
                                        color: 'white',
                                        width: '44px',
                                        height: '44px',
                                        borderRadius: '13px',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center'
                                    }}>
                                        <Sliders size={21} />
                                    </div>
                                    <span style={{ fontWeight: 800, fontSize: '13.5px', color: 'var(--text-primary)' }}>
                                        {localStorage.getItem('staff_is_super') === '0'
                                            ? (isAr ? 'لوحة الموظف' : 'Staff Panel')
                                            : (isAr ? 'الإدارة الشاملة' : 'Management')}
                                    </span>
                                    {localStorage.getItem('isAuthenticated') === 'true' && (
                                        <span style={{ fontSize: '10px', fontWeight: 800, color: 'var(--primary-color)', background: 'rgba(59,130,246,0.12)', padding: '2px 7px', borderRadius: '999px' }}>
                                            متصل الآن
                                        </span>
                                    )}
                                </div>
                            )}

                            {/* Option 2: AI Prices (/prices) - Branch, permitted Admin/Staff, or V2 secret shortcut */}
                            {(() => {
                                if (openedViaShortcut) return true;
                                if (localStorage.getItem('logged_branch_id')) return true;
                                if (localStorage.getItem('isAuthenticated') !== 'true') return isPricesRoute;
                                if (localStorage.getItem('staff_is_super') !== '0') return true;
                                try {
                                    const perms = JSON.parse(localStorage.getItem('staff_permissions') || '[]') as string[];
                                    return perms.includes('*') || perms.includes('company_prices_read') || perms.includes('company_prices_write');
                                } catch {
                                    return false;
                                }
                            })() && (
                                <div
                                    onClick={() => {
                                        setShowOptionsModal(false);
                                        navigate('/prices');
                                    }}
                                    className="option-card"
                                    style={{
                                        background: 'rgba(124, 58, 237, 0.08)',
                                        border: '1px solid rgba(124, 58, 237, 0.25)',
                                        borderRadius: '16px',
                                        padding: '14px 10px',
                                        cursor: 'pointer',
                                        display: 'flex',
                                        flexDirection: 'column',
                                        alignItems: 'center',
                                        gap: '8px',
                                        transition: 'all 0.2s ease'
                                    }}
                                >
                                    <div style={{
                                        background: 'linear-gradient(135deg, #7c3aed 0%, #2563eb 100%)',
                                        color: 'white',
                                        width: '44px',
                                        height: '44px',
                                        borderRadius: '13px',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center'
                                    }}>
                                        <Tag size={21} />
                                    </div>
                                    <span style={{ fontWeight: 800, fontSize: '13.5px', color: 'var(--text-primary)' }}>
                                        {isAr ? 'أسعار الشركات AI' : 'AI Prices'}
                                    </span>
                                </div>
                            )}

                            {/* Option 3: Public Map (/map) */}
                            <div
                                onClick={() => {
                                    setShowOptionsModal(false);
                                    navigate('/map');
                                }}
                                className="option-card"
                                style={{
                                    background: 'rgba(14, 165, 233, 0.08)',
                                    border: '1px solid rgba(14, 165, 233, 0.22)',
                                    borderRadius: '16px',
                                    padding: '14px 10px',
                                    cursor: 'pointer',
                                    display: 'flex',
                                    flexDirection: 'column',
                                    alignItems: 'center',
                                    gap: '8px',
                                    transition: 'all 0.2s ease'
                                }}
                            >
                                <div style={{
                                    background: 'linear-gradient(135deg, #0284c7 0%, #0ea5e9 100%)',
                                    color: 'white',
                                    width: '44px',
                                    height: '44px',
                                    borderRadius: '13px',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center'
                                }}>
                                    <Map size={21} />
                                </div>
                                <span style={{ fontWeight: 800, fontSize: '13.5px', color: 'var(--text-primary)' }}>
                                    {isAr ? 'خريطة الفروع' : 'Map'}
                                </span>
                            </div>

                            {/* Option 4: Branch (فرع) */}
                            <div
                                onClick={() => {
                                    setShowOptionsModal(false);
                                    navigate('/branch');
                                }}
                                className="option-card"
                                style={{
                                    background: 'rgba(16, 185, 129, 0.08)',
                                    border: localStorage.getItem('logged_branch_id') ? '2px solid var(--success)' : '1px solid rgba(16, 185, 129, 0.2)',
                                    borderRadius: '16px',
                                    padding: '14px 10px',
                                    cursor: 'pointer',
                                    display: 'flex',
                                    flexDirection: 'column',
                                    alignItems: 'center',
                                    gap: '8px',
                                    transition: 'all 0.2s ease'
                                }}
                            >
                                <div style={{
                                    background: 'var(--success)',
                                    color: 'white',
                                    width: '44px',
                                    height: '44px',
                                    borderRadius: '13px',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center'
                                }}>
                                    <Store size={21} />
                                </div>
                                <span style={{ fontWeight: 800, fontSize: '13.5px', color: 'var(--text-primary)' }}>
                                    {isAr ? 'بوابة الفروع' : 'Branch'}
                                </span>
                                {localStorage.getItem('logged_branch_id') && (
                                    <span style={{ fontSize: '10px', fontWeight: 800, color: 'var(--success)', background: 'rgba(16,185,129,0.12)', padding: '2px 7px', borderRadius: '999px' }}>
                                        متصل الآن
                                    </span>
                                )}
                            </div>

                            {/* Option 5: Company (شركة) */}
                            <div
                                onClick={() => {
                                    setShowOptionsModal(false);
                                    navigate('/company');
                                }}
                                className="option-card"
                                style={{
                                    background: 'rgba(245, 158, 11, 0.08)',
                                    border: localStorage.getItem('logged_company_id') ? '2px solid var(--accent-orange)' : '1px solid rgba(245, 158, 11, 0.2)',
                                    borderRadius: '16px',
                                    padding: '14px 10px',
                                    cursor: 'pointer',
                                    display: 'flex',
                                    flexDirection: 'column',
                                    alignItems: 'center',
                                    gap: '8px',
                                    transition: 'all 0.2s ease'
                                }}
                            >
                                <div style={{
                                    background: 'var(--grad-accent)',
                                    color: 'white',
                                    width: '44px',
                                    height: '44px',
                                    borderRadius: '13px',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center'
                                }}>
                                    <Building2 size={21} />
                                </div>
                                <span style={{ fontWeight: 800, fontSize: '13.5px', color: 'var(--text-primary)' }}>
                                    {isAr ? 'الشركات B2B' : 'Company'}
                                </span>
                                {localStorage.getItem('logged_company_id') && (
                                    <span style={{ fontSize: '10px', fontWeight: 800, color: 'var(--accent-orange)', background: 'rgba(245,158,11,0.12)', padding: '2px 7px', borderRadius: '999px' }}>
                                        متصل الآن
                                    </span>
                                )}
                            </div>

                            {/* Option 6: Worker (عمال) */}
                            <div
                                onClick={() => {
                                    setShowOptionsModal(false);
                                    navigate('/worker');
                                }}
                                className="option-card"
                                style={{
                                    background: 'rgba(6, 182, 212, 0.08)',
                                    border: localStorage.getItem('logged_worker_id') ? '2px solid #06b6d4' : '1px solid rgba(6, 182, 212, 0.22)',
                                    borderRadius: '16px',
                                    padding: '14px 10px',
                                    cursor: 'pointer',
                                    display: 'flex',
                                    flexDirection: 'column',
                                    alignItems: 'center',
                                    gap: '8px',
                                    transition: 'all 0.2s ease'
                                }}
                            >
                                <div style={{
                                    background: 'linear-gradient(135deg, #06b6d4 0%, #0891b2 100%)',
                                    color: 'white',
                                    width: '44px',
                                    height: '44px',
                                    borderRadius: '13px',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center'
                                }}>
                                    <UserIcon size={21} />
                                </div>
                                <span style={{ fontWeight: 800, fontSize: '13.5px', color: 'var(--text-primary)' }}>
                                    {isAr ? 'بوابة العمال' : 'Worker'}
                                </span>
                                {localStorage.getItem('logged_worker_id') && (
                                    <span style={{ fontSize: '10px', fontWeight: 800, color: '#0891b2', background: 'rgba(6,182,212,0.12)', padding: '2px 7px', borderRadius: '999px' }}>
                                        متصل الآن
                                    </span>
                                )}
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </>
    );
};

export default Header;
