import type { Branch, WorkingHours } from '../types/index.ts';

type Language = 'ar' | 'en';

export function isBranch24Hours(wh?: WorkingHours): boolean {
    if (!wh) return false;
    if (wh.is24Hours) return true;
    const s = String(wh.start || '').trim();
    const e = String(wh.end || '').trim();
    return s === '00:00' && (e === '23:59' || e === '24:00' || e === '00:00');
}

export function isBranchCurrentlyOpen(branch: Branch, now: Date = new Date()): boolean {
    if (branch.status === 'مغلق' || branch.status === 'تحت الصيانة') return false;
    if (isBranch24Hours(branch.workingHours)) return true;

    try {
        const [startH, startM] = branch.workingHours.start.split(':').map(Number);
        const [endH, endM] = branch.workingHours.end.split(':').map(Number);
        if ([startH, startM, endH, endM].some((n) => !Number.isFinite(n))) {
            return branch.status === 'مفتوح';
        }
        const startMins = startH * 60 + startM;
        const endMins = endH * 60 + endM;
        const nowMins = now.getHours() * 60 + now.getMinutes();

        if (endMins === startMins) return true;
        if (endMins < startMins) {
            return nowMins >= startMins || nowMins < endMins;
        }
        return nowMins >= startMins && nowMins < endMins;
    } catch {
        return branch.status === 'مفتوح';
    }
}

export function formatTime12h(time: string, lang: Language): string {
    const [hStr, mStr = '00'] = String(time || '00:00').split(':');
    let hour = parseInt(hStr, 10);
    if (!Number.isFinite(hour)) hour = 0;
    const minute = mStr.padStart(2, '0');
    const isPM = hour >= 12;
    if (hour === 0) hour = 12;
    else if (hour > 12) hour = hour - 12;
    if (lang === 'ar') {
        return `${hour}:${minute} ${isPM ? 'م' : 'ص'}`;
    }
    return `${hour}:${minute} ${isPM ? 'PM' : 'AM'}`;
}

export function formatWorkingHoursLabel(wh: WorkingHours | undefined, lang: Language): string {
    if (!wh) return '-';
    if (isBranch24Hours(wh)) {
        return lang === 'ar' ? 'مفتوح 24 ساعة' : 'Open 24 Hours';
    }
    return `${formatTime12h(wh.start, lang)} – ${formatTime12h(wh.end, lang)}`;
}

export function getBranchTimeRemaining(branch: Branch, lang: Language, now: Date = new Date()): string {
    if (branch.status === 'تحت الصيانة' || branch.status === 'مغلق') return '';
    if (isBranch24Hours(branch.workingHours)) {
        return lang === 'ar' ? 'مفتوح على مدار الساعة (24/7)' : 'Open 24/7';
    }

    try {
        const [startH, startM] = branch.workingHours.start.split(':').map(Number);
        const [endH, endM] = branch.workingHours.end.split(':').map(Number);
        if ([startH, startM, endH, endM].some((n) => !Number.isFinite(n))) return '';
        const startMins = startH * 60 + startM;
        const endMins = endH * 60 + endM;
        const nowMins = now.getHours() * 60 + now.getMinutes();
        const open = isBranchCurrentlyOpen(branch, now);

        if (open) {
            const remaining = endMins > nowMins ? endMins - nowMins : (endMins + 1440) - nowMins;
            const h = Math.floor(remaining / 60);
            const m = remaining % 60;
            if (lang === 'ar') return h > 0 ? `يغلق بعد ${h}س ${m}د` : `يغلق بعد ${m} دقيقة`;
            return h > 0 ? `Closes in ${h}h ${m}m` : `Closes in ${m}m`;
        }
        const minsUntilOpen = startMins > nowMins ? startMins - nowMins : (startMins + 1440) - nowMins;
        const h = Math.floor(minsUntilOpen / 60);
        const m = minsUntilOpen % 60;
        if (lang === 'ar') return h > 0 ? `يفتح بعد ${h}س ${m}د` : `يفتح بعد ${m} دقيقة`;
        return h > 0 ? `Opens in ${h}h ${m}m` : `Opens in ${m}m`;
    } catch {
        return '';
    }
}

export function parse24hTo12hParts(time24: string): { hour12: number; minute: string; period: 'AM' | 'PM' } {
    const [hRaw = '8', mRaw = '00'] = String(time24 || '08:00').split(':');
    const h24 = Math.min(23, Math.max(0, parseInt(hRaw, 10) || 0));
    const minuteNum = parseInt(mRaw, 10) || 0;
    const snappedMin = ['00', '15', '30', '45'].includes(mRaw)
        ? mRaw
        : String(Math.min(45, Math.round(minuteNum / 15) * 15)).padStart(2, '0');
    const period: 'AM' | 'PM' = h24 >= 12 ? 'PM' : 'AM';
    let hour12 = h24 % 12;
    if (hour12 === 0) hour12 = 12;
    return { hour12, minute: snappedMin, period };
}

export function parts12hTo24h(hour12: number, minute: string, period: 'AM' | 'PM'): string {
    const safeH = Math.min(12, Math.max(1, Math.round(hour12)));
    let h24 = safeH % 12;
    if (period === 'PM') h24 += 12;
    const safeMin = String(Math.min(59, Math.max(0, parseInt(minute, 10) || 0))).padStart(2, '0');
    return `${String(h24).padStart(2, '0')}:${safeMin}`;
}
