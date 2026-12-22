import React, { useEffect, useState } from 'react';
import { Database, Download, RotateCcw } from 'lucide-react';
import { api, SnapshotItem } from '../lib/api';
import { formatDate, formatNumber } from '../lib/format';

export function AdminBackupsPage() {
  const [items, setItems] = useState<SnapshotItem[]>([]);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmId, setConfirmId] = useState<number | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const load = async () => {
    setItems(await api.listBackups());
  };

  useEffect(() => {
    void load();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await api.createBackup(reason.trim() || 'نسخة احتياطية يدوية');
      setReason('');
      setMessage('تم إنشاء النسخة الاحتياطية بنجاح');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'فشل إنشاء النسخة');
    } finally {
      setBusy(false);
    }
  };

  const handleRestore = async (id: number) => {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await api.restoreBackup(id);
      setConfirmId(null);
      setMessage('تم استرجاع النسخة الاحتياطية بنجاح');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'فشل الاسترجاع');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <h1 className="font-bold" style={{ fontSize: 'var(--text-xl)' }}>النسخ الاحتياطي والاسترجاع</h1>

      {message && (
        <div className="p-3 text-sm" style={{ backgroundColor: 'var(--status-success-bg)', color: 'var(--status-success)', border: '1px solid var(--status-success)', borderRadius: 'var(--radius-sm)' }}>
          {message}
        </div>
      )}
      {error && (
        <div className="p-3 text-sm" style={{ backgroundColor: 'var(--status-danger-bg)', color: 'var(--status-danger)', border: '1px solid var(--status-danger)', borderRadius: 'var(--radius-sm)' }}>
          {error}
        </div>
      )}

      <form onSubmit={handleCreate} className="app-surface p-4 flex flex-col sm:flex-row gap-2">
        <input className="field-input flex-1" placeholder="سبب النسخة (مثال: قبل تحديث قائمة أسعار ديسمبر)" value={reason} onChange={(e) => setReason(e.target.value)} />
        <button type="submit" className="btn-base btn-primary" disabled={busy}>
          <Database size={16} strokeWidth={1.75} />
          <span>إنشاء نسخة الآن</span>
        </button>
      </form>

      <div className="app-surface overflow-x-auto">
        {items.length === 0 ? (
          <div className="p-8 text-center text-sm text-muted">لا توجد نسخ محفوظة بعد. يتم حفظ نسخة تلقائياً قبل أي استيراد أو تعديل جماعي.</div>
        ) : (
          <table className="data-table">
            <thead>
              <tr>
                <th>#</th>
                <th>التاريخ</th>
                <th>السبب</th>
                <th>الموديلات / القطع / الروابط</th>
                <th>إجراءات</th>
              </tr>
            </thead>
            <tbody>
              {items.map((s) => (
                <tr key={s.id}>
                  <td className="num-tabular">{s.id}</td>
                  <td className="text-xs whitespace-nowrap">{formatDate(s.created_at)}</td>
                  <td className="text-sm">{s.reason}</td>
                  <td className="num-tabular text-xs">
                    {formatNumber(s.stats.models)} / {formatNumber(s.stats.parts)} / {formatNumber(s.stats.model_parts)}
                  </td>
                  <td>
                    <div className="flex items-center gap-2">
                      <a href={api.downloadBackupUrl(s.id)} className="btn-base btn-secondary" style={{ minHeight: '34px', padding: '0 10px' }}>
                        <Download size={14} strokeWidth={1.75} />
                        <span>تحميل</span>
                      </a>
                      {confirmId === s.id ? (
                        <>
                          <button type="button" className="btn-base btn-danger" style={{ minHeight: '34px', padding: '0 10px' }} onClick={() => handleRestore(s.id)} disabled={busy}>
                            تأكيد الاسترجاع
                          </button>
                          <button type="button" className="btn-base btn-ghost" style={{ minHeight: '34px', padding: '0 8px' }} onClick={() => setConfirmId(null)}>
                            إلغاء
                          </button>
                        </>
                      ) : (
                        <button type="button" className="btn-base btn-secondary" style={{ minHeight: '34px', padding: '0 10px' }} onClick={() => setConfirmId(s.id)}>
                          <RotateCcw size={14} strokeWidth={1.75} />
                          <span>استرجاع</span>
                        </button>
                      )}
                    </div>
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
