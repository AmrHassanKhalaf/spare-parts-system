import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ExcelJS from 'exceljs';
import { extractAllSources } from './extract.js';
import { processMediaAssets } from './images.js';
import { CleanDataset, transformData } from './transform.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..', '..');
const sourceDir = path.resolve(projectRoot, '..');
const outDir = path.resolve(__dirname, '..', 'output');
const outMediaDir = path.join(outDir, 'media');

async function writeCleanWorkbook(data: CleanDataset, filePath: string): Promise<void> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Spare Parts ETL';
  wb.created = new Date();

  const summary = wb.addWorksheet('Summary');
  summary.columns = [
    { header: 'المؤشر', key: 'metric', width: 42 },
    { header: 'القيمة', key: 'value', width: 22 },
  ];
  const s = data.stats;
  const rows: Array<[string, number | string]> = [
    ['تاريخ التوليد', data.generated_at],
    ['عدد الموديلات النهائية الموحدة (Models)', s.final_models],
    ['عدد الأسماء البديلة (Model_Aliases)', s.final_aliases],
    ['عدد أكواد القطع الفريدة (Master_Parts)', s.final_parts],
    ['عدد روابط موديل-قطعة الفريدة (Model_Parts)', s.final_model_parts],
    ['عدد أزواج البدائل النظيفة (Substitutes)', s.final_substitutes],
    ['عدد الرسومات المربوطة بالموديلات', s.final_drawings],
    ['رسومات TW-* المسترجعة من الشيتات المخفية', s.hidden_tw_drawings_recovered],
    ['ملفات صور تم تحويلها إلى WebP', s.media_converted],
    ['ملفات وسائط غير نقطية تم تخطيها (.emf/.bin)', s.media_skipped_non_raster],
    ['حجم الصور الأصلية (MB)', (s.media_original_bytes / 1024 / 1024).toFixed(2)],
    ['حجم الصور WebP بعد الضغط (MB)', (s.media_webp_bytes / 1024 / 1024).toFixed(2)],
    ['حجم المصغرات Thumbnails (MB)', (s.media_thumb_bytes / 1024 / 1024).toFixed(2)],
    ['صفوف مكررة أزيلت من main data', s.file2_main_dups_removed],
    ['صفوف مكررة تطابقاً تاماً أزيلت من related product', s.file2_related_exact_dups_removed],
    ['صفوف يتيمة (no model) في related product', s.file2_related_orphan_rows],
    ['بدائل ذاتية (A->A) أزيلت', s.file2_sub_self_removed],
    ['صفوف بدائل مكررة أزيلت', s.file2_sub_dups_removed],
    ['خلايا متعددة الأكواد تم فصلها', s.stacked_cells_split],
    ['قطع بدون وصف عربي', s.parts_missing_ar],
    ['قطع قيد المراجعة (Checking Logistics)', s.parts_under_review],
    ['موديلات بدون رسمة تفكيكية', s.models_missing_drawing],
    ['إجمالي بنود قائمة المراجعة (Review_Queue)', s.final_review_items],
  ];
  for (const [metric, value] of rows) summary.addRow({ metric, value });
  summary.getRow(1).font = { bold: true };

  const wsModels = wb.addWorksheet('Models');
  wsModels.columns = [
    { header: 'id', key: 'id', width: 8 },
    { header: 'model_name', key: 'model_name', width: 28 },
    { header: 'model_norm', key: 'model_norm', width: 26 },
    { header: 'brand', key: 'brand', width: 12 },
    { header: 'product_type', key: 'product_type', width: 20 },
    { header: 'model_family', key: 'model_family', width: 24 },
    { header: 'color_variant', key: 'color_variant', width: 14 },
  ];
  wsModels.addRows(data.models);
  wsModels.getRow(1).font = { bold: true };

  const wsAliases = wb.addWorksheet('Model_Aliases');
  wsAliases.columns = [
    { header: 'model_id', key: 'model_id', width: 10 },
    { header: 'alias_raw', key: 'alias_raw', width: 30 },
    { header: 'alias_norm', key: 'alias_norm', width: 26 },
  ];
  wsAliases.addRows(data.model_aliases);
  wsAliases.getRow(1).font = { bold: true };

  const wsParts = wb.addWorksheet('Master_Parts');
  wsParts.columns = [
    { header: 'part_code', key: 'part_code', width: 20 },
    { header: 'name_en', key: 'name_en', width: 36 },
    { header: 'name_ar', key: 'name_ar', width: 30 },
    { header: 'drawing_no', key: 'drawing_no', width: 22 },
    { header: 'price_before_tax', key: 'price_before_tax', width: 16 },
    { header: 'tax_rate_pct', key: 'tax_rate_pct', width: 14 },
    { header: 'status', key: 'status', width: 14 },
    { header: 'substitute_group_id', key: 'substitute_group_id', width: 18 },
  ];
  wsParts.addRows(data.parts);
  wsParts.getRow(1).font = { bold: true };

  const wsMP = wb.addWorksheet('Model_Parts');
  wsMP.columns = [
    { header: 'model_id', key: 'model_id', width: 10 },
    { header: 'model_name', key: 'model_name', width: 26 },
    { header: 'part_code', key: 'part_code', width: 20 },
    { header: 'ex_id', key: 'ex_id', width: 14 },
    { header: 'qty', key: 'qty', width: 10 },
    { header: 'notes', key: 'notes', width: 28 },
  ];
  const modelNameById = new Map(data.models.map((m) => [m.id, m.model_name]));
  wsMP.addRows(data.model_parts.map((mp) => ({ ...mp, model_name: modelNameById.get(mp.model_id) || '' })));
  wsMP.getRow(1).font = { bold: true };

  const wsSub = wb.addWorksheet('Substitutes');
  wsSub.columns = [
    { header: 'part_code', key: 'part_code', width: 20 },
    { header: 'substitute_code', key: 'substitute_code', width: 20 },
  ];
  wsSub.addRows(data.part_substitutes);
  wsSub.getRow(1).font = { bold: true };

  const wsMedia = wb.addWorksheet('Media_Index');
  wsMedia.columns = [
    { header: 'hash', key: 'hash', width: 20 },
    { header: 'original_name', key: 'originalName', width: 18 },
    { header: 'ext', key: 'ext', width: 8 },
    { header: 'status', key: 'status', width: 20 },
    { header: 'original_bytes', key: 'originalBytes', width: 14 },
    { header: 'webp_bytes', key: 'webpBytes', width: 12 },
    { header: 'thumb_bytes', key: 'thumbBytes', width: 12 },
    { header: 'storage_path', key: 'storagePath', width: 28 },
    { header: 'thumb_path', key: 'thumbPath', width: 34 },
    { header: 'error', key: 'error', width: 36 },
  ];
  wsMedia.addRows(data.media_index);
  wsMedia.getRow(1).font = { bold: true };

  const wsReview = wb.addWorksheet('Review_Queue');
  wsReview.columns = [
    { header: 'issue_type', key: 'issue_type', width: 22 },
    { header: 'ref_model', key: 'ref_model', width: 26 },
    { header: 'ref_part_code', key: 'ref_part_code', width: 20 },
    { header: 'details', key: 'details', width: 65 },
  ];
  wsReview.addRows(data.review_queue);
  wsReview.getRow(1).font = { bold: true };

  await wb.xlsx.writeFile(filePath);
}

