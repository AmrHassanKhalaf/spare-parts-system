import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  Info,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import { api } from '../lib/api';
import type { ModelSummary, PartSummary } from '../lib/api/types';
import { formatMoney, statusBadgeClass, statusLabel } from '../lib/format';

type TargetType = 'filter' | 'model' | 'codes';

const PREVIEW_LIMIT = 200;
const CODES_BATCH_SIZE = 10;

function computeRound2(val: number): number {
  return Math.round((val + Number.EPSILON) * 100) / 100;
}

function normalizeCode(raw: string): string {
  return raw.replace(/[\s\u00A0]+/g, '').toUpperCase();
}

export function AdminBulkUpdatePage() {
  const [targetType, setTargetType] = useState<TargetType>('filter');
  const [filter, setFilter] = useState('NO_PRICE');
  const [codesText, setCodesText] = useState('');

  // Model selector state
  const [modelsList, setModelsList] = useState<ModelSummary[]>([]);
  const [modelsLoaded, setModelsLoaded] = useState(false);
  const [modelsLoading, setModelsLoading] = useState(false);
  const [modelSearch, setModelSearch] = useState('');
  const [selectedModelId, setSelectedModelId] = useState<string>('');

  // Action fields
  const [fixedPrice, setFixedPrice] = useState('');
  const [deltaPct, setDeltaPct] = useState('');
  const [taxRate, setTaxRate] = useState('');
  const [status, setStatus] = useState('');
  const [linkSub, setLinkSub] = useState('');

  // Preview state
  const [hasPreviewed, setHasPreviewed] = useState(false);
  const [previewItems, setPreviewItems] = useState<PartSummary[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [excludedCodes, setExcludedCodes] = useState<Set<string>>(new Set());
  const [missingCodes, setMissingCodes] = useState<string[]>([]);
  const [truncatedCodesCount, setTruncatedCodesCount] = useState(0);
  const [previewSearch, setPreviewSearch] = useState('');

  // Feedback state
  const [message, setMessage] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const resetPreview = () => {
    setHasPreviewed(false);
    setPreviewItems([]);
    setTotalCount(0);
    setExcludedCodes(new Set());
    setMissingCodes([]);
    setTruncatedCodesCount(0);
    setPreviewSearch('');
  };

  const ensureModelsLoaded = async () => {
    if (modelsLoaded || modelsLoading) return;
    setModelsLoading(true);
    setErrorMsg('');
    try {
      const res = await api.listModels('ALL', '');
      setModelsList(res.items || []);
      setModelsLoaded(true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر تحميل قائمة الموديلات');
    } finally {
      setModelsLoading(false);
    }
  };

  const handleTargetTypeChange = (next: TargetType) => {
    if (next === targetType) return;
    setTargetType(next);
    resetPreview();
    setMessage('');
    setErrorMsg('');
    if (next === 'model') {
      void ensureModelsLoaded();
    }
  };

  const filteredModels = useMemo(() => {
    const q = modelSearch.trim().toLowerCase();
    if (!q) return modelsList;
    const qNorm = normalizeCode(q);
    return modelsList.filter((m) => {
      if (m.model_name.toLowerCase().includes(q)) return true;
      if (qNorm && m.model_norm.includes(qNorm)) return true;
      if (m.brand.toLowerCase().includes(q)) return true;
      if (m.aliases && m.aliases.some((a) => a.toLowerCase().includes(q) || (qNorm && normalizeCode(a).includes(qNorm)))) {
        return true;
      }
      return false;
    });
  }, [modelsList, modelSearch]);

  const buildActionObject = () => {
    const action: Record<string, unknown> = {};
    if (fixedPrice !== '') action.fixed_price = Number(fixedPrice);
    if (deltaPct !== '') action.price_delta_pct = Number(deltaPct);
    if (taxRate !== '') action.tax_rate_pct = Number(taxRate);
    if (status !== '') action.status = status;
    if (linkSub.trim() !== '') action.link_substitute = normalizeCode(linkSub);
    return action;
  };

  const hasAnyAction =
    fixedPrice !== '' ||
    deltaPct !== '' ||
    taxRate !== '' ||
    status !== '' ||
    linkSub.trim() !== '';

  const handlePreview = async () => {
    setBusy(true);
    setMessage('');
    setErrorMsg('');
    setMissingCodes([]);
    setTruncatedCodesCount(0);
    setExcludedCodes(new Set());
    setPreviewSearch('');

    try {
      if (targetType === 'filter') {
        const res = await api.listParts({ filter, limit: PREVIEW_LIMIT, offset: 0 });
        setPreviewItems(res.items || []);
        setTotalCount(Number(res.total || 0));
        setHasPreviewed(true);
      } else if (targetType === 'model') {
        const id = Number(selectedModelId);
        if (!id) {
          setErrorMsg('يرجى اختيار موديل من القائمة أولاً.');
          return;
        }
        const detail = await api.getModelDetail(id);
        const items: PartSummary[] = detail.parts || [];
        setPreviewItems(items);
        setTotalCount(items.length);
        setHasPreviewed(true);
      } else {
        const uniqueCodes = Array.from(
          new Set(
            codesText
              .split(/[\n,\s،;]+/)
              .map((s) => normalizeCode(s))
              .filter(Boolean)
          )
        );
        if (uniqueCodes.length === 0) {
          setErrorMsg('يرجى إدخال كود قطعة واحد على الأقل للمعاينة.');
          return;
        }

        const codesToFetch = uniqueCodes.slice(0, PREVIEW_LIMIT);
        if (uniqueCodes.length > PREVIEW_LIMIT) {
          setTruncatedCodesCount(uniqueCodes.length - PREVIEW_LIMIT);
        }

        const found: PartSummary[] = [];
        const notFound: string[] = [];

        for (let i = 0; i < codesToFetch.length; i += CODES_BATCH_SIZE) {
          const batch = codesToFetch.slice(i, i + CODES_BATCH_SIZE);
          const results = await Promise.allSettled(batch.map((c) => api.getPartDetail(c)));
          results.forEach((res, idx) => {
            if (res.status === 'fulfilled' && res.value && res.value.part) {
              found.push(res.value.part);
            } else {
              notFound.push(batch[idx]);
            }
          });
        }

        setPreviewItems(found);
        setTotalCount(found.length);
        setMissingCodes(notFound);
        setHasPreviewed(true);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'حدث خطأ أثناء تحميل المعاينة');
    } finally {
      setBusy(false);
    }
  };

  const selectedItems = useMemo(
    () => previewItems.filter((p) => !excludedCodes.has(p.part_code)),
    [previewItems, excludedCodes]
  );

  const isAllWithinFilterUncheckedNone =
    targetType === 'filter' && excludedCodes.size === 0 && totalCount > previewItems.length;

  const effectiveTargetCount = isAllWithinFilterUncheckedNone ? totalCount : selectedItems.length;

  const visiblePreviewItems = useMemo(() => {
    const q = previewSearch.trim().toLowerCase();
    if (!q) return previewItems;
    const qNorm = normalizeCode(q);
    return previewItems.filter(
      (p) =>
        (qNorm && p.part_code.includes(qNorm)) ||
        (p.name_ar && p.name_ar.toLowerCase().includes(q)) ||
        (p.name_en && p.name_en.toLowerCase().includes(q))
    );
  }, [previewItems, previewSearch]);

  const allVisibleSelected =
    visiblePreviewItems.length > 0 && visiblePreviewItems.every((p) => !excludedCodes.has(p.part_code));

  const toggleRow = (code: string) => {
    setExcludedCodes((prev) => {
      const next = new Set(prev);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return next;
    });
  };

  const toggleAllVisible = () => {
    setExcludedCodes((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        visiblePreviewItems.forEach((p) => next.add(p.part_code));
      } else {
        visiblePreviewItems.forEach((p) => next.delete(p.part_code));
      }
      return next;
    });
  };

  const computeAfter = (p: PartSummary) => {
    const oldPrice = p.price_before_tax;
    const oldTax = p.tax_rate_pct ?? 14;
    const oldAfter = p.price_after_tax;

    let newPrice = oldPrice;
    let deltaSkipped = false;

    if (fixedPrice !== '' && !Number.isNaN(Number(fixedPrice))) {
      newPrice = computeRound2(Number(fixedPrice));
    } else if (deltaPct !== '' && !Number.isNaN(Number(deltaPct))) {
      if (oldPrice !== null && oldPrice !== undefined) {
        newPrice = computeRound2(oldPrice * (1 + Number(deltaPct) / 100));
      } else {
        deltaSkipped = true;
      }
    }

    let newTax = oldTax;
    if (taxRate !== '' && !Number.isNaN(Number(taxRate))) {
      newTax = computeRound2(Number(taxRate));
    }

    const newAfter =
      newPrice !== null && newPrice !== undefined
        ? computeRound2(newPrice * (1 + newTax / 100))
        : null;

    const newStatus = status !== '' ? status : p.status;

    return {
      oldPrice,
      newPrice,
      priceChanged: newPrice !== oldPrice,
      deltaSkipped,
      oldTax,
      newTax,
      taxChanged: newTax !== oldTax,
      oldAfter,
      newAfter,
      afterChanged: newAfter !== oldAfter,
      newStatus,
      statusChanged: newStatus !== p.status,
    };
  };

  const handleApply = async () => {
    setMessage('');
    setErrorMsg('');

    if (!hasAnyAction) {
      setErrorMsg('يرجى إدخال تعديل واحد على الأقل (سعر ثابت، نسبة زيادة/خصم، ضريبة، حالة، أو بديل) قبل التطبيق.');
      return;
    }

    if (effectiveTargetCount === 0) {
      setErrorMsg('لا توجد قطع محددة لتطبيق التعديل عليها.');
      return;
    }

    setBusy(true);
    try {
      const action = buildActionObject();
      let payload: Record<string, unknown>;

      if (isAllWithinFilterUncheckedNone) {
        if (filter === 'HAS_SUB') {
          const allRes = await api.listParts({ filter: 'HAS_SUB', limit: 2000, offset: 0 });
          payload = {
            dry_run: false,
            part_codes: (allRes.items || []).map((i) => i.part_code),
            action,
          };
        } else {
          payload = {
            dry_run: false,
            filter,
            action,
          };
        }
      } else {
        payload = {
          dry_run: false,
          part_codes: selectedItems.map((p) => p.part_code),
          action,
        };
      }

      const r = await api.bulkUpdate(payload);
      const updatedCount = Number(r.updated ?? effectiveTargetCount);
      setMessage(`تم تحديث ${updatedCount} قطعة بنجاح (مع إنشاء نسخة احتياطية تلقائية قبل التعديل).`);
      resetPreview();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر تطبيق التعديل الجماعي');
    } finally {
      setBusy(false);
    }
  };

  const normalizedSubPreview = linkSub.trim() ? normalizeCode(linkSub) : '';

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-bold" style={{ fontSize: 'var(--text-xl)' }}>التعديل الجماعي</h1>
        <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
          يتم حفظ نسخة احتياطية تلقائية قبل أي تعديل
        </span>
      </div>

      {message && (
        <div
          className="flex items-center gap-2 p-3 text-sm font-medium"
          style={{
            backgroundColor: 'var(--status-success-bg)',
            color: 'var(--status-success)',
            border: '1px solid var(--status-success)',
            borderRadius: 'var(--radius-sm)',
          }}
        >
          <CheckCircle2 size={18} strokeWidth={1.75} className="shrink-0" />
          <span>{message}</span>
        </div>
      )}

      {errorMsg && (
        <div
          className="flex items-center gap-2 p-3 text-sm font-medium"
          style={{
            backgroundColor: 'var(--status-danger-bg)',
            color: 'var(--status-danger)',
            border: '1px solid var(--status-danger)',
            borderRadius: 'var(--radius-sm)',
          }}
        >
          <AlertTriangle size={18} strokeWidth={1.75} className="shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Main Criteria & Action Card */}
      <div className="app-surface p-5 space-y-5">
        <div className="space-y-3">
          <div className="text-sm font-bold">تحديد المجموعة المستهدفة</div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={`btn-base ${targetType === 'filter' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => handleTargetTypeChange('filter')}
            >
              حسب فلتر
            </button>
            <button
              type="button"
              className={`btn-base ${targetType === 'model' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => handleTargetTypeChange('model')}
            >
              حسب موديل معين
            </button>
            <button
              type="button"
              className={`btn-base ${targetType === 'codes' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => handleTargetTypeChange('codes')}
            >
              قائمة أكواد
            </button>
          </div>

          {targetType === 'filter' && (
            <select
              className="field-input max-w-xs"
              value={filter}
              onChange={(e) => {
                setFilter(e.target.value);
                resetPreview();
              }}
            >
              <option value="NO_PRICE">القطع بدون سعر</option>
              <option value="NO_AR">القطع بدون وصف عربي</option>
              <option value="NO_IMG">القطع بدون صورة</option>
              <option value="HAS_SUB">القطع التي لها بدائل</option>
            </select>
          )}

          {targetType === 'model' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-2xl">
              <div className="relative">
                <Search
                  size={16}
                  strokeWidth={1.75}
                  className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  style={{ color: 'var(--text-secondary)' }}
                />
                <input
                  type="text"
                  className="field-input pr-9"
                  value={modelSearch}
                  onChange={(e) => setModelSearch(e.target.value)}
                  placeholder="ابحث باسم الموديل أو الماركة..."
                />
              </div>
              <select
                className="field-input"
                value={selectedModelId}
                disabled={modelsLoading}
                onChange={(e) => {
                  setSelectedModelId(e.target.value);
                  resetPreview();
                }}
              >
                <option value="">
                  {modelsLoading ? 'جارٍ تحميل الموديلات...' : `اختر موديل (${filteredModels.length})`}
                </option>
                {filteredModels.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.model_name} ({m.brand} — {m.parts_count} قطعة)
                  </option>
                ))}
              </select>
            </div>
          )}

          {targetType === 'codes' && (
            <textarea
              className="field-input code-ltr py-2"
              rows={4}
              placeholder="ضع كوداً في كل سطر أو مفصولة بفاصلة"
              value={codesText}
              onChange={(e) => {
                setCodesText(e.target.value);
                resetPreview();
              }}
            />
          )}
        </div>

        <div className="space-y-3 pt-4" style={{ borderTop: '1px solid var(--border-subtle)' }}>
          <div className="text-sm font-bold">التعديلات المطلوب تطبيقها</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">تعيين سعر ثابت قبل الضريبة (ج.م)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                className="field-input code-ltr"
                value={fixedPrice}
                onChange={(e) => setFixedPrice(e.target.value)}
                placeholder="اتركه فارغاً لعدم التغيير"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">زيادة / خصم بنسبة (%)</label>
              <input
                type="number"
                step="0.1"
                className="field-input code-ltr"
                value={deltaPct}
                disabled={fixedPrice !== ''}
                onChange={(e) => setDeltaPct(e.target.value)}
                placeholder="مثال: 10 أو -5"
              />
              <span className="block text-xs mt-1" style={{ color: 'var(--text-secondary)' }}>
                يُطبق فقط على القطع التي لها سعر حالي
              </span>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">تعديل نسبة الضريبة (%)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                max="100"
                className="field-input code-ltr"
                value={taxRate}
                onChange={(e) => setTaxRate(e.target.value)}
                placeholder="مثال: 14"
              />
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
              <input
                className="field-input code-ltr"
                value={linkSub}
                onChange={(e) => setLinkSub(e.target.value)}
                placeholder="كود البديل (اختياري)"
              />
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-4" style={{ borderTop: '1px solid var(--border-subtle)' }}>
          <button type="button" className="btn-base btn-secondary" onClick={handlePreview} disabled={busy}>
            <Eye size={16} strokeWidth={1.75} />
            <span>{busy && !hasPreviewed ? 'جارٍ تحميل المعاينة...' : 'معاينة القطع والتعديلات'}</span>
          </button>

          {hasPreviewed && (
            <>
              <span className="text-sm font-semibold">
                المحدد للتعديل:{' '}
                <strong className="num-tabular" style={{ color: 'var(--accent-primary)' }}>
                  {effectiveTargetCount}
                </strong>
                {' '}من أصل{' '}
                <strong className="num-tabular">{totalCount}</strong>
              </span>

              <button
                type="button"
                className="btn-base btn-primary"
                onClick={handleApply}
                disabled={busy || effectiveTargetCount === 0}
              >
                <SlidersHorizontal size={16} strokeWidth={1.75} />
                <span>
                  {busy
                    ? 'جارٍ التنفيذ...'
                    : `إنشاء نسخة احتياطية وتطبيق التعديل (${effectiveTargetCount} قطعة)`}
                </span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Missing codes warning */}
      {hasPreviewed && missingCodes.length > 0 && (
        <div
          className="p-3 text-sm space-y-1"
          style={{
            backgroundColor: 'var(--status-warning-bg)',
            color: 'var(--status-warning)',
            border: '1px solid var(--status-warning)',
            borderRadius: 'var(--radius-sm)',
          }}
        >
          <div className="flex items-center gap-2 font-bold">
            <AlertTriangle size={16} strokeWidth={1.75} />
            <span>أكواد غير موجودة في النظام ({missingCodes.length}):</span>
          </div>
          <div className="code-ltr text-xs break-all">
            {missingCodes.join(', ')}
          </div>
        </div>
      )}

      {hasPreviewed && truncatedCodesCount > 0 && (
        <div
          className="flex items-center gap-2 p-3 text-xs"
          style={{
            backgroundColor: 'var(--status-warning-bg)',
            color: 'var(--status-warning)',
            border: '1px solid var(--status-warning)',
            borderRadius: 'var(--radius-sm)',
          }}
        >
          <Info size={16} strokeWidth={1.75} className="shrink-0" />
          <span>تم عرض أول {PREVIEW_LIMIT} كود فقط؛ يوجد {truncatedCodesCount} كود إضافي لم يتم جلبه في هذه المعاينة.</span>
        </div>
      )}

      {/* Live Before -> After Preview Table */}
      {hasPreviewed && (
        <div className="app-surface overflow-hidden">
          <div
            className="flex flex-wrap items-center justify-between gap-3 p-4"
            style={{ borderBottom: '1px solid var(--border-subtle)' }}
          >
            <div className="space-y-1">
              <div className="font-bold text-sm">
                جدول المعاينة (قبل وبعد التعديل)
              </div>
              {totalCount > previewItems.length && (
                <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                  عرض أول <strong className="num-tabular">{previewItems.length}</strong> من أصل{' '}
                  <strong className="num-tabular">{totalCount}</strong> قطعة؛ عند عدم إلغاء تحديد أي صف سيتم تطبيق التعديل على كل الـ{' '}
                  <strong className="num-tabular">{totalCount}</strong> قطعة، أو عند إلغاء تحديد صف معين يُطبق فقط على المحدد من القائمة الظاهرة.
                </div>
              )}
            </div>

            {previewItems.length > 0 && (
              <div className="relative w-full sm:w-64">
                <Search
                  size={15}
                  strokeWidth={1.75}
                  className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  style={{ color: 'var(--text-secondary)' }}
                />
                <input
                  type="text"
                  className="field-input pr-9"
                  style={{ minHeight: '38px', fontSize: 'var(--text-sm)' }}
                  value={previewSearch}
                  onChange={(e) => setPreviewSearch(e.target.value)}
                  placeholder="بحث داخل نتائج المعاينة..."
                />
              </div>
            )}
          </div>

          {normalizedSubPreview && (
            <div
              className="flex items-center gap-2 px-4 py-2 text-xs font-medium"
              style={{
                backgroundColor: 'var(--accent-surface)',
                color: 'var(--accent-primary)',
                borderBottom: '1px solid var(--border-subtle)',
              }}
            >
              <Info size={15} strokeWidth={1.75} className="shrink-0" />
              <span>
                سيتم ربط الكود البديل{' '}
                <strong className="code-ltr">{normalizedSubPreview}</strong> مع جميع القطع المحددة.
              </span>
            </div>
          )}

          {previewItems.length === 0 ? (
            <div className="p-8 text-center text-sm" style={{ color: 'var(--text-secondary)' }}>
              لا توجد قطع مطابقة للاختيار الحالي.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="data-table">
                <thead>
                  <tr>
                    <th style={{ width: '44px', textAlign: 'center' }}>
                      <input
                        type="checkbox"
                        checked={allVisibleSelected}
                        onChange={toggleAllVisible}
                        aria-label="تحديد الكل"
                        style={{ width: '16px', height: '16px', cursor: 'pointer' }}
                      />
                    </th>
                    <th>كود القطعة</th>
                    <th>الوصف العربي / الإنجليزي</th>
                    <th>الحالة</th>
                    <th>قبل الضريبة</th>
                    <th>الضريبة</th>
                    <th>بعد الضريبة</th>
                  </tr>
                </thead>
                <tbody>
                  {visiblePreviewItems.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="text-center py-6 text-sm" style={{ color: 'var(--text-secondary)' }}>
                        لا توجد نتائج مطابقة لكلمة البحث داخل المعاينة.
                      </td>
                    </tr>
                  ) : (
                    visiblePreviewItems.map((p) => {
                      const checked = !excludedCodes.has(p.part_code);
                      const diff = computeAfter(p);
                      return (
                        <tr
                          key={p.part_code}
                          style={{ opacity: checked ? 1 : 0.55 }}
                        >
                          <td style={{ textAlign: 'center' }}>
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleRow(p.part_code)}
                              aria-label={`تحديد القطعة ${p.part_code}`}
                              style={{ width: '16px', height: '16px', cursor: 'pointer' }}
                            />
                          </td>
                          <td>
                            <a
                              href={`/parts/${encodeURIComponent(p.part_code)}`}
                              target="_blank"
                              rel="noreferrer"
                              className="code-ltr font-semibold hover:underline"
                              style={{ color: 'var(--accent-primary)' }}
                            >
                              {p.part_code}
                            </a>
                          </td>
                          <td>
                            <div className="space-y-0.5 min-w-[200px]">
                              {p.name_ar && p.name_ar.trim() ? (
                                <div className="font-medium" style={{ color: 'var(--text-primary)' }}>
                                  {p.name_ar}
                                </div>
                              ) : (
                                <span className="badge badge-warning">بدون وصف عربي</span>
                              )}
                              {p.name_en && (
                                <div className="text-xs code-ltr text-right" style={{ color: 'var(--text-secondary)' }}>
                                  {p.name_en}
                                </div>
                              )}
                            </div>
                          </td>
                          <td>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className={statusBadgeClass(p.status)}>{statusLabel(p.status)}</span>
                              {diff.statusChanged && (
                                <>
                                  <ArrowLeft size={14} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
                                  <span className={statusBadgeClass(diff.newStatus)}>{statusLabel(diff.newStatus)}</span>
                                </>
                              )}
                            </div>
                          </td>
                          <td>
                            <div className="flex flex-wrap items-center gap-1.5 num-tabular whitespace-nowrap">
                              <span>{formatMoney(diff.oldPrice)}</span>
                              {diff.priceChanged && (
                                <>
                                  <ArrowLeft size={14} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
                                  <strong style={{ color: 'var(--accent-primary)' }}>
                                    {formatMoney(diff.newPrice)}
                                  </strong>
                                </>
                              )}
                              {diff.deltaSkipped && (
                                <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                                  (بدون سعر حالي)
                                </span>
                              )}
                            </div>
                          </td>
                          <td>
                            <div className="flex flex-wrap items-center gap-1.5 num-tabular whitespace-nowrap">
                              <span>{diff.oldTax}%</span>
                              {diff.taxChanged && (
                                <>
                                  <ArrowLeft size={14} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
                                  <strong style={{ color: 'var(--accent-primary)' }}>{diff.newTax}%</strong>
                                </>
                              )}
                            </div>
                          </td>
                          <td>
                            <div className="flex flex-wrap items-center gap-1.5 num-tabular whitespace-nowrap">
                              <span>{formatMoney(diff.oldAfter)}</span>
                              {diff.afterChanged && (
                                <>
                                  <ArrowLeft size={14} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
                                  <strong style={{ color: 'var(--accent-primary)' }}>
                                    {formatMoney(diff.newAfter)}
                                  </strong>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
