import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import cors from 'cors';
import express, { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import multer from 'multer';
import sharp from 'sharp';
import { computeTax, normalizeAr, normalizeCode, normalizePartCode, round2 } from './normalize.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const apiRoot = path.resolve(__dirname, '..');
const projectRoot = path.resolve(apiRoot, '..');
const etlOutputDir = path.join(projectRoot, 'etl', 'output');
const etlCleanJson = path.join(etlOutputDir, 'clean_data.json');
const etlMediaDir = path.join(etlOutputDir, 'media');
const dataDir = path.join(apiRoot, 'data');
const stateFile = path.join(dataDir, 'state.json');
const snapshotsDir = path.join(dataDir, 'snapshots');
const uploadsDir = path.join(dataDir, 'uploads');

const JWT_SECRET = process.env.LOCAL_JWT_SECRET || 'local-dev-spare-parts-secret-change-in-prod';
const PORT = Number(process.env.PORT || 8787);

// ---------- Data Types ----------
interface UserPermissions {
  can_view_prices: boolean;
  can_export: boolean;
  can_view_gaps: boolean;
}

interface ProfileRecord {
  id: string;
  full_name: string;
  email: string;
  password_hash: string;
  role: 'admin' | 'technician';
  is_active: boolean;
  permissions: UserPermissions;
  created_at: string;
  updated_at: string;
}

interface ModelRecord {
  id: number;
  model_name: string;
  model_norm: string;
  brand: 'TOSHIBA' | 'MIDEA' | 'OTHER';
  product_type: string;
  model_family: string;
  color_variant: string | null;
}

interface AliasRecord {
  id: number;
  model_id: number;
  alias_raw: string;
  alias_norm: string;
}

interface PartRecord {
  part_code: string;
  name_en: string;
  name_ar: string;
  name_ar_norm: string;
  drawing_no: string | null;
  price_before_tax: number | null;
  tax_rate_pct: number;
  tax_amount: number | null;
  price_after_tax: number | null;
  image_path: string | null;
  thumb_path: string | null;
  status: 'active' | 'discontinued' | 'under_review';
  substitute_group_id: number | null;
  updated_at: string;
  updated_by: string | null;
}

interface ModelPartRecord {
  model_id: number;
  part_code: string;
  ex_id: string | null;
  qty: number;
  notes: string | null;
}

interface SubstituteRecord {
  part_code: string;
  substitute_code: string;
}

interface DrawingRecord {
  id: number;
  model_id: number;
  storage_path: string;
  thumb_path: string;
  sort_order: number;
  hotspots: unknown[];
}

interface PriceHistoryRecord {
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

interface AuditLogRecord {
  id: number;
  user_id: string | null;
  user_name: string | null;
  action: 'insert' | 'update' | 'delete' | 'bulk_upsert' | 'bulk_update' | 'restore' | 'media_upload' | 'user_admin';
  entity: string;
  entity_id: string | null;
  old_data: unknown;
  new_data: unknown;
  at: string;
}

interface ReviewItemRecord {
  id: number;
  issue_type: 'orphan_no_model' | 'bad_translation' | 'missing_ar' | 'missing_drawing' | 'duplicate_conflict' | 'non_raster_media';
  ref_model: string | null;
  ref_part_code: string | null;
  details: string;
  status: 'open' | 'resolved' | 'ignored';
  created_at: string;
  resolved_at: string | null;
  resolved_by: string | null;
}

interface SnapshotMeta {
  id: number;
  reason: string;
  filename: string;
  stats: Record<string, number>;
  created_at: string;
  created_by: string | null;
}

interface AppSettingsRecord {
  branch_title_en: string;
  branch_title_ar: string;
  admin_lead_name: string;
  supervisor_name: string;
  support_whatsapp: string;
  show_team_banner: boolean;
  team_banner_caption: string;
  team_banner_url: string | null;
  updated_at: string;
}

const DEFAULT_APP_SETTINGS: AppSettingsRecord = {
  branch_title_en: 'Minya Branch — Spare Parts & Exploded View System',
  branch_title_ar: 'نظام قطع الغيار والرسومات التفكيكية — فرع المنيا',
  admin_lead_name: 'Tarek Hassan Khalaf',
  supervisor_name: '',
  support_whatsapp: '01005502597',
  show_team_banner: false,
  team_banner_caption: 'فريق الإدارة والتشغيل والمخزن — فرع المنيا',
  team_banner_url: null,
  updated_at: new Date().toISOString(),
};

interface LocalDBState {
  seq: { model: number; alias: number; drawing: number; priceHist: number; audit: number; review: number; snapshot: number };
  profiles: ProfileRecord[];
  models: ModelRecord[];
  model_aliases: AliasRecord[];
  parts: PartRecord[];
  model_parts: ModelPartRecord[];
  part_substitutes: SubstituteRecord[];
  model_drawings: DrawingRecord[];
  price_history: PriceHistoryRecord[];
  audit_logs: AuditLogRecord[];
  review_queue: ReviewItemRecord[];
  backup_snapshots: SnapshotMeta[];
  app_settings?: AppSettingsRecord;
}

// ---------- State Management ----------
let db!: LocalDBState;

async function ensureDirs() {
  await fsp.mkdir(dataDir, { recursive: true });
  await fsp.mkdir(snapshotsDir, { recursive: true });
  await fsp.mkdir(path.join(uploadsDir, 'drawings', 'thumbs'), { recursive: true });
  await fsp.mkdir(path.join(uploadsDir, 'parts', 'thumbs'), { recursive: true });
  await fsp.mkdir(path.join(uploadsDir, 'branding'), { recursive: true });
}

function seedProfiles(): ProfileRecord[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'usr-admin-1',
      full_name: 'مدير النظام',
      email: 'admin@local.test',
      password_hash: bcrypt.hashSync('Admin@123', 10),
      role: 'admin',
      is_active: true,
      permissions: { can_view_prices: true, can_export: true, can_view_gaps: true },
      created_at: now,
      updated_at: now,
    },
    {
      id: 'usr-tech-1',
      full_name: 'فني صيانة (بالأسعار)',
      email: 'tech@local.test',
      password_hash: bcrypt.hashSync('Tech@123', 10),
      role: 'technician',
      is_active: true,
      permissions: { can_view_prices: true, can_export: true, can_view_gaps: false },
      created_at: now,
      updated_at: now,
    },
    {
      id: 'usr-tech-2',
      full_name: 'فني صيانة (بدون أسعار)',
      email: 'tech-noprice@local.test',
      password_hash: bcrypt.hashSync('Tech@123', 10),
      role: 'technician',
      is_active: true,
      permissions: { can_view_prices: false, can_export: false, can_view_gaps: false },
      created_at: now,
      updated_at: now,
    },
  ];
}

function recomputeSubstituteGroups() {
  const parent = new Map<string, string>();
  const find = (x: string): string => {
    if (!parent.has(x)) parent.set(x, x);
    let r = x;
    while (parent.get(r) !== r) r = parent.get(r)!;
    let c = x;
    while (parent.get(c) !== r) {
      const n = parent.get(c)!;
      parent.set(c, r);
      c = n;
    }
    return r;
  };
  const union = (a: string, b: string) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(ra < rb ? rb : ra, ra < rb ? ra : rb);
  };

  for (const s of db.part_substitutes) union(s.part_code, s.substitute_code);

  const rootToGid = new Map<string, number>();
  let nextGid = 1;
  const codeToGid = new Map<string, number>();
  for (const s of db.part_substitutes) {
    const r = find(s.part_code);
    if (!rootToGid.has(r)) rootToGid.set(r, nextGid++);
    const gid = rootToGid.get(r)!;
    codeToGid.set(s.part_code, gid);
    codeToGid.set(s.substitute_code, gid);
  }
  for (const p of db.parts) {
    p.substitute_group_id = codeToGid.get(p.part_code) ?? null;
  }
}

async function saveState() {
  const tmp = `${stateFile}.tmp`;
  await fsp.writeFile(tmp, JSON.stringify(db), 'utf8');
  await fsp.rename(tmp, stateFile);
}

