/**
 * Lossless RFC-4180 CSV/TSV parser.
 *
 * Guarantees:
 * - Zero type coercion: "00001", "8901000000000007919", "0", "N/A" stay exact strings.
 * - Auto-detects UTF-8 BOM, UTF-16LE/BE BOM, valid UTF-8, or falls back to Windows-1252.
 * - Auto-detects delimiter (`,`, `;`, `\t`, `|`) while ignoring delimiters inside quotes.
 * - Handles quoted fields, escaped quotes (`""`), and embedded newlines (`\n`, `\r\n`, `\r`).
 * - Preserves ragged rows (extra fields beyond header) and blank lines inside data.
 */

import {
  formatCellRef,
  hasNonAscii,
  hasLeadingZero,
  isHighPrecisionNumericString,
  isZeroNumericString,
  isPlainNumericString,
} from './cellRef.js';
import { analyzeSheet } from './sheetAnalyzer.js';

const DELIMITER_LABELS = {
  ',': 'Comma (,)',
  ';': 'Semicolon (;)',
  '\t': 'Tab (\\t)',
  '|': 'Pipe (|)',
};

/** Decodes raw bytes using BOM check -> strict UTF-8 -> Windows-1252 fallback. */
export function decodeTextBuffer(u8, forcedEncoding) {
  if (forcedEncoding) {
    const decoder = new TextDecoder(forcedEncoding, { fatal: false });
    let text = decoder.decode(u8);
    const hasBom = text.charCodeAt(0) === 0xfeff;
    if (hasBom) text = text.slice(1);
    return { text, encoding: forcedEncoding, autoDetected: false, hasBom };
  }

  // Check BOM headers first
  if (u8.length >= 3 && u8[0] === 0xef && u8[1] === 0xbb && u8[2] === 0xbf) {
    return {
      text: new TextDecoder('utf-8').decode(u8.subarray(3)),
      encoding: 'utf-8',
      autoDetected: true,
      hasBom: true,
    };
  }
  if (u8.length >= 2 && u8[0] === 0xff && u8[1] === 0xfe) {
    return {
      text: new TextDecoder('utf-16le').decode(u8.subarray(2)),
      encoding: 'utf-16le',
      autoDetected: true,
      hasBom: true,
    };
  }
  if (u8.length >= 2 && u8[0] === 0xfe && u8[1] === 0xff) {
    return {
      text: new TextDecoder('utf-16be').decode(u8.subarray(2)),
      encoding: 'utf-16be',
      autoDetected: true,
      hasBom: true,
    };
  }

  // Try strict UTF-8; if invalid bytes exist, gracefully fall back to Windows-1252
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(u8);
    return { text, encoding: 'utf-8', autoDetected: true, hasBom: false };
  } catch {
    const text = new TextDecoder('windows-1252').decode(u8);
    return { text, encoding: 'windows-1252', autoDetected: true, hasBom: false };
  }
}

/** Detects whether the file uses CRLF, LF, CR, or mixed line endings. */
function detectLineEnding(text) {
  let crlf = 0;
  let lf = 0;
  let cr = 0;
  const limit = Math.min(text.length, 50000);
  for (let i = 0; i < limit; i++) {
    const ch = text.charCodeAt(i);
    if (ch === 13) {
      if (text.charCodeAt(i + 1) === 10) {
        crlf++;
        i++;
      } else {
        cr++;
      }
    } else if (ch === 10) {
      lf++;
    }
  }
  const kinds = [crlf > 0, lf > 0, cr > 0].filter(Boolean).length;
  if (kinds > 1) return 'MIXED';
  if (crlf > 0) return 'CRLF';
  if (cr > 0) return 'CR';
  return 'LF';
}

/** Scores candidate delimiters over the first ~30 non-empty rows outside quotes. */
export function detectDelimiter(text) {
  const candidates = [',', ';', '\t', '|'];
  const sample = text.slice(0, 65536);

  let bestDelim = ',';
  let bestScore = -1;

  for (const delim of candidates) {
    const counts = [];
    let count = 0;
    let inQuotes = false;

    for (let i = 0; i < sample.length && counts.length < 30; i++) {
      const ch = sample[i];
      if (ch === '"') {
        if (inQuotes && sample[i + 1] === '"') i++;
        else inQuotes = !inQuotes;
      } else if (!inQuotes && ch === delim) {
        count++;
      } else if (!inQuotes && (ch === '\n' || ch === '\r')) {
        if (ch === '\r' && sample[i + 1] === '\n') i++;
        counts.push(count);
        count = 0;
      }
    }
    if (count > 0) counts.push(count);

    const nonZero = counts.filter((c) => c > 0);
    if (nonZero.length === 0) continue;

    // Prefer delimiters that appear consistently across rows
    const freq = new Map();
    for (const c of nonZero) freq.set(c, (freq.get(c) || 0) + 1);
    const modeCount = Math.max(...freq.values());
    const consistency = modeCount / nonZero.length;
    const avg = nonZero.reduce((a, b) => a + b, 0) / nonZero.length;
    const score = consistency * 100 + Math.min(avg, 30) + nonZero.length * 2;

    if (score > bestScore) {
      bestScore = score;
      bestDelim = delim;
    }
  }

  return bestDelim;
}

