import React from 'react';
import { Link } from 'react-router-dom';
import { MessageCircle, ShieldCheck, UserCheck } from 'lucide-react';
import { buildWhatsAppUrl, useAppSettings } from '../lib/settings';
import { useAuth } from '../lib/auth';

export function OperationsStrip({ compact = false }: { compact?: boolean }) {
  const { settings, supportContext } = useAppSettings();
  const { isAdmin } = useAuth();
  const waUrl = buildWhatsAppUrl(settings.support_whatsapp, supportContext);

  const hasSupervisor = Boolean(settings.supervisor_name && settings.supervisor_name.trim());

  return (
    <section
      className={`app-surface ${compact ? 'px-4 py-3' : 'p-4'}`}
      aria-label="فريق الإدارة والتشغيل والدعم"
    >
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
          <div className="flex items-center gap-2">
            <ShieldCheck size={17} strokeWidth={1.75} style={{ color: 'var(--accent-primary)' }} />
            <div className="flex flex-wrap items-center gap-x-1.5">
              <span className="text-xs font-semibold code-ltr" style={{ color: 'var(--text-secondary)' }}>
                Administration &amp; System Lead:
              </span>
              <span className="font-bold code-ltr" style={{ color: 'var(--text-primary)' }}>
                {settings.admin_lead_name || 'Tarek Hassan Khalaf'}
              </span>
            </div>
          </div>

          {(hasSupervisor || isAdmin) && (
            <div className="flex items-center gap-2">
              <UserCheck size={17} strokeWidth={1.75} style={{ color: 'var(--accent-primary)' }} />
              <div className="flex flex-wrap items-center gap-x-1.5">
                <span className="text-xs font-semibold code-ltr" style={{ color: 'var(--text-secondary)' }}>
                  Supervision:
                </span>
                {hasSupervisor ? (
                  <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                    {settings.supervisor_name}
                  </span>
                ) : (
                  <Link
                    to="/admin/settings"
                    className="text-xs underline"
                    style={{ color: 'var(--accent-primary)' }}
                  >
                    إضافة اسم السوبرفايزر من الإعدادات
                  </Link>
                )}
              </div>
            </div>
          )}
        </div>

        <a
          href={waUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="whatsapp-btn self-start md:self-auto"
          style={{ minHeight: compact ? '38px' : '44px' }}
        >
          <MessageCircle size={17} strokeWidth={1.75} />
          <span>Support / WhatsApp:</span>
          <span className="code-ltr font-bold">{settings.support_whatsapp || '01005502597'}</span>
        </a>
      </div>
    </section>
  );
}

export function TeamBannerCard() {
  const { settings } = useAppSettings();

  if (!settings.show_team_banner || !settings.team_banner_url) {
    return null;
  }

  return (
    <section className="app-surface overflow-hidden">
      <div
        className="w-full overflow-hidden flex items-center justify-center"
        style={{ backgroundColor: 'var(--bg-canvas)', maxHeight: '320px' }}
      >
        <img
          src={settings.team_banner_url}
          alt={settings.team_banner_caption || 'فريق الإدارة والتشغيل والمخزن — فرع المنيا'}
          className="w-full h-full object-cover"
          style={{ maxHeight: '320px' }}
        />
      </div>
      {settings.team_banner_caption && (
        <div
          className="px-4 py-2.5 text-xs font-medium text-center"
          style={{
            color: 'var(--text-secondary)',
            borderTop: '1px solid var(--border-subtle)',
            backgroundColor: 'var(--bg-surface)',
          }}
        >
          {settings.team_banner_caption}
        </div>
      )}
    </section>
  );
}
