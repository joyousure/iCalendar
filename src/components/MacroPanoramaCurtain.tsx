import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Activity,
  Briefcase,
  Compass,
  GitBranch,
  Globe2,
  HelpCircle,
  Layers,
  RefreshCw,
  RotateCcw,
  Scale,
  ShieldAlert,
  Sparkles,
  Target,
  TrendingUp,
  X,
} from 'lucide-react';
import { Language } from '../types/calendar';
import { MajorMacroMatrixDataset } from '../utils/financeService';
import {
  ForecastSeriesKey,
  PanoramaLiveBenchmarks,
  PanoramaTransmissionLink,
  buildMacroPanoramaReport,
  fetchPanoramaLiveBenchmarks,
  loadCachedPanoramaLiveBenchmarks,
} from '../utils/macroPanoramaEngine';
import { isChineseLocale, isRtlLanguage } from '../utils/i18n';
import { BACK_PRIORITY, useSystemBackLayer } from '../utils/systemBack';
import { useMarketColorPalette } from '../utils/useMarketColorScheme';

interface MacroPanoramaCurtainProps {
  open: boolean;
  dataset: MajorMacroMatrixDataset;
  language: Language;
  onRefreshMacro?: () => void;
  onClose: () => void;
}

type ActTab = 'diagnosis' | 'transmission' | 'forecast' | 'strategy';
type HeroVisualTab = 'balance' | 'radar' | 'clock';

const GOLD_HEX = '#D9B068';
const ICE_HEX = '#7DD3FC';
const EMERALD_HEX = '#2EB89A';
const ROSE_HEX = '#E16582';

const ACT_ORDER: ActTab[] = ['diagnosis', 'transmission', 'forecast', 'strategy'];
const FORECAST_KEYS: ForecastSeriesKey[] = [
  'composite',
  'r_minus_g',
  'exports',
  'ppi',
  'cpi',
  'tsf',
  'cn10y',
];

const EMPTY_FALLBACK_DATASET: MajorMacroMatrixDataset = {
  columns: [],
  yearGroups: [],
  highlightColIndex: 0,
  groups: [],
  sourceLine: '',
  syncedAt: '',
  headlineNote: '',
  regimeSummary: '',
  ruleNote: '',
  periodKeys: [],
  isLive: false,
  liveSyncedRowIds: [],
};

/** Smooth count-up hook synced with the entrance choreography */
function useCountUpProgress(active: boolean, replayKey: number, durationMs = 1050): number {
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    if (!active) {
      setProgress(0);
      return;
    }
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      setProgress(1);
      return;
    }
    let rafId = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const elapsed = now - start;
      const t = Math.min(1, elapsed / durationMs);
      const eased = t === 1 ? 1 : 1 - Math.pow(2, -10 * t);
      setProgress(eased);
      if (t < 1) {
        rafId = window.requestAnimationFrame(tick);
      }
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [active, replayKey, durationMs]);

  return progress;
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  if ([r, g, b].some((n) => Number.isNaN(n))) return `rgba(217,176,104,${alpha})`;
  return `rgba(${r},${g},${b},${alpha})`;
}

