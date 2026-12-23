import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ImagePlus,
  MessageCircle,
  Save,
  Trash2,
} from 'lucide-react';
import { api } from '../lib/api';
import { convertBlobToWebpPair } from '../lib/images';
import { buildWhatsAppUrl, useAppSettings } from '../lib/settings';

export function AdminSettingsPage() {
  const { settings, refreshSettings } = useAppSettings();

  const [branchTitleEn, setBranchTitleEn] = useState(settings.branch_title_en);
  const [branchTitleAr, setBranchTitleAr] = useState(settings.branch_title_ar);
  const [adminLeadName, setAdminLeadName] = useState(settings.admin_lead_name);
  const [supervisorName, setSupervisorName] = useState(settings.supervisor_name);
  const [supportWhatsapp, setSupportWhatsapp] = useState(settings.support_whatsapp);
  const [showTeamBanner, setShowTeamBanner] = useState(settings.show_team_banner);
  const [teamBannerCaption, setTeamBannerCaption] = useState(settings.team_banner_caption);
  const [teamBannerUrl, setTeamBannerUrl] = useState<string | null>(settings.team_banner_url);

  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    setBranchTitleEn(settings.branch_title_en);
    setBranchTitleAr(settings.branch_title_ar);
    setAdminLeadName(settings.admin_lead_name);
    setSupervisorName(settings.supervisor_name);
    setSupportWhatsapp(settings.support_whatsapp);
    setShowTeamBanner(settings.show_team_banner);
    setTeamBannerCaption(settings.team_banner_caption);
    setTeamBannerUrl(settings.team_banner_url);
  }, [settings]);

  const handleBannerUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setErrorMsg('');
    setMessage('');
    try {
      const { full } = await convertBlobToWebpPair(file, 1400, 400);
      const url = await api.uploadTeamBanner(full);
      setTeamBannerUrl(url);
      setShowTeamBanner(true);
      setMessage('تم تجهيز صورة البانر بنجاح. اضغط «حفظ الإعدادات» لتطبيقها لجميع المستخدمين.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر رفع صورة البانر');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg('');
    setMessage('');
    try {
      await api.updateAppSettings({
        branch_title_en: branchTitleEn.trim() || 'Minya Branch — Spare Parts & Exploded View System',
        branch_title_ar: branchTitleAr.trim() || 'نظام قطع الغيار والرسومات التفكيكية — فرع المنيا',
        admin_lead_name: adminLeadName.trim(),
        supervisor_name: supervisorName.trim(),
        support_whatsapp: supportWhatsapp.trim(),
        show_team_banner: showTeamBanner,
        team_banner_caption: teamBannerCaption.trim(),
        team_banner_url: teamBannerUrl,
      });
      await refreshSettings();
      setMessage('تم حفظ الإعدادات وهوية الفرع وتحديثها فوراً في جميع الشاشات.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر حفظ الإعدادات');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-bold" style={{ fontSize: 'var(--text-xl)' }}>
          الإعدادات والهوية
        </h1>
        <a
          href={buildWhatsAppUrl(supportWhatsapp)}
          target="_blank"
          rel="noopener noreferrer"
          className="whatsapp-btn"
          style={{ minHeight: '38px' }}
        >
          <MessageCircle size={16} strokeWidth={1.75} />
          <span>تجربة زر واتساب</span>
        </a>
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

      <form onSubmit={handleSave} className="app-surface p-5 space-y-6">
        {/* Identity & Titles */}
        <div className="space-y-3">
          <h2 className="text-sm font-bold">هوية الفرع والعناوين الرئيسية</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold mb-1">العنوان الرئيسي بالإنجليزية</label>
              <input
                type="text"
                className="field-input code-ltr"
                value={branchTitleEn}
                onChange={(e) => setBranchTitleEn(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">العنوان الفرعي بالعربية</label>
              <input
                type="text"
                className="field-input"
                value={branchTitleAr}
                onChange={(e) => setBranchTitleAr(e.target.value)}
                required
              />
            </div>
          </div>
        </div>

        {/* Operations & Support */}
        <div className="space-y-3 pt-5" style={{ borderTop: '1px solid var(--border-subtle)' }}>
          <div>
            <h2 className="text-sm font-bold">فريق الإدارة والتشغيل والدعم</h2>
            <p className="text-xs mt-1" style={{ color: 'var(--text-secondary)' }}>
              تظهر هذه البيانات في شاشة الدخول والصفحة الرئيسية والفوتر (دون إدراج أسماء أو صور الفنيين).
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold mb-1 code-ltr text-right">
                Administration &amp; System Lead
              </label>
              <input
                type="text"
                className="field-input code-ltr"
                value={adminLeadName}
                onChange={(e) => setAdminLeadName(e.target.value)}
                placeholder="Tarek Hassan Khalaf"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1 code-ltr text-right">
                Supervision (اسم السوبرفايزر)
              </label>
              <input
                type="text"
                className="field-input"
                value={supervisorName}
                onChange={(e) => setSupervisorName(e.target.value)}
                placeholder="اتركه فارغاً لإخفائه مؤقتاً"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">رقم الدعم الفني / واتساب</label>
              <input
                type="text"
                className="field-input code-ltr"
                value={supportWhatsapp}
                onChange={(e) => setSupportWhatsapp(e.target.value)}
                placeholder="01005502597"
                required
              />
            </div>
          </div>
        </div>

        {/* Team Banner */}
        <div className="space-y-4 pt-5" style={{ borderTop: '1px solid var(--border-subtle)' }}>
          <div>
            <h2 className="text-sm font-bold">بانر الفريق (اختياري)</h2>
            <p className="text-xs mt-1" style={{ color: 'var(--text-secondary)' }}>
              مساحة اختيارية لعرض صورة جماعية/مجمعة لفريق المكتب والمخزن (الإدارة، السوبرفايزر، الاستقبال، المخزن).
            </p>
          </div>

          <label className="inline-flex items-center gap-2 text-sm font-medium cursor-pointer">
            <input
              type="checkbox"
              checked={showTeamBanner}
              onChange={(e) => setShowTeamBanner(e.target.checked)}
              style={{ width: '16px', height: '16px', cursor: 'pointer' }}
            />
            <span>إظهار بانر الفريق في شاشة الدخول والصفحة الرئيسية</span>
          </label>

          <div className="max-w-xl">
            <label className="block text-xs font-semibold mb-1">وصف البانر (يظهر أسفل الصورة)</label>
            <input
              type="text"
              className="field-input"
              value={teamBannerCaption}
              onChange={(e) => setTeamBannerCaption(e.target.value)}
              placeholder="فريق الإدارة والتشغيل والمخزن — فرع المنيا"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="btn-base btn-secondary cursor-pointer">
              <ImagePlus size={16} strokeWidth={1.75} />
              <span>{uploading ? 'جاري تجهيز الصورة...' : 'رفع صورة بانر الفريق'}</span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={handleBannerUpload}
                disabled={uploading}
              />
            </label>

            {teamBannerUrl && (
              <button
                type="button"
                className="btn-base btn-danger"
                onClick={() => {
                  setTeamBannerUrl(null);
                  setShowTeamBanner(false);
                }}
              >
                <Trash2 size={16} strokeWidth={1.75} />
                <span>إزالة الصورة</span>
              </button>
            )}
          </div>

          {teamBannerUrl && (
            <div className="app-surface overflow-hidden max-w-2xl">
              <img
                src={teamBannerUrl}
                alt={teamBannerCaption || 'معاينة بانر الفريق'}
                className="w-full object-cover"
                style={{ maxHeight: '280px' }}
              />
              {teamBannerCaption && (
                <div
                  className="px-4 py-2 text-xs text-center"
                  style={{ color: 'var(--text-secondary)', borderTop: '1px solid var(--border-subtle)' }}
                >
                  {teamBannerCaption}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="pt-4 flex justify-end" style={{ borderTop: '1px solid var(--border-subtle)' }}>
          <button type="submit" className="btn-base btn-primary" disabled={saving || uploading}>
            <Save size={16} strokeWidth={1.75} />
            <span>{saving ? 'جاري الحفظ...' : 'حفظ الإعدادات'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
