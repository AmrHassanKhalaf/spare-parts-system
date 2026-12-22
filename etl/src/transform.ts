import { ExtractedRawData, File3SheetData, RowData } from './extract.js';
import { MediaAsset } from './images.js';
import {
  canonicalizeModelName,
  cleanCellText,
  extractFamilyAndColor,
  fixKnownArabicTypos,
  inferBrandAndType,
  isArabicText,
  isEmptyOrError,
  isNoModelToken,
  normalizeArabicText,
  normalizeModelKey,
  normalizePartCode,
  parseQty,
  splitPartCodes,
} from './normalize.js';

export interface CleanModel {
  id: number;
  model_name: string;
  model_norm: string;
  brand: 'TOSHIBA' | 'MIDEA' | 'OTHER';
  product_type: string;
  model_family: string;
  color_variant: string | null;
}

export interface CleanAlias {
  model_id: number;
  alias_raw: string;
  alias_norm: string;
}

export interface CleanPart {
  part_code: string;
  name_en: string;
  name_ar: string;
  name_ar_norm: string;
  drawing_no: string | null;
  price_before_tax: number | null;
  tax_rate_pct: number;
  status: 'active' | 'discontinued' | 'under_review';
  substitute_group_id: number | null;
  image_path: string | null;
  thumb_path: string | null;
}

export interface CleanModelPart {
  model_id: number;
  part_code: string;
  ex_id: string | null;
  qty: number;
  notes: string | null;
}

export interface CleanSubstitute {
  part_code: string;
  substitute_code: string;
}

export interface CleanDrawing {
  model_id: number;
  storage_path: string;
  thumb_path: string;
  sort_order: number;
  source_sheet: string;
  original_media: string;
}

export interface ReviewQueueItem {
  issue_type:
    | 'orphan_no_model'
    | 'bad_translation'
    | 'missing_ar'
    | 'missing_drawing'
    | 'duplicate_conflict'
    | 'non_raster_media';
  ref_model: string | null;
  ref_part_code: string | null;
  details: string;
}

export interface TransformStats {
  book2_rows: number;
  file2_main_rows: number;
  file2_main_dups_removed: number;
  file2_related_rows: number;
  file2_related_exact_dups_removed: number;
  file2_related_orphan_rows: number;
  file2_sub_rows: number;
  file2_sub_self_removed: number;
  file2_sub_dups_removed: number;
  merged_aliases_count: number;
  stacked_cells_split: number;
  hidden_tw_drawings_recovered: number;
  final_models: number;
  final_aliases: number;
  final_parts: number;
  final_model_parts: number;
  final_substitutes: number;
  final_drawings: number;
  final_review_items: number;
  media_converted: number;
  media_skipped_non_raster: number;
  media_errors: number;
  media_original_bytes: number;
  media_webp_bytes: number;
  media_thumb_bytes: number;
  parts_missing_ar: number;
  parts_under_review: number;
  models_missing_drawing: number;
}

export interface CleanDataset {
  generated_at: string;
  stats: TransformStats;
  models: CleanModel[];
  model_aliases: CleanAlias[];
  parts: CleanPart[];
  model_parts: CleanModelPart[];
  part_substitutes: CleanSubstitute[];
  model_drawings: CleanDrawing[];
  media_index: MediaAsset[];
  review_queue: ReviewQueueItem[];
}

// Known exact fixes for the 5 #N/A Arabic descriptions in Book2.xlsx
const BOOK2_ARABIC_FIXES: Record<string, string> = {
  '17401108002501': 'سلك أرضي',
  '12138100A58529': 'صاج عزل حريق',
  '12138000070095': 'غطاء بيت البورده',
  '12138000A50732': 'ضهر غساله',
  '12138000065131': 'قاعدة حلة سفلية',
};

