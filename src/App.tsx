import { useState, useEffect, lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import Layout from './components/Layout';
import Splash from './components/Splash';
import ProtectedRoute from './components/ProtectedRoute';
import { Toaster } from 'react-hot-toast';
import InstallPWA from './components/InstallPWA';
import WhatsNewModal, { APP_VERSION } from './components/WhatsNewModal';
import { detectAppMode } from './utils/appMode';
import { Loader2 } from 'lucide-react';

const ClientMap = lazy(() => import('./pages/ClientMap'));
const AdminDashboard = lazy(() => import('./pages/AdminDashboard'));
const CompanyInvoices = lazy(() => import('./pages/CompanyInvoices'));
const Login = lazy(() => import('./pages/Login'));
const CompanyDashboard = lazy(() => import('./pages/CompanyDashboard'));
const BranchPanel = lazy(() => import('./pages/BranchPanel'));
const WorkerDashboard = lazy(() => import('./pages/WorkerDashboard'));
const PricesPortal = lazy(() => import('./pages/PricesPortal'));
const QrView = lazy(() => import('./pages/QrView'));

const RouteLoader = () => (
  <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '70vh' }}>
    <Loader2 className="animate-spin" size={36} color="var(--primary-color)" />
  </div>
);

const PublicIndex = () => {
  const typeParam = new URLSearchParams(window.location.search).get('type');
  if (typeParam === 'admin') return <Navigate to="/admin" replace />;
  if (typeParam === 'company') return <Navigate to="/company" replace />;
  if (typeParam === 'branch') return <Navigate to="/branch" replace />;
  if (typeParam === 'prices') return <Navigate to="/prices" replace />;
  if (typeParam === 'worker') return <Navigate to="/worker" replace />;

  // فقط أجهزة العمال المقفلة تتوجه تلقائياً لبوابة العمال؛
  // رابط الموقع الرئيسي / والخريطة /map تبقى للعملاء دائماً لمنع تداخل الروابط.
  if (localStorage.getItem('is_worker_device') === 'true') {
    return <Navigate to="/login?type=worker" replace />;
  }

  return <ClientMap />;
};

