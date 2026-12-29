/**
 * Simple in-memory workbook store (keeps up to MAX_WORKBOOKS recent uploads).
 * Also keeps the original CSV raw buffer so users can switch encoding/delimiter without re-uploading.
 */

import crypto from 'node:crypto';

const MAX_WORKBOOKS = 5;
const store = new Map();

export function saveWorkbook(workbook, rawBuffer = null) {
  const id = crypto.randomBytes(6).toString('hex');
  if (store.size >= MAX_WORKBOOKS) {
    const oldestKey = store.keys().next().value;
    store.delete(oldestKey);
  }
  store.set(id, { id, workbook, rawBuffer, createdAt: Date.now() });
  return id;
}

export function getEntry(id) {
  return store.get(id) || null;
}

export function replaceWorkbook(id, workbook) {
  const existing = store.get(id);
  if (!existing) return null;
  existing.workbook = workbook;
  return existing;
}

/**
 * Serializes workbook metadata (everything EXCEPT the full rows Map) so huge files
 * load instantly in the browser.
 */
export function serializeWorkbookMeta(id, workbook) {
  return {
    id,
    fileName: workbook.fileName,
    fileSize: workbook.fileSize,
    fileType: workbook.fileType,
    parseTimeMs: workbook.parseTimeMs,
    dateSystem: workbook.dateSystem,
    csvMeta: workbook.csvMeta || null,
    warnings: workbook.warnings,
    totals: workbook.totals,
    sheets: workbook.sheets.map((s) => ({
      id: s.id,
      name: s.name,
      index: s.index,
      visibility: s.visibility,
      rowCount: s.rowCount,
      colCount: s.colCount,
      merges: s.merges,
      hiddenRows: Array.from(s.hiddenRows),
      hiddenCols: Array.from(s.hiddenCols),
      headerDetection: s.headerDetection,
      columnProfiles: s.columnProfiles,
      stats: s.stats,
      warnings: s.warnings,
      blankRowIndices: s.blankRowIndices,
    })),
  };
}