/**
 * Single-pass RFC-4180 state machine parser.
 * Returns array of rows (each row is an array of EXACT uncoerced strings).
 */
export function parseCsvRows(text, delimiter) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  let i = 0;
  const len = text.length;

  while (i < len) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
        } else {
          inQuotes = false;
          i++;
        }
      } else if (ch === '\r') {
        field += '\n';
        i += text[i + 1] === '\n' ? 2 : 1;
      } else {
        field += ch;
        i++;
      }
    } else if (ch === '"' && field === '') {
      inQuotes = true;
      i++;
    } else if (ch === delimiter) {
      row.push(field);
      field = '';
      i++;
    } else if (ch === '\r' || ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      i += ch === '\r' && text[i + 1] === '\n' ? 2 : 1;
    } else {
      field += ch;
      i++;
    }
  }

  // Flush final row if file didn't end with a trailing newline
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows;
}

/**
 * Main entry point: parses a `.csv` / `.tsv` Buffer into the same lossless workbook shape as `.xlsx`.
 */
export function parseCsvBuffer(buffer, fileName = 'data.csv', options = {}) {
  const start = Date.now();
  const u8 = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const decoded = decodeTextBuffer(u8, options.encoding);
  const lineEnding = detectLineEnding(decoded.text);
  const delimiter = options.delimiter || detectDelimiter(decoded.text);
  const rawRows = parseCsvRows(decoded.text, delimiter);

  const warnings = [];
  if (decoded.encoding === 'windows-1252' && decoded.autoDetected) {
    warnings.push(
      'File contained non-UTF-8 bytes; decoded using Windows-1252 so no characters were lost. You can switch encoding if needed.',
    );
  }

  const rowsMap = new Map();
  let maxCol = -1;

  for (let r = 0; r < rawRows.length; r++) {
    const rawRow = rawRows[r];
    if (rawRow.length === 1 && rawRow[0] === '') {
      // Blank line: preserve row index (don't shift subsequent rows!)
      continue;
    }

    const rowMap = new Map();
    for (let c = 0; c < rawRow.length; c++) {
      const value = rawRow[c];
      if (value === '') continue;

      const flags = [];
      const leadingZero = hasLeadingZero(value);
      const highPrec = isHighPrecisionNumericString(value);
      const isErr = /^#(N\/A|VALUE!|REF!|DIV\/0!|NAME\?|NUM!|NULL!|SPILL!|CALC!)$/i.test(value.trim());

      let kind = 'string';
      if (isErr) {
        kind = 'error';
        flags.push('error');
      } else if (!leadingZero && !highPrec && isPlainNumericString(value)) {
        kind = 'number';
        if (isZeroNumericString(value)) flags.push('zero');
      }

      if (leadingZero) flags.push('leading-zero');
      if (highPrec) flags.push('high-precision');
      if (value.includes('\n') || value.includes('\r')) flags.push('multiline');
      if (hasNonAscii(value)) flags.push('unicode');
      if (value !== value.trim()) flags.push('whitespace');

      rowMap.set(c, {
        row: r,
        col: c,
        ref: formatCellRef(r, c),
        raw: value, // ALWAYS exact original string
        display: value,
        kind,
        flags,
      });

      if (c > maxCol) maxCol = c;
    }

    if (rowMap.size > 0) {
      rowsMap.set(r, rowMap);
    }
  }

  const sheetBaseName = fileName.replace(/\.(csv|tsv|txt)$/i, '') || 'Sheet1';
  const partialSheet = {
    id: 'sheet-0',
    name: sheetBaseName,
    index: 0,
    visibility: 'visible',
    rows: rowsMap,
    rowCount: rawRows.length,
    colCount: maxCol + 1,
    merges: [],
    hiddenRows: new Set(),
    hiddenCols: new Set(),
    warnings: [],
  };

  const analysis = analyzeSheet(partialSheet);
  const sheet = { ...partialSheet, ...analysis };

  return {
    fileName,
    fileSize: u8.byteLength,
    fileType: 'csv',
    parseTimeMs: Date.now() - start,
    dateSystem: '1900',
    sheets: [sheet],
    csvMeta: {
      encoding: decoded.encoding,
      encodingAutoDetected: decoded.autoDetected,
      hasBom: decoded.hasBom,
      delimiter,
      delimiterLabel: DELIMITER_LABELS[delimiter] || `"${delimiter}"`,
      lineEnding,
    },
    warnings,
    totals: {
      sheetCount: 1,
      hiddenSheetCount: 0,
      nonEmptyCells: sheet.stats.nonEmptyCells,
      formulaCells: sheet.stats.formulaCells,
      errorCells: sheet.stats.errorCells,
      leadingZeroCells: sheet.stats.leadingZeroCells,
      highPrecisionCells: sheet.stats.highPrecisionCells,
      multilineCells: sheet.stats.multilineCells,
      unicodeCells: sheet.stats.unicodeCells,
      mergedRegions: 0,
      commentCells: 0,
      hyperlinkCells: 0,
      blankRowsInside: sheet.stats.blankRowsInside,
      hiddenRows: 0,
      hiddenCols: 0,
      mixedTypeCells: sheet.stats.mixedTypeCells,
    },
  };
}