async function initState() {
  await ensureDirs();
  if (fs.existsSync(stateFile)) {
    db = JSON.parse(await fsp.readFile(stateFile, 'utf8')) as LocalDBState;
    console.log(
      `Loaded local state: ${db.models.length} models, ${db.parts.length} parts, ${db.model_parts.length} links, ${db.profiles.length} users.`,
    );
    return;
  }

  if (!fs.existsSync(etlCleanJson)) {
    throw new Error(`ETL output not found at ${etlCleanJson}. Run "npm run etl" first!`);
  }
  const clean = JSON.parse(await fsp.readFile(etlCleanJson, 'utf8'));
  const now = new Date().toISOString();

  db = {
    seq: { model: 1, alias: 1, drawing: 1, priceHist: 1, audit: 1, review: 1, snapshot: 1 },
    profiles: seedProfiles(),
    models: clean.models.map((m: ModelRecord) => ({ ...m })),
    model_aliases: clean.model_aliases.map((a: { model_id: number; alias_raw: string; alias_norm: string }, idx: number) => ({
      id: idx + 1,
      ...a,
    })),
    parts: clean.parts.map((p: Partial<PartRecord> & { part_code: string; name_en: string; name_ar: string; tax_rate_pct?: number; price_before_tax?: number | null }) => {
      const taxRate = p.tax_rate_pct ?? 14;
      const priceBefore = p.price_before_tax ?? null;
      const { tax_amount, price_after_tax } = computeTax(priceBefore, taxRate);
      return {
        part_code: p.part_code,
        name_en: p.name_en || '',
        name_ar: p.name_ar || '',
        name_ar_norm: normalizeAr(p.name_ar || ''),
        drawing_no: p.drawing_no || null,
        price_before_tax: priceBefore,
        tax_rate_pct: taxRate,
        tax_amount,
        price_after_tax,
        image_path: p.image_path || null,
        thumb_path: p.thumb_path || null,
        status: p.status || 'active',
        substitute_group_id: p.substitute_group_id ?? null,
        updated_at: now,
        updated_by: null,
      };
    }),
    model_parts: clean.model_parts.map((mp: ModelPartRecord) => ({ ...mp })),
    part_substitutes: clean.part_substitutes.map((s: SubstituteRecord) => ({ ...s })),
    model_drawings: clean.model_drawings.map((d: { model_id: number; storage_path: string; thumb_path: string; sort_order: number }, idx: number) => ({
      id: idx + 1,
      model_id: d.model_id,
      storage_path: d.storage_path,
      thumb_path: d.thumb_path,
      sort_order: d.sort_order,
      hotspots: [],
    })),
    price_history: [],
    audit_logs: [],
    review_queue: clean.review_queue.map((r: Omit<ReviewItemRecord, 'id' | 'status' | 'created_at' | 'resolved_at' | 'resolved_by'>, idx: number) => ({
      id: idx + 1,
      ...r,
      status: 'open' as const,
      created_at: now,
      resolved_at: null,
      resolved_by: null,
    })),
    backup_snapshots: [],
  };

  db.seq.model = db.models.reduce((mx, m) => Math.max(mx, m.id), 0) + 1;
  db.seq.alias = db.model_aliases.length + 1;
  db.seq.drawing = db.model_drawings.length + 1;
  db.seq.review = db.review_queue.length + 1;

  recomputeSubstituteGroups();
  await saveState();
  console.log(
    `Initialized local state from ETL: ${db.models.length} models, ${db.parts.length} parts, ${db.model_parts.length} links, ${db.model_drawings.length} drawings.`,
  );
}

// ---------- Helpers ----------
function canViewPrices(u: ProfileRecord): boolean {
  return u.role === 'admin' || Boolean(u.permissions?.can_view_prices);
}
function canExport(u: ProfileRecord): boolean {
  return u.role === 'admin' || Boolean(u.permissions?.can_export);
}
function canViewGaps(u: ProfileRecord): boolean {
  return u.role === 'admin' || Boolean(u.permissions?.can_view_gaps);
}

function publicProfile(u: ProfileRecord) {
  return {
    id: u.id,
    full_name: u.full_name,
    email: u.email,
    role: u.role,
    is_active: u.is_active,
    permissions: u.permissions,
    created_at: u.created_at,
  };
}

function maskPart(p: PartRecord, showPrices: boolean) {
  const { name_ar_norm: _ignore, ...rest } = p;
  if (showPrices) return rest;
  return {
    ...rest,
    price_before_tax: null,
    tax_rate_pct: null,
    tax_amount: null,
    price_after_tax: null,
  };
}

function addAudit(
  actor: ProfileRecord,
  action: AuditLogRecord['action'],
  entity: string,
  entity_id: string | null,
  old_data: unknown,
  new_data: unknown,
) {
  db.audit_logs.unshift({
    id: db.seq.audit++,
    user_id: actor.id,
    user_name: actor.full_name,
    action,
    entity,
    entity_id,
    old_data,
    new_data,
    at: new Date().toISOString(),
  });
  // Cap in-memory logs safely
  if (db.audit_logs.length > 5000) db.audit_logs.length = 5000;
}

function addPriceHistory(
  partCode: string,
  oldPrice: number | null,
  newPrice: number | null,
  oldTax: number | null,
  newTax: number | null,
  actorId: string | null,
  batchId: string | null = null,
) {
  if (oldPrice === newPrice && oldTax === newTax) return;
  db.price_history.unshift({
    id: db.seq.priceHist++,
    part_code: partCode,
    old_price: oldPrice,
    new_price: newPrice,
    old_tax: oldTax,
    new_tax: newTax,
    batch_id: batchId,
    changed_at: new Date().toISOString(),
    changed_by: actorId,
  });
  if (db.price_history.length > 10000) db.price_history.length = 10000;
}

function linkSubPair(aRaw: string, bRaw: string): boolean {
  const a = normalizePartCode(aRaw);
  const b = normalizePartCode(bRaw);
  if (!a || !b || a === b) return false;
  const [first, second] = a < b ? [a, b] : [b, a];
  const exists = db.part_substitutes.some((s) => s.part_code === first && s.substitute_code === second);
  if (exists) return false;
  if (!db.parts.some((p) => p.part_code === first)) {
    const now = new Date().toISOString();
    db.parts.push({
      part_code: first, name_en: '', name_ar: '', name_ar_norm: '', drawing_no: null,
      price_before_tax: null, tax_rate_pct: 14, tax_amount: null, price_after_tax: null,
      image_path: null, thumb_path: null, status: 'active', substitute_group_id: null,
      updated_at: now, updated_by: null,
    });
  }
  if (!db.parts.some((p) => p.part_code === second)) {
    const now = new Date().toISOString();
    db.parts.push({
      part_code: second, name_en: '', name_ar: '', name_ar_norm: '', drawing_no: null,
      price_before_tax: null, tax_rate_pct: 14, tax_amount: null, price_after_tax: null,
      image_path: null, thumb_path: null, status: 'active', substitute_group_id: null,
      updated_at: now, updated_by: null,
    });
  }
  db.part_substitutes.push({ part_code: first, substitute_code: second });
  return true;
}

async function createSnapshotInternal(reason: string, actor: ProfileRecord): Promise<SnapshotMeta> {
  const id = db.seq.snapshot++;
  const filename = `snapshot_${id}_${Date.now()}.json`;
  const payload = {
    models: db.models,
    model_aliases: db.model_aliases,
    parts: db.parts,
    model_parts: db.model_parts,
    part_substitutes: db.part_substitutes,
    model_drawings: db.model_drawings,
    review_queue: db.review_queue,
  };
  await fsp.writeFile(path.join(snapshotsDir, filename), JSON.stringify(payload), 'utf8');
  const meta: SnapshotMeta = {
    id,
    reason,
    filename,
    stats: {
      models: db.models.length,
      parts: db.parts.length,
      model_parts: db.model_parts.length,
      substitutes: db.part_substitutes.length,
    },
    created_at: new Date().toISOString(),
    created_by: actor.id,
  };
  db.backup_snapshots.unshift(meta);
  // Keep last 10 snapshots
  while (db.backup_snapshots.length > 10) {
    const dropped = db.backup_snapshots.pop();
    if (dropped) {
      await fsp.unlink(path.join(snapshotsDir, dropped.filename)).catch(() => {});
    }
  }
  return meta;
}

// ---------- Express App & Auth Middleware ----------
interface AuthedRequest extends Request {
  user?: ProfileRecord;
}

const app = express();
app.use(cors());
app.use(express.json({ limit: '25mb' }));

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });

function verifyTokenAndUser(req: AuthedRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization || '';
  const queryToken = typeof req.query.token === 'string' ? req.query.token : '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : queryToken;
  if (!token) {
    res.status(401).json({ error: 'UNAUTHORIZED', message: 'يرجى تسجيل الدخول أولاً' });
    return;
  }
  try {
    const decoded = jwt.verify(token, JWT_SECRET) as { sub: string };
    const profile = db.profiles.find((p) => p.id === decoded.sub);
    if (!profile) {
      res.status(401).json({ error: 'PROFILE_NOT_FOUND', message: 'الحساب غير موجود' });
      return;
    }
    if (!profile.is_active) {
      res.status(403).json({ error: 'ACCOUNT_DISABLED', message: 'تم تعطيل هذا الحساب. تواصل مع مدير النظام.' });
      return;
    }
    req.user = profile;
    next();
  } catch {
    res.status(401).json({ error: 'INVALID_TOKEN', message: 'انتهت صلاحية الجلسة، سجل الدخول مجدداً' });
  }
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!req.user || req.user.role !== 'admin') {
    res.status(403).json({ error: 'ADMIN_ONLY', message: 'هذه العملية متاحة لمديري النظام فقط' });
    return;
  }
  next();
}

