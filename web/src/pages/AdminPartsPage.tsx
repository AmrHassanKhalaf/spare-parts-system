import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Edit3, Plus, Save, Search } from 'lucide-react';
import { PartFormModal } from '../components/PartFormModal';
import { api, PartSummary } from '../lib/api';
import { formatMoney, formatNumber, statusBadgeClass, statusLabel } from '../lib/format';

export function AdminPartsPage() {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('ALL');
  const [items, setItems] = useState<PartSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [modalPart, setModalPart] = useState<PartSummary | null | 'new'>(null);
  const [inlinePrices, setInlinePrices] = useState<Record<string, string>>({});
  const [savingCode, setSavingCode] = useState<string | null>(null);
  const [message, setMessage] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      const res = await api.listParts({ filter, q: query, limit: 150 });
      setItems(res.items);
      setTotal(res.total);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load();
    }, 180);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, filter]);

  const handleInlineSave = async (p: PartSummary) => {
    const raw = inlinePrices[p.part_code];
    if (raw === undefined) return;
    setSavingCode(p.part_code);
    setMessage('');
    try {
      const updated = await api.updatePart(p.part_code, {
        price_before_tax: raw.trim() === '' ? null : Number(raw),
      });
      setItems((prev) => prev.map((x) => (x.part_code === p.part_code ? { ...x, ...updated } : x)));
      setInlinePrices((prev) => {
        const copy = { ...prev };
        delete copy[p.part_code];
        return copy;
      });
      setMessage(`تم تحديث سعر القطعة ${p.part_code}`);
    } finally {
      setSavingCode(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-bold" style={{ fontSize: 'var(--text-xl)' }}>إدارة القطع ({formatNumber(total)})</h1>
        <button type="button" className="btn-base btn-primary" onClick={() => setModalPart('new')}>
          <Plus size={16} strokeWidth={1.75} />
          <span>إضافة قطعة جديدة</span>
        </button>
      </div>

      {message && (
        <div
          className="p-3 text-sm"
          style={{ backgroundColor: 'var(--status-success-bg)', color: 'var(--status-success)', border: '1px solid var(--status-success)', borderRadius: 'var(--radius-sm)' }}
        >
          {message}
        </div>
      )}

      <div className="app-surface p-3 flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <Search size={16} strokeWidth={1.75} className="absolute top-1/2 -translate-y-1/2 pointer-events-none" style={{ right: '12px', color: 'var(--text-secondary)' }} />
          <input className="field-input" style={{ paddingRight: '38px' }} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="ابحث بالكود أو الاسم العربي أو الإنجليزي..." />
        </div>
        <select className="field-input sm:w-52" value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="ALL">جميع القطع</option>
          <option value="NO_PRICE">بدون سعر</option>
          <option value="NO_AR">بدون وصف عربي</option>
          <option value="NO_IMG">بدون صورة</option>
          <option value="HAS_SUB">لها بدائل</option>
        </select>
      </div>

      <div className="app-surface overflow-x-auto">
        {loading ? (
          <div className="p-4 space-y-2">
            {Array.from({ length: 8 }).map((_, i) => <div key={i} className="skeleton" style={{ height: '44px' }} />)}
          </div>
        ) : (
          <table className="data-table">
            <thead>
              <tr>
                <th>الكود</th>
                <th>الوصف العربي</th>
                <th>الوصف الإنجليزي</th>
                <th>الحالة</th>
                <th>تعديل سريع للسعر قبل الضريبة</th>
                <th>بعد الضريبة</th>
                <th>إجراءات</th>
              </tr>
            </thead>
            <tbody>
              {items.map((p) => {
                const draft = inlinePrices[p.part_code];
                const isDirty = draft !== undefined;
                return (
                  <tr key={p.part_code}>
                    <td>
                      <Link to={`/parts/${encodeURIComponent(p.part_code)}`} className="code-ltr font-semibold underline" style={{ color: 'var(--accent-primary)' }}>
                        {p.part_code}
                      </Link>
                    </td>
                    <td>{p.name_ar || <span className="badge badge-warning">ناقص</span>}</td>
                    <td className="code-ltr text-xs">{p.name_en || '—'}</td>
                    <td><span className={statusBadgeClass(p.status)}>{statusLabel(p.status)}</span></td>
                    <td>
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          className="field-input code-ltr"
                          style={{ minHeight: '36px', width: '110px' }}
                          value={isDirty ? draft : p.price_before_tax ?? ''}
                          placeholder="—"
                          onChange={(e) => setInlinePrices((prev) => ({ ...prev, [p.part_code]: e.target.value }))}
                        />
                        {isDirty && (
                          <button
                            type="button"
                            className="btn-base btn-primary"
                            style={{ minHeight: '36px', padding: '0 10px' }}
                            disabled={savingCode === p.part_code}
                            onClick={() => handleInlineSave(p)}
                          >
                            <Save size={14} strokeWidth={1.75} />
                          </button>
                        )}
                      </div>
                    </td>
                    <td className="num-tabular font-semibold whitespace-nowrap">{formatMoney(p.price_after_tax)}</td>
                    <td>
                      <button
                        type="button"
                        className="btn-base btn-secondary"
                        style={{ minHeight: '36px', padding: '0 10px' }}
                        onClick={() => setModalPart(p)}
                      >
                        <Edit3 size={14} strokeWidth={1.75} />
                        <span>تعديل</span>
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {modalPart !== null && (
        <PartFormModal
          initial={modalPart === 'new' ? null : modalPart}
          onClose={() => setModalPart(null)}
          onSaved={load}
        />
      )}
    </div>
  );
}
