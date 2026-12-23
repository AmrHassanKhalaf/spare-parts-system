import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  ChevronDown,
  Database,
  FileSpreadsheet,
  FolderArchive,
  History,
  LayoutDashboard,
  LogOut,
  LucideIcon,
  Menu,
  MessageCircle,
  Search,
  Settings2,
  ShieldAlert,
  Sliders,
  SlidersHorizontal,
  Users,
  WifiOff,
  Wrench,
  X,
} from 'lucide-react';
import { isLocalMode } from '../lib/api';
import { useAuth } from '../lib/auth';
import { buildWhatsAppUrl, useAppSettings } from '../lib/settings';
import { t } from '../i18n';

interface NavLinkItem {
  to: string;
  label: string;
  icon: LucideIcon;
}

const DATA_ITEMS: NavLinkItem[] = [
  { to: '/admin/parts', label: t.nav.parts, icon: Wrench },
  { to: '/admin/models', label: t.nav.models, icon: Settings2 },
  { to: '/admin/bulk-upsert', label: t.nav.bulkUpsert, icon: FileSpreadsheet },
  { to: '/admin/bulk-update', label: t.nav.bulkUpdate, icon: SlidersHorizontal },
  { to: '/admin/zip-images', label: t.nav.zipImages, icon: FolderArchive },
];

const SYSTEM_ITEMS: NavLinkItem[] = [
  { to: '/admin/review', label: t.nav.reviewQueue, icon: ShieldAlert },
  { to: '/admin/users', label: t.nav.users, icon: Users },
  { to: '/admin/audit', label: t.nav.audit, icon: History },
  { to: '/admin/backups', label: t.nav.backups, icon: Database },
  { to: '/admin/settings', label: t.nav.settings, icon: Sliders },
];

