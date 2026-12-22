import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Copy, Plus, Search, Upload } from 'lucide-react';
import { api, ModelSummary } from '../lib/api';
import { formatNumber } from '../lib/format';

export function AdminModelsPage() {
  const [models, setModels] = useState<ModelSummary[]>([]);
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  // Create model form
  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState('');
  const [newBrand, setNewBrand] = useState<'TOSHIBA' | 'MIDEA' | 'OTHER'>('TOSHIBA');
  const [newType, setNewType] = useState('غسالة أمامية');

  // Clone sibling form
  const [cloneSource, setCloneSource] = useState<ModelSummary | null>(null);
  const [cloneName, setCloneName] = useState('');
  const [cloneColor, setCloneColor] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      const res = await api.listModels('ALL', q);
      setModels(res.items);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const t = window.setTimeout(() => { void load(); }, 180);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await api.createModel({ model_name: newName, brand: newBrand, product_type: newType });
      setMessage(`تم إضافة الموديل ${newName}`);
      setNewName('');
      setShowCreate(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'فشل إضافة الموديل');
    }
  };

  const handleClone = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cloneSource) return;
    setError('');
    try {
      const res = await api.cloneSiblingModel({
        source_model_id: cloneSource.id,
        new_model_name: cloneName,
        color_variant: cloneColor,
      });
      setMessage(`تم إنشاء ${res.model.model_name} ونسخ ${res.copied_parts} قطعة من ${cloneSource.model_name}`);
      setCloneSource(null);
      setCloneName('');
      setCloneColor('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'فشل النسخ');
    }
  };

  const handleDrawingUpload = async (modelId: number, file: File | undefined) => {
    if (!file) return;
    setError('');
    try {
      await api.uploadModelDrawing(modelId, file);
      setMessage('تم رفع الرسمة التفكيكية بنجاح');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'فشل رفع الرسمة');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-bold" style={{ fontSize: 'var(--text-xl)' }}>إدارة الموديلات والرسومات ({formatNumber(models.length)})</h1>
        <button type="button" className="btn-base btn-primary" onClick={() => setShowCreate((v) => !v)}>
          <Plus size={16} strokeWidth={1.75} />
          <span>إضافة موديل</span>
        </button>
      </div>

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

      {showCreate && (
        <form onSubmit={handleCreate} className="app-surface p-4 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
          <div>
            <label className="block text-xs font-semibold mb-1">اسم الموديل *</label>
            <input className="field-input code-ltr" value={newName} onChange={(e) => setNewName(e.target.value)} required />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">الماركة</label>
            <select className="field-input" value={newBrand} onChange={(e) => setNewBrand(e.target.value as 'TOSHIBA' | 'MIDEA' | 'OTHER')}>
              <option value="TOSHIBA">TOSHIBA</option>
              <option value="MIDEA">MIDEA</option>
              <option value="OTHER">أخرى</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">النوع</label>
            <input className="field-input" value={newType} onChange={(e) => setNewType(e.target.value)} />
          </div>
          <button type="submit" className="btn-base btn-primary">حفظ الموديل</button>
        </form>
      )}

      {cloneSource && (
        <form onSubmit={handleClone} className="app-surface p-4 space-y-3" style={{ borderColor: 'var(--accent-primary)' }}>
          <div className="font-bold text-sm">نسخ قطع من موديل شقيق: <span className="code-ltr">{cloneSource.model_name}</span> ({cloneSource.parts_count} قطعة)</div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input className="field-input code-ltr" placeholder="اسم الموديل الجديد (مثلاً WK)" value={cloneName} onChange={(e) => setCloneName(e.target.value)} required />
            <input className="field-input code-ltr" placeholder="رمز اللون (مثال: WK)" value={cloneColor} onChange={(e) => setCloneColor(e.target.value)} />
            <div className="flex gap-2">
              <button type="submit" className="btn-base btn-primary flex-1">نسخ وإنشاء</button>
              <button type="button" className="btn-base btn-secondary" onClick={() => setCloneSource(null)}>إلغاء</button>
            </div>
          </div>
        </form>
      )}

      <div className="app-surface p-3 relative">
        <Search size={16} strokeWidth={1.75} className="absolute top-1/2 -translate-y-1/2 pointer-events-none" style={{ right: '24px', color: 'var(--text-secondary)' }} />
        <input className="field-input" style={{ paddingRight: '38px' }} placeholder="ابحث عن موديل..." value={q} onChange={(e) => setQ(e.target.value)} />
      </div>

      <div className="app-surface overflow-x-auto">
        {loading ? (
          <div className="p-4 space-y-2">{Array.from({ length: 6 }).map((_, i) => <div key={i} className="skeleton" style={{ height: '44px' }} />)}</div>
        ) : (
          <table className="data-table">
            <thead>
              <tr>
                <th>الموديل</th>
                <th>الماركة</th>
                <th>النوع</th>
                <th>القطع</th>
                <th>الرسومات</th>
                <th>إجراءات</th>
              </tr>
            </thead>
            <tbody>
              {models.slice(0, 150).map((m) => (
                <tr key={m.id}>
                  <td>
                    <Link to={`/models/${m.id}`} className="code-ltr font-semibold underline" style={{ color: 'var(--accent-primary)' }}>
                      {m.model_name}
                    </Link>
                    {m.aliases && m.aliases.length > 0 && (
                      <div className="text-xs text-muted code-ltr">بدائل الاسم: {m.aliases.slice(0, 2).join(', ')}</div>
                    )}
                  </td>
                  <td>{m.brand}</td>
                  <td>{m.product_type}</td>
                  <td className="num-tabular">{formatNumber(m.parts_count)}</td>
                  <td className="num-tabular">{m.drawings_count ?? 0}</td>
                  <td>
                    <div className="flex items-center gap-2">
                      <label className="btn-base btn-secondary cursor-pointer" style={{ minHeight: '36px', padding: '0 10px' }}>
                        <Upload size={14} strokeWidth={1.75} />
                        <span>رفع رسمة</span>
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => handleDrawingUpload(m.id, e.target.files?.[0])}
                        />
                      </label>
                      <button
                        type="button"
                        className="btn-base btn-secondary"
                        style={{ minHeight: '36px', padding: '0 10px' }}
                        onClick={() => {
                          setCloneSource(m);
                          setCloneName(m.model_name);
                        }}
                      >
                        <Copy size={14} strokeWidth={1.75} />
                        <span>نسخ لون</span>
                      </button>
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
