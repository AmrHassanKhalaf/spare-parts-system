import React, { useState } from 'react';
import { X } from 'lucide-react';
import { api, PartSummary } from '../lib/api';

interface Props {
  initial?: PartSummary | null;
  onClose: () => void;
  onSaved: () => void;
}

export function PartFormModal({ initial, onClose, onSaved }: Props) {
  const isEdit = Boolean(initial);
  const [partCode, setPartCode] = useState(initial?.part_code || '');
  const [nameAr, setNameAr] = useState(initial?.name_ar || '');
  const [nameEn, setNameEn] = useState(initial?.name_en || '');
  const [drawingNo, setDrawingNo] = useState(initial?.drawing_no || '');
  const [priceBefore, setPriceBefore] = useState(initial?.price_before_tax !== null && initial?.price_before_tax !== undefined ? String(initial.price_before_tax) : '');
  const [taxRate, setTaxRate] = useState(initial?.tax_rate_pct !== null && initial?.tax_rate_pct !== undefined ? String(initial.tax_rate_pct) : '14');
  const [status, setStatus] = useState<'active' | 'discontinued' | 'under_review'>(initial?.status || 'active');
  const [modelIdsText, setModelIdsText] = useState('');
  const [subsText, setSubsText] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const numericPrice = priceBefore.trim() === '' ? null : Number(priceBefore);
  const numericTax = Number(taxRate || 14);
  const previewTaxAmt = numericPrice !== null && !Number.isNaN(numericPrice) ? Math.round(numericPrice * (numericTax / 100) * 100) / 100 : null;
  const previewAfter = numericPrice !== null && previewTaxAmt !== null ? Math.round((numericPrice + previewTaxAmt) * 100) / 100 : null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      if (isEdit && initial) {
        await api.updatePart(initial.part_code, {
          name_ar: nameAr,
          name_en: nameEn,
          drawing_no: drawingNo || null,
          price_before_tax: priceBefore.trim() === '' ? null : Number(priceBefore),
          tax_rate_pct: numericTax,
          status,
        });
      } else {
        const modelIds = modelIdsText
          .split(/[,\s]+/)
          .map((s) => Number(s.trim()))
          .filter((n) => Number.isInteger(n) && n > 0);
        const subs = subsText
          .split(/[,\s]+/)
          .map((s) => s.trim())
          .filter(Boolean);
        await api.createPart({
          part_code: partCode,
          name_ar: nameAr,
          name_en: nameEn,
          drawing_no: drawingNo || null,
          price_before_tax: priceBefore.trim() === '' ? null : Number(priceBefore),
          tax_rate_pct: numericTax,
          status,
          model_ids: modelIds,
          substitutes: subs,
        });
      }
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'حدث خطأ أثناء الحفظ');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(17, 24, 39, 0.45)' }}
      onClick={onClose}
    >
      <div
        className="app-surface w-full max-w-xl max-h-[90vh] overflow-y-auto p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-bold">{isEdit ? `تعديل القطعة ${initial?.part_code}` : 'إضافة قطعة جديدة'}</h2>
          <button type="button" className="btn-base btn-ghost" style={{ padding: '0 8px' }} onClick={onClose}>
            <X size={18} strokeWidth={1.75} />
          </button>
        </div>

        {error && (
          <div
            className="mb-4 p-3 text-sm rounded"
            style={{ backgroundColor: 'var(--status-danger-bg)', color: 'var(--status-danger)', border: '1px solid var(--status-danger)' }}
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {!isEdit && (
            <div>
              <label className="block text-sm font-semibold mb-1">كود القطعة *</label>
              <input className="field-input code-ltr" value={partCode} onChange={(e) => setPartCode(e.target.value)} required placeholder="مثال: 12138000070095" />
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-semibold mb-1">الوصف العربي</label>
              <input className="field-input" value={nameAr} onChange={(e) => setNameAr(e.target.value)} placeholder="غطاء بيت البورده" />
            </div>
            <div>
              <label className="block text-sm font-semibold mb-1">الوصف الإنجليزي</label>
              <input className="field-input code-ltr" value={nameEn} onChange={(e) => setNameEn(e.target.value)} placeholder="PCB Box Cover" />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-sm font-semibold mb-1">السعر قبل الضريبة (ج.م)</label>
              <input type="number" step="0.01" min="0" className="field-input code-ltr" value={priceBefore} onChange={(e) => setPriceBefore(e.target.value)} placeholder="0.00" />
            </div>
            <div>
              <label className="block text-sm font-semibold mb-1">نسبة الضريبة (%)</label>
              <input type="number" step="0.01" min="0" max="100" className="field-input code-ltr" value={taxRate} onChange={(e) => setTaxRate(e.target.value)} />
            </div>
            <div>
              <label className="block text-sm font-semibold mb-1">الحالة</label>
              <select className="field-input" value={status} onChange={(e) => setStatus(e.target.value as 'active' | 'discontinued' | 'under_review')}>
                <option value="active">نشطة</option>
                <option value="under_review">قيد المراجعة</option>
                <option value="discontinued">متوقفة</option>
              </select>
            </div>
          </div>

          {previewAfter !== null && (
            <div className="p-3 text-sm flex flex-wrap gap-4" style={{ backgroundColor: 'var(--bg-canvas)', border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-sm)' }}>
              <span>قيمة الضريبة: <strong className="num-tabular">{previewTaxAmt?.toFixed(2)} ج.م</strong></span>
              <span>السعر بعد الضريبة: <strong className="num-tabular" style={{ color: 'var(--accent-primary)' }}>{previewAfter.toFixed(2)} ج.م</strong></span>
            </div>
          )}

          <div>
            <label className="block text-sm font-semibold mb-1">رقم اللوحة / الرسم (Drawing NO)</label>
            <input className="field-input code-ltr" value={drawingNo} onChange={(e) => setDrawingNo(e.target.value)} placeholder="اختياري" />
          </div>

          {!isEdit && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-sm font-semibold mb-1">أرقام الموديلات (اختياري، مفصولة بفاصلة)</label>
                <input className="field-input code-ltr" value={modelIdsText} onChange={(e) => setModelIdsText(e.target.value)} placeholder="1, 2, 15" />
              </div>
              <div>
                <label className="block text-sm font-semibold mb-1">أكواد البدائل (اختياري، مفصولة بفاصلة)</label>
                <input className="field-input code-ltr" value={subsText} onChange={(e) => setSubsText(e.target.value)} placeholder="12938000A00961" />
              </div>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2" style={{ borderTop: '1px solid var(--border-subtle)' }}>
            <button type="button" className="btn-base btn-secondary" onClick={onClose}>إلغاء</button>
            <button type="submit" className="btn-base btn-primary" disabled={saving}>
              {saving ? 'جاري الحفظ...' : 'حفظ التغييرات'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
