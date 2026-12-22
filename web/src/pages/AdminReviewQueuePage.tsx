import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, EyeOff } from 'lucide-react';
import { api, ReviewItem } from '../lib/api';
import { formatNumber } from '../lib/format';

const ISSUE_LABELS: Record<string, string> = {
  orphan_no_model: 'قطعة بدون موديل (no)',
  bad_translation: 'ترجمة عربية مشكوك فيها',
  missing_ar: 'بدون وصف عربي',
  missing_drawing: 'رسمة مفقودة / خطأ',
  duplicate_conflict: 'تعارض تكرار',
  non_raster_media: 'ملف وسائط غير نقطي',
};

export function AdminReviewQueuePage() {
  const [status, setStatus] = useState('open');
  const [issueType, setIssueType] = useState('ALL');
  const [items, setItems] = useState<ReviewItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const res = await api.listReviewQueue(status, issueType);
      setItems(res.items);
      setTotal(res.total);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, issueType]);

  const setItemStatus = async (id: number, next: 'resolved' | 'ignored') => {
    await api.updateReviewItem(id, next);
    await load();
  };

  return (
    <div className="space-y-4">
      <h1 className="font-bold" style={{ fontSize: 'var(--text-xl)' }}>
        قائمة مراجعة جودة البيانات ({formatNumber(total)})
      </h1>

      <div className="app-surface p-3 flex flex-wrap gap-2">
        <select className="field-input sm:w-48" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="open">مفتوحة</option>
          <option value="resolved">تمت المعالجة</option>
          <option value="ignored">متجاهلة</option>
          <option value="ALL">الكل</option>
        </select>
        <select className="field-input sm:w-64" value={issueType} onChange={(e) => setIssueType(e.target.value)}>
          <option value="ALL">كل أنواع المشاكل</option>
          {Object.entries(ISSUE_LABELS).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </select>
      </div>

      <div className="app-surface overflow-x-auto">
        {loading ? (
          <div className="p-4 space-y-2">{Array.from({ length: 6 }).map((_, i) => <div key={i} className="skeleton" style={{ height: '44px' }} />)}</div>
        ) : items.length === 0 ? (
          <div className="p-8 text-center text-sm text-muted">لا توجد بنود في هذه الحالة.</div>
        ) : (
          <table className="data-table">
            <thead>
              <tr>
                <th>النوع</th>
                <th>الموديل</th>
                <th>الكود</th>
                <th>التفاصيل</th>
                <th>إجراءات</th>
              </tr>
            </thead>
            <tbody>
              {items.map((r) => (
                <tr key={r.id}>
                  <td><span className="badge badge-warning">{ISSUE_LABELS[r.issue_type] || r.issue_type}</span></td>
                  <td className="code-ltr text-xs">{r.ref_model || '—'}</td>
                  <td>
                    {r.ref_part_code ? (
                      <Link to={`/parts/${encodeURIComponent(r.ref_part_code)}`} className="code-ltr underline font-semibold" style={{ color: 'var(--accent-primary)' }}>
                        {r.ref_part_code}
                      </Link>
                    ) : '—'}
                  </td>
                  <td className="text-sm">{r.details}</td>
                  <td>
                    {r.status === 'open' ? (
                      <div className="flex gap-1">
                        <button type="button" className="btn-base btn-secondary" style={{ minHeight: '34px', padding: '0 8px' }} onClick={() => setItemStatus(r.id, 'resolved')} title="تم الحل">
                          <Check size={14} strokeWidth={1.75} style={{ color: 'var(--status-success)' }} />
                        </button>
                        <button type="button" className="btn-base btn-ghost" style={{ minHeight: '34px', padding: '0 8px' }} onClick={() => setItemStatus(r.id, 'ignored')} title="تجاهل">
                          <EyeOff size={14} strokeWidth={1.75} />
                        </button>
                      </div>
                    ) : (
                      <span className="badge">{r.status === 'resolved' ? 'مغلق' : 'متجاهل'}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
