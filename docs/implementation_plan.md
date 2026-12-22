# الخطة النهائية (المُراجعة والمكتملة 100%): نظام البحث وإدارة قطع الغيار والرسومات التفكيكية

## 1. القرارات النهائية

| البند | القرار |
|---|---|
| مصدر البيانات | بناء سكريبت **ETL** من الملفات الأصلية الـ 3 مباشرة — قابل لإعادة التشغيل ومُوثّق، ويُنتج نسخة Excel نظيفة للمراجعة قبل الرفع. |
| الأسعار والضريبة | **جنيه مصري**. ضريبة افتراضية **14%** قابلة للتعديل لكل قطعة أو جماعياً. العرض يشمل: **السعر قبل الضريبة**، **نسبة الضريبة**، **قيمة الضريبة**، و**السعر بعد الضريبة**. |
| المستخدمين والصلاحيات | **أدمنز متعددون** (إدارة كاملة + إدارة حسابات وصلاحيات الفنيين) + **فنيون** (قراءة فقط، بصلاحيات تفصيلية يحددها الأدمن مع تفعيل/تعطيل فوري). |
| الاستضافة | **Frontend على Vercel** + **Backend على Supabase** + الكود على GitHub. |
| لغة البرمجة الموحدة | **TypeScript بالكامل** (للـ Frontend والـ ETL والـ Edge Function) — بيئة تشغيل واحدة فقط (**Node.js**) بدون الحاجة لتثبيت Python. |
| الصور والرسومات | الاعتماد على **الرسومات التفكيكية للموديل + رقم القطعة (`EX_ID`)** مع دعم رفع صور قطع مستقبلاً عبر ZIP. الـ 3D والنقاط التفاعلية في مراحل قادمة. |
| اللغة | **عربي فقط** حالياً، مع عزل جميع النصوص في ملف ترجمة واحد (`src/i18n/ar.json`) لتسهيل إضافة الإنجليزي لاحقاً بدون إعادة كتابة. |
| الربط المستقبلي (ERP) | تصميم المفاتيح (`part_code`) وجداول منفصلة قابلة للربط المباشر مع المخزون/ERP في الإصدار القادم. |

> [!WARNING]
> تذكير: خطة **Vercel Hobby المجانية** مخصصة للاستخدام غير التجاري وفق شروط Vercel. يمكن البدء بها للتجربة ثم الترقية إلى Vercel Pro (\$20/شهر) أو النقل إلى Cloudflare Pages (مجاني وتجاري) في 5 دقائق بنفس الكود.

---

## 2. البنية التقنية الكاملة (Architecture)

```mermaid
flowchart LR
    U["المتصفح / الموبايل<br/>(أدمن / فني)"] --> FE["Frontend (React + Vite + TS)<br/>Vercel (+ vercel.json SPA rewrites)"]
    FE -->|"supabase-js + JWT"| AUTH["Supabase Auth<br/>(Sign-up مقفول)"]
    FE -->|"RPC + Secure Views"| DB["Supabase Postgres<br/>RLS + Column Security + pg_trgm + normalize_ar"]
    FE -->|"Signed URLs"| ST["Supabase Storage (Private)<br/>drawings / parts / backups"]
    FE -->|"إدارة المستخدمين"| EF["Edge Function<br/>admin-users"]
    EF --> AUTH
    ETL["ETL محلي (Node.js/TS)<br/>تشغيل مرة واحدة"] -->|"service_role (.env محلي)"| DB
    ETL --> ST
    GH["GitHub Actions<br/>pg_dump يومي"] --> DB
```

### قرارات معمارية حاسمة (تُغلق ثغرات الخطة المجانية)
1. **حماية حقيقية للأسعار وتعطيل الحساب على مستوى قاعدة البيانات (وليس الواجهة فقط):**
   - في Postgres، الـ RLS يعمل على مستوى الصفوف لا الأعمدة؛ لذلك لو أعطينا الفني `SELECT` مباشر على جدول `parts` سيقدر يقرأ الأسعار من الـ Console.
   - **الحل الدقيق:** سحب صلاحية `SELECT` المباشر على جدول `parts` (وعلى أعمدة الأسعار) من `authenticated` و`anon`، وإتاحة كل القراءات عبر **Views / RPCs بنظام `SECURITY DEFINER`** تتحقق داخلياً من:
     1. أن المستخدم مسجل دخول ومُفعّل (`profiles.is_active = true`) — فلو تم تعطيل فني يُحظر فوراً حتى قبل انتهاء صلاحية الـ JWT.
     2. أن له صلاحية رؤية الأسعار (`role = 'admin'` أو `permissions->>'can_view_prices' = 'true'`) وإلا ترجع أعمدة السعر (`price_before_tax`, `tax_rate_pct`, `tax_amount`, `price_after_tax`) بقيمة `NULL`.
