/**
 * Lossless OOXML (.xlsx) parser built directly on top of `fflate`.
 *
 * Why parse XML directly instead of using a generic library?
 * Generic JS spreadsheet libraries coerce numeric `<v>` tags to IEEE-754 doubles,
 * which silently corrupts 16+ digit IDs/barcodes (e.g. `8901000000000007919` -> `8901000000000008000`).
 * By scanning the raw XML directly, every `<v>`, `<t>`, and `<f>` stays an EXACT string.
 */

import { unzipSync, strFromU8 } from 'fflate';
import {
  formatCellRef,
  parseCellRef,
  parseRangeRef,
  hasNonAscii,
  hasLeadingZero,
  isHighPrecisionNumericString,
  isZeroNumericString,
} from './cellRef.js';
import {
  BUILTIN_NUM_FMTS,
  isDateFormat,
  isPercentFormat,
  formatExcelDate,
  formatExcelNumber,
} from './numFmt.js';
import { analyzeSheet } from './sheetAnalyzer.js';

/** Decodes XML entities and Excel's `_x000D_` escaped characters without trimming whitespace. */
function decodeXmlText(str) {
  if (!str) return '';
  let out = str;
  if (out.includes('&')) {
    out = out.replace(/&#x([0-9a-fA-F]+);|&#(\d+);|&(lt|gt|quot|apos|amp);/g, (_, hex, dec, named) => {
      if (hex) return String.fromCodePoint(parseInt(hex, 16));
      if (dec) return String.fromCodePoint(parseInt(dec, 10));
      if (named === 'lt') return '<';
      if (named === 'gt') return '>';
      if (named === 'quot') return '"';
      if (named === 'apos') return "'";
      if (named === 'amp') return '&';
      return _;
    });
  }
  if (out.includes('_x')) {
    out = out.replace(/_x([0-9a-fA-F]{4})_/g, (_, hex) => {
      const code = parseInt(hex, 16);
      // Normalize \r\n or \r stored via _x000D_
      return String.fromCharCode(code);
    });
  }
  return out;
}

/** Reads an XML attribute value from an opening tag string (e.g. `getAttr(tag, 't')`). */
function getAttr(tag, name) {
  const regex = new RegExp(`(?:^|\\s)${name}\\s*=\\s*"([^"]*)"`, 'i');
  const match = regex.exec(tag);
  return match ? decodeXmlText(match[1]) : undefined;
}

/** Normalizes a ZIP path (handles leading slash and relative `../` segments). */
function normalizeZipPath(baseDir, target) {
  if (target.startsWith('/')) return target.slice(1);
  const parts = (baseDir ? `${baseDir}/${target}` : target).split('/');
  const stack = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') stack.pop();
    else stack.push(part);
  }
  return stack.join('/');
}

/** Finds a file inside the unzipped archive case-insensitively. */
function getZipText(files, path) {
  if (files[path]) return strFromU8(files[path]);
  const lower = path.toLowerCase();
  for (const key of Object.keys(files)) {
    if (key.toLowerCase() === lower) return strFromU8(files[key]);
  }
  return null;
}

/** Parses `.rels` XML into a Map of rId -> { target, type }. */
function parseRels(xml) {
  const map = new Map();
  if (!xml) return map;
  const regex = /<Relationship\b[^>]*\/?>/gi;
  let match;
  while ((match = regex.exec(xml)) !== null) {
    const tag = match[0];
    const id = getAttr(tag, 'Id');
    const target = getAttr(tag, 'Target');
    const type = getAttr(tag, 'Type') || '';
    if (id && target) {
      map.set(id, { target, type });
    }
  }
  return map;
}

