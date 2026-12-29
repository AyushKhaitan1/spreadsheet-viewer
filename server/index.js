/**
 * Express API server for Harbor Spreadsheet Viewer.
 *
 * Endpoints:
 *   GET  /api/health
 *   POST /api/upload                                 (multipart field: "file")
 *   POST /api/load-sample                            (loads ./sample.xlsx if available)
 *   POST /api/workbooks/:id/reparse-csv              ({ encoding, delimiter })
 *   GET  /api/workbooks/:id/sheets/:idx/rows         (?offset=0&limit=500&search=&includeHidden=true)
 *   GET  /api/workbooks/:id/sheets/:idx/cell         (?row=0&col=0)
 *   GET  /api/workbooks/:id/sheets/:idx/export.csv   (lossless RFC-4180 UTF-8 BOM CSV export)
 */

import express from 'express';
import cors from 'cors';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseXlsxBuffer } from './parsers/xlsxParser.js';
import { parseCsvBuffer } from './parsers/csvParser.js';
import { saveWorkbook, getEntry, replaceWorkbook, serializeWorkbookMeta } from './store.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const app = express();
const PORT = process.env.PORT || 3001;

app.use(cors());
app.use(express.json());

// Store uploads in memory up to 100 MB
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 100 * 1024 * 1024 },
});

function parseFileBuffer(buffer, fileName) {
  const lower = String(fileName || '').toLowerCase();
  if (lower.endsWith('.xlsx')) {
    return parseXlsxBuffer(buffer, fileName);
  }
  if (lower.endsWith('.csv') || lower.endsWith('.tsv') || lower.endsWith('.txt')) {
    return parseCsvBuffer(buffer, fileName);
  }
  // Fallback: inspect ZIP magic bytes (PK\x03\x04) for .xlsx files
  if (buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04) {
    return parseXlsxBuffer(buffer, fileName);
  }
  throw new Error('Unsupported file type. Please upload an .xlsx or .csv file.');
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.post('/api/upload', upload.single('file'), (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No file uploaded. Attach a file under field name "file".' });
    }
    const { buffer, originalname } = req.file;
    const workbook = parseFileBuffer(buffer, originalname);
    const id = saveWorkbook(workbook, workbook.fileType === 'csv' ? buffer : null);
    return res.json(serializeWorkbookMeta(id, workbook));
  } catch (err) {
    return res.status(400).json({ error: err.message || 'Failed to parse spreadsheet.' });
  }
});

app.post('/api/load-sample', (_req, res) => {
  const samplePath = path.join(ROOT_DIR, 'sample.xlsx');
  try {
    const buffer = fs.readFileSync(samplePath);
    const workbook = parseXlsxBuffer(buffer, 'sample.xlsx');
    const id = saveWorkbook(workbook, null);
    return res.json(serializeWorkbookMeta(id, workbook));
  } catch (err) {
    if (err.code === 'EBUSY' || err.code === 'EACCES' || err.code === 'EPERM') {
      return res.status(423).json({
        error: 'sample.xlsx is currently open in another app (like Excel). Close it or upload it manually.',
      });
    }
    return res.status(404).json({ error: 'sample.xlsx not found on server.' });
  }
});

app.post('/api/workbooks/:id/reparse-csv', (req, res) => {
  const entry = getEntry(req.params.id);
  if (!entry || entry.workbook.fileType !== 'csv' || !entry.rawBuffer) {
    return res.status(404).json({ error: 'CSV workbook not found.' });
  }
  try {
    const { encoding, delimiter } = req.body || {};
    const updated = parseCsvBuffer(entry.rawBuffer, entry.workbook.fileName, {
      encoding: encoding || undefined,
      delimiter: delimiter || undefined,
    });
    replaceWorkbook(entry.id, updated);
    return res.json(serializeWorkbookMeta(entry.id, updated));
  } catch (err) {
    return res.status(400).json({ error: err.message || 'Failed to re-parse CSV.' });
  }
});

/**
 * Returns a slice of rows for a sheet.
 * When `search` is provided, filters to rows matching any cell's display text, raw value, or formula.
 */
