/**
 * Helpers for Excel cell references (e.g. "A1" <-> row/col indices)
 * and data-integrity flag checks.
 */

export function colIndexToLetter(col) {
  let result = '';
  let n = col + 1;
  while (n > 0) {
    const rem = (n - 1) % 26;
    result = String.fromCharCode(65 + rem) + result;
    n = Math.floor((n - 1) / 26);
  }
  return result;
}

export function colLetterToIndex(letters) {
  let result = 0;
  const upper = letters.toUpperCase();
  for (let i = 0; i < upper.length; i++) {
    const code = upper.charCodeAt(i);
    if (code >= 65 && code <= 90) {
      result = result * 26 + (code - 64);
    }
  }
  return result - 1;
}

export function parseCellRef(ref) {
  const match = /^([A-Za-z]+)(\d+)$/.exec(String(ref).trim());
  if (!match) return null;
  const col = colLetterToIndex(match[1]);
  const row = parseInt(match[2], 10) - 1;
  if (col < 0 || row < 0 || Number.isNaN(row)) return null;
  return { row, col };
}

export function formatCellRef(row, col) {
  return `${colIndexToLetter(col)}${row + 1}`;
}

export function parseRangeRef(ref) {
  const cleaned = String(ref).trim();
  const parts = cleaned.split(':');
  if (parts.length === 1) {
    const single = parseCellRef(parts[0]);
    if (!single) return null;
    return {
      startRow: single.row,
      startCol: single.col,
      endRow: single.row,
      endCol: single.col,
      ref: cleaned,
    };
  }
  if (parts.length !== 2) return null;
  const a = parseCellRef(parts[0]);
  const b = parseCellRef(parts[1]);
  if (!a || !b) return null;
  return {
    startRow: Math.min(a.row, b.row),
    startCol: Math.min(a.col, b.col),
    endRow: Math.max(a.row, b.row),
    endCol: Math.max(a.col, b.col),
    ref: cleaned,
  };
}

export function hasNonAscii(value) {
  for (let i = 0; i < value.length; i++) {
    if (value.charCodeAt(i) > 127) return true;
  }
  return false;
}

// Detects identifiers like "00001", "001", "0000010000" (not plain "0" or "0.5")
export function hasLeadingZero(value) {
  const trimmed = value.trim();
  if (trimmed.length < 2) return false;
  return /^0\d+$/.test(trimmed);
}

// Detects numeric strings with >15 significant digits (JS floats silently corrupt these!)
// Example: "8901000000000007919" (19 digits)
export function isHighPrecisionNumericString(value) {
  const trimmed = value.trim();
  if (!/^-?\d+(\.\d+)?$/.test(trimmed)) return false;
  const digits = trimmed.replace(/^-/, '').replace('.', '').replace(/^0+/, '');
  return digits.length > 15;
}

export function isZeroNumericString(value) {
  const trimmed = value.trim();
  if (!/^-?\d+(\.\d+)?$/.test(trimmed)) return false;
  return Number(trimmed) === 0;
}

export function isPlainNumericString(value) {
  const trimmed = value.trim();
  if (!trimmed) return false;
  return /^-?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(trimmed);
}