/** Parses `xl/sharedStrings.xml`, preserving rich text, whitespace, and newlines (skipping <rPh> phonetic guides). */
function parseSharedStrings(xml) {
  const strings = [];
  if (!xml) return strings;

  const siRegex = /<si\b[^>]*>([\s\S]*?)<\/si>/gi;
  let siMatch;
  while ((siMatch = siRegex.exec(xml)) !== null) {
    // Remove phonetic ruby annotations (<rPh>...</rPh>) so they don't duplicate text
    const body = siMatch[1].replace(/<rPh\b[^>]*>[\s\S]*?<\/rPh>/gi, '');
    let text = '';
    const tRegex = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>|<t(?:\s[^>]*)?\/>/gi;
    let tMatch;
    while ((tMatch = tRegex.exec(body)) !== null) {
      if (tMatch[1] !== undefined) text += decodeXmlText(tMatch[1]);
    }
    strings.push(text);
  }
  return strings;
}

/** Parses `xl/styles.xml` into an array mapping cell style index (`s`) -> numFmtCode string. */
function parseStyles(xml) {
  const numFmts = { ...BUILTIN_NUM_FMTS };
  const cellStyleNumFmts = [];
  if (!xml) return { numFmts, cellStyleNumFmts };

  // Custom <numFmt numFmtId="164" formatCode="DD-MMM-YYYY"/>
  const nfRegex = /<numFmt\b[^>]*\/?>/gi;
  let nfMatch;
  while ((nfMatch = nfRegex.exec(xml)) !== null) {
    const id = parseInt(getAttr(nfMatch[0], 'numFmtId') ?? '', 10);
    const code = getAttr(nfMatch[0], 'formatCode');
    if (!Number.isNaN(id) && code !== undefined) {
      numFmts[id] = code;
    }
  }

  // <cellXfs> section contains the actual styles referenced by `<c s="...">`
  const xfsMatch = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/i.exec(xml);
  if (xfsMatch) {
    const xfRegex = /<xf\b[^>]*\/?>/gi;
    let xfMatch;
    while ((xfMatch = xfRegex.exec(xfsMatch[1])) !== null) {
      const id = parseInt(getAttr(xfMatch[0], 'numFmtId') ?? '0', 10);
      cellStyleNumFmts.push(numFmts[id] || 'General');
    }
  }

  return { numFmts, cellStyleNumFmts };
}

/** Parses `xl/comments*.xml` into Map of cellRef -> { text, author }. */
function parseComments(xml) {
  const map = new Map();
  if (!xml) return map;

  const authors = [];
  const authRegex = /<author>([\s\S]*?)<\/author>/gi;
  let authMatch;
  while ((authMatch = authRegex.exec(xml)) !== null) {
    authors.push(decodeXmlText(authMatch[1]));
  }

  const cRegex = /<comment\b([^>]*)>([\s\S]*?)<\/comment>/gi;
  let cMatch;
  while ((cMatch = cRegex.exec(xml)) !== null) {
    const attrs = cMatch[1];
    const body = cMatch[2];
    const ref = getAttr(`<comment ${attrs}>`, 'ref');
    const authorId = parseInt(getAttr(`<comment ${attrs}>`, 'authorId') ?? '', 10);
    if (!ref) continue;

    let text = '';
    const tRegex = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/gi;
    let tMatch;
    while ((tMatch = tRegex.exec(body)) !== null) {
      text += decodeXmlText(tMatch[1]);
    }
    map.set(ref, {
      text,
      author: !Number.isNaN(authorId) ? authors[authorId] : undefined,
    });
  }
  return map;
}

/** Adds integrity flags onto a cell object. */
function computeFlags(cell, numFmt) {
  const flags = [];
  const valueForTextCheck = cell.raw;

  if (cell.formula) flags.push('formula');
  if (cell.kind === 'error') flags.push('error');
  if (cell.kind === 'date') flags.push('date-formatted');
  if (numFmt && isPercentFormat(numFmt) && cell.kind === 'number') {
    flags.push('percent-formatted');
  }

  if (cell.kind === 'string' && hasLeadingZero(valueForTextCheck)) {
    flags.push('leading-zero');
  }
  // Flag >15-digit numbers whether stored as text OR numeric XML `<v>`!
  if (isHighPrecisionNumericString(valueForTextCheck)) {
    flags.push('high-precision');
  }
  if (cell.kind === 'number' && isZeroNumericString(valueForTextCheck)) {
    flags.push('zero');
  }
  if (valueForTextCheck.includes('\n') || valueForTextCheck.includes('\r')) {
    flags.push('multiline');
  }
  if (hasNonAscii(cell.display) || hasNonAscii(valueForTextCheck)) {
    flags.push('unicode');
  }
  if (valueForTextCheck !== '' && valueForTextCheck !== valueForTextCheck.trim()) {
    flags.push('whitespace');
  }
  if (cell.comment) flags.push('comment');
  if (cell.hyperlink) flags.push('hyperlink');

  return flags;
}