// ---------- Public Health & Auth ----------
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    mode: 'local',
    models: db?.models.length ?? 0,
    parts: db?.parts.length ?? 0,
  });
});

app.post('/api/auth/login', (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  const user = db.profiles.find((p) => p.email.toLowerCase() === email);
  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    res.status(401).json({ error: 'INVALID_CREDENTIALS', message: 'البريد الإلكتروني أو كلمة المرور غير صحيحة' });
    return;
  }
  if (!user.is_active) {
    res.status(403).json({ error: 'ACCOUNT_DISABLED', message: 'تم تعطيل هذا الحساب. تواصل مع مدير النظام.' });
    return;
  }
  const token = jwt.sign({ sub: user.id }, JWT_SECRET, { expiresIn: '24h' });
  res.json({ token, user: publicProfile(user) });
});

app.get('/api/auth/me', verifyTokenAndUser, (req: AuthedRequest, res) => {
  res.json({ user: publicProfile(req.user!) });
});

// ---------- Protected Media Serving ----------
app.get('/api/media/*', verifyTokenAndUser, (req: AuthedRequest, res) => {
  const relPath = decodeURIComponent((req.params as Record<string, string>)[0] || '').replace(/^\/+/, '');
  if (!relPath || relPath.includes('..')) {
    res.status(400).json({ error: 'INVALID_PATH' });
    return;
  }
  const candidateUpload = path.join(uploadsDir, relPath);
  const candidateEtl = path.join(etlMediaDir, relPath);
  if (fs.existsSync(candidateUpload)) {
    res.sendFile(candidateUpload);
    return;
  }
  if (fs.existsSync(candidateEtl)) {
    res.sendFile(candidateEtl);
    return;
  }
  res.status(404).json({ error: 'MEDIA_NOT_FOUND' });
});

// ---------- Dashboard Stats ----------
app.get('/api/dashboard/stats', verifyTokenAndUser, (req: AuthedRequest, res) => {
  const u = req.user!;
  const gaps = canViewGaps(u);
  const modelsWithDrawing = new Set(db.model_drawings.map((d) => d.model_id));
  res.json({
    total_models: db.models.length,
    total_parts: db.parts.length,
    total_links: db.model_parts.length,
    no_price: gaps ? db.parts.filter((p) => p.price_before_tax === null).length : null,
    no_img: gaps ? db.parts.filter((p) => !p.image_path).length : null,
    no_ar: gaps ? db.parts.filter((p) => !p.name_ar.trim()).length : null,
    has_sub: db.parts.filter((p) => p.substitute_group_id !== null).length,
    open_reviews: u.role === 'admin' ? db.review_queue.filter((r) => r.status === 'open').length : null,
    models_without_drawing: u.role === 'admin' ? db.models.filter((m) => !modelsWithDrawing.has(m.id)).length : null,
  });
});

// ---------- Unified Search ----------
app.get('/api/search/unified', verifyTokenAndUser, (req: AuthedRequest, res) => {
  const q = String(req.query.q || '').trim();
  const limit = Math.min(Number(req.query.limit || 30), 100);
  if (!q) {
    res.json({ models: [], parts: [] });
    return;
  }

  const normCode = normalizeCode(q);
  const normAr = normalizeAr(q);
  const lowerQ = q.toLowerCase();
  const showPrice = canViewPrices(req.user!);

  const modelPartCount = new Map<number, number>();
  for (const mp of db.model_parts) modelPartCount.set(mp.model_id, (modelPartCount.get(mp.model_id) || 0) + 1);
  const modelsWithDrawing = new Set(db.model_drawings.map((d) => d.model_id));

  const aliasMatches = new Set<number>();
  if (normCode) {
    for (const a of db.model_aliases) {
      if (a.alias_norm.includes(normCode)) aliasMatches.add(a.model_id);
    }
  }

  const matchedModels = db.models
    .filter((m) => (normCode && m.model_norm.includes(normCode)) || aliasMatches.has(m.id))
    .sort((a, b) => {
      const sa = a.model_norm === normCode ? 0 : a.model_norm.startsWith(normCode) ? 1 : 2;
      const sb = b.model_norm === normCode ? 0 : b.model_norm.startsWith(normCode) ? 1 : 2;
      if (sa !== sb) return sa - sb;
      return a.model_name.localeCompare(b.model_name);
    })
    .slice(0, 25)
    .map((m) => ({
      ...m,
      parts_count: modelPartCount.get(m.id) || 0,
      has_drawing: modelsWithDrawing.has(m.id),
    }));

  const partModelCount = new Map<string, number>();
  for (const mp of db.model_parts) partModelCount.set(mp.part_code, (partModelCount.get(mp.part_code) || 0) + 1);

  const matchedParts = db.parts
    .filter(
      (p) =>
        (normCode && p.part_code.includes(normCode)) ||
        (normAr && p.name_ar_norm.includes(normAr)) ||
        p.name_en.toLowerCase().includes(lowerQ),
    )
    .sort((a, b) => {
      const sa = a.part_code === normCode ? 0 : a.part_code.startsWith(normCode) ? 1 : 2;
      const sb = b.part_code === normCode ? 0 : b.part_code.startsWith(normCode) ? 1 : 2;
      if (sa !== sb) return sa - sb;
      return a.part_code.localeCompare(b.part_code);
    })
    .slice(0, limit)
    .map((p) => ({
      ...maskPart(p, showPrice),
      models_count: partModelCount.get(p.part_code) || 0,
    }));

  res.json({ models: matchedModels, parts: matchedParts });
});

// ---------- Models ----------
app.get('/api/models', verifyTokenAndUser, (req: AuthedRequest, res) => {
  const brand = String(req.query.brand || '').toUpperCase();
  const q = normalizeCode(String(req.query.q || ''));
  const modelPartCount = new Map<number, number>();
  for (const mp of db.model_parts) modelPartCount.set(mp.model_id, (modelPartCount.get(mp.model_id) || 0) + 1);
  const modelsWithDrawing = new Map<number, number>();
  for (const d of db.model_drawings) modelsWithDrawing.set(d.model_id, (modelsWithDrawing.get(d.model_id) || 0) + 1);

  const items = db.models
    .filter((m) => {
      if (brand && brand !== 'ALL' && m.brand !== brand) return false;
      if (q) {
        if (m.model_norm.includes(q)) return true;
        return db.model_aliases.some((a) => a.model_id === m.id && a.alias_norm.includes(q));
      }
      return true;
    })
    .map((m) => ({
      ...m,
      parts_count: modelPartCount.get(m.id) || 0,
      drawings_count: modelsWithDrawing.get(m.id) || 0,
      aliases: db.model_aliases.filter((a) => a.model_id === m.id).map((a) => a.alias_raw),
    }));

  res.json({ items, total: items.length });
});