2. **توليد المصغرات محلياً وفي المتصفح (بدلاً من Image Transformations):**
   - ميزة Image Transformations في Supabase متاحة في **خطة Pro فقط** وليست في الخطة المجانية.
   - **الحل الدقيق:** سكريبت الـ ETL يحوّل الـ 96 رسمة (مع معالجة ملف `.emf` وفحص ملف `.bin` المستخرجين من الملف الثالث) إلى **نسخة WebP عالية الجودة + نسخة مصغّرة Thumbnail WebP** قبل الرفع (يقلص الحجم من ~53MB إلى ~12–15MB من أصل 1GB مجاني). وعند رفع صور جديدة عبر ZIP من المتصفح، يتم توليد المصغرات تلقائياً في المتصفح عبر `<canvas>` قبل الرفع.
3. **خصوصية الصور (Private Buckets):**
   - الـ Buckets (`drawings`, `parts`, `backups`) تكون **Private** بالكامل مع RLS يسمح بالقراءة للمستخدمين المُفعّلين (`is_active = true`) فقط عبر **Signed URLs** مؤقتة.
4. **نسخ احتياطي واسترجاع فعلي داخل التطبيق (بدون سيرفر Backend):**
   - لا يمكن تشغيل `pg_dump` من المتصفح؛ لذا نعتمد نظام **نسخ مزدوج**:
     - **داخل التطبيق (فوري):** جدول `backup_snapshots` + bucket خاص `backups` + دالتان `create_backup_snapshot(reason)` و `restore_backup_snapshot(snapshot_id)` تحفظان لقطة JSON مضغوطة للجداول الأساسية قبل أي استيراد/تعديل جماعي أو بضغطة زر "نسخة الآن" في لوحة الأدمن، مع إمكانية **التحميل** و**الاسترجاع بضغطة زر** داخل Transaction واحدة (والاحتفاظ بآخر 10 لقطات لتوفير المساحة).
     - **خارجي يومي (Disaster Recovery):** Workflow في **GitHub Actions** ينفّذ `pg_dump` يومياً ويحفظه خارج Supabase — **ويمنع أيضاً توقف مشروع Supabase المجاني بعد 7 أيام خمول!**
5. **إعداد التوجيه على Vercel (`vercel.json`):**
   - إضافة قاعدة `rewrites` لتحويل كل المسارات (`/(.*) -> /index.html`) حتى لا تظهر صفحة `404` عند عمل Refresh داخل `/models/:id` أو `/parts/:code`.

---

## 3. الأدوار والصلاحيات التفصيلية

| الصلاحية | أدمن (`admin`) | فني (`technician`) | قابلة للتحكم لكل فني؟ |
|---|---|---|---|
| تسجيل الدخول (عندما `is_active = true`) | ✅ | ✅ | ✅ (تعطيل فوري) |
| البحث وعرض الموديلات والقطع والرسومات والبدائل | ✅ | ✅ | — |
| رؤية الأسعار (`can_view_prices`) | ✅ | ✅ (افتراضي) | ✅ (محمية من الـ DB) |
| التصدير Excel/CSV وطباعة قائمة تسعير (`can_export`) | ✅ | ✅ (افتراضي) | ✅ |
| رؤية فلاتر النواقص (`can_view_gaps`) | ✅ | ❌ (افتراضي) | ✅ |
| التعديل/الإضافة الفردية والجماعية ورفع ZIP | ✅ | ❌ | ❌ |
| قائمة مراجعة جودة البيانات (`review_queue`) | ✅ | ❌ | ❌ |
| إدارة المستخدمين + إعادة تعيين كلمة المرور | ✅ | ❌ | ❌ |
| سجل التعديلات وتاريخ الأسعار والنسخ الاحتياطي | ✅ | ❌ | ❌ |

