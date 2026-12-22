import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, LogIn, Wrench } from 'lucide-react';
import { isLocalMode } from '../lib/api';
import { useAuth } from '../lib/auth';
import { t } from '../i18n';

export function LoginPage() {
  const { login } = useAuth();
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
      <header className="app-surface-flat px-4 flex items-center" style={{ minHeight: 'var(--nav-height)' }}>
        <div className="max-w-[1440px] w-full mx-auto flex items-center gap-2 font-bold text-base">
          <Wrench size={18} strokeWidth={1.75} style={{ color: 'var(--accent-primary)' }} />
          <span>{t.appFullTitle}</span>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-4">
        <div className="app-surface w-full max-w-md p-6 sm:p-8">
          <h1 className="font-bold mb-6" style={{ fontSize: 'var(--text-xl)', lineHeight: 'var(--lh-xl)' }}>
            {t.auth.title}
          </h1>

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
      </main>
    </div>
  );
}
