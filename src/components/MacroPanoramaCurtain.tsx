import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Activity,
  ArrowRight,
  Compass,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import { Language } from '../types/calendar';
import { MajorMacroMatrixDataset } from '../utils/financeService';
import {
  ForecastSeriesKey,
  PanoramaTransmissionLink,
  buildMacroPanoramaReport,
} from '../utils/macroPanoramaEngine';
import { isChineseLocale, isRtlLanguage } from '../utils/i18n';
import { BACK_PRIORITY, useSystemBackLayer } from '../utils/systemBack';
import { useMarketColorPalette } from '../utils/useMarketColorScheme';

interface MacroPanoramaCurtainProps {
  open: boolean;
  dataset: MajorMacroMatrixDataset;
  language: Language;
  onClose: () => void;
}

type ActTab = 'diagnosis' | 'transmission' | 'forecast' | 'strategy';
type HeroVisualTab = 'radar' | 'clock';

const GOLD_HEX = '#D9B068';
const ICE_HEX = '#7DD3FC';
const EMERALD_HEX = '#2EB89A';
const ROSE_HEX = '#E16582';

const ACT_ORDER: ActTab[] = ['diagnosis', 'transmission', 'forecast', 'strategy'];
const FORECAST_KEYS: ForecastSeriesKey[] = ['composite', 'exports', 'ppi', 'cpi', 'tsf', 'cn10y'];

