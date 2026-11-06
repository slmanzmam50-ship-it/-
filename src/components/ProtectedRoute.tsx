import React, { useEffect, useState } from 'react';
import { Navigate, Outlet } from 'react-router-dom';
import { auth } from '../services/firebase';
import { onAuthStateChanged } from 'firebase/auth';
import { Loader2 } from 'lucide-react';

const ProtectedRoute: React.FC = () => {
    const [isChecking, setIsChecking] = useState(true);
    const [user, setUser] = useState<any>(() => localStorage.getItem('isAuthenticated') === 'true' ? { localAdmin: true } : null);

    useEffect(() => {
        const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
            if (currentUser) {
                setUser(currentUser);
                localStorage.setItem('isAuthenticated', 'true');
            } else if (localStorage.getItem('isAuthenticated') === 'true') {
                setUser({ localAdmin: true });
            } else {
                setUser(null);
            }
            setIsChecking(false);
        });
        return () => unsubscribe();
    }, []);

    if (isChecking && !user) {
        return <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh' }}>
            <Loader2 className="animate-spin" size={40} color="var(--primary-color)" />
        </div>;
    }

    if (!user && localStorage.getItem('isAuthenticated') !== 'true') {
        return <Navigate to="/login" replace />;
    }

    return <Outlet />;
};

export default ProtectedRoute;
