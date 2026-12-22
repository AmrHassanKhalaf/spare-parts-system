import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Database,
  FileSpreadsheet,
  FolderArchive,
  History,
  Settings2,
  ShieldAlert,
  SlidersHorizontal,
  Users,
  Wrench,
} from 'lucide-react';
import { api, DashboardStats } from '../lib/api';
import { formatNumber } from '../lib/format';

export function AdminDashboardPage() {
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .getStats()
      .then(setStats)
      .finally(() => setLoading(false));
  }, []);

  const metrics = [
    { label: 'الموديلات', value: stats?.total_models, tone: '' },
    { label: 'أكواد القطع الفريدة', value: stats?.total_parts, tone: '' },
    { label: 'روابط موديل-قطعة', value: stats?.total_links, tone: '' },
    { label: 'قطع بدون سعر', value: stats?.no_price, tone: 'warning' },
    { label: 'قطع بدون وصف عربي', value: stats?.no_ar, tone: 'warning' },
    { label: 'قطع بدون صورة', value: stats?.no_img, tone: '' },
    { label: 'موديلات بدون رسمة', value: stats?.models_without_drawing, tone: 'warning' },
    { label: 'بنود المراجعة المفتوحة', value: stats?.open_reviews, tone: 'danger' },
  ];

  const shortcuts = [
    { to: '/admin/bulk-upsert', label: 'الاستيراد الجماعي (Excel / CSV)', desc: 'تحديث الأسعار وإضافة أكواد جديدة مع معاينة Dry Run ونسخة احتياطية تلقائية', icon: FileSpreadsheet },
    { to: '/admin/bulk-update', label: 'التعديل الجماعي بالفلاتر', desc: 'تطبيق سعر أو نسبة زيادة/خصم أو ضريبة على مجموعة قطع دفعة واحدة', icon: SlidersHorizontal },
    { to: '/admin/zip-images', label: 'رفع الصور المجمّع (ZIP)', desc: 'ربط صور مسماة بالأكواد مع تحويلها إلى WebP وتوليد مصغرات تلقائياً', icon: FolderArchive },
    { to: '/admin/parts', label: 'إدارة القطع', desc: 'إضافة وتعديل فردي ومباشر للأوصاف والأسعار والضرائب والبدائل', icon: Wrench },
    { to: '/admin/models', label: 'إدارة الموديلات والرسومات', desc: 'الأسماء البديلة، رفع رسومات، ونسخ قطع من موديل شقيق', icon: Settings2 },
    { to: '/admin/review', label: 'قائمة مراجعة جودة البيانات', desc: 'معالجة القطع اليتيمة والترجمات المشكوك فيها والرسومات المفقودة', icon: ShieldAlert },
    { to: '/admin/users', label: 'المستخدمين والصلاحيات', desc: 'إنشاء حسابات، تعطيل فوري، والتحكم في رؤية الأسعار والتصدير', icon: Users },
    { to: '/admin/audit', label: 'سجل التعديلات وتاريخ الأسعار', desc: 'مراجعة كل تعديل وتغير سعر بالوقت والمستخدم', icon: History },
    { to: '/admin/backups', label: 'النسخ الاحتياطي والاسترجاع', desc: 'إنشاء لقطة فورية، تحميل، واسترجاع البيانات بضغطة زر', icon: Database },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-bold" style={{ fontSize: 'var(--text-xl)', lineHeight: 'var(--lh-xl)' }}>
          لوحة التحكم
        </h1>
        <Link to="/admin/bulk-upsert" className="btn-base btn-primary">
          <FileSpreadsheet size={16} strokeWidth={1.75} />
          <span>استيراد أسعار Excel</span>
        </Link>
      </div>

      <section className="app-surface overflow-hidden">
        <div className="grid grid-cols-2 sm:grid-cols-4">
          {metrics.map((m, i) => (
            <div
              key={m.label}
              className="p-4"
              style={{
                borderLeft: i % 4 !== 3 ? '1px solid var(--border-subtle)' : 'none',
                borderBottom: i < 4 ? '1px solid var(--border-subtle)' : 'none',
              }}
            >
              <div className="text-xs font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
                {m.label}
              </div>
              {loading ? (
                <div className="skeleton" style={{ height: '32px', width: '72px' }} />
              ) : (
                <div
                  className="font-bold num-tabular"
                  style={{
                    fontSize: 'var(--text-2xl)',
                    lineHeight: 'var(--lh-2xl)',
                    color:
                      m.tone === 'danger'
                        ? 'var(--status-danger)'
                        : m.tone === 'warning'
                          ? 'var(--status-warning)'
                          : 'var(--text-primary)',
                  }}
                >
                  {formatNumber(m.value)}
                </div>
              )}
            </div>
          ))}
        </div>
      </section>

      <section>
        <h2 className="text-sm font-bold mb-3" style={{ color: 'var(--text-secondary)' }}>
          أدوات الإدارة
        </h2>
        <div className="app-surface divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
          {shortcuts.map((s) => {
            const Icon = s.icon;
            return (
              <Link
                key={s.to}
                to={s.to}
                className="flex items-start gap-3 p-4 hover:bg-[var(--bg-canvas)] transition-colors"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <Icon size={19} strokeWidth={1.75} className="shrink-0 mt-0.5" style={{ color: 'var(--accent-primary)' }} />
                <div>
                  <div className="font-semibold text-sm">{s.label}</div>
                  <div className="text-xs text-muted mt-0.5">{s.desc}</div>
                </div>
              </Link>
            );
          })}
        </div>
      </section>
    </div>
  );
}
