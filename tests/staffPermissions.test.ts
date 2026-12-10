import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    resolveStaffSession,
    canReadCompanyPrices,
    canWriteCompanyPrices,
    canAccessAdminTab,
    getFirstAllowedTab,
    sanitizePermissions,
} from '../src/utils/staffPermissions.ts';

describe('Staff RBAC & Permissions helpers', () => {
    it('treats Master Admin without isStaff as super admin with full access', () => {
        const session = resolveStaffSession({ role: 'admin' });
        assert.equal(session.isAdminAuth, true);
        assert.equal(session.isSuperAdmin, true);
        assert.equal(canAccessAdminTab(session, 'staff'), true);
        assert.equal(canAccessAdminTab(session, 'branches'), true);
        assert.equal(canWriteCompanyPrices(session), true);
        assert.equal(canReadCompanyPrices(session), true);
    });

    it('restricts prices-only read-only staff strictly to company_prices read', () => {
        const session = resolveStaffSession({
            role: 'admin',
            isStaff: true,
            staffId: 'stf-1',
            perms: ['company_prices_read'],
        });
        assert.equal(session.isAdminAuth, true);
        assert.equal(session.isSuperAdmin, false);
        assert.equal(canAccessAdminTab(session, 'company_prices'), true);
        assert.equal(canReadCompanyPrices(session), true);
        assert.equal(canWriteCompanyPrices(session), false);
        assert.equal(canAccessAdminTab(session, 'branches'), false);
        assert.equal(canAccessAdminTab(session, 'staff'), false);
        assert.equal(canAccessAdminTab(session, 'settings'), false);
        assert.equal(
            getFirstAllowedTab(session, ['branches', 'requests', 'company_prices', 'settings']),
            'company_prices'
        );
    });

    it('supports combined branches + company_prices_write staff accurately', () => {
        const session = resolveStaffSession({
            role: 'admin',
            isStaff: true,
            staffId: 'stf-2',
            perms: ['branches', 'company_prices_write'],
        });
        assert.equal(canAccessAdminTab(session, 'branches'), true);
        assert.equal(canAccessAdminTab(session, 'company_prices'), true);
        assert.equal(canWriteCompanyPrices(session), true);
        assert.equal(canReadCompanyPrices(session), true);
        assert.equal(canAccessAdminTab(session, 'companies-op'), false);
        assert.equal(canAccessAdminTab(session, 'staff'), false);
    });

    it('supports operating companies staff without leaking branches', () => {
        const session = resolveStaffSession({
            role: 'admin',
            isStaff: true,
            staffId: 'stf-3',
            perms: ['companies-op'],
        });
        assert.equal(canAccessAdminTab(session, 'companies-op'), true);
        assert.equal(canAccessAdminTab(session, 'branches'), false);
        assert.equal(
            getFirstAllowedTab(session, ['branches', 'companies-op', 'company_prices']),
            'companies-op'
        );
    });

    it('treats star (*) staff as full admin and strips unknown permission strings', () => {
        assert.deepEqual(sanitizePermissions(['branches', 'fake_perm', 123, 'branches']), ['branches']);
        const session = resolveStaffSession({
            role: 'admin',
            isStaff: true,
            staffId: 'stf-4',
            perms: ['*'],
        });
        assert.equal(session.isSuperAdmin, true);
        assert.equal(canAccessAdminTab(session, 'staff'), true);
        assert.equal(canWriteCompanyPrices(session), true);
    });

    it('denies non-admin roles', () => {
        const session = resolveStaffSession({ role: 'branch', branchId: 'b1' });
        assert.equal(session.isAdminAuth, false);
        assert.equal(canAccessAdminTab(session, 'branches'), false);
        assert.equal(canReadCompanyPrices(session), false);
    });
});
