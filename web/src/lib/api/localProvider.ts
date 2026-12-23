import type {
  ApiProvider,
  AppSettings,
  AuditLogItem,
  BulkUpsertResult,
  DashboardStats,
  ModelDetailResponse,
  ModelSummary,
  PartDetailResponse,
  PartSummary,
  PriceHistoryItem,
  ReviewItem,
  SnapshotItem,
  UserProfile,
} from './types';

const TOKEN_KEY = 'sp_local_jwt';
const API_BASE = (import.meta.env.VITE_API_URL as string) || 'http://localhost:8787';

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const token = localStorage.getItem(TOKEN_KEY);
  const headers = new Headers(init?.headers || {});
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (!(init?.body instanceof FormData) && !headers.has('Content-Type') && init?.body) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(`${API_BASE}${path}`, { ...init, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data?.message || data?.error || `HTTP ${res.status}`) as Error & { status?: number; code?: string };
    err.status = res.status;
    err.code = data?.error;
    throw err;
  }
  return data as T;
}

export const localProvider: ApiProvider = {
  mode: 'local',
  getToken: () => localStorage.getItem(TOKEN_KEY),
  getMediaUrl(relPath) {
    if (!relPath) return null;
    const tok = localStorage.getItem(TOKEN_KEY);
    return `${API_BASE}/api/media/${relPath.replace(/^\/+/, '')}${tok ? `?token=${encodeURIComponent(tok)}` : ''}`;
  },
  async login(email, password) {
    const r = await apiFetch<{ token: string; user: UserProfile }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    localStorage.setItem(TOKEN_KEY, r.token);
    return r.user;
  },
  async logout() {
    localStorage.removeItem(TOKEN_KEY);
  },
  async getMe() {
    if (!localStorage.getItem(TOKEN_KEY)) return null;
    try {
      const r = await apiFetch<{ user: UserProfile }>('/api/auth/me');
      return r.user;
    } catch {
      localStorage.removeItem(TOKEN_KEY);
      return null;
    }
  },
  getStats: () => apiFetch<DashboardStats>('/api/dashboard/stats'),
  searchUnified: (q, limit = 30) =>
    apiFetch<{ models: ModelSummary[]; parts: PartSummary[] }>(
      `/api/search/unified?q=${encodeURIComponent(q)}&limit=${limit}`,
    ),
  listModels: (brand = 'ALL', q = '') =>
    apiFetch<{ items: ModelSummary[]; total: number }>(
      `/api/models?brand=${encodeURIComponent(brand)}&q=${encodeURIComponent(q)}`,
    ),
  getModelDetail: (id) => apiFetch<ModelDetailResponse>(`/api/models/${id}`),
  listParts: ({ filter = 'ALL', q = '', model_id, limit = 100, offset = 0 }) => {
    const sp = new URLSearchParams({ filter, q, limit: String(limit), offset: String(offset) });
    if (model_id) sp.set('model_id', String(model_id));
    return apiFetch<{ total: number; items: PartSummary[] }>(`/api/parts?${sp.toString()}`);
  },
  getPartDetail: (code) => apiFetch<PartDetailResponse>(`/api/parts/${encodeURIComponent(code)}`),

  async createPart(payload) {
    const r = await apiFetch<{ part: PartSummary }>('/api/admin/parts', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return r.part;
  },
  async updatePart(code, payload) {
    const r = await apiFetch<{ part: PartSummary }>(`/api/admin/parts/${encodeURIComponent(code)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    return r.part;
  },
  async uploadPartImage(code, full, thumb) {
    const fd = new FormData();
    fd.append('part_code', code);
    fd.append('full', full, `${code}.webp`);
    if (thumb) fd.append('thumb', thumb, `${code}_thumb.webp`);
    await apiFetch('/api/admin/bulk/upload-part-image', { method: 'POST', body: fd });
  },
  async addSubstitute(part_code, substitute_code) {
    await apiFetch('/api/admin/substitutes', {
      method: 'POST',
      body: JSON.stringify({ part_code, substitute_code }),
    });
  },
  async removeSubstitute(part_code, substitute_code) {
    await apiFetch('/api/admin/substitutes', {
      method: 'DELETE',
      body: JSON.stringify({ part_code, substitute_code }),
    });
  },
  async linkModelPart(payload) {
    await apiFetch('/api/admin/model-parts', { method: 'POST', body: JSON.stringify(payload) });
  },
  async createModel(payload) {
    const r = await apiFetch<{ model: ModelSummary }>('/api/admin/models', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return r.model;
  },
  async addModelAlias(modelId, alias_raw) {
    await apiFetch(`/api/admin/models/${modelId}/aliases`, {
      method: 'POST',
      body: JSON.stringify({ alias_raw }),
    });
  },
  async uploadModelDrawing(modelId, file) {
    const fd = new FormData();
    fd.append('file', file);
    await apiFetch(`/api/admin/models/${modelId}/drawings`, { method: 'POST', body: fd });
  },
  cloneSiblingModel: (payload) =>
    apiFetch<{ model: ModelSummary; copied_parts: number }>('/api/admin/models/clone', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  bulkUpsert: (rows, dry_run) =>
    apiFetch<BulkUpsertResult>('/api/admin/bulk/upsert', {
      method: 'POST',
      body: JSON.stringify({ rows, dry_run }),
    }),
  bulkUpdate: (payload) =>
    apiFetch<Record<string, unknown>>('/api/admin/bulk/update', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  listReviewQueue: (status, issueType) =>
    apiFetch<{ total: number; items: ReviewItem[] }>(
      `/api/admin/review-queue?status=${encodeURIComponent(status)}&issue_type=${encodeURIComponent(issueType)}`,
    ),
  async updateReviewItem(id, status) {
    await apiFetch(`/api/admin/review-queue/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
  },
  async listUsers() {
    const r = await apiFetch<{ users: UserProfile[] }>('/api/admin/users');
    return r.users;
  },
  async createUser(payload) {
    const r = await apiFetch<{ user: UserProfile }>('/api/admin/users', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return r.user;
  },
  async updateUser(id, payload) {
    const r = await apiFetch<{ user: UserProfile }>(`/api/admin/users/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    return r.user;
  },
  async resetUserPassword(id, password) {
    await apiFetch(`/api/admin/users/${id}/reset-password`, {
      method: 'POST',
      body: JSON.stringify({ password }),
    });
  },
  listAuditLogs: (action = 'ALL', q = '') =>
    apiFetch<{ total: number; items: AuditLogItem[] }>(
      `/api/admin/audit-logs?action=${encodeURIComponent(action)}&q=${encodeURIComponent(q)}`,
    ),
  listPriceHistory: (q = '') =>
    apiFetch<{ total: number; items: PriceHistoryItem[] }>(
      `/api/admin/price-history?q=${encodeURIComponent(q)}`,
    ),
  async listBackups() {
    const r = await apiFetch<{ items: SnapshotItem[] }>('/api/admin/backups');
    return r.items;
  },
  async createBackup(reason) {
    const r = await apiFetch<{ snapshot: SnapshotItem }>('/api/admin/backups', {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
    return r.snapshot;
  },
  async restoreBackup(id) {
    await apiFetch(`/api/admin/backups/${id}/restore`, { method: 'POST' });
  },
  downloadBackupUrl(id) {
    const tok = localStorage.getItem(TOKEN_KEY);
    return `${API_BASE}/api/admin/backups/${id}/download${tok ? `?token=${encodeURIComponent(tok)}` : ''}`;
  },
  getAppSettings: () => apiFetch<AppSettings>('/api/settings'),
  updateAppSettings: (payload) =>
    apiFetch<AppSettings>('/api/admin/settings', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  async uploadTeamBanner(blob) {
    const fd = new FormData();
    fd.append('file', blob, 'team-banner.webp');
    const r = await apiFetch<{ team_banner_url: string }>('/api/admin/settings/banner', {
      method: 'POST',
      body: fd,
    });
    const url = r.team_banner_url;
    if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('data:')) return url;
    return `${API_BASE}${url}`;
  },
};
