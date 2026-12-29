/**
 * Analyzes a parsed sheet to:
 * 1. Auto-detect the real header row (skipping title/banner/blank rows above it).
 * 2. Find blank rows inside the data (never dropping them!).
 * 3. Profile columns so we can align numbers right and flag mixed types (e.g. "N/A" in Qty).
 * 4. Compute exact integrity counts proving zero data was lost.
 */

import { colIndexToLetter } from './cellRef.js';

function isCellNonEmpty(cell) {
  return Boolean(cell && (cell.raw !== '' || cell.formula));
}

/**
 * Picks the most likely header row among the first 25 rows.
 * Strategy: score rows that have many distinct text labels, sit above wider/data-rich rows,
 * and aren't merged banner titles like "Harbor Goods stock register" (A1:D1).
 */
export function detectHeaderRow(rowsMap, merges, rowCount) {
  const maxScan = Math.min(rowCount, 25);
  const candidates = [];

  // Map row -> whether it has a multi-column merge spanning a banner title
  const mergedBannerRows = new Set();
  for (const m of merges) {
    if (m.endCol - m.startCol >= 2 && m.startRow < 10) {
      mergedBannerRows.add(m.startRow);
    }
  }

  for (let r = 0; r < maxScan; r++) {
    const rowMap = rowsMap.get(r);
    if (!rowMap || rowMap.size === 0) continue;

    let nonEmpty = 0;
    let textCount = 0;
    let numCount = 0;
    let formulaCount = 0;
    let dateCount = 0;
    const seen = new Set();

    for (const cell of rowMap.values()) {
      if (!isCellNonEmpty(cell)) continue;
      nonEmpty++;
      if (cell.formula) formulaCount++;
      if (cell.kind === 'date') dateCount++;
      else if (cell.kind === 'number') numCount++;
      else if (cell.kind === 'string') textCount++;
      seen.add(cell.display.trim().toLowerCase());
    }

    if (nonEmpty === 0) continue;

    // Look ahead at the next 3 non-empty rows to see if this row is followed by data
    let nextDataRows = 0;
    let nextAvgWidth = 0;
    for (let k = r + 1; k < Math.min(rowCount, r + 8) && nextDataRows < 3; k++) {
      const nextMap = rowsMap.get(k);
      if (!nextMap || nextMap.size === 0) continue;
      let count = 0;
      for (const c of nextMap.values()) {
        if (isCellNonEmpty(c)) count++;
      }
      if (count > 0) {
        nextDataRows++;
        nextAvgWidth += count;
      }
    }
    if (nextDataRows > 0) nextAvgWidth /= nextDataRows;

    const uniqueness = seen.size / nonEmpty;
    let score = 0;

    // Strongly favor rows with multiple text labels
    score += nonEmpty * 2;
    score += (textCount / nonEmpty) * 18;
    score += uniqueness * 6;

    // Reward if the following rows have similar or larger width
    if (nextDataRows > 0 && nextAvgWidth >= nonEmpty * 0.6) {
      score += 10;
    }

    // Penalize single-cell title rows, merged banners, numeric/formula rows
    if (nonEmpty === 1) score -= 25;
    if (mergedBannerRows.has(r) && nonEmpty <= 2) score -= 20;
    score -= (numCount / nonEmpty) * 12;
    score -= (dateCount / nonEmpty) * 10;
    score -= (formulaCount / nonEmpty) * 10;

    // Slight preference for earlier rows when tied
    score -= r * 0.15;

    candidates.push({ row: r, score, nonEmpty, textRatio: textCount / nonEmpty });
  }

  if (candidates.length === 0) {
    return { headerRow: null, bannerRows: [], confidence: 'low', reason: 'Sheet has no non-empty rows' };
  }

  candidates.sort((a, b) => b.score - a.score);
  const best = candidates[0];

  const bannerRows = [];
  for (let r = 0; r < best.row; r++) {
    const rowMap = rowsMap.get(r);
    if (rowMap && rowMap.size > 0) {
      bannerRows.push(r);
    }
  }

  let confidence = 'medium';
  if (best.nonEmpty >= 3 && best.textRatio >= 0.8) confidence = 'high';
  else if (best.nonEmpty <= 1 || best.textRatio < 0.5) confidence = 'low';

  const reason =
    bannerRows.length > 0
      ? `Skipped ${bannerRows.length} title/metadata row(s) above row ${best.row + 1}`
      : `Row ${best.row + 1} has ${best.nonEmpty} label columns`;

  return { headerRow: best.row, bannerRows, confidence, reason };
}

