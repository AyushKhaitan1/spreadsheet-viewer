import { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { EyeOff } from 'lucide-react';
import { colIndexToLetter } from '../lib/colLetter.js';

const PAGE_SIZE = 500;
const ROW_NUM_WIDTH = 56;
const DEFAULT_COL_WIDTH = 148;

/** Computes comfortable initial column widths from column profile + header label. */
function computeColumnWidth(col, profile) {
  const headerLen = (profile?.headerText || '').length;
  if (profile?.highPrecisionCount > 0) return 205; // Fit 19-digit barcodes cleanly without truncation
  if (profile?.dominantKind === 'date') return 124;
  if (profile?.dominantKind === 'percent') return 96;
  if (profile?.dominantKind === 'number') return 118;
  if (headerLen > 16) return Math.min(240, headerLen * 8 + 32);
  if (col === 1) return 185; // Often item/name column
  return DEFAULT_COL_WIDTH;
}

export default function SpreadsheetTable({
  workbookId,
  sheet,
  viewMode,
  formulaMode,
  headerRow,
  searchQuery,
  showHiddenRows,
  showHiddenCols,
  selectedCell,
  onSelectCell,
}) {
  const scrollRef = useRef(null);
  const [rowsByPos, setRowsByPos] = useState(() => new Map());
  const [totalRows, setTotalRows] = useState(sheet.rowCount);
  const [headerDataRow, setHeaderDataRow] = useState(null);
  const [bannerRows, setBannerRows] = useState([]);
  const [loadingPages, setLoadingPages] = useState(false);

  const requestedPagesRef = useRef(new Set());
  const abortRef = useRef(null);

  const hiddenColsSet = useMemo(() => new Set(sheet.hiddenCols || []), [sheet.hiddenCols]);
  const blankRowsSet = useMemo(() => new Set(sheet.blankRowIndices || []), [sheet.blankRowIndices]);

  // Visible columns (preserve all columns when showHiddenCols is true)
  const visibleCols = useMemo(() => {
    const cols = [];
    for (let c = 0; c < sheet.colCount; c++) {
      if (!showHiddenCols && hiddenColsSet.has(c)) continue;
      cols.push({
        col: c,
        letter: colIndexToLetter(c),
        hidden: hiddenColsSet.has(c),
        profile: sheet.columnProfiles?.[c],
        width: computeColumnWidth(c, sheet.columnProfiles?.[c]),
      });
    }
    return cols;
  }, [sheet.colCount, sheet.columnProfiles, hiddenColsSet, showHiddenCols]);

  const totalWidth = useMemo(
    () => ROW_NUM_WIDTH + visibleCols.reduce((sum, c) => sum + c.width, 0),
    [visibleCols],
  );

  // Build merge lookup: cell "r:c" -> mergeInfo
  const mergeMap = useMemo(() => {
    const map = new Map();
    for (const m of sheet.merges || []) {
      for (let r = m.startRow; r <= m.endRow; r++) {
        for (let c = m.startCol; c <= m.endCol; c++) {
          map.set(`${r}:${c}`, {
            ...m,
            isAnchor: r === m.startRow && c === m.startCol,
          });
        }
      }
    }
    return map;
  }, [sheet.merges]);

  // Reset cache when sheet/search/filters change
  useEffect(() => {
    if (abortRef.current) abortRef.current.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setRowsByPos(new Map());
    requestedPagesRef.current = new Set();

    // Fetch banner + header rows once for Table mode
    if (viewMode === 'table' && headerRow !== null && !searchQuery) {
      const topLimit = Math.min(sheet.rowCount, headerRow + 1);
      if (topLimit > 0) {
        fetch(
          `/api/workbooks/${workbookId}/sheets/${sheet.index}/rows?offset=0&limit=${topLimit}&includeHidden=true`,
          { signal: controller.signal },
        )
          .then((r) => r.json())
          .then((data) => {
            const topRows = data.rows || [];
            setHeaderDataRow(topRows.find((r) => r.rowIndex === headerRow) || null);
            setBannerRows(topRows.filter((r) => r.rowIndex < headerRow && !r.isEmpty));
          })
          .catch(() => {});
      }
    } else if (viewMode === 'table' && headerRow !== null && searchQuery) {
      fetch(
        `/api/workbooks/${workbookId}/sheets/${sheet.index}/rows?offset=${headerRow}&limit=1&includeHidden=true`,
        { signal: controller.signal },
      )
        .then((r) => r.json())
        .then((data) => setHeaderDataRow(data.rows?.[0] || null))
        .catch(() => {});
      setBannerRows([]);
    } else {
      setHeaderDataRow(null);
      setBannerRows([]);
    }

    // Load first page immediately
    const initialOffset = !searchQuery && viewMode === 'table' && headerRow !== null ? headerRow + 1 : 0;
    const params = new URLSearchParams({
      offset: String(initialOffset),
      limit: String(PAGE_SIZE),
      includeHidden: String(showHiddenRows),
    });
    if (searchQuery) {
      params.set('search', searchQuery);
    }

    setLoadingPages(true);
    requestedPagesRef.current.add(0);

    fetch(`/api/workbooks/${workbookId}/sheets/${sheet.index}/rows?${params}`, {
      signal: controller.signal,
    })
      .then((r) => r.json())
      .then((data) => {
        const nextTotal =
          !searchQuery && viewMode === 'table' && headerRow !== null
            ? Math.max(0, data.totalRows - (headerRow + 1))
            : data.totalRows;
        setTotalRows(nextTotal);
        setRowsByPos(() => {
          const map = new Map();
          (data.rows || []).forEach((row, idx) => {
            // Skip duplicate header row when searching
            map.set(idx, row);
          });
          return map;
        });
      })
      .catch(() => {})
      .finally(() => {
        if (!controller.signal.aborted) setLoadingPages(false);
      });

    return () => controller.abort();
  }, [workbookId, sheet.index, sheet.rowCount, viewMode, headerRow, searchQuery, showHiddenRows]);

  // Fetch additional pages as the user scrolls through a huge sheet
  const fetchPage = useCallback(
    (pageIndex) => {
      if (requestedPagesRef.current.has(pageIndex)) return;
      requestedPagesRef.current.add(pageIndex);

      const baseOffset =
        !searchQuery && viewMode === 'table' && headerRow !== null ? headerRow + 1 : 0;
      const offset = baseOffset + pageIndex * PAGE_SIZE;

      const params = new URLSearchParams({
        offset: String(offset),
        limit: String(PAGE_SIZE),
        includeHidden: String(showHiddenRows),
      });
      if (searchQuery) params.set('search', searchQuery);

      fetch(`/api/workbooks/${workbookId}/sheets/${sheet.index}/rows?${params}`, {
        signal: abortRef.current?.signal,
      })
        .then((r) => r.json())
        .then((data) => {
          setRowsByPos((prev) => {
            const next = new Map(prev);
            const startPos = pageIndex * PAGE_SIZE;
            (data.rows || []).forEach((row, idx) => {
              next.set(startPos + idx, row);
            });
            return next;
          });
        })
        .catch(() => {
          requestedPagesRef.current.delete(pageIndex);
        });
    },
    [workbookId, sheet.index, viewMode, headerRow, searchQuery, showHiddenRows],
  );

  // Virtualizer for rows (keeps DOM tiny even at 100,000+ rows!)
  const rowVirtualizer = useVirtualizer({
    count: totalRows,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 34,
    overscan: 20,
    measureElement: (el) => el.getBoundingClientRect().height,
  });

  const virtualItems = rowVirtualizer.getVirtualItems();

  // Trigger page fetches for whatever rows are currently near the viewport
  useEffect(() => {
    if (virtualItems.length === 0) return;
    const firstPage = Math.floor(virtualItems[0].index / PAGE_SIZE);
    const lastPage = Math.floor(virtualItems[virtualItems.length - 1].index / PAGE_SIZE);
    for (let p = firstPage; p <= lastPage; p++) {
      fetchPage(p);
    }
  }, [virtualItems, fetchPage]);

  // Empty-state search result
  const noResults = !loadingPages && totalRows === 0;

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden bg-white">
      {/* Banner / title rows above auto-detected header (in Table mode) */}
      {viewMode === 'table' && bannerRows.length > 0 && (
        <div className="border-b border-slate-200 bg-slate-50/80 px-4 py-2 space-y-0.5 shrink-0">
          {bannerRows.map((br) => {
            const texts = Object.values(br.cells || {})
              .map((c) => c.d)
              .filter(Boolean);
            if (texts.length === 0) return null;
            return (
              <div key={br.rowIndex} className="flex items-baseline gap-2.5 text-xs">
                <span className="font-mono text-[10px] text-slate-400 w-7 shrink-0">
                  R{br.rowIndex + 1}
                </span>
                <span
                  className={
                    br.rowIndex === bannerRows[0].rowIndex
                      ? 'font-semibold text-slate-800 text-sm'
                      : 'text-slate-500'
                  }
                >
                  {texts.join(' · ')}
                </span>
              </div>
            );
          })}
        </div>
      )}

      {/* Main scrollable virtualized viewport */}
      <div ref={scrollRef} className="flex-1 overflow-auto sheet-scroll relative">
        <div style={{ width: totalWidth, minWidth: '100%' }}>
          {/* Sticky Column Header */}
          <div className="sticky top-0 z-20 flex bg-slate-100 border-b border-slate-300 shadow-[0_1px_0_rgba(15,23,42,0.04)]">
            <div
              style={{ width: ROW_NUM_WIDTH }}
              className="shrink-0 sticky left-0 z-30 bg-slate-100 border-r border-slate-300 px-2 py-1.5 text-[10px] font-mono text-slate-400 flex items-center justify-center"
            >
              #
            </div>
            {visibleCols.map((colInfo) => {
              const hCell =
                viewMode === 'table' && headerDataRow
                  ? headerDataRow.cells?.[colInfo.col]
                  : null;
              const isNum =
                viewMode === 'table' &&
                (colInfo.profile?.dominantKind === 'number' ||
                  colInfo.profile?.dominantKind === 'percent');

              return (
                <div
                  key={colInfo.col}
                  style={{ width: colInfo.width }}
                  className={`shrink-0 border-r border-slate-200 px-2.5 py-1.5 select-none ${
                    colInfo.hidden ? 'bg-amber-50/70' : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-mono text-[10px] text-slate-400">
                      {colInfo.letter}
                    </span>
                    {colInfo.hidden && (
                      <span className="inline-flex items-center gap-0.5 text-[9px] uppercase tracking-wider text-amber-700 font-semibold">
                        <EyeOff className="w-2.5 h-2.5" />
                        hidden
                      </span>
                    )}
                  </div>
                  {viewMode === 'table' && headerRow !== null && (
                    <div
                      className={`text-xs font-semibold text-slate-800 truncate mt-0.5 ${
                        isNum ? 'text-right' : 'text-left'
                      }`}
                      title={hCell?.d || ''}
                    >
                      {hCell?.d || (
                        <span className="text-slate-400 font-normal italic">(blank)</span>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Empty search state */}
          {noResults && (
            <div className="py-16 text-center text-sm text-slate-500">
              {searchQuery
                ? `No rows match "${searchQuery}".`
                : 'This sheet has no rows.'}
            </div>
          )}

          {/* Virtualized rows container */}
          {!noResults && (
            <div style={{ height: rowVirtualizer.getTotalSize(), position: 'relative' }}>
              {virtualItems.map((vRow) => {
                const rowData = rowsByPos.get(vRow.index);
                const actualRowIdx = rowData?.rowIndex;
                const isBlankInside =
                  actualRowIdx !== undefined && rowData?.isEmpty && blankRowsSet.has(actualRowIdx);
                const isHiddenRow = rowData?.hidden;
                const isHeaderHighlight =
                  viewMode === 'grid' && headerRow !== null && actualRowIdx === headerRow;

                return (
                  <div
                    key={vRow.key}
                    data-index={vRow.index}
                    ref={rowVirtualizer.measureElement}
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      width: '100%',
                      transform: `translateY(${vRow.start}px)`,
                    }}
                    className={`flex border-b border-slate-100 ${
                      isHiddenRow
                        ? 'bg-amber-50/40'
                        : isHeaderHighlight
                          ? 'bg-slate-50 font-semibold'
                          : isBlankInside
                            ? 'bg-slate-50/70'
                            : 'bg-white hover:bg-slate-50/70'
                    }`}
                  >
                    {/* Sticky Row Number */}
                    <div
                      style={{ width: ROW_NUM_WIDTH }}
                      className={`shrink-0 sticky left-0 z-10 border-r border-slate-200 px-1.5 py-1.5 font-mono text-[11px] flex items-center justify-end gap-1 select-none ${
                        isHiddenRow
                          ? 'bg-amber-50 text-amber-700'
                          : isBlankInside
                            ? 'bg-slate-100/80 text-slate-400'
                            : 'bg-slate-50 text-slate-400'
                      }`}
                      title={
                        isHiddenRow
                          ? `Row ${actualRowIdx + 1} (hidden in source file)`
                          : isBlankInside
                            ? `Blank row ${actualRowIdx + 1} (preserved)`
                            : `Row ${actualRowIdx !== undefined ? actualRowIdx + 1 : vRow.index + 1}`
                      }
                    >
                      {isHiddenRow && <EyeOff className="w-2.5 h-2.5 shrink-0" />}
                      <span>{actualRowIdx !== undefined ? actualRowIdx + 1 : '…'}</span>
                    </div>

                    {/* Blank row indicator (never silently dropped!) */}
                    {isBlankInside ? (
                      <div className="flex-1 px-3 py-1.5 text-[11px] text-slate-400 italic border-r border-slate-100">
                        Blank row preserved (row {actualRowIdx + 1})
                      </div>
                    ) : (
                      visibleCols.map((colInfo) => {
                        const cell = rowData?.cells?.[colInfo.col];
                        const merge =
                          actualRowIdx !== undefined
                            ? mergeMap.get(`${actualRowIdx}:${colInfo.col}`)
                            : null;
                        const isSelected =
                          selectedCell &&
                          cell &&
                          selectedCell.ref === cell.ref;

                        const flags = cell?.fl || [];
                        const isError = cell?.k === 'error';
                        const isFormula = Boolean(cell?.f);
                        const hasComment = Boolean(cell?.cm);
                        const isMixed = flags.includes('mixed-type');
                        const isCodeOrId =
                          flags.includes('leading-zero') || flags.includes('high-precision');
                        const isRightAligned =
                          !isCodeOrId &&
                          (cell?.k === 'number' || flags.includes('percent-formatted'));

                        let textToShow = '';
                        if (cell) {
                          if (formulaMode === 'formulas' && cell.f) textToShow = cell.f;
                          else textToShow = cell.d;
                        }

                        return (
                          <div
                            key={colInfo.col}
                            style={{ width: colInfo.width }}
                            onClick={() => {
                              if (!rowData || actualRowIdx === undefined) return;
                              onSelectCell(
                                cell || {
                                  r: actualRowIdx,
                                  c: colInfo.col,
                                  ref: `${colInfo.letter}${actualRowIdx + 1}`,
                                  raw: '',
                                  d: '',
                                  k: 'empty',
                                },
                                merge?.ref || null,
                                headerDataRow?.cells?.[colInfo.col]?.d || null,
                              );
                            }}
                            className={`shrink-0 relative border-r border-slate-100 px-2.5 py-1.5 text-[12.5px] leading-snug cursor-pointer transition-colors ${
                              isSelected
                                ? 'ring-2 ring-inset ring-blue-500 bg-blue-50/40 z-10'
                                : colInfo.hidden
                                  ? 'bg-amber-50/30'
                                  : isMixed
                                    ? 'bg-amber-50/50'
                                    : ''
                            } ${
                              isRightAligned ? 'text-right' : 'text-left'
                            } ${
                              isCodeOrId || isRightAligned || (formulaMode === 'formulas' && isFormula)
                                ? 'font-mono text-[12px]'
                                : ''
                            }`}
                          >
                            {/* Formula indicator dot */}
                            {isFormula && (
                              <span
                                className="absolute top-0 left-0 w-0 h-0 border-t-[6px] border-t-violet-500 border-r-[6px] border-r-transparent"
                                title={`Formula: ${cell.f}`}
                              />
                            )}
                            {/* Comment indicator corner */}
                            {hasComment && (
                              <span
                                className="absolute top-0 right-0 w-0 h-0 border-t-[6px] border-t-amber-500 border-l-[6px] border-l-transparent"
                                title={`Comment: ${cell.cm}`}
                              />
                            )}

                            {!rowData ? (
                              <span className="inline-block h-3 w-16 rounded bg-slate-100 animate-pulse" />
                            ) : isError ? (
                              <span className="inline-block px-1.5 py-0.2 rounded bg-red-50 border border-red-200 text-red-700 font-mono text-[11px] font-medium">
                                {textToShow}
                              </span>
                            ) : cell?.hl ? (
                              <span className="text-blue-600 underline decoration-blue-300 break-words whitespace-pre-wrap">
                                {textToShow || cell.hl}
                              </span>
                            ) : cell?.d === '' && merge && !merge.isAnchor ? (
                              <span className="text-[10px] font-mono text-slate-300">
                                ↳ {merge.ref}
                              </span>
                            ) : (
                              <span
                                className={`whitespace-pre-wrap break-words ${
                                  formulaMode === 'formulas' && isFormula
                                    ? 'text-violet-700 font-medium'
                                    : isMixed
                                      ? 'text-amber-800 font-medium'
                                      : 'text-slate-800'
                                }`}
                              >
                                {textToShow}
                              </span>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Subtle footer status */}
      <div className="shrink-0 border-t border-slate-200 bg-slate-50 px-4 py-1 flex items-center justify-between text-[11px] text-slate-500">
        <span>
          {loadingPages
            ? 'Loading rows...'
            : `${totalRows.toLocaleString()} rows shown${
                searchQuery ? ` matching "${searchQuery}"` : ''
              } · ${visibleCols.length} of ${sheet.colCount} cols`}
        </span>
        <span className="hidden sm:inline text-slate-400">
          Click any cell to inspect its raw value &amp; formula
        </span>
      </div>
    </div>
  );
}
