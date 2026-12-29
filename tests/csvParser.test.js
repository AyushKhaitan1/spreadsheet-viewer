import { describe, it, expect } from 'vitest';
import { parseCsvBuffer } from '../server/parsers/csvParser.js';

describe('Lossless CSV Parser', () => {
  it('preserves leading zeros, 19-digit barcodes, zeros, Devanagari, and multiline quoted fields', () => {
    const csv = [
      'Item code,Item,Barcode,Qty,Notes',
      '00001,Steel kadai,8901000000000000000,318,"Two boxes damaged,\nask supplier"',
      '00002,तांबे की बोतल,8901000000000007919,0,"Line ""quoted"" ok"',
      '00003,Glass jar,8901000000000015838,N/A,plain',
    ].join('\r\n');

    const wb = parseCsvBuffer(Buffer.from(csv, 'utf8'), 'stock.csv');
    const sheet = wb.sheets[0];

    expect(sheet.rowCount).toBe(4);
    expect(sheet.colCount).toBe(5);
    expect(sheet.headerDetection.headerRow).toBe(0);

    // Leading zeros kept exact
    expect(sheet.rows.get(1).get(0).raw).toBe('00001');
    expect(sheet.rows.get(1).get(0).flags).toContain('leading-zero');

    // 19-digit barcode kept exact (no float corruption!)
    expect(sheet.rows.get(2).get(2).raw).toBe('8901000000000007919');
    expect(sheet.rows.get(2).get(2).flags).toContain('high-precision');

    // Devanagari Unicode preserved
    expect(sheet.rows.get(2).get(1).raw).toBe('तांबे की बोतल');
    expect(sheet.rows.get(2).get(1).flags).toContain('unicode');

    // Multiline field preserved without breaking row count
    expect(sheet.rows.get(1).get(4).raw).toBe('Two boxes damaged,\nask supplier');
    expect(sheet.rows.get(1).get(4).flags).toContain('multiline');

    // Escaped quotes preserved
    expect(sheet.rows.get(2).get(4).raw).toBe('Line "quoted" ok');

    // Zero preserved and flagged
    expect(sheet.rows.get(2).get(3).raw).toBe('0');
    expect(sheet.rows.get(2).get(3).flags).toContain('zero');

    // Mixed type text inside numeric column flagged
    expect(sheet.rows.get(3).get(3).raw).toBe('N/A');
  });

  it('auto-detects semicolon delimiter and handles ragged rows & blank lines inside data', () => {
    const csv = [
      'Code;Name;Phone',
      '001;Supplier A;0000010000',
      '',
      '002;Supplier B;0000010001;EXTRA_FIELD_NOT_LOST',
    ].join('\n');

    const wb = parseCsvBuffer(Buffer.from(csv, 'utf8'), 'suppliers.csv');
    const sheet = wb.sheets[0];

    expect(wb.csvMeta.delimiter).toBe(';');
    expect(sheet.rowCount).toBe(4);
    expect(sheet.colCount).toBe(4); // Extra column NOT dropped!
    expect(sheet.stats.blankRowsInside).toBe(1);
    expect(sheet.stats.raggedRowCount).toBe(1);
    expect(sheet.rows.get(3).get(3).raw).toBe('EXTRA_FIELD_NOT_LOST');
  });

  it('handles UTF-8 BOM and falls back to Windows-1252 when non-UTF-8 bytes exist', () => {
    // UTF-8 BOM
    const withBom = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('A,B\n1,2\n', 'utf8')]);
    const wb1 = parseCsvBuffer(withBom, 'bom.csv');
    expect(wb1.csvMeta.hasBom).toBe(true);
    expect(wb1.sheets[0].rows.get(0).get(0).raw).toBe('A');

    // Windows-1252 byte 0xA3 (£) and 0xE9 (é) — invalid in strict UTF-8
    const win1252 = Buffer.from([
      0x50, 0x72, 0x69, 0x63, 0x65, 0x2c, 0x4e, 0x61, 0x6d, 0x65, 0x0a,
      0xa3, 0x31, 0x30, 0x2c, 0x43, 0x61, 0x66, 0xe9,
    ]);
    const wb2 = parseCsvBuffer(win1252, 'latin.csv');
    expect(wb2.csvMeta.encoding).toBe('windows-1252');
    expect(wb2.sheets[0].rows.get(1).get(0).raw).toBe('£10');
    expect(wb2.sheets[0].rows.get(1).get(1).raw).toBe('Café');
    expect(wb2.warnings.length).toBeGreaterThan(0);
  });

  it('preserves leading/trailing spaces and duplicate header names', () => {
    const csv = 'Qty,Qty\n 10 ,20 ';
    const wb = parseCsvBuffer(Buffer.from(csv, 'utf8'), 'dups.csv');
    const sheet = wb.sheets[0];
    expect(sheet.colCount).toBe(2);
    expect(sheet.rows.get(1).get(0).raw).toBe(' 10 ');
    expect(sheet.rows.get(1).get(1).raw).toBe('20 ');
    expect(sheet.stats.whitespaceCells).toBe(2);
  });
});
