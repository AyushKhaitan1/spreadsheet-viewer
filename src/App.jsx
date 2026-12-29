import { useState, useEffect, useRef } from 'react';
import {
  FileSpreadsheet,
  Upload,
  Search,
  Download,
  ShieldCheck,
  EyeOff,
  Table2,
  Grid3x3,
  FunctionSquare,
  X,
} from 'lucide-react';
import UploadView from './components/UploadView.jsx';
import SpreadsheetTable from './components/SpreadsheetTable.jsx';
import IntegritySummary from './components/IntegritySummary.jsx';
import CellInspector from './components/CellInspector.jsx';
import { formatBytes } from './lib/colLetter.js';

export default function App() {
  const [workbook, setWorkbook] = useState(null);
  const [activeSheetIdx, setActiveSheetIdx] = useState(0);
  const [viewMode, setViewMode] = useState('table'); // 'table' | 'grid'
  const [formulaMode, setFormulaMode] = useState('values'); // 'values' | 'formulas'
  const [headerRowOverride, setHeaderRowOverride] = useState(undefined); // undefined = auto
  const [searchInput, setSearchInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [showHiddenRows, setShowHiddenRows] = useState(true);
  const [showHiddenCols, setShowHiddenCols] = useState(true);
  const [showAudit, setShowAudit] = useState(false);
  const [selected, setSelected] = useState(null); // { cell, mergeRef, headerName }
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const replaceFileInputRef = useRef(null);

  // Debounce search so huge sheets stay snappy
  useEffect(() => {
    const timer = setTimeout(() => setSearchQuery(searchInput.trim()), 200);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const activeSheet = workbook?.sheets?.[activeSheetIdx] || null;
  const effectiveHeaderRow =
    headerRowOverride !== undefined
      ? headerRowOverride
      : activeSheet?.headerDetection?.headerRow ?? null;

  function applyWorkbook(data) {
    setWorkbook(data);
    setActiveSheetIdx(0);
    setHeaderRowOverride(undefined);
    setSearchInput('');
    setSearchQuery('');
    setSelected(null);
    setError('');
    setShowAudit(false);
    setViewMode('table');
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
      setHeaderRowOverride(undefined);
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

  const hasHiddenContent =
    activeSheet.stats.hiddenRowCount > 0 || activeSheet.stats.hiddenColCount > 0;
  const hasFormulas = activeSheet.stats.formulaCells > 0;

  return (
    <div className="h-screen flex flex-col bg-slate-50 overflow-hidden">
      {/* Hidden input for "Upload another" */}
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
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold text-slate-900 truncate">
                {workbook.fileName}
              </span>
              <span className="text-[11px] font-mono text-slate-400 shrink-0">
                {formatBytes(workbook.fileSize)}
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {/* Compact integrity check button */}
          <button
            type="button"
            onClick={() => setShowAudit((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-xs font-medium transition cursor-pointer ${
              showAudit
                ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
            <span className="font-mono">{workbook.totals.nonEmptyCells.toLocaleString()}</span>
            <span className="hidden sm:inline">cells preserved</span>
          </button>

          {/* Export active sheet as UTF-8 BOM CSV */}
          <a
            href={`/api/workbooks/${workbook.id}/sheets/${activeSheet.index}/export.csv`}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Export CSV</span>
          </a>

          {/* Upload another file */}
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

      {/* Collapsible Data Check Summary */}
      {showAudit && (
        <IntegritySummary
          sheet={activeSheet}
          workbook={workbook}
          onClose={() => setShowAudit(false)}
        />
      )}

      {/* Minimal Toolbar */}
      <div className="shrink-0 px-4 py-2 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {/* Search input */}
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search cells or formulas..."
              className="pl-8 pr-7 py-1 text-xs rounded-md border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-400 w-52 sm:w-64"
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

          {/* Table vs Raw Grid toggle */}
          <div className="inline-flex rounded-md border border-slate-200 p-0.5 bg-slate-50">
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-medium cursor-pointer ${
                viewMode === 'table'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <Table2 className="w-3.5 h-3.5" />
              Table
            </button>
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-medium cursor-pointer ${
                viewMode === 'grid'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <Grid3x3 className="w-3.5 h-3.5" />
              Raw grid
            </button>
          </div>

          {/* Header row selector (Table mode) */}
          {viewMode === 'table' && (
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-500">
              <span>Header row:</span>
              <select
                value={effectiveHeaderRow === null ? 'none' : String(effectiveHeaderRow)}
                onChange={(e) =>
                  setHeaderRowOverride(e.target.value === 'none' ? null : parseInt(e.target.value, 10))
                }
                className="text-xs rounded-md border border-slate-200 bg-white px-1.5 py-1 text-slate-700 font-mono"
              >
                <option value="none">None</option>
                {Array.from({ length: Math.min(20, activeSheet.rowCount) }, (_, i) => (
                  <option key={i} value={String(i)}>
                    Row {i + 1}
                    {activeSheet.headerDetection?.headerRow === i ? ' (auto)' : ''}
                  </option>
                ))}
              </select>
            </label>
          )}

          {/* Formulas toggle (only shown when sheet has formulas) */}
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

          {/* Hidden rows/cols toggle (only when hidden rows/cols exist) */}
          {hasHiddenContent && (
            <button
              type="button"
              onClick={() => {
                const next = !(showHiddenRows && showHiddenCols);
                setShowHiddenRows(next);
                setShowHiddenCols(next);
              }}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-xs font-medium cursor-pointer ${
                showHiddenRows && showHiddenCols
                  ? 'bg-amber-50 border-amber-200 text-amber-800'
                  : 'bg-white border-slate-200 text-slate-600'
              }`}
            >
              <EyeOff className="w-3.5 h-3.5" />
              {showHiddenRows && showHiddenCols ? 'Showing hidden' : 'Hidden rows/cols off'}
            </button>
          )}
        </div>

        {/* CSV encoding & delimiter controls (only for CSV files) */}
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

      {/* Main Content Area: Virtualized Table + Optional Cell Inspector */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        <SpreadsheetTable
          workbookId={workbook.id}
          sheet={activeSheet}
          viewMode={viewMode}
          formulaMode={formulaMode}
          headerRow={effectiveHeaderRow}
          searchQuery={searchQuery}
          showHiddenRows={showHiddenRows}
          showHiddenCols={showHiddenCols}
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

      {/* Bottom Sheet Tabs (Excel-style) */}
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
                setHeaderRowOverride(undefined);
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
                  ? `${s.name} (${s.visibility} in source file)`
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
