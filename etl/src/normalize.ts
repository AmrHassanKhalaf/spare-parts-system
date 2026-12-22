const ARABIC_DIGITS_MAP: Record<string, string> = {
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
  '۰': '0',
  '۱': '1',
  '۲': '2',
  '۳': '3',
  '۴': '4',
  '۵': '5',
  '۶': '6',
  '۷': '7',
  '۸': '8',
  '۹': '9',
};

export function normalizeArabicDigits(input: string): string {
  return input.replace(/[٠-٩۰-۹]/g, (ch) => ARABIC_DIGITS_MAP[ch] ?? ch);
}

export function cleanCellText(input: unknown): string {
  if (input === null || input === undefined) return '';
  let s = String(input);
  s = s.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  s = s.replace(/[\u200B-\u200F\uFEFF]/g, '');
  return s.trim();
}

export function isEmptyOrError(input: string): boolean {
  const t = cleanCellText(input);
  if (!t) return true;
  if (t.startsWith('#')) return true;
  if (t === '0' || t.toLowerCase() === 'null' || t.toLowerCase() === 'n/a' || t === '-') return true;
  return false;
}

export function normalizePartCode(input: unknown): string {
  const raw = cleanCellText(input);
  if (!raw || raw.startsWith('#')) return '';
  const digits = normalizeArabicDigits(raw);
  const cleaned = digits.replace(/[\s\u00A0]+/g, '').toUpperCase();
  if (!cleaned || cleaned === '0' || cleaned === 'N/A' || cleaned === 'NULL' || cleaned === '-') return '';
  return cleaned;
}

export function splitPartCodes(input: unknown): string[] {
  const raw = cleanCellText(input);
  if (!raw || raw.startsWith('#')) return [];
  const parts = raw
    .split(/[\n,;]+/)
    .map((p) => normalizePartCode(p))
    .filter((p) => p.length >= 4);
  return Array.from(new Set(parts));
}

export function normalizeArabicText(input: unknown): string {
  let s = cleanCellText(input);
  if (!s || s.startsWith('#')) return '';
  s = normalizeArabicDigits(s);
  // Remove Arabic diacritics (tashkeel) and tatweel
  s = s.replace(/[\u064B-\u065F\u0670\u0640]/g, '');
  // Unify alef forms, taa marbuta, and alef maksura
  s = s.replace(/[أإآ]/g, 'ا');
  s = s.replace(/ة/g, 'ه');
  s = s.replace(/ى/g, 'ي');
  // Collapse whitespace
  s = s.replace(/\s+/g, ' ').trim().toLowerCase();
  return s;
}

export function balanceParentheses(name: string): string {
  let s = name.trim();
  // Strip stray unmatched trailing/leading parens repeatedly
  while (true) {
    const opens = (s.match(/\(/g) || []).length;
    const closes = (s.match(/\)/g) || []).length;
    if (closes > opens && s.endsWith(')')) {
      s = s.slice(0, -1).trim();
    } else if (opens > closes && s.endsWith('(')) {
      s = s.slice(0, -1).trim();
    } else if (opens > closes && s.startsWith('(')) {
      s = s.slice(1).trim();
    } else if (closes > opens && s.startsWith(')')) {
      s = s.slice(1).trim();
    } else {
      break;
    }
  }
  return s;
}

// Known exact model typos / sheet-name anomalies discovered during forensic audit
const KNOWN_MODEL_CANONICAL_MAP: Record<string, string> = {
  'EG9PO32MX-S': 'EG9P032MX-S',
  'EG9PO32MXS': 'EG9P032MX-S',
  'AW-J800AUPEG(mK)': 'AW-J800AUPEG(MK)',
  'AW-J800AUPEG(MK)': 'AW-J800AUPEG(MK)',
  'TW-J90S2E(WK)': 'TW-J90S2EG(WK)',
  'TW-BJ80S2EG(S2)': 'TW-BJ80S2EG(SK)',
  'MTE02W120 W': 'MTE02W120/W',
  'MTE02W100 W': 'MTE02W100/W',
  'MTE02W140 W': 'MTE02W140/W',
  'MA102W90P GK': 'MA102W90P/GK',
  'MFN09W70B S': 'MFN09W70B/S',
  'MFN09W80B S': 'MFN09W80B/S',
};