async function writeImportReport(data: CleanDataset, filePath: string): Promise<void> {
  const wb = new ExcelJS.Workbook();
  const wsSummary = wb.addWorksheet('Stats');
  wsSummary.columns = [
    { header: 'Key', key: 'k', width: 38 },
    { header: 'Value', key: 'v', width: 20 },
  ];
  for (const [k, v] of Object.entries(data.stats)) {
    wsSummary.addRow({ k, v });
  }
  wsSummary.getRow(1).font = { bold: true };

  const wsDraw = wb.addWorksheet('Model_Drawings_Map');
  wsDraw.columns = [
    { header: 'model_id', key: 'model_id', width: 10 },
    { header: 'model_name', key: 'model_name', width: 28 },
    { header: 'source_sheet', key: 'source_sheet', width: 28 },
    { header: 'original_media', key: 'original_media', width: 16 },
    { header: 'storage_path', key: 'storage_path', width: 28 },
    { header: 'sort_order', key: 'sort_order', width: 10 },
  ];
  const mName = new Map(data.models.map((m) => [m.id, m.model_name]));
  wsDraw.addRows(data.model_drawings.map((d) => ({ ...d, model_name: mName.get(d.model_id) || '' })));
  wsDraw.getRow(1).font = { bold: true };

  // Deterministic 50-sample audit sheet
  const wsAudit = wb.addWorksheet('Audit_Sample_50');
  wsAudit.columns = [
    { header: '#', key: 'idx', width: 6 },
    { header: 'model_name', key: 'model_name', width: 26 },
    { header: 'part_code', key: 'part_code', width: 20 },
    { header: 'name_en', key: 'name_en', width: 32 },
    { header: 'name_ar', key: 'name_ar', width: 28 },
    { header: 'ex_id', key: 'ex_id', width: 10 },
    { header: 'qty', key: 'qty', width: 8 },
    { header: 'status', key: 'status', width: 14 },
    { header: 'substitute_group_id', key: 'sub_grp', width: 18 },
  ];
  const partByCode = new Map(data.parts.map((p) => [p.part_code, p]));
  const step = Math.max(1, Math.floor(data.model_parts.length / 50));
  for (let i = 0; i < 50 && i * step < data.model_parts.length; i++) {
    const mp = data.model_parts[i * step];
    const p = partByCode.get(mp.part_code);
    wsAudit.addRow({
      idx: i + 1,
      model_name: mName.get(mp.model_id) || '',
      part_code: mp.part_code,
      name_en: p?.name_en || '',
      name_ar: p?.name_ar || '',
      ex_id: mp.ex_id || '',
      qty: mp.qty,
      status: p?.status || '',
      sub_grp: p?.substitute_group_id ?? '',
    });
  }
  wsAudit.getRow(1).font = { bold: true };

  await wb.xlsx.writeFile(filePath);
}

