# Harbor Spreadsheet Viewer

A simple, lossless spreadsheet viewer for `.xlsx` and `.csv` files built with **Node.js**, **Express**, **React**, **Vite**, and **Tailwind CSS**.

The one goal of this app is simple: **no data may be lost** — even on messy, hand-edited, or large spreadsheets.

---

## How to Run (Fresh Copy)

Requires **Node.js 18+**.

```bash
npm install
npm run dev
```

This starts:
- Express API at `http://localhost:3001`
- React + Vite frontend at `http://localhost:5173` (proxies `/api` to the backend)

To run tests:

```bash
npm test
```

To build and serve everything from a single Express server:

```bash
npm run build
npm start
```

Then open `http://localhost:3001`.

---

## What It Preserves

Every edge case found in `sample.xlsx` and typical messy real-world files:

- **All sheets** — including `hidden` and `veryHidden` sheets (shown with a hidden badge).
- **Title/banner rows & merged cells** — auto-detects the real header row (with a manual override dropdown) and displays banner rows above the table.
- **Leading zeros** — identifiers like `00001`, `001`, and `0000010000` are never converted to numbers.
- **Long numeric IDs (>15 digits)** — 19-digit barcodes like `8901000000000007919` are read directly from raw XML `<v>` text so JavaScript IEEE-754 floating-point math never rounds the last digits.
- **Formulas, cached values & errors** — keeps both the formula (`=D5*E5`) and its cached value (`340657.5`, `#VALUE!`), with a toolbar toggle to switch between Values and Formulas.
- **Formatted dates & percentages** — converts Excel serial dates in UTC (avoiding timezone ±1 day shifts and handling the 1900 leap-year bug as well as the 1904 date system) and formats negative/zero percentages accurately.
- **Zero vs empty** — numeric `0` is preserved and never treated as empty.
- **Mixed types in numeric columns** — values like `"N/A"` inside a numeric `Qty` column are kept intact and highlighted.
- **Unicode & multi-line text** — Devanagari (`तांबे की बोतल`), UTF-8, Windows-1252 fallback, and embedded line breaks (`Two boxes damaged,\nask supplier`) render intact.
- **Blank rows inside data** — blank rows (like row 45 in `sample.xlsx`) are preserved and shown as dashed markers instead of truncating the file.
- **Hidden rows & columns** — preserved and toggleable with a clear visual badge.
- **Comments/notes & hyperlinks** — extracted from worksheet relationships and visible in the cell inspector.
- **CSV edge cases** — RFC-4180 quoted fields, escaped quotes (`""`), embedded newlines, ragged rows (extra columns never dropped), duplicate headers, leading/trailing spaces, BOM detection, delimiter auto-detection (`,`, `;`, `\t`, `|`), and encoding switching (`UTF-8`, `Windows-1252`, `UTF-16LE`) without re-uploading.

---

## Main Decisions

1. **Direct OOXML parsing on top of `fflate` instead of SheetJS (`xlsx`)**:
   - Generic JS spreadsheet libraries parse numeric XML `<v>` values into JS `Number`s, which silently corrupts 16+ digit barcodes (`8901000000000007919` becomes `8901000000000008000`).
   - Scanning the raw XML directly keeps every `<v>`, `<t>`, and `<f>` as an exact string with zero extra XML dependencies, and keeps the code small and easy to read.
2. **Custom single-pass CSV state machine**:
   - Every CSV field stays its exact raw string — zero automatic type coercion.
   - Detects encoding (UTF-8 BOM, UTF-16LE/BE BOM, strict UTF-8, fallback to Windows-1252) and delimiter automatically.
3. **Server-side pagination + client-side virtualization (`@tanstack/react-virtual`)**:
   - Large files are parsed once on the Express server and stored in a small in-memory store (capped to the 5 most recent uploads).
   - The frontend fetches rows in 500-row pages and virtualizes the DOM so scrolling stays smooth even on tens of thousands of rows.
4. **Simple, focused UI**:
   - Two screens: Upload and Viewer.
   - A collapsible **Data check** summary shows exact counts of preserved cells, formulas, errors, leading zeros, high-precision IDs, Unicode, multi-line cells, blank rows, and hidden content.
   - Clicking any cell opens a compact **Cell Inspector** showing its raw stored value, display value, formula, number format, comment, hyperlink, and merge region.
5. **Safe CSV export**:
   - Exports the active sheet as RFC-4180 quoted UTF-8 with BOM so Excel opens non-ASCII scripts cleanly.

---

## What Doesn't Work Yet (Known Limitations)

- **Legacy `.xls` (binary BIFF) files**: Only `.xlsx` and `.csv`/`.tsv` are supported.
- **Password-protected / encrypted `.xlsx` files**: Not supported.
- **Formula recalculation**: Formulas show their Excel-cached value and raw formula string; editing/recalculating formulas is out of scope for a viewer.
- **Visual styling fidelity**: Cell colors, fonts, borders, column widths from Excel, and embedded charts/images are not rendered.
- **In-memory workbook store**: Uploaded workbooks live in server memory (up to 5 recent files) and clear on server restart. For production, this would be backed by disk/object storage.
- **Very huge single-sheet `.xlsx` files (500k+ rows)**: The current regex-based XML scanner works fast on tens of thousands of rows, but a streaming SAX parser would lower peak memory further for multi-hundred-MB XML files.

---

## AI Tools Used

- **Antigravity (AI coding assistant)**: Used to scaffold the project structure, write the lossless XML/CSV parsers and React/Express components, generate unit tests, and draft this README. All parser logic, edge cases, and design decisions were kept minimal and readable so they can be explained and modified directly.
