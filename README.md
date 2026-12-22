# نظام البحث وإدارة قطع الغيار والرسومات التفكيكية (TOSHIBA / MIDEA)

نظام ويب عربي (`RTL`) خفيف وسريع لإدارة قطع الغيار والرسومات التفكيكية، مبني بالكامل بلغة **TypeScript** ليعمل محلياً الآن، وجاهز للنشر مباشرة على **Vercel + Supabase + GitHub**.

## 1. التشغيل المحلي (Local Mode)

1. اضغط مرتين على **`start-local.bat`** (أو شغّل الأمرين التاليين في نافذتين):
   ```powershell
   # نافذة 1 — الخادم المحلي (API + Media + Snapshots)
   cd local-api
   npm.cmd run dev

   # نافذة 2 — الواجهة (React + Vite)
   cd web
   npm.cmd run dev
   ```
2. افتح المتصفح على: `http://localhost:5173`

### حسابات التجربة المحلية:
| الدور | البريد | كلمة المرور | الصلاحيات |
|---|---|---|---|
| مدير النظام (`admin`) | `admin@local.test` | `Admin@123` | تحكم كامل + أسعار + جماعي + مستخدمين + نسخ احتياطي |
| فني (بالأسعار) | `tech@local.test` | `Tech@123` | بحث + عرض + أسعار + تصدير (بدون تعديل أو فلاتر نواقص) |
| فني (بدون أسعار) | `tech-noprice@local.test` | `Tech@123` | بحث + عرض فقط (الأسعار محجوبة من الخادم بـ `null`) |

## 2. مخرجات تنظيف البيانات (المرحلة 0 — ETL)
- الملف النظيف للمراجعة: `etl/output/Exploded_View_Master_Clean.xlsx`
- تقرير التنظيف و50 عينة تدقيق: `etl/output/import_report.xlsx`
- الرسومات المحوّلة إلى WebP (الأصل + مصغرات): `etl/output/media/drawings/`
- لإعادة تشغيل التنظيف في أي وقت: `cd etl && npm.cmd run start`

## 3. الاختبارات الآلية
```powershell
cd local-api
npm.cmd run test
```

## 4. خطوات النشر السحابي لاحقاً (Supabase + GitHub + Vercel)
1. **Supabase:**
   - أنشئ مشروعاً جديداً، وأغلق خيار **Enable Sign-ups** من `Authentication -> Providers`.
   - شغّل ملفات التهجير بالترتيب داخل **SQL Editor**:
     - `supabase/migrations/001_schema.sql`
     - `supabase/migrations/002_security_rpcs_triggers.sql`
   - انشر دالة إدارة المستخدمين: `supabase functions deploy admin-users`
   - انسخ `etl/.env.example` إلى `etl/.env` وضع `SUPABASE_URL` و`SUPABASE_SERVICE_ROLE_KEY` ثم شغّل `cd etl && npm.cmd run load`.
   - أنشئ حساب الأدمن الأول من Supabase Auth وأضف صفاً له في جدول `profiles` بـ `role = 'admin'`.
2. **GitHub + Daily Backup:**
   - ارفع المستودع إلى GitHub وأضف Secret باسم `SUPABASE_DB_URL` لتفعيل `pg_dump` اليومي (`.github/workflows/daily-backup.yml`) والذي يمنع أيضاً توقف المشروع المجاني بعد 7 أيام خمول.
3. **Vercel:**
   - اربط مجلد `web/` كـ Root Directory في Vercel.
   - أضف متغيري البيئة:
     - `VITE_SUPABASE_URL`
     - `VITE_SUPABASE_ANON_KEY`
   - ملف `web/vercel.json` جاهز لتوجيه المسارات (`SPA rewrites`) لمنع أخطاء `404` عند Refresh.
