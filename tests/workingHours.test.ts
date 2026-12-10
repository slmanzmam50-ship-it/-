import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { Branch } from '../src/types/index.ts';
import {
    formatWorkingHoursLabel,
    getBranchTimeRemaining,
    isBranch24Hours,
    isBranchCurrentlyOpen,
    parse24hTo12hParts,
    parts12hTo24h,
} from '../src/utils/workingHours.ts';

const baseBranch: Branch = {
    id: 'b-test',
    name: 'فرع تجريبي',
    latitude: 24.7136,
    longitude: 46.6753,
    categories: ['صيانة عامة'],
    status: 'مفتوح',
    workingHours: { start: '08:00', end: '22:00' },
    address: 'الرياض',
    phone: '0500000000',
};

describe('workingHours utilities', () => {
    it('supports 24-hour branches accurately in open checks, labels, and time remaining', () => {
        const branch24: Branch = {
            ...baseBranch,
            workingHours: { start: '00:00', end: '23:59', is24Hours: true },
        };
        assert.equal(isBranch24Hours(branch24.workingHours), true);
        assert.equal(isBranchCurrentlyOpen(branch24, new Date(2026, 5, 1, 3, 15)), true);
        assert.equal(formatWorkingHoursLabel(branch24.workingHours, 'ar'), 'مفتوح 24 ساعة');
        assert.equal(formatWorkingHoursLabel(branch24.workingHours, 'en'), 'Open 24 Hours');
        assert.equal(getBranchTimeRemaining(branch24, 'ar', new Date(2026, 5, 1, 3, 15)), 'مفتوح على مدار الساعة (24/7)');

        // Respects explicit closed / maintenance status even on 24h branches
        assert.equal(isBranchCurrentlyOpen({ ...branch24, status: 'مغلق' }), false);
        assert.equal(isBranchCurrentlyOpen({ ...branch24, status: 'تحت الصيانة' }), false);
    });

    it('handles overnight shifts cleanly (e.g. 13:00 to 02:00)', () => {
        const overnight: Branch = {
            ...baseBranch,
            workingHours: { start: '13:00', end: '02:00', is24Hours: false },
        };
        assert.equal(isBranchCurrentlyOpen(overnight, new Date(2026, 5, 1, 1, 30)), true);
        assert.equal(isBranchCurrentlyOpen(overnight, new Date(2026, 5, 1, 3, 0)), false);
        assert.equal(isBranchCurrentlyOpen(overnight, new Date(2026, 5, 1, 18, 0)), true);
    });

    it('converts between 24h strings and easy 12h selector parts round-trip', () => {
        assert.deepEqual(parse24hTo12hParts('08:00'), { hour12: 8, minute: '00', period: 'AM' });
        assert.deepEqual(parse24hTo12hParts('00:00'), { hour12: 12, minute: '00', period: 'AM' });
        assert.deepEqual(parse24hTo12hParts('13:30'), { hour12: 1, minute: '30', period: 'PM' });
        assert.deepEqual(parse24hTo12hParts('23:45'), { hour12: 11, minute: '45', period: 'PM' });

        assert.equal(parts12hTo24h(8, '00', 'AM'), '08:00');
        assert.equal(parts12hTo24h(12, '00', 'AM'), '00:00');
        assert.equal(parts12hTo24h(12, '00', 'PM'), '12:00');
        assert.equal(parts12hTo24h(2, '30', 'PM'), '14:30');
    });
});
