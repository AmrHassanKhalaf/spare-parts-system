import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowRight, ArrowLeftRight, Edit3, ImageOff, MessageCircle } from 'lucide-react';
import { PartFormModal } from '../components/PartFormModal';
import { api, PartDetailResponse } from '../lib/api';
import { useAuth } from '../lib/auth';
import { buildWhatsAppUrl, useAppSettings } from '../lib/settings';
import { formatMoney, statusBadgeClass, statusLabel } from '../lib/format';
import { t } from '../i18n';

export function PartDetailPage() {
  const { code } = useParams();
  const { isAdmin, canViewPrices } = useAuth();
  const { settings, setSupportContext } = useAppSettings();
  const [data, setData] = useState<PartDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);

  const load = () => {
    if (!code) return;
    setLoading(true);
    setError('');
    api
      .getPartDetail(code)
      .then((res) => {
        setData(res);
        setSupportContext({
          type: 'part',
          code: res.part.part_code,
          label: res.part.name_ar || res.part.name_en,
        });
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'تعذر تحميل القطعة'))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
    return () => setSupportContext(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="skeleton" style={{ height: '140px' }} />
        <div className="skeleton" style={{ height: '240px' }} />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="app-surface p-6 text-center space-y-3">
        <div style={{ color: 'var(--status-danger)' }}>{error || 'القطعة غير موجودة'}</div>
        <Link to="/" className="btn-base btn-secondary">{t.common.back}</Link>
      </div>
    );
  }

  const { part, substitutes, models } = data;
  const imgUrl = api.getMediaUrl(part.image_path || part.thumb_path);

  return (
    <div className="space-y-4">
      <div className="app-surface p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2 flex-1 min-w-[240px]">
            <div className="flex items-center gap-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
              <Link to="/" className="flex items-center gap-1 hover:underline">
                <ArrowRight size={14} strokeWidth={1.75} />
                <span>{t.nav.search}</span>
              </Link>
              <span>/</span>
              <span className="code-ltr">{part.part_code}</span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-bold code-ltr" style={{ fontSize: 'var(--text-xl)', lineHeight: 'var(--lh-xl)' }}>
                {part.part_code}
              </h1>
              <span className={statusBadgeClass(part.status)}>{statusLabel(part.status)}</span>
            </div>

            <div className="text-lg font-semibold">{part.name_ar || 'بدون وصف عربي'}</div>
            <div className="text-sm code-ltr text-muted">{part.name_en || '—'}</div>
            {part.drawing_no && (
              <div className="text-xs text-muted">
                {t.common.drawingNo}: <span className="code-ltr">{part.drawing_no}</span>
              </div>
            )}
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-start gap-4">
            {canViewPrices && (
              <div
                className="p-4 space-y-1.5 text-sm min-w-[220px]"
                style={{ backgroundColor: 'var(--bg-canvas)', border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-md)' }}
              >
                <div className="flex justify-between gap-4">
                  <span className="text-muted">{t.common.priceBefore}:</span>
                  <span className="num-tabular font-semibold">{formatMoney(part.price_before_tax)}</span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-muted">{t.common.taxAmount} ({part.tax_rate_pct ?? 14}%):</span>
                  <span className="num-tabular">{formatMoney(part.tax_amount)}</span>
                </div>
                <div className="flex justify-between gap-4 pt-2" style={{ borderTop: '1px solid var(--border-default)' }}>
                  <span className="font-bold">{t.common.priceAfter}:</span>
                  <span className="num-tabular font-bold" style={{ color: 'var(--accent-primary)' }}>
                    {formatMoney(part.price_after_tax)}
                  </span>
                </div>
              </div>
            )}

            <div
              className="flex items-center justify-center overflow-hidden shrink-0"
              style={{ width: '120px', height: '120px', border: '1px solid var(--border-default)', borderRadius: 'var(--radius-md)', backgroundColor: 'var(--bg-canvas)' }}
            >
              {imgUrl ? (
                <img src={imgUrl} alt={part.name_ar || part.part_code} className="w-full h-full object-contain" />
              ) : (
                <ImageOff size={28} strokeWidth={1.5} style={{ color: 'var(--text-secondary)' }} />
              )}
            </div>
          </div>
        </div>

        <div className="mt-4 pt-3 flex flex-wrap items-center justify-end gap-2" style={{ borderTop: '1px solid var(--border-subtle)' }}>
          <a
            href={buildWhatsAppUrl(settings.support_whatsapp, {
              type: 'part',
              code: part.part_code,
              label: part.name_ar || part.name_en,
            })}
            target="_blank"
            rel="noopener noreferrer"
            className="whatsapp-btn"
          >
            <MessageCircle size={16} strokeWidth={1.75} />
            <span>استفسار واتساب</span>
          </a>
          {isAdmin && (
            <button type="button" className="btn-base btn-primary" onClick={() => setEditing(true)}>
              <Edit3 size={16} strokeWidth={1.75} />
              <span>تعديل القطعة</span>
            </button>
          )}
        </div>
      </div>

      {substitutes.length > 0 && (
        <section
          className="p-4 space-y-3"
          style={{
            backgroundColor: 'var(--accent-surface)',
            border: '1px solid var(--accent-primary)',
            borderRadius: 'var(--radius-lg)',
          }}
        >
          <div className="flex items-center gap-2 font-bold text-sm" style={{ color: 'var(--accent-primary)' }}>
            <ArrowLeftRight size={17} strokeWidth={1.75} />
            <span>تنبيه بدائل: هذا الكود متوافق وله البدائل التالية ({substitutes.length}):</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {substitutes.map((s) => (
              <Link
                key={s.part_code}
                to={`/parts/${encodeURIComponent(s.part_code)}`}
                className="app-surface p-3 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="code-ltr font-bold text-sm" style={{ color: 'var(--accent-primary)' }}>
                    {s.part_code}
                  </div>
                  <div className="text-xs truncate">{s.name_ar || s.name_en || '—'}</div>
                </div>
                {canViewPrices && (
                  <span className="num-tabular text-xs font-semibold shrink-0">{formatMoney(s.price_after_tax)}</span>
                )}
              </Link>
            ))}
          </div>
        </section>
      )}

      <section className="app-surface overflow-hidden">
        <div className="px-4 py-3" style={{ borderBottom: '1px solid var(--border-subtle)' }}>
          <h2 className="text-sm font-bold">الموديلات التي تركب عليها القطعة ({models.length})</h2>
        </div>
        {models.length === 0 ? (
          <div className="p-6 text-sm text-muted text-center">
            لا توجد موديلات مرتبطة مباشرة بهذه القطعة حالياً.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th>{t.common.model}</th>
                  <th>{t.common.brand}</th>
                  <th>{t.common.productType}</th>
                  <th>{t.common.exId}</th>
                  <th>{t.common.qty}</th>
                  <th>نوع الربط</th>
                </tr>
              </thead>
              <tbody>
                {models.map((m) => (
                  <tr key={`${m.model_id}-${m.link_type}`}>
                    <td>
                      <Link
                        to={`/models/${m.model_id}`}
                        className="code-ltr font-semibold underline"
                        style={{ color: 'var(--accent-primary)' }}
                      >
                        {m.model_name}
                      </Link>
                    </td>
                    <td>{m.brand}</td>
                    <td>{m.product_type}</td>
                    <td className="code-ltr">{m.ex_id || '—'}</td>
                    <td className="num-tabular">{m.qty}</td>
                    <td>
                      {m.link_type === 'direct' ? (
                        <span className="badge badge-success">{t.common.direct}</span>
                      ) : (
                        <span className="badge badge-accent">
                          {t.common.viaSubstitute} <span className="code-ltr">{m.via_code}</span>
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {editing && (
        <PartFormModal
          initial={part}
          onClose={() => setEditing(false)}
          onSaved={load}
        />
      )}
    </div>
  );
}
