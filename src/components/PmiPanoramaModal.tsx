import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Minimize2,
  RefreshCw,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { Language } from '../types/calendar';
import {
  PMI_COMPONENTS,
  PMI_COMPONENT_MAP,
  PmiComponentId,
  PmiMonthSnapshot,
  PmiPanoramaLivePayload,
  buildPmiPanoramaTimeline,
  fetchLivePmiPanorama,
  loadCachedPmiPanorama,
} from '../utils/pmiPanoramaData';
import { isChineseLocale, isRtlLanguage } from '../utils/i18n';
import { BACK_PRIORITY, useSystemBackLayer } from '../utils/systemBack';
import { CircleCloseButton } from './IosNavChrome';
import { useMarketColorPalette } from '../utils/useMarketColorScheme';

interface PmiPanoramaModalProps {
  open: boolean;
  language: Language;
  onClose: () => void;
}

type QuadrantKey = 'exp_acc' | 'exp_slow' | 'con_ease' | 'con_deep';

const SVG_W = 860;
const SVG_H = 520;
const PAD_L = 52;
const PAD_R = 20;
const PAD_T = 20;
const PAD_B = 42;
const INNER_W = SVG_W - PAD_L - PAD_R;
const INNER_H = SVG_H - PAD_T - PAD_B;
const MIN_ZOOM = 1;
const MAX_ZOOM = 3.5;

function clamp(val: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, val));
}

function fmtSigned(val: number, digits = 1): string {
  const sign = val > 0 ? '+' : '';
  return `${sign}${val.toFixed(digits)}`;
}

function resolveQuadrant(level: number, delta: number): QuadrantKey {
  if (level >= 50 && delta > 0) return 'exp_acc';
  if (level >= 50 && delta <= 0) return 'exp_slow';
  if (level < 50 && delta > 0) return 'con_ease';
  return 'con_deep';
}

interface PlacedLabel {
  id: PmiComponentId;
  dx: number;
  dy: number;
  lx: number;
  ly: number;
  w: number;
  h: number;
}

/**
 * Deterministic force-relaxation so all 14 PMI callout boxes sit cleanly
 * inside the plot bounds without overlapping one another, dots, or corner labels.
 */
function layoutLabels(
  points: Array<{ id: PmiComponentId; x: number; y: number; nameLen: number; isHeadline?: boolean }>,
  bounds: { left: number; right: number; top: number; bottom: number },
  centerX: number,
  centerY: number
): PlacedLabel[] {
  const placed: PlacedLabel[] = points.map((pt, i) => {
    const w = Math.max(78, Math.min(136, pt.nameLen * 11.4 + 20));
    const h = 32;
    const dirX = pt.x >= centerX ? 1 : -1;
    const dirY = pt.y <= centerY ? -1 : 1;
    const ring = (i % 3) * 20;
    const initLx = pt.x + dirX * (58 + ring);
    const initLy = pt.y + dirY * (34 + (i % 2) * 22);
    return {
      id: pt.id,
      dx: pt.x,
      dy: pt.y,
      lx: clamp(initLx, bounds.left + w / 2, bounds.right - w / 2),
      ly: clamp(initLy, bounds.top + h / 2 + 22, bounds.bottom - h / 2 - 20),
      w,
      h,
    };
  });

  const padX = 6;
  const padY = 5;
  for (let iter = 0; iter < 72; iter++) {
    for (let i = 0; i < placed.length; i++) {
      // Repel overlapping label boxes
      for (let j = i + 1; j < placed.length; j++) {
        const a = placed[i];
        const b = placed[j];
        const ox = (a.w + b.w) / 2 + padX - Math.abs(a.lx - b.lx);
        const oy = (a.h + b.h) / 2 + padY - Math.abs(a.ly - b.ly);
        if (ox > 0 && oy > 0) {
          if (oy <= ox) {
            const sign = a.ly <= b.ly ? -1 : 1;
            a.ly += sign * (oy * 0.54);
            b.ly -= sign * (oy * 0.54);
          } else {
            const sign = a.lx <= b.lx ? -1 : 1;
            a.lx += sign * (ox * 0.54);
            b.lx -= sign * (ox * 0.54);
          }
        }
      }
      // Keep boxes clear of scatter dots
      const a = placed[i];
      for (let k = 0; k < points.length; k++) {
        const pt = points[k];
        const dotR = pt.isHeadline ? 15 : 11;
        const ox = a.w / 2 + dotR - Math.abs(a.lx - pt.x);
        const oy = a.h / 2 + dotR - Math.abs(a.ly - pt.y);
        if (ox > 0 && oy > 0) {
          if (oy <= ox) {
            const sign = a.ly <= pt.y ? -1 : 1;
            a.ly += sign * (oy * 0.6);
          } else {
            const sign = a.lx <= pt.x ? -1 : 1;
            a.lx += sign * (ox * 0.6);
          }
        }
      }
      // Gentle pull back toward own dot so leader lines stay short & tidy
      a.lx += (a.dx - a.lx) * 0.012;
      a.ly += (a.dy - a.ly) * 0.012;

      // Clamp inside plot bounds leaving space for quadrant corner tags
      a.lx = clamp(a.lx, bounds.left + a.w / 2, bounds.right - a.w / 2);
      a.ly = clamp(a.ly, bounds.top + a.h / 2 + 24, bounds.bottom - a.h / 2 - 22);
    }
  }
  return placed;
}

interface ViewState {
  zoom: number;
  cx: number; // center X in SVG coords
  cy: number; // center Y in SVG coords
}

const DEFAULT_VIEW: ViewState = { zoom: 1, cx: SVG_W / 2, cy: SVG_H / 2 };

function clampView(zoom: number, cx: number, cy: number): ViewState {
  const z = clamp(zoom, MIN_ZOOM, MAX_ZOOM);
  const vw = SVG_W / z;
  const vh = SVG_H / z;
  const minCx = vw / 2;
  const maxCx = SVG_W - vw / 2;
  const minCy = vh / 2;
  const maxCy = SVG_H - vh / 2;
  return {
    zoom: Number(z.toFixed(3)),
    cx: z <= 1.001 ? SVG_W / 2 : clamp(cx, minCx, maxCx),
    cy: z <= 1.001 ? SVG_H / 2 : clamp(cy, minCy, maxCy),
  };
}

