import path from 'node:path';
import yauzl, { Entry, ZipFile } from 'yauzl';
import sax from 'sax';
import { cleanCellText } from './normalize.js';

export type CellMap = Record<string, string>; // colLetter -> text value
export type RowData = { rowNum: number; cells: CellMap };

export interface SheetDrawingLink {
  sheetName: string;
  sheetIndex: number;
  state: string;
  mediaZipPaths: string[];
  modelHint: string;
}

export interface File3SheetData {
  sheetIndex: number;
  sheetName: string;
  state: string;
  modelHint: string;
  brandHint: string;
  mediaZipPaths: string[];
  rows: RowData[];
}

export interface ExtractedRawData {
  book2Rows: RowData[];
  file2MainRows: RowData[];
  file2SubRows: RowData[];
  file2RelatedRows: RowData[];
  file3Sheets: File3SheetData[];
  file3Media: Map<string, { ext: string; buffer: Buffer }>;
}

function openZip(filePath: string): Promise<ZipFile> {
  return new Promise((resolve, reject) => {
    yauzl.open(filePath, { lazyEntries: true }, (err, zip) => {
      if (err || !zip) reject(err || new Error(`Failed to open ${filePath}`));
      else resolve(zip);
    });
  });
}

function readEntryBuffer(zip: ZipFile, entry: Entry): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    zip.openReadStream(entry, (err, stream) => {
      if (err || !stream) return reject(err || new Error(`Cannot read ${entry.fileName}`));
      const chunks: Buffer[] = [];
      stream.on('data', (c: Buffer) => chunks.push(c));
      stream.on('end', () => resolve(Buffer.concat(chunks)));
      stream.on('error', reject);
    });
  });
}

function listAllEntries(filePath: string): Promise<Map<string, Entry>> {
  return new Promise((resolve, reject) => {
    yauzl.open(filePath, { lazyEntries: true }, (err, zip) => {
      if (err || !zip) return reject(err || new Error(`Failed to open ${filePath}`));
      const map = new Map<string, Entry>();
      zip.readEntry();
      zip.on('entry', (entry: Entry) => {
        map.set(entry.fileName.replace(/\\/g, '/'), entry);
        zip.readEntry();
      });
      zip.on('end', () => {
        zip.close();
        resolve(map);
      });
      zip.on('error', (e) => {
        zip.close();
        reject(e);
      });
    });
  });
}

async function readZipEntriesAsBuffers(
  filePath: string,
  filter: (name: string) => boolean,
): Promise<Map<string, Buffer>> {
  const result = new Map<string, Buffer>();
  const zip = await openZip(filePath);
  await new Promise<void>((resolve, reject) => {
    zip.readEntry();
    zip.on('entry', async (entry: Entry) => {
      const name = entry.fileName.replace(/\\/g, '/');
      if (filter(name)) {
        try {
          const buf = await readEntryBuffer(zip, entry);
          result.set(name, buf);
          zip.readEntry();
        } catch (e) {
          zip.close();
          reject(e);
        }
      } else {
        zip.readEntry();
      }
    });
    zip.on('end', () => {
      zip.close();
      resolve();
    });
    zip.on('error', (e) => {
      zip.close();
      reject(e);
    });
  });
  return result;
}

function normalizeZipPath(baseDir: string, relTarget: string): string {
  const target = relTarget.replace(/\\/g, '/');
  if (target.startsWith('/')) return target.slice(1);
  const parts = (baseDir ? `${baseDir}/${target}` : target).split('/');
  const stack: string[] = [];
  for (const p of parts) {
    if (!p || p === '.') continue;
    if (p === '..') stack.pop();
    else stack.push(p);
  }
  return stack.join('/');
}

function parseXmlRels(xmlText: string): Array<{ id: string; type: string; target: string }> {
  const rels: Array<{ id: string; type: string; target: string }> = [];
  const parser = sax.parser(true, { trim: false });
  parser.onopentag = (node) => {
    if (node.name === 'Relationship' || node.name.endsWith(':Relationship')) {
      rels.push({
        id: String(node.attributes.Id || ''),
        type: String(node.attributes.Type || ''),
        target: String(node.attributes.Target || ''),
      });
    }
  };
  parser.write(xmlText).close();
  return rels;
}

