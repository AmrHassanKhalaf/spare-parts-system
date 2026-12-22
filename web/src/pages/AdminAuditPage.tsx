import React, { useEffect, useState } from 'react';
import { api, AuditLogItem, PriceHistoryItem } from '../lib/api';
import { formatDate, formatMoney } from '../lib/format';

export function AdminAuditPage() {
  const [tab, setTab] = useState<'audit' | 'prices'>('audit');
  const [q, setQ] = useState('');
  const [logs, setLogs] = useState<AuditLogItem[]>([]);
  const [prices, setPrices] = useState<PriceHistoryItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    const load = async () => {
      try {
        if (tab === 'audit') {
          const r = await api.listAuditLogs('ALL', q);
          setLogs(r.items);
        } else {
          const r = await api.listPriceHistory(q);
          setPrices(r.items);
        }
      } finally {
        setLoading(false);
      }
    };
    const t = window.setTimeout(() => { void load(); }, 180);
    return () => window.clearTimeout(t);
  }, [tab, q]);

  return (
    <div className="space-y-4">
      <h1 className="font-bold" style={{ fontSize: 'var(--text-xl)' }}>سجل التعديلات وتاريخ الأسعار</h1>

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={`btn-base ${tab === 'audit' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setTab('audit')}>
          سجل التعديلات العام
        </button>
        <button type="button" className={`btn-base ${tab === 'prices' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setTab('prices')}>
          تاريخ الأسعار
        </button>
        <input className="field-input sm:w-64 mr-auto" placeholder="بحث بالكود أو المستخدم..." value={q} onChange={(e) => setQ(e.target.value)} />
      </div>

      <div className="app-surface overflow-x-auto">
        {loading ? (
          <div className="p-4 space-y-2">{Array.from({ length: 5 }).map((_, i) => <div key={i} className="skeleton" style={{ height: '40px' }} />)}</div>
        ) : tab === 'audit' ? (
          logs.length === 0 ? (
            <div className="p-8 text-center text-sm text-muted">لا توجد سجلات تعديل بعد.</div>
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th>التاريخ</th>
                  <th>المستخدم</th>
                  <th>العملية</th>
                  <th>الكيان</th>
                  <th>المعرّف</th>
                  <th>التفاصيل</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((l) => (
                  <tr key={l.id}>
                    <td className="text-xs whitespace-nowrap">{formatDate(l.at)}</td>
                    <td className="text-sm">{l.user_name || '—'}</td>
                    <td><span className="badge">{l.action}</span></td>
                    <td className="code-ltr text-xs">{l.entity}</td>
                    <td className="code-ltr text-xs">{l.entity_id || '—'}</td>
                    <td className="code-ltr text-xs text-muted max-w-xs truncate">
                      {l.new_data ? JSON.stringify(l.new_data) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )
        ) : prices.length === 0 ? (
          <div className="p-8 text-center text-sm text-muted">لا توجد تغييرات أسعار مسجلة بعد.</div>
        ) : (
          <table className="data-table">
            <thead>
              <tr>
                <th>التاريخ</th>
                <th>كود القطعة</th>
                <th>السعر القديم</th>
                <th>السعر الجديد</th>
                <th>الضريبة</th>
                <th>دفعة جماعية</th>
              </tr>
            </thead>
            <tbody>
              {prices.map((h) => (
                <tr key={h.id}>
                  <td className="text-xs whitespace-nowrap">{formatDate(h.changed_at)}</td>
                  <td className="code-ltr font-semibold">{h.part_code}</td>
                  <td className="num-tabular">{formatMoney(h.old_price)}</td>
                  <td className="num-tabular font-semibold">{formatMoney(h.new_price)}</td>
                  <td className="num-tabular text-xs">{h.old_tax ?? '—'}% ← {h.new_tax ?? '—'}%</td>
                  <td className="code-ltr text-xs">{h.batch_id ? h.batch_id.slice(0, 8) : 'فردي'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
