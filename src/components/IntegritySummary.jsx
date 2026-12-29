import { X } from 'lucide-react';

function StatChip({ label, value, tone = 'slate' }) {
  const styles = {
    slate: 'bg-slate-100 text-slate-700 border-slate-200',
    amber: 'bg-amber-50 text-amber-800 border-amber-200',
    red: 'bg-red-50 text-red-700 border-red-200',
    blue: 'bg-blue-50 text-blue-700 border-blue-200',
    violet: 'bg-violet-50 text-violet-700 border-violet-200',
    emerald: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  };
  return (
    <div className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs ${styles[tone]}`}>
      <span className="font-mono font-semibold">{value.toLocaleString()}</span>
      <span className="opacity-85">{label}</span>
    </div>
  );
}

export default function IntegritySummary({ sheet, workbook, onClose }) {
  const s = sheet.stats;
  const items = [
    { label: 'non-empty cells', value: s.nonEmptyCells, tone: 'emerald', always: true },
    { label: 'leading-zero IDs', value: s.leadingZeroCells, tone: 'blue' },
    { label: 'high-precision IDs (>15 digits)', value: s.highPrecisionCells, tone: 'blue' },
    { label: 'formulas preserved', value: s.formulaCells, tone: 'violet' },
    { label: 'formula errors', value: s.errorCells, tone: 'red' },
    { label: 'mixed-type cells', value: s.mixedTypeCells, tone: 'amber' },
    { label: 'dates formatted', value: s.dateCells, tone: 'slate' },
    { label: 'zero values', value: s.zeroCells, tone: 'slate' },
    { label: 'multi-line cells', value: s.multilineCells, tone: 'slate' },
    { label: 'Unicode cells', value: s.unicodeCells, tone: 'slate' },
    { label: 'leading/trailing spaces', value: s.whitespaceCells, tone: 'amber' },
    { label: 'blank rows inside data', value: s.blankRowsInside, tone: 'amber' },
    { label: 'merged regions', value: s.mergedRegionCount, tone: 'slate' },
    { label: 'comments/notes', value: s.commentCells, tone: 'amber' },
    { label: 'hyperlinks', value: s.hyperlinkCells, tone: 'blue' },
    { label: 'hidden rows', value: s.hiddenRowCount, tone: 'amber' },
    { label: 'hidden cols', value: s.hiddenColCount, tone: 'amber' },
    { label: 'ragged rows', value: s.raggedRowCount, tone: 'amber' },
  ].filter((item) => item.always || item.value > 0);

  return (
    <div className="border-b border-slate-200 bg-white px-4 py-3">
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
            <span className="font-semibold text-slate-800">
              Data preserved on &ldquo;{sheet.name}&rdquo;:
            </span>
            <span>
              {s.totalRows.toLocaleString()} rows × {s.totalCols.toLocaleString()} cols
            </span>
            <span className="text-slate-300">•</span>
            <span>Parsed in {workbook.parseTimeMs} ms</span>
            {workbook.fileType === 'xlsx' && (
              <>
                <span className="text-slate-300">•</span>
                <span>{workbook.dateSystem} date system</span>
              </>
            )}
            {workbook.csvMeta && (
              <>
                <span className="text-slate-300">•</span>
                <span className="font-mono">{workbook.csvMeta.encoding}</span>
                {workbook.csvMeta.hasBom && <span>(BOM)</span>}
                <span className="text-slate-300">•</span>
                <span>{workbook.csvMeta.delimiterLabel}</span>
              </>
            )}
          </div>

          <div className="flex flex-wrap gap-1.5">
            {items.map((item) => (
              <StatChip key={item.label} label={item.label} value={item.value} tone={item.tone} />
            ))}
          </div>

          {workbook.warnings?.length > 0 && (
            <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-2.5 py-1.5">
              {workbook.warnings.join(' ')}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
          aria-label="Close data summary"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
