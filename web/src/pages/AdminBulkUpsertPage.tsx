import React, { useState } from 'react';
import { CheckCircle2, Download, FileSpreadsheet, Upload } from 'lucide-react';
import { api, BulkUpsertResult } from '../lib/api';
import { downloadBulkUpsertTemplate, exportRowsToExcel, parseSpreadsheetFile } from '../lib/excel';

export function AdminBulkUpsertPage() {
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [fileName, setFileName] = useState('');
  const [preview, setPreview] = useState<BulkUpsertResult | null>(null);
  const [result, setResult] = useState<BulkUpsertResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setError('');
    setResult(null);
    setBusy(true);
    try {
      const parsed = await parseSpreadsheetFile(file);
      if (!parsed.length) {
        setError('الملف فارغ أو لا يحتوي على صفوف بيانات.');
        return;
      }
      setFileName(file.name);
      setRows(parsed);
      const dry = await api.bulkUpsert(parsed, true);
      setPreview(dry);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر قراءة الملف');
    } finally {
      setBusy(false);
    }
  };

  const handleCommit = async () => {
    if (!rows.length) return;
    setError('');
    setBusy(true);
    try {
      const committed = await api.bulkUpsert(rows, false);
      setResult(committed);
      setPreview(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'فشل تنفيذ الاستيراد');
    } finally {
      setBusy(false);
    }
  };

  const downloadReport = (r: BulkUpsertResult) => {
    exportRowsToExcel(
      r.preview.map((p) => ({
        Row: p.row,
        Part_Code: p.part_code,
        Action: p.action,
        Details: p.details,
      })),
      `import_report_${new Date().toISOString().slice(0, 10)}.xlsx`,
      'Report',
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="font-bold" style={{ fontSize: 'var(--text-xl)' }}>الاستيراد الجماعي (Excel / CSV Upsert)</h1>
          <p className="text-xs text-muted mt-1">
            يدعم الأعمدة الأساسية (Part_Code, Price_Before_Tax, Tax_Rate_Pct, Name_AR, Name_EN) والاختيارية (Customer_Model, QTY, EX_ID, Substitute).
          </p>
        </div>
        <button type="button" className="btn-base btn-secondary" onClick={downloadBulkUpsertTemplate}>
          <Download size={16} strokeWidth={1.75} />
          <span>تحميل القالب</span>
        </button>
      </div>

      {error && (
        <div className="p-3 text-sm" style={{ backgroundColor: 'var(--status-danger-bg)', color: 'var(--status-danger)', border: '1px solid var(--status-danger)', borderRadius: 'var(--radius-sm)' }}>
          {error}
        </div>
      )}

      <label
        className="app-surface flex flex-col items-center justify-center p-8 text-center gap-2 cursor-pointer"
        style={{ borderStyle: 'dashed', borderWidth: '2px' }}
      >
        <Upload size={28} strokeWidth={1.5} style={{ color: 'var(--accent-primary)' }} />
        <div className="font-semibold text-sm">
          {fileName ? `الملف المختار: ${fileName} (${rows.length} صف)` : 'اضغط لاختيار ملف Excel (.xlsx) أو CSV'}
        </div>
        <div className="text-xs text-muted">سيتم عرض معاينة (Dry Run) قبل أي تعديل على البيانات</div>
        <input
          type="file"
          accept=".xlsx,.xls,.csv"
          className="hidden"
          onChange={(e) => handleFile(e.target.files?.[0])}
        />
      </label>

      {busy && <div className="p-4 app-surface text-sm text-center">جاري المعالجة...</div>}

      {preview && !busy && (
        <section className="app-surface overflow-hidden">
          <div className="p-4 flex flex-wrap items-center justify-between gap-3" style={{ borderBottom: '1px solid var(--border-subtle)', backgroundColor: 'var(--bg-canvas)' }}>
            <div className="flex flex-wrap gap-3 text-sm font-semibold">
              <span>نتيجة المعاينة (لم يتم الحفظ بعد):</span>
              <span className="badge badge-accent">تحديث: {preview.updated}</span>
              <span className="badge badge-success">إضافة: {preview.added}</span>
              <span className={preview.errors.length > 0 ? 'badge badge-danger' : 'badge'}>
                أخطاء: {preview.errors.length}
              </span>
            </div>
            <div className="flex gap-2">
              <button type="button" className="btn-base btn-secondary" onClick={() => { setPreview(null); setRows([]); setFileName(''); }}>
                إلغاء
              </button>
              <button type="button" className="btn-base btn-primary" onClick={handleCommit}>
                <FileSpreadsheet size={16} strokeWidth={1.75} />
                <span>إنشاء نسخة احتياطية وتنفيذ ({preview.updated + preview.added} صف)</span>
              </button>
            </div>
          </div>

          <div className="overflow-x-auto" style={{ maxHeight: '420px' }}>
            <table className="data-table">
              <thead className="sticky top-0">
                <tr>
                  <th>صف</th>
                  <th>الكود</th>
                  <th>الإجراء</th>
                  <th>التفاصيل</th>
                </tr>
              </thead>
              <tbody>
                {preview.preview.map((p) => (
                  <tr key={p.row}>
                    <td className="num-tabular">{p.row}</td>
                    <td className="code-ltr">{p.part_code || '(فارغ)'}</td>
                    <td>
                      <span
                        className={
                          p.action === 'error'
                            ? 'badge badge-danger'
                            : p.action === 'insert'
                              ? 'badge badge-success'
                              : 'badge badge-accent'
                        }
                      >
                        {p.action === 'error' ? 'خطأ' : p.action === 'insert' ? 'إضافة' : 'تحديث'}
                      </span>
                    </td>
                    <td className="text-sm">{p.details}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {result && !busy && (
        <section
          className="p-5 space-y-3"
          style={{ backgroundColor: 'var(--status-success-bg)', border: '1px solid var(--status-success)', borderRadius: 'var(--radius-lg)' }}
        >
          <div className="flex items-center gap-2 font-bold" style={{ color: 'var(--status-success)' }}>
            <CheckCircle2 size={20} strokeWidth={1.75} />
            <span>تم تنفيذ الاستيراد الجماعي وحفظ نسخة احتياطية تلقائية بنجاح</span>
          </div>
          <div className="flex flex-wrap gap-3 text-sm">
            <span>تم تحديث: <strong>{result.updated}</strong></span>
            <span>تمت إضافة: <strong>{result.added}</strong></span>
            <span>أخطاء تم تخطيها: <strong>{result.errors.length}</strong></span>
          </div>
          <button type="button" className="btn-base btn-secondary" onClick={() => downloadReport(result)}>
            <Download size={16} strokeWidth={1.75} />
            <span>تحميل تقرير النتيجة Excel</span>
          </button>
        </section>
      )}
    </div>
  );
}