function App() {
  const [showSplash, setShowSplash] = useState(() => {
    const path = window.location.pathname;
    if (
      path.includes('/worker') ||
      path.includes('/map') ||
      path.startsWith('/qr') ||
      path.startsWith('/b/')
    ) {
      return false;
    }
    if (sessionStorage.getItem('splash_seen') === '1') return false;
    return true;
  });

  const handleSplashComplete = () => {
    sessionStorage.setItem('splash_seen', '1');
    setShowSplash(false);
  };

  useEffect(() => {
    const handleUpdate = (e: Event) => {
      const customEvent = e as CustomEvent<ServiceWorkerRegistration>;
      const reg = customEvent.detail;
      if (reg && reg.waiting) {
        reg.waiting.postMessage({ type: 'SKIP_WAITING' });
      }
      setTimeout(() => {
        window.location.reload();
      }, 1000);
    };
    window.addEventListener('swUpdateAvailable', handleUpdate);
    return () => window.removeEventListener('swUpdateAvailable', handleUpdate);
  }, []);

  // Dynamic PWA Manifest Switching
  useEffect(() => {
    let manifestFile = '/manifest-driver.json';

    const urlParams = new URLSearchParams(window.location.search);
    const typeParam = urlParams.get('type') || urlParams.get('appMode');
    const hostname = window.location.hostname;
    const isWorkerLoggedIn = !!localStorage.getItem('logged_worker_id');

    const path = window.location.pathname;
    if (path.startsWith('/prices') || path.startsWith('/ai-prices')) {
      manifestFile = '/manifest-prices.json';
      document.title = `سلمان الخالدي - أسعار الشركات والذكاء الاصطناعي ${APP_VERSION}`;
    } else if (typeParam === 'worker' || isWorkerLoggedIn || path.startsWith('/worker')) {
      manifestFile = '/manifest-worker.json';
      document.title = `سلمان الخالدي - بوابة العمال ${APP_VERSION}`;
    } else if (typeParam === 'company' || path.startsWith('/company') || hostname.startsWith('b2b.') || hostname.startsWith('company.') || hostname.includes('company') || hostname.includes('b2b')) {
      manifestFile = '/manifest-company.json';
      document.title = `سلمان الخالدي - الشركات B2B ${APP_VERSION}`;
    } else if (typeParam === 'branch' || path.startsWith('/branch') || hostname.startsWith('branch.') || hostname.startsWith('workshop.') || hostname.includes('branch') || hostname.includes('workshop')) {
      manifestFile = '/manifest-branch.json';
      document.title = `سلمان الخالدي - بوابة الفروع ${APP_VERSION}`;
    } else if (typeParam === 'admin' || path.startsWith('/admin') || hostname.startsWith('admin.')) {
      manifestFile = '/manifest-admin.json';
      document.title = `سلمان الخالدي - لوحة الإدارة ${APP_VERSION}`;
    } else {
      document.title = `سلمان الخالدي - خريطة الفروع ${APP_VERSION}`;
    }

    let linkElement = document.querySelector("link[rel='manifest']") as HTMLLinkElement;
    if (linkElement) {
      linkElement.href = manifestFile;
    } else {
      linkElement = document.createElement('link');
      linkElement.rel = 'manifest';
      linkElement.href = manifestFile;
      document.head.appendChild(linkElement);
    }
  }, []);

  const appMode = detectAppMode();

  const renderRoutes = () => {
    switch (appMode) {
      case 'admin':
        return (
          <Routes>
            <Route path="/" element={<Layout />}>
              <Route element={<ProtectedRoute />}>
                <Route index element={<AdminDashboard />} />
                <Route path="admin" element={<Navigate to="/" replace />} />
                <Route path="admin/company-invoices/:companyId" element={<CompanyInvoices />} />
              </Route>
              <Route path="login" element={<Login />} />
              <Route path="prices" element={<PricesPortal />} />
              <Route path="ai-prices" element={<Navigate to="/prices" replace />} />
              <Route path="map" element={<ClientMap />} />
              <Route path="b/:branchRef" element={<ClientMap />} />
              <Route path="qr" element={<QrView />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Routes>
        );

      case 'company':
        return (
          <Routes>
            <Route path="/" element={<Layout />}>
              <Route index element={<CompanyDashboard />} />
              <Route path="login" element={<Login />} />
              <Route path="worker-login" element={<Login />} />
              <Route path="company" element={<Navigate to="/" replace />} />
              <Route path="prices" element={<PricesPortal />} />
              <Route path="ai-prices" element={<Navigate to="/prices" replace />} />
              <Route path="map" element={<ClientMap />} />
              <Route path="b/:branchRef" element={<ClientMap />} />
              <Route path="qr" element={<QrView />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Routes>
        );

      case 'branch':
        return (
          <Routes>
            <Route path="/" element={<Layout />}>
              <Route index element={<BranchPanel />} />
              <Route path="login" element={<Login />} />
              <Route path="worker-login" element={<Login />} />
              <Route path="branch" element={<Navigate to="/" replace />} />
              <Route path="prices" element={<PricesPortal />} />
              <Route path="ai-prices" element={<Navigate to="/prices" replace />} />
              <Route path="map" element={<ClientMap />} />
              <Route path="b/:branchRef" element={<ClientMap />} />
              <Route path="qr" element={<QrView />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Routes>
        );

      case 'public':
      default:
        return (
          <Routes>
            <Route path="/" element={<Layout />}>
              <Route index element={<PublicIndex />} />
              <Route path="login" element={<Login />} />
              <Route path="worker-login" element={<Login />} />
              <Route path="map" element={<ClientMap />} />
              <Route path="b/:branchRef" element={<ClientMap />} />
              <Route path="qr" element={<QrView />} />
              <Route path="prices" element={<PricesPortal />} />
              <Route path="ai-prices" element={<Navigate to="/prices" replace />} />
              <Route path="company" element={<CompanyDashboard />} />
              <Route path="branch" element={<BranchPanel />} />
              <Route path="worker" element={<WorkerDashboard />} />
              <Route element={<ProtectedRoute />}>
                <Route path="admin" element={<AdminDashboard />} />
                <Route path="admin/company-invoices/:companyId" element={<CompanyInvoices />} />
              </Route>
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Routes>
        );
    }
  };

  return (
    <BrowserRouter>
      <Toaster position="top-center" reverseOrder={false} />
      <InstallPWA />

      {showSplash && <Splash onComplete={handleSplashComplete} />}
      {!showSplash && <WhatsNewModal />}
      <Suspense fallback={<RouteLoader />}>
        {renderRoutes()}
      </Suspense>
    </BrowserRouter>
  );
}

export default App;
