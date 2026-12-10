import React, { useState } from 'react';
import { Sparkles, ShieldCheck, Zap, MapPin, CheckCircle2, X } from 'lucide-react';

export const APP_VERSION = 'V2';
const SEEN_VERSION_KEY = 'app_seen_version';

const WhatsNewModal: React.FC = () => {
    const [isOpen, setIsOpen] = useState<boolean>(() => {
        try {
            return localStorage.getItem(SEEN_VERSION_KEY) !== APP_VERSION;
        } catch {
            return false;
        }
    });

    if (!isOpen) return null;

    const lang = (localStorage.getItem('lang') as 'ar' | 'en') || 'ar';
    const isAr = lang === 'ar';

    const handleDismiss = () => {
        try {
            localStorage.setItem(SEEN_VERSION_KEY, APP_VERSION);
        } catch {
            // ignore storage errors
        }
        setIsOpen(false);
    };

    const highlights = isAr
        ? [
              {
                  icon: <Zap size={18} color="#f59e0b" />,
                  bg: 'rgba(245, 158, 11, 0.12)',
                  title: 'سرعة فائقة وتحميل أسرع',
                  desc: 'تقسيم ذكي للصفحات لتسريع فتح الخريطة وبوابات العمل على الجوال.',
              },
              {
                  icon: <ShieldCheck size={18} color="#10b981" />,
                  bg: 'rgba(16, 185, 129, 0.12)',
                  title: 'منظومة أمان وحماية متكاملة',
                  desc: 'مصادقة وصلاحيات مخصصة لكل بوابة وحماية مشددة للبيانات والعمليات المالية.',
              },
              {
                  icon: <MapPin size={18} color="#3b82f6" />,
                  bg: 'rgba(59, 130, 246, 0.12)',
                  title: 'تحديثات الخريطة والفواتير والعمال',
                  desc: 'دقة كاملة في عرض حالات الفواتير وروابط QR وتحسين المظهر الليلي وإدارة كلمات المرور.',
              },
          ]
        : [
              {
                  icon: <Zap size={18} color="#f59e0b" />,
                  bg: 'rgba(245, 158, 11, 0.12)',
                  title: 'Faster Load & Code Splitting',
                  desc: 'Smart route-level loading for a noticeably faster mobile experience.',
              },
              {
                  icon: <ShieldCheck size={18} color="#10b981" />,
                  bg: 'rgba(16, 185, 129, 0.12)',
                  title: 'Enhanced Security & Permissions',
                  desc: 'Role-based authentication and strict Firestore protection across all portals.',
              },
              {
                  icon: <MapPin size={18} color="#3b82f6" />,
                  bg: 'rgba(59, 130, 246, 0.12)',
                  title: 'Map, Invoices & Worker Upgrades',
                  desc: 'Accurate invoice statuses, faster QR loading, theme fixes, and worker password resets.',
              },
          ];

    return (
        <div
            onClick={handleDismiss}
            style={{
                position: 'fixed',
                inset: 0,
                background: 'rgba(15, 23, 42, 0.72)',
                backdropFilter: 'blur(8px)',
                WebkitBackdropFilter: 'blur(8px)',
                zIndex: 99998,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '16px',
                direction: isAr ? 'rtl' : 'ltr',
            }}
        >
            <div
                onClick={(e) => e.stopPropagation()}
                className="glass animate-scale-up"
                style={{
                    width: '100%',
                    maxWidth: '460px',
                    background: 'var(--surface-color)',
                    borderRadius: '24px',
                    border: '1.5px solid var(--border-color)',
                    padding: '28px 24px 24px',
                    boxShadow: '0 24px 50px rgba(0, 0, 0, 0.35)',
                    position: 'relative',
                    textAlign: isAr ? 'right' : 'left',
                }}
            >
                <button
                    onClick={handleDismiss}
                    aria-label={isAr ? 'إغلاق' : 'Close'}
                    style={{
                        position: 'absolute',
                        top: '16px',
                        [isAr ? 'left' : 'right']: '16px',
                        background: 'var(--bg-color)',
                        border: '1px solid var(--border-color)',
                        color: 'var(--text-secondary)',
                        width: '34px',
                        height: '34px',
                        borderRadius: '50%',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        cursor: 'pointer',
                    }}
                >
                    <X size={17} />
                </button>

                <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '14px' }}>
                    <div
                        style={{
                            width: '48px',
                            height: '48px',
                            borderRadius: '14px',
                            background: 'linear-gradient(135deg, var(--primary-color) 0%, #6366f1 100%)',
                            color: 'white',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            boxShadow: '0 8px 20px rgba(59, 130, 246, 0.3)',
                            flexShrink: 0,
                        }}
                    >
                        <Sparkles size={24} />
                    </div>
                    <div>
                        <span
                            style={{
                                display: 'inline-block',
                                fontSize: '11px',
                                fontWeight: 900,
                                letterSpacing: '0.5px',
                                padding: '3px 10px',
                                borderRadius: '999px',
                                background: 'rgba(59, 130, 246, 0.14)',
                                color: 'var(--primary-color)',
                                marginBottom: '4px',
                            }}
                        >
                            {isAr ? `الإصدار الجديد ${APP_VERSION}` : `Release ${APP_VERSION}`}
                        </span>
                        <h3 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 900, color: 'var(--text-primary)' }}>
                            {isAr ? 'تحديث رئيسي للنظام!' : 'Major System Update!'}
                        </h3>
                    </div>
                </div>

                <p style={{ margin: '0 0 18px', fontSize: '13.5px', color: 'var(--text-secondary)', lineHeight: 1.6 }}>
                    {isAr
                        ? 'تمت ترقية بوابة مراكز خدمة سلمان زمام الخالدي إلى الإصدار V2 بتحسينات شاملة:'
                        : 'Salman Zamam Al-Khalidi Service Centers portal has been upgraded to V2:'}
                </p>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginBottom: '22px' }}>
                    {highlights.map((item, idx) => (
                        <div
                            key={idx}
                            style={{
                                display: 'flex',
                                alignItems: 'flex-start',
                                gap: '12px',
                                padding: '12px',
                                borderRadius: '14px',
                                background: 'var(--bg-color)',
                                border: '1px solid var(--border-color)',
                            }}
                        >
                            <div
                                style={{
                                    width: '36px',
                                    height: '36px',
                                    borderRadius: '10px',
                                    background: item.bg,
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    flexShrink: 0,
                                }}
                            >
                                {item.icon}
                            </div>
                            <div>
                                <div style={{ fontWeight: 800, fontSize: '13.5px', color: 'var(--text-primary)', marginBottom: '2px' }}>
                                    {item.title}
                                </div>
                                <div style={{ fontSize: '12.5px', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                                    {item.desc}
                                </div>
                            </div>
                        </div>
                    ))}
                </div>

                <button
                    onClick={handleDismiss}
                    className="hover-scale tap-effect"
                    style={{
                        width: '100%',
                        padding: '13px',
                        borderRadius: '14px',
                        border: 'none',
                        background: 'linear-gradient(135deg, var(--primary-color) 0%, #2563eb 100%)',
                        color: 'white',
                        fontWeight: 800,
                        fontSize: '15px',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '8px',
                        boxShadow: '0 8px 20px rgba(37, 99, 235, 0.3)',
                    }}
                >
                    <CheckCircle2 size={18} />
                    {isAr ? 'ابدأ الاستخدام الآن (V2)' : 'Get Started (V2)'}
                </button>
            </div>
        </div>
    );
};

export default WhatsNewModal;
