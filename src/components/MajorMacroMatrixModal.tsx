import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronRight, Compass, RefreshCw } from 'lucide-react';
import { Language } from '../types/calendar';
import {
  DEFAULT_MACRO_INDICATORS,
  MACRO_MATRIX_SPANS,
  MacroIndicator,
  MacroMatrixSpan,
  MajorMacroGroup,
  MajorMacroMatrixDataset,
  MajorMacroRow,
  buildMajorMacroMatrixForSpan,
  buildMatrixAnalysisBundle,
  evaluateMajorMacroRow,
  fetchLiveMajorMacroMatrix,
  loadCachedMajorMacroMatrix,
} from '../utils/financeService';
import {
  MACRO_BASELINE_2016_2026,
  MACRO_BASELINE_VERSION,
} from '../data/macroOfflineArchive';
import {
  MacroIndicatorRecord,
  loadAllMacroIndicatorsIdb,
  seedMacroBaselineIdb,
} from '../utils/offlineDb';
import { isChineseLocale, isRtlLanguage } from '../utils/i18n';
import { BACK_PRIORITY, useSystemBackLayer } from '../utils/systemBack';
import { CircleCloseButton } from './IosNavChrome';
import { MacroAnalysisModal } from './MacroAnalysisModal';
import { HouseholdLoansModal } from './HouseholdLoansModal';
import { MacroComparisonModal, MacroComparisonMode } from './MacroComparisonModal';
import { MacroPanoramaCurtain } from './MacroPanoramaCurtain';

interface MajorMacroMatrixModalProps {
  open: boolean;
  language: Language;
  onClose: () => void;
  liveIndicators?: MacroIndicator[];
  onRefreshMacro?: () => void;
  embedded?: boolean;
}

const LIGHT_HEATMAP_BINS = [
  { bg: '#2B7BC4', text: '#FFFFFF' }, // 0: weakest
  { bg: '#4E97D8', text: '#FFFFFF' }, // 1
  { bg: '#7FB9EA', text: '#0F172A' }, // 2
  { bg: '#AED5F2', text: '#0F172A' }, // 3
  { bg: '#DCEBF6', text: '#1E293B' }, // 4
  { bg: '#F4ECE2', text: '#1E293B' }, // 5
  { bg: '#F6CAC6', text: '#1E293B' }, // 6
  { bg: '#EE9997', text: '#1E293B' }, // 7
  { bg: '#E3696B', text: '#FFFFFF' }, // 8
  { bg: '#D5484E', text: '#FFFFFF' }, // 9: strongest
];

const DARK_HEATMAP_BINS = [
  { bg: '#1E40AF', text: '#F8FAFC' }, // 0: weakest
  { bg: '#2563EB', text: '#FFFFFF' }, // 1
  { bg: '#1D4ED8', text: '#E2E8F0' }, // 2
  { bg: '#1E3A5F', text: '#E2E8F0' }, // 3
  { bg: '#1E293B', text: '#E2E8F0' }, // 4
  { bg: '#282321', text: '#E2E8F0' }, // 5
  { bg: '#5A2125', text: '#F8FAFC' }, // 6
  { bg: '#882228', text: '#F8FAFC' }, // 7
  { bg: '#B91C1C', text: '#FFFFFF' }, // 8
  { bg: '#DC2626', text: '#FFFFFF' }, // 9: strongest
];

function useReactiveDarkTheme(): boolean {
  const detect = () => {
    if (typeof document === 'undefined') return false;
    const root = document.documentElement;
    return root.classList.contains('dark') || root.classList.contains('amoled-mode');
  };

  const [isDark, setIsDark] = useState<boolean>(detect);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const update = () => setIsDark(detect());
    update();

    const observer = new MutationObserver(update);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class'],
    });

    return () => {
      observer.disconnect();
    };
  }, []);

  return isDark;
}

function computeRowBinIndices(row: MajorMacroRow): (number | null)[] {
  const vals = row.values;
  const finiteVals = vals.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  if (finiteVals.length === 0) return vals.map(() => null);
  const mean = finiteVals.reduce((s, v) => s + v, 0) / finiteVals.length;
  const variance = finiteVals.reduce((s, v) => s + (v - mean) * (v - mean), 0) / finiteVals.length;
  const std = Math.sqrt(variance);
  const maxAbsDev = Math.max(...finiteVals.map((v) => Math.abs(v - mean)), std * 1.4, 0.05);
  const scale = Math.max(std * 1.75, maxAbsDev * 0.92, 0.05);

  return vals.map((val) => {
    if (val === null || !Number.isFinite(val)) return null;
    let z = (val - mean) / scale;
    if (row.invertColor) z = -z;
    const clamped = Math.max(-1, Math.min(1, z));
    const idx = Math.round(((clamped + 1) / 2) * (LIGHT_HEATMAP_BINS.length - 1));
    return Math.max(0, Math.min(LIGHT_HEATMAP_BINS.length - 1, idx));
  });
}

function formatMatrixCell(val: number | null | undefined, row: MajorMacroRow): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '';
  const sign = row.signed && val > 0 ? '+' : '';
  return `${sign}${val.toFixed(row.decimals)}`;
}

