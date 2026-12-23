import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { AuthProvider, useAuth } from './lib/auth';
import { SettingsProvider } from './lib/settings';
import { AdminAuditPage } from './pages/AdminAuditPage';
import { AdminBackupsPage } from './pages/AdminBackupsPage';
import { AdminBulkUpdatePage } from './pages/AdminBulkUpdatePage';
import { AdminBulkUpsertPage } from './pages/AdminBulkUpsertPage';
import { AdminDashboardPage } from './pages/AdminDashboardPage';
import { AdminModelsPage } from './pages/AdminModelsPage';
import { AdminPartsPage } from './pages/AdminPartsPage';
import { AdminReviewQueuePage } from './pages/AdminReviewQueuePage';
import { AdminSettingsPage } from './pages/AdminSettingsPage';
import { AdminUsersPage } from './pages/AdminUsersPage';
import { AdminZipImagesPage } from './pages/AdminZipImagesPage';
import { LoginPage } from './pages/LoginPage';
import { ModelDetailPage } from './pages/ModelDetailPage';
import { PartDetailPage } from './pages/PartDetailPage';
import { SearchPage } from './pages/SearchPage';

function RequireAuth({ children, adminOnly = false }: { children: React.ReactNode; adminOnly?: boolean }) {
  const { user, loading, isAdmin } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 text-sm text-muted">
        جاري التحميل...
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  if (adminOnly && !isAdmin) return <Navigate to="/" replace />;
  return <Layout>{children}</Layout>;
}

export function App() {
  return (
    <AuthProvider>
      <SettingsProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/" element={<RequireAuth><SearchPage /></RequireAuth>} />
            <Route path="/models/:id" element={<RequireAuth><ModelDetailPage /></RequireAuth>} />
            <Route path="/parts/:code" element={<RequireAuth><PartDetailPage /></RequireAuth>} />
            <Route path="/admin" element={<RequireAuth adminOnly><AdminDashboardPage /></RequireAuth>} />
            <Route path="/admin/parts" element={<RequireAuth adminOnly><AdminPartsPage /></RequireAuth>} />
            <Route path="/admin/models" element={<RequireAuth adminOnly><AdminModelsPage /></RequireAuth>} />
            <Route path="/admin/bulk-upsert" element={<RequireAuth adminOnly><AdminBulkUpsertPage /></RequireAuth>} />
            <Route path="/admin/bulk-update" element={<RequireAuth adminOnly><AdminBulkUpdatePage /></RequireAuth>} />
            <Route path="/admin/zip-images" element={<RequireAuth adminOnly><AdminZipImagesPage /></RequireAuth>} />
            <Route path="/admin/review" element={<RequireAuth adminOnly><AdminReviewQueuePage /></RequireAuth>} />
            <Route path="/admin/users" element={<RequireAuth adminOnly><AdminUsersPage /></RequireAuth>} />
            <Route path="/admin/audit" element={<RequireAuth adminOnly><AdminAuditPage /></RequireAuth>} />
            <Route path="/admin/backups" element={<RequireAuth adminOnly><AdminBackupsPage /></RequireAuth>} />
            <Route path="/admin/settings" element={<RequireAuth adminOnly><AdminSettingsPage /></RequireAuth>} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </SettingsProvider>
    </AuthProvider>
  );
}