/** Smooth count-up hook synced with the entrance choreography */
function useCountUpProgress(active: boolean, replayKey: number, durationMs = 1100): number {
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
  onClose,
}) => {
  const isZh = isChineseLocale(language);
  const isTw = language === 'zh-TW';
  const isRtl = isRtlLanguage(language);
  const palette = useMarketColorPalette(language);

  const [isClosing, setIsClosing] = useState(false);
  const [replayKey, setReplayKey] = useState(0);
  const [activeAct, setActiveAct] = useState<ActTab>('diagnosis');
  const [heroVisual, setHeroVisual] = useState<HeroVisualTab>('radar');
  const [focusedSectorId, setFocusedSectorId] = useState<string | null>(null);
  const [selectedLinkId, setSelectedLinkId] = useState<string>('ppi_cpi');
  const [forecastKey, setForecastKey] = useState<ForecastSeriesKey>('composite');
  const [hoverForecastIdx, setHoverForecastIdx] = useState<number | null>(null);

  const fanSvgRef = useRef<SVGSVGElement | null>(null);
  const progress = useCountUpProgress(open && !isClosing, replayKey, 1150);

  const report = useMemo(
    () => buildMacroPanoramaReport(dataset, language),
    [dataset, language]
  );

  const triggerClose = useCallback(() => {
    if (isClosing) return;
    setIsClosing(true);
    window.setTimeout(() => {
      setIsClosing(false);
      onClose();
    }, 260);
  }, [isClosing, onClose]);

  const unregisterBack = useSystemBackLayer(
    open,
    triggerClose,
    BACK_PRIORITY.INNER_OVERLAY + 25,
    'macro-panorama-curtain'
  );

  const handleDismiss = useCallback(() => {
    unregisterBack();
    triggerClose();
  }, [unregisterBack, triggerClose]);

  const handleReplay = useCallback(() => {
    setReplayKey((k) => k + 1);
  }, []);

  useEffect(() => {
    if (!open) return;
    setIsClosing(false);
    setActiveAct('diagnosis');
    setHeroVisual('radar');
    setFocusedSectorId(null);
    setSelectedLinkId('ppi_cpi');
    setForecastKey('composite');
    setHoverForecastIdx(null);
    setReplayKey((k) => k + 1);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        handleDismiss();
      } else if (e.key === '1' || e.key === '2' || e.key === '3' || e.key === '4') {
        setActiveAct(ACT_ORDER[Number(e.key) - 1]);
      } else if (e.key === 'ArrowRight') {
        setActiveAct((prev) => ACT_ORDER[(ACT_ORDER.indexOf(prev) + 1) % ACT_ORDER.length]);
      } else if (e.key === 'ArrowLeft') {
        setActiveAct((prev) => ACT_ORDER[(ACT_ORDER.indexOf(prev) + ACT_ORDER.length - 1) % ACT_ORDER.length]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, handleDismiss]);

  // 8-Axis Radar geometry
  const radarGeom = useMemo(() => {
    const cx = 160;
    const cy = 160;
    const maxR = 102;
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
      const labelPos = pointAt(idx, maxR + 29);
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

  // 4-Quadrant Cycle Clock SVG geometry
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
  const activeSeries = report.forecastSeries[forecastKey];
  const fanGeom = useMemo(() => {
    const W = 540;
    const H = 224;
    const padL = 46;
    const padR = 20;
    const padT = 24;
    const padB = 34;
    const innerW = W - padL - padR;
    const innerH = H - padT - padB;
    const pts = activeSeries.points;
    const allVals = pts.flatMap((p) => [p.low, p.base, p.high]);
    const minRaw = Math.min(...allVals);
    const maxRaw = Math.max(...allVals);
    const padY = Math.max((maxRaw - minRaw) * 0.16, activeSeries.decimals === 2 ? 0.1 : 0.6);
    const minY = minRaw - padY;
    const maxY = maxRaw + padY;
    const spanY = Math.max(0.01, maxY - minY);

    const xOf = (i: number) => padL + (i / Math.max(1, pts.length - 1)) * innerW;
    const yOf = (v: number) => padT + ((maxY - v) / spanY) * innerH;

    const forecastStartIdx = Math.max(0, pts.findIndex((p) => p.isForecast) - 1);
    const fPts = pts.slice(forecastStartIdx);
    const bandTop = fPts
      .map((p, k) => `${k === 0 ? 'M' : 'L'}${xOf(forecastStartIdx + k).toFixed(1)},${yOf(p.high).toFixed(1)}`)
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
      .map((p, k) => `${k === 0 ? 'M' : 'L'}${xOf(forecastStartIdx + k).toFixed(1)},${yOf(p.base).toFixed(1)}`)
      .join(' ');

    const yTicks = [0.15, 0.5, 0.85].map((r) => {
      const val = minY + spanY * r;
      return { val, y: yOf(val) };
    });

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

  const selectedLink: PanoramaTransmissionLink =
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
    { id: 'diagnosis', num: '01', label: isTw ? '診斷總覽' : isZh ? '诊断总览' : 'Diagnosis' },
    { id: 'transmission', num: '02', label: isTw ? '傳導鏈條' : isZh ? '传导链条' : 'Transmission' },
    { id: 'forecast', num: '03', label: isTw ? '預測情景' : isZh ? '预测情景' : 'Scenarios' },
    { id: 'strategy', num: '04', label: isTw ? '政策策略' : isZh ? '政策策略' : 'Playbook' },
  ];

  // Composite Gauge math (dual concentric arcs)
  const outerR = 40;
  const outerCirc = 2 * Math.PI * outerR;
  const innerR = 31;
  const innerCirc = 2 * Math.PI * innerR;
  const animatedScore = Math.round(report.compositeIndex * progress);
  const outerOffset = outerCirc * (1 - (report.compositeIndex / 100) * progress);
  const innerOffset = innerCirc * (1 - (report.diffusionBreadth / 100) * progress);

  // FAI diverging bar scale
  const maxAbsFai = Math.max(20, ...report.faiEngines.map((e) => Math.abs(e.value)));

  // Active scrubbed point on forecast fan
  const activeFanIdx =
    hoverForecastIdx !== null ? hoverForecastIdx : activeSeries.points.length - 1;
  const activeFanPt = activeSeries.points[activeFanIdx] ?? activeSeries.points[0];

  const curtainNode = (
    <div
      key={`curtain-${replayKey}`}
      dir={isRtl ? 'rtl' : 'ltr'}
      role="dialog"
      aria-modal="true"
      aria-label={isTw ? '宏觀經濟全景研判' : isZh ? '宏观经济全景研判' : 'Macro Panorama Briefing'}
      className={`fixed inset-0 z-[90] overflow-hidden select-none text-slate-100 ${
        isClosing ? 'panorama-curtain-exit' : 'panorama-curtain-enter'
      }`}
      style={{
        background:
          'radial-gradient(ellipse 92% 62% at 18% 12%, rgba(217,176,104,0.18), transparent 58%), radial-gradient(ellipse 84% 58% at 84% 88%, rgba(56,189,248,0.15), transparent 62%), linear-gradient(155deg, #05080F 0%, #0A1120 46%, #060912 100%)',
      }}
    >
      {/* Ambient drifting aurora mesh */}
      <div
        aria-hidden="true"
        className="panorama-aurora pointer-events-none fixed inset-0"
        style={{
          background:
            'radial-gradient(circle at 68% 24%, rgba(217,176,104,0.15) 0%, transparent 44%), radial-gradient(circle at 26% 76%, rgba(46,184,154,0.1) 0%, transparent 44%)',
        }}
      />

      {/* Precision meridian grid backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 opacity-[0.065]"
        style={{
          backgroundImage:
            'linear-gradient(to right, rgba(255,255,255,0.42) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.42) 1px, transparent 1px)',
          backgroundSize: '64px 64px',
        }}
      />

      {/* Top champagne gold sweep ribbon with subtle shimmer */}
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

      {/* Main scrollable theatrical stage */}
      <div className="relative z-10 h-full w-full overflow-y-auto overscroll-contain landscape:h-[100dvh] landscape:min-h-0 landscape:overflow-hidden px-3.5 sm:px-6 lg:px-10 landscape:px-5 pt-0 pb-[calc(env(safe-area-inset-bottom)+24px)] landscape:pb-2">
        <div className="max-w-6xl mx-auto min-h-full flex flex-col justify-between gap-4 sm:gap-5 landscape:h-full landscape:min-h-0 landscape:gap-2">
          {/* Header: sticky frosted gradient mask so scrolled content fades cleanly */}
          <header className="panorama-rise-1 sticky top-0 z-20 -mx-3.5 sm:-mx-6 lg:-mx-10 landscape:-mx-5 px-3.5 sm:px-6 lg:px-10 landscape:px-5 pt-[max(0.85rem,calc(env(safe-area-inset-top)+0.5rem))] landscape:pt-[max(0.4rem,env(safe-area-inset-top))] pb-3 landscape:pb-2 flex items-center justify-between gap-3 border-b border-white/10 bg-gradient-to-b from-[#05080F]/92 via-[#070C17]/78 to-[#070C17]/40 backdrop-blur-xl shrink-0">
            <div className="min-w-0 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11.5px] sm:text-xs text-slate-300">
              <span className="inline-flex items-center gap-1.5 font-bold tracking-wide" style={{ color: GOLD_HEX }}>
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                {isTw ? '首席宏觀經濟全景研判' : isZh ? '首席宏观经济全景研判' : 'Chief Economist Briefing'}
              </span>
              <span className="text-white/25" aria-hidden="true">·</span>
              <span className="font-mono tabular-nums text-white">{report.latestPeriodLabel}</span>
              <span className="hidden sm:inline text-white/25" aria-hidden="true">·</span>
              <span className="hidden sm:inline text-slate-400">{report.dataQualityBadge}</span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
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
                aria-label={isTw ? '關閉全景研判' : isZh ? '关闭全景研判' : 'Close briefing'}
                className="min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center bg-white/[0.08] hover:bg-white/[0.16] border border-white/15 text-slate-100 transition-colors cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" strokeWidth={2} />
              </button>
            </div>
          </header>

          {/* Landscape 5:7 split wrapper (left: composite score + radar/clock; right: 4-act briefing) */}
          <div className="flex flex-col gap-4 sm:gap-5 landscape:flex-1 landscape:min-h-0 landscape:grid landscape:grid-cols-12 landscape:gap-4 landscape:items-stretch">
          {/* Hero Split: Executive Verdict & Live Spark Anchors | Interactive Radar / Cycle Clock */}
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-7 items-center landscape:col-span-5 landscape:min-h-0 landscape:overflow-y-auto landscape:flex landscape:flex-col landscape:justify-between landscape:gap-2 landscape:pr-1">
            <div className="lg:col-span-7 space-y-3.5 landscape:w-full landscape:space-y-2">
              <div className="panorama-rise-1 space-y-2.5 landscape:space-y-1.5">
                <div className="flex items-center gap-3.5 landscape:gap-2.5">
                  {/* Dual-Arc Animated Composite Regime Gauge */}
                  <div className="relative w-[94px] h-[94px] landscape:w-[68px] landscape:h-[68px] shrink-0 panorama-aperture">
                    <svg viewBox="0 0 96 96" className="w-full h-full -rotate-90">
                      <circle cx="48" cy="48" r={outerR} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="5" />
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
                      <circle cx="48" cy="48" r={innerR} fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth="2.5" />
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
                      <span className="text-[24px] landscape:text-[18px] font-extrabold leading-none text-white">
                        {animatedScore}
                      </span>
                      <span className="text-[9px] text-slate-400 mt-0.5 tracking-tight">
                        {isTw ? '景氣中樞' : isZh ? '景气中枢' : 'Composite'}
                      </span>
                      <span
                        className="text-[8.5px] font-mono font-bold mt-0.5"
                        style={{ color: report.compositeDelta3m >= 0 ? EMERALD_HEX : ROSE_HEX }}
                      >
                        3M {report.compositeDelta3m >= 0 ? '+' : ''}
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
                      <span>{report.cycleQuadrantLabel}</span>
                      <span className="text-white/25">·</span>
                      <span>
                        {isTw ? '領跑' : isZh ? '领跑' : 'Lead'} {report.strongestDriver}
                      </span>
                      <span className="text-white/25">·</span>
                      <span>
                        {isTw ? '承壓' : isZh ? '承压' : 'Drag'} {report.primaryDrag}
                      </span>
                    </div>
                    <h1
                      className="text-xl sm:text-2xl lg:text-[1.95rem] landscape:text-base landscape:leading-snug font-bold tracking-tight text-white leading-[1.22]"
                      style={{ textWrap: 'balance' }}
                    >
                      {report.regimeHeadline}
                    </h1>
                  </div>
                </div>

                {/* Chief Economist Core Thesis (left gold rule) */}
                <div className="border-l-2 border-[#D9B068] pl-3 py-0.5 space-y-1 landscape:hidden">
                  <p className="text-xs sm:text-[13.5px] text-slate-200 leading-relaxed">
                    {report.executiveVerdict}
                  </p>
                  <p className="text-[11px] text-slate-400">{report.regimeSubline}</p>
                </div>
              </div>

              {/* 4 Live Animated Anchor Metrics with Vector Micro-Sparklines */}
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
                        <svg viewBox="0 0 64 18" className="w-10 h-3.5 landscape:hidden shrink-0 opacity-85">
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
                      <div className="text-[19px] sm:text-[21px] landscape:text-[13.5px] font-bold font-mono tabular-nums text-white leading-none">
                        {a.value >= 0 && a.prefix === '+' ? '+' : ''}
                        {animatedVal.toFixed(a.decimals)}
                        <span className="text-[11px] landscape:text-[9.5px] font-semibold text-slate-400 ml-0.5">
                          {a.suffix}
                        </span>
                      </div>
                      <div
                        className="text-[10px] landscape:text-[9px] font-semibold font-mono tabular-nums truncate"
                        style={{ color: dirColor }}
                      >
                        {a.deltaText}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Right Hero: Switchable 8-Axis Radar OR Live 6M Macro Cycle Clock */}
            <div className="lg:col-span-5 panorama-rise-2 flex flex-col items-center gap-2 landscape:w-full landscape:gap-1">
              <div className="flex items-center gap-1 p-1 rounded-full bg-white/[0.08] border border-white/15 backdrop-blur-md">
                <button
                  type="button"
                  onClick={() => setHeroVisual('radar')}
                  className={`px-3 py-1 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 transition-all cursor-pointer ${
                    heroVisual === 'radar'
                      ? 'bg-white/15 backdrop-blur-md text-white border border-white/20 shadow-xs'
                      : 'text-slate-300 hover:text-white border border-transparent'
                  }`}
                >
                  <Compass className="w-3 h-3" />
                  <span>{isTw ? '八維雷達' : isZh ? '八维雷达' : 'Radar'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setHeroVisual('clock')}
                  className={`px-3 py-1 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 transition-all cursor-pointer ${
                    heroVisual === 'clock'
                      ? 'bg-white/15 backdrop-blur-md text-white border border-white/20 shadow-xs'
                      : 'text-slate-300 hover:text-white border border-transparent'
                  }`}
                >
                  <Activity className="w-3 h-3" />
                  <span>{isTw ? '週期時鐘' : isZh ? '周期时钟' : 'Cycle Clock'}</span>
                </button>
              </div>

              {heroVisual === 'radar' ? (
                <div className="relative w-full max-w-[300px] landscape:max-w-[168px] aspect-square">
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
                          fontSize="10.5"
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
              ) : (
                <div className="relative w-full max-w-[300px] landscape:max-w-[168px] aspect-square panorama-act-in">
                  <svg viewBox={`0 0 ${clockGeom.S} ${clockGeom.S}`} className="w-full h-full">
                    {/* Four quadrants */}
                    <rect x={clockGeom.pad} y={clockGeom.pad} width={clockGeom.inner / 2} height={clockGeom.inner / 2} fill={hexToRgba(ROSE_HEX, 0.08)} rx="4" />
                    <rect x={clockGeom.mid} y={clockGeom.pad} width={clockGeom.inner / 2} height={clockGeom.inner / 2} fill={hexToRgba(GOLD_HEX, 0.09)} rx="4" />
                    <rect x={clockGeom.pad} y={clockGeom.mid} width={clockGeom.inner / 2} height={clockGeom.inner / 2} fill={hexToRgba(ICE_HEX, 0.08)} rx="4" />
                    <rect x={clockGeom.mid} y={clockGeom.mid} width={clockGeom.inner / 2} height={clockGeom.inner / 2} fill={hexToRgba(EMERALD_HEX, 0.09)} rx="4" />

                    {/* Axes */}
                    <line x1={clockGeom.pad} x2={clockGeom.S - clockGeom.pad} y1={clockGeom.mid} y2={clockGeom.mid} stroke="rgba(255,255,255,0.28)" strokeWidth="1.2" />
                    <line x1={clockGeom.mid} x2={clockGeom.mid} y1={clockGeom.pad} y2={clockGeom.S - clockGeom.pad} stroke="rgba(255,255,255,0.28)" strokeWidth="1.2" />

                    {/* Quadrant titles */}
                    <text x={clockGeom.pad + 8} y={clockGeom.pad + 16} fontSize="10.5" fontWeight="700" fill={ROSE_HEX}>
                      {isTw ? '類滯脹' : isZh ? '类滞胀' : 'Stagflation'}
                    </text>
                    <text x={clockGeom.S - clockGeom.pad - 8} y={clockGeom.pad + 16} textAnchor="end" fontSize="10.5" fontWeight="700" fill={GOLD_HEX}>
                      {isTw ? '過熱' : isZh ? '过热' : 'Overheat'}
                    </text>
                    <text x={clockGeom.pad + 8} y={clockGeom.S - clockGeom.pad - 8} fontSize="10.5" fontWeight="700" fill={ICE_HEX}>
                      {isTw ? '放緩/再通脹' : isZh ? '放缓/再通胀' : 'Reflation'}
                    </text>
                    <text x={clockGeom.S - clockGeom.pad - 8} y={clockGeom.S - clockGeom.pad - 8} textAnchor="end" fontSize="10.5" fontWeight="700" fill={EMERALD_HEX}>
                      {isTw ? '復甦' : isZh ? '复苏' : 'Recovery'}
                    </text>

                    {/* Axis captions */}
                    <text x={clockGeom.mid} y={clockGeom.S - 8} textAnchor="middle" fontSize="9.5" fill="rgba(203,213,225,0.75)">
                      {isZh ? '增长动能 →' : 'Growth →'}
                    </text>
                    <text transform={`translate(12, ${clockGeom.mid}) rotate(-90)`} textAnchor="middle" fontSize="9.5" fill="rgba(203,213,225,0.75)">
                      {isZh ? '通胀压力 →' : 'Inflation →'}
                    </text>

                    {/* 6-month historical trajectory */}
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
                            <circle cx={pt.x} cy={pt.y} r="10" fill={GOLD_HEX} className="panorama-pulse-ring" />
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

              <div className="min-h-[18px] text-center text-[11px] text-slate-300 tabular-nums">
                {heroVisual === 'radar' ? (
                  focusedSector ? (
                    <>
                      <span className="font-semibold text-white">{focusedSector.label}</span>
                      <span className="mx-1.5 text-white/30">·</span>
                      <span>{focusedSector.latestDisplay}</span>
                      <span className="mx-1.5 text-white/30">·</span>
                      <span style={{ color: GOLD_HEX }}>
                        {focusedSector.percentileText}
                      </span>
                    </>
                  ) : (
                    <span className="text-slate-400">
                      {isZh ? '悬停或轻点顶点检视历史分位与解读' : 'Hover or tap radar vertices'}
                    </span>
                  )
                ) : (
                  <span className="text-slate-300">
                    {isZh ? `近6期轨迹 · 当前落入「${report.cycleQuadrantLabel}」` : `6-Period Trail · ${report.cycleQuadrantLabel}`}
                  </span>
                )}
              </div>
            </div>
          </section>

          {/* Interactive 4-Act Institutional Briefing Stage */}
          <section className="panorama-rise-3 rounded-2xl bg-white/[0.035] border border-white/10 p-3.5 sm:p-5 landscape:p-3 space-y-4 landscape:space-y-2.5 landscape:col-span-7 landscape:min-h-0 landscape:flex landscape:flex-col landscape:overflow-hidden">
            <div className="shrink-0 flex flex-wrap items-center justify-between gap-2.5 border-b border-white/10 pb-3 landscape:pb-2">
              <div
                role="tablist"
                aria-label={isZh ? '宏观研判章节' : 'Briefing Acts'}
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
                          ? 'bg-white/15 backdrop-blur-md text-white border border-white/20 shadow-xs'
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
                <span className="truncate max-w-[440px]">{report.keyRiskLine}</span>
              </div>
            </div>

            <div className="landscape:flex-1 landscape:min-h-0 landscape:overflow-y-auto landscape:pr-1 space-y-4">
            {/* ACT 1: 诊断总览 (8-Sector Bars + 3-Engine FAI + 4 Key Spreads) */}
            {activeAct === 'diagnosis' && (
              <div className="panorama-act-in space-y-5">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-2.5">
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
                            <span className="text-slate-400 truncate text-[11px]">
                              {s.latestDisplay}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 shrink-0 font-mono text-[10.5px]">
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

                        <p className="text-[11.5px] text-slate-300 leading-snug">{s.summary}</p>
                      </div>
                    );
                  })}
                </div>

                {/* FAI Decomposition + 4 Key Structural Spreads */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 pt-1">
                  <div className="lg:col-span-6 rounded-xl bg-black/25 border border-white/10 p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-white">
                        {isTw ? '投資三駕馬車與民間信心拆解' : isZh ? '投资三驾马车与民间信心拆解' : 'FAI Three-Engine Decomposition'}
                      </span>
                      <span className="text-[10.5px] font-mono text-slate-400">
                        {isZh ? '民间−固投' : 'Priv−FAI'} {report.privateCapexGap > 0 ? '+' : ''}
                        {report.privateCapexGap.toFixed(1)}pp
                      </span>
                    </div>
                    <div className="space-y-2">
                      {report.faiEngines.map((eng) => {
                        const pct = Math.min(48, (Math.abs(eng.value) / maxAbsFai) * 48) * progress;
                        const isNeg = eng.value < 0;
                        return (
                          <div key={eng.id} className="grid grid-cols-12 items-center gap-2 text-[11px] tabular-nums">
                            <div className="col-span-4 min-w-0">
                              <div className="font-semibold text-slate-200 truncate">{eng.label}</div>
                              <div className="text-[9.5px] text-slate-500 truncate">{eng.role}</div>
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
                              className="col-span-2 text-right font-mono font-bold"
                              style={{ color: isNeg ? palette.down.hex : palette.up.hex }}
                            >
                              {eng.value > 0 ? '+' : ''}
                              {eng.value.toFixed(1)}%
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div className="lg:col-span-6 grid grid-cols-2 gap-2.5">
                    {report.spreads.map((sp) => (
                      <div
                        key={sp.id}
                        className="rounded-xl bg-black/25 border border-white/10 p-3 space-y-1 flex flex-col justify-between"
                      >
                        <div className="flex items-baseline justify-between gap-1">
                          <span className="text-[10.5px] font-medium text-slate-400 truncate">
                            {sp.label}
                          </span>
                          <span
                            className="text-sm font-extrabold font-mono tabular-nums shrink-0"
                            style={{ color: getSignColor(sp.sign) }}
                          >
                            {sp.valueText}
                          </span>
                        </div>
                        <div className="text-[11px] font-semibold text-white leading-snug">
                          {sp.interpretation}
                        </div>
                        <div className="text-[10px] text-slate-400 leading-snug">
                          {sp.implication}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* ACT 2: 传导链条 (5-Link Interactive Causal Flow Graph) */}
            {activeAct === 'transmission' && (
              <div className="panorama-act-in space-y-4">
                <div className="grid grid-cols-1 gap-2">
                  {report.transmissions.map((link) => {
                    const active = selectedLink.id === link.id;
                    const stColor = getStatusColor(link.status);
                    return (
                      <button
                        key={link.id}
                        type="button"
                        onClick={() => setSelectedLinkId(link.id)}
                        className={`w-full text-left rounded-xl border px-3.5 py-2.5 transition-all cursor-pointer ${
                          active
                            ? 'bg-white/[0.08] border-[#D9B068]/60'
                            : 'bg-black/20 border-white/10 hover:bg-white/[0.05]'
                        }`}
                      >
                        <div className="grid grid-cols-12 items-center gap-2">
                          <div className="col-span-4 min-w-0">
                            <div className="text-xs font-bold text-white truncate">{link.fromLabel}</div>
                            <div className="text-[10.5px] font-mono text-slate-400">{link.fromVal}</div>
                          </div>

                          <div className="col-span-4 flex flex-col items-center gap-1">
                            <span className="text-[10px] font-bold" style={{ color: stColor }}>
                              {link.statusLabel}
                            </span>
                            <svg viewBox="0 0 120 12" className="w-full h-3 overflow-visible">
                              <line
                                x1="0"
                                x2="112"
                                y1="6"
                                y2="6"
                                stroke={stColor}
                                strokeWidth="2"
                                strokeDasharray={link.status === 'flowing' ? '6 5' : '3 5'}
                                className={link.status === 'flowing' ? 'panorama-dash-flow' : undefined}
                              />
                              <polygon points="112,2 120,6 112,10" fill={stColor} />
                            </svg>
                            <span className="text-[9.5px] font-mono text-slate-400">{link.spreadText}</span>
                          </div>

                          <div className="col-span-4 text-right min-w-0">
                            <div className="text-xs font-bold text-white truncate">{link.toLabel}</div>
                            <div className="text-[10.5px] font-mono text-slate-400">{link.toVal}</div>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Focused Causal Link Deep Dive */}
                <div className="rounded-xl bg-black/30 border-l-2 border-[#D9B068] border-y border-r border-y-white/10 border-r-white/10 p-4 space-y-2">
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
                  <p className="text-xs sm:text-[13px] text-slate-200 leading-relaxed">
                    {selectedLink.mechanism}
                  </p>
                  <div className="text-[11px] text-amber-300/95 font-medium pt-0.5">
                    {isZh ? '拐点验证锚：' : 'Turning-point trigger: '}
                    {selectedLink.watchTrigger}
                  </div>
                </div>
              </div>
            )}

            {/* ACT 3: 预测情景 (Interactive 6-Metric Fan Cone + Probability-Weighted 3 Scenarios) */}
            {activeAct === 'forecast' && (
              <div className="panorama-act-in space-y-4">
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
                              className={`px-2.5 py-1 rounded-full text-[11px] font-semibold transition-all cursor-pointer ${
                                active
                                  ? 'bg-white/15 backdrop-blur-md text-white border border-white/20'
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
                          <span className="text-slate-400 ml-1">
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

                        {/* Forecast divider */}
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
                          fill="rgba(217,176,104,0.8)"
                        >
                          {isZh ? '模型推演区间 →' : 'Forecast →'}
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

                        {/* Confidence band cone */}
                        <path d={fanGeom.bandPath} fill="url(#fanConeFill)" />
                        {/* Historical solid line */}
                        <path d={fanGeom.histLine} fill="none" stroke="#E2E8F0" strokeWidth="2.4" strokeLinecap="round" />
                        {/* Base forecast dashed gold line */}
                        <path d={fanGeom.baseLine} fill="none" stroke={GOLD_HEX} strokeWidth="2.5" strokeDasharray="5 4" strokeLinecap="round" />

                        {/* Hover vertical hairline */}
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
                  </div>

                  {/* Probability-Weighted 3 Scenario Stack */}
                  <div className="lg:col-span-5 flex flex-col gap-2.5">
                    {report.scenarios.map((sc) => (
                      <div
                        key={sc.id}
                        className="rounded-xl bg-white/[0.04] border border-white/10 p-3 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-white">{sc.title}</span>
                          <span className="text-xs font-mono font-extrabold" style={{ color: sc.accentHex }}>
                            {sc.prob}%
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-white/[0.08] overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all duration-700"
                            style={{ width: `${sc.prob * progress}%`, backgroundColor: sc.accentHex }}
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[10px] font-mono tabular-nums">
                          {sc.targets.map((tg) => (
                            <div key={tg.label} className="flex items-center justify-between gap-1 text-slate-300">
                              <span className="text-slate-500 font-sans">{tg.label}</span>
                              <span className="font-semibold text-white">{tg.value}</span>
                            </div>
                          ))}
                        </div>
                        <p className="text-[10.5px] text-slate-300 leading-snug">{sc.narrative}</p>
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
              </div>
            )}

            {/* ACT 4: 政策策略 (Policy Reaction + Institutional Playbook + Falsifiable Watchlist) */}
            {activeAct === 'strategy' && (
              <div className="panorama-act-in space-y-4">
                {/* Policy Reaction Function */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  {report.policyLevers.map((pl) => (
                    <div
                      key={pl.id}
                      className="rounded-xl bg-black/25 border border-white/10 p-3 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-1 text-xs">
                        <span className="font-bold text-white">{pl.domain}</span>
                        <span className="font-mono text-[10px] text-[#D9B068]">{pl.urgency}%</span>
                      </div>
                      <div className="h-1 w-full rounded-full bg-white/[0.08] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#D9B068]"
                          style={{ width: `${pl.urgency * progress}%` }}
                        />
                      </div>
                      <div className="text-[10.5px] font-semibold text-sky-300">{pl.stance}</div>
                      <div className="text-[10px] text-slate-400">{pl.tools}</div>
                      <p className="text-[10.5px] text-slate-300 leading-snug">{pl.detail}</p>
                    </div>
                  ))}
                </div>

                {/* 4-Asset Institutional Playbook */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {report.strategies.map((st, idx) => {
                    const color = getSignColor(st.stanceSign);
                    return (
                      <div
                        key={st.id}
                        className="rounded-xl bg-white/[0.04] border border-white/10 p-3.5 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="text-slate-400 font-medium">
                            0{idx + 1}. {st.assetClass} · {isZh ? `把握度 ${st.conviction}` : st.conviction}
                          </span>
                          <span className="font-semibold" style={{ color }}>
                            {st.stanceLabel}
                          </span>
                        </div>
                        <h3 className="text-sm font-bold text-white leading-snug">{st.actionTitle}</h3>
                        <div className="text-[10.5px] font-mono text-[#D9B068]">{st.expression}</div>
                        <p className="text-[11.5px] text-slate-300 leading-relaxed">{st.detail}</p>
                        <div className="text-[10px] text-rose-300/90 pt-1 border-t border-white/[0.07]">
                          {st.invalidation}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Falsifiable Leading Watchlist */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 pt-0.5">
                  {report.watchlist.map((w) => (
                    <div
                      key={w.id}
                      className="rounded-lg bg-black/20 border border-white/[0.08] px-3 py-2 space-y-0.5"
                    >
                      <div className="text-[10px] text-slate-400">{w.metric}</div>
                      <div className="flex items-baseline justify-between gap-1 font-mono text-xs tabular-nums">
                        <span className="font-bold text-white">{w.current}</span>
                        <span className="text-[#D9B068] text-[10px]">{w.threshold}</span>
                      </div>
                      <div className="text-[9.5px] text-slate-400 leading-tight">{w.signalMeaning}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
            </div>
          </section>
          </div>

          {/* Footer */}
          <footer className="panorama-rise-4 shrink-0 flex flex-wrap items-center justify-between gap-3 landscape:gap-2 pt-0.5 landscape:pt-0">
            <span className="text-[10.5px] landscape:text-[10px] text-slate-400 landscape:truncate landscape:max-w-[65%]">
              {isTw
                ? '注：由當前矩陣19項實時宏觀序列量化合成，支持鍵盤 1–4 或方向鍵切換章節，僅供宏觀研究參考。'
                : isZh
                ? '注：由当前矩阵19项实时宏观序列量化合成，支持键盘 1–4 或方向键切换章节，仅供宏观研究参考。'
                : 'Quantitative synthesis of 19 live macro series. Keys 1–4 or arrows switch acts. Research reference only.'}
            </span>

            <button
              type="button"
              onClick={handleDismiss}
              className="px-5 py-2.5 landscape:px-4 landscape:py-1.5 rounded-full bg-white/15 hover:bg-white/25 active:scale-[0.98] backdrop-blur-md text-white border border-white/20 text-xs sm:text-sm landscape:text-xs font-bold inline-flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap shrink-0"
            >
              <span>{isTw ? '返回指標矩陣' : isZh ? '返回指标矩阵' : 'Return to Matrix'}</span>
              <ArrowRight className="w-4 h-4 shrink-0" strokeWidth={2.2} />
            </button>
          </footer>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined'
    ? createPortal(curtainNode, document.body)
    : curtainNode;
};

export default MacroPanoramaCurtain;