app.get('/api/models/:id', verifyTokenAndUser, (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const model = db.models.find((m) => m.id === id);
  if (!model) {
    res.status(404).json({ error: 'NOT_FOUND', message: 'الموديل غير موجود' });
    return;
  }
  const showPrice = canViewPrices(req.user!);
  const siblings = db.models
    .filter((m) => m.model_family === model.model_family && m.id !== model.id)
    .map((m) => ({ id: m.id, model_name: m.model_name, color_variant: m.color_variant }));
  const aliases = db.model_aliases.filter((a) => a.model_id === model.id).map((a) => a.alias_raw);
  const drawings = db.model_drawings
    .filter((d) => d.model_id === model.id)
    .sort((a, b) => a.sort_order - b.sort_order);

  const partMap = new Map(db.parts.map((p) => [p.part_code, p]));
  const partsByGroup = new Map<number, string[]>();
  for (const p of db.parts) {
    if (p.substitute_group_id !== null) {
      const list = partsByGroup.get(p.substitute_group_id) || [];
      list.push(p.part_code);
      partsByGroup.set(p.substitute_group_id, list);
    }
  }

  const parts = db.model_parts
    .filter((mp) => mp.model_id === model.id)
    .map((mp) => {
      const p = partMap.get(mp.part_code);
      if (!p) return null;
      const subs = p.substitute_group_id
        ? (partsByGroup.get(p.substitute_group_id) || []).filter((c) => c !== p.part_code)
        : [];
      return {
        ...maskPart(p, showPrice),
        ex_id: mp.ex_id,
        qty: mp.qty,
        notes: mp.notes,
        substitutes: subs,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort((a, b) => (a.ex_id || 'ZZZ').localeCompare(b.ex_id || 'ZZZ', undefined, { numeric: true }));

  res.json({ model, siblings, aliases, drawings, parts });
});

// ---------- Parts ----------
app.get('/api/parts', verifyTokenAndUser, (req: AuthedRequest, res) => {
  const filter = String(req.query.filter || 'ALL').toUpperCase();
  const q = String(req.query.q || '').trim();
  const modelId = req.query.model_id ? Number(req.query.model_id) : null;
  const limit = Math.min(Number(req.query.limit || 100), 5000);
  const offset = Math.max(Number(req.query.offset || 0), 0);

  if (['NO_PRICE', 'NO_IMG', 'NO_AR'].includes(filter) && !canViewGaps(req.user!)) {
    res.status(403).json({ error: 'FORBIDDEN', message: 'ليس لديك صلاحية عرض فلاتر النواقص' });
    return;
  }

  const showPrice = canViewPrices(req.user!);
  const normCode = normalizeCode(q);
  const normAr = normalizeAr(q);
  const lowerQ = q.toLowerCase();

  let allowedCodes: Set<string> | null = null;
  if (modelId) {
    allowedCodes = new Set(db.model_parts.filter((mp) => mp.model_id === modelId).map((mp) => mp.part_code));
  }

  const partModelCount = new Map<string, number>();
  for (const mp of db.model_parts) partModelCount.set(mp.part_code, (partModelCount.get(mp.part_code) || 0) + 1);

  const filtered = db.parts.filter((p) => {
    if (allowedCodes && !allowedCodes.has(p.part_code)) return false;
    if (filter === 'NO_PRICE' && p.price_before_tax !== null) return false;
    if (filter === 'NO_IMG' && p.image_path !== null) return false;
    if (filter === 'NO_AR' && p.name_ar.trim() !== '') return false;
    if (filter === 'HAS_SUB' && p.substitute_group_id === null) return false;
    if (q) {
      return (
        (normCode && p.part_code.includes(normCode)) ||
        (normAr && p.name_ar_norm.includes(normAr)) ||
        p.name_en.toLowerCase().includes(lowerQ)
      );
    }
    return true;
  });

  const items = filtered.slice(offset, offset + limit).map((p) => ({
    ...maskPart(p, showPrice),
    models_count: partModelCount.get(p.part_code) || 0,
  }));

  res.json({ total: filtered.length, items });
});

app.get('/api/parts/:code', verifyTokenAndUser, (req: AuthedRequest, res) => {
  const code = normalizePartCode(String(req.params.code));
  const part = db.parts.find((p) => p.part_code === code);
  if (!part) {
    res.status(404).json({ error: 'NOT_FOUND', message: 'كود القطعة غير موجود' });
    return;
  }
  const showPrice = canViewPrices(req.user!);
  const modelMap = new Map(db.models.map((m) => [m.id, m]));

  const substitutes = part.substitute_group_id
    ? db.parts
        .filter((p2) => p2.substitute_group_id === part.substitute_group_id && p2.part_code !== part.part_code)
        .map((p2) => ({
          part_code: p2.part_code,
          name_en: p2.name_en,
          name_ar: p2.name_ar,
          status: p2.status,
          price_after_tax: showPrice ? p2.price_after_tax : null,
        }))
    : [];

  const directLinks = db.model_parts.filter((mp) => mp.part_code === code);
  const directModelIds = new Set(directLinks.map((mp) => mp.model_id));

  const models: Array<{
    model_id: number;
    model_name: string;
    brand: string;
    product_type: string;
    ex_id: string | null;
    qty: number;
    link_type: 'direct' | 'substitute';
    via_code: string | null;
  }> = [];

  for (const mp of directLinks) {
    const m = modelMap.get(mp.model_id);
    if (m) {
      models.push({
        model_id: m.id,
        model_name: m.model_name,
        brand: m.brand,
        product_type: m.product_type,
        ex_id: mp.ex_id,
        qty: mp.qty,
        link_type: 'direct',
        via_code: null,
      });
    }
  }

  if (part.substitute_group_id) {
    const subCodes = new Set(substitutes.map((s) => s.part_code));
    const seenSubModels = new Set<number>();
    for (const mp of db.model_parts) {
      if (subCodes.has(mp.part_code) && !directModelIds.has(mp.model_id) && !seenSubModels.has(mp.model_id)) {
        const m = modelMap.get(mp.model_id);
        if (m) {
          seenSubModels.add(m.id);
          models.push({
            model_id: m.id,
            model_name: m.model_name,
            brand: m.brand,
            product_type: m.product_type,
            ex_id: mp.ex_id,
            qty: mp.qty,
            link_type: 'substitute',
            via_code: mp.part_code,
          });
        }
      }
    }
  }

  models.sort((a, b) => a.model_name.localeCompare(b.model_name));
  res.json({ part: maskPart(part, showPrice), substitutes, models });
});

// ---------- Admin: Individual Part CRUD ----------
app.post('/api/admin/parts', verifyTokenAndUser, requireAdmin, async (req: AuthedRequest, res) => {
  const actor = req.user!;
  const body = req.body || {};
  const code = normalizePartCode(body.part_code || '');
  if (!code) {
    res.status(400).json({ error: 'INVALID_CODE', message: 'كود القطعة مطلوب' });
    return;
  }
  const existing = db.parts.find((p) => p.part_code === code);
  if (existing) {
    res.status(409).json({ error: 'EXISTS', message: 'هذا الكود مسجل بالفعل' });
    return;
  }
  const priceBefore =
    body.price_before_tax !== '' && body.price_before_tax !== null && body.price_before_tax !== undefined
      ? round2(Number(body.price_before_tax))
      : null;
  const taxRate = body.tax_rate_pct !== undefined && body.tax_rate_pct !== '' ? Number(body.tax_rate_pct) : 14;
  const { tax_amount, price_after_tax } = computeTax(priceBefore, taxRate);
  const now = new Date().toISOString();

  const newPart: PartRecord = {
    part_code: code,
    name_en: String(body.name_en || '').trim(),
    name_ar: String(body.name_ar || '').trim(),
    name_ar_norm: normalizeAr(String(body.name_ar || '')),
    drawing_no: body.drawing_no ? String(body.drawing_no).trim() : null,
    price_before_tax: priceBefore,
    tax_rate_pct: taxRate,
    tax_amount,
    price_after_tax,
    image_path: null,
    thumb_path: null,
    status: body.status || 'active',
    substitute_group_id: null,
    updated_at: now,
    updated_by: actor.id,
  };
  db.parts.push(newPart);
  if (priceBefore !== null) addPriceHistory(code, null, priceBefore, null, taxRate, actor.id);

  // Link models in same step
  if (Array.isArray(body.model_ids)) {
    for (const mid of body.model_ids) {
      const mIdNum = Number(mid);
      if (db.models.some((m) => m.id === mIdNum) && !db.model_parts.some((mp) => mp.model_id === mIdNum && mp.part_code === code)) {
        db.model_parts.push({
          model_id: mIdNum,
          part_code: code,
          ex_id: body.ex_id ? String(body.ex_id).trim() : null,
          qty: Number(body.qty || 1),
          notes: body.notes ? String(body.notes).trim() : null,
        });
      }
    }
  }
  // Link substitutes in same step
  let subChanged = false;
  if (Array.isArray(body.substitutes)) {
    for (const sc of body.substitutes) {
      if (linkSubPair(code, String(sc))) subChanged = true;
    }
  }
  if (subChanged) recomputeSubstituteGroups();
  addAudit(actor, 'insert', 'parts', code, null, newPart);
  await saveState();
  res.status(201).json({ part: newPart });
});

app.patch('/api/admin/parts/:code', verifyTokenAndUser, requireAdmin, async (req: AuthedRequest, res) => {
  const actor = req.user!;
  const code = normalizePartCode(String(req.params.code));
  const part = db.parts.find((p) => p.part_code === code);
  if (!part) {
    res.status(404).json({ error: 'NOT_FOUND', message: 'القطعة غير موجودة' });
    return;
  }
  const oldSnapshot = { ...part };
  const body = req.body || {};

  if (body.name_en !== undefined) part.name_en = String(body.name_en).trim();
  if (body.name_ar !== undefined) {
    part.name_ar = String(body.name_ar).trim();
    part.name_ar_norm = normalizeAr(part.name_ar);
  }
  if (body.drawing_no !== undefined) part.drawing_no = body.drawing_no ? String(body.drawing_no).trim() : null;
  if (body.status && ['active', 'discontinued', 'under_review'].includes(body.status)) part.status = body.status;

  if (body.price_before_tax !== undefined) {
    part.price_before_tax =
      body.price_before_tax === '' || body.price_before_tax === null ? null : round2(Number(body.price_before_tax));
  }
  if (body.tax_rate_pct !== undefined && body.tax_rate_pct !== '') {
    part.tax_rate_pct = Number(body.tax_rate_pct);
  }
  const { tax_amount, price_after_tax } = computeTax(part.price_before_tax, part.tax_rate_pct);
  part.tax_amount = tax_amount;
  part.price_after_tax = price_after_tax;
  part.updated_at = new Date().toISOString();
  part.updated_by = actor.id;

  addPriceHistory(code, oldSnapshot.price_before_tax, part.price_before_tax, oldSnapshot.tax_rate_pct, part.tax_rate_pct, actor.id);
  addAudit(actor, 'update', 'parts', code, oldSnapshot, { ...part });
  await saveState();
  res.json({ part });
});

app.post('/api/admin/parts/:code/image', verifyTokenAndUser, requireAdmin, upload.single('file'), async (req: AuthedRequest, res) => {
  const actor = req.user!;
  const code = normalizePartCode(String(req.params.code));
  const part = db.parts.find((p) => p.part_code === code);
  if (!part || !req.file) {
    res.status(400).json({ error: 'BAD_REQUEST', message: 'القطعة أو ملف الصورة مفقود' });
    return;
  }
  const fullBuf = await sharp(req.file.buffer).rotate().resize(1200, 1200, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 82 }).toBuffer();
  const thumbBuf = await sharp(fullBuf).resize(300, 300, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 75 }).toBuffer();
  const fullRel = `parts/${code}.webp`;
  const thumbRel = `parts/thumbs/${code}.webp`;
  await fsp.writeFile(path.join(uploadsDir, fullRel), fullBuf);
  await fsp.writeFile(path.join(uploadsDir, thumbRel), thumbBuf);
  part.image_path = fullRel;
  part.thumb_path = thumbRel;
  part.updated_at = new Date().toISOString();
  part.updated_by = actor.id;
  addAudit(actor, 'media_upload', 'parts', code, null, { image_path: fullRel });
  await saveState();
  res.json({ part });
});

// Substitutes management
app.post('/api/admin/substitutes', verifyTokenAndUser, requireAdmin, async (req: AuthedRequest, res) => {
  const actor = req.user!;
  const a = normalizePartCode(req.body?.part_code || '');
  const b = normalizePartCode(req.body?.substitute_code || '');
  if (!a || !b || a === b) {
    res.status(400).json({ error: 'INVALID_PAIR', message: 'لا يمكن ربط كود بنفسه' });
    return;
  }
  const added = linkSubPair(a, b);
  recomputeSubstituteGroups();
  if (added) addAudit(actor, 'insert', 'part_substitutes', `${a}<->${b}`, null, { a, b });
  await saveState();
  res.json({ ok: true, added });
});

app.delete('/api/admin/substitutes', verifyTokenAndUser, requireAdmin, async (req: AuthedRequest, res) => {
  const actor = req.user!;
  const a = normalizePartCode(String(req.body?.part_code || req.query.part_code || ''));
  const b = normalizePartCode(String(req.body?.substitute_code || req.query.substitute_code || ''));
  const before = db.part_substitutes.length;
  db.part_substitutes = db.part_substitutes.filter(
    (s) => !((s.part_code === a && s.substitute_code === b) || (s.part_code === b && s.substitute_code === a)),
  );
  recomputeSubstituteGroups();
  if (db.part_substitutes.length !== before) {
    addAudit(actor, 'delete', 'part_substitutes', `${a}<->${b}`, { a, b }, null);
    await saveState();
  }
  res.json({ ok: true });
});

// Link part to model
app.post('/api/admin/model-parts', verifyTokenAndUser, requireAdmin, async (req: AuthedRequest, res) => {
  const actor = req.user!;
  const modelId = Number(req.body?.model_id);
  const code = normalizePartCode(req.body?.part_code || '');
  if (!db.models.some((m) => m.id === modelId) || !db.parts.some((p) => p.part_code === code)) {
    res.status(400).json({ error: 'INVALID_REF', message: 'الموديل أو القطعة غير موجود' });
    return;
  }
  const existing = db.model_parts.find((mp) => mp.model_id === modelId && mp.part_code === code);
  if (existing) {
    if (req.body.ex_id !== undefined) existing.ex_id = req.body.ex_id || null;
    if (req.body.qty !== undefined) existing.qty = Number(req.body.qty || 1);
    if (req.body.notes !== undefined) existing.notes = req.body.notes || null;
  } else {
    db.model_parts.push({
      model_id: modelId,
      part_code: code,
      ex_id: req.body.ex_id || null,
      qty: Number(req.body.qty || 1),
      notes: req.body.notes || null,
    });
  }
  addAudit(actor, 'update', 'model_parts', `${modelId}:${code}`, null, req.body);
  await saveState();
  res.json({ ok: true });
});

// ---------- Admin: Models, Aliases, Drawings, Clone Sibling ----------
app.post('/api/admin/models', verifyTokenAndUser, requireAdmin, async (req: AuthedRequest, res) => {
  const actor = req.user!;
  const name = String(req.body?.model_name || '').trim();
  const norm = normalizeCode(name);
  if (!name || !norm) {
    res.status(400).json({ error: 'INVALID_NAME', message: 'اسم الموديل مطلوب' });
    return;
  }
  if (db.models.some((m) => m.model_norm === norm)) {
    res.status(409).json({ error: 'EXISTS', message: 'هذا الموديل موجود بالفعل' });
    return;
  }
  const model: ModelRecord = {
    id: db.seq.model++,
    model_name: name,
    model_norm: norm,
    brand: ['TOSHIBA', 'MIDEA', 'OTHER'].includes(req.body?.brand) ? req.body.brand : 'TOSHIBA',
    product_type: String(req.body?.product_type || 'أخرى'),
    model_family: String(req.body?.model_family || name),
    color_variant: req.body?.color_variant ? String(req.body.color_variant).toUpperCase() : null,
  };
  db.models.push(model);
  addAudit(actor, 'insert', 'models', String(model.id), null, model);
  await saveState();
  res.status(201).json({ model });
});

app.post('/api/admin/models/:id/aliases', verifyTokenAndUser, requireAdmin, async (req: AuthedRequest, res) => {
  const actor = req.user!;
  const modelId = Number(req.params.id);
  const aliasRaw = String(req.body?.alias_raw || '').trim();
  const aliasNorm = normalizeCode(aliasRaw);
  if (!aliasRaw || !aliasNorm) {
    res.status(400).json({ error: 'INVALID_ALIAS', message: 'الاسم البديل مطلوب' });
    return;
  }
  db.model_aliases.push({ id: db.seq.alias++, model_id: modelId, alias_raw: aliasRaw, alias_norm: aliasNorm });
  addAudit(actor, 'insert', 'model_aliases', String(modelId), null, { aliasRaw });
  await saveState();
  res.json({ ok: true });
});

app.post('/api/admin/models/:id/drawings', verifyTokenAndUser, requireAdmin, upload.single('file'), async (req: AuthedRequest, res) => {
  const actor = req.user!;
  const modelId = Number(req.params.id);
  const model = db.models.find((m) => m.id === modelId);
  if (!model || !req.file) {
    res.status(400).json({ error: 'BAD_REQUEST', message: 'الموديل أو ملف الرسمة مفقود' });
    return;
  }
  const hash = crypto.createHash('sha256').update(req.file.buffer).digest('hex').slice(0, 14);
  const fullBuf = await sharp(req.file.buffer).rotate().resize(2000, 2000, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 82 }).toBuffer();
  const thumbBuf = await sharp(fullBuf).resize(420, 420, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 75 }).toBuffer();
  const fullRel = `drawings/u_${hash}.webp`;
  const thumbRel = `drawings/thumbs/u_${hash}.webp`;
  await fsp.writeFile(path.join(uploadsDir, fullRel), fullBuf);
  await fsp.writeFile(path.join(uploadsDir, thumbRel), thumbBuf);
  const order = db.model_drawings.filter((d) => d.model_id === modelId).length + 1;
  const drawing: DrawingRecord = {
    id: db.seq.drawing++,
    model_id: modelId,
    storage_path: fullRel,
    thumb_path: thumbRel,
    sort_order: order,
    hotspots: [],
  };
  db.model_drawings.push(drawing);
  addAudit(actor, 'media_upload', 'model_drawings', String(modelId), null, { storage_path: fullRel });
  await saveState();
  res.status(201).json({ drawing });
});