function parseWorkbookSheets(
  wbXml: string,
  relsXml: string,
): Array<{ index: number; name: string; state: string; target: string }> {
  const rels = new Map<string, string>();
  for (const r of parseXmlRels(relsXml)) rels.set(r.id, r.target);

  const sheets: Array<{ index: number; name: string; state: string; target: string }> = [];
  let idx = 1;
  const parser = sax.parser(true, { trim: false });
  parser.onopentag = (node) => {
    if (node.name === 'sheet' || node.name.endsWith(':sheet')) {
      const name = String(node.attributes.name || '');
      const state = String(node.attributes.state || 'visible');
      const rid = String(node.attributes['r:id'] || '');
      const rawTarget = rels.get(rid) || '';
      const target = normalizeZipPath('xl', rawTarget);
      sheets.push({ index: idx++, name, state, target });
    }
  };
  parser.write(wbXml).close();
  return sheets;
}

async function parseSharedStringsStreaming(zip: ZipFile, entry: Entry): Promise<string[]> {
  return new Promise((resolve, reject) => {
    zip.openReadStream(entry, (err, stream) => {
      if (err || !stream) return reject(err || new Error('Failed to read sharedStrings.xml'));
      const list: string[] = [];
      let inSi = false;
      let inT = false;
      let inRPh = false; // ignore phonetic guide text
      let current = '';

      const saxStream = sax.createStream(true, { trim: false });
      saxStream.on('opentag', (node) => {
        const local = node.name.includes(':') ? node.name.split(':')[1] : node.name;
        if (local === 'si') {
          inSi = true;
          current = '';
        } else if (local === 'rPh') {
          inRPh = true;
        } else if (local === 't' && inSi && !inRPh) {
          inT = true;
        }
      });
      saxStream.on('text', (text) => {
        if (inSi && inT && !inRPh) current += text;
      });
      saxStream.on('cdata', (text) => {
        if (inSi && inT && !inRPh) current += text;
      });
      saxStream.on('closetag', (tag) => {
        const local = tag.includes(':') ? tag.split(':')[1] : tag;
        if (local === 't') inT = false;
        else if (local === 'rPh') inRPh = false;
        else if (local === 'si') {
          inSi = false;
          list.push(current);
        }
      });
      saxStream.on('end', () => resolve(list));
      saxStream.on('error', reject);
      stream.pipe(saxStream);
    });
  });
}

async function parseSheetRowsStreaming(
  zip: ZipFile,
  entry: Entry,
  sharedStrings: string[],
  options?: { maxRow?: number; stopWhenOnlyColA?: boolean; minColBNonEmptyLimit?: number },
): Promise<RowData[]> {
  return new Promise((resolve, reject) => {
    zip.openReadStream(entry, (err, stream) => {
      if (err || !stream) return reject(err || new Error(`Failed to read ${entry.fileName}`));
      const rows: RowData[] = [];
      let inRow = false;
      let rowNum = 0;
      let rowCells: CellMap = {};
      let inCell = false;
      let cellCol = '';
      let cellType = '';
      let inV = false;
      let inIs = false;
      let inT = false;
      let cellText = '';
      let stopped = false;

      const maxRow = options?.maxRow ?? Number.MAX_SAFE_INTEGER;

      const saxStream = sax.createStream(true, { trim: false });
      saxStream.on('opentag', (node) => {
        if (stopped) return;
        const local = node.name.includes(':') ? node.name.split(':')[1] : node.name;
        if (local === 'row') {
          inRow = true;
          rowNum = Number(node.attributes.r || rows.length + 1);
          if (rowNum > maxRow) {
            stopped = true;
            stream.destroy();
            resolve(rows);
            return;
          }
          rowCells = {};
        } else if (local === 'c' && inRow) {
          inCell = true;
          const ref = String(node.attributes.r || '');
          cellCol = ref.replace(/\d+/g, '');
          cellType = String(node.attributes.t || '');
          cellText = '';
        } else if (local === 'v' && inCell) {
          inV = true;
          cellText = '';
        } else if (local === 'is' && inCell) {
          inIs = true;
          cellText = '';
        } else if (local === 't' && inIs) {
          inT = true;
        }
      });

      saxStream.on('text', (text) => {
        if (stopped) return;
        if (inV || (inIs && inT)) cellText += text;
      });
      saxStream.on('cdata', (text) => {
        if (stopped) return;
        if (inV || (inIs && inT)) cellText += text;
      });

      saxStream.on('closetag', (tag) => {
        if (stopped) return;
        const local = tag.includes(':') ? tag.split(':')[1] : tag;
        if (local === 'v') {
          inV = false;
        } else if (local === 't' && inIs) {
          inT = false;
        } else if (local === 'is') {
          inIs = false;
        } else if (local === 'c' && inCell) {
          inCell = false;
          let resolved = cellText;
          if (cellType === 's') {
            const idx = Number(cellText);
            resolved = Number.isInteger(idx) && idx >= 0 && idx < sharedStrings.length ? sharedStrings[idx] : cellText;
          }
          const cleaned = cleanCellText(resolved);
          if (cleaned) rowCells[cellCol] = cleaned;
        } else if (local === 'row' && inRow) {
          inRow = false;
          const keys = Object.keys(rowCells);
          if (keys.length > 0) {
            if (options?.stopWhenOnlyColA && rowNum > 5 && keys.length === 1 && keys[0] === 'A') {
              // Skip bloated empty serial-number rows like Top Load rows 1681..1048576
              return;
            }
            rows.push({ rowNum, cells: rowCells });
          }
        }
      });

      saxStream.on('end', () => {
        if (!stopped) resolve(rows);
      });
      saxStream.on('error', (e) => {
        if (!stopped) reject(e);
      });
      stream.pipe(saxStream);
    });
  });
}