/** Extracts text inside `<is>...</is>` inline string element. */
function extractInlineString(cellBody) {
  const isMatch = /<is\b[^>]*>([\s\S]*?)<\/is>/i.exec(cellBody);
  if (!isMatch) return '';
  const body = isMatch[1].replace(/<rPh\b[^>]*>[\s\S]*?<\/rPh>/gi, '');
  let text = '';
  const tRegex = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/gi;
  let tMatch;
  while ((tMatch = tRegex.exec(body)) !== null) {
    text += decodeXmlText(tMatch[1]);
  }
  return text;
}

/** Parses one worksheet XML string into our lossless sheet object. */
function parseWorksheetXml({
  sheetXml,
  sheetMeta,
  index,
  sharedStrings,
  cellStyleNumFmts,
  dateSystem,
  commentsMap,
  hyperlinksMap,
}) {
  const rows = new Map();
  const hiddenRows = new Set();
  const hiddenCols = new Set();
  const merges = [];
  const warnings = [];
  let maxRow = -1;
  let maxCol = -1;

  // 1. Parse hidden columns from <cols><col min=".." max=".." hidden="1"/></cols>
  const colsRegex = /<col\b[^>]*\/?>/gi;
  let colTagMatch;
  while ((colTagMatch = colsRegex.exec(sheetXml)) !== null) {
    const tag = colTagMatch[0];
    const hidden = getAttr(tag, 'hidden');
    if (hidden === '1' || hidden === 'true') {
      const min = parseInt(getAttr(tag, 'min') ?? '0', 10) - 1;
      const max = parseInt(getAttr(tag, 'max') ?? '0', 10) - 1;
      if (min >= 0 && max >= min && max - min < 5000) {
        for (let c = min; c <= max; c++) hiddenCols.add(c);
      }
    }
  }

  // 2. Parse merged cells from <mergeCells><mergeCell ref="A1:D1"/></mergeCells>
  const mergeRegex = /<mergeCell\b[^>]*\/?>/gi;
  let mergeMatch;
  while ((mergeMatch = mergeRegex.exec(sheetXml)) !== null) {
    const ref = getAttr(mergeMatch[0], 'ref');
    if (!ref) continue;
    const range = parseRangeRef(ref);
    if (range) {
      merges.push(range);
      if (range.endRow > maxRow) maxRow = range.endRow;
      if (range.endCol > maxCol) maxCol = range.endCol;
    }
  }

  // 3. Parse <hyperlinks> section (links mapped by ref + r:id from worksheet .rels)
  const cellHyperlinks = new Map();
  const hlRegex = /<hyperlink\b[^>]*\/?>/gi;
  let hlMatch;
  while ((hlMatch = hlRegex.exec(sheetXml)) !== null) {
    const tag = hlMatch[0];
    const ref = getAttr(tag, 'ref');
    const rId = getAttr(tag, 'r:id');
    const location = getAttr(tag, 'location');
    if (!ref) continue;
    let target = rId ? hyperlinksMap.get(rId) : undefined;
    if (target && location) target = `${target}#${location}`;
    else if (!target && location) target = `#${location}`;
    if (target) {
      const range = parseRangeRef(ref);
      if (range) {
        for (let r = range.startRow; r <= range.endRow; r++) {
          for (let c = range.startCol; c <= range.endCol; c++) {
            cellHyperlinks.set(formatCellRef(r, c), target);
          }
        }
      }
    }
  }

  // 4. Parse every <row> and every <c> cell directly from XML (fast & lossless!)
  const sheetDataMatch = /<sheetData\b[^>]*>([\s\S]*?)<\/sheetData>/i.exec(sheetXml);
  const sheetDataXml = sheetDataMatch ? sheetDataMatch[1] : '';

  // Note: handle self-closing <row .../> and full <row ...>...</row>
  const rowRegex = /<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/gi;
  let rowMatch;
  let fallbackRowIdx = 0;

  while ((rowMatch = rowRegex.exec(sheetDataXml)) !== null) {
    const rowAttrs = rowMatch[1];
    const rowBody = rowMatch[2] || '';
    const rAttr = getAttr(`<row ${rowAttrs}>`, 'r');
    const rowIdx = rAttr ? parseInt(rAttr, 10) - 1 : fallbackRowIdx;
    fallbackRowIdx = rowIdx + 1;
    if (rowIdx < 0 || Number.isNaN(rowIdx)) continue;

    const rowHidden = getAttr(`<row ${rowAttrs}>`, 'hidden');
    if (rowHidden === '1' || rowHidden === 'true') {
      hiddenRows.add(rowIdx);
    }

    if (!rowBody) continue;

    const cellRegex = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/gi;
    let cellMatch;
    let fallbackColIdx = 0;

    while ((cellMatch = cellRegex.exec(rowBody)) !== null) {
      const cellAttrs = cellMatch[1];
      const cellBody = cellMatch[2] || '';
      const openTag = `<c ${cellAttrs}>`;
      const refAttr = getAttr(openTag, 'r');
      const parsedRef = refAttr ? parseCellRef(refAttr) : null;
      const cellRow = parsedRef ? parsedRef.row : rowIdx;
      const cellCol = parsedRef ? parsedRef.col : fallbackColIdx;
      fallbackColIdx = cellCol + 1;

      const xmlType = getAttr(openTag, 't') || '';
      const styleIdxStr = getAttr(openTag, 's');
      const styleIdx = styleIdxStr !== undefined ? parseInt(styleIdxStr, 10) : -1;
      const numFmt = styleIdx >= 0 ? cellStyleNumFmts[styleIdx] : undefined;

      // Extract formula (<f>...</f>) if present
      const fMatch = /<f(?:\s[^>]*)?>([\s\S]*?)<\/f>/i.exec(cellBody);
      const formula = fMatch ? `=${decodeXmlText(fMatch[1])}` : undefined;

      // Extract raw cached value (<v>...</v>) as EXACT string
      const vMatch = /<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/i.exec(cellBody);
      const rawV = vMatch ? decodeXmlText(vMatch[1]) : '';

      let raw = '';
      let display = '';
      let kind = 'empty';

      if (xmlType === 's') {
        const ssIdx = parseInt(rawV, 10);
        raw = !Number.isNaN(ssIdx) && sharedStrings[ssIdx] !== undefined ? sharedStrings[ssIdx] : '';
        display = raw;
        kind = raw === '' ? 'empty' : 'string';
      } else if (xmlType === 'inlineStr') {
        raw = extractInlineString(cellBody);
        display = raw;
        kind = raw === '' ? 'empty' : 'string';
      } else if (xmlType === 'str') {
        raw = rawV;
        display = raw;
        kind = raw === '' ? 'empty' : 'string';
      } else if (xmlType === 'e') {
        raw = rawV;
        display = rawV;
        kind = 'error';
      } else if (xmlType === 'b') {
        raw = rawV;
        display = rawV === '1' ? 'TRUE' : 'FALSE';
        kind = 'boolean';
      } else if (xmlType === 'd') {
        raw = rawV;
        display = rawV;
        kind = 'date';
      } else {
        // Default numeric type (xmlType === 'n' or omitted)
        raw = rawV;
        if (raw === '') {
          kind = 'empty';
          display = '';
        } else if (numFmt && isDateFormat(numFmt) && !isHighPrecisionNumericString(raw)) {
          const serial = Number(raw);
          if (Number.isFinite(serial)) {
            kind = 'date';
            display = formatExcelDate(serial, numFmt, dateSystem);
          } else {
            kind = 'number';
            display = raw;
          }
        } else {
          kind = 'number';
          display = formatExcelNumber(raw, numFmt);
        }
      }

      const ref = formatCellRef(cellRow, cellCol);
      const commentObj = commentsMap.get(ref);
      const hyperlink = cellHyperlinks.get(ref);

      // Skip truly empty cells that carry no formula, comment, or hyperlink
      if (kind === 'empty' && !formula && !commentObj && !hyperlink) {
        continue;
      }

      const cell = {
        row: cellRow,
        col: cellCol,
        ref,
        raw: raw.replace(/\r\n/g, '\n'), // normalize CRLF inside cell text for display consistency
        display: display.replace(/\r\n/g, '\n'),
        kind,
        xmlType: xmlType || (kind === 'number' || kind === 'date' ? 'n' : undefined),
        formula,
        formulaCached: formula ? raw : undefined,
        numFmt: numFmt && numFmt !== 'General' ? numFmt : undefined,
        comment: commentObj?.text,
        commentAuthor: commentObj?.author,
        hyperlink,
        flags: [],
      };
      cell.flags = computeFlags(cell, numFmt);

      let rowMap = rows.get(cellRow);
      if (!rowMap) {
        rowMap = new Map();
        rows.set(cellRow, rowMap);
      }
      rowMap.set(cellCol, cell);

      if (cellRow > maxRow) maxRow = cellRow;
      if (cellCol > maxCol) maxCol = cellCol;
    }
  }

  // Also ensure any cells that have ONLY a comment are never lost
  for (const [ref, commentObj] of commentsMap.entries()) {
    const pos = parseCellRef(ref);
    if (!pos) continue;
    let rowMap = rows.get(pos.row);
    if (rowMap?.has(pos.col)) continue;
    if (!rowMap) {
      rowMap = new Map();
      rows.set(pos.row, rowMap);
    }
    const cell = {
      row: pos.row,
      col: pos.col,
      ref,
      raw: '',
      display: '',
      kind: 'empty',
      comment: commentObj.text,
      commentAuthor: commentObj.author,
      flags: ['comment'],
    };
    rowMap.set(pos.col, cell);
    if (pos.row > maxRow) maxRow = pos.row;
    if (pos.col > maxCol) maxCol = pos.col;
  }

  const rowCount = maxRow + 1;
  const colCount = maxCol + 1;

  const partialSheet = {
    id: `sheet-${index}`,
    name: sheetMeta.name,
    index,
    visibility: sheetMeta.visibility,
    rows,
    rowCount,
    colCount,
    merges,
    hiddenRows,
    hiddenCols,
    warnings,
  };

  const analysis = analyzeSheet(partialSheet);
  return {
    ...partialSheet,
    ...analysis,
  };
}

