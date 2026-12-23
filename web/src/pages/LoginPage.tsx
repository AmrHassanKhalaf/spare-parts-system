import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, LogIn, MessageCircle, Wrench } from 'lucide-react';
import { OperationsStrip, TeamBannerCard } from '../components/OperationsBanner';
import { isLocalMode } from '../lib/api';
import { useAuth } from '../lib/auth';
import { buildWhatsAppUrl, useAppSettings } from '../lib/settings';
import { t } from '../i18n';

export function LoginPage() {
  const { login } = useAuth();
  const { settings } = useAppSettings();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await login(email.trim(), password);
      navigate('/', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تسجيل الدخول');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col" style={{ backgroundColor: 'var(--bg-canvas)' }}>
      <header className="app-surface-flat brand-top-bar px-4 flex items-center" style={{ minHeight: 'var(--nav-height)' }}>
        <div className="max-w-[1160px] w-full mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 font-bold text-base min-w-0">
            <Wrench size={18} strokeWidth={1.75} style={{ color: 'var(--accent-primary)' }} className="shrink-0" />
            <span className="truncate">{settings.branch_title_ar}</span>
          </div>
          <a
            href={buildWhatsAppUrl(settings.support_whatsapp)}
            target="_blank"
            rel="noopener noreferrer"
            className="whatsapp-btn shrink-0"
            style={{ minHeight: '36px', fontSize: 'var(--text-xs)' }}
          >
            <MessageCircle size={15} strokeWidth={1.75} />
            <span className="code-ltr font-bold">{settings.support_whatsapp || '01005502597'}</span>
          </a>
        </div>
      </header>

      <main className="flex-1 max-w-[1160px] w-full mx-auto px-4 py-8 flex flex-col gap-5 justify-center">
        {/* Branch Identity Heading */}
        <section className="text-center space-y-1.5">
          <h1
            className="font-bold code-ltr"
            style={{
              fontSize: 'var(--text-2xl)',
              lineHeight: 'var(--lh-2xl)',
              color: 'var(--text-primary)',
            }}
          >
            {settings.branch_title_en}
          </h1>
          <p className="font-semibold" style={{ fontSize: 'var(--text-lg)', color: 'var(--accent-primary)' }}>
            {settings.branch_title_ar}
          </p>
        </section>

        {/* Optional Team Banner (Office / Admin / Supervision / Reception / Warehouse) */}
        <TeamBannerCard />

        {/* Login Form */}
        <div className="app-surface w-full max-w-md mx-auto p-6 sm:p-8">
          <h2 className="font-bold mb-5" style={{ fontSize: 'var(--text-xl)', lineHeight: 'var(--lh-xl)' }}>
            {t.auth.title}
          </h2>

          {error && (
            <div
              className="mb-4 p-3 flex items-start gap-2 text-sm"
              style={{
                backgroundColor: 'var(--status-danger-bg)',
                color: 'var(--status-danger)',
                border: '1px solid var(--status-danger)',
                borderRadius: 'var(--radius-sm)',
              }}
            >
              <AlertCircle size={18} strokeWidth={1.75} className="shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="login-email" className="block text-sm font-semibold mb-1.5">
                {t.auth.email}
              </label>
              <input
                id="login-email"
                type="email"
                className="field-input code-ltr"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoComplete="username"
                placeholder="name@company.com"
              />
            </div>

            <div>
              <label htmlFor="login-password" className="block text-sm font-semibold mb-1.5">
                {t.auth.password}
              </label>
              <input
                id="login-password"
                type="password"
                className="field-input code-ltr"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                autoComplete="current-password"
              />
            </div>

            <button type="submit" className="btn-base btn-primary w-full" disabled={submitting}>
              <LogIn size={18} strokeWidth={1.75} style={{ transform: 'scaleX(-1)' }} />
              <span>{submitting ? t.auth.submitting : t.auth.submit}</span>
            </button>
          </form>

          {isLocalMode && (
            <div
              className="mt-6 pt-4 text-xs space-y-1.5"
              style={{ borderTop: '1px solid var(--border-subtle)', color: 'var(--text-secondary)' }}
            >
              <div className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                {t.auth.localAccountsHint}:
              </div>
              <div className="flex items-center justify-between gap-2">
                <span>أدمن (كامل):</span>
                <button
                  type="button"
                  className="code-ltr underline cursor-pointer"
                  style={{ color: 'var(--accent-primary)' }}
                  onClick={() => { setEmail('admin@local.test'); setPassword('Admin@123'); }}
                >
                  admin@local.test
                </button>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span>فني (بالأسعار):</span>
                <button
                  type="button"
                  className="code-ltr underline cursor-pointer"
                  style={{ color: 'var(--accent-primary)' }}
                  onClick={() => { setEmail('tech@local.test'); setPassword('Tech@123'); }}
                >
                  tech@local.test
                </button>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span>فني (بدون أسعار):</span>
                <button
                  type="button"
                  className="code-ltr underline cursor-pointer"
                  style={{ color: 'var(--accent-primary)' }}
                  onClick={() => { setEmail('tech-noprice@local.test'); setPassword('Tech@123'); }}
                >
                  tech-noprice@local.test
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Operations & Support Strip */}
        <OperationsStrip />
      </main>
    </div>
  );
}
