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

type TargetType = 'filter' | 'name' | 'model' | 'codes';
type NameField = 'name_ar' | 'name_en';
type NameMatchMode = 'contains' | 'exact' | 'starts_with' | 'ends_with';
type NameEditMode = '' | 'set' | 'replace';
type NameReplaceScope = 'anywhere' | 'start' | 'end';

const PREVIEW_LIMIT = 200;
const FETCH_PAGE_SIZE = 2000;
const UPSERT_BATCH_SIZE = 1000;
const CODES_BATCH_SIZE = 10;

function computeRound2(val: number): number {
  return Math.round((val + Number.EPSILON) * 100) / 100;
}

function normalizeCode(raw: string): string {
  return raw.replace(/[\s\u00A0]+/g, '').toUpperCase();
}

function normalizeArabicLoose(raw: string): string {
  return raw
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchesNameRule(
  rawValue: string,
  query: string,
  field: NameField,
  mode: NameMatchMode,
  strict: boolean
): boolean {
  const valTrim = (rawValue || '').trim();
  const qTrim = (query || '').trim();
  if (!qTrim || !valTrim) return false;

  let hay = valTrim;
  let needle = qTrim;

  if (!strict) {
    if (field === 'name_ar') {
      hay = normalizeArabicLoose(valTrim);
      needle = normalizeArabicLoose(qTrim);
    } else {
      hay = valTrim.toLowerCase();
      needle = qTrim.toLowerCase();
    }
  }

  if (!needle) return false;
  if (mode === 'exact') return hay === needle;
  if (mode === 'starts_with') return hay.startsWith(needle);
  if (mode === 'ends_with') return hay.endsWith(needle);
  return hay.includes(needle);
}

function computeEditedText(
  currentText: string,
  editMode: NameEditMode,
  newValue: string,
  findText: string,
  replaceWith: string,
  scope: NameReplaceScope,
  field: NameField,
  strict: boolean
): { text: string; changed: boolean; emptyBlocked: boolean } {
  const cur = currentText || '';
  if (editMode === '') {
    return { text: cur, changed: false, emptyBlocked: false };
  }

  if (editMode === 'set') {
    const next = newValue.trim();
    if (!next || next === cur) {
      return { text: cur, changed: false, emptyBlocked: false };
    }
    return { text: next, changed: true, emptyBlocked: false };
  }

  // editMode === 'replace'
  if (!findText) {
    return { text: cur, changed: false, emptyBlocked: false };
  }

  const caseInsensitive = field === 'name_en' && !strict;
  let next = cur;

  if (scope === 'anywhere') {
    if (caseInsensitive) {
      const re = new RegExp(escapeRegExp(findText), 'gi');
      next = cur.replace(re, replaceWith);
    } else {
      next = cur.split(findText).join(replaceWith);
    }
  } else if (scope === 'start') {
    const matches = caseInsensitive
      ? cur.toLowerCase().startsWith(findText.toLowerCase())
      : cur.startsWith(findText);
    if (matches) {
      next = replaceWith + cur.slice(findText.length);
    }
  } else {
    const matches = caseInsensitive
      ? cur.toLowerCase().endsWith(findText.toLowerCase())
      : cur.endsWith(findText);
    if (matches) {
      next = cur.slice(0, cur.length - findText.length) + replaceWith;
    }
  }

  const trimmed = next.trim();
  if (trimmed === cur.trim() && next === cur) {
    return { text: cur, changed: false, emptyBlocked: false };
  }
  if (!trimmed) {
    return { text: cur, changed: false, emptyBlocked: true };
  }
  if (trimmed === cur) {
    return { text: cur, changed: false, emptyBlocked: false };
  }
  return { text: trimmed, changed: true, emptyBlocked: false };
}

async function fetchAllFilteredParts(filter: string, q: string): Promise<PartSummary[]> {
  const all: PartSummary[] = [];
  let offset = 0;
  let total = Infinity;

  while (offset < total) {
    const res = await api.listParts({
      filter,
      q,
      limit: FETCH_PAGE_SIZE,
      offset,
    });
    const batch = res.items || [];
    total = Number(res.total || 0);
    if (batch.length === 0) break;
    all.push(...batch);
    offset += batch.length;
  }

  return all;
}

export function AdminBulkUpdatePage() {
  const [targetType, setTargetType] = useState<TargetType>('filter');
  const [filter, setFilter] = useState('NO_PRICE');
  const [codesText, setCodesText] = useState('');

  // Name / Text filter state
  const [nameFilterField, setNameFilterField] = useState<NameField>('name_ar');
  const [nameMatchMode, setNameMatchMode] = useState<NameMatchMode>('contains');
  const [nameQuery, setNameQuery] = useState('');
  const [strictLetters, setStrictLetters] = useState(true);

  // Model selector state
  const [modelsList, setModelsList] = useState<ModelSummary[]>([]);
  const [modelsLoaded, setModelsLoaded] = useState(false);
  const [modelsLoading, setModelsLoading] = useState(false);
  const [modelSearch, setModelSearch] = useState('');
  const [selectedModelId, setSelectedModelId] = useState<string>('');

  // Action fields (name rename / replace)
  const [nameEditMode, setNameEditMode] = useState<NameEditMode>('');
  const [nameEditField, setNameEditField] = useState<NameField>('name_ar');
  const [nameNewValue, setNameNewValue] = useState('');
  const [nameReplaceScope, setNameReplaceScope] = useState<NameReplaceScope>('anywhere');
  const [nameReplaceFind, setNameReplaceFind] = useState('');
  const [nameReplaceWith, setNameReplaceWith] = useState('');

  // Action fields (price / tax / status / substitute)
  const [fixedPrice, setFixedPrice] = useState('');
  const [deltaPct, setDeltaPct] = useState('');
  const [taxRate, setTaxRate] = useState('');
  const [status, setStatus] = useState('');
  const [linkSub, setLinkSub] = useState('');

  // Preview state
  const [hasPreviewed, setHasPreviewed] = useState(false);
  const [previewItems, setPreviewItems] = useState<PartSummary[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [visibleLimit, setVisibleLimit] = useState(PREVIEW_LIMIT);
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
    setVisibleLimit(PREVIEW_LIMIT);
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

  const handleNameFilterFieldChange = (field: NameField) => {
    setNameFilterField(field);
    setStrictLetters(field === 'name_ar');
    resetPreview();
  };

  const handleNameEditModeChange = (mode: NameEditMode) => {
    const wasEmpty = nameEditMode === '';
    setNameEditMode(mode);
    if (mode !== '' && wasEmpty && targetType === 'name') {
      setNameEditField(nameFilterField);
    }
    if (mode === 'replace' && targetType === 'name' && !nameReplaceFind && nameQuery.trim()) {
      setNameReplaceFind(nameQuery.trim());
      if (nameMatchMode === 'starts_with') setNameReplaceScope('start');
      else if (nameMatchMode === 'ends_with') setNameReplaceScope('end');
      else setNameReplaceScope('anywhere');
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
      if (
        m.aliases &&
        m.aliases.some(
          (a) => a.toLowerCase().includes(q) || (qNorm && normalizeCode(a).includes(qNorm))
        )
      ) {
        return true;
      }
      return false;
    });
  }, [modelsList, modelSearch]);

  const buildStandardActionObject = () => {
    const action: Record<string, unknown> = {};
    if (fixedPrice !== '') action.fixed_price = Number(fixedPrice);
    if (deltaPct !== '') action.price_delta_pct = Number(deltaPct);
    if (taxRate !== '') action.tax_rate_pct = Number(taxRate);
    if (status !== '') action.status = status;
    if (linkSub.trim() !== '') action.link_substitute = normalizeCode(linkSub);
    return action;
  };

  const hasNameAction =
    (nameEditMode === 'set' && nameNewValue.trim() !== '') ||
    (nameEditMode === 'replace' && nameReplaceFind !== '');

  const hasStandardAction =
    fixedPrice !== '' ||
    deltaPct !== '' ||
    taxRate !== '' ||
    status !== '' ||
    linkSub.trim() !== '';

  const hasAnyAction = hasNameAction || hasStandardAction;

  const handlePreview = async () => {
    setBusy(true);
    setMessage('');
    setErrorMsg('');
    setMissingCodes([]);
    setTruncatedCodesCount(0);
    setExcludedCodes(new Set());
    setPreviewSearch('');
    setVisibleLimit(PREVIEW_LIMIT);

    try {
      if (targetType === 'filter') {
        const res = await api.listParts({ filter, limit: PREVIEW_LIMIT, offset: 0 });
        setPreviewItems(res.items || []);
        setTotalCount(Number(res.total || 0));
        setHasPreviewed(true);
      } else if (targetType === 'name') {
        const trimmed = nameQuery.trim();
        if (!trimmed) {
          setErrorMsg('يرجى كتابة كلمة أو حرف للبحث في أسماء القطع.');
          return;
        }
        // Check whether backend Arabic/code normalizer keeps anything from query
        const hasSearchableChars =
          nameFilterField === 'name_ar'
            ? normalizeArabicLoose(trimmed).length > 0
            : trimmed.replace(/[^a-zA-Z0-9]/g, '').length > 0;

        const candidates = await fetchAllFilteredParts(
          'ALL',
          hasSearchableChars ? trimmed : ''
        );

        const matched = candidates.filter((p) => {
          const val = nameFilterField === 'name_ar' ? p.name_ar : p.name_en;
          return matchesNameRule(val, trimmed, nameFilterField, nameMatchMode, strictLetters);
        });

        setPreviewItems(matched);
        setTotalCount(matched.length);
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

  const filteredPreviewItems = useMemo(() => {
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

  const displayedPreviewItems = useMemo(
    () => filteredPreviewItems.slice(0, visibleLimit),
    [filteredPreviewItems, visibleLimit]
  );

  const allFilteredVisibleSelected =
    filteredPreviewItems.length > 0 &&
    filteredPreviewItems.every((p) => !excludedCodes.has(p.part_code));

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
      if (allFilteredVisibleSelected) {
        filteredPreviewItems.forEach((p) => next.add(p.part_code));
      } else {
        filteredPreviewItems.forEach((p) => next.delete(p.part_code));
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

    const arEdit =
      nameEditField === 'name_ar'
        ? computeEditedText(
            p.name_ar,
            nameEditMode,
            nameNewValue,
            nameReplaceFind,
            nameReplaceWith,
            nameReplaceScope,
            'name_ar',
            strictLetters
          )
        : { text: p.name_ar, changed: false, emptyBlocked: false };

    const enEdit =
      nameEditField === 'name_en'
        ? computeEditedText(
            p.name_en,
            nameEditMode,
            nameNewValue,
            nameReplaceFind,
            nameReplaceWith,
            nameReplaceScope,
            'name_en',
            strictLetters
          )
        : { text: p.name_en, changed: false, emptyBlocked: false };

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
      newNameAr: arEdit.text,
      nameArChanged: arEdit.changed,
      newNameEn: enEdit.text,
      nameEnChanged: enEdit.changed,
      emptyNameBlocked: arEdit.emptyBlocked || enEdit.emptyBlocked,
    };
  };

  const handleApply = async () => {
    setMessage('');
    setErrorMsg('');

    if (!hasAnyAction) {
      setErrorMsg(
        'يرجى إدخال تعديل واحد على الأقل (تعديل الاسم، سعر ثابت، نسبة زيادة/خصم، ضريبة، حالة، أو بديل) قبل التطبيق.'
      );
      return;
    }

    if (effectiveTargetCount === 0) {
      setErrorMsg('لا توجد قطع محددة لتطبيق التعديل عليها.');
      return;
    }

    setBusy(true);
    try {
      let updatedNameCount = 0;
      let updatedStandardCount = 0;

      if (hasNameAction) {
        const nameTargets = isAllWithinFilterUncheckedNone
          ? await fetchAllFilteredParts(filter, '')
          : selectedItems;

        const nameRows: Array<Record<string, unknown>> = [];
        for (const p of nameTargets) {
          const diff = computeAfter(p);
          if (diff.nameArChanged || diff.nameEnChanged) {
            const row: Record<string, unknown> = { part_code: p.part_code };
            if (diff.nameArChanged) row.name_ar = diff.newNameAr;
            if (diff.nameEnChanged) row.name_en = diff.newNameEn;
            nameRows.push(row);
          }
        }

        if (nameRows.length === 0 && !hasStandardAction) {
          setErrorMsg('لا توجد قطع سيتغير اسمها حسب الإعدادات الحالية.');
          return;
        }

        for (let i = 0; i < nameRows.length; i += UPSERT_BATCH_SIZE) {
          const chunk = nameRows.slice(i, i + UPSERT_BATCH_SIZE);
          const res = await api.bulkUpsert(chunk, false);
          updatedNameCount += Number(res.updated || 0) + Number(res.added || 0);
        }
      }

      if (hasStandardAction) {
        const action = buildStandardActionObject();
        let payload: Record<string, unknown>;

        if (isAllWithinFilterUncheckedNone) {
          if (filter === 'HAS_SUB') {
            const allItems = await fetchAllFilteredParts('HAS_SUB', '');
            payload = {
              dry_run: false,
              part_codes: allItems.map((i) => i.part_code),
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
        updatedStandardCount = Number(r.updated ?? effectiveTargetCount);
      }

      const finalCount = Math.max(updatedNameCount, updatedStandardCount);
      const details: string[] = [];
      if (hasNameAction && updatedNameCount > 0) details.push(`تحديث الاسم لـ ${updatedNameCount} قطعة`);
      if (hasStandardAction && updatedStandardCount > 0)
        details.push(`تطبيق تعديلات السعر/الحالة/البديل لـ ${updatedStandardCount} قطعة`);

      setMessage(
        `تم التنفيذ بنجاح (${details.length > 0 ? details.join(' و ') : `${finalCount} قطعة`}) مع إنشاء نسخة احتياطية تلقائية قبل التعديل.`
      );
      resetPreview();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر تطبيق التعديل الجماعي');
    } finally {
      setBusy(false);
    }
  };

  const normalizedSubPreview = linkSub.trim() ? normalizeCode(linkSub) : '';
  const hasMoreRowsToShow = filteredPreviewItems.length > visibleLimit;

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
              className={`btn-base ${targetType === 'name' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => handleTargetTypeChange('name')}
            >
              حسب الاسم / النص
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

          {targetType === 'name' && (
            <div className="space-y-3 max-w-3xl">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">البحث في</label>
                  <select
                    className="field-input"
                    value={nameFilterField}
                    onChange={(e) => handleNameFilterFieldChange(e.target.value as NameField)}
                  >
                    <option value="name_ar">الوصف العربي</option>
                    <option value="name_en">الوصف الإنجليزي</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">نوع المطابقة</label>
                  <select
                    className="field-input"
                    value={nameMatchMode}
                    onChange={(e) => {
                      setNameMatchMode(e.target.value as NameMatchMode);
                      resetPreview();
                    }}
                  >
                    <option value="contains">يحتوي على</option>
                    <option value="exact">مطابقة تامة</option>
                    <option value="starts_with">يبدأ بـ</option>
                    <option value="ends_with">ينتهي بـ</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">الكلمة أو الحرف</label>
                  <input
                    type="text"
                    className={`field-input ${nameFilterField === 'name_en' ? 'code-ltr' : ''}`}
                    value={nameQuery}
                    onChange={(e) => {
                      setNameQuery(e.target.value);
                      resetPreview();
                    }}
                    placeholder={
                      nameFilterField === 'name_ar'
                        ? 'مثال: طلمبه أو ه'
                        : 'مثال: Pump'
                    }
                  />
                </div>
              </div>

              <label
                className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer"
                style={{ color: 'var(--text-primary)' }}
              >
                <input
                  type="checkbox"
                  checked={strictLetters}
                  onChange={(e) => {
                    setStrictLetters(e.target.checked);
                    resetPreview();
                  }}
                  style={{ width: '16px', height: '16px', cursor: 'pointer' }}
                />
                <span>
                  {nameFilterField === 'name_ar'
                    ? 'تمييز دقيق بين الحروف (مثل ه / ة و أ / ا)'
                    : 'مطابقة حالة الأحرف (A / a)'}
                </span>
              </label>
            </div>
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

        {/* Name rename / text replace section */}
        <div className="space-y-3 pt-4" style={{ borderTop: '1px solid var(--border-subtle)' }}>
          <div className="text-sm font-bold">تعديل الاسم (الوصف العربي / الإنجليزي)</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">طريقة تعديل الاسم</label>
              <select
                className="field-input"
                value={nameEditMode}
                onChange={(e) => handleNameEditModeChange(e.target.value as NameEditMode)}
              >
                <option value="">بدون تغيير</option>
                <option value="set">تعيين اسم جديد بالكامل</option>
                <option value="replace">استبدال نص داخل الاسم</option>
              </select>
            </div>

            {nameEditMode !== '' && (
              <div>
                <label className="block text-xs font-semibold mb-1">الحقل المطلوب تعديله</label>
                <select
                  className="field-input"
                  value={nameEditField}
                  onChange={(e) => setNameEditField(e.target.value as NameField)}
                >
                  <option value="name_ar">الوصف العربي</option>
                  <option value="name_en">الوصف الإنجليزي</option>
                </select>
              </div>
            )}

            {nameEditMode === 'set' && (
              <div>
                <label className="block text-xs font-semibold mb-1">الاسم الجديد</label>
                <input
                  type="text"
                  className={`field-input ${nameEditField === 'name_en' ? 'code-ltr' : ''}`}
                  value={nameNewValue}
                  onChange={(e) => setNameNewValue(e.target.value)}
                  placeholder={nameEditField === 'name_ar' ? 'مثال: طلمبة' : 'مثال: Drain Pump'}
                />
              </div>
            )}

            {nameEditMode === 'replace' && (
              <>
                <div>
                  <label className="block text-xs font-semibold mb-1">مكان الاستبدال</label>
                  <select
                    className="field-input"
                    value={nameReplaceScope}
                    onChange={(e) => setNameReplaceScope(e.target.value as NameReplaceScope)}
                  >
                    <option value="anywhere">في أي مكان بالاسم</option>
                    <option value="start">في بداية الاسم فقط</option>
                    <option value="end">في نهاية الاسم فقط</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">النص المراد استبداله</label>
                  <input
                    type="text"
                    className={`field-input ${nameEditField === 'name_en' ? 'code-ltr' : ''}`}
                    value={nameReplaceFind}
                    onChange={(e) => setNameReplaceFind(e.target.value)}
                    placeholder={nameEditField === 'name_ar' ? 'مثال: طلمبه أو ه' : 'مثال: Old'}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">النص البديل</label>
                  <input
                    type="text"
                    className={`field-input ${nameEditField === 'name_en' ? 'code-ltr' : ''}`}
                    value={nameReplaceWith}
                    onChange={(e) => setNameReplaceWith(e.target.value)}
                    placeholder={nameEditField === 'name_ar' ? 'مثال: طلمبة أو ة' : 'مثال: New'}
                  />
                </div>
              </>
            )}
          </div>
        </div>

        <div className="space-y-3 pt-4" style={{ borderTop: '1px solid var(--border-subtle)' }}>
          <div className="text-sm font-bold">التعديلات المطلوب تطبيقها (الأسعار والحالة والبدائل)</div>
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
              {targetType === 'filter' && totalCount > previewItems.length && (
                <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                  عرض أول <strong className="num-tabular">{previewItems.length}</strong> من أصل{' '}
                  <strong className="num-tabular">{totalCount}</strong> قطعة؛ عند عدم إلغاء تحديد أي صف سيتم تطبيق التعديل على كل الـ{' '}
                  <strong className="num-tabular">{totalCount}</strong> قطعة، أو عند إلغاء تحديد صف معين يُطبق فقط على المحدد من القائمة الظاهرة.
                </div>
              )}
              {targetType !== 'filter' && filteredPreviewItems.length > visibleLimit && (
                <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                  يتم عرض أول <strong className="num-tabular">{displayedPreviewItems.length}</strong> من أصل{' '}
                  <strong className="num-tabular">{filteredPreviewItems.length}</strong> قطعة مطابقة (والتعديل يُطبق على كل القطع المحددة).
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
                  onChange={(e) => {
                    setPreviewSearch(e.target.value);
                    setVisibleLimit(PREVIEW_LIMIT);
                  }}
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
            <>
              <div className="overflow-x-auto">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th style={{ width: '44px', textAlign: 'center' }}>
                        <input
                          type="checkbox"
                          checked={allFilteredVisibleSelected}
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
                    {displayedPreviewItems.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="text-center py-6 text-sm" style={{ color: 'var(--text-secondary)' }}>
                          لا توجد نتائج مطابقة لكلمة البحث داخل المعاينة.
                        </td>
                      </tr>
                    ) : (
                      displayedPreviewItems.map((p) => {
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
                              <div className="space-y-0.5 min-w-[220px]">
                                {diff.nameArChanged ? (
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span
                                      className="line-through text-xs"
                                      style={{ color: 'var(--text-secondary)' }}
                                    >
                                      {p.name_ar || 'فارغ'}
                                    </span>
                                    <ArrowLeft size={14} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
                                    <strong style={{ color: 'var(--accent-primary)' }}>
                                      {diff.newNameAr}
                                    </strong>
                                  </div>
                                ) : p.name_ar && p.name_ar.trim() ? (
                                  <div className="font-medium" style={{ color: 'var(--text-primary)' }}>
                                    {p.name_ar}
                                  </div>
                                ) : (
                                  <span className="badge badge-warning">بدون وصف عربي</span>
                                )}

                                {diff.nameEnChanged ? (
                                  <div className="flex flex-wrap items-center gap-1.5 justify-end">
                                    <span
                                      className="text-xs code-ltr line-through"
                                      style={{ color: 'var(--text-secondary)' }}
                                    >
                                      {p.name_en || 'empty'}
                                    </span>
                                    <ArrowLeft size={14} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
                                    <strong
                                      className="text-xs code-ltr"
                                      style={{ color: 'var(--accent-primary)' }}
                                    >
                                      {diff.newNameEn}
                                    </strong>
                                  </div>
                                ) : (
                                  p.name_en && (
                                    <div
                                      className="text-xs code-ltr text-right"
                                      style={{ color: 'var(--text-secondary)' }}
                                    >
                                      {p.name_en}
                                    </div>
                                  )
                                )}

                                {diff.emptyNameBlocked && (
                                  <div className="text-xs font-medium" style={{ color: 'var(--status-warning)' }}>
                                    لا يمكن تفريغ الاسم بالكامل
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

              {hasMoreRowsToShow && (
                <div
                  className="p-3 text-center"
                  style={{ borderTop: '1px solid var(--border-subtle)' }}
                >
                  <button
                    type="button"
                    className="btn-base btn-secondary"
                    onClick={() => setVisibleLimit(filteredPreviewItems.length)}
                  >
                    عرض باقي النتائج ({filteredPreviewItems.length - visibleLimit})
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
