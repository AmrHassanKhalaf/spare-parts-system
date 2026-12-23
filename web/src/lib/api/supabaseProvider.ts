import { createClient } from '@supabase/supabase-js';
import type {
  ApiProvider,
  AppSettings,
  BulkUpsertResult,
  DashboardStats,
  ModelDetailResponse,
  ModelSummary,
  PartDetailResponse,
  PartSummary,
  UserProfile,
} from './types';

const FALLBACK_SETTINGS: AppSettings = {
  branch_title_en: 'Minya Branch — Spare Parts & Exploded View System',
  branch_title_ar: 'نظام قطع الغيار والرسومات التفكيكية — فرع المنيا',
  admin_lead_name: 'Tarek Hassan Khalaf',
  supervisor_name: '',
  support_whatsapp: '01005502597',
  show_team_banner: false,
  team_banner_caption: 'فريق الإدارة والتشغيل والمخزن — فرع المنيا',
  team_banner_url: null,
};

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('تعذر قراءة ملف الصورة'));
    reader.readAsDataURL(blob);
  });
}

const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL as string) || '';
const SUPABASE_ANON_KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY as string) || '';

export const isSupabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

const supabase = isSupabaseConfigured ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY) : null;

function requireSb() {
  if (!supabase) throw new Error('Supabase غير مهيأ بعد');
  return supabase;
}

// Batched cache for private Storage Signed URLs (1-hour TTL)
const signedUrlCache = new Map<string, { url: string; expiresAt: number }>();

function splitBucketPath(relPath: string): { bucket: 'parts' | 'drawings'; key: string } {
  if (relPath.startsWith('parts/')) return { bucket: 'parts', key: relPath.slice('parts/'.length) };
  if (relPath.startsWith('drawings/')) return { bucket: 'drawings', key: relPath.slice('drawings/'.length) };
  return { bucket: 'drawings', key: relPath.replace(/^\/+/, '') };
}

async function preloadSignedUrls(paths: Array<string | null | undefined>) {
  if (!supabase) return;
  const now = Date.now();
  const byBucket: Record<'parts' | 'drawings', string[]> = { parts: [], drawings: [] };

  for (const raw of paths) {
    if (!raw) continue;
    const cached = signedUrlCache.get(raw);
    if (cached && cached.expiresAt > now + 60_000) continue;
    const { bucket, key } = splitBucketPath(raw);
    if (!byBucket[bucket].includes(key)) byBucket[bucket].push(key);
  }

  for (const bucket of ['drawings', 'parts'] as const) {
    const keys = byBucket[bucket];
    if (!keys.length) continue;
    // Chunk by 100 keys max per request
    for (let i = 0; i < keys.length; i += 100) {
      const slice = keys.slice(i, i + 100);
      const { data } = await supabase.storage.from(bucket).createSignedUrls(slice, 3600);
      if (data) {
        for (const item of data) {
          if (item.path && item.signedUrl) {
            const rel = `${bucket}/${item.path}`;
            signedUrlCache.set(rel, { url: item.signedUrl, expiresAt: now + 3500_000 });
          }
        }
      }
    }
  }
}