async function main(): Promise<void> {
  const start = Date.now();
  await fs.mkdir(outDir, { recursive: true });
  console.log('=== Spare Parts ETL Pipeline ===');
  console.log(`Source directory: ${sourceDir}`);
  console.log(`Output directory: ${outDir}`);

  const raw = await extractAllSources(sourceDir);
  console.log('  [4/5] Converting & deduplicating drawings to WebP (+ thumbnails)...');
  const { byZipPath, uniqueAssets } = await processMediaAssets(raw.file3Media, outMediaDir);
  console.log(
    `        Converted: ${uniqueAssets.filter((a) => a.status === 'converted').length}, Skipped non-raster: ${uniqueAssets.filter((a) => a.status === 'skipped_non_raster').length}, Errors: ${uniqueAssets.filter((a) => a.status === 'error').length}`,
  );

  console.log('  [5/5] Transforming, deduplicating & exporting clean outputs...');
  const clean = transformData(raw, byZipPath, uniqueAssets);

  // Sanity assertions
  const mpKeys = new Set<string>();
  for (const mp of clean.model_parts) {
    const k = `${mp.model_id}|${mp.part_code}`;
    if (mpKeys.has(k)) throw new Error(`Assertion failed: duplicate model_part ${k}`);
    mpKeys.add(k);
  }
  for (const sub of clean.part_substitutes) {
    if (sub.part_code === sub.substitute_code) {
      throw new Error(`Assertion failed: self-substitute ${sub.part_code}`);
    }
  }
  const hasSk = clean.models.some((m) => m.model_name === 'AW-DUHN1600LUPEG(SK)');
  if (!hasSk) throw new Error('Assertion failed: AW-DUHN1600LUPEG(SK) missing after Book2 merge!');

  await fs.writeFile(path.join(outDir, 'clean_data.json'), JSON.stringify(clean, null, 2), 'utf8');
  await writeCleanWorkbook(clean, path.join(outDir, 'Exploded_View_Master_Clean.xlsx'));
  await writeImportReport(clean, path.join(outDir, 'import_report.xlsx'));

  const elapsed = ((Date.now() - start) / 1000).toFixed(1);
  console.log(`\n=== ETL COMPLETED in ${elapsed}s ===`);
  console.log(JSON.stringify(clean.stats, null, 2));
}

main().catch((err) => {
  console.error('ETL FAILED:', err);
  process.exit(1);
});