- **Sign-up مغلق** في إعدادات Supabase Auth؛ الأدمن فقط ينشئ الحسابات عبر Edge Function **`admin-users`** التي تدعم:
  - إنشاء مستخدم جديد، تعديل الدور والصلاحيات (`permissions`)، تفعيل/تعطيل الحساب (`is_active`)، إعادة تعيين كلمة المرور، مع **حماية تمنع إزالة أو تعطيل آخر أدمن نشط**.

---

## 4. هيكل قاعدة البيانات (Postgres / Supabase)

```mermaid
erDiagram
    models ||--o{ model_aliases : "أسماء بديلة"
    models ||--o{ model_parts : "يحتوي"
    models ||--o{ model_drawings : "رسومات"
    parts ||--o{ model_parts : "يركب على"
    parts ||--o{ part_substitutes : "بدائل"
    parts ||--o{ price_history : "تاريخ السعر"
    profiles ||--o{ audit_logs : "عدّل"
    profiles ||--o{ backup_snapshots : "أنشأ"

    models {
        bigint id PK
        text model_name UK
        text model_norm UK
        text brand
        text product_type
        text model_family
        text color_variant
    }
    model_aliases {
        bigint id PK
        bigint model_id FK
        text alias_raw
        text alias_norm UK
    }
    parts {
        text part_code PK
        text name_en
        text name_ar
        text name_ar_norm "generated"
        text drawing_no
        numeric price_before_tax
        numeric tax_rate_pct "default 14"
        numeric tax_amount "generated"
        numeric price_after_tax "generated"
        text image_path
        text thumb_path
        text status "active|discontinued|under_review"
        bigint substitute_group_id
        timestamptz updated_at
        uuid updated_by
    }
    model_parts {
        bigint model_id FK
        text part_code FK
        text ex_id
        numeric qty
        text notes
    }
    model_drawings {
        bigint id PK
        bigint model_id FK
        text storage_path
        text thumb_path
        int sort_order
        jsonb hotspots "مستقبلي"
    }
    part_substitutes {
        text part_code FK
        text substitute_code FK
    }
    price_history {
        bigint id PK
        text part_code FK
        numeric old_price
        numeric new_price
        numeric old_tax
        numeric new_tax
        uuid batch_id
        timestamptz changed_at
        uuid changed_by
    }
    audit_logs {
        bigint id PK
        uuid user_id
        text action "insert|update|delete|bulk_upsert|bulk_update|restore"
        text entity
        text entity_id
        jsonb old_data
        jsonb new_data
        timestamptz at
    }
    review_queue {
        bigint id PK
        text issue_type "orphan_no_model|bad_translation|missing_ar|missing_drawing|duplicate_conflict"
        text ref_model
        text ref_part_code
        text details
        text status "open|resolved|ignored"
        timestamptz resolved_at
        uuid resolved_by
    }
    backup_snapshots {
        bigint id PK
        text reason
        text storage_path
        jsonb stats
        timestamptz created_at
        uuid created_by
    }
    profiles {
        uuid id PK
        text full_name
        text email
        text role "admin|technician"
        bool is_active
        jsonb permissions
    }
```

### تفاصيل الأداء وجودة البحث وحماية المساحة في Postgres
- **تطبيع البحث العربي (`normalize_ar`):** دالة `IMMUTABLE` توحّد (`أ إ آ → ا`، `ة → ه`، `ى → ي`، حذف التشكيل والمسافات الزائدة) وتُخزّن في عمود محسوب `name_ar_norm` مع فهرس `GIN (pg_trgm)`، بحيث البحث عن `غسالة` يجد `غساله` و`علوي` يجد `علوى` فوراً.
- **تطبيع الموديل والأكواد (`normalize_code`):** تحويل للأحرف الكبيرة، إزالة المسافات والأقواس الزائدة والشرط المائلة والسفلية (`_` `/` `-` `)` `(`)، وتحويل الأرقام العربية `٠-٩` إلى `0-9`.
- **حساب الضريبة تلقائياً (Generated Columns):**
  - `tax_amount = ROUND(price_before_tax * (tax_rate_pct / 100.0), 2)`
  - `price_after_tax = ROUND(price_before_tax + ROUND(price_before_tax * (tax_rate_pct / 100.0), 2), 2)`