export const PmiPanoramaModal: React.FC<PmiPanoramaModalProps> = ({
  open,
  language,
  onClose,
}) => {
  const isZh = isChineseLocale(language);
  const isTw = language === 'zh-TW';
  const isRtl = isRtlLanguage(language);
  const palette = useMarketColorPalette(language);

  const [livePayload, setLivePayload] = useState<PmiPanoramaLivePayload | null>(() =>
    loadCachedPmiPanorama()
  );
  const [isLoading, setIsLoading] = useState(false);

  const timeline: PmiMonthSnapshot[] = useMemo(
    () => buildPmiPanoramaTimeline(livePayload),
    [livePayload]
  );

  const [selectedIdx, setSelectedIdx] = useState<number>(() => Math.max(0, timeline.length - 1));
  const [focusedId, setFocusedId] = useState<PmiComponentId>('pmi');
  const [isExpanded, setIsExpanded] = useState(false);
  const [view, setView] = useState<ViewState>(DEFAULT_VIEW);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const dragStartRef = useRef<{
    clientX: number;
    clientY: number;
    view: ViewState;
    moved: boolean;
  } | null>(null);
  const pinchStartRef = useRef<{
    dist: number;
    midClientX: number;
    midClientY: number;
    anchorSvgX: number;
    anchorSvgY: number;
    view: ViewState;
  } | null>(null);
  const lastTapRef = useRef<{ ts: number; x: number; y: number } | null>(null);

  const unregisterBackSync = useSystemBackLayer(
    open && !isExpanded,
    onClose,
    BACK_PRIORITY.INNER_OVERLAY + 10,
    'pmi-panorama-modal'
  );

  useSystemBackLayer(
    open && isExpanded,
    () => setIsExpanded(false),
    BACK_PRIORITY.INNER_OVERLAY + 20,
    'pmi-panorama-fullscreen'
  );

  const handleClose = useCallback(() => {
    setIsExpanded(false);
    setView(DEFAULT_VIEW);
    unregisterBackSync();
    onClose();
  }, [unregisterBackSync, onClose]);

  const syncLive = useCallback(async (forceRefresh: boolean = false) => {
    setIsLoading(true);
    try {
      const resp = await fetchLivePmiPanorama(forceRefresh);
      if (resp) setLivePayload(resp);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setSelectedIdx(timeline.length - 1);
    setFocusedId('pmi');
    setView(DEFAULT_VIEW);
    setIsExpanded(false);
    void syncLive(true);
  }, [open, syncLive]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (selectedIdx >= timeline.length && timeline.length > 0) {
      setSelectedIdx(timeline.length - 1);
    }
  }, [timeline.length, selectedIdx]);

  const snapshot = timeline[selectedIdx] ?? timeline[timeline.length - 1];

  const availableYears = useMemo(() => {
    const s = new Set<number>();
    timeline.forEach((m) => s.add(m.year));
    return Array.from(s).sort((a, b) => a - b);
  }, [timeline]);

  const monthsInSelectedYear = useMemo(() => {
    return timeline
      .map((item, idx) => ({ item, idx }))
      .filter(({ item }) => item.year === snapshot.year);
  }, [timeline, snapshot.year]);

  const handleYearChange = (year: number) => {
    const matches = timeline
      .map((item, idx) => ({ item, idx }))
      .filter(({ item }) => item.year === year);
    if (matches.length === 0) return;
    const sameMonth = matches.find(({ item }) => item.month === snapshot.month);
    setSelectedIdx(sameMonth ? sameMonth.idx : matches[matches.length - 1].idx);
  };

  const monthCounts = useMemo(() => {
    let up = 0;
    let down = 0;
    let flat = 0;
    let exp = 0;
    for (const c of PMI_COMPONENTS) {
      const v = snapshot.values[c.id];
      const d = snapshot.deltas[c.id];
      if (v >= 50) exp++;
      if (d > 0) up++;
      else if (d < 0) down++;
      else flat++;
    }
    return { up, down, flat, exp };
  }, [snapshot]);

  const { xMin, xMax, yMin, yMax, xTicks, yTicks } = useMemo(() => {
    const xs = PMI_COMPONENTS.map((c) => snapshot.values[c.id]);
    const ys = PMI_COMPONENTS.map((c) => snapshot.deltas[c.id]);
    const minXData = Math.min(...xs);
    const maxXData = Math.max(...xs);
    const rawHalfX = Math.max(50 - minXData, maxXData - 50) + 1.4;
    const halfX = Math.max(7.5, Math.ceil(rawHalfX / 2.5) * 2.5);
    const xLo = 50 - halfX;
    const xHi = 50 + halfX;
    const xStep = halfX > 12 ? 5 : 2.5;
    const xt: number[] = [];
    for (let v = xLo; v <= xHi + 0.001; v += xStep) xt.push(Number(v.toFixed(1)));

    const minYData = Math.min(...ys, -2.5);
    const maxYData = Math.max(...ys, 2.2);
    const spanY = maxYData - minYData;
    const yStep = spanY > 9 ? 2 : 1;
    const yLo = Math.floor((minYData - 0.9) / yStep) * yStep;
    const yHi = Math.ceil((maxYData + 0.9) / yStep) * yStep;
    const yt: number[] = [];
    for (let v = yLo; v <= yHi + 0.001; v += yStep) yt.push(Number(v.toFixed(1)));

    return { xMin: xLo, xMax: xHi, yMin: yLo, yMax: yHi, xTicks: xt, yTicks: yt };
  }, [snapshot]);

  const xOf = useCallback((v: number) => PAD_L + ((v - xMin) / (xMax - xMin)) * INNER_W, [xMin, xMax]);
  const yOf = useCallback((v: number) => PAD_T + ((yMax - v) / (yMax - yMin)) * INNER_H, [yMin, yMax]);

  const crossX = xOf(50);
  const crossY = yOf(0);

  const labelLayouts = useMemo(() => {
    const rawPts = PMI_COMPONENTS.map((c) => {
      const displayName = isTw ? c.nameTw : isZh ? c.nameZh : c.shortEn;
      return {
        id: c.id,
        x: xOf(snapshot.values[c.id]),
        y: yOf(snapshot.deltas[c.id]),
        nameLen: Math.max(displayName.length, 6),
        isHeadline: c.isHeadline,
      };
    });
    return layoutLabels(
      rawPts,
      { left: PAD_L + 3, right: SVG_W - PAD_R - 3, top: PAD_T + 3, bottom: PAD_T + INNER_H - 3 },
      crossX,
      crossY
    );
  }, [snapshot, xOf, yOf, crossX, crossY, isTw, isZh]);

  const viewBoxStr = useMemo(() => {
    const vw = SVG_W / view.zoom;
    const vh = SVG_H / view.zoom;
    const x = view.cx - vw / 2;
    const y = view.cy - vh / 2;
    return `${x.toFixed(2)} ${y.toFixed(2)} ${vw.toFixed(2)} ${vh.toFixed(2)}`;
  }, [view]);

  const clientToSvg = useCallback((clientX: number, clientY: number): { x: number; y: number } | null => {
    const svg = svgRef.current;
    if (!svg) return null;
    const ctm = svg.getScreenCTM();
    if (ctm) {
      const pt = svg.createSVGPoint();
      pt.x = clientX;
      pt.y = clientY;
      const mapped = pt.matrixTransform(ctm.inverse());
      return { x: mapped.x, y: mapped.y };
    }
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const vw = SVG_W / view.zoom;
    const vh = SVG_H / view.zoom;
    const vx = view.cx - vw / 2;
    const vy = view.cy - vh / 2;
    return {
      x: vx + ((clientX - rect.left) / rect.width) * vw,
      y: vy + ((clientY - rect.top) / rect.height) * vh,
    };
  }, [view]);

  const snapToNearestDot = useCallback(
    (clientX: number, clientY: number) => {
      const mapped = clientToSvg(clientX, clientY);
      if (!mapped) return;
      let bestId: PmiComponentId = 'pmi';
      let bestDist = Infinity;
      for (const c of PMI_COMPONENTS) {
        const dx = xOf(snapshot.values[c.id]) - mapped.x;
        const dy = yOf(snapshot.deltas[c.id]) - mapped.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < bestDist) {
          bestDist = d2;
          bestId = c.id;
        }
      }
      setFocusedId(bestId);
    },
    [clientToSvg, snapshot, xOf, yOf]
  );

  const zoomBy = useCallback((factor: number, anchor?: { x: number; y: number }) => {
    setView((prev) => {
      const nextZoom = clamp(prev.zoom * factor, MIN_ZOOM, MAX_ZOOM);
      if (nextZoom <= 1.001) return DEFAULT_VIEW;
      if (!anchor) return clampView(nextZoom, prev.cx, prev.cy);
      const ratio = prev.zoom / nextZoom;
      const nextCx = anchor.x + (prev.cx - anchor.x) * ratio;
      const nextCy = anchor.y + (prev.cy - anchor.y) * ratio;
      return clampView(nextZoom, nextCx, nextCy);
    });
  }, []);

  const handleSvgPointerDown = useCallback(
    (e: React.PointerEvent<SVGSVGElement>) => {
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {}
      pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (pointersRef.current.size === 2) {
        const pts = Array.from(pointersRef.current.values());
        const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        const midX = (pts[0].x + pts[1].x) / 2;
        const midY = (pts[0].y + pts[1].y) / 2;
        const mapped = clientToSvg(midX, midY);
        pinchStartRef.current = {
          dist: Math.max(12, dist),
          midClientX: midX,
          midClientY: midY,
          anchorSvgX: mapped ? mapped.x : view.cx,
          anchorSvgY: mapped ? mapped.y : view.cy,
          view,
        };
        dragStartRef.current = null;
        return;
      }

      if (pointersRef.current.size === 1) {
        // Double-tap / double-click quick zoom toggle
        const now = Date.now();
        const last = lastTapRef.current;
        if (last && now - last.ts < 290 && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 28) {
          lastTapRef.current = null;
          const mapped = clientToSvg(e.clientX, e.clientY);
          if (view.zoom > 1.25) {
            setView(DEFAULT_VIEW);
          } else {
            setView(clampView(2.1, mapped ? mapped.x : SVG_W / 2, mapped ? mapped.y : SVG_H / 2));
          }
          return;
        }
        lastTapRef.current = { ts: now, x: e.clientX, y: e.clientY };

        dragStartRef.current = {
          clientX: e.clientX,
          clientY: e.clientY,
          view,
          moved: false,
        };
        if (view.zoom <= 1.001) {
          snapToNearestDot(e.clientX, e.clientY);
        }
      }
    },
    [clientToSvg, snapToNearestDot, view]
  );

  const handleSvgPointerMove = useCallback(
    (e: React.PointerEvent<SVGSVGElement>) => {
      if (pointersRef.current.has(e.pointerId)) {
        pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      }

      // Two-finger pinch zoom & pan
      if (pointersRef.current.size === 2 && pinchStartRef.current) {
        const pts = Array.from(pointersRef.current.values());
        const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        const midX = (pts[0].x + pts[1].x) / 2;
        const midY = (pts[0].y + pts[1].y) / 2;
        const svg = svgRef.current;
        if (!svg) return;
        const rect = svg.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;
        const p = pinchStartRef.current;
        const nextZoom = clamp(p.view.zoom * (dist / p.dist), MIN_ZOOM, MAX_ZOOM);
        const vw = SVG_W / nextZoom;
        const vh = SVG_H / nextZoom;
        const midDx = ((midX - p.midClientX) / rect.width) * vw;
        const midDy = ((midY - p.midClientY) / rect.height) * vh;
        const ratio = p.view.zoom / nextZoom;
        const nextCx = p.anchorSvgX + (p.view.cx - p.anchorSvgX) * ratio - midDx;
        const nextCy = p.anchorSvgY + (p.view.cy - p.anchorSvgY) * ratio - midDy;
        setView(clampView(nextZoom, nextCx, nextCy));
        return;
      }

      // One-finger / mouse pan when zoomed in
      if (dragStartRef.current && pointersRef.current.size === 1) {
        const ds = dragStartRef.current;
        const moveDist = Math.hypot(e.clientX - ds.clientX, e.clientY - ds.clientY);
        if (moveDist > 6) ds.moved = true;

        if (ds.view.zoom > 1.001) {
          const svg = svgRef.current;
          if (!svg) return;
          const rect = svg.getBoundingClientRect();
          if (rect.width <= 0 || rect.height <= 0) return;
          const vw = SVG_W / ds.view.zoom;
          const vh = SVG_H / ds.view.zoom;
          const scaleX = vw / rect.width;
          const scaleY = vh / rect.height;
          const nextCx = ds.view.cx - (e.clientX - ds.clientX) * scaleX;
          const nextCy = ds.view.cy - (e.clientY - ds.clientY) * scaleY;
          setView(clampView(ds.view.zoom, nextCx, nextCy));
        } else {
          snapToNearestDot(e.clientX, e.clientY);
        }
        return;
      }

      // Desktop mouse hover follows nearest dot
      if (e.pointerType === 'mouse' && pointersRef.current.size === 0) {
        snapToNearestDot(e.clientX, e.clientY);
      }
    },
    [snapToNearestDot]
  );

  const handleSvgPointerUp = useCallback(
    (e: React.PointerEvent<SVGSVGElement>) => {
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {}

      const ds = dragStartRef.current;
      if (ds && !ds.moved && ds.view.zoom > 1.001 && pointersRef.current.size === 1) {
        snapToNearestDot(e.clientX, e.clientY);
      }

      pointersRef.current.delete(e.pointerId);
      if (pointersRef.current.size < 2) {
        pinchStartRef.current = null;
      }
      if (pointersRef.current.size === 0) {
        dragStartRef.current = null;
      }
    },
    [snapToNearestDot]
  );

  const handleWheel = useCallback(
    (e: React.WheelEvent<SVGSVGElement>) => {
      if (!isExpanded && view.zoom <= 1.001 && e.deltaY > 0) return;
      e.preventDefault();
      const mapped = clientToSvg(e.clientX, e.clientY);
      const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
      zoomBy(factor, mapped ?? undefined);
    },
    [clientToSvg, isExpanded, view.zoom, zoomBy]
  );

  if (!open) return null;

  const focusedDef = PMI_COMPONENT_MAP[focusedId];
  const focusedLevel = snapshot.values[focusedId];
  const focusedDelta = snapshot.deltas[focusedId];
  const focusedPrev = Number((focusedLevel - focusedDelta).toFixed(1));
  const focusedQuad = resolveQuadrant(focusedLevel, focusedDelta);

  const quadMeta: Record<QuadrantKey, { zh: string; tw: string; en: string; color: string }> = {
    exp_acc: { zh: '扩张加速 ↗', tw: '擴張加速 ↗', en: 'Expanding Faster ↗', color: palette.up.hex },
    exp_slow: { zh: '扩张放缓 ▼', tw: '擴張放緩 ▼', en: 'Expanding Slower ▼', color: '#0F766E' },
    con_ease: { zh: '收缩缓解 ▲', tw: '收縮緩解 ▲', en: 'Contraction Easing ▲', color: '#D97706' },
    con_deep: { zh: '收缩加深 ↙', tw: '收縮加深 ↙', en: 'Deepening Contraction ↙', color: palette.down.hex },
  };

  const title = isTw
    ? `${snapshot.year}年${snapshot.month}月製造業PMI分項全景`
    : isZh
    ? `${snapshot.year}年${snapshot.month}月制造业PMI分项全景`
    : `${snapshot.ym} Manufacturing PMI Panorama`;

  const getSignedTextClass = (v: number) => {
    if (v > 0) return palette.up.textClass;
    if (v < 0) return palette.down.textClass;
    return palette.flatTextClass;
  };

  const renderSvgChart = (expanded: boolean) => (
    <svg
      ref={svgRef}
      viewBox={viewBoxStr}
      preserveAspectRatio="xMidYMid meet"
      className={`w-full touch-none select-none overflow-hidden ${
        view.zoom > 1.01 ? 'cursor-grab active:cursor-grabbing' : 'cursor-crosshair'
      } ${
        expanded
          ? 'h-full min-h-[260px]'
          : 'portrait:h-[340px] portrait:sm:h-[460px] portrait:lg:h-[520px] landscape:h-full landscape:max-h-full'
      }`}
      onPointerDown={handleSvgPointerDown}
      onPointerMove={handleSvgPointerMove}
      onPointerUp={handleSvgPointerUp}
      onPointerCancel={handleSvgPointerUp}
      onWheel={handleWheel}
    >
      {/* Full-canvas transparent capture rect */}
      <rect x={0} y={0} width={SVG_W} height={SVG_H} fill="transparent" />

      {/* Subtle Translucent Four Quadrant Fills */}
      <rect
        x={PAD_L}
        y={PAD_T}
        width={Math.max(0, crossX - PAD_L)}
        height={Math.max(0, crossY - PAD_T)}
        fill="#F59E0B"
        fillOpacity={0.075}
      />
      <rect
        x={crossX}
        y={PAD_T}
        width={Math.max(0, SVG_W - PAD_R - crossX)}
        height={Math.max(0, crossY - PAD_T)}
        fill={palette.up.hex}
        fillOpacity={0.08}
      />
      <rect
        x={PAD_L}
        y={crossY}
        width={Math.max(0, crossX - PAD_L)}
        height={Math.max(0, PAD_T + INNER_H - crossY)}
        fill={palette.down.hex}
        fillOpacity={0.065}
      />
      <rect
        x={crossX}
        y={crossY}
        width={Math.max(0, SVG_W - PAD_R - crossX)}
        height={Math.max(0, PAD_T + INNER_H - crossY)}
        fill="#10B981"
        fillOpacity={0.07}
      />

      {/* Gridlines */}
      {xTicks.map((tv) => (
        <g key={`x-${tv}`}>
          <line
            x1={xOf(tv)}
            x2={xOf(tv)}
            y1={PAD_T}
            y2={PAD_T + INNER_H}
            stroke="currentColor"
            strokeOpacity={tv === 50 ? 0.58 : 0.085}
            strokeWidth={tv === 50 ? 1.8 : 1}
          />
          <text
            x={xOf(tv)}
            y={PAD_T + INNER_H + 18}
            textAnchor="middle"
            className={`text-[11px] font-mono ${
              tv === 50
                ? 'fill-neutral-900 dark:fill-neutral-100 font-bold'
                : 'fill-neutral-500 dark:fill-neutral-400'
            }`}
          >
            {tv % 1 === 0 ? tv : tv.toFixed(1)}
          </text>
        </g>
      ))}

      {yTicks.map((tv) => (
        <g key={`y-${tv}`}>
          <line
            x1={PAD_L}
            x2={SVG_W - PAD_R}
            y1={yOf(tv)}
            y2={yOf(tv)}
            stroke="currentColor"
            strokeOpacity={tv === 0 ? 0.58 : 0.085}
            strokeWidth={tv === 0 ? 1.8 : 1}
          />
          <text
            x={PAD_L - 8}
            y={yOf(tv) + 4}
            textAnchor="end"
            className={`text-[11px] font-mono ${
              tv === 0
                ? 'fill-neutral-900 dark:fill-neutral-100 font-bold'
                : 'fill-neutral-500 dark:fill-neutral-400'
            }`}
          >
            {tv > 0 ? `+${tv}` : tv}
          </text>
        </g>
      ))}

      {/* Quadrant Corner Labels */}
      <text
        x={PAD_L + 10}
        y={PAD_T + 17}
        className="text-[11.5px] font-bold fill-amber-600 dark:fill-amber-400"
      >
        {isTw ? '收縮緩解 ▲' : isZh ? '收缩缓解 ▲' : 'Easing ▲'}
      </text>
      <text
        x={SVG_W - PAD_R - 10}
        y={PAD_T + 17}
        textAnchor="end"
        fill={palette.up.hex}
        className="text-[11.5px] font-bold"
      >
        {isTw ? '擴張加速 ↗' : isZh ? '扩张加速 ↗' : 'Accelerating ↗'}
      </text>
      <text
        x={PAD_L + 10}
        y={PAD_T + INNER_H - 9}
        fill={palette.down.hex}
        className="text-[11.5px] font-bold"
      >
        {isTw ? '收縮加深 ↙' : isZh ? '收缩加深 ↙' : 'Deepening ↙'}
      </text>
      <text
        x={SVG_W - PAD_R - 10}
        y={PAD_T + INNER_H - 9}
        textAnchor="end"
        className="text-[11.5px] font-bold fill-teal-700 dark:fill-teal-400"
      >
        {isTw ? '擴張放緩 ▼' : isZh ? '扩张放缓 ▼' : 'Slowing ▼'}
      </text>

      {/* Axis Titles */}
      <text
        x={PAD_L + INNER_W / 2}
        y={SVG_H - 7}
        textAnchor="middle"
        className="text-[11.5px] font-semibold fill-neutral-600 dark:fill-neutral-300"
      >
        {isZh ? 'PMI水平（50 = 荣枯线）' : 'PMI Level (50 = Expansion Threshold)'}
      </text>
      <text
        transform={`translate(15, ${PAD_T + INNER_H / 2}) rotate(-90)`}
        textAnchor="middle"
        className="text-[11px] font-semibold fill-neutral-600 dark:fill-neutral-300"
      >
        {isZh ? `环比变化（相对 ${snapshot.prevYm}，百分点）` : `MoM Change vs ${snapshot.prevYm} (pt)`}
      </text>

      {/* Leader Lines */}
      {labelLayouts.map((lbl) => {
        const isActive = lbl.id === focusedId;
        return (
          <line
            key={`ln-${lbl.id}`}
            x1={lbl.dx}
            y1={lbl.dy}
            x2={lbl.lx}
            y2={lbl.ly}
            stroke="currentColor"
            strokeOpacity={isActive ? 0.72 : 0.3}
            strokeWidth={isActive ? 1.5 : 0.95}
          />
        );
      })}

      {/* Label Callout Boxes */}
      {labelLayouts.map((lbl) => {
        const comp = PMI_COMPONENT_MAP[lbl.id];
        const isActive = lbl.id === focusedId;
        const val = snapshot.values[lbl.id];
        const delta = snapshot.deltas[lbl.id];
        const dotColor = delta >= 0 ? palette.up.hex : palette.down.hex;
        return (
          <g key={`lb-${lbl.id}`}>
            <rect
              x={lbl.lx - lbl.w / 2}
              y={lbl.ly - lbl.h / 2}
              width={lbl.w}
              height={lbl.h}
              rx={6}
              fill="#FFFFFF"
              fillOpacity={0.96}
              stroke={isActive ? dotColor : 'rgba(128,128,128,0.32)'}
              strokeWidth={isActive ? 1.7 : 0.95}
              className="dark:fill-[#2C2C2E]"
            />
            <text
              x={lbl.lx}
              y={lbl.ly - 2.5}
              textAnchor="middle"
              className={`text-[10.5px] ${
                isActive
                  ? 'font-bold fill-neutral-900 dark:fill-neutral-50'
                  : 'font-semibold fill-neutral-800 dark:fill-neutral-100'
              }`}
            >
              {isTw ? comp.nameTw : isZh ? comp.nameZh : comp.shortEn}
            </text>
            <text
              x={lbl.lx}
              y={lbl.ly + 11}
              textAnchor="middle"
              className="text-[10px] font-mono font-bold fill-neutral-600 dark:fill-neutral-300"
            >
              {val.toFixed(1)} ({fmtSigned(delta)})
            </text>
          </g>
        );
      })}

      {/* Scatter Dots */}
      {PMI_COMPONENTS.map((comp) => {
        const val = snapshot.values[comp.id];
        const delta = snapshot.deltas[comp.id];
        const cx = xOf(val);
        const cy = yOf(delta);
        const isHeadline = Boolean(comp.isHeadline);
        const isActive = comp.id === focusedId;
        const fillHex = delta >= 0 ? palette.up.hex : palette.down.hex;
        const r = isHeadline ? (isActive ? 13 : 11.5) : isActive ? 9.5 : 7.2;

        return (
          <g key={`dot-${comp.id}`}>
            {isActive && <circle cx={cx} cy={cy} r={r + 5} fill={fillHex} fillOpacity={0.22} />}
            <circle
              cx={cx}
              cy={cy}
              r={r}
              fill={fillHex}
              stroke={isHeadline ? '#111827' : '#FFFFFF'}
              strokeWidth={isHeadline ? 2.6 : 1.7}
              className={isHeadline ? 'dark:stroke-white' : undefined}
            />
          </g>
        );
      })}
    </svg>
  );

  const renderZoomToolbar = (expanded: boolean) => (
    <div className="flex items-center gap-1 shrink-0">
      <button
        type="button"
        onClick={() => zoomBy(1 / 1.35)}
        disabled={view.zoom <= MIN_ZOOM + 0.01}
        className="w-7 h-7 rounded-lg flex items-center justify-center bg-black/[0.045] dark:bg-white/[0.08] disabled:opacity-35 text-neutral-700 dark:text-neutral-200 hover:bg-black/[0.08] dark:hover:bg-white/[0.14] transition-colors cursor-pointer"
        aria-label={isZh ? '缩小' : 'Zoom out'}
      >
        <ZoomOut className="w-3.5 h-3.5" />
      </button>
      <span className="min-w-[38px] text-center text-[10.5px] font-mono font-bold text-neutral-600 dark:text-neutral-300 tabular-nums">
        {Math.round(view.zoom * 100)}%
      </span>
      <button
        type="button"
        onClick={() => zoomBy(1.35)}
        disabled={view.zoom >= MAX_ZOOM - 0.01}
        className="w-7 h-7 rounded-lg flex items-center justify-center bg-black/[0.045] dark:bg-white/[0.08] disabled:opacity-35 text-neutral-700 dark:text-neutral-200 hover:bg-black/[0.08] dark:hover:bg-white/[0.14] transition-colors cursor-pointer"
        aria-label={isZh ? '放大' : 'Zoom in'}
      >
        <ZoomIn className="w-3.5 h-3.5" />
      </button>
      {view.zoom > 1.02 && (
        <button
          type="button"
          onClick={() => setView(DEFAULT_VIEW)}
          className="w-7 h-7 rounded-lg flex items-center justify-center bg-black/[0.045] dark:bg-white/[0.08] text-neutral-700 dark:text-neutral-200 hover:bg-black/[0.08] dark:hover:bg-white/[0.14] transition-colors cursor-pointer"
          aria-label={isZh ? '还原视图' : 'Reset zoom'}
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>
      )}
      <button
        type="button"
        onClick={() => {
          setIsExpanded((v) => !v);
        }}
        className="h-7 px-2 rounded-lg flex items-center gap-1 bg-sky-500/12 hover:bg-sky-500/20 border border-sky-500/25 text-sky-700 dark:text-sky-300 text-[10.5px] font-bold transition-colors cursor-pointer"
        aria-label={expanded ? (isZh ? '退出全屏放大' : 'Exit fullscreen') : (isZh ? '全屏放大全景图' : 'Expand fullscreen')}
      >
        {expanded ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
        <span className="hidden xs:inline sm:inline">
          {expanded ? (isZh ? '收起' : 'Exit') : (isTw ? '放大全景' : isZh ? '放大全景' : 'Expand')}
        </span>
      </button>
    </div>
  );

  return createPortal(
    <>
      <div
        className="fixed inset-0 z-[70] flex items-center justify-center p-1.5 sm:p-3 landscape:overflow-hidden landscape:pt-[max(0.45rem,calc(env(safe-area-inset-top)+0.2rem))] landscape:pb-[max(0.45rem,calc(env(safe-area-inset-bottom)+0.2rem))] landscape:pl-[max(0.6rem,calc(env(safe-area-inset-left)+0.25rem))] landscape:pr-[max(0.6rem,calc(env(safe-area-inset-right)+0.25rem))] bg-black/45 dark:bg-black/65 backdrop-blur-md animate-fade-in"
        onClick={handleClose}
        dir={isRtl ? 'rtl' : 'ltr'}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-label={title}
          className="econ-modal-cq w-full max-w-[1040px] landscape:my-0 landscape:max-w-[min(96vw,1240px)] max-h-[95vh] sm:max-h-[93vh] landscape:h-full landscape:max-h-[min(820px,100%)] landscape:min-h-0 flex flex-col gap-2 landscape:gap-1.5 lg:landscape:gap-2 rounded-[22px] sm:rounded-[28px] bg-[#F5F5F7]/95 dark:bg-[#1C1C1E]/95 [.amoled-mode_&]:bg-[#09090B]/96 backdrop-blur-2xl border border-black/[0.08] dark:border-white/[0.1] shadow-[0_24px_60px_rgba(0,0,0,0.28)] p-2.5 sm:p-4 landscape:p-2.5 lg:landscape:p-3.5 overflow-y-auto landscape:overflow-hidden overscroll-contain animate-modal-sheet"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="shrink-0 flex items-start justify-between gap-2 px-0.5 [@media(max-height:540px)]:pb-0.5">
            <div className="min-w-0">
              <h3 className="econ-modal-title text-[15px] sm:text-[18px] [@media(max-height:540px)]:text-[13.5px] font-bold tracking-tight text-neutral-900 dark:text-neutral-50 truncate">
                {title}
              </h3>
              <div className="flex flex-wrap items-center gap-x-1.5 text-[10.5px] sm:text-[11.5px] [@media(max-height:540px)]:text-[9.5px] text-neutral-500 dark:text-neutral-400 mt-0.5 landscape:hidden">
                <span className="truncate">
                  {isZh
                    ? `横轴 = PMI水平（50为荣枯线），纵轴 = 相对 ${snapshot.prevYm} 环比变化`
                    : `X = Level (50 threshold), Y = MoM vs ${snapshot.prevYm}`}
                </span>
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => void syncLive(true)}
                disabled={isLoading}
                className="w-8 h-8 [@media(max-height:540px)]:w-7 [@media(max-height:540px)]:h-7 rounded-full flex items-center justify-center text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100 hover:bg-black/[0.05] dark:hover:bg-white/[0.08] transition-colors cursor-pointer"
                aria-label={isZh ? '联网刷新最新PMI' : 'Sync live PMI'}
              >
                <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
              </button>
              <CircleCloseButton onClick={handleClose} dataBack ariaLabel={isZh ? '关闭' : 'Close'} />
            </div>
          </div>

          {/* Year & Month Selector Bar */}
          <div className="shrink-0 flex flex-wrap landscape:flex-nowrap items-center gap-1.5 px-1 py-1 [@media(max-height:540px)]:py-0.5 rounded-xl bg-black/[0.045] dark:bg-white/[0.06]">
            <button
              type="button"
              disabled={selectedIdx <= 0}
              onClick={() => setSelectedIdx((n) => Math.max(0, n - 1))}
              className="w-7 h-7 [@media(max-height:540px)]:w-6 [@media(max-height:540px)]:h-6 rounded-lg flex items-center justify-center bg-white/80 dark:bg-white/[0.08] disabled:opacity-35 text-neutral-700 dark:text-neutral-200 hover:bg-white cursor-pointer"
              aria-label={isZh ? '上一个月' : 'Previous month'}
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            <select
              value={snapshot.year}
              onChange={(e) => handleYearChange(Number(e.target.value))}
              className="h-7 [@media(max-height:540px)]:h-6 px-2 rounded-lg bg-white dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.1] text-xs [@media(max-height:540px)]:text-[11px] font-mono font-bold text-neutral-900 dark:text-neutral-50 outline-none cursor-pointer"
            >
              {availableYears.map((y) => (
                <option key={y} value={y}>
                  {y}
                  {isZh ? '年' : ''}
                </option>
              ))}
            </select>

            <div className="flex-1 min-w-[150px] flex items-center gap-1 overflow-x-auto no-scrollbar">
              {monthsInSelectedYear.map(({ item, idx }) => {
                const active = idx === selectedIdx;
                return (
                  <button
                    key={item.ym}
                    type="button"
                    onClick={() => setSelectedIdx(idx)}
                    className={`shrink-0 px-2 py-1 [@media(max-height:540px)]:py-0.5 rounded-lg text-[11px] [@media(max-height:540px)]:text-[10px] font-mono font-bold transition-all cursor-pointer ${
                      active
                        ? 'bg-white dark:bg-[#2C2C2E] text-neutral-900 dark:text-neutral-50 shadow-xs'
                        : 'text-neutral-500 dark:text-neutral-400 hover:text-neutral-800 dark:hover:text-neutral-200'
                    }`}
                  >
                    {item.month}
                    {isZh ? '月' : ''}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              disabled={selectedIdx >= timeline.length - 1}
              onClick={() => setSelectedIdx((n) => Math.min(timeline.length - 1, n + 1))}
              className="w-7 h-7 [@media(max-height:540px)]:w-6 [@media(max-height:540px)]:h-6 rounded-lg flex items-center justify-center bg-white/80 dark:bg-white/[0.08] disabled:opacity-35 text-neutral-700 dark:text-neutral-200 hover:bg-white cursor-pointer"
              aria-label={isZh ? '下一个月' : 'Next month'}
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {/* Landscape 7:5 Split Body (exact portrait stack preserved via contents/order) */}
          <div className="flex flex-col gap-2 landscape:flex-1 landscape:grid landscape:grid-cols-12 landscape:min-h-0 landscape:gap-2.5 lg:landscape:gap-3.5 landscape:items-stretch landscape:overflow-hidden">
            <div className="contents landscape:flex landscape:flex-col landscape:justify-between landscape:gap-2 landscape:col-span-5 landscape:h-full landscape:min-h-0 landscape:max-h-full landscape:overflow-y-auto landscape:overscroll-contain landscape:order-2 landscape:pb-1">
              {/* Landscape-only axis & period explanation */}
              <div className="hidden landscape:block shrink-0 rounded-xl bg-black/[0.03] dark:bg-white/[0.04] px-2.5 py-1.5 text-[10px] leading-relaxed text-neutral-600 dark:text-neutral-300">
                {isZh
                  ? `横轴 = PMI水平（50为荣枯线），纵轴 = 相对 ${snapshot.prevYm} 环比变化`
                  : `X = Level (50 threshold), Y = MoM vs ${snapshot.prevYm}`}
              </div>
              {/* Dynamic KPI Strip */}
              <div className="shrink-0 order-1 grid grid-cols-4 landscape:grid-cols-2 gap-1.5 [@media(max-height:540px)]:gap-1 tabular-nums">
            <div className="rounded-xl bg-white/85 dark:bg-white/[0.05] border border-black/[0.05] dark:border-white/[0.07] px-2 py-1.5">
              <div className="text-[9.5px] sm:text-[10px] font-medium text-neutral-500 dark:text-neutral-400 truncate">
                {isTw ? '當前分項' : isZh ? '当前分项' : 'Component'}
              </div>
              <div className="text-[11.5px] sm:text-[13px] font-extrabold text-neutral-900 dark:text-neutral-50 leading-tight mt-0.5 truncate">
                {isTw ? focusedDef.nameTw : isZh ? focusedDef.nameZh : focusedDef.nameEn}
              </div>
              <div className="text-[9.5px] font-bold truncate" style={{ color: quadMeta[focusedQuad].color }}>
                {isTw ? quadMeta[focusedQuad].tw : isZh ? quadMeta[focusedQuad].zh : quadMeta[focusedQuad].en}
              </div>
            </div>

            <div className="rounded-xl bg-white/85 dark:bg-white/[0.05] border border-black/[0.05] dark:border-white/[0.07] px-2 py-1.5">
              <div className="text-[9.5px] sm:text-[10px] font-medium text-neutral-500 dark:text-neutral-400 truncate">
                {isTw ? 'PMI水平' : isZh ? 'PMI水平' : 'Level'}
              </div>
              <div className="text-sm sm:text-base font-extrabold text-neutral-900 dark:text-neutral-50 leading-tight mt-0.5">
                {focusedLevel.toFixed(1)}
              </div>
              <div className={`text-[9.5px] font-semibold truncate ${getSignedTextClass(focusedLevel - 50)}`}>
                {isZh ? `较荣枯线 ${fmtSigned(focusedLevel - 50)}` : `vs 50: ${fmtSigned(focusedLevel - 50)}`}
              </div>
            </div>

            <div className="rounded-xl bg-white/85 dark:bg-white/[0.05] border border-black/[0.05] dark:border-white/[0.07] px-2 py-1.5">
              <div className="text-[9.5px] sm:text-[10px] font-medium text-neutral-500 dark:text-neutral-400 truncate">
                {isTw ? '環比變化' : isZh ? '环比变化' : 'MoM Δ'}
              </div>
              <div className={`text-sm sm:text-base font-extrabold leading-tight mt-0.5 ${getSignedTextClass(focusedDelta)}`}>
                {fmtSigned(focusedDelta)}
                <span className="text-[10px] ml-0.5 font-semibold">pt</span>
              </div>
              <div className="text-[9.5px] font-medium text-neutral-500 dark:text-neutral-400 truncate">
                {isZh ? `上月 ${focusedPrev.toFixed(1)}` : `Prev ${focusedPrev.toFixed(1)}`}
              </div>
            </div>

            <div className="rounded-xl bg-white/85 dark:bg-white/[0.05] border border-black/[0.05] dark:border-white/[0.07] px-2 py-1.5">
              <div className="text-[9.5px] sm:text-[10px] font-medium text-neutral-500 dark:text-neutral-400 truncate">
                {isTw ? '分項廣度' : isZh ? '分项广度' : 'Breadth'}
              </div>
              <div className="text-[12.5px] sm:text-sm font-extrabold leading-tight mt-0.5 flex items-center gap-1">
                <span className={palette.up.textClass}>{monthCounts.up}↑</span>
                <span className="text-neutral-300 dark:text-neutral-600">/</span>
                <span className={palette.down.textClass}>{monthCounts.down}↓</span>
              </div>
              <div className="text-[9.5px] font-medium text-neutral-500 dark:text-neutral-400 truncate">
                {isZh ? `扩张区间 ${monthCounts.exp}/14` : `≥50: ${monthCounts.exp}/14`}
              </div>
              </div>
            </div>
            {/* end KPI strip */}

            {/* Continuous Timeline Slider */}
            <div className="shrink-0 order-3 landscape:order-2 flex items-center gap-2.5 px-2 py-1 rounded-xl bg-black/[0.035] dark:bg-white/[0.05]">
              <span className="text-[10px] font-mono font-semibold text-neutral-500 dark:text-neutral-400 shrink-0">
                {timeline[0]?.ym}
              </span>
              <input
                type="range"
                min={0}
                max={Math.max(0, timeline.length - 1)}
                value={selectedIdx}
                onChange={(e) => setSelectedIdx(Number(e.target.value))}
                className="flex-1 h-1.5 accent-neutral-800 dark:accent-neutral-200 cursor-pointer"
                aria-label={isZh ? '拖动切换月份' : 'Scrub month'}
              />
              <span className="text-[10px] font-mono font-semibold text-neutral-500 dark:text-neutral-400 shrink-0">
                {timeline[timeline.length - 1]?.ym}
              </span>
            </div>

            {/* Source Footer */}
            <div className="shrink-0 order-4 landscape:order-3 text-[10px] text-neutral-500 dark:text-neutral-400 px-1 flex flex-wrap items-center justify-between gap-1">
              <span>
                {isTw
                  ? '來源：中國國家統計局 / 中物聯（聯網自動同步；2026年1月、5–11月為全14項官方核驗快照，2–4月含官方錨點，歷史月份按官方合成權重公式校準）'
                  : isZh
                  ? '来源：中国国家统计局 / 中物联（联网自动同步；2026年1月、5–11月为全14项官方核验快照，2–4月含官方锚点，历史月份按官方合成权重公式校准）'
                  : 'Source: NBS / CFLP (live sync; 2026-01 & 2026-05~11 full 14-item verified)'}
              </span>
              <span className="font-mono sm:hidden">
                {snapshot.isVerifiedAnchor || snapshot.isLive
                  ? isZh ? '官方实绩' : 'Verified'
                  : isZh ? '权重校准' : 'Calibrated'}
              </span>
            </div>
            </div>

            {/* Four-Quadrant Panorama Scatter Chart Card */}
            <div className="order-2 landscape:order-1 landscape:col-span-7 landscape:min-h-0 landscape:h-full landscape:flex landscape:flex-col landscape:overflow-hidden rounded-2xl bg-white/90 dark:bg-white/[0.04] border border-black/[0.05] dark:border-white/[0.07] p-2 sm:p-3 [@media(max-height:540px)]:p-1.5">
            {/* Compact legend + zoom / fullscreen toolbar */}
            <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 text-[10.5px] sm:text-[11px] [@media(max-height:540px)]:text-[10px] mb-1.5 [@media(max-height:540px)]:mb-1 px-0.5">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 font-medium text-neutral-600 dark:text-neutral-300">
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: palette.up.hex }} />
                  {isZh ? '环比上行' : 'MoM Up'}
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: palette.down.hex }} />
                  {isZh ? '环比下行' : 'MoM Down'}
                </span>
                <span className="inline-flex items-center gap-1">
                  <span
                    className="w-2.5 h-2.5 rounded-full border-2 border-neutral-900 dark:border-white"
                    style={{ backgroundColor: snapshot.deltas.pmi >= 0 ? palette.up.hex : palette.down.hex }}
                  />
                  {isZh ? '总指数' : 'PMI'}
                </span>
              </div>
              {renderZoomToolbar(false)}
            </div>

            {!isExpanded && (
              <div className="econ-chart-cq landscape:flex-1 landscape:min-h-0 landscape:flex landscape:items-center landscape:justify-center landscape:overflow-hidden">
                {renderSvgChart(false)}
              </div>
            )}

            <div className="shrink-0 mt-1 flex items-center justify-between text-[10px] [@media(max-height:540px)]:text-[9.5px] text-neutral-400 dark:text-neutral-500 px-0.5">
              <span>
                {view.zoom > 1.01
                  ? isZh
                    ? '拖动平移全景 · 轻点选定分项 · 双指/双击缩放'
                    : 'Drag to pan · Tap dot · Pinch/double-tap zoom'
                  : isZh
                  ? '拖动切换分项 · 双指捏合或双击放大全景'
                  : 'Drag to inspect · Pinch or double-tap to zoom'}
              </span>
              <span className="font-mono hidden sm:inline">
                {snapshot.isVerifiedAnchor || snapshot.isLive
                  ? isZh ? '官方实绩' : 'Verified'
                  : isZh ? '权重校准' : 'Calibrated'}
              </span>
            </div>
          </div>
          </div>
        </div>
      </div>

      {/* Dedicated Fullscreen Magnify Overlay (especially crisp on mobile) */}
      {isExpanded && (
        <div
          className="fixed inset-0 z-[80] flex flex-col bg-[#F5F5F7]/98 dark:bg-[#141416]/98 [.amoled-mode_&]:bg-[#050507]/99 backdrop-blur-xl p-2 sm:p-3 gap-2 animate-fade-in"
          dir={isRtl ? 'rtl' : 'ltr'}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-1">
            <div className="min-w-0 flex items-center gap-2">
              <span className="text-[13.5px] sm:text-[15px] font-bold text-neutral-900 dark:text-neutral-50 truncate">
                {title}
              </span>
              <span className="hidden xs:inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white/90 dark:bg-white/[0.08] border border-black/[0.06] dark:border-white/[0.1] text-[10.5px] font-mono tabular-nums shrink-0">
                <strong className="text-neutral-900 dark:text-neutral-50">
                  {isTw ? focusedDef.nameTw : isZh ? focusedDef.nameZh : focusedDef.shortEn}
                </strong>
                <span>{focusedLevel.toFixed(1)}</span>
                <span className={getSignedTextClass(focusedDelta)}>({fmtSigned(focusedDelta)})</span>
              </span>
            </div>
            {renderZoomToolbar(true)}
          </div>

          <div className="flex-1 min-h-0 rounded-2xl bg-white/95 dark:bg-white/[0.04] border border-black/[0.06] dark:border-white/[0.09] p-1.5 sm:p-2.5 overflow-hidden flex flex-col">
            {renderSvgChart(true)}
          </div>

          <div className="shrink-0 flex items-center gap-2 px-2 py-1 rounded-xl bg-black/[0.045] dark:bg-white/[0.06]">
            <button
              type="button"
              disabled={selectedIdx <= 0}
              onClick={() => setSelectedIdx((n) => Math.max(0, n - 1))}
              className="w-6 h-6 rounded-md flex items-center justify-center bg-white/80 dark:bg-white/[0.1] disabled:opacity-35 text-neutral-700 dark:text-neutral-200 cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <input
              type="range"
              min={0}
              max={Math.max(0, timeline.length - 1)}
              value={selectedIdx}
              onChange={(e) => setSelectedIdx(Number(e.target.value))}
              className="flex-1 h-1.5 accent-neutral-800 dark:accent-neutral-200 cursor-pointer"
              aria-label={isZh ? '拖动切换月份' : 'Scrub month'}
            />
            <span className="text-[10.5px] font-mono font-bold text-neutral-700 dark:text-neutral-200 shrink-0">
              {snapshot.ym}
            </span>
            <button
              type="button"
              disabled={selectedIdx >= timeline.length - 1}
              onClick={() => setSelectedIdx((n) => Math.min(timeline.length - 1, n + 1))}
              className="w-6 h-6 rounded-md flex items-center justify-center bg-white/80 dark:bg-white/[0.1] disabled:opacity-35 text-neutral-700 dark:text-neutral-200 cursor-pointer"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </>,
    document.body
  );
};
