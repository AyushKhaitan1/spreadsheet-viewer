/**
 * Minimal, accurate Excel number/date/percent formatter.
 * Never passes >15 digit integers through Number(), so barcodes stay exact.
 */

export const BUILTIN_NUM_FMTS = {
  0: 'General',
  1: '0',
  2: '0.00',
  3: '#,##0',
  4: '#,##0.00',
  9: '0%',
  10: '0.00%',
  11: '0.00E+00',
  14: 'mm-dd-yy',
  15: 'd-mmm-yy',
  16: 'd-mmm',
  17: 'mmm-yy',
  18: 'h:mm AM/PM',
  19: 'h:mm:ss AM/PM',
  20: 'h:mm',
  21: 'h:mm:ss',
  22: 'm/d/yy h:mm',
  37: '#,##0 ;(#,##0)',
  38: '#,##0 ;[Red](#,##0)',
  39: '#,##0.00;(#,##0.00)',
  40: '#,##0.00;[Red](#,##0.00)',
  45: 'mm:ss',
  46: '[h]:mm:ss',
  47: 'mmss.0',
  49: '@',
};

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_LONG = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function stripLiterals(fmt) {
  const first = fmt.split(';')[0] ?? fmt;
  return first
    .replace(/"[^"]*"/g, '')
    .replace(/\\./g, '')
    .replace(/\[[^\]]*\]/g, '')
    .replace(/_./g, '');
}

export function isDateFormat(numFmt) {
  if (!numFmt || numFmt === 'General' || numFmt === '@') return false;
  const cleaned = stripLiterals(numFmt);
  if (/e[+-]/i.test(cleaned)) return false;
  return /[ymdhis]/i.test(cleaned);
}

export function isPercentFormat(numFmt) {
  if (!numFmt || numFmt === 'General' || numFmt === '@') return false;
  return stripLiterals(numFmt).includes('%');
}

/**
 * Converts an Excel serial date to calendar parts using UTC math so the local
 * timezone never shifts a date by ±1 day.
 * Also handles Excel's 1900 leap-year bug (serial 60 = 1900-02-29).
 */
export function excelSerialToDateParts(serial, dateSystem = '1900') {
  if (!Number.isFinite(serial)) return null;

  let wholeDays = Math.floor(serial);
  const fracDay = serial - wholeDays;
  const totalSeconds = Math.round(fracDay * 86400);
  const hour = Math.floor(totalSeconds / 3600) % 24;
  const minute = Math.floor((totalSeconds % 3600) / 60);
  const second = totalSeconds % 60;

  if (dateSystem === '1904') {
    const dt = new Date(Date.UTC(1904, 0, 1) + wholeDays * 86400000);
    return {
      year: dt.getUTCFullYear(),
      month: dt.getUTCMonth() + 1,
      day: dt.getUTCDate(),
      hour,
      minute,
      second,
    };
  }

  if (wholeDays === 60) {
    return { year: 1900, month: 2, day: 29, hour, minute, second };
  }
  if (wholeDays > 60) {
    wholeDays -= 1;
  }
  const dt = new Date(Date.UTC(1899, 11, 31) + wholeDays * 86400000);
  return {
    year: dt.getUTCFullYear(),
    month: dt.getUTCMonth() + 1,
    day: dt.getUTCDate(),
    hour,
    minute,
    second,
  };
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

export function formatExcelDate(serial, numFmt, dateSystem = '1900') {
  const parts = excelSerialToDateParts(serial, dateSystem);
  if (!parts) return String(serial);

  const section = (numFmt.split(';')[0] ?? numFmt)
    .replace(/\[[^\]]*\]/g, '')
    .replace(/"([^"]*)"/g, '$1')
    .replace(/\\(.)/g, '$1')
    .trim();

  if (!section) {
    return `${pad2(parts.day)}-${MONTH_SHORT[parts.month - 1]}-${parts.year}`;
  }

  const hasAmPm = /AM\/PM|A\/P/i.test(section);
  let displayHour = parts.hour;
  let ampm = '';
  if (hasAmPm) {
    ampm = parts.hour >= 12 ? 'PM' : 'AM';
    displayHour = parts.hour % 12 || 12;
  }

  const tokenRegex = /(yyyy|yy|mmmm|mmm|mm|m|dd|d|hh|h|ss|s|AM\/PM|A\/P)/gi;
  const tokens = [];
  let match;
  while ((match = tokenRegex.exec(section)) !== null) {
    tokens.push({ value: match[0], index: match.index });
  }

  let output = '';
  let cursor = 0;

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    output += section.slice(cursor, tok.index);
    const lower = tok.value.toLowerCase();

    if (lower === 'yyyy') output += String(parts.year);
    else if (lower === 'yy') output += String(parts.year).slice(-2);
    else if (lower === 'mmmm') output += MONTH_LONG[parts.month - 1];
    else if (lower === 'mmm') output += MONTH_SHORT[parts.month - 1];
    else if (lower === 'mm' || lower === 'm') {
      const prev = tokens[i - 1]?.value.toLowerCase() ?? '';
      const next = tokens[i + 1]?.value.toLowerCase() ?? '';
      const isMinute = prev === 'h' || prev === 'hh' || next === 's' || next === 'ss';
      const val = isMinute ? parts.minute : parts.month;
      output += lower.length === 2 ? pad2(val) : String(val);
    } else if (lower === 'dd') output += pad2(parts.day);
    else if (lower === 'd') output += String(parts.day);
    else if (lower === 'hh') output += pad2(displayHour);
    else if (lower === 'h') output += String(displayHour);
    else if (lower === 'ss') output += pad2(parts.second);
    else if (lower === 's') output += String(parts.second);
    else if (lower === 'am/pm') output += ampm;
    else if (lower === 'a/p') output += ampm ? ampm[0] : '';
    else output += tok.value;

    cursor = tok.index + tok.value.length;
  }
  output += section.slice(cursor);
  return output;
}

export function formatExcelPercent(raw, numFmt) {
  const num = Number(raw);
  if (!Number.isFinite(num)) return raw;
  const cleaned = stripLiterals(numFmt);
  const decMatch = /\.([0#]+)/.exec(cleaned);
  const decimals = decMatch ? decMatch[1].length : 0;
  const fixed = (num * 100).toFixed(decimals);
  // Avoid displaying "-0.0%"
  const normalized = /^-[0.]+$/.test(fixed) ? fixed.slice(1) : fixed;
  return `${normalized}%`;
}

export function formatExcelNumber(raw, numFmt) {
  const trimmed = String(raw).trim();
  if (!trimmed) return raw;

  // Never convert >15-digit integers through JS Number (prevents silent barcode corruption)
  const digits = trimmed.replace(/^-/, '').replace('.', '').replace(/^0+/, '');
  if (/^-?\d+$/.test(trimmed) && digits.length > 15) {
    return trimmed;
  }

  if (!numFmt || numFmt === 'General' || numFmt === '@') {
    return raw;
  }

  if (isPercentFormat(numFmt)) {
    return formatExcelPercent(trimmed, numFmt);
  }

  const num = Number(trimmed);
  if (!Number.isFinite(num)) return raw;

  const section = (numFmt.split(';')[0] ?? numFmt).trim();
  if (section === '0') return String(Math.round(num));

  if (section.includes(',')) {
    const decMatch = /\.([0]+)/.exec(stripLiterals(section));
    const decimals = decMatch ? decMatch[1].length : 0;
    return num.toLocaleString('en-US', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
  }

  return raw;
}