export function analyzeSheet(sheet) {
  const { rows: rowsMap, rowCount, colCount, merges, hiddenRows, hiddenCols } = sheet;

  const headerDetection = detectHeaderRow(rowsMap, merges, rowCount);
  const headerRow = headerDetection.headerRow;

  // Find first and last non-empty row indices so we can accurately count blank rows INSIDE the data
  let firstNonEmpty = -1;
  let lastNonEmpty = -1;
  for (const [r, rowMap] of rowsMap.entries()) {
    let hasData = false;
    for (const c of rowMap.values()) {
      if (isCellNonEmpty(c)) {
        hasData = true;
        break;
      }
    }
    if (hasData) {
      if (firstNonEmpty === -1 || r < firstNonEmpty) firstNonEmpty = r;
      if (r > lastNonEmpty) lastNonEmpty = r;
    }
  }

  const blankRowIndices = [];
  const dataStart = headerRow !== null ? headerRow + 1 : firstNonEmpty;
  if (dataStart !== -1 && lastNonEmpty !== -1) {
    for (let r = dataStart; r < lastNonEmpty; r++) {
      const rowMap = rowsMap.get(r);
      let hasData = false;
      if (rowMap) {
        for (const c of rowMap.values()) {
          if (isCellNonEmpty(c)) {
            hasData = true;
            break;
          }
        }
      }
      if (!hasData) blankRowIndices.push(r);
    }
  }

  // Initialize column profiles
  const headerMap = headerRow !== null ? rowsMap.get(headerRow) : null;
  const colProfiles = [];
  for (let c = 0; c < colCount; c++) {
    const hCell = headerMap?.get(c);
    colProfiles.push({
      col: c,
      letter: colIndexToLetter(c),
      headerText: hCell ? hCell.display : '',
      nonEmptyCount: 0,
      numericCount: 0,
      textCount: 0,
      errorCount: 0,
      dateCount: 0,
      percentCount: 0,
      leadingZeroCount: 0,
      highPrecisionCount: 0,
      formulaCount: 0,
      mixedTypeCount: 0,
      dominantKind: 'empty',
    });
  }

  const stats = {
    totalRows: rowCount,
    totalCols: colCount,
    nonEmptyCells: 0,
    formulaCells: 0,
    errorCells: 0,
    errorBreakdown: {},
    leadingZeroCells: 0,
    highPrecisionCells: 0,
    multilineCells: 0,
    unicodeCells: 0,
    whitespaceCells: 0,
    dateCells: 0,
    percentCells: 0,
    zeroCells: 0,
    commentCells: 0,
    hyperlinkCells: 0,
    mergedRegionCount: merges.length,
    blankRowsInside: blankRowIndices.length,
    hiddenRowCount: hiddenRows.size,
    hiddenColCount: hiddenCols.size,
    mixedTypeCells: 0,
    raggedRowCount: 0,
  };

  // Track header column count for ragged-row detection (useful on messy CSVs)
  const expectedColCount = headerMap ? headerMap.size : colCount;

  // Pass 1: count everything across all cells
  for (const [r, rowMap] of rowsMap.entries()) {
    const isDataRow = headerRow === null ? true : r > headerRow;
    if (isDataRow && expectedColCount > 0) {
      let maxColInRow = -1;
      let nonEmptyInRow = 0;
      for (const cell of rowMap.values()) {
        if (isCellNonEmpty(cell)) {
          nonEmptyInRow++;
          if (cell.col > maxColInRow) maxColInRow = cell.col;
        }
      }
      if (nonEmptyInRow > 0 && maxColInRow + 1 > expectedColCount) {
        stats.raggedRowCount++;
      }
    }

    for (const cell of rowMap.values()) {
      if (!isCellNonEmpty(cell)) continue;
      stats.nonEmptyCells++;

      const flags = cell.flags;
      if (flags.includes('formula')) stats.formulaCells++;
      if (flags.includes('error')) {
        stats.errorCells++;
        const code = cell.display || cell.raw || 'ERROR';
        stats.errorBreakdown[code] = (stats.errorBreakdown[code] || 0) + 1;
      }
      if (flags.includes('leading-zero')) stats.leadingZeroCells++;
      if (flags.includes('high-precision')) stats.highPrecisionCells++;
      if (flags.includes('multiline')) stats.multilineCells++;
      if (flags.includes('unicode')) stats.unicodeCells++;
      if (flags.includes('whitespace')) stats.whitespaceCells++;
      if (flags.includes('date-formatted')) stats.dateCells++;
      if (flags.includes('percent-formatted')) stats.percentCells++;
      if (flags.includes('zero')) stats.zeroCells++;
      if (flags.includes('comment')) stats.commentCells++;
      if (flags.includes('hyperlink')) stats.hyperlinkCells++;

      // Column profile counts only data rows below header
      if (isDataRow && colProfiles[cell.col]) {
        const p = colProfiles[cell.col];
        p.nonEmptyCount++;
        if (cell.kind === 'number') p.numericCount++;
        else if (cell.kind === 'date') p.dateCount++;
        else if (cell.kind === 'error') p.errorCount++;
        else if (cell.kind === 'string') p.textCount++;
        if (flags.includes('percent-formatted')) p.percentCount++;
        if (flags.includes('leading-zero')) p.leadingZeroCount++;
        if (flags.includes('high-precision')) p.highPrecisionCount++;
        if (flags.includes('formula')) p.formulaCount++;
      }
    }
  }

  // Pass 2: decide dominant kind per column & flag mixed-type cells (e.g. "N/A" inside numeric Qty)
  const numericCols = new Set();
  for (const p of colProfiles) {
    if (p.nonEmptyCount === 0) {
      p.dominantKind = 'empty';
      continue;
    }
    if (p.leadingZeroCount > 0 || p.highPrecisionCount > 0) {
      // Barcodes / zero-padded IDs are text identifiers, NOT arithmetic numbers!
      p.dominantKind = 'text';
    } else if (p.dateCount / p.nonEmptyCount >= 0.6) {
      p.dominantKind = 'date';
    } else if (p.percentCount / p.nonEmptyCount >= 0.6) {
      p.dominantKind = 'percent';
    } else if (p.numericCount / p.nonEmptyCount >= 0.6) {
      p.dominantKind = 'number';
      numericCols.add(p.col);
    } else if (p.textCount / p.nonEmptyCount >= 0.6) {
      p.dominantKind = 'text';
    } else {
      p.dominantKind = 'mixed';
    }
  }

  if (numericCols.size > 0) {
    for (const [r, rowMap] of rowsMap.entries()) {
      if (headerRow !== null && r <= headerRow) continue;
      for (const cell of rowMap.values()) {
        if (numericCols.has(cell.col) && cell.kind === 'string' && cell.raw.trim() !== '') {
          if (!cell.flags.includes('mixed-type')) {
            cell.flags.push('mixed-type');
            stats.mixedTypeCells++;
            colProfiles[cell.col].mixedTypeCount++;
          }
        }
      }
    }
  }

  return {
    headerDetection,
    blankRowIndices,
    columnProfiles: colProfiles,
    stats,
  };
}
