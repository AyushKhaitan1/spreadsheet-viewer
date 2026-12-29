# Spreadsheet Viewer

A simple web app that displays uploaded `.xlsx` and `.csv` files as a table **without losing any data**.

Built with **Node.js**, **Express**, **React**, **Vite**, and **Tailwind CSS**.

## How to Run

Requires **Node.js 18+**.

```bash
npm install
npm run dev
```

- Frontend: `http://localhost:5173`
- Backend API: `http://localhost:3001`

### Build & Run (Production)

```bash
npm install
npm run build
npm start
```

App runs at `http://localhost:3001`.

### Run Tests

```bash
npm test
```

## What It Preserves

- All sheets (including hidden and veryHidden sheets)
- Leading zeros (`00001`, `0000010000`)
- Long numeric IDs over 15 digits (e.g. 19-digit barcodes) without rounding
- Formulas, cached values, and errors (`#VALUE!`, `#N/A`, etc.) with a **Show formulas** toggle
- Formatted dates (UTC-safe, 1900 & 1904 date systems) and percentages
- Zero values (never treated as empty)
- Mixed types in numeric columns (e.g. `N/A` inside `Qty`)
- Unicode text (e.g. Devanagari `तांबे की बोतल`) and multi-line cells
- Blank rows inside data, merged regions, hidden rows/columns, comments, and hyperlinks
- CSV edge cases: quoted fields, escaped quotes, embedded newlines, ragged rows, duplicate headers, leading/trailing spaces, BOM/encoding fallback (`UTF-8`, `Windows-1252`, `UTF-16LE`), and delimiter auto-detection (`,`, `;`, `\t`, `|`)

## Main Decisions

- **Direct OOXML parsing (`fflate`) instead of SheetJS**: generic libraries coerce numeric XML cells to JS floats and silently corrupt 16+ digit barcodes. Parsing raw XML keeps every `<v>`, `<t>`, and `<f>` as an exact string.
- **Custom CSV parser**: single-pass RFC-4180 parser with zero type coercion and auto-detected delimiter/encoding.
- **Handles large datasets**: Express serves rows in 500-row pages and React renders only visible rows using `@tanstack/react-virtual`.
- **Simple UI**: Upload screen, searchable table with sheet tabs, optional formula toggle, CSV encoding/delimiter dropdowns, CSV export, and a click-to-inspect cell panel.

## What Doesn't Work Yet

- Legacy `.xls` binary files and password-protected `.xlsx` files
- Formula recalculation (shows cached values and raw formulas only)
- Excel visual styling (colors, fonts, borders, embedded charts/images)
- Persistent storage (recent uploads live in server memory, max 5 files)

## AI Tools Used

- **Antigravity**: used to scaffold the project, write the `.xlsx`/`.csv` parsers and UI components, add unit tests, run stress tests, and draft this README.