async function readWorkbookData(
  filePath: string,
  sheetFilter?: (name: string, state: string, index: number) => boolean,
  rowOpts?: (name: string) => { maxRow?: number; stopWhenOnlyColA?: boolean } | undefined,
): Promise<{
  sheets: Array<{ index: number; name: string; state: string; target: string; rows: RowData[] }>;
  allBuffers: Map<string, Buffer>;
}> {
  const smallBuffers = await readZipEntriesAsBuffers(
    filePath,
    (n) =>
      n === 'xl/workbook.xml' ||
      n === 'xl/_rels/workbook.xml.rels' ||
      n.startsWith('xl/worksheets/_rels/') ||
      n.startsWith('xl/drawings/_rels/') ||
      n.startsWith('xl/media/'),
  );

  const wbXml = smallBuffers.get('xl/workbook.xml')?.toString('utf8') || '';
  const relsXml = smallBuffers.get('xl/_rels/workbook.xml.rels')?.toString('utf8') || '';
  const sheetDefs = parseWorkbookSheets(wbXml, relsXml);
  const selected = sheetDefs.filter((s) => (sheetFilter ? sheetFilter(s.name, s.state, s.index) : true));
  const selectedTargets = new Set(selected.map((s) => s.target));

  // Parse sharedStrings + selected worksheets in a single pass of zip entries
  const entries = await listAllEntries(filePath);
  const zip = await openZip(filePath);
  const ssEntry = entries.get('xl/sharedStrings.xml');
  const sharedStrings = ssEntry ? await parseSharedStringsStreaming(zip, ssEntry) : [];
  zip.close();

  const resultSheets: Array<{ index: number; name: string; state: string; target: string; rows: RowData[] }> = [];

  // Re-open zip cleanly for sequential worksheet streaming (yauzl lazyEntries requires sequential stream reads)
  const zip2 = await openZip(filePath);
  const targetEntries = new Map<string, Entry>();
  await new Promise<void>((resolve, reject) => {
    zip2.readEntry();
    zip2.on('entry', (e: Entry) => {
      const n = e.fileName.replace(/\\/g, '/');
      if (selectedTargets.has(n)) targetEntries.set(n, e);
      zip2.readEntry();
    });
    zip2.on('end', () => resolve());
    zip2.on('error', reject);
  });

  // Note: yauzl closes after EOF on readEntry — open once per entry batch or keep a fresh zip for openReadStream
  zip2.close();

  const zip3 = await openZip(filePath);
  const streamedRows = new Map<string, RowData[]>();
  await new Promise<void>((resolve, reject) => {
    zip3.readEntry();
    zip3.on('entry', async (e: Entry) => {
      const n = e.fileName.replace(/\\/g, '/');
      if (selectedTargets.has(n)) {
        const def = selected.find((s) => s.target === n)!;
        try {
          const r = await parseSheetRowsStreaming(zip3, e, sharedStrings, rowOpts?.(def.name));
          streamedRows.set(n, r);
          zip3.readEntry();
        } catch (err) {
          zip3.close();
          reject(err);
        }
      } else {
        zip3.readEntry();
      }
    });
    zip3.on('end', () => {
      zip3.close();
      resolve();
    });
    zip3.on('error', (e) => {
      zip3.close();
      reject(e);
    });
  });

  for (const s of selected) {
    resultSheets.push({
      ...s,
      rows: streamedRows.get(s.target) || [],
    });
  }

  return { sheets: resultSheets, allBuffers: smallBuffers };
}

function getModelAndBrandFromRows(rows: RowData[], sheetName: string): { modelHint: string; brandHint: string } {
  let modelHint = '';
  let brandHint = '';

  for (const r of rows.slice(0, 12)) {
    const a = (r.cells.A || '').toLowerCase();
    const b = (r.cells.B || '').toLowerCase();
    if (a.startsWith('model') && r.cells.C) modelHint = r.cells.C;
    if (a.startsWith('brand') && r.cells.C) brandHint = r.cells.C;
    if (b.includes('factory model') && r.cells.C && !modelHint) modelHint = r.cells.C;
    if (b.includes('sale model') && r.cells.C && !modelHint) modelHint = r.cells.C;
    if (r.cells.A === 'Description' && r.cells.B === 'Model/Part Name' && r.cells.C && !modelHint) {
      modelHint = r.cells.C;
    }
  }

  if (!modelHint) modelHint = sheetName;
  return { modelHint: cleanCellText(modelHint), brandHint: cleanCellText(brandHint) };
}