app.post('/api/admin/models/clone', verifyTokenAndUser, requireAdmin, async (req: AuthedRequest, res) => {
  const actor = req.user!;
  const sourceId = Number(req.body?.source_model_id);
  const newName = String(req.body?.new_model_name || '').trim();
  const colorVariant = req.body?.color_variant ? String(req.body.color_variant).toUpperCase() : null;
  const source = db.models.find((m) => m.id === sourceId);
  if (!source || !newName) {
    res.status(400).json({ error: 'BAD_REQUEST', message: 'بيانات النسخ ناقصة' });
    return;
  }
  const newNorm = normalizeCode(newName);
  if (db.models.some((m) => m.model_norm === newNorm)) {
    res.status(409).json({ error: 'EXISTS', message: 'اسم الموديل الجديد مستخدم بالفعل' });
    return;
  }
  const cloned: ModelRecord = {
    id: db.seq.model++,
    model_name: newName,
    model_norm: newNorm,
    brand: source.brand,
    product_type: source.product_type,
    model_family: source.model_family,
    color_variant: colorVariant,
  };
  db.models.push(cloned);
  const srcParts = db.model_parts.filter((mp) => mp.model_id === sourceId);
  for (const mp of srcParts) {
    db.model_parts.push({ ...mp, model_id: cloned.id });
  }
  addAudit(actor, 'insert', 'models', String(cloned.id), { cloned_from: source.model_name }, { ...cloned, copied_parts: srcParts.length });
  await saveState();
  res.status(201).json({ model: cloned, copied_parts: srcParts.length });
});

