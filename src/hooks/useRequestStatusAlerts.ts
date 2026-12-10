import { useState, useEffect, useRef, useCallback } from 'react';
import toast from 'react-hot-toast';
import type { ServiceRequest } from '../types';
import { getServiceRequestStatusInfo } from '../utils/operationsMath';

const ALERTS_PREF_KEY = 'push_alerts_enabled';

export type NotificationPermissionState = 'default' | 'granted' | 'denied' | 'unsupported';

function getPermissionState(): NotificationPermissionState {
    if (typeof window === 'undefined' || !('Notification' in window)) {
        return 'unsupported';
    }
    return window.Notification.permission;
}

async function dispatchSystemNotification(title: string, body: string, tag: string) {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    if (window.Notification.permission !== 'granted') return;

    try {
        if ('serviceWorker' in navigator) {
            const reg = await navigator.serviceWorker.getRegistration();
            if (reg) {
                await reg.showNotification(title, {
                    body,
                    icon: '/logo.png',
                    badge: '/logo.png',
                    tag,
                });
                return;
            }
        }
        new window.Notification(title, {
            body,
            icon: '/logo.png',
            tag,
        });
    } catch {
        // Silent fallback when OS blocks background notifications
    }
}

export function useRequestStatusAlerts(
    requests: ServiceRequest[],
    role: 'admin' | 'company'
) {
    const [alertsEnabled, setAlertsEnabled] = useState<boolean>(() => {
        try {
            return localStorage.getItem(ALERTS_PREF_KEY) !== 'false';
        } catch {
            return true;
        }
    });
    const [permissionState, setPermissionState] = useState<NotificationPermissionState>(getPermissionState);

    const initializedRef = useRef(false);
    const prevStatusesRef = useRef<Map<string, ServiceRequest['status']>>(new Map());

    const toggleBrowserAlerts = useCallback(async () => {
        if (typeof window === 'undefined' || !('Notification' in window)) {
            toast.error('متصفحك لا يدعم إشعارات النظام؛ ستصلك التنبيهات داخل التطبيق فقط.');
            return;
        }

        if (window.Notification.permission === 'default') {
            try {
                const perm = await window.Notification.requestPermission();
                setPermissionState(perm);
                if (perm === 'granted') {
                    setAlertsEnabled(true);
                    localStorage.setItem(ALERTS_PREF_KEY, 'true');
                    toast.success('تم تفعيل إشعارات الطلبات الفورية بنجاح! 🔔');
                    await dispatchSystemNotification(
                        'مراكز سلمان زمام الخالدي',
                        'تم تفعيل الإشعارات الفورية لتحديثات الطلبات.',
                        'alerts-enabled'
                    );
                } else {
                    toast.error('تم رفض إذن الإشعارات من المتصفح.');
                }
            } catch {
                toast.error('تعذّر طلب إذن الإشعارات.');
            }
            return;
        }

        if (window.Notification.permission === 'denied') {
            setPermissionState('denied');
            toast.error('الإشعارات محظورة من إعدادات المتصفح. يرجى السماح بها من رمز القفل بجانب الرابط.');
            return;
        }

        setAlertsEnabled((prev) => {
            const next = !prev;
            try {
                localStorage.setItem(ALERTS_PREF_KEY, String(next));
            } catch {
                // ignore
            }
            toast.success(next ? 'تم تشغيل الإشعارات الفورية 🔔' : 'تم كتم إشعارات النظام مؤقتاً 🔕');
            return next;
        });
    }, []);

    useEffect(() => {
        if (!initializedRef.current) {
            if (requests.length > 0) {
                const initMap = new Map<string, ServiceRequest['status']>();
                for (const r of requests) {
                    initMap.set(r.id, r.status);
                }
                prevStatusesRef.current = initMap;
                initializedRef.current = true;
            }
            return;
        }

        const prevMap = prevStatusesRef.current;
        const nextMap = new Map<string, ServiceRequest['status']>();

        for (const r of requests) {
            nextMap.set(r.id, r.status);
            const prevStatus = prevMap.get(r.id);

            if (prevStatus && prevStatus !== r.status) {
                const info = getServiceRequestStatusInfo(r.status);
                const branchSuffix = r.branchName ? ` — ${r.branchName}` : '';
                const title = `تحديث طلب #${r.id}: ${info.label}`;
                const body = `اللوحة ${r.plateNumber}${branchSuffix}`;

                toast(`${title} (${r.plateNumber})`, {
                    icon: r.status === 'completed' ? '✅' : r.status === 'rejected' ? '❌' : r.status === 'transferred' ? '🔄' : '⚠️',
                    duration: 5000,
                });

                if (alertsEnabled) {
                    void dispatchSystemNotification(title, body, `req-${r.id}-${r.status}`);
                }
            } else if (!prevStatus && role === 'admin') {
                const title = `طلب خدمة جديد #${r.id}`;
                const body = `${r.companyName} — ${r.plateNumber} (${r.serviceDescription})`;
                toast(body, { icon: '🆕', duration: 4500 });
                if (alertsEnabled) {
                    void dispatchSystemNotification(title, body, `new-${r.id}`);
                }
            }
        }

        prevStatusesRef.current = nextMap;
    }, [requests, alertsEnabled, role]);

    return {
        alertsEnabled,
        permissionState,
        toggleBrowserAlerts,
    };
}