app.get('/api/workbooks/:id/sheets/:idx/rows', (req, res) => {
  const entry = getEntry(req.params.id);
  if (!entry) return res.status(404).json({ error: 'Workbook expired or not found. Please re-upload.' });

  const sheetIdx = parseInt(req.params.idx, 10);
  const sheet = entry.workbook.sheets[sheetIdx];
  if (!sheet) return res.status(404).json({ error: 'Sheet not found.' });

  const offset = Math.max(0, parseInt(req.query.offset ?? '0', 10) || 0);
  const limit = Math.min(2000, Math.max(1, parseInt(req.query.limit ?? '500', 10) || 500));
  const search = String(req.query.search ?? '').trim().toLowerCase();
  const includeHidden = req.query.includeHidden !== 'false';
  const headerRowParam = req.query.headerRow;
  const pinnedHeaderRow =
    headerRowParam !== undefined && headerRowParam !== '' ? parseInt(headerRowParam, 10) : null;

  // Build ordered row indices matching filters
  const matchedIndices = [];
  if (!search && includeHidden) {
    const total = sheet.rowCount;
    const end = Math.min(total, offset + limit);
    for (let r = offset; r < end; r++) matchedIndices.push(r);
    return res.json({
      totalRows: total,
      offset,
      limit,
      rows: matchedIndices.map((r) => serializeRow(sheet, r)),
    });
  }

  for (let r = 0; r < sheet.rowCount; r++) {
    if (!includeHidden && sheet.hiddenRows.has(r)) continue;
    if (search) {
      // Keep pinned header row visible while searching if requested
      if (pinnedHeaderRow !== null && r === pinnedHeaderRow) {
        matchedIndices.push(r);
        continue;
      }
      const rowMap = sheet.rows.get(r);
      if (!rowMap) continue;
      let hit = false;
      for (const cell of rowMap.values()) {
        if (
          cell.display.toLowerCase().includes(search) ||
          cell.raw.toLowerCase().includes(search) ||
          (cell.formula && cell.formula.toLowerCase().includes(search))
        ) {
          hit = true;
          break;
        }
      }
      if (!hit) continue;
    }
    matchedIndices.push(r);
  }

  const slice = matchedIndices.slice(offset, offset + limit);
  return res.json({
    totalRows: matchedIndices.length,
    offset,
    limit,
    rows: slice.map((r) => serializeRow(sheet, r)),
  });
});

function serializeRow(sheet, rowIndex) {
  const rowMap = sheet.rows.get(rowIndex);
  const cells = {};
  if (rowMap) {
    for (const [col, cell] of rowMap.entries()) {
      cells[col] = {
        r: cell.row,
        c: cell.col,
        ref: cell.ref,
        raw: cell.raw,
        d: cell.display,
        k: cell.kind,
        f: cell.formula || undefined,
        nf: cell.numFmt || undefined,
        cm: cell.comment || undefined,
        cma: cell.commentAuthor || undefined,
        hl: cell.hyperlink || undefined,
        fl: cell.flags.length > 0 ? cell.flags : undefined,
      };
    }
  }
  return {
    rowIndex,
    hidden: sheet.hiddenRows.has(rowIndex),
    isEmpty: !rowMap || rowMap.size === 0,
    cells,
  };
}

/** Lossless UTF-8 BOM CSV export of the active sheet (preserves leading zeros, barcodes, newlines, quotes). */
app.get('/api/workbooks/:id/sheets/:idx/export.csv', (req, res) => {
  const entry = getEntry(req.params.id);
  if (!entry) return res.status(404).json({ error: 'Workbook not found.' });

  const sheetIdx = parseInt(req.params.idx, 10);
  const sheet = entry.workbook.sheets[sheetIdx];
  if (!sheet) return res.status(404).json({ error: 'Sheet not found.' });

  const escapeCsv = (val) => {
    const s = String(val ?? '');
    if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  };

  const lines = [];
  for (let r = 0; r < sheet.rowCount; r++) {
    const rowMap = sheet.rows.get(r);
    const fields = [];
    for (let c = 0; c < sheet.colCount; c++) {
      const cell = rowMap?.get(c);
      fields.push(cell ? escapeCsv(cell.display) : '');
    }
    lines.push(fields.join(','));
  }

  const safeName = sheet.name.replace(/[^a-zA-Z0-9_-]/g, '_') || 'sheet';
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${safeName}.csv"`);
  // Prepend UTF-8 BOM so Excel opens Devanagari/Unicode cleanly
  return res.send('\uFEFF' + lines.join('\r\n'));
});

// Serve built frontend in production
const distDir = path.join(ROOT_DIR, 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api')) return next();
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

app.listen(PORT, () => {
  console.log(`Harbor Spreadsheet Viewer API running at http://localhost:${PORT}`);
});
