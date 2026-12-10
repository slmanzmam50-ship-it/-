import React, { useState, useEffect } from 'react';
import { X, Smartphone } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
    prompt: () => Promise<void>;
    userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const InstallPWA: React.FC = () => {
    const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
    const [isVisible, setIsVisible] = useState(false);

    const [isIos] = useState(() => {
        const userAgent = window.navigator.userAgent.toLowerCase();
        const isIosDevice = /iphone|ipad|ipod/.test(userAgent);
        const nav = window.navigator as Navigator & { standalone?: boolean };
        const isInStandaloneMode = 'standalone' in window.navigator && !!nav.standalone;
        return isIosDevice && !isInStandaloneMode;
    });

    useEffect(() => {
        if (isIos) {
            const hasShown = sessionStorage.getItem('pwa_prompt_shown');
            if (!hasShown) {
                const t = setTimeout(() => setIsVisible(true), 1000);
                return () => clearTimeout(t);
            }
        }
    }, [isIos]);

    useEffect(() => {
        const handler = (e: Event) => {
            e.preventDefault();
            setDeferredPrompt(e as BeforeInstallPromptEvent);

            const hasShown = sessionStorage.getItem('pwa_prompt_shown');
            if (!hasShown) {
                setTimeout(() => {
                    setIsVisible(true);
                }, 1000);
            }
        };

        window.addEventListener('beforeinstallprompt', handler);

        return () => window.removeEventListener('beforeinstallprompt', handler);
    }, []);

    const handleInstall = async () => {
        if (!deferredPrompt) return;
        deferredPrompt.prompt();
        const { outcome } = await deferredPrompt.userChoice;
        if (outcome === 'accepted') {
            setDeferredPrompt(null);
            setIsVisible(false);
        }
        sessionStorage.setItem('pwa_prompt_shown', 'true');
    };

    const handleDismiss = () => {
        setIsVisible(false);
        sessionStorage.setItem('pwa_prompt_shown', 'true');
    };

    if (!isVisible) return null;

    const isAr = localStorage.getItem('lang') !== 'en';

    return (
        <div className="pwa-overlay">
            <div className="pwa-banner-wrapper">
                <div className="glass pwa-banner-content">
                    <div className="pwa-banner-icon">
                        <Smartphone color="white" size={24} />
                    </div>
                    {isIos ? (
                        <div className="pwa-banner-text">
                            <h4>{isAr ? 'تطبيق سلمان الخالدي' : 'Salman Al-Khalidi App'}</h4>
                            <p>{isAr ? 'لتجربة أفضل، اضغط على زر المشاركة ثم "الإضافة للشاشة الرئيسية"' : 'Tap Share then "Add to Home Screen"'}</p>
                        </div>
                    ) : (
                        <div className="pwa-banner-text">
                            <h4>{isAr ? 'تطبيق سلمان الخالدي' : 'Salman Al-Khalidi App'}</h4>
                            <p>{isAr ? 'قم بتثبيت التطبيق للوصول السريع بدون متصفح' : 'Install for a better experience'}</p>
                        </div>
                    )}
                    <div className="pwa-banner-actions">
                        <button className="pwa-btn-dismiss" onClick={handleDismiss}>
                            {isAr ? 'تخطي' : 'Dismiss'}
                        </button>
                        {!isIos && (
                            <button className="pwa-btn-install" onClick={handleInstall}>
                                {isAr ? 'تثبيت' : 'Install'}
                            </button>
                        )}
                    </div>
                    <button className="pwa-btn-close" onClick={handleDismiss}>
                        <X size={18} />
                    </button>
                </div>
            </div>
        </div>
    );
};

export default InstallPWA;