export const supabaseProvider: ApiProvider = {
  mode: 'supabase',
  getToken: () => null,
  getMediaUrl(relPath) {
    if (!relPath) return null;
    const cached = signedUrlCache.get(relPath);
    if (cached && cached.expiresAt > Date.now()) return cached.url;
    return null;
  },
  async login(email, password) {
    const sb = requireSb();
    const { error } = await sb.auth.signInWithPassword({ email, password });
    if (error) throw error;
    const me = await this.getMe();
    if (!me) throw new Error('تعذر تحميل ملف المستخدم أو الحساب معطّل');
    return me;
  },
  async logout() {
    signedUrlCache.clear();
    await requireSb().auth.signOut();
  },
  async getMe() {
    const sb = requireSb();
    const { data: sessionData } = await sb.auth.getSession();
    if (!sessionData.session) return null;
    const { data, error } = await sb.rpc('get_my_profile');
    if (error) return null;
    return data as UserProfile;
  },
  async getStats() {
    const { data, error } = await requireSb().rpc('get_dashboard_stats');
    if (error) throw error;
    return data as DashboardStats;
  },
  async searchUnified(q, limit = 30) {
    const { data, error } = await requireSb().rpc('search_unified', { p_query: q, p_limit: limit });
    if (error) throw error;
    const res = data as { models: ModelSummary[]; parts: PartSummary[] };
    await preloadSignedUrls(res.parts.flatMap((p) => [p.thumb_path, p.image_path]));
    return res;
  },
  async listModels(brand = 'ALL', q = '') {
    const { data, error } = await requireSb().rpc('list_models_enriched', { p_brand: brand, p_query: q });
    if (error) throw error;
    return data as { items: ModelSummary[]; total: number };
  },
  async getModelDetail(id) {
    const { data, error } = await requireSb().rpc('get_model_detail', { p_model_id: id });
    if (error) throw error;
    const res = data as ModelDetailResponse;
    await preloadSignedUrls([
      ...res.drawings.flatMap((d) => [d.storage_path, d.thumb_path]),
      ...res.parts.map((p) => p.thumb_path),
    ]);
    return res;
  },
  async listParts({ filter = 'ALL', q = '', limit = 100, offset = 0 }) {
    const { data, error } = await requireSb().rpc('list_parts_filtered', {
      p_filter: filter,
      p_query: q,
      p_limit: limit,
      p_offset: offset,
    });
    if (error) throw error;
    const res = data as { total: number; items: PartSummary[] };
    await preloadSignedUrls(res.items.flatMap((p) => [p.thumb_path, p.image_path]));
    return res;
  },
  async getPartDetail(code) {
    const { data, error } = await requireSb().rpc('get_part_detail', { p_part_code: code });
    if (error) throw error;
    const res = data as PartDetailResponse;
    if (res?.part) await preloadSignedUrls([res.part.image_path, res.part.thumb_path]);
    return res;
  },
  async createPart(payload) {
    const { data, error } = await requireSb().rpc('admin_upsert_part', { p_payload: payload });
    if (error) throw error;
    return data as PartSummary;
  },
  async updatePart(code, payload) {
    const { data, error } = await requireSb().rpc('admin_upsert_part', {
      p_payload: { ...payload, part_code: code },
    });
    if (error) throw error;
    return data as PartSummary;
  },
  async uploadPartImage(code, full, thumb) {
    const sb = requireSb();
    const { error: u1 } = await sb.storage.from('parts').upload(`${code}.webp`, full, { contentType: 'image/webp', upsert: true });
    if (u1) throw u1;
    if (thumb) {
      const { error: u2 } = await sb.storage.from('parts').upload(`thumbs/${code}.webp`, thumb, { contentType: 'image/webp', upsert: true });
      if (u2) throw u2;
    }
    const { error } = await sb.rpc('admin_update_part_image', {
      p_part_code: code,
      p_image_path: `parts/${code}.webp`,
      p_thumb_path: `parts/thumbs/${code}.webp`,
    });
    if (error) throw error;
  },
  async addSubstitute(a, b) {
    const [first, second] = a < b ? [a, b] : [b, a];
    const { error } = await requireSb().from('part_substitutes').insert({ part_code: first, substitute_code: second });
    if (error) throw error;
    await requireSb().rpc('recompute_substitute_groups');
  },
  async removeSubstitute(a, b) {
    const [first, second] = a < b ? [a, b] : [b, a];
    const { error } = await requireSb().from('part_substitutes').delete().eq('part_code', first).eq('substitute_code', second);
    if (error) throw error;
    await requireSb().rpc('recompute_substitute_groups');
  },
  async linkModelPart(payload) {
    const { error } = await requireSb().from('model_parts').upsert(payload, { onConflict: 'model_id,part_code' });
    if (error) throw error;
  },
  async createModel(payload) {
    const modelName = String(payload.model_name || '').trim();
    const modelNorm = modelName.toUpperCase().replace(/[^A-Z0-9]/g, '');
    const { data, error } = await requireSb()
      .from('models')
      .insert({
        model_name: modelName,
        model_norm: modelNorm,
        brand: payload.brand || 'TOSHIBA',
        product_type: payload.product_type || 'أخرى',
        model_family: payload.model_family || modelName,
        color_variant: payload.color_variant || null,
      })
      .select()
      .single();
    if (error) throw error;
    return { ...data, parts_count: 0 };
  },
  async addModelAlias(modelId, aliasRaw) {
    const { error } = await requireSb().from('model_aliases').insert({
      model_id: modelId,
      alias_raw: aliasRaw,
      alias_norm: aliasRaw.toUpperCase().replace(/[^A-Z0-9]/g, ''),
    });
    if (error) throw error;
  },
  async uploadModelDrawing(modelId, file) {
    const sb = requireSb();
    const key = `u_${modelId}_${Date.now()}.webp`;
    const { error: uErr } = await sb.storage.from('drawings').upload(key, file, { contentType: file.type, upsert: true });
    if (uErr) throw uErr;
    const { error } = await sb.from('model_drawings').insert({
      model_id: modelId,
      storage_path: `drawings/${key}`,
      thumb_path: `drawings/${key}`,
      sort_order: 99,
    });
    if (error) throw error;
  },
  async cloneSiblingModel(payload) {
    const { data, error } = await requireSb().rpc('admin_clone_sibling_model', {
      p_source_model_id: payload.source_model_id,
      p_new_model_name: payload.new_model_name,
      p_color_variant: payload.color_variant || null,
    });
    if (error) throw error;
    return data as { model: ModelSummary; copied_parts: number };
  },
  async bulkUpsert(rows, dryRun) {
    const { data, error } = await requireSb().rpc('bulk_upsert_parts', { p_rows: rows, p_dry_run: dryRun });
    if (error) throw error;
    return data as BulkUpsertResult;
  },
  async bulkUpdate(payload) {
    const { data, error } = await requireSb().rpc('admin_bulk_update_parts', { p_payload: payload });
    if (error) throw error;
    return data as Record<string, unknown>;
  },
  async listReviewQueue(status, issueType) {
    let q = requireSb().from('review_queue').select('*', { count: 'exact' });
    if (status !== 'ALL') q = q.eq('status', status);
    if (issueType !== 'ALL') q = q.eq('issue_type', issueType);
    const { data, count, error } = await q.limit(300);
    if (error) throw error;
    return { total: count || 0, items: data || [] };
  },
  async updateReviewItem(id, status) {
    const { error } = await requireSb().from('review_queue').update({ status }).eq('id', id);
    if (error) throw error;
  },
  async listUsers() {
    const { data, error } = await requireSb().functions.invoke('admin-users', { body: { action: 'list' } });
    if (error) throw error;
    return data.users;
  },
  async createUser(payload) {
    const { data, error } = await requireSb().functions.invoke('admin-users', { body: { action: 'create', ...payload } });
    if (error) throw error;
    return data;
  },
  async updateUser(id, payload) {
    const { data, error } = await requireSb().functions.invoke('admin-users', { body: { action: 'update', id, ...payload } });
    if (error) throw error;
    return data;
  },
  async resetUserPassword(id, password) {
    const { error } = await requireSb().functions.invoke('admin-users', { body: { action: 'reset_password', id, password } });
    if (error) throw error;
  },
  async listAuditLogs(action = 'ALL', q = '') {
    let query = requireSb().from('audit_logs').select('*', { count: 'exact' }).order('at', { ascending: false }).limit(200);
    if (action && action !== 'ALL') query = query.eq('action', action);
    if (q) query = query.ilike('entity_id', `%${q}%`);
    const { data, count, error } = await query;
    if (error) throw error;
    return { total: count || 0, items: (data || []).map((l) => ({ ...l, user_name: l.user_id ? String(l.user_id).slice(0, 8) : null })) };
  },
  async listPriceHistory(q = '') {
    let query = requireSb().from('price_history').select('*', { count: 'exact' }).order('changed_at', { ascending: false }).limit(200);
    if (q) query = query.ilike('part_code', `%${q.toUpperCase().replace(/\s+/g, '')}%`);
    const { data, count, error } = await query;
    if (error) throw error;
    return { total: count || 0, items: data || [] };
  },
  async listBackups() {
    const { data, error } = await requireSb()
      .from('backup_snapshots')
      .select('id, reason, storage_path, stats, created_at')
      .order('created_at', { ascending: false });
    if (error) throw error;
    return data || [];
  },
  async createBackup(reason) {
    const { data, error } = await requireSb().rpc('create_backup_snapshot', { p_reason: reason });
    if (error) throw error;
    return data;
  },
  async restoreBackup(id) {
    const { error } = await requireSb().rpc('restore_backup_snapshot', { p_snapshot_id: id });
    if (error) throw error;
  },
  downloadBackupUrl: () => '#backup-download-via-sql',
  async getAppSettings() {
    const { data, error } = await requireSb().rpc('get_app_settings');
    if (error || !data) return FALLBACK_SETTINGS;
    return { ...FALLBACK_SETTINGS, ...(data as Partial<AppSettings>) };
  },
  async updateAppSettings(payload) {
    const { data, error } = await requireSb().rpc('admin_update_app_settings', { p_payload: payload });
    if (error) {
      if (error.message && error.message.toLowerCase().includes('admin_update_app_settings')) {
        throw new Error('يرجى تشغيل ملف الترقية 003_app_settings.sql في Supabase SQL Editor أولاً.');
      }
      throw error;
    }
    return { ...FALLBACK_SETTINGS, ...(data as Partial<AppSettings>) };
  },
  async uploadTeamBanner(blob) {
    const sb = requireSb();
    const key = `team-banner-${Date.now()}.webp`;
    const { error } = await sb.storage.from('branding').upload(key, blob, {
      contentType: 'image/webp',
      upsert: true,
    });
    if (!error) {
      const { data } = sb.storage.from('branding').getPublicUrl(key);
      if (data?.publicUrl) return data.publicUrl;
    }
    // Seamless fallback if branding bucket has not been created yet
    return blobToDataUrl(blob);
  },
};
