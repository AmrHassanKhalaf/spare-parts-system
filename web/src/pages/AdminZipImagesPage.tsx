import React, { useState } from 'react';
import JSZip from 'jszip';
import { FolderArchive, Upload } from 'lucide-react';
import { api } from '../lib/api';
import { normalizePartFileName } from '../lib/format';
import { convertBlobToWebpPair } from '../lib/images';

interface ZipReportRow {
  filename: string;
  part_code: string;
  status: 'linked' | 'not_found' | 'unsupported' | 'error';
  details: string;
}

const VALID_EXTS = /\.(png|jpe?g|webp|bmp|gif)$/i;

export function AdminZipImagesPage() {
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');
  const [report, setReport] = useState<ZipReportRow[]>([]);

  const handleZip = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setReport([]);
    const out: ZipReportRow[] = [];

    try {
      const zip = await JSZip.loadAsync(file);
      const entries = Object.values(zip.files).filter((e) => !e.dir && !e.name.includes('__MACOSX'));

      for (let i = 0; i < entries.length; i++) {
        const entry = entries[i];
        setProgress(`جاري معالجة ${i + 1} / ${entries.length}: ${entry.name}`);
        const code = normalizePartFileName(entry.name);

        if (!VALID_EXTS.test(entry.name)) {
          out.push({ filename: entry.name, part_code: code, status: 'unsupported', details: 'صيغة غير مدعومة' });
          continue;
        }

        try {
          const blob = await entry.async('blob');
          const { full, thumb } = await convertBlobToWebpPair(blob, 1200, 300);
          await api.uploadPartImage(code, full, thumb);
          out.push({ filename: entry.name, part_code: code, status: 'linked', details: 'تم التحويل إلى WebP والربط' });
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          const notFound = msg.includes('غير موجود') || msg.includes('NOT_FOUND');
          out.push({
            filename: entry.name,
            part_code: code,
            status: notFound ? 'not_found' : 'error',
            details: msg,
          });
        }
      }
      setReport(out);
    } finally {
      setBusy(false);
      setProgress('');
    }
  };

  const linked = report.filter((r) => r.status === 'linked').length;
  const notFound = report.filter((r) => r.status === 'not_found').length;
  const failed = report.filter((r) => r.status === 'unsupported' || r.status === 'error').length;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-bold" style={{ fontSize: 'var(--text-xl)' }}>رفع الصور المجمّع (ZIP)</h1>
        <p className="text-xs text-muted mt-1">
          ارفع ملف ZIP يحتوي صوراً مسماة بأكواد القطع (مثال: 12138000070095.png). يتم التحويل إلى WebP وتوليد المصغرات في المتصفح قبل الرفع.
        </p>
      </div>

      <label className="app-surface flex flex-col items-center justify-center p-8 text-center gap-2 cursor-pointer" style={{ borderStyle: 'dashed', borderWidth: '2px' }}>
        <FolderArchive size={30} strokeWidth={1.5} style={{ color: 'var(--accent-primary)' }} />
        <div className="font-semibold text-sm flex items-center gap-2">
          <Upload size={16} strokeWidth={1.75} />
          <span>اختر ملف ZIP للصور</span>
        </div>
        <input type="file" accept=".zip" className="hidden" disabled={busy} onChange={(e) => handleZip(e.target.files?.[0])} />
      </label>

      {busy && <div className="app-surface p-4 text-sm font-medium">{progress}</div>}

      {report.length > 0 && (
        <section className="app-surface overflow-hidden">
          <div className="p-4 flex flex-wrap gap-3 text-sm" style={{ borderBottom: '1px solid var(--border-subtle)', backgroundColor: 'var(--bg-canvas)' }}>
            <span className="badge badge-success">تم ربطها: {linked}</span>
            <span className="badge badge-warning">أكواد غير موجودة: {notFound}</span>
            <span className={failed > 0 ? 'badge badge-danger' : 'badge'}>أخطاء / غير مدعومة: {failed}</span>
          </div>
          <div className="overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th>اسم الملف</th>
                  <th>الكود المطابق</th>
                  <th>الحالة</th>
                  <th>التفاصيل</th>
                </tr>
              </thead>
              <tbody>
                {report.map((r, i) => (
                  <tr key={i}>
                    <td className="code-ltr text-xs">{r.filename}</td>
                    <td className="code-ltr font-semibold">{r.part_code}</td>
                    <td>
                      <span
                        className={
                          r.status === 'linked'
                            ? 'badge badge-success'
                            : r.status === 'not_found'
                              ? 'badge badge-warning'
                              : 'badge badge-danger'
                        }
                      >
                        {r.status === 'linked' ? 'تم الربط' : r.status === 'not_found' ? 'غير موجود' : 'فشل'}
                      </span>
                    </td>
                    <td className="text-sm">{r.details}</td>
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