- **منطق البدائل الذكي:** قيد `CHECK (part_code <> substitute_code)` + فهرس فريد على `(LEAST(part_code, substitute_code), GREATEST(part_code, substitute_code))` + إعادة حساب تلقائي لـ `substitute_group_id` (المكونات المتصلة Transitive: A↔B و B↔C ⇒ مجموعة واحدة).
- **حماية مساحة الـ 500MB في السجلات:** التعديل الفردي يسجل `old_data`/`new_data` كاملة في `audit_logs`، أما التعديل/الاستيراد الجماعي فيسجل **سجل ملخص واحد بالـ `batch_id`** في `audit_logs` + صفوف `price_history` مختصرة فقط للقطع التي تغير سعرها أو ضريبتها فعلياً.

---

## 5. قواعد تنظيف البيانات الخاصة بالملفات الثلاثة (المرحلة 0 — ETL)

بناءً على نتائج التحليل الدقيق في [analysis_report.md](file:///C:/Users/Eng%20AMR/.gemini/antigravity/brain/6be31b72-f87a-4275-8556-a1efcc75348f/analysis_report.md)، يتعامل الـ ETL مع كل حالة مكتشفة كالتالي:
1. **قراءة Streaming لملفات الـ XLSX:** قراءة `xl/worksheets/*.xml` مباشرة دون تحميل المليون صف الفارغة في شيت `Top Load` (`1,046,896` صف ترقيم فارغ).
2. **دمج الـ 15 موديل Midea المكررة (`_` مقابل `/`):** توحيدها على الاسم القياسي `/` مع تسجيل صيغة `_` في `model_aliases`.
3. **تصحيح أسماء التبويبات الشاذة والأخطاء الإملائية:** تسجيل `EG9PO32MX-S` (حرف O)، `AW-J800AUPEG(mK)`، `TW-J90S2E(WK)`، والتبويبات ذات `))` والمسافات الزائدة في `model_aliases` حتى تنجح أي عملية بحث بها.
4. **إزالة التكرارات:** إزالة الـ `11,502` صفاً المكررة تطابقاً تاماً في `related product` والـ `104` صفوف المكررة في `main data`، والبديلين الذاتيين (`12131000001014`, `12131000086050`) والصفين المكررين في `substitute`.
5. **فصل الأكواد المدمجة في خلية واحدة (`Alt+Enter`):** مثل `12138000A53395\n12138000A51754` ← تُفصل إلى كودين مرتبطين بالموديل مع ربطهما كبدائل.
6. **استرجاع الرسومات المخفية لموديلات `TW-*`:** ربط رسومات الشيتات المخفية (`[57]–[66]` و `[89]` في الملف الثالث `Midea WM Exploded View`) بموديلات الغسالات الأمامية `TW-*` التي كانت بلا صور في الشيتات الظاهرة (`[40]–[53]`)، ومعالجة ملف `.emf` وفحص ملف `.bin` ضمن الـ 96 ملف وسائط، وتسجيل الموديلات الخالية من الرسمة (مثل `DW-13F8AF(SS)-EG` الذي يحمل ملاحظة `exploded view error`) في `review_queue`.
7. **معالجة الـ 918 قطعة اليتيمة (`Customer Model = "no"`):** لا ننشئ موديلاً وهمياً باسم `"no"` ولا نحذف القطع؛ بل نضيف أكوادها في جدول `parts` (لتظل قابلة للبحث بالكود)، ونسجلها في `review_queue` ليقوم الأدمن بربطها بموديلاتها الحقيقية.
8. **دمج `Book2.xlsx` بالكامل:** إدخال موديل `AW-DUHN1600LUPEG(SK)` (الناقص تماماً من `main data`) وربط قطعه الـ 14 (التي كانت تحت `"no"`)، وتعبئة الـ 5 أوصاف `#N/A` بالقيم الصحيحة، وتسجيل تعارض الكود `17138100033052` (صف 42 و44) وتصحيح `غضاء صمامات` والمسافات الزائدة.
9. **المخرجات للمراجعة قبل الرفع:** ملف `Exploded_View_Master_Clean.xlsx` + `import_report.xlsx` + قائمة `review_queue` + مجلد الصور المُحوّلة إلى WebP (نسخة كاملة + مصغر Thumbnail).

---

## 6. الشاشات والواجهات (عربي RTL)

### شاشات البحث والعرض (للمستخدمين المصرح لهم)
1. **تسجيل الدخول** (مع رسالة واضحة لو الحساب معطّل).
2. **البحث الموحّد + الفلاتر السريعة:**
   - مربع بحث ذكي واحد يميز تلقائياً (كود قطعة / اسم موديل / وصف عربي أو إنجليزي) مع اقتراحات فورية (Autocomplete).
   - فلاتر سريعة (Chips بعدّادات، تخضع لصلاحية `can_view_gaps`): `بدون سعر (NO_PRICE)`، `بدون صورة (NO_IMG)`، `بدون وصف عربي (NO_AR)`، `لها بدائل (HAS_SUB)`.
3. **صفحة الموديل:**
   - بيانات الموديل (الماركة، النوع، العائلة، الموديلات الشقيقة بألوان أخرى `MK/SK/WK`).
   - عارض الرسمة التفكيكية التفاعلي (تكبير Zoom، تحريك Pan، تبديل بين الرسومات لو للموديل أكثر من رسمة).
   - جدول قطع الغيار السريع (Virtualized): كود القطعة، الوصف الإنجليزي، الوصف العربي، الكمية، رقم الرسم (`EX_ID`)، البدائل، الصورة المصغرة، السعر قبل الضريبة، نسبة الضريبة، **قيمة الضريبة (`tax_amount`)**، السعر بعد الضريبة *(تختفي الأعمدة المالية تماماً لو الفني ممنوع من الأسعار)*.
   - فلترة فورية داخل الجدول + زر **تصدير Excel/CSV** + زر **طباعة قائمة تسعير** (تنسيق طباعة نظيف).
4. **صفحة القطعة:**
   - جميع البيانات والأسعار (`price_before_tax`, `tax_rate_pct`, `tax_amount`, `price_after_tax`) + الصورة المصغرة.
   - **تنبيه البدائل الواضح:** ("هذا الكود بديل لـ..." / "له البدائل التالية...") مع روابط مباشرة لكل بديل.
   - جدول **جميع الموديلات التي تركب عليها القطعة**: **الموديلات المباشرة + الموديلات المرتبطة عبر البدائل** (بتمييز بصري واضح بين النوعين).

### شاشات لوحة الإدارة (للأدمن فقط)
5. **لوحة المعلومات (Dashboard):** إحصائيات فورية (عدد الموديلات، القطع، بدون سعر، بدون صورة، بدون عربي، بنود المراجعة المفتوحة).
6. **إدارة القطع:** جدول سريع مع تعديل مباشر (Inline Edit) + نموذج إضافة/تعديل قطعة كاملة (يشمل ربط موديل أو أكثر وإضافة البدائل في خطوة واحدة).
7. **إدارة الموديلات:** إضافة/تعديل موديل، إدارة الأسماء البديلة (`Aliases`)، رفع/ترتيب الرسومات التفكيكية، وميزة **نسخ قطع من موديل شقيق** (لإضافة لون جديد في ثوانٍ).
8. **الاستيراد الجماعي (Excel/CSV Upsert):**
   - تحميل قالب Excel جاهز: الأعمدة الأساسية `(Part_Code, Price_Before_Tax, Tax_Rate_Pct, Name_AR, Name_EN)` + **الأعمدة الاختيارية `(Customer_Model, QTY, EX_ID, Substitute)`**.
   - رفع → تحقق من الأعمدة → **معاينة Dry Run** (كم سيتحدث / كم سيُضاف / أخطاء الصفوف) → إنشاء Backup تلقائي (`create_backup_snapshot`) → تنفيذ في Transaction واحدة → تقرير نتيجة قابل للتحميل Excel.
9. **التعديل الجماعي بالفلاتر:** اختيار مجموعة قطع (بفلتر نواقص أو موديل أو تحديد يدوي) → تطبيق سعر ثابت / زيادة أو خصم بنسبة % / تعديل نسبة الضريبة / تغيير الحالة / ربط بديل دفعة واحدة مع Backup تلقائي قبل التنفيذ.
10. **رفع الصور المجمّع (ZIP Upload):** فك الضغط في المتصفح → مطابقة اسم كل ملف مع `Part_Code` بعد التطبيع → **توليد مصغر WebP تلقائياً عبر `<canvas>`** → رفع لـ Private Storage وتحديث القاعدة → تقرير تفصيلي (اتربط / كود غير موجود / صيغة غير مدعومة).
11. **قائمة مراجعة جودة البيانات (`review_queue`):** معالجة القطع اليتيمة (`"no"`)، الترجمات المشكوك فيها، والرسومات المفقودة.
12. **إدارة المستخدمين والصلاحيات:** إنشاء حساب، تعديل الدور والصلاحيات، تفعيل/تعطيل فوري، إعادة تعيين كلمة المرور (مع منع تعطيل/تخفيض آخر أدمن نشط).
13. **سجل التعديلات وتاريخ الأسعار:** بحث وفلترة حسب المستخدم، الكود، التاريخ، ونوع العملية (مع عرض ملخص `batch_id` للعمليات الجماعية).
14. **النسخ الاحتياطي:** زر "إنشاء نسخة الآن"، جدول اللقطات المحفوظة، تحميل النسخة، وزر **استرجاع** مع تأكيد مزدوج.

---

## 7. هيكل المستودع (Single GitHub Repo)

```text
spare-parts-system/
├── etl/                          # Node.js / TypeScript: قراءة + تنظيف + صور + رفع
│   ├── src/
│   │   ├── extract.ts            # Streaming XML للملفات الـ 3 + استخراج الـ 96 وسائط
│   │   ├── normalize.ts          # توحيد الموديل والكود والعربي
│   │   ├── transform.ts          # دمج، إزالة تكرار، بدائل، aliases، review_queue
│   │   ├── images.ts             # تحويل WebP (كامل + Thumbnail) وفحص .emf/.bin
│   │   └── load.ts               # رفع للـ Supabase DB & Private Storage
│   └── output/                   # Exploded_View_Master_Clean.xlsx + import_report.xlsx
├── supabase/
│   ├── migrations/               # SQL: جداول، فهارس، RLS، حماية الأسعار، RPCs، Triggers
│   ├── functions/
│   │   └── admin-users/          # Edge Function لإدارة الحسابات والصلاحيات
│   └── config.toml
├── web/                          # React + Vite + TypeScript + Tailwind RTL
│   ├── vercel.json               # SPA rewrites + security headers
│   └── src/
│       ├── i18n/ar.json          # جميع النصوص العربية في ملف واحد
│       ├── lib/                  # supabase client، excel/zip parsers، canvas thumbnails، normalizers
│       ├── components/           # جداول TanStack، عارض الرسمة، نوافذ التعديل
│       └── pages/                # جميع الشاشات الـ 14
├── .github/workflows/
│   └── daily-backup.yml          # pg_dump يومي خارج Supabase (يمنع Pause الـ 7 أيام)
└── README.md                     # دليل التشغيل والنشر
```

---

## 8. مراحل التنفيذ وخطة التحقق

| المرحلة | نطاق العمل | معيار القبول والتحقق |
|---|---|---|
| **0. ETL والبيانات النظيفة** | تنفيذ سكريبت الاستخراج والتنظيف (Node.js/TS) وتحويل الصور (كامل + مصغر WebP) وربط رسومات `TW-*` المخفية وإنتاج النسخة النظيفة وتقرير الجودة. | **نقطة توقف للمراجعة:** مطابقة الأعداد مع `analysis_report.md` + فحص 50 عينة عشوائية + موافقتك على `Exploded_View_Master_Clean.xlsx` قبل الرفع. |
| **1. إعداد Supabase ورفع البيانات** | تشغيل Migrations (جداول، فهارس `pg_trgm` و`normalize_ar`، RLS، سحب `SELECT` المباشر لحماية الأسعار وتعطيل الحساب، Private Buckets، RPCs، Triggers، Edge Function `admin-users`) + رفع البيانات والصور. | مطابقة أعداد الجداول 100% + اختبار أمان مباشر بالـ `anon key`: زائر = صفر بيانات، فني ممنوع من الأسعار = أسعار `NULL`، فني معطّل = مرفوض فوراً، فني يحاول تعديل = مرفوض. |
| **2. واجهة البحث والعرض** | Login، البحث الموحد الذكي، الفلاتر السريعة الـ 4 (`NO_PRICE/NO_IMG/NO_AR/HAS_SUB`)، صفحة الموديل بالرسمة (Zoom/Pan)، صفحة القطعة (موديلات مباشرة + عبر البدائل)، التصدير والطباعة. | البحث بالأسماء الشاذة (`MF200W90B_TT`, `EG9PO32MX-S`, `TW-J90S2EG(WK))`, `غسالة/غساله`) يوصل للنتيجة الصحيحة في < 150ms؛ صفحة 400 قطعة بدون تهنيج. |
| **3. لوحة الإدارة الفردية** | Dashboard، إدارة القطع (Inline + نموذج كامل)، إدارة الموديلات والبدائل ونسخ موديل شقيق، قائمة مراجعة البيانات. | كل تعديل يظهر فوراً ويسجل سطرًا دقيقاً في `audit_logs` و`price_history`. |
| **4. العمليات الجماعية (أولوية قصوى)** | Upsert Excel مع Dry Run وBackup تلقائي وأعمدة اختيارية، التعديل الجماعي بالفلاتر، رفع ZIP صور مع مصغرات `<canvas>`. | اختبار بملف يحتوي أكواد جديدة + موجودة + أخطاء ← التقرير مطابق 100%؛ اختبار ZIP صور ← ربط وتصغير تلقائي. |
| **5. المستخدمين والنسخ الاحتياطي** | شاشة المستخدمين والصلاحيات (شاملة إعادة تعيين كلمة المرور وحماية آخر أدمن)، شاشات السجلات وتاريخ الأسعار، النسخ الاحتياطي والاسترجاع (`backup_snapshots`) من الواجهة + GitHub Actions اليومي. | إنشاء فني وإخفاء الأسعار وتعطيله يعمل فوراً؛ إنشاء Snapshot وتعديل بيانات ثم الاسترجاع يعيد الحالة الأصلية بدقة 100%. |
| **6. النشر والتسليم (Vercel)** | إعداد `vercel.json`، ربط GitHub بـ Vercel، متغيرات البيئة، اختبار كامل على الكمبيوتر والموبايل، وتسليم دليل الأدمن. | الرابط يعمل من أي جهاز، لا يوجد 404 عند Refresh، حساب الأدمن الأول شغال. |

---

## 9. خارطة التطوير المستقبلية (V2+)
1. **نقاط تفاعلية على الرسمة (`Hotspots`):** الضغط على رقم القطعة في الرسمة يفتح بياناتها وسعرها، واختيارها من الجدول يبرز موقعها على الرسمة (العمود `hotspots` جاهز من الآن).
2. **عرض 3D للقطع:** جاهز للاستقبال لاحقاً عند توفر ملفات `GLB/GLTF` (يمكن إضافتها للقطع الأكثر طلباً تدريجياً).
3. **الربط مع ERP / المخزون:** إضافة جدول رصيد ومستودع مرتبط بـ `part_code` بدون تعديل الهيكل الحالي.
4. **الواجهة الإنجليزية:** إضافة ملف `en.json` وزر تبديل لغة فقط.

---

## 10. المتطلبات العملية قبل/أثناء التنفيذ
- **محلياً على جهازك (لتشغيل الـ ETL والفرونت والرفع):** تثبيت **Node.js (LTS)** و **Git** (تم فحص الجهاز ولم يُعثر عليهما في الـ `PATH` حالياً — يُرجى التأكد هل هما مثبتان في مسار آخر أو تثبيتهما قبل البدء).
- **عند المرحلة 1 (Supabase):** إنشاء مشروع جديد وإرسال `Project URL` + `anon key` (أما `service_role key` فتضعه بنفسك في `.env` محلي لا يُرفع لـ GitHub)، بالإضافة لإيميل حساب الأدمن الأول.
- **عند المرحلة 6 (النشر):** ربط المستودع على GitHub بـ Vercel وإضافة متغيري البيئة (`VITE_SUPABASE_URL` و `VITE_SUPABASE_ANON_KEY`).
