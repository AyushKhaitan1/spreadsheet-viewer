import { useRef, useState } from 'react';
import { FileSpreadsheet, Upload, AlertCircle, ShieldCheck } from 'lucide-react';

export default function UploadView({ onUploadFile, onLoadSample, loading, error }) {
  const inputRef = useRef(null);
  const [dragging, setDragging] = useState(false);

  const handleFiles = (files) => {
    const file = files?.[0];
    if (file) onUploadFile(file);
  };

  return (
    <div className="min-h-screen flex flex-col items-center justify-center px-4 py-12 bg-slate-50">
      <div className="w-full max-w-xl">
        {/* Brand */}
        <div className="flex items-center justify-center gap-2.5 mb-8">
          <div className="w-9 h-9 rounded-lg bg-slate-900 text-white flex items-center justify-center shadow-sm">
            <FileSpreadsheet className="w-5 h-5" />
          </div>
          <span className="text-xl font-semibold tracking-tight text-slate-900">
            Harbor Spreadsheet Viewer
          </span>
        </div>

        {/* Upload Dropzone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            handleFiles(e.dataTransfer.files);
          }}
          className={`rounded-2xl border-2 border-dashed bg-white p-10 text-center transition-colors shadow-sm ${
            dragging
              ? 'border-blue-500 bg-blue-50/40'
              : 'border-slate-200 hover:border-slate-300'
          }`}
        >
          <input
            ref={inputRef}
            type="file"
            accept=".xlsx,.csv,.tsv,.txt"
            className="hidden"
            onChange={(e) => {
              handleFiles(e.target.files);
              e.target.value = '';
            }}
          />

          <div className="mx-auto w-12 h-12 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center mb-4">
            <Upload className="w-6 h-6" />
          </div>

          <h1 className="text-lg font-semibold text-slate-900 mb-1.5">
            Upload a spreadsheet to inspect it
          </h1>
          <p className="text-sm text-slate-500 mb-6">
            Supports <span className="font-mono text-slate-700">.xlsx</span> and{' '}
            <span className="font-mono text-slate-700">.csv</span> files — including large, messy sheets.
          </p>

          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              disabled={loading}
              onClick={() => inputRef.current?.click()}
              className="px-5 py-2.5 rounded-lg bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 disabled:opacity-60 transition cursor-pointer"
            >
              {loading ? 'Parsing file...' : 'Choose file'}
            </button>

            <button
              type="button"
              disabled={loading}
              onClick={onLoadSample}
              className="px-4 py-2.5 rounded-lg border border-slate-200 bg-white text-slate-700 text-sm font-medium hover:bg-slate-50 disabled:opacity-60 transition cursor-pointer"
            >
              Load sample.xlsx
            </button>
          </div>

          {error && (
            <div className="mt-5 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-left text-xs text-red-700">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}
        </div>

        {/* Concise Guarantee */}
        <div className="mt-6 flex items-center justify-center gap-2 text-xs text-slate-500">
          <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>
            Preserves every sheet, leading zero, 19-digit ID, formula, error, date, Unicode text &amp; blank row.
          </span>
        </div>
      </div>
    </div>
  );
}
