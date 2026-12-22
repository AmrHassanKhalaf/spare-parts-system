import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Database,
  FileSpreadsheet,
  FolderArchive,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  Search,
  Settings2,
  ShieldAlert,
  SlidersHorizontal,
  Users,
  WifiOff,
  Wrench,
  X,
} from 'lucide-react';
import { isLocalMode } from '../lib/api';
import { useAuth } from '../lib/auth';
import { t } from '../i18n';

export function Layout({ children }: { children: React.ReactNode }) {
  const { user, isAdmin, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const [online, setOnline] = useState(() => navigator.onLine);

  useEffect(() => {
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname]);

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const navItems = [
    { to: '/', label: t.nav.search, icon: Search, adminOnly: false },
    { to: '/admin', label: t.nav.dashboard, icon: LayoutDashboard, adminOnly: true },
    { to: '/admin/parts', label: t.nav.parts, icon: Wrench, adminOnly: true },
    { to: '/admin/models', label: t.nav.models, icon: Settings2, adminOnly: true },
    { to: '/admin/bulk-upsert', label: t.nav.bulkUpsert, icon: FileSpreadsheet, adminOnly: true },
    { to: '/admin/bulk-update', label: t.nav.bulkUpdate, icon: SlidersHorizontal, adminOnly: true },
    { to: '/admin/zip-images', label: t.nav.zipImages, icon: FolderArchive, adminOnly: true },
    { to: '/admin/review', label: t.nav.reviewQueue, icon: ShieldAlert, adminOnly: true },
    { to: '/admin/users', label: t.nav.users, icon: Users, adminOnly: true },
    { to: '/admin/audit', label: t.nav.audit, icon: History, adminOnly: true },
    { to: '/admin/backups', label: t.nav.backups, icon: Database, adminOnly: true },
  ].filter((item) => !item.adminOnly || isAdmin);

  const isActive = (to: string) => (to === '/' || to === '/admin' ? location.pathname === to : location.pathname.startsWith(to));

  return (
    <div className="min-h-screen flex flex-col">
      {!online && (
        <div
          className="no-print flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium"
          style={{ backgroundColor: 'var(--status-danger-bg)', color: 'var(--status-danger)', borderBottom: '1px solid var(--status-danger)' }}
        >
          <WifiOff size={16} strokeWidth={1.75} />
          <span>{t.offlineBanner}</span>
        </div>
      )}

      <header
        className="no-print sticky top-0 z-30 app-surface-flat"
        style={{ minHeight: 'var(--nav-height)' }}
      >
        <div className="max-w-[1440px] mx-auto px-4 flex items-center justify-between gap-3" style={{ minHeight: 'var(--nav-height)' }}>
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMenuOpen((o) => !o)}
              className="btn-base btn-ghost lg:hidden"
              style={{ padding: '0 10px' }}
              aria-label="القائمة"
            >
              {menuOpen ? <X size={20} strokeWidth={1.75} /> : <Menu size={20} strokeWidth={1.75} />}
            </button>

            <Link to="/" className="flex items-center gap-2 font-bold text-base shrink-0" style={{ color: 'var(--text-primary)' }}>
              <Wrench size={18} strokeWidth={1.75} style={{ color: 'var(--accent-primary)' }} />
              <span>{t.appTitle}</span>
            </Link>

            {isLocalMode && (
              <span className="badge badge-warning hidden sm:inline-flex">{t.localModeBadge}</span>
            )}

            <nav className="hidden lg:flex items-center gap-1 overflow-x-auto">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = isActive(item.to);
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    className="btn-base btn-ghost"
                    style={{
                      minHeight: '38px',
                      padding: '0 10px',
                      fontSize: 'var(--text-xs)',
                      color: active ? 'var(--accent-primary)' : 'var(--text-secondary)',
                      backgroundColor: active ? 'var(--accent-surface)' : 'transparent',
                    }}
                  >
                    <Icon size={15} strokeWidth={1.75} />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden sm:inline text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
              {user?.full_name}
              {user?.role === 'admin' ? ' (أدمن)' : ' (فني)'}
            </span>
            <button type="button" onClick={handleLogout} className="btn-base btn-secondary" style={{ minHeight: '38px', padding: '0 12px' }}>
              <LogOut size={16} strokeWidth={1.75} style={{ transform: 'scaleX(-1)' }} />
              <span className="hidden sm:inline">{t.nav.logout}</span>
            </button>
          </div>
        </div>

        {menuOpen && (
          <nav
            className="lg:hidden px-4 pb-3 pt-2 grid grid-cols-2 sm:grid-cols-3 gap-2"
            style={{ backgroundColor: 'var(--bg-surface)', borderTop: '1px solid var(--border-subtle)' }}
          >
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = isActive(item.to);
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  className="btn-base btn-secondary justify-start"
                  style={{
                    color: active ? 'var(--accent-primary)' : 'var(--text-primary)',
                    backgroundColor: active ? 'var(--accent-surface)' : 'var(--bg-surface)',
                    borderColor: active ? 'var(--accent-primary)' : 'var(--border-default)',
                  }}
                >
                  <Icon size={16} strokeWidth={1.75} />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>
        )}
      </header>

      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 py-5">
        {children}
      </main>
    </div>
  );
}