export async function extractAllSources(sourceDir: string): Promise<ExtractedRawData> {
  const f1 = path.join(sourceDir, 'Book2.xlsx');
  const f2 = path.join(sourceDir, 'exploded veiw row data.xlsx');
  const f3 = path.join(sourceDir, 'New Exploded View@@@12-9-2025@-@(1).xlsx');

  console.log('  [1/3] Reading Book2.xlsx...');
  const wb1 = await readWorkbookData(f1);
  const book2Rows = wb1.sheets[0]?.rows || [];
  console.log(`        Book2 rows (incl. header): ${book2Rows.length}`);

  console.log('  [2/3] Reading exploded veiw row data.xlsx (streaming)...');
  const wb2 = await readWorkbookData(f2, (name) =>
    ['main data', 'substitute', 'related product'].includes(name.toLowerCase()),
  );
  const file2MainRows = wb2.sheets.find((s) => s.name.toLowerCase() === 'main data')?.rows || [];
  const file2SubRows = wb2.sheets.find((s) => s.name.toLowerCase() === 'substitute')?.rows || [];
  const file2RelatedRows = wb2.sheets.find((s) => s.name.toLowerCase() === 'related product')?.rows || [];
  console.log(
    `        main data: ${file2MainRows.length}, substitute: ${file2SubRows.length}, related product: ${file2RelatedRows.length}`,
  );

  console.log('  [3/3] Reading New Exploded View@@@12-9-2025@-@(1).xlsx (streaming 137 sheets + media)...');
  const skipSheets = new Set(['Pick List', 'WM Brand Type', 'Product Type', 'PivatTable(Front Top)', 'PivatTable(TopLoading)']);
  const wb3 = await readWorkbookData(
    f3,
    (name) => !skipSheets.has(name),
    (name) => (name === 'Top Load' ? { maxRow: 2000, stopWhenOnlyColA: true } : undefined),
  );

  // Build sheet -> media zip path links using worksheet rels -> drawing rels -> xl/media/*
  const file3Media = new Map<string, { ext: string; buffer: Buffer }>();
  for (const [zipPath, buf] of wb3.allBuffers.entries()) {
    if (zipPath.startsWith('xl/media/')) {
      file3Media.set(zipPath, { ext: path.extname(zipPath).toLowerCase(), buffer: buf });
    }
  }

  const file3Sheets: File3SheetData[] = wb3.sheets.map((sh) => {
    const shDir = path.posix.dirname(sh.target);
    const shFile = path.posix.basename(sh.target);
    const shRelsPath = `${shDir}/_rels/${shFile}.rels`;
    const shRelsXml = wb3.allBuffers.get(shRelsPath)?.toString('utf8');
    const mediaZipPaths: string[] = [];

    if (shRelsXml) {
      for (const rel of parseXmlRels(shRelsXml)) {
        if (rel.type.includes('/drawing')) {
          const drawingPath = normalizeZipPath(shDir, rel.target);
          const dDir = path.posix.dirname(drawingPath);
          const dFile = path.posix.basename(drawingPath);
          const dRelsPath = `${dDir}/_rels/${dFile}.rels`;
          const dRelsXml = wb3.allBuffers.get(dRelsPath)?.toString('utf8');
          if (dRelsXml) {
            for (const drel of parseXmlRels(dRelsXml)) {
              if (drel.type.includes('/image')) {
                const mediaPath = normalizeZipPath(dDir, drel.target);
                if (file3Media.has(mediaPath) && !mediaZipPaths.includes(mediaPath)) {
                  mediaZipPaths.push(mediaPath);
                }
              }
            }
          }
        }
      }
    }

    const { modelHint, brandHint } = getModelAndBrandFromRows(sh.rows, sh.name);
    return {
      sheetIndex: sh.index,
      sheetName: sh.name,
      state: sh.state,
      modelHint,
      brandHint,
      mediaZipPaths,
      rows: sh.rows,
    };
  });

  console.log(`        Parsed ${file3Sheets.length} sheets and extracted ${file3Media.size} raw media files.`);
  return {
    book2Rows,
    file2MainRows,
    file2SubRows,
    file2RelatedRows,
    file3Sheets,
    file3Media,
  };
}
