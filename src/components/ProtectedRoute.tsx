import React, { useEffect, useState } from 'react';
import { Navigate, Outlet } from 'react-router-dom';
import { auth } from '../services/firebase';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { resolveStaffSession, type ResolvedStaffSession } from '../utils/staffPermissions';
import { Loader2 } from 'lucide-react';

const ProtectedRoute: React.FC = () => {
    const [isChecking, setIsChecking] = useState(true);
    const [adminUser, setAdminUser] = useState<User | null>(null);
    const [staffSession, setStaffSession] = useState<ResolvedStaffSession | null>(null);

    useEffect(() => {
        const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
            if (currentUser) {
                try {
                    const tokenResult = await currentUser.getIdTokenResult(true).catch(() => currentUser.getIdTokenResult());
                    const resolved = resolveStaffSession(tokenResult.claims as Record<string, unknown>);
                    if (resolved.isAdminAuth) {
                        setAdminUser(currentUser);
                        setStaffSession(resolved);
                        localStorage.setItem('isAuthenticated', 'true');
                        localStorage.setItem('staff_permissions', JSON.stringify(resolved.permissions));
                        localStorage.setItem('staff_is_super', resolved.isSuperAdmin ? '1' : '0');
                    } else {
                        localStorage.removeItem('isAuthenticated');
                        localStorage.removeItem('staff_permissions');
                        localStorage.removeItem('staff_is_super');
                        setAdminUser(null);
                        setStaffSession(null);
                    }
                } catch {
                    setAdminUser(null);
                    setStaffSession(null);
                    localStorage.removeItem('isAuthenticated');
                    localStorage.removeItem('staff_permissions');
                    localStorage.removeItem('staff_is_super');
                }
            } else {
                localStorage.removeItem('isAuthenticated');
                localStorage.removeItem('staff_permissions');
                localStorage.removeItem('staff_is_super');
                setAdminUser(null);
                setStaffSession(null);
            }
            setIsChecking(false);
        });
        return () => unsubscribe();
    }, []);

    if (isChecking) {
        return (
            <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh' }}>
                <Loader2 className="animate-spin" size={40} color="var(--primary-color)" />
            </div>
        );
    }

    if (!adminUser || !staffSession) {
        return <Navigate to="/login?type=admin" replace />;
    }

    return <Outlet context={staffSession} />;
};

export default ProtectedRoute;