export function Layout({ children }: { children: React.ReactNode }) {
  const { user, isAdmin, logout } = useAuth();
  const { settings, supportContext } = useAppSettings();
  const waUrl = buildWhatsAppUrl(settings.support_whatsapp, supportContext);
  const location = useLocation();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const [openDropdown, setOpenDropdown] = useState<'data' | 'system' | null>(null);
  const [online, setOnline] = useState(() => navigator.onLine);
  const navRef = useRef<HTMLElement>(null);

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
    setOpenDropdown(null);
  }, [location.pathname]);

  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (navRef.current && !navRef.current.contains(e.target as Node)) {
        setOpenDropdown(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenDropdown(null);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const isSearchActive =
    location.pathname === '/' ||
    location.pathname.startsWith('/models/') ||
    location.pathname.startsWith('/parts/');
  const isDashboardActive = location.pathname === '/admin';
  const isDataActive = DATA_ITEMS.some((i) => location.pathname.startsWith(i.to));
  const isSystemActive = SYSTEM_ITEMS.some((i) => location.pathname.startsWith(i.to));

  const activeSubItems = isAdmin
    ? isDataActive
      ? DATA_ITEMS
      : isSystemActive
        ? SYSTEM_ITEMS
        : null
    : null;

  return (
    <div className="min-h-screen flex flex-col">
      {!online && (
        <div
          className="no-print flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium"
          style={{
            backgroundColor: 'var(--status-danger-bg)',
            color: 'var(--status-danger)',
            borderBottom: '1px solid var(--status-danger)',
          }}
        >
          <WifiOff size={16} strokeWidth={1.75} />
          <span>{t.offlineBanner}</span>
        </div>
      )}

      <header className="no-print sticky top-0 z-30 app-surface-flat brand-top-bar">
        <div
          className="max-w-[1440px] mx-auto px-4 flex items-center justify-between gap-4"
          style={{ minHeight: 'var(--nav-height)' }}
        >
          <div className="flex items-center gap-5 min-w-0">
            <button
              type="button"
              onClick={() => setMenuOpen((o) => !o)}
              className="btn-base btn-ghost lg:hidden"
              style={{ padding: '0 8px' }}
              aria-label="القائمة"
            >
              {menuOpen ? <X size={20} strokeWidth={1.75} /> : <Menu size={20} strokeWidth={1.75} />}
            </button>

            <Link
              to="/"
              className="flex items-center gap-2 font-bold text-base shrink-0"
              style={{ color: 'var(--text-primary)' }}
            >
              <Wrench size={18} strokeWidth={1.75} style={{ color: 'var(--accent-primary)' }} />
              <span>نظام قطع الغيار</span>
              <span className="badge badge-accent hidden sm:inline-flex">فرع المنيا</span>
            </Link>

            {isLocalMode && (
              <span className="badge badge-warning hidden sm:inline-flex">{t.localModeBadge}</span>
            )}

            <nav ref={navRef} className="hidden lg:flex items-center gap-1">
              <Link
                to="/"
                className={`nav-tab ${isSearchActive ? 'nav-tab-active' : ''}`}
              >
                <Search size={16} strokeWidth={1.75} />
                <span>{t.nav.search}</span>
              </Link>

              {isAdmin && (
                <>
                  <Link
                    to="/admin"
                    className={`nav-tab ${isDashboardActive ? 'nav-tab-active' : ''}`}
                  >
                    <LayoutDashboard size={16} strokeWidth={1.75} />
                    <span>{t.nav.dashboard}</span>
                  </Link>

                  <div className="relative">
                    <button
                      type="button"
                      className={`nav-tab ${isDataActive ? 'nav-tab-active' : ''}`}
                      aria-expanded={openDropdown === 'data'}
                      onClick={() => setOpenDropdown((d) => (d === 'data' ? null : 'data'))}
                    >
                      <FileSpreadsheet size={16} strokeWidth={1.75} />
                      <span>إدارة البيانات</span>
                      <ChevronDown
                        size={14}
                        strokeWidth={1.75}
                        style={{
                          transform: openDropdown === 'data' ? 'rotate(180deg)' : 'none',
                          transition: 'transform 120ms ease',
                        }}
                      />
                    </button>
                    {openDropdown === 'data' && (
                      <div className="nav-dropdown" role="menu">
                        {DATA_ITEMS.map((item) => {
                          const Icon = item.icon;
                          const active = location.pathname.startsWith(item.to);
                          return (
                            <Link
                              key={item.to}
                              to={item.to}
                              role="menuitem"
                              className={`nav-dropdown-item ${active ? 'nav-dropdown-item-active' : ''}`}
                            >
                              <Icon size={16} strokeWidth={1.75} />
                              <span>{item.label}</span>
                            </Link>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div className="relative">
                    <button
                      type="button"
                      className={`nav-tab ${isSystemActive ? 'nav-tab-active' : ''}`}
                      aria-expanded={openDropdown === 'system'}
                      onClick={() => setOpenDropdown((d) => (d === 'system' ? null : 'system'))}
                    >
                      <Users size={16} strokeWidth={1.75} />
                      <span>النظام والأمان</span>
                      <ChevronDown
                        size={14}
                        strokeWidth={1.75}
                        style={{
                          transform: openDropdown === 'system' ? 'rotate(180deg)' : 'none',
                          transition: 'transform 120ms ease',
                        }}
                      />
                    </button>
                    {openDropdown === 'system' && (
                      <div className="nav-dropdown" role="menu">
                        {SYSTEM_ITEMS.map((item) => {
                          const Icon = item.icon;
                          const active = location.pathname.startsWith(item.to);
                          return (
                            <Link
                              key={item.to}
                              to={item.to}
                              role="menuitem"
                              className={`nav-dropdown-item ${active ? 'nav-dropdown-item-active' : ''}`}
                            >
                              <Icon size={16} strokeWidth={1.75} />
                              <span>{item.label}</span>
                            </Link>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </>
              )}
            </nav>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <a
              href={waUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="whatsapp-btn hidden xl:inline-flex"
              style={{ minHeight: '36px', padding: '0 10px', fontSize: 'var(--text-xs)' }}
              title="دعم واتساب مباشر"
            >
              <MessageCircle size={15} strokeWidth={1.75} />
              <span className="code-ltr font-bold">{settings.support_whatsapp || '01005502597'}</span>
            </a>
            <div
              className="hidden sm:flex items-center gap-2 pl-3 text-xs"
              style={{ borderLeft: '1px solid var(--border-subtle)', color: 'var(--text-secondary)' }}
            >
              <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                {user?.full_name}
              </span>
              <span className={isAdmin ? 'badge badge-accent' : 'badge'}>
                {isAdmin ? 'أدمن' : 'فني'}
              </span>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              className="btn-base btn-secondary"
              style={{ minHeight: '38px', padding: '0 12px' }}
            >
              <LogOut size={15} strokeWidth={1.75} style={{ transform: 'scaleX(-1)' }} />
              <span className="hidden sm:inline">{t.nav.logout}</span>
            </button>
          </div>
        </div>

        {/* Clean mobile drawer grouped into logical sections */}
        {menuOpen && (
          <nav
            className="lg:hidden px-4 pb-4 pt-3 space-y-4"
            style={{ backgroundColor: 'var(--bg-surface)', borderTop: '1px solid var(--border-subtle)' }}
          >
            <div className="grid grid-cols-2 gap-2">
              <Link
                to="/"
                className={`btn-base justify-start ${isSearchActive ? 'btn-primary' : 'btn-secondary'}`}
              >
                <Search size={16} strokeWidth={1.75} />
                <span>{t.nav.search}</span>
              </Link>
              {isAdmin && (
                <Link
                  to="/admin"
                  className={`btn-base justify-start ${isDashboardActive ? 'btn-primary' : 'btn-secondary'}`}
                >
                  <LayoutDashboard size={16} strokeWidth={1.75} />
                  <span>{t.nav.dashboard}</span>
                </Link>
              )}
            </div>

            {isAdmin && (
              <>
                <div className="space-y-2">
                  <div className="text-xs font-semibold px-1" style={{ color: 'var(--text-secondary)' }}>
                    إدارة البيانات
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {DATA_ITEMS.map((item) => {
                      const Icon = item.icon;
                      const active = location.pathname.startsWith(item.to);
                      return (
                        <Link
                          key={item.to}
                          to={item.to}
                          className={`btn-base justify-start ${active ? 'btn-primary' : 'btn-secondary'}`}
                        >
                          <Icon size={16} strokeWidth={1.75} />
                          <span>{item.label}</span>
                        </Link>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="text-xs font-semibold px-1" style={{ color: 'var(--text-secondary)' }}>
                    النظام والأمان
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {SYSTEM_ITEMS.map((item) => {
                      const Icon = item.icon;
                      const active = location.pathname.startsWith(item.to);
                      return (
                        <Link
                          key={item.to}
                          to={item.to}
                          className={`btn-base justify-start ${active ? 'btn-primary' : 'btn-secondary'}`}
                        >
                          <Icon size={16} strokeWidth={1.75} />
                          <span>{item.label}</span>
                        </Link>
                      );
                    })}
                  </div>
                </div>
              </>
            )}
          </nav>
        )}
      </header>

      {/* Secondary sub-navigation bar for quick 1-click switching inside admin groups */}
      {activeSubItems && (
        <div className="no-print subnav-bar overflow-x-auto">
          <div className="max-w-[1440px] mx-auto px-4 flex items-center gap-1">
            {activeSubItems.map((item) => {
              const Icon = item.icon;
              const active = location.pathname.startsWith(item.to);
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  className={`subnav-link ${active ? 'subnav-link-active' : ''}`}
                >
                  <Icon size={14} strokeWidth={1.75} />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </div>
        </div>
      )}

      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 py-5">
        {children}
      </main>

      <footer
        className="no-print mt-auto"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderTop: '1px solid var(--border-default)',
        }}
      >
        <div className="max-w-[1440px] mx-auto px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs">
          <div className="space-y-0.5">
            <div className="font-bold code-ltr" style={{ color: 'var(--text-primary)' }}>
              {settings.branch_title_en}
            </div>
            <div style={{ color: 'var(--text-secondary)' }}>
              {settings.branch_title_ar}
              {settings.admin_lead_name ? ` — Lead: ${settings.admin_lead_name}` : ''}
              {settings.supervisor_name ? ` | Supervision: ${settings.supervisor_name}` : ''}
            </div>
          </div>

          <a
            href={waUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="whatsapp-btn self-start sm:self-auto"
            style={{ minHeight: '36px', fontSize: 'var(--text-xs)' }}
          >
            <MessageCircle size={15} strokeWidth={1.75} />
            <span>دعم واتساب:</span>
            <span className="code-ltr font-bold">{settings.support_whatsapp || '01005502597'}</span>
          </a>
        </div>
      </footer>
    </div>
  );
}
