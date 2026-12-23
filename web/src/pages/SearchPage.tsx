import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Download, Image as ImageIcon, Search, X } from 'lucide-react';
import { OperationsStrip, TeamBannerCard } from '../components/OperationsBanner';
import { api, DashboardStats, ModelSummary, PartSummary } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useAppSettings } from '../lib/settings';
import { exportRowsToExcel } from '../lib/excel';
import { formatMoney, formatNumber, statusBadgeClass, statusLabel } from '../lib/format';
import { t } from '../i18n';

const RECENT_KEY = 'sp_recent_searches';

function getRecent(): string[] {
  try {
    return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
  } catch {
    return [];
  }
}

function pushRecent(q: string) {
  const clean = q.trim();
  if (!clean) return;
  const list = [clean, ...getRecent().filter((x) => x !== clean)].slice(0, 5);
  localStorage.setItem(RECENT_KEY, JSON.stringify(list));
}

export function SearchPage() {
  const { canViewPrices, canViewGaps, canExport } = useAuth();
  const { settings } = useAppSettings();
  const [query, setQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<string | null>(null);
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [models, setModels] = useState<ModelSummary[]>([]);
  const [parts, setParts] = useState<PartSummary[]>([]);
  const [totalParts, setTotalParts] = useState(0);
  const [recent, setRecent] = useState<string[]>(getRecent);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    api.getStats().then(setStats).catch(() => {});
  }, []);

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed && !activeFilter) {
      setModels([]);
      setParts([]);
      setTotalParts(0);
      return;
    }

    const timer = window.setTimeout(async () => {
      setLoading(true);
      setError('');
      try {
        if (activeFilter) {
          const res = await api.listParts({ filter: activeFilter, q: trimmed, limit: 200 });
          setModels([]);
          setParts(res.items);
          setTotalParts(res.total);
        } else {
          const res = await api.searchUnified(trimmed, 60);
          setModels(res.models);
          setParts(res.parts);
          setTotalParts(res.parts.length);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'تعذر تنفيذ البحث');
      } finally {
        setLoading(false);
      }
    }, 180);

    return () => window.clearTimeout(timer);
  }, [query, activeFilter]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (query.trim()) {
      pushRecent(query);
      setRecent(getRecent());
    }
  };

  const handleBrandClick = async (brand: string) => {
    setActiveFilter(null);
    setLoading(true);
    setError('');
    try {
      const res = await api.listModels(brand);
      setModels(res.items);
      setParts([]);
      setTotalParts(0);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل الموديلات');
    } finally {
      setLoading(false);
    }
  };

  const handleExport = () => {
    if (!parts.length) return;
    exportRowsToExcel(
      parts.map((p) => ({
        Part_Code: p.part_code,
        Name_AR: p.name_ar,
        Name_EN: p.name_en,
        Status: statusLabel(p.status),
        ...(canViewPrices
          ? {
              Price_Before_Tax: p.price_before_tax ?? '',
              Tax_Rate_Pct: p.tax_rate_pct ?? '',
              Tax_Amount: p.tax_amount ?? '',
              Price_After_Tax: p.price_after_tax ?? '',
            }
          : {}),
      })),
      `search_export_${activeFilter || 'parts'}.xlsx`,
    );
  };

  const chips = [
    ...(canViewGaps
      ? [
          { key: 'NO_PRICE', label: t.search.filterNoPrice, count: stats?.no_price ?? null },
          { key: 'NO_IMG', label: t.search.filterNoImg, count: stats?.no_img ?? null },
          { key: 'NO_AR', label: t.search.filterNoAr, count: stats?.no_ar ?? null },
        ]
      : []),
    { key: 'HAS_SUB', label: t.search.filterHasSub, count: stats?.has_sub ?? null },
  ];

  const showIdle = !query.trim() && !activeFilter && models.length === 0 && parts.length === 0 && !loading;

  return (
    <div className="space-y-5">
      <section className="app-surface p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div className="space-y-0.5">
          <h1
            className="font-bold code-ltr"
            style={{ fontSize: 'var(--text-lg)', lineHeight: 'var(--lh-lg)', color: 'var(--text-primary)' }}
          >
            {settings.branch_title_en}
          </h1>
          <p className="text-sm font-semibold" style={{ color: 'var(--accent-primary)' }}>
            {settings.branch_title_ar}
          </p>
        </div>
        <span className="badge badge-accent self-start sm:self-auto">TOSHIBA / MIDEA</span>
      </section>

      <TeamBannerCard />

      <section className="app-surface p-4 sm:p-6">
        <h2 className="font-bold mb-3" style={{ fontSize: 'var(--text-xl)', lineHeight: 'var(--lh-xl)' }}>
          {t.search.heading}
        </h2>

        <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search
              size={18}
              strokeWidth={1.75}
              className="absolute top-1/2 -translate-y-1/2 pointer-events-none"
              style={{ right: '12px', color: 'var(--text-secondary)' }}
            />
            <input
              type="text"
              className="field-input"
              style={{ paddingRight: '40px', paddingLeft: query ? '40px' : '12px' }}
              placeholder={t.search.placeholder}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              autoFocus
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="absolute top-1/2 -translate-y-1/2 cursor-pointer"
                style={{ left: '12px', color: 'var(--text-secondary)' }}
                aria-label="مسح البحث"
              >
                <X size={16} strokeWidth={1.75} />
              </button>
            )}
          </div>
          <button type="submit" className="btn-base btn-primary sm:w-28">
            <Search size={16} strokeWidth={1.75} />
            <span>{t.search.submit}</span>
          </button>
        </form>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
            {t.search.quickFilters}:
          </span>
          {chips.map((c) => {
            const active = activeFilter === c.key;
            return (
              <button
                key={c.key}
                type="button"
                onClick={() => setActiveFilter(active ? null : c.key)}
                className="btn-base btn-secondary"
                style={{
                  minHeight: '36px',
                  padding: '0 12px',
                  fontSize: 'var(--text-xs)',
                  backgroundColor: active ? 'var(--accent-surface)' : 'var(--bg-surface)',
                  color: active ? 'var(--accent-primary)' : 'var(--text-primary)',
                  borderColor: active ? 'var(--accent-primary)' : 'var(--border-default)',
                }}
              >
                <span>{c.label}</span>
                {c.count !== null && (
                  <span className="num-tabular" style={{ color: active ? 'var(--accent-primary)' : 'var(--text-secondary)' }}>
                    ({formatNumber(c.count)})
                  </span>
                )}
              </button>
            );
          })}
          {activeFilter && (
            <button type="button" className="btn-base btn-ghost" style={{ minHeight: '36px', padding: '0 8px' }} onClick={() => setActiveFilter(null)}>
              <X size={14} strokeWidth={1.75} />
              <span>إلغاء الفلتر</span>
            </button>
          )}
        </div>
      </section>

      {error && (
        <div
          className="p-4 text-sm"
          style={{ backgroundColor: 'var(--status-danger-bg)', color: 'var(--status-danger)', border: '1px solid var(--status-danger)', borderRadius: 'var(--radius-md)' }}
        >
          {error}
        </div>
      )}

      {showIdle && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <section className="app-surface p-5">
              <h2 className="text-sm font-bold mb-3">{t.search.browseBrands}</h2>
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn-base btn-secondary" onClick={() => handleBrandClick('TOSHIBA')}>
                  TOSHIBA
                </button>
                <button type="button" className="btn-base btn-secondary" onClick={() => handleBrandClick('MIDEA')}>
                  MIDEA
                </button>
                <button type="button" className="btn-base btn-secondary" onClick={() => handleBrandClick('ALL')}>
                  كل الموديلات ({formatNumber(stats?.total_models)})
                </button>
              </div>
            </section>

            <section className="app-surface p-5">
              <h2 className="text-sm font-bold mb-3">{t.search.recentSearches}</h2>
              {recent.length === 0 ? (
                <p className="text-sm text-muted">{t.search.emptyHint}</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {recent.map((r) => (
                    <button
                      key={r}
                      type="button"
                      className="btn-base btn-secondary code-ltr"
                      style={{ minHeight: '36px', padding: '0 10px', fontSize: 'var(--text-xs)' }}
                      onClick={() => {
                        setActiveFilter(null);
                        setQuery(r);
                      }}
                    >
                      {r}
                    </button>
                  ))}
                </div>
              )}
            </section>
          </div>

          <OperationsStrip compact />
        </div>
      )}

      {loading && (
        <div className="app-surface p-4 space-y-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="skeleton" style={{ height: 'var(--row-height)' }} />
          ))}
        </div>
      )}

      {!loading && !showIdle && models.length === 0 && parts.length === 0 && !error && (
        <div className="app-surface p-8 text-center text-sm text-muted">
          {t.search.noResults}
        </div>
      )}

      {!loading && models.length > 0 && (
        <section className="app-surface overflow-hidden">
          <div className="px-4 py-3 flex items-center justify-between" style={{ borderBottom: '1px solid var(--border-subtle)' }}>
            <h2 className="text-sm font-bold">{t.search.modelsSection} ({formatNumber(models.length)})</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th>{t.common.model}</th>
                  <th>{t.common.brand}</th>
                  <th>{t.common.productType}</th>
                  <th>عدد القطع</th>
                  <th>رسمة تفكيكية</th>
                </tr>
              </thead>
              <tbody>
                {models.map((m) => (
                  <tr key={m.id}>
                    <td>
                      <Link
                        to={`/models/${m.id}`}
                        className="code-ltr font-semibold underline"
                        style={{ color: 'var(--accent-primary)' }}
                        onClick={() => query.trim() && pushRecent(query)}
                      >
                        {m.model_name}
                      </Link>
                    </td>
                    <td>{m.brand}</td>
                    <td>{m.product_type}</td>
                    <td className="num-tabular">{formatNumber(m.parts_count)}</td>
                    <td>
                      {m.has_drawing || (m.drawings_count ?? 0) > 0 ? (
                        <span className="badge badge-success">
                          <ImageIcon size={12} strokeWidth={1.75} />
                          <span>متاحة</span>
                        </span>
                      ) : (
                        <span className="badge">غير متاحة</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {!loading && parts.length > 0 && (
        <section className="app-surface overflow-hidden">
          <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-2" style={{ borderBottom: '1px solid var(--border-subtle)' }}>
            <h2 className="text-sm font-bold">
              {t.search.partsSection} ({formatNumber(totalParts)}
              {totalParts > parts.length ? ` — عرض أول ${formatNumber(parts.length)}` : ''})
            </h2>
            {canExport && (
              <button type="button" className="btn-base btn-secondary" style={{ minHeight: '36px', padding: '0 12px' }} onClick={handleExport}>
                <Download size={15} strokeWidth={1.75} />
                <span>{t.common.exportExcel}</span>
              </button>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th>{t.common.partCode}</th>
                  <th>{t.common.nameAr}</th>
                  <th>{t.common.nameEn}</th>
                  <th>موديلات</th>
                  <th>{t.common.status}</th>
                  {canViewPrices && <th>{t.common.priceBefore}</th>}
                  {canViewPrices && <th>{t.common.priceAfter}</th>}
                </tr>
              </thead>
              <tbody>
                {parts.map((p) => (
                  <tr key={p.part_code}>
                    <td>
                      <Link
                        to={`/parts/${encodeURIComponent(p.part_code)}`}
                        className="code-ltr font-semibold underline"
                        style={{ color: 'var(--accent-primary)' }}
                        onClick={() => query.trim() && pushRecent(query)}
                      >
                        {p.part_code}
                      </Link>
                    </td>
                    <td>{p.name_ar || <span className="badge badge-warning">بدون عربي</span>}</td>
                    <td className="code-ltr text-xs">{p.name_en || '—'}</td>
                    <td className="num-tabular">{formatNumber(p.models_count ?? 0)}</td>
                    <td><span className={statusBadgeClass(p.status)}>{statusLabel(p.status)}</span></td>
                    {canViewPrices && <td className="num-tabular">{formatMoney(p.price_before_tax)}</td>}
                    {canViewPrices && <td className="num-tabular font-semibold">{formatMoney(p.price_after_tax)}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
