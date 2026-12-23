import React, { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowRight, Download, MessageCircle, Printer, Search, X } from 'lucide-react';
import { DrawingViewer } from '../components/DrawingViewer';
import { api, ModelDetailResponse } from '../lib/api';
import { useAuth } from '../lib/auth';
import { buildWhatsAppUrl, useAppSettings } from '../lib/settings';
import { exportRowsToExcel } from '../lib/excel';
import { formatMoney, formatNumber } from '../lib/format';
import { t } from '../i18n';

export function ModelDetailPage() {
  const { id } = useParams();
  const { canViewPrices, canExport } = useAuth();
  const { settings, setSupportContext } = useAppSettings();
  const [data, setData] = useState<ModelDetailResponse | null>(null);
  const [filterText, setFilterText] = useState('');
  const [mobileTab, setMobileTab] = useState<'parts' | 'drawing'>('parts');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    api
      .getModelDetail(Number(id))
      .then((res) => {
        if (active) {
          setData(res);
          setSupportContext({ type: 'model', code: res.model.model_name });
        }
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'تعذر تحميل بيانات الموديل');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      setSupportContext(null);
    };
  }, [id, setSupportContext]);

  const filteredParts = useMemo(() => {
    if (!data) return [];
    const q = filterText.trim().toLowerCase();
    if (!q) return data.parts;
    return data.parts.filter(
      (p) =>
        p.part_code.toLowerCase().includes(q) ||
        p.name_ar.toLowerCase().includes(q) ||
        p.name_en.toLowerCase().includes(q) ||
        (p.ex_id || '').toLowerCase().includes(q),
    );
  }, [data, filterText]);

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="skeleton" style={{ height: '84px' }} />
        <div className="skeleton" style={{ height: '420px' }} />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="app-surface p-6 text-center space-y-3">
        <div style={{ color: 'var(--status-danger)' }}>{error || 'الموديل غير موجود'}</div>
        <Link to="/" className="btn-base btn-secondary">{t.common.back}</Link>
      </div>
    );
  }

  const handleExport = () => {
    exportRowsToExcel(
      filteredParts.map((p) => ({
        EX_ID: p.ex_id || '',
        Part_Code: p.part_code,
        Name_AR: p.name_ar,
        Name_EN: p.name_en,
        QTY: p.qty,
        Substitutes: p.substitutes.join(', '),
        ...(canViewPrices
          ? {
              Price_Before_Tax: p.price_before_tax ?? '',
              Tax_Rate_Pct: p.tax_rate_pct ?? '',
              Tax_Amount: p.tax_amount ?? '',
              Price_After_Tax: p.price_after_tax ?? '',
            }
          : {}),
      })),
      `${data.model.model_name.replace(/[^A-Za-z0-9_-]/g, '_')}_parts.xlsx`,
      'Parts',
    );
  };

  return (
    <div className="space-y-4">
      <div className="app-surface p-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="no-print flex items-center gap-2 text-xs mb-1" style={{ color: 'var(--text-secondary)' }}>
              <Link to="/" className="flex items-center gap-1 hover:underline">
                <ArrowRight size={14} strokeWidth={1.75} />
                <span>{t.nav.search}</span>
              </Link>
              <span>/</span>
              <span className="code-ltr">{data.model.model_name}</span>
            </div>
            <h1 className="font-bold code-ltr" style={{ fontSize: 'var(--text-xl)', lineHeight: 'var(--lh-xl)' }}>
              {data.model.model_name}
            </h1>
            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
              <span className="badge">{data.model.brand}</span>
              <span className="badge">{data.model.product_type}</span>
              <span>{formatNumber(data.parts.length)} قطعة</span>
              {data.aliases.length > 0 && (
                <span>أسماء بديلة: {data.aliases.slice(0, 3).join('، ')}</span>
              )}
            </div>
          </div>

          <div className="no-print flex flex-wrap items-center gap-2">
            <a
              href={buildWhatsAppUrl(settings.support_whatsapp, { type: 'model', code: data.model.model_name })}
              target="_blank"
              rel="noopener noreferrer"
              className="whatsapp-btn"
            >
              <MessageCircle size={16} strokeWidth={1.75} />
              <span>استفسار واتساب</span>
            </a>
            {canExport && (
              <>
                <button type="button" className="btn-base btn-secondary" onClick={() => window.print()}>
                  <Printer size={16} strokeWidth={1.75} />
                  <span>{t.common.print}</span>
                </button>
                <button type="button" className="btn-base btn-primary" onClick={handleExport}>
                  <Download size={16} strokeWidth={1.75} />
                  <span>{t.common.exportExcel}</span>
                </button>
              </>
            )}
          </div>
        </div>

        {data.siblings.length > 0 && (
          <div className="no-print flex flex-wrap items-center gap-2 pt-2 text-xs" style={{ borderTop: '1px solid var(--border-subtle)' }}>
            <span style={{ color: 'var(--text-secondary)' }}>موديلات شقيقة (نفس العائلة بألوان أخرى):</span>
            {data.siblings.map((s) => (
              <Link key={s.id} to={`/models/${s.id}`} className="badge badge-accent code-ltr">
                {s.color_variant || s.model_name}
              </Link>
            ))}
          </div>
        )}
      </div>

      {/* Mobile tab toggle */}
      <div className="no-print flex lg:hidden gap-2">
        <button
          type="button"
          className={`btn-base flex-1 ${mobileTab === 'parts' ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => setMobileTab('parts')}
        >
          القطع ({formatNumber(filteredParts.length)})
        </button>
        <button
          type="button"
          className={`btn-base flex-1 ${mobileTab === 'drawing' ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => setMobileTab('drawing')}
        >
          الرسمة ({data.drawings.length})
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className={`lg:col-span-7 xl:col-span-8 ${mobileTab === 'drawing' ? 'hidden lg:block' : 'block'}`}>
          <div className="app-surface overflow-hidden">
            <div
              className="no-print px-3 py-2 flex items-center gap-2"
              style={{ borderBottom: '1px solid var(--border-subtle)', backgroundColor: 'var(--bg-canvas)' }}
            >
              <Search size={15} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
              <input
                type="text"
                className="w-full bg-transparent text-sm outline-none"
                style={{ minHeight: '34px' }}
                placeholder="فلتر سريع داخل قطع الموديل (كود / اسم / رقم رسم)..."
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
              />
              {filterText && (
                <button
                  type="button"
                  onClick={() => setFilterText('')}
                  className="cursor-pointer p-1"
                  style={{ color: 'var(--text-secondary)' }}
                  aria-label="مسح الفلتر"
                >
                  <X size={14} strokeWidth={1.75} />
                </button>
              )}
              <span className="text-xs num-tabular shrink-0 px-2" style={{ color: 'var(--text-secondary)' }}>
                {formatNumber(filteredParts.length)} / {formatNumber(data.parts.length)}
              </span>
            </div>

            <div
              className="overflow-auto print-expand"
              style={{ maxHeight: 'calc(100vh - 230px)' }}
            >
              <table className="data-table">
                <thead className="sticky top-0 z-10">
                  <tr>
                    <th>{t.common.exId}</th>
                    <th>{t.common.partCode}</th>
                    <th>{t.common.nameAr} / {t.common.nameEn}</th>
                    <th>{t.common.qty}</th>
                    <th>{t.common.substitutes}</th>
                    {canViewPrices && <th>قبل الضريبة</th>}
                    {canViewPrices && <th>الضريبة</th>}
                    {canViewPrices && <th>بعد الضريبة</th>}
                  </tr>
                </thead>
                <tbody>
                  {filteredParts.length === 0 ? (
                    <tr>
                      <td colSpan={canViewPrices ? 8 : 5} className="text-center py-8 text-sm text-muted">
                        لا توجد قطع مطابقة لعبارة الفلتر.
                      </td>
                    </tr>
                  ) : (
                    filteredParts.map((p) => (
                      <tr key={p.part_code}>
                        <td className="whitespace-nowrap">
                          {p.ex_id ? (
                            <span className="badge code-ltr">{p.ex_id}</span>
                          ) : (
                            <span className="text-muted text-xs">—</span>
                          )}
                        </td>
                        <td className="whitespace-nowrap">
                          <Link
                            to={`/parts/${encodeURIComponent(p.part_code)}`}
                            className="code-ltr font-semibold underline"
                            style={{ color: 'var(--accent-primary)' }}
                          >
                            {p.part_code}
                          </Link>
                        </td>
                        <td>
                          <div className="flex items-center gap-2.5">
                            {p.thumb_path && (
                              <img
                                src={api.getMediaUrl(p.thumb_path) || ''}
                                alt={p.name_ar || p.part_code}
                                className="no-print shrink-0 object-cover"
                                style={{
                                  width: '34px',
                                  height: '34px',
                                  borderRadius: 'var(--radius-sm)',
                                  border: '1px solid var(--border-subtle)',
                                }}
                              />
                            )}
                            <div className="min-w-0">
                              <div className="text-sm font-medium">
                                {p.name_ar || <span className="badge badge-warning">بدون عربي</span>}
                              </div>
                              {p.name_en && (
                                <div className="text-xs code-ltr text-muted">{p.name_en}</div>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="num-tabular whitespace-nowrap">{p.qty}</td>
                        <td className="whitespace-nowrap">
                          {p.substitutes.length > 0 ? (
                            <Link
                              to={`/parts/${encodeURIComponent(p.part_code)}`}
                              className="badge badge-accent num-tabular"
                            >
                              {p.substitutes.length} بديل
                            </Link>
                          ) : (
                            <span className="text-muted text-xs">—</span>
                          )}
                        </td>
                        {canViewPrices && (
                          <td className="num-tabular whitespace-nowrap">{formatMoney(p.price_before_tax)}</td>
                        )}
                        {canViewPrices && (
                          <td className="num-tabular whitespace-nowrap text-xs text-muted">
                            {p.tax_amount !== null ? `${formatMoney(p.tax_amount)} (${p.tax_rate_pct}%)` : '—'}
                          </td>
                        )}
                        {canViewPrices && (
                          <td className="num-tabular whitespace-nowrap font-semibold">
                            {formatMoney(p.price_after_tax)}
                          </td>
                        )}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <div className={`no-print lg:col-span-5 xl:col-span-4 lg:sticky lg:top-20 ${mobileTab === 'parts' ? 'hidden lg:block' : 'block'}`}>
          <DrawingViewer drawings={data.drawings} modelName={data.model.model_name} />
        </div>
      </div>
    </div>
  );
}