// ---------- Admin: Bulk Upsert (Dry Run + Auto Snapshot + Atomic Commit) ----------
app.post('/api/admin/bulk/upsert', verifyTokenAndUser, requireAdmin, async (req: AuthedRequest, res) => {
  const actor = req.user!;
  const rows: Array<Record<string, unknown>> = Array.isArray(req.body?.rows) ? req.body.rows : [];
  const dryRun = Boolean(req.body?.dry_run);
  const batchId = crypto.randomUUID();

  let added = 0;
  let updated = 0;
  const errors: Array<{ row: number; part_code: string; error: string }> = [];
  const preview: Array<{ row: number; part_code: string; action: 'insert' | 'update' | 'error'; details: string }> = [];

  if (!dryRun) {
    await createSnapshotInternal(`نسخة تلقائية قبل استيراد جماعي (${rows.length} صف)`, actor);
  }

  let subChanged = false;
  const now = new Date().toISOString();

  rows.forEach((row, idx) => {
    const rowNum = idx + 2; // Excel row number
    const code = normalizePartCode(String(row.part_code ?? row.Part_Code ?? ''));
    if (!code) {
      errors.push({ row: rowNum, part_code: '', error: 'كود القطعة مطلوب' });
      preview.push({ row: rowNum, part_code: '', action: 'error', details: 'كود القطعة مفقود' });
      return;
    }

    const rawPrice = row.price_before_tax ?? row.Price_Before_Tax;
    let parsedPrice: number | undefined;
    if (rawPrice !== undefined && rawPrice !== null && String(rawPrice).trim() !== '') {
      const n = Number(rawPrice);
      if (Number.isNaN(n) || n < 0) {
        errors.push({ row: rowNum, part_code: code, error: `سعر غير صالح: ${rawPrice}` });
        preview.push({ row: rowNum, part_code: code, action: 'error', details: `سعر غير صالح (${rawPrice})` });
        return;
      }
      parsedPrice = round2(n);
    }

    const rawTax = row.tax_rate_pct ?? row.Tax_Rate_Pct;
    let parsedTax: number | undefined;
    if (rawTax !== undefined && rawTax !== null && String(rawTax).trim() !== '') {
      const t = Number(rawTax);
      if (Number.isNaN(t) || t < 0 || t > 100) {
        errors.push({ row: rowNum, part_code: code, error: `نسبة ضريبة غير صالحة: ${rawTax}` });
        preview.push({ row: rowNum, part_code: code, action: 'error', details: `ضريبة غير صالحة (${rawTax})` });
        return;
      }
      parsedTax = round2(t);
    }

    const nameAr = row.name_ar ?? row.Name_AR;
    const nameEn = row.name_en ?? row.Name_EN;
    const customerModel = String(row.customer_model ?? row.Customer_Model ?? '').trim();
    const qtyRaw = row.qty ?? row.QTY;
    const exIdRaw = String(row.ex_id ?? row.EX_ID ?? '').trim();
    const subRaw = String(row.substitute ?? row.Substitute ?? '').trim();

    const existing = db.parts.find((p) => p.part_code === code);
    if (existing) {
      updated++;
      const diffs: string[] = [];
      if (parsedPrice !== undefined && parsedPrice !== existing.price_before_tax) {
        diffs.push(`السعر: ${existing.price_before_tax ?? 'فارغ'} ← ${parsedPrice}`);
      }
      if (parsedTax !== undefined && parsedTax !== existing.tax_rate_pct) {
        diffs.push(`الضريبة: ${existing.tax_rate_pct}% ← ${parsedTax}%`);
      }
      if (nameAr && String(nameAr).trim() !== existing.name_ar) diffs.push(`تحديث الاسم العربي`);
      if (nameEn && String(nameEn).trim() !== existing.name_en) diffs.push(`تحديث الاسم الإنجليزي`);
      if (customerModel) diffs.push(`ربط بموديل ${customerModel}`);
      if (subRaw) diffs.push(`بديل ${subRaw}`);
      preview.push({
        row: rowNum,
        part_code: code,
        action: 'update',
        details: diffs.length ? diffs.join(' | ') : 'بدون تغييرات',
      });

      if (!dryRun) {
        const oldP = existing.price_before_tax;
        const oldT = existing.tax_rate_pct;
        if (parsedPrice !== undefined) existing.price_before_tax = parsedPrice;
        if (parsedTax !== undefined) existing.tax_rate_pct = parsedTax;
        if (nameAr && String(nameAr).trim()) {
          existing.name_ar = String(nameAr).trim();
          existing.name_ar_norm = normalizeAr(existing.name_ar);
        }
        if (nameEn && String(nameEn).trim()) existing.name_en = String(nameEn).trim();
        const calc = computeTax(existing.price_before_tax, existing.tax_rate_pct);
        existing.tax_amount = calc.tax_amount;
        existing.price_after_tax = calc.price_after_tax;
        existing.updated_at = now;
        existing.updated_by = actor.id;
        addPriceHistory(code, oldP, existing.price_before_tax, oldT, existing.tax_rate_pct, actor.id, batchId);
      }
    } else {
      added++;
      preview.push({
        row: rowNum,
        part_code: code,
        action: 'insert',
        details: `إضافة جديدة${parsedPrice !== undefined ? ` — ${parsedPrice} ج.م` : ''}${nameAr ? ` (${String(nameAr).trim()})` : ''}`,
      });

      if (!dryRun) {
        const pBefore = parsedPrice ?? null;
        const tRate = parsedTax ?? 14;
        const calc = computeTax(pBefore, tRate);
        db.parts.push({
          part_code: code,
          name_en: nameEn ? String(nameEn).trim() : '',
          name_ar: nameAr ? String(nameAr).trim() : '',
          name_ar_norm: normalizeAr(nameAr ? String(nameAr).trim() : ''),
          drawing_no: null,
          price_before_tax: pBefore,
          tax_rate_pct: tRate,
          tax_amount: calc.tax_amount,
          price_after_tax: calc.price_after_tax,
          image_path: null,
          thumb_path: null,
          status: 'active',
          substitute_group_id: null,
          updated_at: now,
          updated_by: actor.id,
        });
        if (pBefore !== null) addPriceHistory(code, null, pBefore, null, tRate, actor.id, batchId);
      }
    }

    if (!dryRun) {
      if (customerModel) {
        const mNorm = normalizeCode(customerModel);
        let model = db.models.find((m) => m.model_norm === mNorm);
        if (!model) {
          const alias = db.model_aliases.find((a) => a.alias_norm === mNorm);
          if (alias) model = db.models.find((m) => m.id === alias.model_id);
        }
        if (model) {
          const mp = db.model_parts.find((x) => x.model_id === model!.id && x.part_code === code);
          const qVal = qtyRaw !== undefined && qtyRaw !== '' ? Number(qtyRaw) : 1;
          if (mp) {
            if (exIdRaw) mp.ex_id = exIdRaw;
            if (qVal > 0) mp.qty = qVal;
          } else {
            db.model_parts.push({
              model_id: model.id,
              part_code: code,
              ex_id: exIdRaw || null,
              qty: qVal > 0 ? qVal : 1,
              notes: null,
            });
          }
        }
      }
      if (subRaw && linkSubPair(code, subRaw)) subChanged = true;
    }
  });

  if (!dryRun) {
    if (subChanged) recomputeSubstituteGroups();
    addAudit(actor, 'bulk_upsert', 'parts', batchId, null, { added, updated, errors_count: errors.length, total_rows: rows.length });
    await saveState();
  }

  res.json({ dry_run: dryRun, batch_id: batchId, added, updated, errors, preview: preview.slice(0, 500) });
});

