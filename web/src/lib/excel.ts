import * as XLSX from 'xlsx';

export function exportRowsToExcel(rows: Array<Record<string, unknown>>, filename: string, sheetName = 'Data') {
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName);
  XLSX.writeFile(wb, filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`);
}

export function exportRowsToCsv(rows: Array<Record<string, unknown>>, filename: string) {
  const ws = XLSX.utils.json_to_sheet(rows);
  const csv = `\uFEFF${XLSX.utils.sheet_to_csv(ws)}`;
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export async function parseSpreadsheetFile(file: File): Promise<Array<Record<string, unknown>>> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });
  const firstSheet = wb.SheetNames[0];
  if (!firstSheet) return [];
  const ws = wb.Sheets[firstSheet];
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '' });

  // Normalize headers case-insensitively to canonical snake_case keys
  return rawRows.map((raw) => {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(raw)) {
      const key = k.trim().toLowerCase().replace(/\s+/g, '_');
      if (['part_code', 'partcode', 'code', 'الكود', 'كود_القطعة'].includes(key)) out.part_code = v;
      else if (['price_before_tax', 'price', 'السعر', 'السعر_قبل_الضريبة'].includes(key)) out.price_before_tax = v;
      else if (['tax_rate_pct', 'tax', 'tax_rate', 'الضريبة', 'نسبة_الضريبة'].includes(key)) out.tax_rate_pct = v;
      else if (['name_ar', 'arabic_name', 'desc_arabic', 'الوصف_العربي'].includes(key)) out.name_ar = v;
      else if (['name_en', 'english_name', 'desc', 'الوصف_الإنجليزي'].includes(key)) out.name_en = v;
      else if (['customer_model', 'model', 'الموديل'].includes(key)) out.customer_model = v;
      else if (['qty', 'quantity', 'الكمية'].includes(key)) out.qty = v;
      else if (['ex_id', 'exid', 'رقم_الرسم'].includes(key)) out.ex_id = v;
      else if (['substitute', 'sub', 'البديل'].includes(key)) out.substitute = v;
      else out[key] = v;
    }
    return out;
  });
}

export function downloadBulkUpsertTemplate() {
  const sample = [
    {
      Part_Code: '12138000070095',
      Price_Before_Tax: 185,
      Tax_Rate_Pct: 14,
      Name_AR: 'غطاء بيت البورده',
      Name_EN: 'PCB Box Cover',
      Customer_Model: '',
      QTY: '',
      EX_ID: '',
      Substitute: '',
    },
    {
      Part_Code: '99900011122233',
      Price_Before_Tax: 450,
      Tax_Rate_Pct: 14,
      Name_AR: 'قطعة جديدة مثال',
      Name_EN: 'Sample New Part',
      Customer_Model: 'AW-DUHN1600LUPEG(MK)',
      QTY: 1,
      EX_ID: '99',
      Substitute: '',
    },
  ];
  exportRowsToExcel(sample, 'spare_parts_upsert_template.xlsx', 'Template');
}
