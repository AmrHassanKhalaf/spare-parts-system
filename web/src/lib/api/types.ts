export interface UserPermissions {
  can_view_prices: boolean;
  can_export: boolean;
  can_view_gaps: boolean;
}

export interface UserProfile {
  id: string;
  full_name: string;
  email: string;
  role: 'admin' | 'technician';
  is_active: boolean;
  permissions: UserPermissions;
  created_at?: string;
}

export interface DashboardStats {
  total_models: number;
  total_parts: number;
  total_links: number;
  no_price: number | null;
  no_img: number | null;
  no_ar: number | null;
  has_sub: number;
  open_reviews: number | null;
  models_without_drawing: number | null;
}

export interface ModelSummary {
  id: number;
  model_name: string;
  model_norm: string;
  brand: 'TOSHIBA' | 'MIDEA' | 'OTHER';
  product_type: string;
  model_family: string;
  color_variant: string | null;
  parts_count: number;
  has_drawing?: boolean;
  drawings_count?: number;
  aliases?: string[];
}

export interface PartSummary {
  part_code: string;
  name_en: string;
  name_ar: string;
  drawing_no: string | null;
  price_before_tax: number | null;
  tax_rate_pct: number | null;
  tax_amount: number | null;
  price_after_tax: number | null;
  image_path: string | null;
  thumb_path: string | null;
  status: 'active' | 'discontinued' | 'under_review';
  substitute_group_id: number | null;
  updated_at?: string;
  models_count?: number;
}

export interface ModelPartItem extends PartSummary {
  ex_id: string | null;
  qty: number;
  notes: string | null;
  substitutes: string[];
}

export interface DrawingItem {
  id: number;
  model_id: number;
  storage_path: string;
  thumb_path: string;
  sort_order: number;
}

export interface ModelDetailResponse {
  model: Omit<ModelSummary, 'parts_count'>;
  siblings: Array<{ id: number; model_name: string; color_variant: string | null }>;
  aliases: string[];
  drawings: DrawingItem[];
  parts: ModelPartItem[];
}

export interface PartDetailResponse {
  part: PartSummary;
  substitutes: Array<{
    part_code: string;
    name_en: string;
    name_ar: string;
    status: string;
    price_after_tax: number | null;
  }>;
  models: Array<{
    model_id: number;
    model_name: string;
    brand: string;
    product_type: string;
    ex_id: string | null;
    qty: number;
    link_type: 'direct' | 'substitute';
    via_code: string | null;
  }>;
}

export interface ReviewItem {
  id: number;
  issue_type: string;
  ref_model: string | null;
  ref_part_code: string | null;
  details: string;
  status: 'open' | 'resolved' | 'ignored';
  created_at: string;
}

export interface AuditLogItem {
  id: number;
  user_id: string | null;
  user_name: string | null;
  action: string;
  entity: string;
  entity_id: string | null;
  old_data: unknown;
  new_data: unknown;
  at: string;
}

export interface PriceHistoryItem {
  id: number;
  part_code: string;
  old_price: number | null;
  new_price: number | null;
  old_tax: number | null;
  new_tax: number | null;
  batch_id: string | null;
  changed_at: string;
  changed_by: string | null;
}

export interface SnapshotItem {
  id: number;
  reason: string;
  filename?: string;
  stats: Record<string, number>;
  created_at: string;
}

export interface AppSettings {
  branch_title_en: string;
  branch_title_ar: string;
  admin_lead_name: string;
  supervisor_name: string;
  support_whatsapp: string;
  show_team_banner: boolean;
  team_banner_caption: string;
  team_banner_url: string | null;
  updated_at?: string;
}

export interface BulkUpsertResult {
  dry_run: boolean;
  batch_id: string;
  added: number;
  updated: number;
  errors: Array<{ row: number; part_code: string; error: string }>;
  preview: Array<{ row: number; part_code: string; action: 'insert' | 'update' | 'error'; details: string }>;
}

export interface ApiProvider {
  mode: 'local' | 'supabase';
  getToken(): string | null;
  getMediaUrl(relPath: string | null | undefined): string | null;
  login(email: string, password: string): Promise<UserProfile>;
  logout(): Promise<void>;
  getMe(): Promise<UserProfile | null>;
  getStats(): Promise<DashboardStats>;
  searchUnified(q: string, limit?: number): Promise<{ models: ModelSummary[]; parts: PartSummary[] }>;
  listModels(brand?: string, q?: string): Promise<{ items: ModelSummary[]; total: number }>;
  getModelDetail(id: number): Promise<ModelDetailResponse>;
  listParts(params: { filter?: string; q?: string; model_id?: number; limit?: number; offset?: number }): Promise<{ total: number; items: PartSummary[] }>;
  getPartDetail(code: string): Promise<PartDetailResponse>;

  // Admin
  createPart(payload: Record<string, unknown>): Promise<PartSummary>;
  updatePart(code: string, payload: Record<string, unknown>): Promise<PartSummary>;
  uploadPartImage(code: string, full: Blob, thumb?: Blob): Promise<void>;
  addSubstitute(a: string, b: string): Promise<void>;
  removeSubstitute(a: string, b: string): Promise<void>;
  linkModelPart(payload: { model_id: number; part_code: string; ex_id?: string; qty?: number; notes?: string }): Promise<void>;
  createModel(payload: Record<string, unknown>): Promise<ModelSummary>;
  addModelAlias(modelId: number, aliasRaw: string): Promise<void>;
  uploadModelDrawing(modelId: number, file: File): Promise<void>;
  cloneSiblingModel(payload: { source_model_id: number; new_model_name: string; color_variant?: string }): Promise<{ model: ModelSummary; copied_parts: number }>;
  bulkUpsert(rows: Array<Record<string, unknown>>, dryRun: boolean): Promise<BulkUpsertResult>;
  bulkUpdate(payload: Record<string, unknown>): Promise<Record<string, unknown>>;
  listReviewQueue(status: string, issueType: string): Promise<{ total: number; items: ReviewItem[] }>;
  updateReviewItem(id: number, status: 'open' | 'resolved' | 'ignored'): Promise<void>;
  listUsers(): Promise<UserProfile[]>;
  createUser(payload: { full_name: string; email: string; password: string; role: 'admin' | 'technician'; permissions?: UserPermissions }): Promise<UserProfile>;
  updateUser(id: string, payload: Record<string, unknown>): Promise<UserProfile>;
  resetUserPassword(id: string, password: string): Promise<void>;
  listAuditLogs(action?: string, q?: string): Promise<{ total: number; items: AuditLogItem[] }>;
  listPriceHistory(q?: string): Promise<{ total: number; items: PriceHistoryItem[] }>;
  listBackups(): Promise<SnapshotItem[]>;
  createBackup(reason: string): Promise<SnapshotItem>;
  restoreBackup(id: number): Promise<void>;
  downloadBackupUrl(id: number): string;
  getAppSettings(): Promise<AppSettings>;
  updateAppSettings(payload: Partial<AppSettings>): Promise<AppSettings>;
  uploadTeamBanner(blob: Blob): Promise<string>;
}
