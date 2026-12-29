# Spreadsheet Viewer

Displays uploaded `.xlsx` and `.csv` files as a table without losing any data.

## How to Run

Requires **Node.js 18+**.

```bash
npm install
npm run dev
```

- Frontend: `http://localhost:5173`
- Backend: `http://localhost:3001`

Production build:

```bash
npm install
npm run build
npm start
```

Run tests:

```bash
npm test
```

## Main Decisions

- **Direct OOXML parsing (`fflate`) instead of SheetJS**: generic JS libraries convert numeric XML cells to floats and silently corrupt 16+ digit IDs/barcodes. Reading raw XML keeps every `<v>`, `<t>`, and `<f>` as an exact string while preserving formulas, errors, hidden sheets/rows/columns, merges, comments, hyperlinks, dates, and blank rows.
- **Custom CSV parser**: single-pass RFC-4180 parser with zero type coercion, auto-detected delimiter/encoding (`UTF-8`, `Windows-1252`, `UTF-16LE`), and full support for quoted fields, embedded newlines, and ragged rows.
- **Large dataset support**: Express paginates rows in 500-row chunks and React renders only visible rows with `@tanstack/react-virtual`.
- **Simple stack & UI**: plain JavaScript (Node, Express, React, Tailwind CSS) with an Upload screen, searchable table, sheet tabs, formula toggle, CSV export, and a click-to-inspect cell panel.

## What Doesn't Work Yet

- Legacy `.xls` binary files and password-protected `.xlsx` files
- Formula recalculation (shows cached values and raw formulas only)
- Excel visual styling (colors, fonts, borders, embedded charts/images)
- Persistent storage (uploads live in server memory, capped at the 5 most recent files)

## AI Tools Used

- **Antigravity**: used to scaffold the project, write the parsers/UI/tests, and draft this README.