export const MajorMacroMatrixModal: React.FC<MajorMacroMatrixModalProps> = ({
  open,
  language,
  onClose,
  liveIndicators,
  onRefreshMacro,
  embedded = false,
}) => {
  const isRtl = isRtlLanguage(language);
  const isZh = isChineseLocale(language);
  const isDark = useReactiveDarkTheme();
  const palette = isDark ? DARK_HEATMAP_BINS : LIGHT_HEATMAP_BINS;

  const [liveTrailingDataset, setLiveTrailingDataset] = useState<MajorMacroMatrixDataset>(() =>
    loadCachedMajorMacroMatrix()
  );
  const [matrixSpan, setMatrixSpan] = useState<MacroMatrixSpan>('trailing13m');
  const [idbRecords, setIdbRecords] = useState<Record<string, MacroIndicatorRecord>>({});
  const [isSyncing, setIsSyncing] = useState(false);
  const [selectedRowId, setSelectedRowId] = useState<string | null>(null);
  const [selectedColIdx, setSelectedColIdx] = useState<number | null>(null);
  const [detailRowId, setDetailRowId] = useState<string | null>(null);
  const [matrixHouseholdOpen, setMatrixHouseholdOpen] = useState(false);
  const [matrixSubLoanIndicator, setMatrixSubLoanIndicator] = useState<MacroIndicator | null>(null);
  const [matrixComparisonMode, setMatrixComparisonMode] = useState<MacroComparisonMode | null>(null);
  const [panoramaOpen, setPanoramaOpen] = useState(false);
  const hasAutoShownPanoramaRef = useRef(false);
  const lastTapRef = useRef<{ rowId: string; ts: number }>({ rowId: '', ts: 0 });
  const tableScrollRef = useRef<HTMLDivElement | null>(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const dataset = useMemo<MajorMacroMatrixDataset>(
    () => buildMajorMacroMatrixForSpan(matrixSpan, idbRecords, liveTrailingDataset),
    [matrixSpan, idbRecords, liveTrailingDataset]
  );

  const hydrateFromIdb = useCallback(async () => {
    try {
      await seedMacroBaselineIdb(
        MACRO_BASELINE_VERSION,
        MACRO_BASELINE_2016_2026.series
      );
      const records = await loadAllMacroIndicatorsIdb();
      if (isMountedRef.current && records && Object.keys(records).length > 0) {
        setIdbRecords(records);
      }
    } catch {}
  }, []);

  const syncMatrix = useCallback(
    async (forceRefresh: boolean = false) => {
      if (isMountedRef.current) setIsSyncing(true);
      try {
        const updated = await fetchLiveMajorMacroMatrix(forceRefresh);
        if (isMountedRef.current) setLiveTrailingDataset(updated);
        const records = await loadAllMacroIndicatorsIdb();
        if (isMountedRef.current && records && Object.keys(records).length > 0) {
          setIdbRecords(records);
        }
      } catch {
      } finally {
        if (isMountedRef.current) setIsSyncing(false);
      }
    },
    []
  );

  const handleOpenPanorama = useCallback(() => {
    hasAutoShownPanoramaRef.current = true;
    setPanoramaOpen(true);
  }, []);

  const handleClosePanorama = useCallback(() => {
    hasAutoShownPanoramaRef.current = true;
    setPanoramaOpen(false);
  }, []);

  const handleRefreshPanorama = useCallback(() => {
    void syncMatrix(true);
    onRefreshMacro?.();
  }, [syncMatrix, onRefreshMacro]);

  useEffect(() => {
    if (!open) {
      setDetailRowId(null);
      setSelectedColIdx(null);
      setMatrixHouseholdOpen(false);
      setMatrixSubLoanIndicator(null);
      setMatrixComparisonMode(null);
      setPanoramaOpen(false);
      hasAutoShownPanoramaRef.current = false;
      return;
    }
    setLiveTrailingDataset(loadCachedMajorMacroMatrix());
    void hydrateFromIdb();
    void syncMatrix(true);

    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void syncMatrix(true);
      }
    }, 60_000);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void syncMatrix(true);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [open, hydrateFromIdb, syncMatrix]);

  useEffect(() => {
    const onAppSync = () => {
      setLiveTrailingDataset(loadCachedMajorMacroMatrix());
      void loadAllMacroIndicatorsIdb().then((records) => {
        if (isMountedRef.current && records && Object.keys(records).length > 0) {
          setIdbRecords(records);
        }
      });
    };
    window.addEventListener('app-live-sync', onAppSync);
    return () => window.removeEventListener('app-live-sync', onAppSync);
  }, []);

  const unregisterBackSync = useSystemBackLayer(
    !embedded &&
      open &&
      !detailRowId &&
      !matrixHouseholdOpen &&
      !matrixSubLoanIndicator &&
      !matrixComparisonMode &&
      !panoramaOpen,
    onClose,
    BACK_PRIORITY.NESTED_MODAL,
    'major-macro-matrix-modal'
  );

  const handleClose = useCallback(() => {
    unregisterBackSync();
    onClose();
  }, [unregisterBackSync, onClose]);

  const selectedContext = useMemo<{
    group: MajorMacroGroup;
    row: MajorMacroRow;
    evalData: ReturnType<typeof evaluateMajorMacroRow>;
  } | null>(() => {
    if (!selectedRowId) return null;
    for (const grp of dataset.groups) {
      const hit = grp.rows.find((r) => r.id === selectedRowId);
      if (hit) {
        return {
          group: grp,
          row: hit,
          evalData: evaluateMajorMacroRow(hit, grp, language),
        };
      }
    }
    return null;
  }, [selectedRowId, dataset.groups, language]);

  const analysisBundle = useMemo(() => {
    if (!detailRowId) return null;
    return buildMatrixAnalysisBundle(
      detailRowId,
      dataset,
      liveIndicators && liveIndicators.length > 0 ? liveIndicators : DEFAULT_MACRO_INDICATORS,
      language
    );
  }, [detailRowId, dataset, liveIndicators, language]);

  const hasInnerModalOpen = Boolean(
    analysisBundle ||
      matrixHouseholdOpen ||
      matrixSubLoanIndicator ||
      matrixComparisonMode ||
      panoramaOpen
  );

  // Dwell 3 seconds on "主要宏观经济指标" to unveil the macro panorama briefing (armed once per open)
  useEffect(() => {
    if (!open || hasInnerModalOpen || hasAutoShownPanoramaRef.current) return;
    let dwellTimer: number | null = null;
    const armTimer = () => {
      if (dwellTimer !== null) window.clearTimeout(dwellTimer);
      if (document.visibilityState !== 'visible' || !isMountedRef.current) return;
      dwellTimer = window.setTimeout(() => {
        if (
          isMountedRef.current &&
          !hasAutoShownPanoramaRef.current &&
          document.visibilityState === 'visible'
        ) {
          hasAutoShownPanoramaRef.current = true;
          setPanoramaOpen(true);
        }
      }, 3000);
    };
    armTimer();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        armTimer();
      } else if (dwellTimer !== null) {
        window.clearTimeout(dwellTimer);
        dwellTimer = null;
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      if (dwellTimer !== null) window.clearTimeout(dwellTimer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [open, hasInnerModalOpen]);

  // Default scroll horizontally to the rightmost latest month when opening or switching span
  useEffect(() => {
    if (!open) return;
    const raf = window.requestAnimationFrame(() => {
      const el = tableScrollRef.current;
      if (!el) return;
      el.scrollLeft = isRtl ? -el.scrollWidth : el.scrollWidth;
    });
    return () => window.cancelAnimationFrame(raf);
  }, [open, matrixSpan, isRtl, dataset.columns.length]);

  if (!open) return null;

  const highlightIdx = dataset.highlightColIndex;
  const titleText =
    language === 'zh-TW'
      ? '主要宏觀經濟指標'
      : isZh
      ? '主要宏观经济指标'
      : 'Major Macro Economic Indicators';

  const openDetailForRow = (rowId: string) => {
    setSelectedRowId(rowId);
    setDetailRowId(rowId);
  };

  const handleRowClick = (rowId: string, colIdx?: number) => {
    const now = Date.now();
    if (lastTapRef.current.rowId === rowId && now - lastTapRef.current.ts <= 340) {
      lastTapRef.current = { rowId: '', ts: 0 };
      openDetailForRow(rowId);
      return;
    }
    lastTapRef.current = { rowId, ts: now };
    if (typeof colIdx === 'number') {
      setSelectedRowId(rowId);
      setSelectedColIdx(colIdx);
      return;
    }
    setSelectedColIdx(null);
    setSelectedRowId((prev) => (prev === rowId ? null : rowId));
  };

  const matrixBody = (
    <div
      dir={isRtl ? 'rtl' : 'ltr'}
      role={embedded ? undefined : 'dialog'}
      aria-modal={embedded ? undefined : true}
      aria-label={titleText}
      className={
        embedded
          ? 'econ-modal-cq econ-matrix-embedded flex-1 h-full w-full min-h-0 flex flex-col overflow-hidden gap-1 [@media(min-height:820px)]:gap-1.5 landscape:gap-0.5 [@media(orientation:landscape)_and_(min-height:820px)]:gap-1'
          : 'econ-modal-cq my-auto landscape:my-0 w-full max-w-6xl 2xl:max-w-7xl landscape:max-w-[min(98vw,1380px)] h-[calc(100dvh-1.1rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] portrait:sm:h-[min(980px,calc(100dvh-1.5rem-env(safe-area-inset-top)-env(safe-area-inset-bottom)))] portrait:[@media(max-height:600px)]:h-[calc(100dvh-0.75rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] landscape:h-full landscape:max-h-[min(980px,100%)] flex flex-col overflow-hidden rounded-2xl bg-[#F2F2F7]/95 dark:bg-[#1C1C1E]/95 [.amoled-mode_&]:bg-black backdrop-blur-2xl backdrop-saturate-180 border border-black/[0.06] dark:border-white/[0.09] shadow-2xl p-2 portrait:sm:p-2.5 portrait:lg:p-3 portrait:[@media(max-height:600px)]:p-1.5 landscape:p-1.5 lg:landscape:p-2.5 gap-1 portrait:[@media(min-height:820px)]:gap-1.5 landscape:gap-0.5 [@media(orientation:landscape)_and_(min-height:820px)]:gap-1 animate-modal-sheet'
      }
    >
      {/* Top Compact Header Band */}
      <div className="shrink-0 min-h-[36px] portrait:sm:min-h-[38px] landscape:min-h-0 flex items-start landscape:items-center justify-between gap-1.5 sm:gap-2 pb-1 landscape:pb-0.5 border-b border-black/[0.06] dark:border-white/[0.09]">
        <div className="min-w-0 flex-1 space-y-0.5 [@media(orientation:portrait)_and_(max-height:680px)]:space-y-0 landscape:space-y-0">
          <div className="flex items-center gap-x-1.5 sm:gap-x-2 landscape:gap-x-1.5 min-w-0 overflow-hidden">
            <h2 className="econ-modal-title font-extrabold tracking-tight text-neutral-900 dark:text-neutral-50 leading-none shrink-0">
              {titleText}
            </h2>
            <select
              value={matrixSpan}
              onChange={(e) => {
                setMatrixSpan(e.target.value as MacroMatrixSpan);
                setSelectedColIdx(null);
              }}
              aria-label={isZh ? '切换统计年份视图' : 'Select Matrix Year'}
              className="text-base sm:text-xs landscape:text-[10.5px] font-semibold text-[var(--ios-accent)] bg-[var(--ios-accent-soft)] border border-[var(--ios-accent-ring)] rounded-lg px-2 py-0.5 landscape:px-1.5 landscape:py-0 shrink-0 cursor-pointer focus:outline-none focus:ring-1 focus:ring-[var(--ios-accent)]"
            >
              {MACRO_MATRIX_SPANS.map((opt) => (
                <option
                  key={opt.value}
                  value={opt.value}
                  className="bg-white dark:bg-[#1C1C1E] text-neutral-900 dark:text-neutral-100"
                >
                  {isZh ? opt.labelZh : opt.labelEn}
                </option>
              ))}
            </select>
            <span className="hidden sm:inline min-w-0 text-[10px] text-neutral-500 dark:text-neutral-400 truncate">
              {dataset.sourceLine}
              {dataset.syncedAt
                ? ` · ${isZh ? '已同步' : 'Synced'} ${dataset.syncedAt}`
                : ''}
            </span>
            <span className="hidden landscape:sm:inline shrink-0 text-[9.5px] lg:text-[10px] font-semibold text-neutral-600 dark:text-neutral-300 whitespace-nowrap leading-none">
              <span className="hidden lg:inline">
                {'· '}
                {matrixSpan === 'trailing13m'
                  ? '新高/新低=近一年(13个月)'
                  : `新高/新低=${matrixSpan}年全周期`}
              </span>
              <span className="lg:hidden">
                {'· '}
                {matrixSpan === 'trailing13m' ? '新高/新低=近1年' : `新高/新低=${matrixSpan}年`}
              </span>
            </span>
          </div>

          <div className="sm:hidden text-[9px] text-neutral-500 dark:text-neutral-400 leading-tight truncate">
            {dataset.sourceLine}
            {dataset.syncedAt
              ? ` · ${isZh ? '已同步' : 'Synced'} ${dataset.syncedAt}`
              : ''}
            <span className="hidden landscape:inline font-semibold text-neutral-600 dark:text-neutral-300">
              {' · '}
              {matrixSpan === 'trailing13m' ? '新高/新低=近1年' : `新高/新低=${matrixSpan}年`}
            </span>
          </div>

          <div className="text-[10px] portrait:sm:text-xs portrait:[@media(max-height:680px)]:text-[9.5px] portrait:[@media(max-height:680px)]:truncate landscape:text-[9px] lg:landscape:text-[10.5px] landscape:truncate font-semibold text-neutral-700 dark:text-neutral-200 leading-tight break-words">
            {dataset.headlineNote}
          </div>
        </div>

        <div className="flex items-center gap-1 landscape:gap-0.5 shrink-0">
          <button
            type="button"
            onClick={handleOpenPanorama}
            title={isZh ? '宏观经济全景研判' : 'Macro Panorama Briefing'}
            aria-label={isZh ? '宏观经济全景研判' : 'Macro Panorama Briefing'}
            className="w-8 h-8 portrait:[@media(max-height:600px)]:w-7 portrait:[@media(max-height:600px)]:h-7 landscape:w-7 landscape:h-7 rounded-full flex items-center justify-center text-[#007AFF] bg-[#007AFF]/[0.06] hover:bg-[#007AFF]/12 active:scale-[0.98] transition-all cursor-pointer"
          >
            <Compass className="w-3.5 h-3.5" strokeWidth={2} />
          </button>
          <button
            type="button"
            onClick={() => syncMatrix(true)}
            disabled={isSyncing}
            title={isZh ? '实时同步最新官方数据' : 'Sync Live Macro Data'}
            aria-label={isZh ? '实时同步最新官方数据' : 'Sync Live Macro Data'}
            className="w-8 h-8 portrait:[@media(max-height:600px)]:w-7 portrait:[@media(max-height:600px)]:h-7 landscape:w-7 landscape:h-7 rounded-full flex items-center justify-center text-[var(--ios-accent)] hover:bg-[var(--ios-accent-soft)] active:scale-[0.98] transition-all cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
          </button>
          <CircleCloseButton
            onClick={handleClose}
            dataBack={!hasInnerModalOpen}
            ariaLabel="关闭"
            className="landscape:min-w-[28px] landscape:min-h-[28px] landscape:w-7 landscape:h-7"
          />
        </div>
      </div>

      <div className="flex-1 min-h-0 flex flex-col gap-1 portrait:[@media(min-height:820px)]:gap-1.5 landscape:gap-0.5">
      {/* Height-Adaptive Single-Viewport Matrix Table */}
      <div
        ref={tableScrollRef}
        className="econ-matrix-cq relative flex-1 min-h-0 overflow-auto touch-pan-x touch-pan-y overscroll-contain rounded-xl sm:rounded-2xl border border-black/[0.06] dark:border-white/[0.09] bg-white dark:bg-[#1C1C1E] shadow-2xs"
      >
        <table className="econ-matrix-table w-full min-w-[540px] sm:min-w-0 border-separate">
          <thead className="sticky top-0 z-20 bg-[#F2F2F7] dark:bg-[#2C2C2E] [.amoled-mode_&]:bg-[#141416]">
            {/* Row 1: Sticky Columns (口径 + 指标) + Year Grouping */}
            <tr>
              <th
                rowSpan={2}
                className="econ-matrix-sticky-1 econ-matrix-head-cell sticky start-0 z-30 align-middle bg-[#F2F2F7] dark:bg-[#2C2C2E] [.amoled-mode_&]:bg-[#141416] px-1 text-center font-bold text-neutral-600 dark:text-neutral-300 border-e border-b border-black/[0.08] dark:border-white/[0.10]"
              >
                {isZh ? '口径' : 'Scope'}
              </th>
              <th
                rowSpan={2}
                className="econ-matrix-sticky-2 econ-matrix-head-cell sticky z-30 align-middle bg-[#F2F2F7] dark:bg-[#2C2C2E] [.amoled-mode_&]:bg-[#141416] px-1.5 text-start font-bold text-neutral-700 dark:text-neutral-200 border-b border-black/[0.08] dark:border-white/[0.10]"
              >
                {isZh ? '指标' : 'Indicator'}
              </th>
              {dataset.yearGroups.map((yg) => (
                <th
                  key={yg.year}
                  colSpan={yg.colSpan}
                  className="econ-matrix-head-cell px-0.5 text-center font-bold text-neutral-700 dark:text-neutral-200 border-b border-black/[0.06] dark:border-white/[0.09]"
                >
                  {yg.year}
                </th>
              ))}
              <th className="econ-matrix-head-cell px-1.5 text-center font-bold text-neutral-700 dark:text-neutral-200 whitespace-nowrap">
                {isZh ? '较上月' : 'MoM'}
              </th>
            </tr>

            {/* Row 2: Trailing Month Headers */}
            <tr>
              {dataset.columns.map((col, colIdx) => {
                const isHighlighted = colIdx === highlightIdx;
                return (
                  <th
                    key={`${col}-${colIdx}`}
                    className={`econ-matrix-head-cell px-0.5 text-center font-bold whitespace-nowrap tabular-nums border-b border-black/[0.08] dark:border-white/[0.10] ${
                      isHighlighted
                        ? 'text-rose-600 dark:text-rose-400 border-t-2 border-x-2 border-rose-500/80 rounded-t bg-rose-500/8'
                        : 'text-neutral-700 dark:text-neutral-200'
                    }`}
                  >
                    {col}
                  </th>
                );
              })}
              <th className="econ-matrix-head-cell px-1.5 text-center font-medium text-neutral-500 dark:text-neutral-400 whitespace-nowrap border-b border-black/[0.08] dark:border-white/[0.10]">
                {isZh ? '变动 / 极值' : 'Delta'}
              </th>
            </tr>
          </thead>

          <tbody>
            {dataset.groups.map((group, grpIdx) => {
              const isLastGroup = grpIdx === dataset.groups.length - 1;
              return (
                <React.Fragment key={group.title}>
                  {group.rows.map((row, rowIdx) => {
                    const bins = computeRowBinIndices(row);
                    const isLastRowOverall = isLastGroup && rowIdx === group.rows.length - 1;
                    const isGroupTopBorder = grpIdx > 0 && rowIdx === 0;
                    const isRowSelected = selectedRowId === row.id;
                    const momDeltaVal = row.momDelta;
                    const hasMom = momDeltaVal !== null && Number.isFinite(momDeltaVal);
                    const momUp = hasMom && momDeltaVal > 0;
                    const momAbs = hasMom ? Math.abs(momDeltaVal).toFixed(row.decimals) : '';

                    return (
                      <tr
                        key={row.id}
                        onClick={() => handleRowClick(row.id)}
                        onDoubleClick={() => openDetailForRow(row.id)}
                        className={`cursor-pointer transition-colors ${
                          isRowSelected
                            ? 'bg-[var(--ios-accent-soft)]'
                            : 'hover:bg-black/[0.025] dark:hover:bg-white/[0.04]'
                        }`}
                      >
                        {/* Sticky Column 1: 口径 (Merged Sector + Cadence, Zero Empty Rows) */}
                        {rowIdx === 0 && (
                          <td
                            rowSpan={group.rows.length}
                            className={`econ-matrix-sticky-1 sticky start-0 z-10 align-middle text-center px-1 bg-[#F8F9FA] dark:bg-[#222224] [.amoled-mode_&]:bg-[#121214] border-s-[3px] border-e border-black/[0.06] dark:border-white/[0.09] ${
                              isGroupTopBorder ? 'border-t border-black/[0.08] dark:border-white/[0.10]' : ''
                            }`}
                            style={{ borderInlineStartColor: group.accentHex }}
                          >
                            <div className="flex flex-col items-center justify-center leading-none gap-[1px]">
                              <span
                                className="econ-matrix-group-title font-extrabold whitespace-nowrap"
                                style={{ color: group.accentHex }}
                              >
                                {group.title}
                              </span>
                              <span
                                className={`econ-matrix-group-cadence font-medium text-neutral-500 dark:text-neutral-400 whitespace-nowrap ${
                                  group.rows.length === 1 ? 'econ-matrix-group-cadence-single' : ''
                                }`}
                              >
                                {group.cadence}
                              </span>
                            </div>
                          </td>
                        )}

                        {/* Sticky Column 2: 指标 */}
                        <td
                          className={`econ-matrix-sticky-2 econ-matrix-cell sticky z-10 px-1.5 font-semibold whitespace-nowrap ${
                            isRowSelected
                              ? 'bg-[#EAF2FF] dark:bg-[#1B2A42] [.amoled-mode_&]:bg-[#142033] text-[var(--ios-accent)] font-bold'
                              : 'bg-white dark:bg-[#1C1C1E] [.amoled-mode_&]:bg-black text-neutral-900 dark:text-neutral-100'
                          } ${
                            isGroupTopBorder ? 'border-t border-black/[0.08] dark:border-white/[0.10]' : ''
                          }`}
                        >
                          <span className="block truncate">{row.name}</span>
                        </td>

                        {/* Monthly Heatmap Value Cells */}
                        {row.values.map((val, colIdx) => {
                          const binIdx = bins[colIdx];
                          const isPublishedCell =
                            val !== null && Number.isFinite(val) && binIdx !== null;
                          const bin = isPublishedCell ? palette[binIdx] || palette[4] : null;
                          const isHighlighted = colIdx === highlightIdx;
                          const isCellSelected = isRowSelected && selectedColIdx === colIdx;
                          return (
                            <td
                              key={`${row.id}-${colIdx}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleRowClick(row.id, colIdx);
                              }}
                              onDoubleClick={(e) => {
                                e.stopPropagation();
                                openDetailForRow(row.id);
                              }}
                              className={`econ-matrix-cell text-center font-mono font-semibold tabular-nums px-0.5 whitespace-nowrap ${
                                isHighlighted
                                  ? `border-x-2 border-rose-500/80 ${
                                      isLastRowOverall ? 'border-b-2 rounded-b' : ''
                                    }`
                                  : 'rounded-[3px]'
                              } ${
                                isCellSelected
                                  ? 'ring-1.5 ring-neutral-950 dark:ring-white relative z-[1]'
                                  : ''
                              }`}
                              style={
                                bin
                                  ? {
                                      backgroundColor: bin.bg,
                                      color: bin.text,
                                    }
                                  : undefined
                              }
                            >
                              {isPublishedCell ? formatMatrixCell(val, row) : ''}
                            </td>
                          );
                        })}

                        {/* MoM Delta & 1-Year High/Low Tag */}
                        <td
                          className={`econ-matrix-cell px-1 sm:px-1.5 whitespace-nowrap ${
                            isGroupTopBorder ? 'border-t border-black/[0.08] dark:border-white/[0.10]' : ''
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1 font-mono font-bold tabular-nums">
                            {hasMom ? (
                              <span
                                className={
                                  momUp
                                    ? 'text-rose-600 dark:text-rose-400'
                                    : 'text-emerald-600 dark:text-emerald-400'
                                }
                              >
                                {momUp ? '▲' : '▼'}
                                {momAbs}
                              </span>
                            ) : (
                              <span className="text-neutral-400 dark:text-neutral-500">--</span>
                            )}
                            {row.badge === 'low' && (
                              <span className="px-1 py-[0.5px] [@media(max-height:700px)]:py-0 rounded-[3px] bg-[#1673B1] text-white text-[8px] sm:text-[9px] [@media(max-height:680px)]:text-[7.5px] font-sans font-bold leading-none">
                                新低
                              </span>
                            )}
                            {row.badge === 'high' && (
                              <span className="px-1 py-[0.5px] [@media(max-height:700px)]:py-0 rounded-[3px] bg-[#D64548] text-white text-[8px] sm:text-[9px] [@media(max-height:680px)]:text-[7.5px] font-sans font-bold leading-none">
                                新高
                              </span>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Standalone Analytical Summary Card Below Matrix Table */}
      <div className="shrink-0 space-y-0.5 portrait:[@media(min-height:820px)]:space-y-1 landscape:space-y-0">
        <div className="rounded-xl sm:rounded-2xl landscape:rounded-lg bg-white dark:bg-[#1C1C1E] [.amoled-mode_&]:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.09] px-2.5 sm:px-3 landscape:px-2 py-1 portrait:[@media(min-height:820px)]:py-1.5 landscape:py-0.5 flex flex-wrap sm:flex-nowrap items-center justify-between gap-1.5 landscape:gap-1 text-[10px] portrait:sm:text-[11.5px] portrait:[@media(max-height:620px)]:text-[9.5px] landscape:text-[9.5px] lg:landscape:text-[10.5px] leading-tight shadow-2xs">
          {selectedContext ? (
            <>
              <div className="min-w-0 flex-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 leading-snug landscape:leading-tight">
                <span
                  className="font-extrabold shrink-0"
                  style={{ color: selectedContext.group.accentHex }}
                >
                  {selectedContext.group.title} · {selectedContext.row.name}
                </span>
                {selectedColIdx !== null &&
                  selectedContext.row.values[selectedColIdx] !== null &&
                  selectedContext.row.values[selectedColIdx] !== undefined && (
                    <span className="font-mono tabular-nums font-bold text-[var(--ios-accent)] shrink-0">
                      {dataset.columns[selectedColIdx]}:{' '}
                      {formatMatrixCell(selectedContext.row.values[selectedColIdx], selectedContext.row)}
                    </span>
                  )}
                <span className="font-mono tabular-nums text-[9.5px] sm:text-[10px] text-neutral-500 dark:text-neutral-400 shrink-0">
                  均值{' '}
                  {selectedContext.evalData.mean.toFixed(
                    selectedContext.row.decimals === 2 ? 2 : 1
                  )}{' '}
                  · 高{' '}
                  {formatMatrixCell(selectedContext.evalData.high, selectedContext.row)} · 低{' '}
                  {formatMatrixCell(selectedContext.evalData.low, selectedContext.row)} ·{' '}
                  {selectedContext.evalData.positionLabel}
                </span>
                <span className="text-neutral-800 dark:text-neutral-200 font-medium whitespace-normal leading-snug landscape:leading-tight [@media(orientation:landscape)_and_(max-height:520px)]:truncate break-words">
                  {selectedContext.evalData.commentary}
                </span>
              </div>
              <div className="flex items-center gap-1.5 landscape:gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => openDetailForRow(selectedContext.row.id)}
                  className="px-2.5 py-1 landscape:px-2 landscape:py-0.5 rounded-full bg-[var(--ios-accent)] text-white text-[10.5px] landscape:text-[9.5px] font-bold inline-flex items-center gap-0.5 shrink-0 cursor-pointer active:scale-[0.98] transition-all"
                >
                  <span>{isZh ? '分析详情' : 'Analyze'}</span>
                  <ChevronRight className="w-3 h-3 shrink-0" strokeWidth={1.75} />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedRowId(null);
                    setSelectedColIdx(null);
                  }}
                  className="px-2.5 py-1 landscape:px-2 landscape:py-0.5 rounded-full bg-[#F2F2F7] dark:bg-[#2C2C2E] text-neutral-700 dark:text-neutral-200 text-[10.5px] landscape:text-[9.5px] font-semibold border border-black/[0.06] dark:border-white/[0.09] shrink-0 cursor-pointer active:scale-[0.98]"
                >
                  {isZh ? '总评' : 'All'}
                </button>
              </div>
            </>
          ) : (
            <div className="min-w-0 flex-1 flex flex-col sm:flex-row sm:items-center justify-between gap-0.5 sm:gap-2 leading-snug landscape:leading-tight">
              <span className="text-neutral-800 dark:text-neutral-100 font-medium whitespace-normal [@media(orientation:landscape)_and_(max-height:520px)]:truncate break-words">
                {dataset.regimeSummary}
              </span>
            </div>
          )}
        </div>

        {/* Bottom Legend & Statistical Conventions — Hidden in Landscape Mode */}
        <div className="flex landscape:hidden items-center justify-between flex-nowrap gap-x-1 sm:gap-x-2 gap-y-0.5 text-[8.5px] sm:text-[10px] leading-none pb-0.5 text-neutral-500 dark:text-neutral-400 whitespace-nowrap overflow-hidden">
          <div className="flex items-center gap-0.5 sm:gap-1.5 min-w-0 flex-1 overflow-hidden">
            <span className="font-semibold text-sky-600 dark:text-sky-400 shrink-0">偏弱</span>
            <div className="flex items-center gap-[1px] sm:gap-[1.5px] shrink-0">
              {palette.map((bin, idx) => (
                <span
                  key={idx}
                  className="w-1.5 h-2 sm:w-2.5 sm:h-2.5 rounded-[1.5px] inline-block"
                  style={{ backgroundColor: bin.bg }}
                />
              ))}
            </div>
            <span className="font-semibold text-rose-600 dark:text-rose-400 shrink-0">偏强</span>
          </div>

          <div className="flex items-center font-medium shrink-0 whitespace-nowrap">
            <span className="sm:hidden">
              {matrixSpan === 'trailing13m' ? '新高/新低=近1年' : `新高/新低=${matrixSpan}年`}
            </span>
            <span className="hidden sm:inline">
              {matrixSpan === 'trailing13m'
                ? '新高/新低=近一年(13个月)'
                : `新高/新低=${matrixSpan}年全周期`}
            </span>
          </div>
        </div>
      </div>
      </div>
    </div>
  );

  const drillDownModals = (
    <>
      {/* Double-Click Unified Deep-Dive Analysis Modal */}
      {analysisBundle && (
        <MacroAnalysisModal
          indicator={analysisBundle.indicator}
          language={language}
          zIndexClass="z-[55]"
          backPriority={BACK_PRIORITY.INNER_OVERLAY}
          suspendBackLayer={
            matrixHouseholdOpen ||
            Boolean(matrixSubLoanIndicator) ||
            Boolean(matrixComparisonMode)
          }
          unpublishedNotice={analysisBundle.unpublishedNotice}
          siblingPeers={analysisBundle.siblingPeers}
          onSelectSibling={(rowId) => {
            setMatrixHouseholdOpen(false);
            setMatrixSubLoanIndicator(null);
            setMatrixComparisonMode(null);
            setSelectedColIdx(null);
            setSelectedRowId(rowId);
            setDetailRowId(rowId);
          }}
          onOpenHouseholdLoans={
            analysisBundle.indicator.id === 'tsf'
              ? () => setMatrixHouseholdOpen(true)
              : undefined
          }
          onOpenComparison={(mode) => setMatrixComparisonMode(mode)}
          onRefreshMacro={() => {
            void syncMatrix(true);
            onRefreshMacro?.();
          }}
          onClose={() => {
            setMatrixHouseholdOpen(false);
            setMatrixSubLoanIndicator(null);
            setMatrixComparisonMode(null);
            setDetailRowId(null);
          }}
        />
      )}

      {/* Multi-Level Drill-Down: TSF -> 住户贷款 */}
      <HouseholdLoansModal
        open={matrixHouseholdOpen}
        language={language}
        zIndexClass="z-[60]"
        backPriority={BACK_PRIORITY.INNER_OVERLAY + 2}
        suspendBackLayer={Boolean(matrixSubLoanIndicator)}
        onClose={() => setMatrixHouseholdOpen(false)}
        onSelectSubIndicator={(subIndicator) => setMatrixSubLoanIndicator(subIndicator)}
      />

      {/* Nested Sub-Loan Detail Modal (supports further drill-down to 当月变动) */}
      {matrixSubLoanIndicator && (
        <MacroAnalysisModal
          indicator={matrixSubLoanIndicator}
          language={language}
          isNested={true}
          zIndexClass="z-[65]"
          backPriority={BACK_PRIORITY.INNER_OVERLAY + 5}
          onRefreshMacro={() => {
            void syncMatrix(true);
            onRefreshMacro?.();
          }}
          onClose={() => setMatrixSubLoanIndicator(null)}
        />
      )}

      {/* Comparison Modal Triggered from Matrix Analysis (Official/Private PMI, PPI/CPI, TSF Sectors, CN/US 10Y) */}
      <MacroComparisonModal
        mode={matrixComparisonMode}
        language={language}
        zIndexClass="z-[70]"
        backPriority={BACK_PRIORITY.INNER_OVERLAY + 10}
        onClose={() => setMatrixComparisonMode(null)}
      />

      {/* 3-Second Dwell Macro Panorama Curtain (stable callback prevents reset/remount flashes) */}
      <MacroPanoramaCurtain
        open={panoramaOpen}
        dataset={dataset}
        language={language}
        onRefreshMacro={handleRefreshPanorama}
        onClose={handleClosePanorama}
      />
    </>
  );

  const portaledDrillDownModals =
    typeof document !== 'undefined'
      ? createPortal(drillDownModals, document.body)
      : drillDownModals;

  if (embedded) {
    return (
      <>
        {matrixBody}
        {portaledDrillDownModals}
      </>
    );
  }

  const standaloneModal = (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-hidden px-2 sm:px-3 pt-[max(0.6rem,calc(env(safe-area-inset-top)+0.25rem))] pb-[max(0.45rem,calc(env(safe-area-inset-bottom)+0.2rem))] portrait:sm:pt-[max(0.8rem,calc(env(safe-area-inset-top)+0.35rem))] portrait:sm:pb-[max(0.6rem,calc(env(safe-area-inset-bottom)+0.25rem))] portrait:[@media(max-height:560px)]:py-1.5 portrait:[@media(max-height:560px)]:px-2 landscape:pt-[max(0.5rem,calc(var(--safe-top,env(safe-area-inset-top))+0.25rem))] landscape:pb-[max(0.25rem,calc(env(safe-area-inset-bottom)+0.15rem))] landscape:pl-[max(0.5rem,calc(env(safe-area-inset-left)+0.25rem))] landscape:pr-[max(0.5rem,calc(env(safe-area-inset-right)+0.25rem))] bg-black/55 backdrop-blur-md select-none animate-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      {matrixBody}
      {drillDownModals}
    </div>
  );

  return typeof document !== 'undefined'
    ? createPortal(standaloneModal, document.body)
    : standaloneModal;
};
