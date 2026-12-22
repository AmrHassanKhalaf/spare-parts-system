// Shared normalization functions mirroring Postgres & ETL logic
const ARABIC_DIGITS: Record<string, string> = {
  '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4',
  '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
  '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4',
  '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9',
};

export function normalizeDigits(s: string): string {
  return s.replace(/[٠-٩۰-۹]/g, (c) => ARABIC_DIGITS[c] ?? c);
}

export function normalizeAr(s: string): string {
  return normalizeDigits(String(s || ''))
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function normalizeCode(s: string): string {
  return normalizeDigits(String(s || ''))
    .toUpperCase()
    .replace(/EG9PO32/g, 'EG9P032')
    .replace(/[^A-Z0-9]/g, '');
}

export function normalizePartCode(s: string): string {
  return normalizeDigits(String(s || ''))
    .replace(/[\s\u00A0]+/g, '')
    .toUpperCase();
}

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function computeTax(priceBefore: number | null, taxRatePct: number): {
  tax_amount: number | null;
  price_after_tax: number | null;
} {
  if (priceBefore === null || priceBefore === undefined || Number.isNaN(priceBefore)) {
    return { tax_amount: null, price_after_tax: null };
  }
  const tax = round2(priceBefore * (taxRatePct / 100));
  return { tax_amount: tax, price_after_tax: round2(priceBefore + tax) };
}
