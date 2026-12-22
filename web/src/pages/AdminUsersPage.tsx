import React, { useEffect, useState } from 'react';
import { KeyRound, Plus, UserCheck, UserX } from 'lucide-react';
import { api, UserPermissions, UserProfile } from '../lib/api';

export function AdminUsersPage() {
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAdd, setShowAdd] = useState(false);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<'admin' | 'technician'>('technician');
  const [resetId, setResetId] = useState<string | null>(null);
  const [newPass, setNewPass] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      setUsers(await api.listUsers());
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setMessage('');
    try {
      await api.createUser({
        full_name: fullName,
        email,
        password,
        role,
        permissions: { can_view_prices: true, can_export: true, can_view_gaps: false },
      });
      setMessage(`تم إنشاء حساب ${email}`);
      setFullName('');
      setEmail('');
      setPassword('');
      setShowAdd(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'فشل إنشاء المستخدم');
    }
  };

  const togglePermission = async (u: UserProfile, key: keyof UserPermissions) => {
    setError('');
    try {
      await api.updateUser(u.id, {
        permissions: { ...u.permissions, [key]: !u.permissions[key] },
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تعديل الصلاحية');
    }
  };

  const toggleActive = async (u: UserProfile) => {
    setError('');
    setMessage('');
    try {
      await api.updateUser(u.id, { is_active: !u.is_active });
      setMessage(u.is_active ? `تم تعطيل حساب ${u.full_name} فوراً` : `تم تفعيل حساب ${u.full_name}`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تغيير حالة الحساب');
    }
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetId) return;
    setError('');
    try {
      await api.resetUserPassword(resetId, newPass);
      setMessage('تم تغيير كلمة المرور بنجاح');
      setResetId(null);
      setNewPass('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'فشل إعادة تعيين كلمة المرور');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-bold" style={{ fontSize: 'var(--text-xl)' }}>إدارة المستخدمين والصلاحيات</h1>
        <button type="button" className="btn-base btn-primary" onClick={() => setShowAdd((v) => !v)}>
          <Plus size={16} strokeWidth={1.75} />
          <span>إضافة مستخدم</span>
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

      {showAdd && (
        <form onSubmit={handleCreate} className="app-surface p-4 grid grid-cols-1 sm:grid-cols-5 gap-3 items-end">
          <div>
            <label className="block text-xs font-semibold mb-1">الاسم الكامل</label>
            <input className="field-input" value={fullName} onChange={(e) => setFullName(e.target.value)} required />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">البريد الإلكتروني</label>
            <input type="email" className="field-input code-ltr" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">كلمة المرور</label>
            <input type="password" minLength={6} className="field-input code-ltr" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">الدور</label>
            <select className="field-input" value={role} onChange={(e) => setRole(e.target.value as 'admin' | 'technician')}>
              <option value="technician">فني (عرض فقط)</option>
              <option value="admin">أدمن (تحكم كامل)</option>
            </select>
          </div>
          <button type="submit" className="btn-base btn-primary">إنشاء الحساب</button>
        </form>
      )}

      {resetId && (
        <form onSubmit={handleReset} className="app-surface p-4 flex flex-wrap items-end gap-3" style={{ borderColor: 'var(--accent-primary)' }}>
          <div>
            <label className="block text-xs font-semibold mb-1">كلمة المرور الجديدة</label>
            <input type="password" minLength={6} className="field-input code-ltr" value={newPass} onChange={(e) => setNewPass(e.target.value)} required />
          </div>
          <button type="submit" className="btn-base btn-primary">حفظ كلمة المرور</button>
          <button type="button" className="btn-base btn-secondary" onClick={() => setResetId(null)}>إلغاء</button>
        </form>
      )}

      <div className="app-surface overflow-x-auto">
        {loading ? (
          <div className="p-4 space-y-2">{Array.from({ length: 4 }).map((_, i) => <div key={i} className="skeleton" style={{ height: '46px' }} />)}</div>
        ) : (
          <table className="data-table">
            <thead>
              <tr>
                <th>الاسم</th>
                <th>البريد</th>
                <th>الدور</th>
                <th>الحالة</th>
                <th>رؤية الأسعار</th>
                <th>التصدير</th>
                <th>فلاتر النواقص</th>
                <th>إجراءات</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => {
                const isAdm = u.role === 'admin';
                return (
                  <tr key={u.id}>
                    <td className="font-semibold">{u.full_name}</td>
                    <td className="code-ltr text-xs">{u.email}</td>
                    <td>
                      <span className={isAdm ? 'badge badge-accent' : 'badge'}>
                        {isAdm ? 'أدمن' : 'فني'}
                      </span>
                    </td>
                    <td>
                      <span className={u.is_active ? 'badge badge-success' : 'badge badge-danger'}>
                        {u.is_active ? 'نشط' : 'معطّل'}
                      </span>
                    </td>
                    <td>
                      <input
                        type="checkbox"
                        checked={isAdm || u.permissions.can_view_prices}
                        disabled={isAdm}
                        onChange={() => togglePermission(u, 'can_view_prices')}
                        aria-label="رؤية الأسعار"
                      />
                    </td>
                    <td>
                      <input
                        type="checkbox"
                        checked={isAdm || u.permissions.can_export}
                        disabled={isAdm}
                        onChange={() => togglePermission(u, 'can_export')}
                        aria-label="التصدير"
                      />
                    </td>
                    <td>
                      <input
                        type="checkbox"
                        checked={isAdm || u.permissions.can_view_gaps}
                        disabled={isAdm}
                        onChange={() => togglePermission(u, 'can_view_gaps')}
                        aria-label="فلاتر النواقص"
                      />
                    </td>
                    <td>
                      <div className="flex items-center gap-1">
                        <button type="button" className="btn-base btn-secondary" style={{ minHeight: '34px', padding: '0 8px' }} onClick={() => setResetId(u.id)} title="إعادة تعيين كلمة المرور">
                          <KeyRound size={14} strokeWidth={1.75} />
                        </button>
                        <button
                          type="button"
                          className={`btn-base ${u.is_active ? 'btn-danger' : 'btn-secondary'}`}
                          style={{ minHeight: '34px', padding: '0 10px', fontSize: 'var(--text-xs)' }}
                          onClick={() => toggleActive(u)}
                        >
                          {u.is_active ? <UserX size={14} strokeWidth={1.75} /> : <UserCheck size={14} strokeWidth={1.75} />}
                          <span>{u.is_active ? 'تعطيل' : 'تفعيل'}</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
