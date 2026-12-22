import { createClient } from '@supabase/supabase-js';
import type {
  ApiProvider,
  BulkUpsertResult,
  DashboardStats,
  ModelDetailResponse,
  PartDetailResponse,
  PartSummary,
  UserProfile,
} from './types';

const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL as string) || '';
const SUPABASE_ANON_KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY as string) || '';

export const isSupabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

const supabase = isSupabaseConfigured ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY) : null;

function requireSb() {
  if (!supabase) throw new Error('Supabase غير مهيأ بعد');
  return supabase;
}

export const supabaseProvider: ApiProvider = {
  mode: 'supabase',
  getToken: () => null,
  getMediaUrl(relPath) {
    if (!relPath || !supabase) return null;
    const bucket = relPath.startsWith('parts/') ? 'parts' : 'drawings';
    const clean = relPath.replace(/^(parts|drawings)\//, '');
    return supabase.storage.from(bucket).getPublicUrl(clean).data.publicUrl;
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
    return data;
  },
  async listModels(brand = 'ALL', q = '') {
    const sb = requireSb();
    let query = sb.from('models').select('*', { count: 'exact' }).order('model_name');
    if (brand && brand !== 'ALL') query = query.eq('brand', brand);
    if (q) query = query.ilike('model_norm', `%${q.toUpperCase().replace(/[^A-Z0-9]/g, '')}%`);
    const { data, count, error } = await query;
    if (error) throw error;
    return { items: (data || []).map((m) => ({ ...m, parts_count: 0 })), total: count || 0 };
  },
  async getModelDetail(id) {
    const { data, error } = await requireSb().rpc('get_model_detail', { p_model_id: id });
    if (error) throw error;
    return data as ModelDetailResponse;
  },
  async listParts({ filter = 'ALL', q = '', limit = 100, offset = 0 }) {
    const { data, error } = await requireSb().rpc('list_parts_filtered', {
      p_filter: filter,
      p_query: q,
      p_limit: limit,
      p_offset: offset,
    });
    if (error) throw error;
    return data as { total: number; items: PartSummary[] };
  },
  async getPartDetail(code) {
    const { data, error } = await requireSb().rpc('get_part_detail', { p_part_code: code });
    if (error) throw error;
    return data as PartDetailResponse;
  },
  async createPart(payload) {
    const { data, error } = await requireSb().from('parts').insert(payload).select().single();
    if (error) throw error;
    return data as PartSummary;
  },
  async updatePart(code, payload) {
    const { data, error } = await requireSb().from('parts').update(payload).eq('part_code', code).select().single();
    if (error) throw error;
    return data as PartSummary;
  },
  async uploadPartImage(code, full, thumb) {
    const sb = requireSb();
    await sb.storage.from('parts').upload(`${code}.webp`, full, { contentType: 'image/webp', upsert: true });
    if (thumb) {
      await sb.storage.from('parts').upload(`thumbs/${code}.webp`, thumb, { contentType: 'image/webp', upsert: true });
    }
    await sb.from('parts').update({ image_path: `parts/${code}.webp`, thumb_path: `parts/thumbs/${code}.webp` }).eq('part_code', code);
  },
  async addSubstitute(a, b) {
    const [first, second] = a < b ? [a, b] : [b, a];
    await requireSb().from('part_substitutes').insert({ part_code: first, substitute_code: second });
    await requireSb().rpc('recompute_substitute_groups');
  },
  async removeSubstitute(a, b) {
    const [first, second] = a < b ? [a, b] : [b, a];
    await requireSb().from('part_substitutes').delete().eq('part_code', first).eq('substitute_code', second);
    await requireSb().rpc('recompute_substitute_groups');
  },
  async linkModelPart(payload) {
    await requireSb().from('model_parts').upsert(payload, { onConflict: 'model_id,part_code' });
  },
  async createModel(payload) {
    const { data, error } = await requireSb().from('models').insert(payload).select().single();
    if (error) throw error;
    return { ...data, parts_count: 0 };
  },
  async addModelAlias(modelId, aliasRaw) {
    await requireSb().from('model_aliases').insert({
      model_id: modelId,
      alias_raw: aliasRaw,
      alias_norm: aliasRaw.toUpperCase().replace(/[^A-Z0-9]/g, ''),
    });
  },
  async uploadModelDrawing(modelId, file) {
    const sb = requireSb();
    const path = `u_${modelId}_${Date.now()}.webp`;
    await sb.storage.from('drawings').upload(path, file, { contentType: file.type, upsert: true });
    await sb.from('model_drawings').insert({ model_id: modelId, storage_path: `drawings/${path}`, thumb_path: `drawings/${path}`, sort_order: 99 });
  },
  async cloneSiblingModel() {
    throw new Error('Clone sibling RPC ready in cloud deployment step');
  },
  async bulkUpsert(rows, dryRun) {
    const { data, error } = await requireSb().rpc('bulk_upsert_parts', { p_rows: rows, p_dry_run: dryRun });
    if (error) throw error;
    return data as BulkUpsertResult;
  },
  async bulkUpdate() {
    throw new Error('Bulk update RPC ready in cloud deployment step');
  },
  async listReviewQueue(status, issueType) {
    let q = requireSb().from('review_queue').select('*', { count: 'exact' });
    if (status !== 'ALL') q = q.eq('status', status);
    if (issueType !== 'ALL') q = q.eq('issue_type', issueType);
    const { data, count } = await q.limit(300);
    return { total: count || 0, items: data || [] };
  },
  async updateReviewItem(id, status) {
    await requireSb().from('review_queue').update({ status }).eq('id', id);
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
  async listAuditLogs() {
    const { data, count } = await requireSb().from('audit_logs').select('*', { count: 'exact' }).order('at', { ascending: false }).limit(200);
    return { total: count || 0, items: data || [] };
  },
  async listPriceHistory() {
    const { data, count } = await requireSb().from('price_history').select('*', { count: 'exact' }).order('changed_at', { ascending: false }).limit(200);
    return { total: count || 0, items: data || [] };
  },
  async listBackups() {
    const { data } = await requireSb().from('backup_snapshots').select('*').order('created_at', { ascending: false });
    return data || [];
  },
  async createBackup(reason) {
    const { data, error } = await requireSb().rpc('create_backup_snapshot', { p_reason: reason });
    if (error) throw error;
    return data;
  },
  async restoreBackup() {
    throw new Error('استرجاع النسخ الاحتياطية السحابية يتم عبر Supabase CLI / SQL Dump');
  },
  downloadBackupUrl: () => '#',
};
