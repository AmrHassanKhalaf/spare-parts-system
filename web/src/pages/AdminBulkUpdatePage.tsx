import React, { useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { api } from '../lib/api';

export function AdminBulkUpdatePage() {
  const [targetType, setTargetType] = useState<'filter' | 'codes'>('filter');
  const [filter, setFilter] = useState('NO_PRICE');
  const [codesText, setCodesText] = useState('');
  const [fixedPrice, setFixedPrice] = useState('');
  const [deltaPct, setDeltaPct] = useState('');
  const [taxRate, setTaxRate] = useState('');
  const [status, setStatus] = useState('');
  const [linkSub, setLinkSub] = useState('');
  const [previewCount, setPreviewCount] = useState<number | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const buildPayload = (dryRun: boolean) => ({
    dry_run: dryRun,
    ...(targetType === 'filter'
      ? { filter }
      : { part_codes: codesText.split(/[\n,\s]+/).map((s) => s.trim()).filter(Boolean) }),
    action: {
      ...(fixedPrice !== '' ? { fixed_price: Number(fixedPrice) } : {}),
      ...(deltaPct !== '' ? { price_delta_pct: Number(deltaPct) } : {}),
      ...(taxRate !== '' ? { tax_rate_pct: Number(taxRate) } : {}),
      ...(status !== '' ? { status } : {}),
      ...(linkSub.trim() ? { link_substitute: linkSub.trim() } : {}),
    },
  });

  const handlePreview = async () => {
    setBusy(true);
    setMessage('');
    try {
      const r = await api.bulkUpdate(buildPayload(true));
      setPreviewCount(Number(r.matched_count || 0));
    } finally {
      setBusy(false);
    }
  };

  const handleApply = async () => {
    setBusy(true);
    try {
      const r = await api.bulkUpdate(buildPayload(false));
      setMessage(`تم تحديث ${r.updated} قطعة بنجاح (مع إنشاء نسخة احتياطية تلقائية).`);
      setPreviewCount(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <h1 className="font-bold" style={{ fontSize: 'var(--text-xl)' }}>التعديل الجماعي بالفلاتر</h1>

      {message && (
        <div className="p-3 text-sm" style={{ backgroundColor: 'var(--status-success-bg)', color: 'var(--status-success)', border: '1px solid var(--status-success)', borderRadius: 'var(--radius-sm)' }}>
          {message}
        </div>
      )}

      <div className="app-surface p-5 space-y-5">
        <div className="space-y-3">
          <div className="text-sm font-bold">تحديد المجموعة المستهدفة</div>
          <div className="flex gap-2">
            <button type="button" className={`btn-base ${targetType === 'filter' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setTargetType('filter')}>حسب فلتر</button>
            <button type="button" className={`btn-base ${targetType === 'codes' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setTargetType('codes')}>قائمة أكواد</button>
          </div>
          {targetType === 'filter' ? (
            <select className="field-input max-w-xs" value={filter} onChange={(e) => setFilter(e.target.value)}>
              <option value="NO_PRICE">القطع بدون سعر</option>
              <option value="NO_AR">القطع بدون وصف عربي</option>
              <option value="NO_IMG">القطع بدون صورة</option>
            </select>
          ) : (
            <textarea className="field-input code-ltr py-2" rows={4} placeholder="ضع كوداً في كل سطر أو مفصولة بفاصلة" value={codesText} onChange={(e) => setCodesText(e.target.value)} />
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 pt-4" style={{ borderTop: '1px solid var(--border-subtle)' }}>
          <div>
            <label className="block text-xs font-semibold mb-1">تعيين سعر ثابت قبل الضريبة (ج.م)</label>
            <input type="number" step="0.01" min="0" className="field-input code-ltr" value={fixedPrice} onChange={(e) => setFixedPrice(e.target.value)} placeholder="اتركه فارغاً لعدم التغيير" />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">زيادة / خصم بنسبة (%)</label>
            <input type="number" step="0.1" className="field-input code-ltr" value={deltaPct} onChange={(e) => setDeltaPct(e.target.value)} placeholder="مثال: 10 أو -5" />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">تعديل نسبة الضريبة (%)</label>
            <input type="number" step="0.01" min="0" max="100" className="field-input code-ltr" value={taxRate} onChange={(e) => setTaxRate(e.target.value)} placeholder="مثال: 14" />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">تغيير الحالة</label>
            <select className="field-input" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">بدون تغيير</option>
              <option value="active">نشطة</option>
              <option value="under_review">قيد المراجعة</option>
              <option value="discontinued">متوقفة</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">ربط كود بديل للجميع</label>
            <input className="field-input code-ltr" value={linkSub} onChange={(e) => setLinkSub(e.target.value)} placeholder="كود البديل (اختياري)" />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-4" style={{ borderTop: '1px solid var(--border-subtle)' }}>
          <button type="button" className="btn-base btn-secondary" onClick={handlePreview} disabled={busy}>
            معاينة العدد المطابق
          </button>
          {previewCount !== null && (
            <>
              <span className="text-sm font-semibold">عدد القطع المطابقة: <strong className="num-tabular">{previewCount}</strong></span>
              <button type="button" className="btn-base btn-primary" onClick={handleApply} disabled={busy || previewCount === 0}>
                <SlidersHorizontal size={16} strokeWidth={1.75} />
                <span>إنشاء نسخة احتياطية وتطبيق التعديل</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