// ---------- Admin: Bulk Filter Update ----------
app.post('/api/admin/bulk/update', verifyTokenAndUser, requireAdmin, async (req: AuthedRequest, res) => {
  const actor = req.user!;
  const body = req.body || {};
  const partCodes: string[] = Array.isArray(body.part_codes) ? body.part_codes.map((c: string) => normalizePartCode(c)) : [];
  const filter = String(body.filter || '');
  const modelId = body.model_id ? Number(body.model_id) : null;
  const dryRun = Boolean(body.dry_run);
  const action = body.action || {};

  let targets: PartRecord[] = [];
  if (partCodes.length > 0) {
    const set = new Set(partCodes);
    targets = db.parts.filter((p) => set.has(p.part_code));
  } else if (modelId) {
    const set = new Set(db.model_parts.filter((mp) => mp.model_id === modelId).map((mp) => mp.part_code));
    targets = db.parts.filter((p) => set.has(p.part_code));
  } else if (filter === 'NO_PRICE') {
    targets = db.parts.filter((p) => p.price_before_tax === null);
  } else if (filter === 'NO_AR') {
    targets = db.parts.filter((p) => !p.name_ar.trim());
  } else if (filter === 'NO_IMG') {
    targets = db.parts.filter((p) => !p.image_path);
  }

  if (dryRun) {
    res.json({ dry_run: true, matched_count: targets.length, sample: targets.slice(0, 20).map((p) => p.part_code) });
    return;
  }

  await createSnapshotInternal(`نسخة تلقائية قبل تعديل جماعي (${targets.length} قطعة)`, actor);
  const batchId = crypto.randomUUID();
  const now = new Date().toISOString();
  let changed = 0;
  let subChanged = false;

  for (const p of targets) {
    const oldP = p.price_before_tax;
    const oldT = p.tax_rate_pct;
    if (action.fixed_price !== undefined && action.fixed_price !== '') {
      p.price_before_tax = round2(Number(action.fixed_price));
    }
    if (action.price_delta_pct !== undefined && action.price_delta_pct !== '' && p.price_before_tax !== null) {
      p.price_before_tax = round2(p.price_before_tax * (1 + Number(action.price_delta_pct) / 100));
    }
    if (action.tax_rate_pct !== undefined && action.tax_rate_pct !== '') {
      p.tax_rate_pct = round2(Number(action.tax_rate_pct));
    }
    if (action.status && ['active', 'discontinued', 'under_review'].includes(action.status)) {
      p.status = action.status;
    }
    if (action.link_substitute) {
      if (linkSubPair(p.part_code, String(action.link_substitute))) subChanged = true;
    }
    const calc = computeTax(p.price_before_tax, p.tax_rate_pct);
    p.tax_amount = calc.tax_amount;
    p.price_after_tax = calc.price_after_tax;
    p.updated_at = now;
    p.updated_by = actor.id;
    addPriceHistory(p.part_code, oldP, p.price_before_tax, oldT, p.tax_rate_pct, actor.id, batchId);
    changed++;
  }

  if (subChanged) recomputeSubstituteGroups();
  addAudit(actor, 'bulk_update', 'parts', batchId, null, { matched: targets.length, changed, action });
  await saveState();
  res.json({ ok: true, batch_id: batchId, updated: changed });
});

// ---------- Admin: Batch Image Upload (pre-converted WebP full + thumb from browser canvas OR raw image) ----------
app.post('/api/admin/bulk/upload-part-image', verifyTokenAndUser, requireAdmin, upload.fields([{ name: 'full', maxCount: 1 }, { name: 'thumb', maxCount: 1 }]), async (req: AuthedRequest, res) => {
  const actor = req.user!;
  const code = normalizePartCode(String(req.body?.part_code || ''));
  const part = db.parts.find((p) => p.part_code === code);
  if (!part) {
    res.status(404).json({ error: 'CODE_NOT_FOUND', message: `الكود ${code} غير موجود` });
    return;
  }
  const files = req.files as Record<string, Express.Multer.File[]> | undefined;
  const fullFile = files?.full?.[0];
  const thumbFile = files?.thumb?.[0];
  if (!fullFile) {
    res.status(400).json({ error: 'NO_FILE', message: 'ملف الصورة مفقود' });
    return;
  }
  const fullRel = `parts/${code}.webp`;
  const thumbRel = `parts/thumbs/${code}.webp`;
  await fsp.writeFile(path.join(uploadsDir, fullRel), fullFile.buffer);
  if (thumbFile) {
    await fsp.writeFile(path.join(uploadsDir, thumbRel), thumbFile.buffer);
  } else {
    const thumbBuf = await sharp(fullFile.buffer).resize(300, 300, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 75 }).toBuffer();
    await fsp.writeFile(path.join(uploadsDir, thumbRel), thumbBuf);
  }
  part.image_path = fullRel;
  part.thumb_path = thumbRel;
  part.updated_at = new Date().toISOString();
  part.updated_by = actor.id;
  await saveState();
  res.json({ ok: true, part_code: code, image_path: fullRel, thumb_path: thumbRel });
});

// ---------- Admin: Review Queue ----------
app.get('/api/admin/review-queue', verifyTokenAndUser, requireAdmin, (req, res) => {
  const status = String(req.query.status || 'open');
  const issueType = String(req.query.issue_type || 'ALL');
  const items = db.review_queue.filter(
    (r) => (status === 'ALL' || r.status === status) && (issueType === 'ALL' || r.issue_type === issueType),
  );
  res.json({ total: items.length, items: items.slice(0, 300) });
});

app.patch('/api/admin/review-queue/:id', verifyTokenAndUser, requireAdmin, async (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const item = db.review_queue.find((r) => r.id === id);
  if (!item) {
    res.status(404).json({ error: 'NOT_FOUND' });
    return;
  }
  const nextStatus = req.body?.status;
  if (['open', 'resolved', 'ignored'].includes(nextStatus)) {
    item.status = nextStatus;
    item.resolved_at = nextStatus === 'open' ? null : new Date().toISOString();
    item.resolved_by = nextStatus === 'open' ? null : req.user!.id;
  }
  await saveState();
  res.json({ item });
});

// ---------- Admin: Users & Permissions ----------
app.get('/api/admin/users', verifyTokenAndUser, requireAdmin, (_req, res) => {
  res.json({ users: db.profiles.map(publicProfile) });
});

app.post('/api/admin/users', verifyTokenAndUser, requireAdmin, async (req: AuthedRequest, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  const full_name = String(req.body?.full_name || '').trim();
  const role: 'admin' | 'technician' = req.body?.role === 'admin' ? 'admin' : 'technician';
  if (!email || !password || !full_name) {
    res.status(400).json({ error: 'BAD_REQUEST', message: 'الاسم والبريد وكلمة المرور مطلوبة' });
    return;
  }
  if (db.profiles.some((p) => p.email.toLowerCase() === email)) {
    res.status(409).json({ error: 'EXISTS', message: 'البريد الإلكتروني مسجل بالفعل' });
    return;
  }
  const now = new Date().toISOString();
  const created: ProfileRecord = {
    id: `usr-${crypto.randomUUID().slice(0, 8)}`,
    full_name,
    email,
    password_hash: bcrypt.hashSync(password, 10),
    role,
    is_active: true,
    permissions:
      role === 'admin'
        ? { can_view_prices: true, can_export: true, can_view_gaps: true }
        : {
            can_view_prices: Boolean(req.body?.permissions?.can_view_prices ?? true),
            can_export: Boolean(req.body?.permissions?.can_export ?? true),
            can_view_gaps: Boolean(req.body?.permissions?.can_view_gaps ?? false),
          },
    created_at: now,
    updated_at: now,
  };
  db.profiles.push(created);
  addAudit(req.user!, 'user_admin', 'profiles', created.id, null, publicProfile(created));
  await saveState();
  res.status(201).json({ user: publicProfile(created) });
});

