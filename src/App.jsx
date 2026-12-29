import { useState, useEffect, useRef } from 'react';
import {
  FileSpreadsheet,
  Upload,
  Search,
  Download,
  ShieldCheck,
  EyeOff,
  FunctionSquare,
  X,
} from 'lucide-react';
import UploadView from './components/UploadView.jsx';
import SpreadsheetTable from './components/SpreadsheetTable.jsx';
import CellInspector from './components/CellInspector.jsx';
import { formatBytes } from './lib/colLetter.js';

export default function App() {
  const [workbook, setWorkbook] = useState(null);
  const [activeSheetIdx, setActiveSheetIdx] = useState(0);
  const [formulaMode, setFormulaMode] = useState('values'); // 'values' | 'formulas'
  const [searchInput, setSearchInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [selected, setSelected] = useState(null); // { cell, mergeRef, headerName }
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const replaceFileInputRef = useRef(null);

  // Debounce search so large sheets stay responsive
  useEffect(() => {
    const timer = setTimeout(() => setSearchQuery(searchInput.trim()), 200);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const activeSheet = workbook?.sheets?.[activeSheetIdx] || null;
  const headerRow = activeSheet?.headerDetection?.headerRow ?? null;

  function applyWorkbook(data) {
    setWorkbook(data);
    setActiveSheetIdx(0);
    setSearchInput('');
    setSearchQuery('');
    setSelected(null);
    setError('');
    setFormulaMode('values');
  }

  async function handleUploadFile(file) {
    setLoading(true);
    setError('');
    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await fetch('/api/upload', { method: 'POST', body: formData });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to upload file.');
      applyWorkbook(data);
    } catch (err) {
      setError(err.message || 'Could not parse file.');
    } finally {
      setLoading(false);
    }
  }

  async function handleLoadSample() {
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/load-sample', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not load sample.xlsx.');
      applyWorkbook(data);
    } catch (err) {
      setError(err.message || 'Could not load sample.xlsx.');
    } finally {
      setLoading(false);
    }
  }

  async function handleReparseCsv(nextOptions) {
    if (!workbook || workbook.fileType !== 'csv') return;
    setLoading(true);
    try {
      const res = await fetch(`/api/workbooks/${workbook.id}/reparse-csv`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(nextOptions),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not re-parse CSV.');
      setWorkbook(data);
      setSelected(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  if (!workbook || !activeSheet) {
    return (
      <UploadView
        onUploadFile={handleUploadFile}
        onLoadSample={handleLoadSample}
        loading={loading}
        error={error}
      />
    );
  }

  const hasFormulas = activeSheet.stats.formulaCells > 0;

  return (
    <div className="h-screen flex flex-col bg-slate-50 overflow-hidden">
      {/* Hidden input for uploading a new file */}
      <input
        ref={replaceFileInputRef}
        type="file"
        accept=".xlsx,.csv,.tsv,.txt"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleUploadFile(f);
          e.target.value = '';
        }}
      />

      {/* Top Header Bar */}
      <header className="shrink-0 h-13 px-4 bg-white border-b border-slate-200 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-7 h-7 rounded-md bg-slate-900 text-white flex items-center justify-center shrink-0">
            <FileSpreadsheet className="w-4 h-4" />
          </div>
          <div className="min-w-0 flex items-center gap-2">
            <span className="text-sm font-semibold text-slate-900 truncate">
              {workbook.fileName}
            </span>
            <span className="text-[11px] font-mono text-slate-400 shrink-0">
              {formatBytes(workbook.fileSize)}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-emerald-200 bg-emerald-50 text-xs font-medium text-emerald-800">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
            <span className="font-mono">{workbook.totals.nonEmptyCells.toLocaleString()}</span>
            <span className="hidden sm:inline">cells loaded</span>
          </span>

          <a
            href={`/api/workbooks/${workbook.id}/sheets/${activeSheet.index}/export.csv`}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Export CSV</span>
          </a>

          <button
            type="button"
            onClick={() => replaceFileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Upload</span>
          </button>
        </div>
      </header>

      {/* Simple Toolbar */}
      <div className="shrink-0 px-4 py-2 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {/* Search input */}
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search table..."
              className="pl-8 pr-7 py-1 text-xs rounded-md border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-400 w-56 sm:w-64"
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => setSearchInput('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                aria-label="Clear search"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          {/* Toggle formulas only when the sheet actually has formulas */}
          {hasFormulas && (
            <button
              type="button"
              onClick={() =>
                setFormulaMode((m) => (m === 'values' ? 'formulas' : 'values'))
              }
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-xs font-medium cursor-pointer ${
                formulaMode === 'formulas'
                  ? 'bg-violet-50 border-violet-300 text-violet-800'
                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <FunctionSquare className="w-3.5 h-3.5" />
              {formulaMode === 'formulas' ? 'Showing formulas' : 'Show formulas'}
            </button>
          )}
        </div>

        {/* Encoding & delimiter selectors (shown only for CSV files) */}
        {workbook.csvMeta && (
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <select
              aria-label="CSV Encoding"
              value={workbook.csvMeta.encoding}
              onChange={(e) =>
                handleReparseCsv({
                  encoding: e.target.value,
                  delimiter: workbook.csvMeta.delimiter,
                })
              }
              className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-mono text-slate-700"
            >
              <option value="utf-8">UTF-8</option>
              <option value="windows-1252">Windows-1252</option>
              <option value="utf-16le">UTF-16LE</option>
            </select>
            <select
              aria-label="CSV Delimiter"
              value={workbook.csvMeta.delimiter}
              onChange={(e) =>
                handleReparseCsv({
                  encoding: workbook.csvMeta.encoding,
                  delimiter: e.target.value,
                })
              }
              className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700"
            >
              <option value=",">Comma (,)</option>
              <option value=";">Semicolon (;)</option>
              <option value={'\t'}>Tab (\t)</option>
              <option value="|">Pipe (|)</option>
            </select>
          </div>
        )}
      </div>

      {/* Warning banner only if the file needed encoding fallback etc. */}
      {workbook.warnings?.length > 0 && (
        <div className="shrink-0 bg-amber-50 border-b border-amber-200 px-4 py-1.5 text-xs text-amber-800">
          {workbook.warnings.join(' ')}
        </div>
      )}

      {/* Main Table + Optional Cell Inspector */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        <SpreadsheetTable
          workbookId={workbook.id}
          sheet={activeSheet}
          formulaMode={formulaMode}
          headerRow={headerRow}
          searchQuery={searchQuery}
          selectedCell={selected?.cell || null}
          onSelectCell={(cell, mergeRef, headerName) =>
            setSelected({ cell, mergeRef, headerName })
          }
        />

        {selected && (
          <CellInspector
            cell={selected.cell}
            mergeRef={selected.mergeRef}
            headerName={selected.headerName}
            onClose={() => setSelected(null)}
          />
        )}
      </div>

      {/* Bottom Sheet Tabs */}
      <footer className="shrink-0 h-9 px-2 bg-slate-100 border-t border-slate-200 flex items-center gap-1 overflow-x-auto">
        {workbook.sheets.map((s, idx) => {
          const isActive = idx === activeSheetIdx;
          const isHidden = s.visibility !== 'visible';
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => {
                setActiveSheetIdx(idx);
                setSelected(null);
                setSearchInput('');
                setSearchQuery('');
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-t-md text-xs font-medium border-b-2 transition shrink-0 cursor-pointer ${
                isActive
                  ? 'bg-white text-slate-900 border-blue-600 shadow-sm'
                  : 'text-slate-600 border-transparent hover:bg-slate-200/70 hover:text-slate-900'
              }`}
              title={
                isHidden
                  ? `${s.name} (${s.visibility} sheet preserved)`
                  : `${s.name} (${s.stats.nonEmptyCells.toLocaleString()} cells)`
              }
            >
              {isHidden && <EyeOff className="w-3 h-3 text-amber-600" />}
              <span>{s.name}</span>
              <span className="text-[10px] font-mono text-slate-400">
                {s.stats.nonEmptyCells.toLocaleString()}
              </span>
            </button>
          );
        })}
      </footer>
    </div>
  );
}
