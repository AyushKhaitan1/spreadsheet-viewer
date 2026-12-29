# Spreadsheet Viewer

A web application that lets users upload Excel (`.xlsx`) and CSV files and view their contents in a structured table while preserving cell values and spreadsheet structure.

## Features

- Upload and view `.xlsx` and `.csv` files.
- Support multiple worksheets.
- Preserve blank rows, empty cells, duplicate headers and leading zeros.
- Handle formulas, dates, long numeric values and Unicode text.
- Search and inspect cells, including raw values and formulas.
- Export spreadsheet data to CSV.
- Support large datasets with pagination and virtual scrolling.

## Tech Stack

- **Frontend:** React, Tailwind CSS, Vite
- **Backend:** Node.js, Express.js
- **Excel Parsing:** Direct OOXML parsing using `fflate`
- **CSV Parsing:** Custom CSV parser
- **Virtualization:** TanStack Virtual

## How to Run

**Requirements:** Node.js 18 or later.

Clone the repository and install dependencies:

```bash
git clone https://github.com/AyushKhaitan1/spreadsheet-viewer.git
cd spreadsheet-viewer
npm install
```

Start the application:

```bash
npm run dev
```

- Frontend: http://localhost:5173
- Backend: http://localhost:3001

**Production build:**

```bash
npm run build
npm start
```

**Run tests:**

```bash
npm test
```

## Main Technical Decisions

- **Direct OOXML parsing:** Instead of using a general spreadsheet library, Excel files are read directly from their XML contents using `fflate`. This helps preserve exact numeric strings, including long IDs and barcodes, along with formulas and cell positions.
- **Custom CSV parser:** CSV files are parsed without automatic type conversion, preserving leading zeros, empty fields, quoted values and multiline text.
- **Large file handling:** The backend sends rows in chunks of 500, while the frontend uses virtual scrolling to render only the visible rows.
- **Simple architecture:** React handles the interface, while Express manages uploads, parsing and spreadsheet data. No database is required for this application.

## Limitations

- Legacy `.xls` and password-protected `.xlsx` files are not supported.
- Formulas are displayed but not recalculated.
- Excel styling such as fonts, colors and borders is not fully reproduced.
- Charts, embedded images and macros are not supported.
- Uploaded files are stored in server memory and are not retained after a server restart.

## AI Tools Used

- **ChatGPT:** Used for discussing the application design, exploring spreadsheet edge cases, reviewing implementation decisions and preparing test scenarios.
- **Antigravity:** Used to assist with project setup, parser development and UI development .