export const MacroPanoramaCurtain: React.FC<MacroPanoramaCurtainProps> = ({
  open,
  dataset,
  language,
  onRefreshMacro,
  onClose,
}) => {
  const isZh = isChineseLocale(language);
  const isTw = language === 'zh-TW';
  const isRtl = isRtlLanguage(language);
  const palette = useMarketColorPalette(language);

  const [isClosing, setIsClosing] = useState(false);
  const [replayKey, setReplayKey] = useState(0);
  const [activeAct, setActiveAct] = useState<ActTab>('diagnosis');
  const [heroVisual, setHeroVisual] = useState<HeroVisualTab>('balance');
  const [focusedSectorId, setFocusedSectorId] = useState<string | null>(null);
  const [selectedLinkId, setSelectedLinkId] = useState<string>('ppi_cpi');
  const [forecastKey, setForecastKey] = useState<ForecastSeriesKey>('r_minus_g');
  const [hoverForecastIdx, setHoverForecastIdx] = useState<number | null>(null);
  const [liveBenchmarks, setLiveBenchmarks] = useState<PanoramaLiveBenchmarks | null>(() =>
    loadCachedPanoramaLiveBenchmarks()
  );
  const [isRefreshingLive, setIsRefreshingLive] = useState(false);

  const fanSvgRef = useRef<SVGSVGElement | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const onCloseRef = useRef(onClose);
  const onRefreshMacroRef = useRef(onRefreshMacro);
  const isClosingRef = useRef(false);
  const isMountedRef = useRef(true);
  onCloseRef.current = onClose;
  onRefreshMacroRef.current = onRefreshMacro;
  isClosingRef.current = isClosing;

  const progress = useCountUpProgress(open && !isClosing, replayKey, 1050);

  const report = useMemo(() => {
    try {
      return buildMacroPanoramaReport(dataset, language, liveBenchmarks);
    } catch {
      return buildMacroPanoramaReport(EMPTY_FALLBACK_DATASET, language, liveBenchmarks);
    }
  }, [dataset, language, liveBenchmarks]);

  const liveSyncTimeLabel = useMemo(() => {
    if (!report.liveSyncedAt) return '';
    try {
      const dt = new Date(report.liveSyncedAt);
      const hh = String(dt.getHours()).padStart(2, '0');
      const mm = String(dt.getMinutes()).padStart(2, '0');
      return `${hh}:${mm}`;
    } catch {
      return '';
    }
  }, [report.liveSyncedAt]);

  const handleRefreshLive = useCallback(async (force = true) => {
    if (isMountedRef.current) setIsRefreshingLive(true);
    try {
      const fresh = await fetchPanoramaLiveBenchmarks(force);
      if (isMountedRef.current && fresh) {
        setLiveBenchmarks(fresh);
      }
      onRefreshMacroRef.current?.();
    } catch {
      // keep existing live cache or verified baseline silently
    } finally {
      if (isMountedRef.current) setIsRefreshingLive(false);
    }
  }, []);

  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const triggerClose = useCallback(() => {
    if (isClosingRef.current) return;
    isClosingRef.current = true;
    setIsClosing(true);
    clearCloseTimer();
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      isClosingRef.current = false;
      setIsClosing(false);
      onCloseRef.current();
    }, 240);
  }, [clearCloseTimer]);

  const unregisterBack = useSystemBackLayer(
    open,
    triggerClose,
    BACK_PRIORITY.INNER_OVERLAY + 25,
    'macro-panorama-curtain'
  );
  const unregisterBackRef = useRef(unregisterBack);
  unregisterBackRef.current = unregisterBack;

  const handleDismiss = useCallback(() => {
    unregisterBackRef.current();
    triggerClose();
  }, [triggerClose]);

  const handleReplay = useCallback(() => {
    if (isClosingRef.current) return;
    setReplayKey((k) => k + 1);
  }, []);

  // Track mount lifecycle and clear pending close timeout on unmount
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      clearCloseTimer();
    };
  }, [clearCloseTimer]);

  // Reset UI state strictly when `open` transitions false -> true
  useEffect(() => {
    if (!open) {
      clearCloseTimer();
      isClosingRef.current = false;
      setIsClosing(false);
      return;
    }
    clearCloseTimer();
    isClosingRef.current = false;
    setIsClosing(false);
    setActiveAct('diagnosis');
    setHeroVisual('balance');
    setFocusedSectorId(null);
    setSelectedLinkId('ppi_cpi');
    setForecastKey('r_minus_g');
    setHoverForecastIdx(null);
    setReplayKey((k) => k + 1);
  }, [open, clearCloseTimer]);

  // Live benchmark sync on open and every 60s while visible (isolated from tab reset effect)
  useEffect(() => {
    if (!open) return;
    void handleRefreshLive(true);
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void handleRefreshLive(true);
      }
    }, 60_000);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void handleRefreshLive(true);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [open, handleRefreshLive]);

  // Keyboard shortcuts (Escape is already handled cleanly in capture phase by systemBack.ts)
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (isClosingRef.current || e.defaultPrevented || e.isComposing) return;
      const target = e.target as HTMLElement | null;
      const tag = (target?.tagName || '').toUpperCase();
      if (tag === 'INPUT' || tag === 'TEXTAREA' || target?.isContentEditable) return;

      if (e.key === '1' || e.key === '2' || e.key === '3' || e.key === '4') {
        setActiveAct(ACT_ORDER[Number(e.key) - 1]);
      } else if (e.key === 'ArrowRight') {
        setActiveAct((prev) => ACT_ORDER[(ACT_ORDER.indexOf(prev) + 1) % ACT_ORDER.length]);
      } else if (e.key === 'ArrowLeft') {
        setActiveAct(
          (prev) => ACT_ORDER[(ACT_ORDER.indexOf(prev) + ACT_ORDER.length - 1) % ACT_ORDER.length]
        );
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  // 1) Equilibrium Diagram geometry (Demand vs Safe Rate + Labor Slack vs Core Inflation)
  const balanceGeom = useMemo(() => {
    const { isShift, lmStance, uGap, piGap } = report.blanchard;
    const xL = 40;
    const xR = 294;
    const yStarX = 182;
    const isTop = 30;
    const isBot = 142;

    const is0Start = { x: 108, y: isTop + 4 };
    const is0End = { x: 256, y: isBot - 4 };
    const shiftPx = isShift * 52;
    const isLiveStart = { x: is0Start.x + shiftPx, y: isTop + 4 };
    const isLiveEnd = { x: is0End.x + shiftPx, y: isBot - 4 };

    const lmY = 92 + lmStance * -22;
    const lmPath = `M ${xL + 2} ${lmY.toFixed(1)} L 198 ${lmY.toFixed(1)} Q 252 ${lmY.toFixed(1)} ${xR - 6} ${(lmY - 34).toFixed(1)}`;

    const denom = isLiveEnd.y - isLiveStart.y || 1;
    const tEq = Math.max(0.08, Math.min(0.92, (lmY - isLiveStart.y) / denom));
    const eqX = Math.max(
      xL + 16,
      Math.min(xR - 16, isLiveStart.x + (isLiveEnd.x - isLiveStart.x) * tEq)
    );
    const eqY = lmY;

    const pcMidY = 238;
    const pcMidX = 176;
    const pcPath = 'M 86 190 Q 158 242 290 258';
    const dotX = Math.max(66, Math.min(282, pcMidX + uGap * 82));
    const dotY = Math.max(196, Math.min(284, pcMidY - piGap * 36));

    return {
      xL,
      xR,
      yStarX,
      is0Start,
      is0End,
      isLiveStart,
      isLiveEnd,
      lmPath,
      lmY,
      eqX,
      eqY,
      pcMidX,
      pcMidY,
      pcPath,
      dotX,
      dotY,
    };
  }, [report.blanchard]);

  // 2) 8-Dimension Radar geometry
  const radarGeom = useMemo(() => {
    const cx = 160;
    const cy = 160;
    const maxR = 100;
    const n = report.sectors.length || 8;
    const rings = [0.25, 0.5, 0.75, 1];

    const pointAt = (idx: number, radius: number) => {
      const angle = (Math.PI * 2 * idx) / n - Math.PI / 2;
      return {
        x: cx + Math.cos(angle) * radius,
        y: cy + Math.sin(angle) * radius,
      };
    };

    const ringPolygons = rings.map((r) =>
      report.sectors
        .map((_, idx) => {
          const p = pointAt(idx, maxR * r);
          return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
        })
        .join(' ')
    );

    const dataPoints = report.sectors.map((s, idx) => {
      const radius = maxR * (s.score / 100);
      const p = pointAt(idx, radius);
      const labelPos = pointAt(idx, maxR + 30);
      const axisEnd = pointAt(idx, maxR);
      return {
        sector: s,
        x: p.x,
        y: p.y,
        labelX: labelPos.x,
        labelY: labelPos.y,
        axisX: axisEnd.x,
        axisY: axisEnd.y,
      };
    });

    const dataPolygon = dataPoints.map((d) => `${d.x.toFixed(1)},${d.y.toFixed(1)}`).join(' ');

    return { cx, cy, maxR, ringPolygons, dataPoints, dataPolygon };
  }, [report.sectors]);

  // 3) 4-Quadrant Cycle Clock SVG geometry
  const clockGeom = useMemo(() => {
    const S = 300;
    const pad = 28;
    const inner = S - pad * 2;
    const mid = S / 2;
    const xOf = (gx: number) => mid + gx * (inner / 2);
    const yOf = (iy: number) => mid - iy * (inner / 2);
    const trail = report.cycleTrail.map((p) => ({
      ...p,
      x: xOf(p.growthX),
      y: yOf(p.inflationY),
    }));
    const pathD = trail
      .map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
      .join(' ');
    return { S, pad, inner, mid, trail, pathD };
  }, [report.cycleTrail]);

  // Selected Forecast Fan Cone geometry
  const activeSeries = report.forecastSeries[forecastKey] || report.forecastSeries.composite;
  const fanGeom = useMemo(() => {
    const W = 540;
    const H = 224;
    const padL = 48;
    const padR = 20;
    const padT = 24;
    const padB = 34;
    const innerW = W - padL - padR;
    const innerH = H - padT - padB;
    const pts = activeSeries.points;
    const allVals = pts.flatMap((p) => [p.low, p.base, p.high]);
    const minRaw = Math.min(...allVals);
    const maxRaw = Math.max(...allVals);
    const padY = Math.max((maxRaw - minRaw) * 0.16, activeSeries.decimals === 2 ? 0.15 : 0.6);
    const minY = minRaw - padY;
    const maxY = maxRaw + padY;
    const spanY = Math.max(0.01, maxY - minY);

    const xOf = (i: number) => padL + (i / Math.max(1, pts.length - 1)) * innerW;
    const yOf = (v: number) => padT + ((maxY - v) / spanY) * innerH;

    const forecastStartIdx = Math.max(0, pts.findIndex((p) => p.isForecast) - 1);
    const fPts = pts.slice(forecastStartIdx);
    const bandTop = fPts
      .map(
        (p, k) =>
          `${k === 0 ? 'M' : 'L'}${xOf(forecastStartIdx + k).toFixed(1)},${yOf(p.high).toFixed(1)}`
      )
      .join(' ');
    const bandBot = [...fPts]
      .reverse()
      .map((p, ri) => {
        const idx = pts.length - 1 - ri;
        return `L${xOf(idx).toFixed(1)},${yOf(p.low).toFixed(1)}`;
      })
      .join(' ');

    const histLine = pts
      .slice(0, forecastStartIdx + 1)
      .map((p, i) => `${i === 0 ? 'M' : 'L'}${xOf(i).toFixed(1)},${yOf(p.base).toFixed(1)}`)
      .join(' ');
    const baseLine = fPts
      .map(
        (p, k) =>
          `${k === 0 ? 'M' : 'L'}${xOf(forecastStartIdx + k).toFixed(1)},${yOf(p.base).toFixed(1)}`
      )
      .join(' ');

    const yTicks = [0.15, 0.5, 0.85].map((r) => {
      const val = minY + spanY * r;
      return { val, y: yOf(val) };
    });

    const zeroLineY = minY < 0 && maxY > 0 ? yOf(0) : null;

    return {
      W,
      H,
      padL,
      padR,
      padT,
      padB,
      xOf,
      yOf,
      forecastX: xOf(forecastStartIdx),
      bandPath: `${bandTop} ${bandBot} Z`,
      histLine,
      baseLine,
      yTicks,
      zeroLineY,
    };
  }, [activeSeries]);

  const handleFanPointer = useCallback(
    (e: React.PointerEvent<SVGSVGElement>) => {
      const svg = fanSvgRef.current;
      if (!svg) return;
      const rect = svg.getBoundingClientRect();
      if (rect.width <= 0) return;
      const sx = ((e.clientX - rect.left) / rect.width) * fanGeom.W;
      let best = 0;
      let bestDist = Infinity;
      activeSeries.points.forEach((_, i) => {
        const d = Math.abs(fanGeom.xOf(i) - sx);
        if (d < bestDist) {
          bestDist = d;
          best = i;
        }
      });
      setHoverForecastIdx(best);
    },
    [activeSeries.points, fanGeom]
  );

  if (!open) return null;

  const focusedSector = focusedSectorId
    ? report.sectors.find((s) => s.id === focusedSectorId) || null
    : null;

  const selectedLink: PanoramaTransmissionLink | undefined =
    report.transmissions.find((l) => l.id === selectedLinkId) || report.transmissions[0];

  const getSignColor = (sign: 1 | 0 | -1) => {
    if (sign > 0) return palette.up.hex;
    if (sign < 0) return palette.down.hex;
    return '#94A3B8';
  };

  const getStatusColor = (status: PanoramaTransmissionLink['status']) => {
    if (status === 'flowing') return EMERALD_HEX;
    if (status === 'blocked') return GOLD_HEX;
    return ROSE_HEX;
  };

  const tabs: Array<{ id: ActTab; num: string; label: string }> = [
    { id: 'diagnosis', num: '01', label: isTw ? '中國格局' : isZh ? '中国格局' : 'China' },
    { id: 'transmission', num: '02', label: isTw ? '中美博弈' : isZh ? '中美博弈' : 'US–China' },
    { id: 'forecast', num: '03', label: isTw ? '世界新局' : isZh ? '世界新局' : 'World 2030' },
    { id: 'strategy', num: '04', label: isTw ? '行動與邊界' : isZh ? '行动与边界' : 'Action & Limits' },
  ];

  const outerR = 40;
  const outerCirc = 2 * Math.PI * outerR;
  const innerR = 31;
  const innerCirc = 2 * Math.PI * innerR;
  const animatedScore = Math.round(report.compositeIndex * progress);
  const outerOffset = outerCirc * (1 - (report.compositeIndex / 100) * progress);
  const innerOffset = innerCirc * (1 - (report.diffusionBreadth / 100) * progress);

  const maxAbsFai = Math.max(20, ...report.faiEngines.map((e) => Math.abs(e.value)));

  const activeFanIdx =
    hoverForecastIdx !== null ? hoverForecastIdx : activeSeries.points.length - 1;
  const activeFanPt = activeSeries.points[activeFanIdx] ?? activeSeries.points[0];

  const { blanchard } = report;
  const debtColor =
    blanchard.debtDynamicsTone === 'favorable'
      ? EMERALD_HEX
      : blanchard.debtDynamicsTone === 'balanced'
      ? ICE_HEX
      : ROSE_HEX;

  const curtainNode = (
    <div
      key={`curtain-${replayKey}`}
      dir={isRtl ? 'rtl' : 'ltr'}
      role="dialog"
      aria-modal="true"
      aria-label={
        isTw
          ? '經濟全景透視 · 中國、中美與世界 2026–2030'
          : isZh
          ? '经济全景透视 · 中国、中美与世界 2026–2030'
          : 'Macro Panorama · China, US–China & World 2026–2030'
      }
      className={`fixed inset-0 z-[90] overflow-hidden select-none text-slate-100 ${
        isClosing ? 'panorama-curtain-exit' : 'panorama-curtain-enter'
      }`}
      style={{
        background:
          'radial-gradient(ellipse 92% 62% at 18% 12%, rgba(217,176,104,0.16), transparent 58%), radial-gradient(ellipse 84% 58% at 84% 88%, rgba(56,189,248,0.14), transparent 62%), linear-gradient(155deg, #05080F 0%, #0A1120 46%, #060912 100%)',
      }}
    >
      {/* Ambient drifting aurora mesh */}
      <div
        aria-hidden="true"
        className="panorama-aurora pointer-events-none fixed inset-0"
        style={{
          background:
            'radial-gradient(circle at 68% 24%, rgba(217,176,104,0.14) 0%, transparent 44%), radial-gradient(circle at 26% 76%, rgba(46,184,154,0.09) 0%, transparent 44%)',
        }}
      />

      {/* Precision meridian grid backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 opacity-[0.06]"
        style={{
          backgroundImage:
            'linear-gradient(to right, rgba(255,255,255,0.42) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.42) 1px, transparent 1px)',
          backgroundSize: '64px 64px',
        }}
      />

      {/* Top champagne gold sweep ribbon */}
      <div
        aria-hidden="true"
        className="panorama-ribbon fixed top-0 inset-x-0 h-[2px] z-30 overflow-hidden"
        style={{
          background:
            'linear-gradient(90deg, rgba(217,176,104,0.12) 0%, #D9B068 42%, #7DD3FC 78%, rgba(125,211,252,0.08) 100%)',
        }}
      >
        <div
          className="panorama-shimmer h-full w-1/3"
          style={{
            background: 'linear-gradient(90deg, transparent, rgba(255,255,255,0.85), transparent)',
          }}
        />
      </div>

      {/* Main theatrical stage */}
      <div className="relative z-10 h-full w-full overflow-y-auto overscroll-contain landscape:h-[100dvh] landscape:min-h-0 landscape:overflow-hidden px-3.5 sm:px-6 lg:px-10 landscape:px-5 pt-0 pb-[calc(env(safe-area-inset-bottom)+24px)] landscape:pb-2">
        <div className="max-w-6xl mx-auto min-h-full flex flex-col justify-start gap-4 sm:gap-5 landscape:h-full landscape:min-h-0 landscape:gap-2">
          {/* Single sticky frosted header */}
          <header className="panorama-rise-1 sticky top-0 z-20 -mx-3.5 sm:-mx-6 lg:-mx-10 landscape:-mx-5 px-3.5 sm:px-6 lg:px-10 landscape:px-5 pt-[max(0.85rem,calc(env(safe-area-inset-top)+0.5rem))] landscape:pt-[max(0.4rem,env(safe-area-inset-top))] pb-3 landscape:pb-2 flex items-center justify-between gap-3 border-b border-white/10 bg-gradient-to-b from-[#05080F]/92 via-[#070C17]/78 to-[#070C17]/40 backdrop-blur-xl shrink-0">
            <div className="min-w-0 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11.5px] sm:text-xs text-slate-300">
              <span
                className="inline-flex items-center gap-1.5 font-bold tracking-wide"
                style={{ color: GOLD_HEX }}
              >
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                {isTw ? '經濟全景透視' : isZh ? '经济全景透视' : 'Macro Panorama'}
              </span>
              <span className="text-white/25" aria-hidden="true">
                ·
              </span>
              <span className="font-mono tabular-nums text-white">{report.latestPeriodLabel}</span>
              <span className="hidden sm:inline text-white/25" aria-hidden="true">
                ·
              </span>
              <span className="hidden sm:inline text-slate-400">{report.dataQualityBadge}</span>
              {liveSyncTimeLabel && (
                <>
                  <span className="hidden md:inline text-white/25" aria-hidden="true">
                    ·
                  </span>
                  <span className="hidden md:inline font-mono tabular-nums text-[11px] text-emerald-300/90">
                    {liveSyncTimeLabel}
                  </span>
                </>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => void handleRefreshLive(true)}
                disabled={isRefreshingLive}
                aria-label={isTw ? '更新實時數據' : isZh ? '刷新实时数据' : 'Refresh live data'}
                title={isTw ? '更新實時數據' : isZh ? '刷新实时数据' : 'Refresh live data'}
                className="min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center bg-white/[0.06] hover:bg-white/[0.14] border border-white/10 text-slate-300 hover:text-white transition-colors cursor-pointer shrink-0 disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isRefreshingLive ? 'animate-spin' : ''}`} />
              </button>
              <button
                type="button"
                onClick={handleReplay}
                aria-label={isZh ? '重播开场动画' : 'Replay intro'}
                title={isZh ? '重播开场动画' : 'Replay intro'}
                className="min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center bg-white/[0.06] hover:bg-white/[0.14] border border-white/10 text-slate-300 hover:text-white transition-colors cursor-pointer shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                data-back
                onClick={handleDismiss}
                aria-label={isTw ? '關閉全景透視' : isZh ? '关闭全景透视' : 'Close briefing'}
                className="min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center bg-white/[0.08] hover:bg-white/[0.16] border border-white/15 text-slate-100 transition-colors cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" strokeWidth={2} />
              </button>
            </div>
          </header>

          {/* Landscape 5:7 split wrapper */}
          <div className="flex flex-col gap-4 sm:gap-5 landscape:flex-1 landscape:min-h-0 landscape:grid landscape:grid-cols-12 landscape:gap-4 landscape:items-stretch">
            {/* Hero Left */}
            <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-7 items-center landscape:col-span-5 landscape:min-h-0 landscape:overflow-y-auto landscape:flex landscape:flex-col landscape:justify-between landscape:gap-2 landscape:pe-1">
              <div className="lg:col-span-7 space-y-3.5 landscape:w-full landscape:space-y-2">
                <div className="panorama-rise-1 space-y-2.5 landscape:space-y-1.5">
                  <div className="flex items-center gap-3.5 landscape:gap-2.5">
                    {/* Dual-Arc Composite Gauge */}
                    <div className="relative w-[92px] h-[92px] landscape:w-[68px] landscape:h-[68px] shrink-0 panorama-aperture">
                      <svg viewBox="0 0 96 96" className="w-full h-full -rotate-90">
                        <circle
                          cx="48"
                          cy="48"
                          r={outerR}
                          fill="none"
                          stroke="rgba(255,255,255,0.08)"
                          strokeWidth="5"
                        />
                        <circle
                          cx="48"
                          cy="48"
                          r={outerR}
                          fill="none"
                          stroke={GOLD_HEX}
                          strokeWidth="5"
                          strokeLinecap="round"
                          strokeDasharray={outerCirc}
                          strokeDashoffset={outerOffset}
                        />
                        <circle
                          cx="48"
                          cy="48"
                          r={innerR}
                          fill="none"
                          stroke="rgba(255,255,255,0.06)"
                          strokeWidth="2.5"
                        />
                        <circle
                          cx="48"
                          cy="48"
                          r={innerR}
                          fill="none"
                          stroke={ICE_HEX}
                          strokeWidth="2.5"
                          strokeLinecap="round"
                          strokeDasharray={innerCirc}
                          strokeDashoffset={innerOffset}
                        />
                      </svg>
                      <div className="absolute inset-0 flex flex-col items-center justify-center tabular-nums">
                        <span className="text-[23px] landscape:text-[18px] font-extrabold leading-none text-white">
                          {animatedScore}
                        </span>
                        <span className="text-[9px] text-slate-400 mt-0.5 tracking-tight">
                          {isTw ? '綜合景氣' : isZh ? '综合景气' : 'Index'}
                        </span>
                        <span
                          className="text-[8.5px] font-mono font-bold mt-0.5"
                          style={{ color: report.compositeDelta3m >= 0 ? EMERALD_HEX : ROSE_HEX }}
                        >
                          {isZh ? '近3月' : '3M'} {report.compositeDelta3m >= 0 ? '+' : ''}
                          {report.compositeDelta3m.toFixed(1)}
                        </span>
                      </div>
                    </div>

                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-medium text-slate-300">
                        <span style={{ color: GOLD_HEX }} className="font-bold">
                          {report.regimeTag}
                        </span>
                        <span className="text-white/25">·</span>
                        <span className="font-mono font-bold" style={{ color: debtColor }}>
                          r−g {blanchard.rMinusG > 0 ? '+' : ''}
                          {blanchard.rMinusG.toFixed(2)}
                        </span>
                        <span className="text-white/25">·</span>
                        <span
                          className="font-mono font-semibold"
                          style={{ color: blanchard.macroMicroGap >= 12 ? ROSE_HEX : EMERALD_HEX }}
                        >
                          {isTw ? '宏微差' : isZh ? '宏微差' : 'M−μ Gap'}{' '}
                          {blanchard.macroMicroGap > 0 ? '+' : ''}
                          {blanchard.macroMicroGap}
                        </span>
                      </div>
                      <h1
                        className="text-xl sm:text-2xl lg:text-[1.82rem] landscape:text-[15.5px] landscape:leading-snug font-bold tracking-tight text-white leading-[1.24]"
                        style={{ textWrap: 'balance' }}
                      >
                        {report.regimeHeadline}
                      </h1>
                    </div>
                  </div>

                  {/* Cold executive verdict */}
                  <div className="border-s-2 border-[#D9B068] ps-3 py-0.5 space-y-1 landscape:hidden">
                    <p className="text-xs sm:text-[13.5px] text-slate-200 leading-relaxed">
                      {report.executiveVerdict}
                    </p>
                    <p className="text-[11px] text-slate-400">{report.regimeSubline}</p>
                  </div>
                </div>

                {/* 4 Core Anchors */}
                <div className="panorama-rise-2 grid grid-cols-2 sm:grid-cols-4 landscape:grid-cols-4 gap-2.5 landscape:gap-1.5 pt-0.5">
                  {report.anchors.map((a) => {
                    const animatedVal = a.value * progress;
                    const dirColor = getSignColor(a.deltaSign);
                    const spPts = a.spark
                      .map((nv, i) => {
                        const sx = (i / Math.max(1, a.spark.length - 1)) * 64;
                        const sy = 16 - nv * 13;
                        return `${sx.toFixed(1)},${sy.toFixed(1)}`;
                      })
                      .join(' ');
                    return (
                      <div
                        key={a.id}
                        className="rounded-xl bg-white/[0.045] hover:bg-white/[0.07] border border-white/10 px-2.5 py-2 landscape:px-2 landscape:py-1 space-y-1 landscape:space-y-0.5 transition-colors"
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[10.5px] landscape:text-[9.5px] font-medium text-slate-400 truncate">
                            {a.label}
                          </span>
                          <svg
                            viewBox="0 0 64 18"
                            className="w-10 h-3.5 landscape:hidden shrink-0 opacity-85"
                          >
                            <polyline
                              fill="none"
                              stroke={dirColor}
                              strokeWidth="1.6"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              points={spPts}
                            />
                          </svg>
                        </div>
                        <div className="text-[18px] sm:text-[20px] landscape:text-[13px] font-bold font-mono tabular-nums text-white leading-none">
                          {a.value >= 0 && a.prefix === '+' ? '+' : ''}
                          {animatedVal.toFixed(a.decimals)}
                          <span className="text-[10.5px] landscape:text-[9px] font-semibold text-slate-400 ms-0.5">
                            {a.suffix}
                          </span>
                        </div>
                        <div
                          className="text-[9.5px] landscape:text-[8.5px] font-semibold font-mono tabular-nums truncate"
                          style={{ color: dirColor }}
                        >
                          {a.deltaText}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Right Hero: Equilibrium Map | Eight-Dimension Radar | Cycle Clock */}
              <div className="lg:col-span-5 panorama-rise-2 flex flex-col items-center gap-2 landscape:w-full landscape:gap-1">
                <div className="flex items-center gap-1 p-1 rounded-full bg-white/[0.08] border border-white/15">
                  <button
                    type="button"
                    onClick={() => setHeroVisual('balance')}
                    className={`px-2.5 py-1 rounded-full text-[10.5px] font-semibold whitespace-nowrap shrink-0 inline-flex items-center gap-1 transition-all cursor-pointer ${
                      heroVisual === 'balance'
                        ? 'bg-white/15 text-white border border-white/20 shadow-xs'
                        : 'text-slate-300 hover:text-white border border-transparent'
                    }`}
                  >
                    <TrendingUp className="w-3 h-3" />
                    <span>{isTw ? '均衡圖示' : isZh ? '均衡图示' : 'Equilibrium'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setHeroVisual('radar')}
                    className={`px-2.5 py-1 rounded-full text-[10.5px] font-semibold whitespace-nowrap shrink-0 inline-flex items-center gap-1 transition-all cursor-pointer ${
                      heroVisual === 'radar'
                        ? 'bg-white/15 text-white border border-white/20 shadow-xs'
                        : 'text-slate-300 hover:text-white border border-transparent'
                    }`}
                  >
                    <Compass className="w-3 h-3" />
                    <span>{isTw ? '八維雷達' : isZh ? '八维雷达' : 'Radar'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setHeroVisual('clock')}
                    className={`px-2.5 py-1 rounded-full text-[10.5px] font-semibold whitespace-nowrap shrink-0 inline-flex items-center gap-1 transition-all cursor-pointer ${
                      heroVisual === 'clock'
                        ? 'bg-white/15 text-white border border-white/20 shadow-xs'
                        : 'text-slate-300 hover:text-white border border-transparent'
                    }`}
                  >
                    <Activity className="w-3 h-3" />
                    <span>{isTw ? '週期時鐘' : isZh ? '周期时钟' : 'Cycle Clock'}</span>
                  </button>
                </div>

                {heroVisual === 'balance' && (
                  <div className="relative w-full max-w-[310px] landscape:max-w-[190px] xl:landscape:max-w-[232px] aspect-square panorama-act-in rounded-2xl bg-black/28 border border-white/10 p-1.5">
                    <svg viewBox="0 0 320 310" className="w-full h-full overflow-visible">
                      {/* Upper: Aggregate Demand vs Real Safe Rate */}
                      <text x="42" y="18" fontSize="9.5" fontWeight="700" fill={GOLD_HEX}>
                        {isTw
                          ? '總需求 vs 實際安全利率'
                          : isZh
                          ? '总需求 vs 实际安全利率'
                          : 'Demand vs Safe Rate'}
                      </text>
                      <text
                        x="292"
                        y="18"
                        textAnchor="end"
                        fontSize="8.8"
                        className="font-mono fill-slate-400"
                      >
                        {isZh ? '产出缺口' : 'Gap'} {blanchard.yGap > 0 ? '+' : ''}
                        {blanchard.yGap.toFixed(1)}%
                      </text>

                      <line
                        x1="40"
                        y1="26"
                        x2="40"
                        y2="148"
                        stroke="rgba(255,255,255,0.28)"
                        strokeWidth="1.2"
                      />
                      <line
                        x1="40"
                        y1="148"
                        x2="294"
                        y2="148"
                        stroke="rgba(255,255,255,0.28)"
                        strokeWidth="1.2"
                      />
                      <text x="34" y="34" textAnchor="end" fontSize="8.8" fill="#CBD5E1">
                        {isZh ? '利率' : 'Rate'}
                      </text>
                      <text x="294" y="160" textAnchor="end" fontSize="8.8" fill="#CBD5E1">
                        {isZh ? '产出水平 →' : 'Output →'}
                      </text>

                      <line
                        x1={balanceGeom.yStarX}
                        x2={balanceGeom.yStarX}
                        y1="26"
                        y2="292"
                        stroke="rgba(148,163,184,0.3)"
                        strokeWidth="1"
                        strokeDasharray="3 4"
                      />
                      <text
                        x={balanceGeom.yStarX}
                        y="160"
                        textAnchor="middle"
                        fontSize="8.5"
                        fill="#94A3B8"
                      >
                        {isZh ? '潜在产出' : 'Potential'}
                      </text>

                      <line
                        x1={balanceGeom.is0Start.x}
                        y1={balanceGeom.is0Start.y}
                        x2={balanceGeom.is0End.x}
                        y2={balanceGeom.is0End.y}
                        stroke="rgba(255,255,255,0.22)"
                        strokeWidth="1.3"
                        strokeDasharray="3 4"
                      />
                      <text
                        x={balanceGeom.is0End.x + 2}
                        y={balanceGeom.is0End.y - 4}
                        fontSize="8.2"
                        fill="rgba(203,213,225,0.65)"
                      >
                        {isZh ? '常态' : 'Base'}
                      </text>

                      <line
                        x1={balanceGeom.isLiveStart.x}
                        y1={balanceGeom.isLiveStart.y}
                        x2={balanceGeom.isLiveEnd.x}
                        y2={balanceGeom.isLiveEnd.y}
                        stroke={GOLD_HEX}
                        strokeWidth="2.4"
                        strokeLinecap="round"
                      />
                      <text
                        x={Math.max(46, balanceGeom.isLiveStart.x - 4)}
                        y={balanceGeom.isLiveStart.y + 9}
                        fontSize="9"
                        fontWeight="700"
                        fill={GOLD_HEX}
                      >
                        {isZh ? '当前需求' : 'Now'}
                      </text>

                      <path
                        d={balanceGeom.lmPath}
                        fill="none"
                        stroke={ICE_HEX}
                        strokeWidth="2.2"
                        strokeLinecap="round"
                      />
                      <text
                        x="290"
                        y={Math.max(36, balanceGeom.lmY - 39)}
                        textAnchor="end"
                        fontSize="8.8"
                        fontWeight="700"
                        fill={ICE_HEX}
                      >
                        {isZh ? '政策利率锚' : 'Rate anchor'}
                      </text>

                      {balanceGeom.eqX < balanceGeom.yStarX - 4 && (
                        <rect
                          x={balanceGeom.eqX}
                          y={140}
                          width={balanceGeom.yStarX - balanceGeom.eqX}
                          height={8}
                          fill={hexToRgba(ROSE_HEX, 0.36)}
                          rx="2"
                        />
                      )}

                      <circle
                        cx={balanceGeom.eqX}
                        cy={balanceGeom.eqY}
                        r="10"
                        fill={GOLD_HEX}
                        className="panorama-pulse-ring"
                      />
                      <circle
                        cx={balanceGeom.eqX}
                        cy={balanceGeom.eqY}
                        r="4.8"
                        fill="#FFFFFF"
                        stroke={GOLD_HEX}
                        strokeWidth="2"
                      />

                      <line x1="20" y1="168" x2="300" y2="168" stroke="rgba(255,255,255,0.08)" />

                      {/* Lower: Labor Slack vs Core Inflation */}
                      <text x="42" y="182" fontSize="9.5" fontWeight="700" fill={EMERALD_HEX}>
                        {isTw
                          ? '就業閒置度 vs 核心物價'
                          : isZh
                          ? '就业闲置度 vs 核心物价'
                          : 'Slack vs Core Inflation'}
                      </text>
                      <text
                        x="292"
                        y="182"
                        textAnchor="end"
                        fontSize="8.8"
                        className="font-mono fill-slate-400"
                      >
                        {isZh ? '失业偏离' : 'u−u*'} {blanchard.uGap > 0 ? '+' : ''}
                        {blanchard.uGap.toFixed(2)}
                      </text>

                      <line
                        x1="40"
                        y1="188"
                        x2="40"
                        y2="292"
                        stroke="rgba(255,255,255,0.28)"
                        strokeWidth="1.2"
                      />
                      <line
                        x1="40"
                        y1="292"
                        x2="294"
                        y2="292"
                        stroke="rgba(255,255,255,0.28)"
                        strokeWidth="1.2"
                      />
                      <text x="34" y="197" textAnchor="end" fontSize="8.8" fill="#CBD5E1">
                        {isZh ? '物价' : 'Core'}
                      </text>
                      <text x="294" y="304" textAnchor="end" fontSize="8.8" fill="#CBD5E1">
                        {isZh ? '就业越松 →' : 'Higher slack →'}
                      </text>

                      <line
                        x1="40"
                        x2="294"
                        y1={balanceGeom.pcMidY}
                        y2={balanceGeom.pcMidY}
                        stroke="rgba(148,163,184,0.26)"
                        strokeDasharray="3 4"
                      />
                      <text x="44" y={balanceGeom.pcMidY - 4} fontSize="8.2" fill="#94A3B8">
                        {isZh ? '参照锚 1.5%' : 'Ref 1.5%'}
                      </text>

                      <text
                        x={balanceGeom.pcMidX}
                        y="304"
                        textAnchor="middle"
                        fontSize="8.2"
                        fill="#94A3B8"
                      >
                        {isZh
                          ? `中枢 ${blanchard.uStar.toFixed(1)}%`
                          : `u* ${blanchard.uStar.toFixed(1)}%`}
                      </text>

                      <path
                        d={balanceGeom.pcPath}
                        fill="none"
                        stroke={EMERALD_HEX}
                        strokeWidth="2.4"
                        strokeLinecap="round"
                      />
                      <text
                        x="290"
                        y="253"
                        textAnchor="end"
                        fontSize="8.4"
                        fontWeight="700"
                        fill={EMERALD_HEX}
                      >
                        {isZh ? '权衡曲线' : 'Trade-off'}
                      </text>

                      <circle
                        cx={balanceGeom.dotX}
                        cy={balanceGeom.dotY}
                        r="9"
                        fill={ROSE_HEX}
                        className="panorama-pulse-ring"
                      />
                      <circle
                        cx={balanceGeom.dotX}
                        cy={balanceGeom.dotY}
                        r="4.5"
                        fill="#FFFFFF"
                        stroke={ROSE_HEX}
                        strokeWidth="2"
                      />
                    </svg>
                  </div>
                )}

                {heroVisual === 'radar' && (
                  <div className="relative w-full max-w-[300px] landscape:max-w-[172px] aspect-square">
                    <svg viewBox="0 0 320 320" className="w-full h-full overflow-visible">
                      <defs>
                        <radialGradient id="macroRadarFillPro" cx="50%" cy="50%" r="55%">
                          <stop offset="0%" stopColor={GOLD_HEX} stopOpacity="0.48" />
                          <stop offset="68%" stopColor={ICE_HEX} stopOpacity="0.24" />
                          <stop offset="100%" stopColor={ICE_HEX} stopOpacity="0.06" />
                        </radialGradient>
                        <linearGradient id="radarSweepGradPro" x1="0" y1="0" x2="1" y2="1">
                          <stop offset="0%" stopColor={GOLD_HEX} stopOpacity="0.34" />
                          <stop offset="100%" stopColor={GOLD_HEX} stopOpacity="0" />
                        </linearGradient>
                      </defs>

                      <g className="panorama-beam-sweep">
                        <path
                          d={`M ${radarGeom.cx} ${radarGeom.cy} L ${radarGeom.cx} ${
                            radarGeom.cy - radarGeom.maxR
                          } A ${radarGeom.maxR} ${radarGeom.maxR} 0 0 1 ${
                            radarGeom.cx + radarGeom.maxR * 0.65
                          } ${radarGeom.cy - radarGeom.maxR * 0.76} Z`}
                          fill="url(#radarSweepGradPro)"
                        />
                      </g>

                      {radarGeom.ringPolygons.map((poly, idx) => (
                        <polygon
                          key={idx}
                          points={poly}
                          fill="none"
                          stroke="rgba(255,255,255,0.12)"
                          strokeWidth={idx === radarGeom.ringPolygons.length - 1 ? 1.15 : 0.8}
                          strokeDasharray={idx % 2 === 1 ? undefined : '2 3'}
                        />
                      ))}

                      {radarGeom.dataPoints.map((dp) => (
                        <line
                          key={`axis-${dp.sector.id}`}
                          x1={radarGeom.cx}
                          y1={radarGeom.cy}
                          x2={dp.axisX}
                          y2={dp.axisY}
                          stroke="rgba(255,255,255,0.1)"
                          strokeWidth="0.9"
                        />
                      ))}

                      <g className="panorama-radar-bloom">
                        <polygon
                          points={radarGeom.dataPolygon}
                          fill="url(#macroRadarFillPro)"
                          stroke={GOLD_HEX}
                          strokeWidth="2.1"
                          strokeLinejoin="round"
                        />
                        {radarGeom.dataPoints.map((dp) => {
                          const active = focusedSectorId === dp.sector.id;
                          return (
                            <circle
                              key={`dot-${dp.sector.id}`}
                              cx={dp.x}
                              cy={dp.y}
                              r={active ? 5.5 : 3.6}
                              fill={active ? '#FFFFFF' : GOLD_HEX}
                              stroke="#05080F"
                              strokeWidth="1.5"
                              className="cursor-pointer transition-all"
                              onMouseEnter={() => setFocusedSectorId(dp.sector.id)}
                              onClick={() =>
                                setFocusedSectorId((prev) =>
                                  prev === dp.sector.id ? null : dp.sector.id
                                )
                              }
                            />
                          );
                        })}
                      </g>

                      {radarGeom.dataPoints.map((dp) => {
                        const active = focusedSectorId === dp.sector.id;
                        return (
                          <text
                            key={`lbl-${dp.sector.id}`}
                            x={dp.labelX}
                            y={dp.labelY}
                            textAnchor="middle"
                            dominantBaseline="middle"
                            fontSize="9.8"
                            fontWeight={active ? '700' : '500'}
                            fill={active ? '#FFFFFF' : 'rgba(226,232,240,0.85)'}
                            className="cursor-pointer"
                            onMouseEnter={() => setFocusedSectorId(dp.sector.id)}
                            onClick={() =>
                              setFocusedSectorId((prev) =>
                                prev === dp.sector.id ? null : dp.sector.id
                              )
                            }
                          >
                            {dp.sector.label}
                          </text>
                        );
                      })}
                    </svg>
                  </div>
                )}

                {heroVisual === 'clock' && (
                  <div className="relative w-full max-w-[300px] landscape:max-w-[172px] aspect-square panorama-act-in">
                    <svg viewBox={`0 0 ${clockGeom.S} ${clockGeom.S}`} className="w-full h-full">
                      <rect
                        x={clockGeom.pad}
                        y={clockGeom.pad}
                        width={clockGeom.inner / 2}
                        height={clockGeom.inner / 2}
                        fill={hexToRgba(ROSE_HEX, 0.08)}
                        rx="4"
                      />
                      <rect
                        x={clockGeom.mid}
                        y={clockGeom.pad}
                        width={clockGeom.inner / 2}
                        height={clockGeom.inner / 2}
                        fill={hexToRgba(GOLD_HEX, 0.09)}
                        rx="4"
                      />
                      <rect
                        x={clockGeom.pad}
                        y={clockGeom.mid}
                        width={clockGeom.inner / 2}
                        height={clockGeom.inner / 2}
                        fill={hexToRgba(ICE_HEX, 0.08)}
                        rx="4"
                      />
                      <rect
                        x={clockGeom.mid}
                        y={clockGeom.mid}
                        width={clockGeom.inner / 2}
                        height={clockGeom.inner / 2}
                        fill={hexToRgba(EMERALD_HEX, 0.09)}
                        rx="4"
                      />

                      <line
                        x1={clockGeom.pad}
                        x2={clockGeom.S - clockGeom.pad}
                        y1={clockGeom.mid}
                        y2={clockGeom.mid}
                        stroke="rgba(255,255,255,0.28)"
                        strokeWidth="1.2"
                      />
                      <line
                        x1={clockGeom.mid}
                        x2={clockGeom.mid}
                        y1={clockGeom.pad}
                        y2={clockGeom.S - clockGeom.pad}
                        stroke="rgba(255,255,255,0.28)"
                        strokeWidth="1.2"
                      />

                      <text
                        x={clockGeom.pad + 8}
                        y={clockGeom.pad + 16}
                        fontSize="9.8"
                        fontWeight="700"
                        fill={ROSE_HEX}
                      >
                        {isTw ? '弱增長 · 高成本' : isZh ? '弱增长 · 高成本' : 'Soft / Costly'}
                      </text>
                      <text
                        x={clockGeom.S - clockGeom.pad - 8}
                        y={clockGeom.pad + 16}
                        textAnchor="end"
                        fontSize="9.8"
                        fontWeight="700"
                        fill={GOLD_HEX}
                      >
                        {isTw ? '景氣偏熱' : isZh ? '景气偏热' : 'Overheat'}
                      </text>
                      <text
                        x={clockGeom.pad + 8}
                        y={clockGeom.S - clockGeom.pad - 8}
                        fontSize="9.8"
                        fontWeight="700"
                        fill={ICE_HEX}
                      >
                        {isTw ? '低物價築底' : isZh ? '低物价筑底' : 'Bottoming'}
                      </text>
                      <text
                        x={clockGeom.S - clockGeom.pad - 8}
                        y={clockGeom.S - clockGeom.pad - 8}
                        textAnchor="end"
                        fontSize="9.8"
                        fontWeight="700"
                        fill={EMERALD_HEX}
                      >
                        {isTw ? '溫和復甦' : isZh ? '温和复苏' : 'Recovery'}
                      </text>

                      <text
                        x={clockGeom.mid}
                        y={clockGeom.S - 8}
                        textAnchor="middle"
                        fontSize="9.5"
                        fill="rgba(203,213,225,0.75)"
                      >
                        {isZh ? '增长动能 →' : 'Growth →'}
                      </text>
                      <text
                        transform={`translate(12, ${clockGeom.mid}) rotate(-90)`}
                        textAnchor="middle"
                        fontSize="9.5"
                        fill="rgba(203,213,225,0.75)"
                      >
                        {isZh ? '价格水平 →' : 'Prices →'}
                      </text>

                      <path
                        d={clockGeom.pathD}
                        fill="none"
                        stroke={GOLD_HEX}
                        strokeWidth="2.2"
                        strokeDasharray="4 4"
                        className="panorama-dash-flow"
                      />
                      {clockGeom.trail.map((pt, i) => {
                        const op = 0.35 + (i / Math.max(1, clockGeom.trail.length - 1)) * 0.65;
                        return (
                          <g key={`${pt.label}-${i}`}>
                            {pt.isLatest && (
                              <circle
                                cx={pt.x}
                                cy={pt.y}
                                r="10"
                                fill={GOLD_HEX}
                                className="panorama-pulse-ring"
                              />
                            )}
                            <circle
                              cx={pt.x}
                              cy={pt.y}
                              r={pt.isLatest ? 5.8 : 3.2}
                              fill={pt.isLatest ? '#FFFFFF' : GOLD_HEX}
                              fillOpacity={op}
                              stroke={pt.isLatest ? GOLD_HEX : '#05080F'}
                              strokeWidth={pt.isLatest ? 2.2 : 1}
                            />
                            {(pt.isLatest || i === 0) && (
                              <text
                                x={pt.x}
                                y={pt.y - 10}
                                textAnchor="middle"
                                fontSize="9.5"
                                fontWeight="700"
                                fill="#FFFFFF"
                              >
                                {pt.label}
                              </text>
                            )}
                          </g>
                        );
                      })}
                    </svg>
                  </div>
                )}

                <div className="min-h-[18px] text-center text-[10.5px] text-slate-300 tabular-nums">
                  {heroVisual === 'balance' ? (
                    <span className="text-slate-300">
                      {isZh
                        ? `均衡点位于潜在产出左侧即存在缺口 · 估算乘数 ${blanchard.fiscalMultiplierRange}`
                        : `Left of potential = unused slack · Est. multiplier ${blanchard.fiscalMultiplierRange}`}
                    </span>
                  ) : heroVisual === 'radar' ? (
                    focusedSector ? (
                      <>
                        <span className="font-semibold text-white">{focusedSector.label}</span>
                        <span className="mx-1.5 text-white/30">·</span>
                        <span>{focusedSector.latestDisplay}</span>
                        <span className="mx-1.5 text-white/30">·</span>
                        <span style={{ color: GOLD_HEX }}>{focusedSector.percentileText}</span>
                      </>
                    ) : (
                      <span className="text-slate-400">
                        {isZh ? '点击或悬停雷达顶点查看分项解读' : 'Hover or tap radar points'}
                      </span>
                    )
                  ) : (
                    <span className="text-slate-300">
                      {isZh
                        ? `近6期轨迹 · 当前象限「${report.cycleQuadrantLabel}」`
                        : `Last 6 periods · ${report.cycleQuadrantLabel}`}
                    </span>
                  )}
                </div>
              </div>
            </section>

            {/* Interactive 4-Act Deep Briefing Stage */}
            <section className="panorama-rise-3 rounded-2xl bg-white/[0.035] border border-white/10 p-3.5 sm:p-5 landscape:p-3 space-y-4 landscape:space-y-2.5 landscape:col-span-7 landscape:min-h-0 landscape:flex landscape:flex-col landscape:overflow-hidden">
              <div className="shrink-0 flex flex-wrap items-center justify-between gap-2.5 border-b border-white/10 pb-3 landscape:pb-2">
                <div
                  role="tablist"
                  aria-label={isZh ? '经济全景章节' : 'Briefing Acts'}
                  className="flex items-center gap-1 p-1 rounded-full bg-white/[0.06] border border-white/10 overflow-x-auto no-scrollbar max-w-full"
                >
                  {tabs.map((tab) => {
                    const active = activeAct === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => setActiveAct(tab.id)}
                        className={`px-3 py-1.5 rounded-full text-[11.5px] sm:text-xs font-semibold whitespace-nowrap shrink-0 transition-all cursor-pointer inline-flex items-center gap-1.5 ${
                          active
                            ? 'bg-white/15 text-white border border-white/20 shadow-xs'
                            : 'text-slate-300 hover:text-white border border-transparent'
                        }`}
                      >
                        <span className="font-mono text-[10px] opacity-75">{tab.num}</span>
                        <span>{tab.label}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="hidden md:flex landscape:hidden items-center gap-1.5 text-[11px] text-slate-400">
                  <ShieldAlert className="w-3.5 h-3.5 text-amber-400/90 shrink-0" />
                  <span className="truncate max-w-[380px]">{report.keyRiskLine}</span>
                </div>
              </div>

              <div className="landscape:flex-1 landscape:min-h-0 landscape:overflow-y-auto landscape:pe-1 space-y-4">
                {/* ACT 1: 中国格局 */}
                {activeAct === 'diagnosis' && (
                  <div className="panorama-act-in space-y-4">
                    {/* 3 Core Macro Balances */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      {blanchard.equationStrip.map((eq) => (
                        <div
                          key={eq.id}
                          className="rounded-xl bg-black/30 border border-white/10 p-3 space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className="text-[11px] font-bold tracking-wide"
                              style={{ color: eq.accentHex }}
                            >
                              {eq.code}
                            </span>
                            <span className="font-mono text-sm font-extrabold tabular-nums text-white">
                              {eq.valueText}
                            </span>
                          </div>
                          <div className="text-[10px] font-mono text-slate-400">{eq.formula}</div>
                          <div className="text-[11px] font-semibold text-slate-100 leading-snug">
                            {eq.headline}
                          </div>
                          <div className="text-[10px] text-slate-400 leading-snug">{eq.note}</div>
                        </div>
                      ))}
                    </div>

                    {/* Dual Blanchard × Sargent Thesis */}
                    <div className="rounded-xl bg-white/[0.03] border-s-2 border-[#D9B068] border-y border-e border-y-white/10 border-e-white/10 px-3.5 py-2.5 space-y-1.5">
                      <p className="text-[11.5px] text-slate-200 leading-relaxed">
                        {blanchard.twoFacts[0]}
                      </p>
                      <p className="text-[11.5px] text-slate-200 leading-relaxed">
                        {blanchard.twoFacts[1]}
                      </p>
                      <p className="text-[11px] text-amber-200/95 font-medium pt-1 border-t border-white/[0.07]">
                        {blanchard.centralTradeoff}
                      </p>
                    </div>

                    {/* China Today (Dec 2026) vs China Tomorrow (10Y Window) */}
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs px-0.5">
                        <span className="font-bold text-white inline-flex items-center gap-1.5">
                          <Target className="w-3.5 h-3.5 text-[#D9B068] shrink-0" />
                          {isTw
                            ? '今天的中國與未來的中國：結構撕裂中的動能換擋'
                            : isZh
                            ? '今天的中国与未来的中国：结构撕裂中的动能换挡'
                            : 'China Today & Ahead: Transition Under Strain'}
                        </span>
                        <span className="text-[10px] text-slate-400">
                          {isTw
                            ? '2026年12月雙重敘事 · 十年躍遷窗口'
                            : isZh
                            ? '2026年12月双重叙事 · 十年跃迁窗口'
                            : 'Dec 2026 · 10-year window'}
                        </span>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                        {blanchard.chinaDualNarrative.map((ch) => (
                          <div
                            key={ch.id}
                            className="rounded-xl bg-black/30 border border-white/10 p-3.5 space-y-2 flex flex-col justify-between"
                          >
                            <div className="space-y-2">
                              <div className="flex items-center justify-between gap-2">
                                <span
                                  className="text-[10px] font-bold tracking-wide"
                                  style={{ color: ch.accentHex }}
                                >
                                  {ch.eraTag}
                                </span>
                              </div>
                              <h3 className="text-[13px] font-bold text-white leading-snug">
                                {ch.title}
                              </h3>
                              <ul className="space-y-1.5 text-[10.5px] text-slate-300 leading-relaxed list-disc ps-4">
                                {ch.bullets.map((b, bi) => (
                                  <li key={bi}>{b}</li>
                                ))}
                              </ul>
                            </div>
                            <div
                              className="text-[10px] font-medium pt-1.5 border-t border-white/[0.08] leading-snug"
                              style={{ color: ch.accentHex }}
                            >
                              {ch.constraintLine}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Sectoral Financial Balances Hard Identity: (S−I) + (T−G) ≡ (X−M) */}
                    <div className="rounded-xl bg-black/30 border border-white/10 p-3.5 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-bold text-white inline-flex items-center gap-1.5">
                          <Scale className="w-3.5 h-3.5 text-[#7DD3FC] shrink-0" />
                          {isTw
                            ? '戈德利部門收支恆等式：強制配平約束'
                            : isZh
                            ? '戈德利部门收支恒等式：强制配平约束'
                            : 'Godley Sectoral Balances Identity'}
                        </span>
                        <span className="font-mono text-[10.5px] text-[#7DD3FC]">
                          (S−I) + (T−G) ≡ (X−M)
                        </span>
                      </div>
                      <p className="text-[10.5px] text-slate-300 leading-snug">
                        {blanchard.accountingHeadline}
                      </p>
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                        {blanchard.accountingFlow.map((item) => (
                          <div
                            key={item.id}
                            className="rounded-lg bg-white/[0.035] border border-white/[0.08] p-2.5 space-y-1.5 flex flex-col justify-between"
                          >
                            <div className="space-y-1">
                              <div className="flex items-center justify-between gap-1 text-[11px]">
                                <span className="font-bold text-white">{item.label}</span>
                                <span
                                  className="font-mono text-[9.5px] font-bold shrink-0"
                                  style={{ color: item.accentHex }}
                                >
                                  {item.formula}
                                </span>
                              </div>
                              <div className="h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
                                <div
                                  className="h-full rounded-full transition-all duration-700"
                                  style={{
                                    width: `${item.pressureLevel * progress}%`,
                                    backgroundColor: item.accentHex,
                                  }}
                                />
                              </div>
                              <div
                                className="text-[9.5px] font-semibold"
                                style={{ color: item.accentHex }}
                              >
                                {item.stanceTag}
                              </div>
                            </div>
                            <p className="text-[10px] text-slate-300 leading-snug">
                              {item.reading}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Aggregate vs Micro Reality Gap */}
                    <div className="rounded-xl bg-black/28 border border-white/10 p-3 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-bold text-white">
                          {isTw
                            ? '總量指標 vs. 微觀真實體感'
                            : isZh
                            ? '总量指标 vs. 微观真实体感'
                            : 'Aggregate Indicators vs. Micro Reality'}
                        </span>
                        <span
                          className="font-mono text-[10.5px] font-bold"
                          style={{
                            color: blanchard.macroMicroGap >= 12 ? ROSE_HEX : EMERALD_HEX,
                          }}
                        >
                          {blanchard.macroMicroLabel} ({blanchard.macroMicroGap > 0 ? '+' : ''}
                          {blanchard.macroMicroGap})
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-[10.5px] tabular-nums">
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-slate-300">
                            <span>
                              {isTw ? '宏觀總量溫度' : isZh ? '宏观总量温度' : 'Macro Aggregate'}
                            </span>
                            <span className="font-mono font-bold text-white">
                              {blanchard.macroTempScore}/100
                            </span>
                          </div>
                          <div className="h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
                            <div
                              className="h-full rounded-full transition-all duration-700"
                              style={{
                                width: `${blanchard.macroTempScore * progress}%`,
                                backgroundColor: GOLD_HEX,
                              }}
                            />
                          </div>
                        </div>
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-slate-300">
                            <span>
                              {isTw ? '微觀體感溫度' : isZh ? '微观体感温度' : 'Micro Feeling'}
                            </span>
                            <span className="font-mono font-bold text-white">
                              {blanchard.microTempScore}/100
                            </span>
                          </div>
                          <div className="h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
                            <div
                              className="h-full rounded-full transition-all duration-700"
                              style={{
                                width: `${blanchard.microTempScore * progress}%`,
                                backgroundColor: ROSE_HEX,
                              }}
                            />
                          </div>
                        </div>
                      </div>
                      <p className="text-[10.5px] text-slate-300 leading-snug">
                        {blanchard.macroMicroNote}
                      </p>
                    </div>

                    {/* 8-Dimension Calibrated Diagnostic */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-x-7 gap-y-2.5">
                      {report.sectors.map((s) => {
                        const widthPct = Math.round(s.score * progress);
                        const deltaColor = getSignColor(s.deltaSign);
                        return (
                          <div
                            key={s.id}
                            className="py-1.5 border-b border-white/[0.06] space-y-1.5"
                          >
                            <div className="flex items-baseline justify-between gap-2 text-xs tabular-nums">
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="font-semibold text-white shrink-0">{s.label}</span>
                                <span className="text-slate-400 truncate text-[10.5px]">
                                  {s.latestDisplay}
                                </span>
                              </div>
                              <div className="flex items-center gap-2 shrink-0 font-mono text-[10px]">
                                <span className="text-slate-400">{s.percentileText}</span>
                                <span className="font-semibold" style={{ color: deltaColor }}>
                                  {s.deltaText}
                                </span>
                              </div>
                            </div>

                            <div className="h-1.5 w-full rounded-full bg-white/[0.08] overflow-hidden">
                              <div
                                className="h-full rounded-full transition-all duration-700"
                                style={{
                                  width: `${widthPct}%`,
                                  background: `linear-gradient(90deg, ${hexToRgba(s.accentHex, 0.55)}, ${s.accentHex})`,
                                }}
                              />
                            </div>

                            <p className="text-[11px] text-slate-300 leading-snug">{s.summary}</p>
                          </div>
                        );
                      })}
                    </div>

                    {/* Investment Breakdown + 4 Core Spreads */}
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 pt-0.5">
                      <div className="lg:col-span-6 rounded-xl bg-black/25 border border-white/10 p-3.5 space-y-2.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-bold text-white">
                            {isTw
                              ? '資本開支結構拆解'
                              : isZh
                              ? '资本开支结构拆解'
                              : 'Investment Composition'}
                          </span>
                          <span className="text-[10px] font-mono text-rose-300">
                            {isZh ? '损耗指数' : 'Erosion'} {blanchard.scarringIndex}/100 ·{' '}
                            {blanchard.scarringLabel}
                          </span>
                        </div>
                        <div className="space-y-2">
                          {report.faiEngines.map((eng) => {
                            const pct =
                              Math.min(48, (Math.abs(eng.value) / maxAbsFai) * 48) * progress;
                            const isNeg = eng.value < 0;
                            return (
                              <div
                                key={eng.id}
                                className="grid grid-cols-12 items-center gap-2 text-[11px] tabular-nums"
                              >
                                <div className="col-span-4 min-w-0">
                                  <div className="font-semibold text-slate-200 truncate">
                                    {eng.label}
                                  </div>
                                  <div className="text-[9.5px] text-slate-500 truncate">
                                    {eng.role}
                                  </div>
                                </div>
                                <div className="col-span-6 relative h-3 rounded bg-white/[0.06] overflow-hidden">
                                  <div className="absolute left-1/2 top-0 bottom-0 w-px bg-white/25" />
                                  <div
                                    className="absolute top-0.5 bottom-0.5 rounded-sm transition-all duration-700"
                                    style={{
                                      left: isNeg ? `${50 - pct}%` : '50%',
                                      width: `${pct}%`,
                                      backgroundColor: eng.color,
                                    }}
                                  />
                                </div>
                                <div
                                  className="col-span-2 text-end font-mono font-bold"
                                  style={{ color: isNeg ? palette.down.hex : palette.up.hex }}
                                >
                                  {eng.value > 0 ? '+' : ''}
                                  {eng.value.toFixed(1)}%
                                </div>
                              </div>
                            );
                          })}
                        </div>
                        <p className="text-[10px] text-slate-400 pt-1 border-t border-white/[0.06]">
                          {blanchard.okunNote}
                        </p>
                      </div>

                      <div className="lg:col-span-6 grid grid-cols-2 gap-2.5">
                        {report.spreads.map((sp) => (
                          <div
                            key={sp.id}
                            className="rounded-xl bg-black/25 border border-white/10 p-3 space-y-1 flex flex-col justify-between"
                          >
                            <div className="flex items-baseline justify-between gap-1">
                              <span className="text-[10px] font-medium text-slate-400 truncate">
                                {sp.label}
                              </span>
                              <span
                                className="text-[13px] font-extrabold font-mono tabular-nums shrink-0"
                                style={{ color: getSignColor(sp.sign) }}
                              >
                                {sp.valueText}
                              </span>
                            </div>
                            <div className="text-[10.5px] font-semibold text-white leading-snug">
                              {sp.interpretation}
                            </div>
                            <div className="text-[9.5px] text-slate-400 leading-snug">
                              {sp.implication}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Four Critical Dashboard Missing Indicators (2×2 symmetric grid) */}
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs px-0.5">
                        <span className="font-bold text-white inline-flex items-center gap-1.5">
                          <Layers className="w-3.5 h-3.5 text-[#7DD3FC] shrink-0" />
                          {isTw
                            ? '四大關鍵數據盲區補完：看懂月度報表沒說的事'
                            : isZh
                            ? '四大关键数据盲区补完：看懂月度报表没说的事'
                            : '4 Critical Data Blind Spots Beyond Monthly Rows'}
                        </span>
                        <span className="text-[10px] text-slate-400">
                          {isTw
                            ? '財政彈藥 · 市場活力 · 家庭財富 · 新質底牌'
                            : isZh
                            ? '财政弹药 · 市场活力 · 家庭财富 · 新质底牌'
                            : 'Fiscal · Private · Wealth · Mix'}
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {blanchard.missingDataPillars.map((mp) => (
                          <div
                            key={mp.id}
                            className="rounded-xl bg-white/[0.03] border border-white/10 p-3 space-y-1.5 flex flex-col justify-between"
                          >
                            <div className="space-y-1">
                              <div className="flex items-center justify-between gap-2">
                                <span
                                  className="text-[10px] font-bold tracking-wide"
                                  style={{ color: mp.accentHex }}
                                >
                                  {mp.badge}
                                </span>
                              </div>
                              <div className="text-[12px] font-bold text-white leading-snug">
                                {mp.title}
                              </div>
                              <div className="text-[10px] font-mono text-slate-300/90 leading-snug">
                                {mp.metrics}
                              </div>
                            </div>
                            <p className="text-[10px] text-slate-400 leading-snug pt-1 border-t border-white/[0.06]">
                              {mp.whyCritical}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {/* ACT 2: 中美博弈 */}
                {activeAct === 'transmission' && (
                  <div className="panorama-act-in space-y-4">
                    {/* US-China Today (Dec 2026) */}
                    <div className="rounded-xl bg-black/30 border border-white/10 p-3.5 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-bold text-white inline-flex items-center gap-1.5">
                          <Scale className="w-3.5 h-3.5 text-[#D9B068] shrink-0" />
                          {isTw
                            ? '今天的中美：互補的恆等式 vs. 排斥的政治意志'
                            : isZh
                            ? '今天的中美：互补的恒等式 vs. 排斥的政治意志'
                            : 'US–China Today: Accounting Symbiosis vs. Politics'}
                        </span>
                        <span className="font-mono text-[10px] text-[#7DD3FC] tabular-nums">
                          {`US 10Y ${report.liveUs10y.toFixed(2)}% · CN 10Y ${report.liveCn10y.toFixed(2)}% · ${report.liveUsCnSpreadBps} bps`}
                        </span>
                      </div>
                      <p className="text-[10.5px] text-amber-200/95 leading-relaxed">
                        {blanchard.usChinaTodayHeadline}
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {blanchard.usChinaMatrix.map((c) => (
                          <div
                            key={c.id}
                            className="rounded-lg bg-white/[0.035] border border-white/[0.08] p-3 space-y-1.5 flex flex-col justify-between"
                          >
                            <div className="space-y-1">
                              <div className="flex items-center justify-between gap-2">
                                <span
                                  className="text-xs font-bold"
                                  style={{ color: c.accentHex }}
                                >
                                  {c.country}
                                </span>
                                <span className="text-[9.5px] font-semibold text-slate-300 shrink-0">
                                  {c.balanceTag}
                                </span>
                              </div>
                              <div className="text-[10px] font-mono text-white/90">
                                {c.keyStats}
                              </div>
                            </div>
                            <p className="text-[10.5px] text-slate-300 leading-snug pt-1 border-t border-white/[0.06]">
                              {c.reading}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* US-China Future: 3 Structural Escalations (3-col symmetric grid) */}
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs px-0.5">
                        <span className="font-bold text-white inline-flex items-center gap-1.5">
                          <GitBranch className="w-3.5 h-3.5 text-[#2EB89A] shrink-0" />
                          {isTw
                            ? '未來的中美：從關稅摩擦升級為「AI 算力 × 物理能源」硬約束競賽'
                            : isZh
                            ? '未来的中美：从关税摩擦升级为“AI 算力 × 物理能源”硬约束竞赛'
                            : 'US–China Ahead: Three Structural Escalations'}
                        </span>
                        <span className="text-[10px] text-slate-400">
                          {isZh ? '转口版图 · 电力与矿产 · ROI大考' : 'Reroute · Power · ROI'}
                        </span>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                        {blanchard.usChinaFuture.map((vec) => (
                          <div
                            key={vec.id}
                            className="rounded-xl bg-black/28 border border-white/10 p-3 space-y-1.5 flex flex-col justify-between"
                          >
                            <div className="space-y-1">
                              <span
                                className="font-mono text-[10px] font-bold"
                                style={{ color: vec.accentHex }}
                              >
                                {vec.num}
                              </span>
                              <div className="text-[11.5px] font-bold text-white leading-snug">
                                {vec.title}
                              </div>
                              <p className="text-[10px] text-slate-300 leading-snug">
                                {vec.summary}
                              </p>
                            </div>
                            <div
                              className="text-[9.5px] font-semibold pt-1.5 border-t border-white/[0.06] leading-snug"
                              style={{ color: vec.accentHex }}
                            >
                              {vec.hardConstraint}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Driver Decomposition */}
                    <div className="rounded-xl bg-black/28 border border-white/10 p-3.5 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold text-white">
                          {isTw
                            ? '週期驅動力分解：內需 · 成本 · 外需'
                            : isZh
                            ? '周期驱动力分解：内需 · 成本 · 外需'
                            : 'Cycle Drivers: Demand · Costs · External'}
                        </span>
                        <span className="text-[10px] text-slate-400">
                          {isZh ? '相对波动权重占比' : 'Relative shock share'}
                        </span>
                      </div>

                      <div className="h-2.5 w-full rounded-full overflow-hidden flex bg-white/[0.06]">
                        {blanchard.shocks.map((sh) => (
                          <div
                            key={sh.id}
                            className="h-full transition-all duration-700"
                            style={{
                              width: `${sh.sharePct * progress}%`,
                              backgroundColor: sh.accentHex,
                            }}
                          />
                        ))}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        {blanchard.shocks.map((sh) => (
                          <div
                            key={sh.id}
                            className="rounded-lg bg-white/[0.035] border border-white/[0.08] p-2.5 space-y-1"
                          >
                            <div className="flex items-center justify-between gap-1 text-[11px]">
                              <span className="font-bold text-white truncate">{sh.label}</span>
                              <span
                                className="font-mono font-bold shrink-0"
                                style={{ color: sh.accentHex }}
                              >
                                {sh.sharePct}%
                              </span>
                            </div>
                            <div className="flex items-center justify-between text-[10px]">
                              <span style={{ color: sh.accentHex }} className="font-semibold">
                                {sh.directionLabel}
                              </span>
                              <span className="text-slate-300 font-mono">
                                {sh.impulse >= 0 ? '+' : ''}
                                {sh.impulse.toFixed(2)}
                              </span>
                            </div>
                            <div className="text-[9.5px] text-slate-400 leading-tight">
                              {sh.driverNote}
                            </div>
                          </div>
                        ))}
                      </div>

                      <p className="text-[11px] text-slate-200 leading-snug pt-0.5">
                        {blanchard.dominantShockHeadline}
                      </p>
                    </div>

                    {/* Four Core Economic Sectors */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-xs px-0.5">
                        <span className="font-bold text-white">
                          {isTw
                            ? '四大部門資產負債表與行為約束'
                            : isZh
                            ? '四大部门资产负债表与行为约束'
                            : 'Four Sectors & Behavioral Constraints'}
                        </span>
                        <span className="text-[10px] text-slate-400">
                          {isZh ? '居民 · 企业 · 银行 · 财政' : 'Households · Firms · Banks · Gov'}
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {blanchard.microAgents.map((ag) => (
                          <div
                            key={ag.id}
                            className="rounded-xl bg-white/[0.035] border border-white/10 p-3 space-y-1.5"
                          >
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="font-bold text-white shrink-0">{ag.agent}</span>
                                <span
                                  className="text-[9.5px] font-medium px-1.5 py-0.5 rounded bg-white/[0.06] truncate"
                                  style={{ color: ag.accentHex }}
                                >
                                  {ag.tag}
                                </span>
                              </div>
                              <span
                                className="font-mono text-[10.5px] font-bold shrink-0"
                                style={{ color: ag.accentHex }}
                              >
                                {ag.tempScore}/100
                              </span>
                            </div>
                            <div className="h-1 w-full rounded-full bg-white/[0.08] overflow-hidden">
                              <div
                                className="h-full rounded-full transition-all duration-700"
                                style={{
                                  width: `${ag.tempScore * progress}%`,
                                  backgroundColor: ag.accentHex,
                                }}
                              />
                            </div>
                            <div className="text-[10px] text-slate-300">
                              <span className="font-mono">{ag.headlineMetric}</span> · {ag.friction}
                            </div>
                            <p className="text-[10.5px] text-slate-300 leading-snug">
                              {ag.diagnosis}
                            </p>
                            <div className="text-[10px] text-sky-300/95 pt-1 border-t border-white/[0.06]">
                              {isZh ? '核心抓手：' : 'Key lever: '}
                              {ag.lever}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Cross-Sectional Micro Cleavage Matrix */}
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between text-xs px-0.5">
                        <span className="font-bold text-white inline-flex items-center gap-1.5">
                          <GitBranch className="w-3.5 h-3.5 text-[#D9B068] shrink-0" />
                          {isTw
                            ? '微觀異質性斷裂：打破「平均值」幻覺'
                            : isZh
                            ? '微观异质性断裂：打破“平均值”幻觉'
                            : 'Cross-Sectional Cleavages Beyond Averages'}
                        </span>
                        <span className="text-[10px] text-slate-400">
                          {isZh ? '分层承压 · 非对称冲击' : 'Asymmetric incidence'}
                        </span>
                      </div>
                      <div className="grid grid-cols-1 gap-2.5">
                        {blanchard.microCleavages.map((grp) => (
                          <div
                            key={grp.id}
                            className="rounded-xl bg-black/28 border border-white/10 p-3 space-y-2"
                          >
                            <div className="flex flex-wrap items-baseline justify-between gap-2">
                              <span
                                className="text-[11.5px] font-bold"
                                style={{ color: grp.accentHex }}
                              >
                                {grp.title}
                              </span>
                              <span className="text-[10px] text-slate-400">{grp.subtitle}</span>
                            </div>
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                              {grp.segments.map((seg) => (
                                <div
                                  key={seg.cohort}
                                  className="rounded-lg bg-white/[0.03] border border-white/[0.07] p-2.5 space-y-1"
                                >
                                  <div className="flex items-center justify-between gap-1 text-[10.5px]">
                                    <span className="font-bold text-white truncate">
                                      {seg.cohort}
                                    </span>
                                    <span
                                      className="text-[9px] font-semibold shrink-0"
                                      style={{ color: getSignColor(seg.effectSign) }}
                                    >
                                      {seg.effectTag}
                                    </span>
                                  </div>
                                  <p className="text-[10px] text-slate-300 leading-snug">
                                    {seg.mechanism}
                                  </p>
                                </div>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* 5 Structural Transmission Links */}
                    {selectedLink && (
                      <>
                        <div className="grid grid-cols-1 gap-2">
                          {report.transmissions.map((link) => {
                            const active = selectedLink.id === link.id;
                            const stColor = getStatusColor(link.status);
                            return (
                              <button
                                key={link.id}
                                type="button"
                                onClick={() => setSelectedLinkId(link.id)}
                                className={`w-full text-start rounded-xl border px-3.5 py-2.5 transition-all cursor-pointer ${
                                  active
                                    ? 'bg-white/[0.08] border-[#D9B068]/60'
                                    : 'bg-black/20 border-white/10 hover:bg-white/[0.05]'
                                }`}
                              >
                                <div className="grid grid-cols-12 items-center gap-2">
                                  <div className="col-span-4 min-w-0">
                                    <div className="flex items-center gap-1.5">
                                      <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-white/[0.08] text-slate-300 shrink-0">
                                        {link.channelTag}
                                      </span>
                                      <span className="text-xs font-bold text-white truncate">
                                        {link.fromLabel}
                                      </span>
                                    </div>
                                    <div className="text-[10px] font-mono text-slate-400 mt-0.5">
                                      {link.fromVal}
                                    </div>
                                  </div>

                                  <div className="col-span-4 flex flex-col items-center gap-1">
                                    <span
                                      className="text-[10px] font-bold"
                                      style={{ color: stColor }}
                                    >
                                      {link.statusLabel}
                                    </span>
                                    <svg
                                      viewBox="0 0 120 12"
                                      className="w-full h-3 overflow-visible"
                                    >
                                      <line
                                        x1="0"
                                        x2="112"
                                        y1="6"
                                        y2="6"
                                        stroke={stColor}
                                        strokeWidth="2"
                                        strokeDasharray={
                                          link.status === 'flowing' ? '6 5' : '3 5'
                                        }
                                        className={
                                          link.status === 'flowing'
                                            ? 'panorama-dash-flow'
                                            : undefined
                                        }
                                      />
                                      <polygon points="112,2 120,6 112,10" fill={stColor} />
                                    </svg>
                                    <span className="text-[9.5px] font-mono text-slate-400">
                                      {link.spreadText}
                                    </span>
                                  </div>

                                  <div className="col-span-4 text-end min-w-0">
                                    <div className="text-xs font-bold text-white truncate">
                                      {link.toLabel}
                                    </div>
                                    <div className="text-[10px] font-mono text-slate-400 mt-0.5">
                                      {link.toVal}
                                    </div>
                                  </div>
                                </div>
                              </button>
                            );
                          })}
                        </div>

                        {/* Transmission Deep Dive */}
                        <div className="rounded-xl bg-black/30 border-s-2 border-[#D9B068] border-y border-e border-y-white/10 border-e-white/10 p-3.5 space-y-1.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-sm font-bold text-white">
                              {selectedLink.fromLabel} → {selectedLink.toLabel}
                            </span>
                            <span
                              className="text-[11px] font-bold font-mono"
                              style={{ color: getStatusColor(selectedLink.status) }}
                            >
                              {selectedLink.statusLabel} · {selectedLink.spreadText}
                            </span>
                          </div>
                          <p className="text-xs sm:text-[12.5px] text-slate-200 leading-relaxed">
                            {selectedLink.mechanism}
                          </p>
                          <div className="text-[10.5px] text-sky-300/95 font-medium">
                            {selectedLink.parameterHint}
                          </div>
                          <div className="text-[10.5px] text-amber-300/95 font-medium">
                            {isZh ? '修复确认信号：' : 'Confirmation trigger: '}
                            {selectedLink.watchTrigger}
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                )}

                {/* ACT 3: 世界新局 */}
                {activeAct === 'forecast' && (
                  <div className="panorama-act-in space-y-4">
                    {/* World Today (Dec 2026) & Tomorrow (2027-2030) */}
                    <div className="rounded-xl bg-black/30 border border-white/10 p-3.5 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-bold text-white inline-flex items-center gap-1.5">
                          <Globe2 className="w-3.5 h-3.5 text-[#D9B068] shrink-0" />
                          {isTw
                            ? '今天的世界與明天的世界：效率時代落幕，安全與物理時代開啟'
                            : isZh
                            ? '今天的世界与明天的世界：效率时代落幕，安全与物理时代开启'
                            : 'World 2026–2030: Security, Physics & Fiscal Dominance'}
                        </span>
                        <span className="font-mono text-[10px] text-amber-200/90">
                          1991–2020 → 2026+
                        </span>
                      </div>
                      <p className="text-[10.5px] text-slate-200 leading-relaxed border-s-2 border-[#D9B068] ps-2.5">
                        {blanchard.worldEraShiftLine}
                      </p>

                      {/* 2×2 Price Signals & Macro Regime Benchmarks */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {blanchard.worldSignals.map((ws) => (
                          <div
                            key={ws.id}
                            className="rounded-lg bg-white/[0.035] border border-white/[0.08] p-2.5 space-y-1 flex flex-col justify-between"
                          >
                            <div className="space-y-0.5">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[10px] font-medium text-slate-400">
                                  {ws.metric}
                                </span>
                                <span
                                  className="font-mono text-xs font-extrabold tabular-nums shrink-0"
                                  style={{ color: ws.accentHex }}
                                >
                                  {ws.priceTag}
                                </span>
                              </div>
                              <div className="text-[11.5px] font-bold text-white leading-snug">
                                {ws.title}
                              </div>
                            </div>
                            <p className="text-[10px] text-slate-300 leading-snug pt-1 border-t border-white/[0.06]">
                              {ws.reading}
                            </p>
                          </div>
                        ))}
                      </div>

                      {/* 3-col Irreversible Global Rebalancing Divisions */}
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                        {blanchard.worldDivisions.map((wd) => (
                          <div
                            key={wd.id}
                            className="rounded-lg bg-black/25 border border-white/[0.08] p-2.5 space-y-1"
                          >
                            <div
                              className="text-[9.5px] font-bold tracking-wide"
                              style={{ color: wd.accentHex }}
                            >
                              {wd.regionTag}
                            </div>
                            <div className="text-[11px] font-bold text-white leading-snug">
                              {wd.title}
                            </div>
                            <p className="text-[10px] text-slate-300 leading-snug">{wd.summary}</p>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Interactive Fan Cone + 3 Scenarios */}
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
                      <div className="lg:col-span-7 flex flex-col gap-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1">
                            {FORECAST_KEYS.map((k) => {
                              const s = report.forecastSeries[k];
                              const active = k === forecastKey;
                              return (
                                <button
                                  key={k}
                                  type="button"
                                  onClick={() => {
                                    setForecastKey(k);
                                    setHoverForecastIdx(null);
                                  }}
                                  className={`px-2.5 py-1 rounded-full text-[10.5px] font-semibold whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                                    active
                                      ? 'bg-white/15 text-white border border-white/20'
                                      : 'bg-white/[0.04] text-slate-400 hover:text-white border border-white/10'
                                  }`}
                                >
                                  {s.label}
                                </button>
                              );
                            })}
                          </div>
                          <span className="text-[10.5px] font-mono text-slate-300 tabular-nums">
                            {activeFanPt.stepLabel}:{' '}
                            <strong className="text-white">
                              {activeFanPt.base.toFixed(activeSeries.decimals)}
                              {activeSeries.unit}
                            </strong>
                            {activeFanPt.isForecast && (
                              <span className="text-slate-400 ms-1">
                                [{activeFanPt.low.toFixed(activeSeries.decimals)} ~{' '}
                                {activeFanPt.high.toFixed(activeSeries.decimals)}]
                              </span>
                            )}
                          </span>
                        </div>

                        <div className="rounded-xl bg-black/28 border border-white/10 p-2.5">
                          <svg
                            ref={fanSvgRef}
                            viewBox={`0 0 ${fanGeom.W} ${fanGeom.H}`}
                            className="w-full h-[205px] overflow-visible touch-none cursor-crosshair"
                            onPointerDown={handleFanPointer}
                            onPointerMove={handleFanPointer}
                          >
                            <defs>
                              <linearGradient id="fanConeFill" x1="0" y1="0" x2="1" y2="0">
                                <stop offset="0%" stopColor={GOLD_HEX} stopOpacity="0.32" />
                                <stop offset="100%" stopColor={ICE_HEX} stopOpacity="0.14" />
                              </linearGradient>
                            </defs>

                            {fanGeom.zeroLineY !== null && (
                              <g>
                                <line
                                  x1={fanGeom.padL}
                                  x2={fanGeom.W - fanGeom.padR}
                                  y1={fanGeom.zeroLineY}
                                  y2={fanGeom.zeroLineY}
                                  stroke="rgba(46,184,154,0.45)"
                                  strokeDasharray="4 4"
                                />
                                <text
                                  x={fanGeom.W - fanGeom.padR - 2}
                                  y={fanGeom.zeroLineY - 4}
                                  textAnchor="end"
                                  fontSize="9"
                                  fill={EMERALD_HEX}
                                >
                                  {forecastKey === 'r_minus_g'
                                    ? isZh
                                      ? '0 线（利率 = 增速）'
                                      : '0 (r = g)'
                                    : '0'}
                                </text>
                              </g>
                            )}

                            <line
                              x1={fanGeom.forecastX}
                              x2={fanGeom.forecastX}
                              y1={fanGeom.padT}
                              y2={fanGeom.H - fanGeom.padB}
                              stroke="rgba(255,255,255,0.2)"
                              strokeDasharray="3 4"
                            />
                            <text
                              x={fanGeom.forecastX + 6}
                              y={fanGeom.padT + 10}
                              fontSize="9.5"
                              fill="rgba(217,176,104,0.85)"
                            >
                              {isZh ? '条件分布区间 →' : 'Conditional range →'}
                            </text>

                            {fanGeom.yTicks.map((t, i) => (
                              <g key={i}>
                                <line
                                  x1={fanGeom.padL}
                                  x2={fanGeom.W - fanGeom.padR}
                                  y1={t.y}
                                  y2={t.y}
                                  stroke="rgba(255,255,255,0.08)"
                                />
                                <text
                                  x={fanGeom.padL - 8}
                                  y={t.y + 3.5}
                                  textAnchor="end"
                                  fontSize="10"
                                  className="font-mono fill-slate-400"
                                >
                                  {t.val.toFixed(activeSeries.decimals)}
                                </text>
                              </g>
                            ))}

                            <path d={fanGeom.bandPath} fill="url(#fanConeFill)" />
                            <path
                              d={fanGeom.histLine}
                              fill="none"
                              stroke="#E2E8F0"
                              strokeWidth="2.4"
                              strokeLinecap="round"
                            />
                            <path
                              d={fanGeom.baseLine}
                              fill="none"
                              stroke={GOLD_HEX}
                              strokeWidth="2.5"
                              strokeDasharray="5 4"
                              strokeLinecap="round"
                            />

                            <line
                              x1={fanGeom.xOf(activeFanIdx)}
                              x2={fanGeom.xOf(activeFanIdx)}
                              y1={fanGeom.padT}
                              y2={fanGeom.H - fanGeom.padB}
                              stroke="rgba(255,255,255,0.28)"
                              strokeWidth="1"
                            />

                            {activeSeries.points.map((pt, i) => {
                              const active = i === activeFanIdx;
                              return (
                                <g key={pt.stepLabel}>
                                  <circle
                                    cx={fanGeom.xOf(i)}
                                    cy={fanGeom.yOf(pt.base)}
                                    r={active ? 5.2 : 3.5}
                                    fill={pt.isForecast ? GOLD_HEX : '#FFFFFF'}
                                    stroke="#05080F"
                                    strokeWidth="1.5"
                                  />
                                  <text
                                    x={fanGeom.xOf(i)}
                                    y={fanGeom.yOf(pt.base) - 10}
                                    textAnchor="middle"
                                    fontSize={active ? '11' : '9.5'}
                                    fontWeight="700"
                                    fill={active ? '#FFFFFF' : 'rgba(226,232,240,0.85)'}
                                    className="font-mono"
                                  >
                                    {pt.base.toFixed(activeSeries.decimals)}
                                  </text>
                                  <text
                                    x={fanGeom.xOf(i)}
                                    y={fanGeom.H - 12}
                                    textAnchor="middle"
                                    fontSize="10"
                                    fill={active ? '#FFFFFF' : 'rgba(148,163,184,0.9)'}
                                  >
                                    {pt.stepLabel}
                                  </text>
                                </g>
                              );
                            })}
                          </svg>
                        </div>

                        <p className="text-[11.5px] text-slate-300 leading-relaxed px-0.5">
                          {activeSeries.thesis}
                        </p>

                        <div className="rounded-xl bg-white/[0.035] border border-white/10 px-3 py-2 space-y-1 text-[11px]">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-slate-300">
                              {isZh ? '估算财政乘数区间：' : 'Estimated fiscal multiplier: '}
                              <strong className="font-mono text-[#D9B068]">
                                {blanchard.fiscalMultiplierRange}
                              </strong>
                            </span>
                            <span className="text-[10.5px] text-sky-300">
                              {blanchard.fiscalMultiplierLabel}
                            </span>
                          </div>
                          <p className="text-[10px] text-slate-400 leading-snug">
                            {blanchard.fiscalCompositionNote}
                          </p>
                        </div>
                      </div>

                      {/* 3 Probability-Weighted Scenarios */}
                      <div className="lg:col-span-5 flex flex-col gap-2.5">
                        {report.scenarios.map((sc) => (
                          <div
                            key={sc.id}
                            className="rounded-xl bg-white/[0.04] border border-white/10 p-3 space-y-2"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-bold text-white">{sc.title}</span>
                              <span
                                className="text-xs font-mono font-extrabold"
                                style={{ color: sc.accentHex }}
                              >
                                {sc.prob}%
                              </span>
                            </div>
                            <div className="h-1.5 w-full rounded-full bg-white/[0.08] overflow-hidden">
                              <div
                                className="h-full rounded-full transition-all duration-700"
                                style={{
                                  width: `${sc.prob * progress}%`,
                                  backgroundColor: sc.accentHex,
                                }}
                              />
                            </div>
                            <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[10px] font-mono tabular-nums">
                              {sc.targets.map((tg) => (
                                <div
                                  key={tg.label}
                                  className="flex items-center justify-between gap-1 text-slate-300"
                                >
                                  <span className="text-slate-500 font-sans">{tg.label}</span>
                                  <span className="font-semibold text-white">{tg.value}</span>
                                </div>
                              ))}
                            </div>
                            <p className="text-[10.5px] text-slate-300 leading-snug">
                              {sc.narrative}
                            </p>
                            <div className="text-[10px] text-slate-400">
                              <span style={{ color: sc.accentHex }} className="font-semibold">
                                {isZh ? '触发条件：' : 'Trigger: '}
                              </span>
                              {sc.trigger}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Multi-Horizon Regime Outlook: 0–12M / 1–3Y / 3–10Y */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-xs px-0.5">
                        <span className="font-bold text-white">
                          {isTw
                            ? '三維跨期預判：短期 · 中期 · 長期體制'
                            : isZh
                            ? '三维跨期预判：短期 · 中期 · 长期体制'
                            : 'Multi-Horizon Outlook: 0–12M / 1–3Y / 3–10Y'}
                        </span>
                        <span className="text-[10px] text-slate-400">
                          {isZh ? '超越线性季度外推' : 'Beyond linear extrapolation'}
                        </span>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                        {blanchard.multiHorizon.map((hz) => (
                          <div
                            key={hz.id}
                            className="rounded-xl bg-black/28 border border-white/10 p-3 space-y-1.5 flex flex-col justify-between"
                          >
                            <div className="space-y-1">
                              <div
                                className="text-[10.5px] font-bold font-mono"
                                style={{ color: hz.accentHex }}
                              >
                                {hz.horizon}
                              </div>
                              <div className="text-[11.5px] font-bold text-white leading-snug">
                                {hz.focus}
                              </div>
                              <p className="text-[10px] text-slate-300 leading-snug">
                                {hz.coreTension}
                              </p>
                              <p className="text-[10px] text-slate-400 leading-snug">
                                {hz.dominantPath}
                              </p>
                            </div>
                            <div
                              className="text-[9.5px] font-medium pt-1 border-t border-white/[0.06]"
                              style={{ color: hz.accentHex }}
                            >
                              {hz.pivotCondition}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* 4 Nonlinear Regime-Break Mechanisms */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-xs px-0.5">
                        <span className="font-bold text-white">
                          {isTw
                            ? '四大非線性體制突變路徑'
                            : isZh
                            ? '四大非线性体制突变路径'
                            : '4 Nonlinear Regime-Break Pathways'}
                        </span>
                        <span className="text-[10px] text-slate-400">
                          {isZh ? '反共识风险与关键期权' : 'Counterfactuals & tails'}
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {blanchard.regimeRisks.map((rk) => (
                          <div
                            key={rk.id}
                            className="rounded-xl bg-white/[0.03] border border-white/10 p-3 space-y-1.5"
                          >
                            <div className="flex items-center justify-between gap-2 text-[11px]">
                              <span className="font-bold text-white">{rk.title}</span>
                              <span
                                className="text-[9.5px] font-semibold shrink-0"
                                style={{ color: rk.accentHex }}
                              >
                                {rk.kindLabel} · {rk.likelihoodTag}
                              </span>
                            </div>
                            <p className="text-[10px] text-slate-300 leading-snug">{rk.chain}</p>
                            <div className="text-[9.5px] text-amber-200/85 pt-1 border-t border-white/[0.06]">
                              {rk.blindSpot}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* 6 Structural & Global Forces Beyond Dashboard Data (3×2 symmetric grid) */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2 text-xs px-0.5">
                        <span className="font-bold text-white inline-flex items-center gap-1.5">
                          <Layers className="w-3.5 h-3.5 text-[#D9B068] shrink-0" />
                          {isTw
                            ? '跳出指標表：六項深層與全球硬約束'
                            : isZh
                            ? '跳出指标表：六项深层与全球硬约束'
                            : 'Beyond the Data: 6 Structural & Global Constraints'}
                        </span>
                        <span className="text-[10px] text-slate-400">
                          {isZh
                            ? '人口 · AI · 全球债务 · 顺差政治 · 保障 · 制度锚'
                            : 'Long-run constraints'}
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                        {blanchard.beyondDataForces.map((bf) => (
                          <div
                            key={bf.id}
                            className="rounded-xl bg-white/[0.03] border border-white/10 p-2.5 space-y-1 flex flex-col justify-between"
                          >
                            <div className="flex items-center justify-between gap-1 text-[11px]">
                              <span className="font-bold text-white truncate">{bf.title}</span>
                              <span
                                className="text-[9.5px] font-semibold shrink-0"
                                style={{ color: bf.accentHex }}
                              >
                                {bf.horizon}
                              </span>
                            </div>
                            <p className="text-[10.5px] text-slate-300 leading-snug">
                              {bf.plainInsight}
                            </p>
                            <div
                              className="text-[10px] font-medium pt-0.5 border-t border-white/[0.06]"
                              style={{ color: bf.accentHex }}
                            >
                              {bf.whyItMatters}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Sargent's 3 Intertemporal Credibility Checks */}
                    <div className="rounded-xl bg-white/[0.03] border border-white/10 p-3.5 space-y-2.5">
                      <p className="text-[11.5px] font-semibold text-amber-200/95 leading-snug">
                        {blanchard.credibilityHeadline}
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        {blanchard.credibilityPillars.map((cp) => (
                          <div
                            key={cp.id}
                            className="rounded-lg bg-black/25 border border-white/[0.08] p-2.5 space-y-1.5 flex flex-col justify-between"
                          >
                            <div className="space-y-1">
                              <div className="flex items-center justify-between gap-1 text-[11px]">
                                <span className="font-bold text-white">{cp.title}</span>
                                <span
                                  className="text-[9.5px] font-semibold shrink-0"
                                  style={{ color: cp.accentHex }}
                                >
                                  {cp.statusLabel}
                                </span>
                              </div>
                              <p className="text-[10px] text-slate-300 leading-snug">{cp.detail}</p>
                            </div>
                            <div
                              className="text-[9.5px] font-medium pt-1 border-t border-white/[0.06]"
                              style={{ color: cp.accentHex }}
                            >
                              {cp.proofSignal}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {/* ACT 4: 行动与边界 */}
                {activeAct === 'strategy' && (
                  <div className="panorama-act-in space-y-3.5">
                    {/* 4 Policy Levers */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                      {report.policyLevers.map((pl) => (
                        <div
                          key={pl.id}
                          className="rounded-xl bg-black/25 border border-white/10 p-3 space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-1 text-xs">
                            <span className="font-bold text-white inline-flex items-center gap-1">
                              <span className="text-[9.5px] px-1 py-0.5 rounded bg-white/10 text-[#D9B068]">
                                {pl.channel}
                              </span>
                              {pl.domain}
                            </span>
                            <span className="font-mono text-[10px] text-[#D9B068]">
                              {pl.urgency}%
                            </span>
                          </div>
                          <div className="h-1 w-full rounded-full bg-white/[0.08] overflow-hidden">
                            <div
                              className="h-full rounded-full bg-[#D9B068]"
                              style={{ width: `${pl.urgency * progress}%` }}
                            />
                          </div>
                          <div className="flex items-center justify-between gap-1 text-[10px]">
                            <span className="font-semibold text-sky-300 truncate">{pl.stance}</span>
                            <span className="font-mono text-slate-400 shrink-0">
                              {pl.multiplierTag}
                            </span>
                          </div>
                          <div className="text-[9.5px] text-slate-400">
                            {pl.tools} · {pl.lagText}
                          </div>
                          <p className="text-[10px] text-slate-300 leading-snug">{pl.detail}</p>
                          <div className="text-[9.5px] text-amber-200/85 pt-1 border-t border-white/[0.06]">
                            {pl.tradeoff}
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Household & Individual Action Playbook (3-col symmetric grid) */}
                    <div className="rounded-xl bg-black/30 border border-white/10 p-3.5 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-bold text-white inline-flex items-center gap-1.5">
                          <Briefcase className="w-3.5 h-3.5 text-[#2EB89A] shrink-0" />
                          {isTw
                            ? '家庭與個人行動指南：穿越低利率、AI 重塑與財政主導週期'
                            : isZh
                            ? '家庭与个人行动指南：穿越低利率、AI 重塑与财政主导周期'
                            : 'Household & Individual Action Playbook'}
                        </span>
                        <span className="text-[10px] text-slate-400">
                          {isTw
                            ? '債務存款 · 技能護城河 · 購買力錨'
                            : isZh
                            ? '债务存款 · 技能护城河 · 购买力锚'
                            : 'Debt · Skills · Purchasing power'}
                        </span>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                        {blanchard.householdPlaybook.map((hp) => (
                          <div
                            key={hp.id}
                            className="rounded-lg bg-white/[0.035] border border-white/[0.08] p-3 space-y-1.5 flex flex-col justify-between"
                          >
                            <div className="space-y-1">
                              <span
                                className="font-mono text-[10px] font-bold"
                                style={{ color: hp.accentHex }}
                              >
                                {hp.num}
                              </span>
                              <div className="text-[12px] font-bold text-white leading-snug">
                                {hp.title}
                              </div>
                              <p className="text-[10px] text-slate-300 leading-snug">
                                {hp.principle}
                              </p>
                            </div>
                            <div
                              className="text-[10px] font-medium pt-1.5 border-t border-white/[0.06] leading-snug"
                              style={{ color: hp.accentHex }}
                            >
                              {hp.action}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* 4 Cross-Asset Strategies */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {report.strategies.map((st, idx) => {
                        const color = getSignColor(st.stanceSign);
                        return (
                          <div
                            key={st.id}
                            className="rounded-xl bg-white/[0.04] border border-white/10 p-3.5 space-y-1.5"
                          >
                            <div className="flex items-center justify-between gap-2 text-[10.5px]">
                              <span className="text-slate-400 font-medium">
                                0{idx + 1}. {st.assetClass} · {st.pricingLens}
                              </span>
                              <span className="font-semibold shrink-0" style={{ color }}>
                                {st.stanceLabel}
                              </span>
                            </div>
                            <h3 className="text-[13.5px] font-bold text-white leading-snug">
                              {st.actionTitle}
                            </h3>
                            <div className="text-[10px] font-mono text-[#D9B068]">
                              {st.expression} · {isZh ? `置信度 ${st.conviction}` : st.conviction}
                            </div>
                            <p className="text-[11px] text-slate-300 leading-relaxed">
                              {st.detail}
                            </p>
                            <div className="text-[10px] text-rose-300/90 pt-1 border-t border-white/[0.07]">
                              {st.invalidation}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* 4 Cycle-Inflection Thresholds */}
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
                      {report.watchlist.map((w) => (
                        <div
                          key={w.id}
                          className="rounded-lg bg-black/20 border border-white/[0.08] px-3 py-2 space-y-0.5"
                        >
                          <div className="text-[10px] text-slate-400">{w.metric}</div>
                          <div className="flex items-baseline justify-between gap-1 font-mono text-xs tabular-nums">
                            <span className="font-bold text-white">{w.current}</span>
                            <span className="text-[#D9B068] text-[9.5px]">{w.threshold}</span>
                          </div>
                          <div className="text-[9.5px] text-slate-400 leading-tight">
                            {w.signalMeaning}
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* 5 Epistemic & Model-Risk Boundaries */}
                    <div className="rounded-xl bg-white/[0.025] border border-white/10 px-3.5 py-2.5 space-y-1.5">
                      <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-200">
                        <HelpCircle className="w-3.5 h-3.5 text-[#7DD3FC] shrink-0" />
                        <span>
                          {isTw
                            ? '認知邊界與模型風險：五項無法迴避的結構性未知'
                            : isZh
                            ? '认知边界与模型风险：五项无法回避的结构性未知'
                            : 'Epistemic Boundaries: 5 Structural Model Risks'}
                        </span>
                      </div>
                      <ul className="space-y-1 text-[10.5px] text-slate-400 leading-snug list-disc ps-4">
                        {blanchard.knownUnknowns.map((item, idx) => (
                          <li key={idx}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                )}
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(curtainNode, document.body) : curtainNode;
};

export default MacroPanoramaCurtain;