// Known bad cross-appliance translations discovered in forensic analysis
const KNOWN_BAD_TRANSLATIONS: Array<{
  partCode: string;
  badSubstr: string;
  reason: string;
}> = [
  {
    partCode: '17401108002501',
    badSubstr: 'لقمة تثبيت',
    reason: 'تم العثور على ترجمة خاطئة في related product ("لقمة تثبيت") بينما القطعة هي Earth Wire (سلك أرضي).',
  },
  {
    partCode: '12175000A17533',
    badSubstr: 'صاج عزل حريق',
    reason: 'في مكنسة 16A: القطعة هي DUST FULL INDICATOR ASSEMBLY (مؤشر امتلاء الغبار) ومترجمة خطأً "صاج عزل حريق".',
  },
  {
    partCode: '12262200002283',
    badSubstr: 'وش باب الفريزر',
    reason: 'في قلاية AF-74CP1VREG(H): القطعة هي Decoration Sheet ومترجمة خطأً "وش باب الفريزر".',
  },
  {
    partCode: '12162200003663',
    badSubstr: 'غطاء قوارض',
    reason: 'في قلاية AF-74CP1VREG(H): القطعة هي Base Cover ومترجمة خطأً "غطاء قوارض".',
  },
  {
    partCode: '17470000028859',
    badSubstr: 'استيكر فتحات',
    reason: 'في ميكروويف AM9P022VB: القطعة هي Fan Assembly (مجموعة المروحة) ومترجمة خطأً "استيكر فتحات".',
  },
  {
    partCode: '17170000042325',
    badSubstr: 'غطاء شاسيه أمامي يمين',
    reason: 'في ميكروويف AM9P022VB: القطعة هي Filter Board Assembly (بوردة فلتر) ومترجمة خطأً "غطاء شاسيه أمامي يمين".',
  },
];

// Simple Union-Find for connected components of substitute groups
class UnionFind {
  private parent = new Map<string, string>();
  find(x: string): string {
    if (!this.parent.has(x)) this.parent.set(x, x);
    let root = x;
    while (this.parent.get(root) !== root) root = this.parent.get(root)!;
    let cur = x;
    while (this.parent.get(cur) !== root) {
      const next = this.parent.get(cur)!;
      this.parent.set(cur, root);
      cur = next;
    }
    return root;
  }
  union(a: string, b: string): void {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) this.parent.set(ra < rb ? rb : ra, ra < rb ? ra : rb);
  }
}