const MIDEA_UNDERSCORE_SLASH_PREFIXES = [
  'MFN09W80B',
  'MFN09W70B',
  'MF100W70B',
  'MF100W80B',
  'MF110W80B',
  'MF200W90B',
  'MA200W80P',
  'MA200W100P',
  'MA200W120P',
  'MA200W140P',
  'MA102W90P',
  'MTE02W100',
  'MTE02W120',
  'MTE02W140',
];

export function isNoModelToken(raw: string): boolean {
  const s = cleanCellText(raw).toLowerCase();
  return !s || s === 'no' || s === '0' || s === 'n/a' || s === 'null' || s === '-' || s.startsWith('#');
}

export function canonicalizeModelName(rawInput: string): string {
  let s = cleanCellText(rawInput);
  if (!s) return '';
  s = normalizeArabicDigits(s);
  s = s.replace(/\s*\(\d+\)\s*$/, '').trim(); // strip Excel copy suffix like "(2)"
  s = balanceParentheses(s);
  s = s.replace(/\s+/g, ' ').trim();

  // Check exact map before general normalization
  const direct = KNOWN_MODEL_CANONICAL_MAP[s] ?? KNOWN_MODEL_CANONICAL_MAP[s.toUpperCase()];
  if (direct) return direct;

  // Replace underscore with slash for Midea WM models and space variants
  const upper = s.toUpperCase();
  for (const prefix of MIDEA_UNDERSCORE_SLASH_PREFIXES) {
    if (upper.startsWith(`${prefix}_`) || upper.startsWith(`${prefix} `)) {
      s = `${upper.slice(0, prefix.length)}/${upper.slice(prefix.length + 1)}`;
      return s.trim();
    }
  }

  // Standardize lowercase (mK) -> (MK), (sK) -> (SK), etc.
  s = s.replace(/\(([a-zA-Z]{2})\)$/, (_, code: string) => `(${code.toUpperCase()})`);

  return KNOWN_MODEL_CANONICAL_MAP[s] ?? s;
}

export function normalizeModelKey(input: string): string {
  let s = cleanCellText(input);
  if (!s) return '';
  s = normalizeArabicDigits(s);
  s = s.toUpperCase();
  // Normalize common letter O typed instead of zero inside EG9PO32MX -> EG9P032MX
  s = s.replace(/EG9PO32/g, 'EG9P032');
  return s.replace(/[^A-Z0-9]/g, '');
}

export function extractFamilyAndColor(modelName: string): { family: string; colorVariant: string | null } {
  const clean = modelName.trim();
  // Match trailing parenthetical code like (MK), (SK), (WK), (SG), (MG), (SS), (BK), (06), (37), (37H), (49), (57)
  const m = clean.match(/^(.+?)\(([^()]{1,6})\)(-[A-Z0-9]+)?$/i);
  if (m) {
    const base = m[1].trim();
    const code = m[2].toUpperCase();
    const suffix = m[3] ? m[3].toUpperCase() : '';
    return {
      family: `${base}${suffix}`,
      colorVariant: code,
    };
  }
  return { family: clean, colorVariant: null };
}

