import { X, ExternalLink, MessageSquare } from 'lucide-react';

const FLAG_LABELS = {
  'leading-zero': { text: 'Leading zeros preserved', cls: 'bg-blue-50 text-blue-700 border-blue-200' },
  'high-precision': { text: '16+ digit value kept exact', cls: 'bg-blue-50 text-blue-700 border-blue-200' },
  formula: { text: 'Formula preserved', cls: 'bg-violet-50 text-violet-700 border-violet-200' },
  error: { text: 'Formula error kept', cls: 'bg-red-50 text-red-700 border-red-200' },
  multiline: { text: 'Multi-line text', cls: 'bg-slate-100 text-slate-700 border-slate-200' },
  unicode: { text: 'Non-ASCII / Unicode', cls: 'bg-slate-100 text-slate-700 border-slate-200' },
  whitespace: { text: 'Leading/trailing spaces kept', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  'date-formatted': { text: 'Formatted date serial', cls: 'bg-slate-100 text-slate-700 border-slate-200' },
  'percent-formatted': { text: 'Percentage format', cls: 'bg-slate-100 text-slate-700 border-slate-200' },
  zero: { text: 'Zero (not empty)', cls: 'bg-slate-100 text-slate-700 border-slate-200' },
  comment: { text: 'Has comment', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  hyperlink: { text: 'Has hyperlink', cls: 'bg-blue-50 text-blue-700 border-blue-200' },
  'mixed-type': { text: 'Text in numeric column', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
};

export default function CellInspector({ cell, mergeRef, headerName, onClose }) {
  if (!cell) return null;

  const flags = cell.fl || [];

  return (
    <aside className="w-80 shrink-0 border-l border-slate-200 bg-white flex flex-col overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200">
        <div>
          <div className="flex items-center gap-2">
            <span className="font-mono text-sm font-semibold text-slate-900">{cell.ref}</span>
            <span className="text-[11px] uppercase tracking-wide px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-medium">
              {cell.k}
            </span>
          </div>
          {headerName && (
            <p className="text-xs text-slate-500 mt-0.5 truncate max-w-[210px]">{headerName}</p>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
          aria-label="Close inspector"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4 text-sm">
        {/* Display value */}
        <div>
          <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400 mb-1">
            Display value
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900 whitespace-pre-wrap break-all">
            {cell.d !== '' ? cell.d : <span className="text-slate-400 italic">(empty)</span>}
          </div>
        </div>

        {/* Raw value if different */}
        <div>
          <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400 mb-1">
            Raw stored value
          </div>
          <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-700 whitespace-pre-wrap break-all">
            {cell.raw !== '' ? cell.raw : <span className="text-slate-400 italic">(empty)</span>}
          </div>
        </div>

        {/* Formula */}
        {cell.f && (
          <div>
            <div className="text-[11px] font-medium uppercase tracking-wider text-violet-500 mb-1">
              Formula
            </div>
            <div className="rounded-lg border border-violet-200 bg-violet-50 px-3 py-2 font-mono text-xs text-violet-900 break-all">
              {cell.f}
            </div>
          </div>
        )}

        {/* Number format */}
        {cell.nf && (
          <div>
            <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400 mb-1">
              Number format
            </div>
            <div className="font-mono text-xs text-slate-700">{cell.nf}</div>
          </div>
        )}

        {/* Merged range */}
        {mergeRef && (
          <div>
            <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400 mb-1">
              Merged region
            </div>
            <div className="font-mono text-xs text-slate-700">{mergeRef}</div>
          </div>
        )}

        {/* Hyperlink */}
        {cell.hl && (
          <div>
            <div className="text-[11px] font-medium uppercase tracking-wider text-blue-500 mb-1">
              Hyperlink
            </div>
            <a
              href={cell.hl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 text-xs text-blue-600 hover:underline break-all"
            >
              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
              {cell.hl}
            </a>
          </div>
        )}

        {/* Comment */}
        {cell.cm && (
          <div>
            <div className="text-[11px] font-medium uppercase tracking-wider text-amber-600 mb-1 flex items-center gap-1">
              <MessageSquare className="w-3 h-3" />
              Comment {cell.cma ? `(${cell.cma})` : ''}
            </div>
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 whitespace-pre-wrap">
              {cell.cm}
            </div>
          </div>
        )}

        {/* Protection badges */}
        {flags.length > 0 && (
          <div>
            <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400 mb-1.5">
              Preserved attributes
            </div>
            <div className="flex flex-wrap gap-1.5">
              {flags.map((flag) => {
                const info = FLAG_LABELS[flag];
                if (!info) return null;
                return (
                  <span
                    key={flag}
                    className={`px-2 py-0.5 rounded border text-[11px] font-medium ${info.cls}`}
                  >
                    {info.text}
                  </span>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
