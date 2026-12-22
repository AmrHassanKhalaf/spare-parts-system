/**
 * Supabase Cloud Loader (idempotent, batched, safe for re-runs).
 * Usage:
 *   1. Fill SUPABASE_SERVICE_ROLE_KEY inside etl/.env
 *   2. Run: cd etl && npm.cmd run load
 */
import 'dotenv/config';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import type { CleanDataset } from './transform.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(__dirname, '..', 'output');
const dataPath = path.join(outDir, 'clean_data.json');
const mediaDir = path.join(outDir, 'media');

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY || SUPABASE_SERVICE_ROLE_KEY.includes('PASTE_YOUR')) {
  console.error('Missing real SUPABASE_SERVICE_ROLE_KEY in etl/.env');
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

async function chunked<T>(arr: T[], size: number, fn: (slice: T[], offset: number) => Promise<void>) {
  for (let i = 0; i < arr.length; i += size) {
    await fn(arr.slice(i, i + size), i);
  }
}

async function main() {
  const raw = await fs.readFile(dataPath, 'utf8');
  const data: CleanDataset = JSON.parse(raw);

  console.log('1) Uploading converted WebP drawings + thumbnails to private bucket "drawings"...');
  const converted = data.media_index.filter((a) => a.status === 'converted' && a.storagePath && a.thumbPath);
  for (let i = 0; i < converted.length; i++) {
    const asset = converted[i];
    const fullKey = asset.storagePath!.replace(/^drawings\//, '');
    const thumbKey = asset.thumbPath!.replace(/^drawings\//, '');
    const fullBuf = await fs.readFile(path.join(mediaDir, asset.storagePath!));
    const thumbBuf = await fs.readFile(path.join(mediaDir, asset.thumbPath!));
    const up1 = await supabase.storage.from('drawings').upload(fullKey, fullBuf, {
      contentType: 'image/webp',
      upsert: true,
    });
    if (up1.error) throw up1.error;
    const up2 = await supabase.storage.from('drawings').upload(thumbKey, thumbBuf, {
      contentType: 'image/webp',
      upsert: true,
    });
    if (up2.error) throw up2.error;
    if ((i + 1) % 20 === 0 || i + 1 === converted.length) {
      console.log(`   Uploaded ${i + 1} / ${converted.length} drawing pairs.`);
    }
  }

  console.log('2) Upserting models...');
  const modelIdMap = new Map<number, number>();
  await chunked(data.models, 200, async (slice) => {
    const { data: inserted, error } = await supabase
      .from('models')
      .upsert(
        slice.map((m) => ({
          model_name: m.model_name,
          model_norm: m.model_norm,
          brand: m.brand,
          product_type: m.product_type,
          model_family: m.model_family,
          color_variant: m.color_variant,
        })),
        { onConflict: 'model_norm' },
      )
      .select('id, model_norm');
    if (error) throw error;
    for (const row of inserted || []) {
      const local = slice.find((m) => m.model_norm === row.model_norm);
      if (local) modelIdMap.set(local.id, row.id);
    }
  });

  console.log('3) Upserting model_aliases (deduplicated by alias_norm)...');
  const aliasDedup = new Map<string, { model_id: number; alias_raw: string; alias_norm: string }>();
  for (const a of data.model_aliases) {
    const mappedId = modelIdMap.get(a.model_id);
    if (!mappedId || !a.alias_norm) continue;
    if (!aliasDedup.has(a.alias_norm)) {
      aliasDedup.set(a.alias_norm, { model_id: mappedId, alias_raw: a.alias_raw, alias_norm: a.alias_norm });
    }
  }
  await chunked(Array.from(aliasDedup.values()), 500, async (slice) => {
    const { error } = await supabase.from('model_aliases').upsert(slice, { onConflict: 'alias_norm' });
    if (error) throw error;
  });

  console.log('4) Upserting parts...');
  await chunked(data.parts, 500, async (slice) => {
    const { error } = await supabase.from('parts').upsert(
      slice.map((p) => ({
        part_code: p.part_code,
        name_en: p.name_en,
        name_ar: p.name_ar,
        drawing_no: p.drawing_no,
        price_before_tax: p.price_before_tax,
        tax_rate_pct: p.tax_rate_pct,
        status: p.status,
        substitute_group_id: p.substitute_group_id,
        image_path: p.image_path,
        thumb_path: p.thumb_path,
      })),
      { onConflict: 'part_code' },
    );
    if (error) throw error;
  });

  console.log('5) Upserting model_parts...');
  const mpRows = data.model_parts
    .map((mp) => ({
      model_id: modelIdMap.get(mp.model_id),
      part_code: mp.part_code,
      ex_id: mp.ex_id,
      qty: mp.qty,
      notes: mp.notes,
    }))
    .filter((mp) => mp.model_id);
  await chunked(mpRows, 500, async (slice) => {
    const { error } = await supabase.from('model_parts').upsert(slice, { onConflict: 'model_id,part_code' });
    if (error) throw error;
  });

  console.log('6) Upserting part_substitutes...');
  await chunked(data.part_substitutes, 500, async (slice) => {
    const { error } = await supabase.from('part_substitutes').upsert(slice, {
      onConflict: 'part_code,substitute_code',
      ignoreDuplicates: true,
    });
    if (error) throw error;
  });

  console.log('7) Upserting model_drawings...');
  const drawingRows = data.model_drawings
    .map((d) => ({
      model_id: modelIdMap.get(d.model_id),
      storage_path: d.storage_path,
      thumb_path: d.thumb_path,
      sort_order: d.sort_order,
    }))
    .filter((d) => d.model_id);
  await chunked(drawingRows, 200, async (slice) => {
    const { error } = await supabase.from('model_drawings').upsert(slice, {
      onConflict: 'model_id,storage_path',
    });
    if (error) throw error;
  });

  console.log('8) Replacing review_queue (open items from ETL)...');
  await supabase.from('review_queue').delete().eq('status', 'open');
  await chunked(data.review_queue, 500, async (slice) => {
    const { error } = await supabase.from('review_queue').insert(
      slice.map((r) => ({
        issue_type: r.issue_type,
        ref_model: r.ref_model,
        ref_part_code: r.ref_part_code,
        details: r.details,
        status: 'open',
      })),
    );
    if (error) throw error;
  });

  console.log('9) Recomputing substitute groups on Postgres...');
  const { error: grpErr } = await supabase.rpc('recompute_substitute_groups');
  if (grpErr) console.warn('Warning recomputing substitute groups:', grpErr.message);

  // Verify live counts
  const [mCnt, pCnt, mpCnt, sCnt, dCnt, rCnt] = await Promise.all([
    supabase.from('models').select('*', { count: 'exact', head: true }),
    supabase.from('parts').select('*', { count: 'exact', head: true }),
    supabase.from('model_parts').select('*', { count: 'exact', head: true }),
    supabase.from('part_substitutes').select('*', { count: 'exact', head: true }),
    supabase.from('model_drawings').select('*', { count: 'exact', head: true }),
    supabase.from('review_queue').select('*', { count: 'exact', head: true }),
  ]);

  console.log('\n=== Supabase Cloud Load Complete! ===');
  console.log({
    models: mCnt.count,
    parts: pCnt.count,
    model_parts: mpCnt.count,
    part_substitutes: sCnt.count,
    model_drawings: dCnt.count,
    review_queue: rCnt.count,
  });
}

main().catch((err) => {
  console.error('Supabase load FAILED:', err);
  process.exit(1);
});