export function inferBrandAndType(
  modelName: string,
  brandHint?: string,
): { brand: 'TOSHIBA' | 'MIDEA' | 'OTHER'; productType: string } {
  const m = modelName.toUpperCase();
  const h = (brandHint || '').toUpperCase();

  let brand: 'TOSHIBA' | 'MIDEA' | 'OTHER' = 'OTHER';
  if (h.includes('TOSHIBA')) brand = 'TOSHIBA';
  else if (h.includes('MIDEA')) brand = 'MIDEA';
  else if (
    m.startsWith('TW-') ||
    m.startsWith('TWD-') ||
    m.startsWith('TD-') ||
    m.startsWith('AW-') ||
    m.startsWith('GR-') ||
    m.startsWith('DW-') ||
    m.startsWith('VH-') ||
    m.startsWith('MW3-') ||
    m.startsWith('ML3-') ||
    m.startsWith('RWF-')
  ) {
    brand = 'TOSHIBA';
  } else if (
    m.startsWith('MF') ||
    m.startsWith('MA') ||
    m.startsWith('MT') ||
    m.startsWith('MD') ||
    m.startsWith('EM') ||
    m.startsWith('EG') ||
    m.startsWith('AM') ||
    m.startsWith('MM') ||
    m.startsWith('MGWH') ||
    m.startsWith('JS') ||
    m.startsWith('AF-') ||
    m.startsWith('FS') ||
    m.startsWith('VC') ||
    m.startsWith('16A') ||
    m.startsWith('WQP') ||
    m.startsWith('RLA') ||
    m.startsWith('RT') ||
    m.startsWith('RQ') ||
    m.startsWith('FW') ||
    m.startsWith('F') ||
    m.startsWith('YL') ||
    m.startsWith('10DG')
  ) {
    brand = 'MIDEA';
  }

  let productType = 'أخرى';
  if (m.startsWith('TW-') || m.startsWith('TWD-') || m.startsWith('MF')) {
    productType = 'غسالة أمامية';
  } else if (m.startsWith('TD-')) {
    productType = 'مجفف ملابس';
  } else if (m.startsWith('AW-') || m.startsWith('MA')) {
    productType = 'غسالة علوية';
  } else if (m.startsWith('MTE') || m.startsWith('VH-')) {
    productType = 'غسالة حوضين';
  } else if (m.startsWith('GR-') || m.startsWith('MDRT') || m.startsWith('MDRB') || m.startsWith('MDRU')) {
    productType = 'ثلاجة / ديب فريزر';
  } else if (m.startsWith('DW-') || m.startsWith('MDWEF') || m.startsWith('MDWPF') || m.startsWith('WQP')) {
    productType = 'غسالة أطباق';
  } else if (
    m.startsWith('EM') ||
    m.startsWith('EG') ||
    m.startsWith('AM') ||
    m.startsWith('MM') ||
    m.startsWith('MW') ||
    m.startsWith('ML')
  ) {
    productType = 'ميكروويف';
  } else if (m.startsWith('MFO') || m.startsWith('RLA') || m.startsWith('RT') || m.startsWith('RQ')) {
    productType = 'بوتاجاز / فرن';
  } else if (m.startsWith('JSD') || m.startsWith('JSZ') || m.startsWith('MGWH') || m.startsWith('10DG')) {
    productType = 'سخان مياه';
  } else if (m.startsWith('16A') || m.startsWith('MDVC') || m.startsWith('VC')) {
    productType = 'مكنسة كهربائية';
  } else if (m.startsWith('AF-')) {
    productType = 'قلاية هوائية';
  } else if (m.startsWith('FS') || m.startsWith('FW') || /^F\d/.test(m)) {
    productType = 'مروحة';
  } else if (m.startsWith('RWF') || m.startsWith('YL')) {
    productType = 'مبرد مياه';
  }

  return { brand, productType };
}

export function isArabicText(s: string): boolean {
  return /[\u0600-\u06FF]/.test(s);
}

export function fixKnownArabicTypos(s: string): string {
  let out = cleanCellText(s);
  if (!out || out.startsWith('#')) return '';
  out = out.replace(/غضاء صمامات/g, 'غطاء صمامات');
  out = out.replace(/\s+/g, ' ').trim();
  return out;
}

export function parseQty(val: unknown): number {
  const s = normalizeArabicDigits(cleanCellText(val));
  if (!s || s.startsWith('#')) return 1;
  const n = Number(s);
  if (!Number.isFinite(n) || n <= 0) return 1;
  return Math.round(n * 1000) / 1000;
}
