import { describe, it, expect } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import { parseXlsxBuffer } from '../server/parsers/xlsxParser.js';

/** Builds a minimal real .xlsx ZIP archive in memory for testing every OOXML edge case. */
function makeXlsx(filesMap) {
  const zipped = {};
  for (const [k, v] of Object.entries(filesMap)) {
    zipped[k] = strToU8(v);
  }
  return zipSync(zipped);
}

describe('Lossless XLSX Parser', () => {
  it('preserves merged banners, auto-detects header, preserves 19-digit numeric barcodes, formulas, #VALUE!, Devanagari, dates, %, blank rows, comments, hyperlinks, and hidden sheets', () => {
    const xlsx = makeXlsx({
      'xl/workbook.xml': `<?xml version="1.0" encoding="UTF-8"?>
        <workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"
                  xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
          <sheets>
            <sheet name="Stock" sheetId="1" r:id="rId1"/>
            <sheet name="HiddenArchive" sheetId="2" state="hidden" r:id="rId2"/>
          </sheets>
        </workbook>`,
      'xl/_rels/workbook.xml.rels': `<?xml version="1.0" encoding="UTF-8"?>
        <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
          <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
          <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>
        </Relationships>`,
      'xl/styles.xml': `<?xml version="1.0" encoding="UTF-8"?>
        <styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
          <numFmts count="2">
            <numFmt numFmtId="164" formatCode="DD-MMM-YYYY"/>
            <numFmt numFmtId="165" formatCode="0.0%"/>
          </numFmts>
          <cellXfs count="3">
            <xf numFmtId="0"/>
            <xf numFmtId="164"/>
            <xf numFmtId="165"/>
          </cellXfs>
        </styleSheet>`,
      'xl/sharedStrings.xml': `<?xml version="1.0" encoding="UTF-8"?>
        <sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
          <si><t>Harbor Goods stock register</t></si>
          <si><t>Item code</t></si>
          <si><t>Item</t></si>
          <si><t>Barcode</t></si>
          <si><t>Qty</t></si>
          <si><t>Value</t></si>
          <si><t>Received on</t></si>
          <si><t>Margin</t></si>
          <si><t>00001</t></si>
          <si><t>तांबे की बोतल</t></si>
          <si><t>Two boxes damaged,&#10;ask supplier</t></si>
          <si><t>N/A</t></si>
          <si><t>After blank row</t></si>
          <si><r><t>Rich </t></r><r><t>text</t></r></si>
        </sst>`,
      'xl/worksheets/_rels/sheet1.xml.rels': `<?xml version="1.0" encoding="UTF-8"?>
        <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
          <Relationship Id="c1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments" Target="../comments1.xml"/>
          <Relationship Id="h1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://harborgoods.example/item/1"/>
        </Relationships>`,
      'xl/comments1.xml': `<?xml version="1.0" encoding="UTF-8"?>
        <comments xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
          <authors><author>Jeet</author></authors>
          <commentList>
            <comment ref="B5" authorId="0"><text><t>Check supplier invoice</t></text></comment>
          </commentList>
        </comments>`,
      'xl/worksheets/sheet1.xml': `<?xml version="1.0" encoding="UTF-8"?>
        <worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"
                   xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
          <cols><col min="8" max="8" hidden="1"/></cols>
          <sheetData>
            <row r="1"><c r="A1" t="s"><v>0</v></c></row>
            <row r="4">
              <c r="A4" t="s"><v>1</v></c>
              <c r="B4" t="s"><v>2</v></c>
              <c r="C4" t="s"><v>3</v></c>
              <c r="D4" t="s"><v>4</v></c>
              <c r="E4" t="s"><v>5</v></c>
              <c r="F4" t="s"><v>6</v></c>
              <c r="G4" t="s"><v>7</v></c>
            </row>
            <row r="5">
              <c r="A5" t="s"><v>8</v></c>
              <c r="B5" t="s"><v>9</v></c>
              <c r="C5"><v>8901000000000007919</v></c>
              <c r="D5"><v>0</v></c>
              <c r="E5"><f>D5*10</f><v>0</v></c>
              <c r="F5" s="1"><v>46206</v></c>
              <c r="G5" s="2"><v>-0.032</v></c>
              <c r="H5" t="s"><v>10</v></c>
            </row>
            <row r="6" hidden="1">
              <c r="A6" t="s"><v>11</v></c>
              <c r="E6" t="e"><f>D6*10</f><v>#VALUE!</v></c>
              <c r="B6" t="s"><v>13</v></c>
            </row>
            <row r="8">
              <c r="B8" t="s"><v>12</v></c>
            </row>
          </sheetData>
          <mergeCells count="1"><mergeCell ref="A1:D1"/></mergeCells>
          <hyperlinks><hyperlink ref="A5" r:id="h1"/></hyperlinks>
        </worksheet>`,
      'xl/worksheets/sheet2.xml': `<?xml version="1.0" encoding="UTF-8"?>
        <worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
          <sheetData>
            <row r="1"><c r="A1" t="inlineStr"><is><t>Secret Row</t></is></c></row>
          </sheetData>
        </worksheet>`,
    });

    const wb = parseXlsxBuffer(xlsx, 'messy.xlsx');

    // Hidden sheet preserved!
    expect(wb.sheets.length).toBe(2);
    expect(wb.totals.hiddenSheetCount).toBe(1);
    expect(wb.sheets[1].visibility).toBe('hidden');
    expect(wb.sheets[1].rows.get(0).get(0).raw).toBe('Secret Row');

    const stock = wb.sheets[0];

    // Merged banner preserved & header auto-detected at row 4 (index 3)
    expect(stock.merges[0].ref).toBe('A1:D1');
    expect(stock.headerDetection.headerRow).toBe(3);

    // Leading zero preserved
    const a5 = stock.rows.get(4).get(0);
    expect(a5.raw).toBe('00001');
    expect(a5.flags).toContain('leading-zero');
    expect(a5.hyperlink).toBe('https://harborgoods.example/item/1');

    // Devanagari + comment preserved
    const b5 = stock.rows.get(4).get(1);
    expect(b5.raw).toBe('तांबे की बोतल');
    expect(b5.comment).toBe('Check supplier invoice');
    expect(b5.commentAuthor).toBe('Jeet');

    // CRITICAL: 19-digit numeric <v> barcode kept EXACT with zero precision loss!
    const c5 = stock.rows.get(4).get(2);
    expect(c5.raw).toBe('8901000000000007919');
    expect(c5.display).toBe('8901000000000007919');
    expect(c5.flags).toContain('high-precision');

    // Zero preserved
    const d5 = stock.rows.get(4).get(3);
    expect(d5.raw).toBe('0');
    expect(d5.flags).toContain('zero');

    // Formula + cached value preserved
    const e5 = stock.rows.get(4).get(4);
    expect(e5.formula).toBe('=D5*10');
    expect(e5.display).toBe('0');

    // Date serial 46206 = 03-Jul-2026 (no timezone shift!)
    const f5 = stock.rows.get(4).get(5);
    expect(f5.display).toBe('03-Jul-2026');

    // Negative percentage formatted accurately
    const g5 = stock.rows.get(4).get(6);
    expect(g5.display).toBe('-3.2%');

    // Hidden column + multiline note preserved
    expect(stock.hiddenCols.has(7)).toBe(true);
    expect(stock.rows.get(4).get(7).raw).toBe('Two boxes damaged,\nask supplier');

    // Hidden row + formula error #VALUE! + rich text preserved
    expect(stock.hiddenRows.has(5)).toBe(true);
    const e6 = stock.rows.get(5).get(4);
    expect(e6.formula).toBe('=D6*10');
    expect(e6.display).toBe('#VALUE!');
    expect(e6.kind).toBe('error');
    expect(stock.rows.get(5).get(1).raw).toBe('Rich text');

    // Blank row (row 7, index 6) preserved — row 8 NOT lost!
    expect(stock.blankRowIndices).toContain(6);
    expect(stock.rows.get(7).get(1).raw).toBe('After blank row');
  });
});