/**
 * Main entry point: parses an `.xlsx` Buffer or Uint8Array into a lossless workbook object.
 */
export function parseXlsxBuffer(buffer, fileName = 'workbook.xlsx') {
  const start = Date.now();
  const u8 = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const files = unzipSync(u8);
  const warnings = [];

  const workbookXml = getZipText(files, 'xl/workbook.xml');
  if (!workbookXml) {
    throw new Error('Invalid .xlsx file: missing xl/workbook.xml');
  }

  // Check 1904 Macintosh date system flag
  const is1904 = /date1904\s*=\s*"(?:1|true)"/i.test(workbookXml);
  const dateSystem = is1904 ? '1904' : '1900';

  const workbookRels = parseRels(getZipText(files, 'xl/_rels/workbook.xml.rels'));
  const sharedStrings = parseSharedStrings(getZipText(files, 'xl/sharedStrings.xml'));
  const { cellStyleNumFmts } = parseStyles(getZipText(files, 'xl/styles.xml'));

  // Extract sheets in workbook tab order, preserving hidden & veryHidden state!
  const sheetMetas = [];
  const sheetTagRegex = /<sheet\b[^>]*\/?>/gi;
  let sheetTagMatch;
  while ((sheetTagMatch = sheetTagRegex.exec(workbookXml)) !== null) {
    const tag = sheetTagMatch[0];
    const name = getAttr(tag, 'name') || `Sheet${sheetMetas.length + 1}`;
    const state = getAttr(tag, 'state') || 'visible';
    const rId = getAttr(tag, 'r:id');
    const rel = rId ? workbookRels.get(rId) : undefined;
    if (!rel) {
      warnings.push(`Skipped sheet "${name}" because its relationship ID (${rId}) was missing.`);
      continue;
    }
    const targetPath = normalizeZipPath('xl', rel.target);
    const visibility =
      state === 'veryHidden' ? 'veryHidden' : state === 'hidden' ? 'hidden' : 'visible';
    sheetMetas.push({ name, visibility, targetPath });
  }

  const sheets = [];
  for (let i = 0; i < sheetMetas.length; i++) {
    const meta = sheetMetas[i];
    const sheetXml = getZipText(files, meta.targetPath);
    if (!sheetXml) {
      warnings.push(`Could not read XML for sheet "${meta.name}" (${meta.targetPath}).`);
      continue;
    }

    // Look up worksheet .rels for comments & external hyperlinks
    const lastSlash = meta.targetPath.lastIndexOf('/');
    const dir = lastSlash >= 0 ? meta.targetPath.slice(0, lastSlash) : '';
    const base = lastSlash >= 0 ? meta.targetPath.slice(lastSlash + 1) : meta.targetPath;
    const relsPath = `${dir}/_rels/${base}.rels`;
    const sheetRels = parseRels(getZipText(files, relsPath));

    let commentsMap = new Map();
    const hyperlinksMap = new Map();

    for (const [rId, rel] of sheetRels.entries()) {
      const resolved = normalizeZipPath(dir, rel.target);
      if (rel.type.toLowerCase().includes('comments')) {
        const commentsXml = getZipText(files, resolved);
        if (commentsXml) {
          commentsMap = parseComments(commentsXml);
        }
      } else if (rel.type.toLowerCase().includes('hyperlink')) {
        hyperlinksMap.set(rId, rel.target);
      }
    }

    sheets.push(
      parseWorksheetXml({
        sheetXml,
        sheetMeta: meta,
        index: i,
        sharedStrings,
        cellStyleNumFmts,
        dateSystem,
        commentsMap,
        hyperlinksMap,
      }),
    );
  }

  const totals = {
    sheetCount: sheets.length,
    hiddenSheetCount: sheets.filter((s) => s.visibility !== 'visible').length,
    nonEmptyCells: sheets.reduce((sum, s) => sum + s.stats.nonEmptyCells, 0),
    formulaCells: sheets.reduce((sum, s) => sum + s.stats.formulaCells, 0),
    errorCells: sheets.reduce((sum, s) => sum + s.stats.errorCells, 0),
    leadingZeroCells: sheets.reduce((sum, s) => sum + s.stats.leadingZeroCells, 0),
    highPrecisionCells: sheets.reduce((sum, s) => sum + s.stats.highPrecisionCells, 0),
    multilineCells: sheets.reduce((sum, s) => sum + s.stats.multilineCells, 0),
    unicodeCells: sheets.reduce((sum, s) => sum + s.stats.unicodeCells, 0),
    mergedRegions: sheets.reduce((sum, s) => sum + s.stats.mergedRegionCount, 0),
    commentCells: sheets.reduce((sum, s) => sum + s.stats.commentCells, 0),
    hyperlinkCells: sheets.reduce((sum, s) => sum + s.stats.hyperlinkCells, 0),
    blankRowsInside: sheets.reduce((sum, s) => sum + s.stats.blankRowsInside, 0),
    hiddenRows: sheets.reduce((sum, s) => sum + s.stats.hiddenRowCount, 0),
    hiddenCols: sheets.reduce((sum, s) => sum + s.stats.hiddenColCount, 0),
    mixedTypeCells: sheets.reduce((sum, s) => sum + s.stats.mixedTypeCells, 0),
  };

  return {
    fileName,
    fileSize: u8.byteLength,
    fileType: 'xlsx',
    parseTimeMs: Date.now() - start,
    dateSystem,
    sheets,
    warnings,
    totals,
  };
}