export function transformData(
  raw: ExtractedRawData,
  mediaByZipPath: Map<string, MediaAsset>,
  uniqueMediaAssets: MediaAsset[],
): CleanDataset {
  const stats: TransformStats = {
    book2_rows: Math.max(0, raw.book2Rows.length - 1),
    file2_main_rows: Math.max(0, raw.file2MainRows.length - 1),
    file2_main_dups_removed: 0,
    file2_related_rows: Math.max(0, raw.file2RelatedRows.length - 1),
    file2_related_exact_dups_removed: 0,
    file2_related_orphan_rows: 0,
    file2_sub_rows: Math.max(0, raw.file2SubRows.length - 1),
    file2_sub_self_removed: 0,
    file2_sub_dups_removed: 0,
    merged_aliases_count: 0,
    stacked_cells_split: 0,
    hidden_tw_drawings_recovered: 0,
    final_models: 0,
    final_aliases: 0,
    final_parts: 0,
    final_model_parts: 0,
    final_substitutes: 0,
    final_drawings: 0,
    final_review_items: 0,
    media_converted: 0,
    media_skipped_non_raster: 0,
    media_errors: 0,
    media_original_bytes: 0,
    media_webp_bytes: 0,
    media_thumb_bytes: 0,
    parts_missing_ar: 0,
    parts_under_review: 0,
    models_missing_drawing: 0,
  };

  let nextModelId = 1;
  const modelsByNorm = new Map<string, CleanModel>();
  const aliasesByNorm = new Map<string, CleanAlias>();
  const partsMap = new Map<string, CleanPart>();
  const modelPartsMap = new Map<string, CleanModelPart>(); // `${model_id}|${part_code}`
  const subPairsMap = new Map<string, CleanSubstitute>(); // canonical unordered pair key `min|max`
  const drawingsKeySet = new Set<string>(); // `${model_id}|${storage_path}`
  const drawings: CleanDrawing[] = [];
  const reviewQueue: ReviewQueueItem[] = [];
  const reviewDedup = new Set<string>();
  const underReviewPartCodes = new Set<string>();

  function pushReview(item: ReviewQueueItem): void {
    const key = `${item.issue_type}|${item.ref_model || ''}|${item.ref_part_code || ''}|${item.details}`;
    if (reviewDedup.has(key)) return;
    reviewDedup.add(key);
    reviewQueue.push(item);
  }

  function ensureModel(rawName: string, brandHint?: string): CleanModel | null {
    if (isNoModelToken(rawName)) return null;
    const rawTrimmed = cleanCellText(rawName);
    const canonical = canonicalizeModelName(rawTrimmed);
    if (!canonical || isNoModelToken(canonical)) return null;

    const canonNorm = normalizeModelKey(canonical);
    if (!canonNorm) return null;

    let model = modelsByNorm.get(canonNorm);
    if (!model) {
      const { family, colorVariant } = extractFamilyAndColor(canonical);
      const { brand, productType } = inferBrandAndType(canonical, brandHint);
      model = {
        id: nextModelId++,
        model_name: canonical,
        model_norm: canonNorm,
        brand,
        product_type: productType,
        model_family: family,
        color_variant: colorVariant,
      };
      modelsByNorm.set(canonNorm, model);
    } else if (model.brand === 'OTHER' && brandHint) {
      const inferred = inferBrandAndType(model.model_name, brandHint);
      if (inferred.brand !== 'OTHER') model.brand = inferred.brand;
    }

    // Register raw variant as alias if it differs in name or normalized key
    const rawNorm = normalizeModelKey(rawTrimmed);
    if (
      rawTrimmed !== model.model_name &&
      rawNorm &&
      !aliasesByNorm.has(rawNorm) &&
      (rawNorm !== model.model_norm || rawTrimmed.toUpperCase() !== model.model_name.toUpperCase())
    ) {
      // Avoid overwriting another model's canonical key
      if (!modelsByNorm.has(rawNorm) || rawNorm === model.model_norm) {
        aliasesByNorm.set(rawNorm, {
          model_id: model.id,
          alias_raw: rawTrimmed,
          alias_norm: rawNorm,
        });
        stats.merged_aliases_count++;
      }
    }

    // Also add exact raw text key for punctuation/space variants like MF200W90B_TT -> MF200W90B/TT
    const rawPunctKey = rawTrimmed.toUpperCase().replace(/\s+/g, '');
    const canonPunctKey = model.model_name.toUpperCase().replace(/\s+/g, '');
    if (rawPunctKey !== canonPunctKey) {
      const aliasKey = `${model.id}::${rawPunctKey}`;
      if (!aliasesByNorm.has(aliasKey) && !aliasesByNorm.has(rawNorm)) {
        aliasesByNorm.set(aliasKey, {
          model_id: model.id,
          alias_raw: rawTrimmed,
          alias_norm: rawNorm,
        });
        stats.merged_aliases_count++;
      }
    }

    return model;
  }

  function ensurePart(
    rawCode: string,
    opts?: { nameEn?: string; nameAr?: string; drawingNo?: string; preferNameAr?: boolean },
  ): CleanPart | null {
    const code = normalizePartCode(rawCode);
    if (!code) return null;

    let part = partsMap.get(code);
    const incomingEn = cleanCellText(opts?.nameEn || '').replace(/^#.*$/, '').trim();
    const incomingArRaw = opts?.nameAr ? fixKnownArabicTypos(opts.nameAr) : '';
    const incomingAr = incomingArRaw && !isEmptyOrError(incomingArRaw) ? incomingArRaw : '';
    const incomingDrawing = cleanCellText(opts?.drawingNo || '').replace(/^#.*$/, '').trim();

    if (!part) {
      const arFinal = BOOK2_ARABIC_FIXES[code] && !incomingAr ? BOOK2_ARABIC_FIXES[code] : incomingAr;
      part = {
        part_code: code,
        name_en: incomingEn || '',
        name_ar: arFinal,
        name_ar_norm: normalizeArabicText(arFinal),
        drawing_no: incomingDrawing && incomingDrawing.toUpperCase() !== 'N/A' ? incomingDrawing : null,
        price_before_tax: null,
        tax_rate_pct: 14,
        status: 'active',
        substitute_group_id: null,
        image_path: null,
        thumb_path: null,
      };
      partsMap.set(code, part);
    } else {
      if (!part.name_en && incomingEn) part.name_en = incomingEn;
      if (incomingAr && (opts?.preferNameAr || !part.name_ar)) {
        part.name_ar = incomingAr;
        part.name_ar_norm = normalizeArabicText(incomingAr);
      }
      if (!part.drawing_no && incomingDrawing && incomingDrawing.toUpperCase() !== 'N/A') {
        part.drawing_no = incomingDrawing;
      }
    }
    return part;
  }

  function linkSubstitute(codeA: string, codeB: string): 'added' | 'self' | 'dup' | 'invalid' {
    const a = normalizePartCode(codeA);
    const b = normalizePartCode(codeB);
    if (!a || !b) return 'invalid';
    if (a === b) return 'self';
    const [first, second] = a < b ? [a, b] : [b, a];
    const key = `${first}|${second}`;
    if (subPairsMap.has(key)) return 'dup';
    // Ensure both parts exist
    ensurePart(first);
    ensurePart(second);
    subPairsMap.set(key, { part_code: first, substitute_code: second });
    return 'added';
  }

  function upsertModelPart(
    modelId: number,
    partCode: string,
    opts?: { exId?: string; qty?: number; notes?: string },
  ): boolean {
    const key = `${modelId}|${partCode}`;
    const existing = modelPartsMap.get(key);
    const exIdClean = opts?.exId ? cleanCellText(opts.exId) : null;
    const notesClean = opts?.notes ? cleanCellText(opts.notes) : null;
    const qtyClean = opts?.qty && opts.qty > 0 ? opts.qty : 1;

    if (existing) {
      if (!existing.ex_id && exIdClean) existing.ex_id = exIdClean;
      if (!existing.notes && notesClean) existing.notes = notesClean;
      if (existing.qty === 1 && qtyClean !== 1) existing.qty = qtyClean;
      return false;
    }

    modelPartsMap.set(key, {
      model_id: modelId,
      part_code: partCode,
      ex_id: exIdClean && exIdClean.toUpperCase() !== 'N/A' ? exIdClean : null,
      qty: qtyClean,
      notes: notesClean || null,
    });
    return true;
  }

  function attachDrawing(model: CleanModel, asset: MediaAsset, sourceSheet: string, isRecoveredHidden = false): void {
    if (asset.status !== 'converted' || !asset.storagePath || !asset.thumbPath) return;
    const key = `${model.id}|${asset.storagePath}`;
    if (drawingsKeySet.has(key)) return;
    drawingsKeySet.add(key);
    const order = drawings.filter((d) => d.model_id === model.id).length + 1;
    drawings.push({
      model_id: model.id,
      storage_path: asset.storagePath,
      thumb_path: asset.thumbPath,
      sort_order: order,
      source_sheet: sourceSheet,
      original_media: asset.originalName,
    });
    if (isRecoveredHidden) stats.hidden_tw_drawings_recovered++;
  }

  // ------------------------------------------------------------------
  // 1) Parse File 3: OverView (VLook Avaiablity) -> Checking Logistics
  // ------------------------------------------------------------------
  const availSheet = raw.file3Sheets.find((s) => s.sheetName.toLowerCase().includes('vlook avaiab'));
  if (availSheet) {
    for (const r of availSheet.rows) {
      if (r.rowNum === 1) continue;
      const code = normalizePartCode(r.cells.A || '');
      const statusText = (r.cells.C || '').toLowerCase();
      if (code && statusText.includes('check')) {
        underReviewPartCodes.add(code);
      }
    }
  }

  // ------------------------------------------------------------------
  // 2) Parse File 2: main data (Table1)
  // Columns: A=MODEL&PART, B=Part Code, C=Part Name(En), D=Part Name(AB), E=QTY, F=Substitute, G=Model
  // ------------------------------------------------------------------
  for (const r of raw.file2MainRows) {
    if (r.rowNum === 1) continue;
    const rawModel = r.cells.G || '';
    const rawCode = r.cells.B || '';
    const rawEn = r.cells.C || '';
    const rawAr = r.cells.D || '';
    const qty = parseQty(r.cells.E);
    const rawSub = r.cells.F || '';

    const codes = splitPartCodes(rawCode);
    if (codes.length > 1) stats.stacked_cells_split++;
    const model = ensureModel(rawModel);

    for (const code of codes) {
      ensurePart(code, { nameEn: rawEn, nameAr: rawAr });
      if (model) {
        const added = upsertModelPart(model.id, code, { qty });
        if (!added) stats.file2_main_dups_removed++;
      }
    }
    if (codes.length > 1) {
      for (let i = 1; i < codes.length; i++) linkSubstitute(codes[0], codes[i]);
    }
    for (const subCode of splitPartCodes(rawSub)) {
      if (codes[0]) linkSubstitute(codes[0], subCode);
    }
  }

  // ------------------------------------------------------------------
  // 3) Parse File 2: substitute (Table2)
  // Columns: A=check duplicate, B=Part Code, C=Substitute
  // ------------------------------------------------------------------
  for (const r of raw.file2SubRows) {
    if (r.rowNum === 1) continue;
    const a = normalizePartCode(r.cells.B || '');
    const b = normalizePartCode(r.cells.C || '');
    if (!a || !b) continue;
    const res = linkSubstitute(a, b);
    if (res === 'self') stats.file2_sub_self_removed++;
    else if (res === 'dup') stats.file2_sub_dups_removed++;
  }

  // ------------------------------------------------------------------
  // 4) Parse File 2: related product (Table14)
  // Columns: C=Part Code, D=Customer Model, E=EN Name, F=Substitute, G=AB Name
  // ------------------------------------------------------------------
  const rpExactSeen = new Set<string>();
  const orphanPartsSeen = new Set<string>();

  for (const r of raw.file2RelatedRows) {
    if (r.rowNum === 1) continue;
    const rawCode = r.cells.C || '';
    const rawModel = r.cells.D || '';
    const rawEn = r.cells.E || '';
    const rawSub = r.cells.F || '';
    const rawAr = r.cells.G || '';

    const exactKey = `${normalizePartCode(rawCode)}|${cleanCellText(rawModel)}|${cleanCellText(rawEn)}|${normalizePartCode(rawSub)}|${cleanCellText(rawAr)}`;
    if (rpExactSeen.has(exactKey)) {
      stats.file2_related_exact_dups_removed++;
      continue;
    }
    rpExactSeen.add(exactKey);

    const codes = splitPartCodes(rawCode);
    if (codes.length > 1) stats.stacked_cells_split++;

    const isOrphan = isNoModelToken(rawModel);
    if (isOrphan) {
      stats.file2_related_orphan_rows++;
      for (const code of codes) {
        ensurePart(code, { nameEn: rawEn, nameAr: rawAr });
        orphanPartsSeen.add(code);
      }
    } else {
      const model = ensureModel(rawModel);
      for (const code of codes) {
        ensurePart(code, { nameEn: rawEn, nameAr: rawAr });
        if (model) upsertModelPart(model.id, code);
      }
    }

    if (codes.length > 1) {
      for (let i = 1; i < codes.length; i++) linkSubstitute(codes[0], codes[i]);
    }
    for (const subCode of splitPartCodes(rawSub)) {
      if (codes[0]) linkSubstitute(codes[0], subCode);
    }
  }

  // ------------------------------------------------------------------
  // 5) Parse File 3: enrich EX_ID, Drawing NO, QTY, Notes, Brand, and Drawings!
  // ------------------------------------------------------------------
  const skipDataSheets = new Set([
    'Front Loading',
    'REF Carton',
    'Front-Loading-Midea',
    'TopLoad-Midea',
    'TopLoad-Toshiba',
    'Front Load',
    'Top Load',
    'OverView ( VLook Avaiablity)',
    'OverView ( VLook Descrption)',
  ]);

  const sheetHasModelDrawing = new Set<number>();

  for (const sh of raw.file3Sheets) {
    if (skipDataSheets.has(sh.sheetName)) continue;

    // Detect if hidden Midea WM Exploded View sheet (e.g. [57]-[66], [89])
    const isHiddenWMView =
      sh.state === 'hidden' &&
      sh.rows.some((r) => (r.cells.A || '').toLowerCase().includes('midea wm exploded view'));

    // Skip hidden giant BOM dump tables (375+ rows, no images)
    if (sh.state === 'hidden' && !isHiddenWMView) continue;

    const model = ensureModel(sh.modelHint, sh.brandHint);
    if (!model) continue;

    // Also register sheet name itself as an alias if it differs (e.g. 'TW-J90S2EG(WK))', 'EG9PO32MX-S', 'TW-BJ80S2EG(S2)')
    if (sh.sheetName.trim() !== model.model_name) {
      ensureModel(sh.sheetName, sh.brandHint);
    }

    // Attach drawings for this model (including recovered hidden TW-* sheets!)
    if (sh.mediaZipPaths.length > 0) {
      for (const mp of sh.mediaZipPaths) {
        const asset = mediaByZipPath.get(mp);
        if (asset && asset.status === 'converted') {
          attachDrawing(model, asset, sh.sheetName, isHiddenWMView);
          sheetHasModelDrawing.add(model.id);
        }
      }
    }

    // Find header row for EX_ID / Part Code tables
    let headerIdx = -1;
    let colEx = '';
    let colCode = '';
    let colEn = '';
    let colDesc = '';
    let colDraw = '';
    let colQty = '';
    let colSub = '';
    let colAr = '';

    for (let i = 0; i < sh.rows.length; i++) {
      const cells = sh.rows[i].cells;
      const entries = Object.entries(cells);
      const exEntry = entries.find(([, v]) => {
        const t = v.toUpperCase();
        return t === 'EX_ID' || t === 'NO' || t === 'BOM';
      });
      const codeEntry = entries.find(([, v]) => {
        const t = v.toUpperCase();
        return t.includes('PART CODE') || t.includes('SPARE PART CODE') || t.includes('SPARE PARTS CODE');
      });

      if (codeEntry) {
        headerIdx = i;
        colEx = exEntry ? exEntry[0] : '';
        colCode = codeEntry[0];
        for (const [col, val] of entries) {
          const t = val.toUpperCase();
          if (t.includes('PART NAME(EN)') || t.includes('NAME(EN)')) colEn = col;
          else if (t.includes('DESCRIPTION(EN)')) colDesc = col;
          else if (t.includes('DRAWING NO')) colDraw = col;
          else if (t === 'QTY' || t === 'QTY.') colQty = col;
          else if (t.includes('SUBSTITUTE')) colSub = col;
          else if (t.includes('ARABIC') || t === 'الوصف') colAr = col;
        }
        break;
      }
    }

    if (headerIdx === -1 || !colCode) {
      // Check 3-column Arabic Part List style: A=Description | B=Model/Part Name | C=Model
      const firstRow = sh.rows[0]?.cells;
      if (firstRow && firstRow.A === 'Description' && firstRow.B === 'Model/Part Name' && firstRow.C) {
        for (let i = 1; i < sh.rows.length; i++) {
          const cells = sh.rows[i].cells;
          const codes = splitPartCodes(cells.C || '');
          if (codes.length > 1) stats.stacked_cells_split++;
          for (const code of codes) {
            ensurePart(code, { nameEn: cells.B, nameAr: cells.A });
            upsertModelPart(model.id, code);
          }
          if (codes.length > 1) {
            for (let k = 1; k < codes.length; k++) linkSubstitute(codes[0], codes[k]);
          }
        }
      }
      continue;
    }

    // Parse table rows after header
    for (let i = headerIdx + 1; i < sh.rows.length; i++) {
      const cells = sh.rows[i].cells;
      const rawCode = cells[colCode] || '';
      const codes = splitPartCodes(rawCode);
      if (codes.length === 0) continue;
      if (codes.length > 1) stats.stacked_cells_split++;

      const exId = colEx ? cleanCellText(cells[colEx] || '') : '';
      const nameEn = colEn ? cleanCellText(cells[colEn] || '') : '';
      const drawNo = colDraw ? cleanCellText(cells[colDraw] || '') : '';
      const qty = colQty ? parseQty(cells[colQty]) : 1;

      // Handle File 3's misused Substitute column containing Arabic text (and real sub pushing Arabic to next col)
      let nameAr = colAr ? cleanCellText(cells[colAr] || '') : '';
      let subCodes: string[] = [];
      if (colSub) {
        const subRaw = cleanCellText(cells[colSub] || '');
        if (subRaw) {
          if (isArabicText(subRaw)) {
            if (!nameAr) nameAr = subRaw;
          } else {
            subCodes = splitPartCodes(subRaw);
            // If next column H has Arabic text, capture it
            if (colSub === 'G' && cells.H && isArabicText(cells.H) && !nameAr) {
              nameAr = cleanCellText(cells.H);
            }
          }
        }
      }

      const descNote = colDesc ? cleanCellText(cells[colDesc] || '') : '';
      for (const code of codes) {
        ensurePart(code, {
          nameEn: nameEn || undefined,
          nameAr: nameAr || undefined,
          drawingNo: drawNo || undefined,
        });
        upsertModelPart(model.id, code, {
          exId: exId && !exId.startsWith('#') ? exId : undefined,
          qty,
          notes: descNote && descNote !== nameEn ? undefined : undefined,
        });
      }
      if (codes.length > 1) {
        for (let k = 1; k < codes.length; k++) linkSubstitute(codes[0], codes[k]);
      }
      for (const sc of subCodes) linkSubstitute(codes[0], sc);
    }
  }

  // Flag explicitly broken drawing sheet DW-13F8AF(SS)-EG and any model without drawings
  for (const sh of raw.file3Sheets) {
    if (sh.sheetName === 'DW-13F8AF(SS)-EG' || sh.rows.some((r) => (r.cells.B || '').toLowerCase().includes('exploded view error'))) {
      pushReview({
        issue_type: 'missing_drawing',
        ref_model: canonicalizeModelName(sh.modelHint),
        ref_part_code: null,
        details: `الشيت '${sh.sheetName}' يحتوي على ملاحظة صريحة: exploded view error (بدون صورة رسمة).`,
      });
    }
  }

  // ------------------------------------------------------------------
  // 6) Parse Book2.xlsx (MUST run after File 2 & File 3 to enrich AW-DUHN1600LUPEG(MK) & add (SK))
  // Columns: A=Part Code, B=Customer Model, C=desc, D=Substitute, E=desc arabic
  // ------------------------------------------------------------------
  const book2SeenByModelPart = new Map<string, { row: number; ar: string; sub: string }>();

  for (const r of raw.book2Rows) {
    if (r.rowNum === 1) continue;
    const code = normalizePartCode(r.cells.A || '');
    const rawModel = r.cells.B || '';
    const descEn = cleanCellText(r.cells.C || '');
    const rawSub = r.cells.D || '';
    let descAr = fixKnownArabicTypos(r.cells.E || '');

    if (!code) continue;

    // Fix the 5 known #N/A Arabic descriptions in Book2.xlsx
    if ((!descAr || isEmptyOrError(descAr)) && BOOK2_ARABIC_FIXES[code]) {
      descAr = BOOK2_ARABIC_FIXES[code];
    }

    const model = ensureModel(rawModel, 'TOSHIBA');
    ensurePart(code, {
      nameEn: descEn,
      nameAr: descAr || undefined,
      preferNameAr: code === '17401108002501', // override bad "لقمة تثبيت" with "سلك أرضي"
    });

    if (model) {
      const mpKey = `${model.model_name}|${code}`;
      const prev = book2SeenByModelPart.get(mpKey);
      if (prev) {
        pushReview({
          issue_type: 'duplicate_conflict',
          ref_model: model.model_name,
          ref_part_code: code,
          details: `تعارض تكرار في Book2.xlsx (صف ${prev.row} وصف ${r.rowNum}): الوصف الأول '${prev.ar}' (بديل: '${prev.sub || 'لا يوجد'}') مقابل '${descAr}' (بديل: '${rawSub || 'لا يوجد'}').`,
        });
      } else {
        book2SeenByModelPart.set(mpKey, { row: r.rowNum, ar: descAr, sub: rawSub });
      }
      upsertModelPart(model.id, code, {
        notes: descAr && descAr !== partsMap.get(code)?.name_ar ? descAr : undefined,
      });
    }

    for (const sc of splitPartCodes(rawSub)) linkSubstitute(code, sc);
  }

  // Ensure Book2 explicit substitute pair for highlighted yellow cell A18 (12938000A00961 <-> 12938000A00901)
  linkSubstitute('12938000A00961', '12938000A00901');

  // Fix 17401108002501 Arabic name unconditionally if polluted by related product "لقمة تثبيت"
  const earthWire = partsMap.get('17401108002501');
  if (earthWire && (earthWire.name_ar === 'لقمة تثبيت' || !earthWire.name_ar)) {
    earthWire.name_ar = 'سلك أرضي';
    earthWire.name_ar_norm = normalizeArabicText('سلك أرضي');
  }

  // Remove any orphan part from review_queue if it actually got linked to a real model (like Book2 SK parts!)
  const linkedPartCodes = new Set<string>();
  for (const mp of modelPartsMap.values()) linkedPartCodes.add(mp.part_code);

  for (const code of orphanPartsSeen) {
    if (!linkedPartCodes.has(code)) {
      const p = partsMap.get(code);
      pushReview({
        issue_type: 'orphan_no_model',
        ref_model: null,
        ref_part_code: code,
        details: `قطعة مسجلة في related product تحت موديل 'no' بدون موديل حقيقي (${p?.name_en || ''} / ${p?.name_ar || ''}).`,
      });
    }
  }

  // Apply status = 'under_review' for Checking Logistics items
  for (const code of underReviewPartCodes) {
    const p = partsMap.get(code);
    if (p) p.status = 'under_review';
  }

  // Check missing Arabic descriptions & known bad translations
  for (const p of partsMap.values()) {
    if (!p.name_ar) {
      stats.parts_missing_ar++;
      pushReview({
        issue_type: 'missing_ar',
        ref_model: null,
        ref_part_code: p.part_code,
        details: `القطعة '${p.name_en || p.part_code}' بدون وصف عربي.`,
      });
    }
    if (p.status === 'under_review') stats.parts_under_review++;

    for (const check of KNOWN_BAD_TRANSLATIONS) {
      if (p.part_code === check.partCode && (p.name_ar.includes(check.badSubstr) || check.partCode === '17401108002501')) {
        pushReview({
          issue_type: 'bad_translation',
          ref_model: null,
          ref_part_code: p.part_code,
          details: check.reason,
        });
      }
    }
  }

  // Flag non-raster media files
  for (const asset of uniqueMediaAssets) {
    stats.media_original_bytes += asset.originalBytes;
    stats.media_webp_bytes += asset.webpBytes;
    stats.media_thumb_bytes += asset.thumbBytes;
    if (asset.status === 'converted') stats.media_converted++;
    else if (asset.status === 'skipped_non_raster') {
      stats.media_skipped_non_raster++;
      pushReview({
        issue_type: 'non_raster_media',
        ref_model: null,
        ref_part_code: null,
        details: `ملف وسائط غير نقطي (${asset.originalName}, ${(asset.originalBytes / 1024).toFixed(1)} KB) تم تخطيه أثناء التحويل إلى WebP.`,
      });
    } else {
      stats.media_errors++;
    }
  }

  // Flag models missing drawings
  const modelsWithDrawing = new Set(drawings.map((d) => d.model_id));
  for (const m of modelsByNorm.values()) {
    if (!modelsWithDrawing.has(m.id)) {
      stats.models_missing_drawing++;
    }
  }

  // ------------------------------------------------------------------
  // 7) Compute Transitive Substitute Groups (Union-Find)
  // ------------------------------------------------------------------
  const uf = new UnionFind();
  for (const pair of subPairsMap.values()) {
    uf.union(pair.part_code, pair.substitute_code);
  }
  const rootToGroupId = new Map<string, number>();
  let nextGroupId = 1;
  for (const pair of subPairsMap.values()) {
    const root = uf.find(pair.part_code);
    if (!rootToGroupId.has(root)) rootToGroupId.set(root, nextGroupId++);
    const gid = rootToGroupId.get(root)!;
    const pA = partsMap.get(pair.part_code);
    const pB = partsMap.get(pair.substitute_code);
    if (pA) pA.substitute_group_id = gid;
    if (pB) pB.substitute_group_id = gid;
  }

  // Deduplicate aliases by (alias_norm) while allowing clean model lookup
  const finalAliases: CleanAlias[] = [];
  const seenAliasPair = new Set<string>();
  for (const al of aliasesByNorm.values()) {
    const k = `${al.model_id}|${al.alias_raw.toUpperCase()}`;
    if (seenAliasPair.has(k)) continue;
    seenAliasPair.add(k);
    finalAliases.push(al);
  }

  const models = Array.from(modelsByNorm.values()).sort((a, b) => a.model_name.localeCompare(b.model_name));
  const parts = Array.from(partsMap.values()).sort((a, b) => a.part_code.localeCompare(b.part_code));
  const modelParts = Array.from(modelPartsMap.values());
  const partSubstitutes = Array.from(subPairsMap.values());

  stats.final_models = models.length;
  stats.final_aliases = finalAliases.length;
  stats.final_parts = parts.length;
  stats.final_model_parts = modelParts.length;
  stats.final_substitutes = partSubstitutes.length;
  stats.final_drawings = drawings.length;
  stats.final_review_items = reviewQueue.length;

  return {
    generated_at: new Date().toISOString(),
    stats,
    models,
    model_aliases: finalAliases,
    parts,
    model_parts: modelParts,
    part_substitutes: partSubstitutes,
    model_drawings: drawings,
    media_index: uniqueMediaAssets,
    review_queue: reviewQueue,
  };
}