app.patch('/api/admin/users/:id', verifyTokenAndUser, requireAdmin, async (req: AuthedRequest, res) => {
  const target = db.profiles.find((p) => p.id === req.params.id);
  if (!target) {
    res.status(404).json({ error: 'NOT_FOUND' });
    return;
  }
  const nextRole = req.body?.role ?? target.role;
  const nextActive = req.body?.is_active ?? target.is_active;

  // Guard: never remove or deactivate the last active admin
  if (target.role === 'admin' && target.is_active && (nextRole !== 'admin' || nextActive === false)) {
    const activeAdmins = db.profiles.filter((p) => p.role === 'admin' && p.is_active).length;
    if (activeAdmins <= 1) {
      res.status(400).json({ error: 'LAST_ADMIN', message: 'لا يمكن تعطيل أو تخفيض صلاحية آخر أدمن نشط' });
      return;
    }
  }

  const oldPub = publicProfile(target);
  if (req.body?.full_name !== undefined) target.full_name = String(req.body.full_name).trim();
  target.role = nextRole === 'admin' ? 'admin' : 'technician';
  target.is_active = Boolean(nextActive);
  if (req.body?.permissions) {
    target.permissions = {
      can_view_prices: Boolean(req.body.permissions.can_view_prices),
      can_export: Boolean(req.body.permissions.can_export),
      can_view_gaps: Boolean(req.body.permissions.can_view_gaps),
    };
  }
  if (target.role === 'admin') {
    target.permissions = { can_view_prices: true, can_export: true, can_view_gaps: true };
  }
  target.updated_at = new Date().toISOString();
  addAudit(req.user!, 'user_admin', 'profiles', target.id, oldPub, publicProfile(target));
  await saveState();
  res.json({ user: publicProfile(target) });
});

app.post('/api/admin/users/:id/reset-password', verifyTokenAndUser, requireAdmin, async (req: AuthedRequest, res) => {
  const target = db.profiles.find((p) => p.id === req.params.id);
  const newPassword = String(req.body?.password || '');
  if (!target || newPassword.length < 6) {
    res.status(400).json({ error: 'BAD_REQUEST', message: 'كلمة المرور يجب أن لا تقل عن 6 أحرف' });
    return;
  }
  target.password_hash = bcrypt.hashSync(newPassword, 10);
  target.updated_at = new Date().toISOString();
  addAudit(req.user!, 'user_admin', 'profiles', target.id, null, { action: 'reset_password' });
  await saveState();
  res.json({ ok: true });
});

// ---------- Admin: Audit Logs & Price History ----------
app.get('/api/admin/audit-logs', verifyTokenAndUser, requireAdmin, (req, res) => {
  const q = String(req.query.q || '').trim().toLowerCase();
  const action = String(req.query.action || 'ALL');
  const items = db.audit_logs.filter((l) => {
    if (action !== 'ALL' && l.action !== action) return false;
    if (q) {
      return (
        (l.entity_id || '').toLowerCase().includes(q) ||
        (l.user_name || '').toLowerCase().includes(q) ||
        l.entity.toLowerCase().includes(q)
      );
    }
    return true;
  });
  res.json({ total: items.length, items: items.slice(0, 300) });
});

app.get('/api/admin/price-history', verifyTokenAndUser, requireAdmin, (req, res) => {
  const q = normalizePartCode(String(req.query.q || ''));
  const items = db.price_history.filter((h) => !q || h.part_code.includes(q));
  res.json({ total: items.length, items: items.slice(0, 300) });
});

// ---------- Admin: Backup Snapshots ----------
app.get('/api/admin/backups', verifyTokenAndUser, requireAdmin, (_req, res) => {
  res.json({ items: db.backup_snapshots });
});

app.post('/api/admin/backups', verifyTokenAndUser, requireAdmin, async (req: AuthedRequest, res) => {
  const reason = String(req.body?.reason || 'نسخة احتياطية يدوية').trim();
  const meta = await createSnapshotInternal(reason, req.user!);
  await saveState();
  res.status(201).json({ snapshot: meta });
});

app.get('/api/admin/backups/:id/download', verifyTokenAndUser, requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const meta = db.backup_snapshots.find((s) => s.id === id);
  if (!meta) {
    res.status(404).json({ error: 'NOT_FOUND' });
    return;
  }
  res.download(path.join(snapshotsDir, meta.filename), meta.filename);
});

app.post('/api/admin/backups/:id/restore', verifyTokenAndUser, requireAdmin, async (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const meta = db.backup_snapshots.find((s) => s.id === id);
  if (!meta) {
    res.status(404).json({ error: 'NOT_FOUND', message: 'النسخة غير موجودة' });
    return;
  }
  const fullPath = path.join(snapshotsDir, meta.filename);
  const payload = JSON.parse(await fsp.readFile(fullPath, 'utf8'));
  db.models = payload.models;
  db.model_aliases = payload.model_aliases;
  db.parts = payload.parts;
  db.model_parts = payload.model_parts;
  db.part_substitutes = payload.part_substitutes;
  db.model_drawings = payload.model_drawings;
  db.review_queue = payload.review_queue;
  recomputeSubstituteGroups();
  addAudit(req.user!, 'restore', 'backup_snapshots', String(id), null, { reason: meta.reason, stats: meta.stats });
  await saveState();
  res.json({ ok: true, restored: meta.stats });
});

// ---------- App Settings & Branch Branding ----------
app.get('/api/settings', (_req, res) => {
  res.json({ ...DEFAULT_APP_SETTINGS, ...(db.app_settings || {}) });
});

app.get('/api/branding/:filename', (req, res) => {
  const safeName = path.basename(req.params.filename);
  const fullPath = path.join(uploadsDir, 'branding', safeName);
  if (!fs.existsSync(fullPath)) {
    res.status(404).end();
    return;
  }
  res.sendFile(fullPath);
});

app.patch('/api/admin/settings', verifyTokenAndUser, requireAdmin, async (req: AuthedRequest, res) => {
  const cur: AppSettingsRecord = { ...DEFAULT_APP_SETTINGS, ...(db.app_settings || {}) };
  const body = req.body || {};
  const next: AppSettingsRecord = {
    branch_title_en: typeof body.branch_title_en === 'string' && body.branch_title_en.trim() ? body.branch_title_en.trim() : cur.branch_title_en,
    branch_title_ar: typeof body.branch_title_ar === 'string' && body.branch_title_ar.trim() ? body.branch_title_ar.trim() : cur.branch_title_ar,
    admin_lead_name: typeof body.admin_lead_name === 'string' ? body.admin_lead_name.trim() : cur.admin_lead_name,
    supervisor_name: typeof body.supervisor_name === 'string' ? body.supervisor_name.trim() : cur.supervisor_name,
    support_whatsapp: typeof body.support_whatsapp === 'string' ? body.support_whatsapp.trim() : cur.support_whatsapp,
    show_team_banner: typeof body.show_team_banner === 'boolean' ? body.show_team_banner : cur.show_team_banner,
    team_banner_caption: typeof body.team_banner_caption === 'string' ? body.team_banner_caption.trim() : cur.team_banner_caption,
    team_banner_url: body.team_banner_url === null ? null : typeof body.team_banner_url === 'string' ? (body.team_banner_url.trim() || null) : cur.team_banner_url,
    updated_at: new Date().toISOString(),
  };
  db.app_settings = next;
  addAudit(req.user!, 'update', 'app_settings', '1', { ...cur, team_banner_url: undefined }, { ...next, team_banner_url: undefined });
  await saveState();
  res.json(next);
});

app.post('/api/admin/settings/banner', verifyTokenAndUser, requireAdmin, upload.single('file'), async (req: AuthedRequest, res) => {
  if (!req.file) {
    res.status(400).json({ error: 'BAD_REQUEST', message: 'ملف الصورة مطلوب' });
    return;
  }
  const filename = `team_banner_${Date.now()}.webp`;
  const buf = await sharp(req.file.buffer)
    .rotate()
    .resize(1400, 700, { fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 82 })
    .toBuffer();
  await fsp.writeFile(path.join(uploadsDir, 'branding', filename), buf);
  const url = `/api/branding/${filename}`;
  db.app_settings = { ...DEFAULT_APP_SETTINGS, ...(db.app_settings || {}), team_banner_url: url, updated_at: new Date().toISOString() };
  addAudit(req.user!, 'media_upload', 'app_settings', '1', null, { team_banner_url: url });
  await saveState();
  res.json({ team_banner_url: url });
});

// ---------- Start Server ----------
initState()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`Local API listening on http://localhost:${PORT}`);
      console.log('Seeded accounts:');
      console.log('  Admin:            admin@local.test / Admin@123');
      console.log('  Tech (prices):    tech@local.test / Tech@123');
      console.log('  Tech (no prices): tech-noprice@local.test / Tech@123');
    });
  })
  .catch((err) => {
    console.error('Failed to start Local API:', err);
    process.exit(1);
  });
