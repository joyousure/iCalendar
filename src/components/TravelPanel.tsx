import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  Train,
  Plane,
  Bus,
  ArrowRightLeft,
  CalendarPlus,
  RefreshCw,
  Star,
  ChevronDown,
  ChevronUp,
  Plus,
  Search,
  X,
  Check,
  AlertTriangle,
  Sparkles,
  Clock,
} from 'lucide-react';
import { AppSettings, CalendarEvent } from '../types/calendar';
import { isChineseLocale } from '../utils/i18n';
import { normalizeSearchText } from '../data/worldCities';
import { readStorageJson, writeStorageJson } from '../utils/storage';
import { loadTravelRouteCacheIdb, saveTravelRouteCacheIdb } from '../utils/offlineDb';
import { BACK_PRIORITY, useSystemBackLayer } from '../utils/systemBack';
import {
  TravelTopTab,
  TravelCategoryFilter,
  TravelSortOption,
  TransitRegionTag,
  RichTrainItem,
  RichFlightItem,
  TransitTransferOption,
  TravelDirectoryHub,
  RAIL_HUB_STATIONS,
  AIRPORT_HUB_DIRECTORY,
  getTravelProLabels,
  getRichTrainList,
  getRichFlightList,
  getTransitTransfers,
  resolveDualCodeHub,
  queryDynamic12306Trains,
  queryDynamicGlobalFlights,
  matchTransfersForArrivalHub,
  computeCrossDayRecommendation,
  computeArrivalDayOffset,
  addDaysToDateStr,
} from '../data/travelData';
import {
  LiveTravelSyncSnapshot,
  loadCachedTravelSync,
  fetchLiveTravelSync,
  evaluate12306BookingWindow,
  fetchLive12306ForRoute,
  fetchLiveFlightsForRoute,
  parseTravelSmsText,
} from '../utils/travelLiveSync';

interface TravelPanelProps {
  settings: AppSettings;
  todayStr: string;
  events: CalendarEvent[];
  onUpdateEvent: (event: CalendarEvent) => void;
  showToast: (msg: string) => void;
  onClose: () => void;
}

type UnifiedIntercityItem =
  | {
      kind: 'train';
      id: string;
      code: string;
      depart: string;
      arrive: string;
      arrivalDayOffset: number;
      durationMinutes: number;
      minPrice: number;
      train: RichTrainItem;
    }
  | {
      kind: 'flight';
      id: string;
      code: string;
      depart: string;
      arrive: string;
      arrivalDayOffset: number;
      durationMinutes: number;
      minPrice: number;
      flight: RichFlightItem;
    };

interface ConflictMatch {
  id: string;
  title: string;
  startTime: string;
  endTime: string;
}

function toTimestampMs(dateStr: string, hhmm: string): number {
  const dm = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const tm = hhmm.match(/^(\d{1,2}):(\d{2})$/);
  if (!dm || !tm) return 0;
  return Date.UTC(
    Number(dm[1]),
    Number(dm[2]) - 1,
    Number(dm[3]),
    Number(tm[1]),
    Number(tm[2])
  );
}

function addMinutesWithDate(
  dateStr: string,
  hhmm: string,
  addMins: number
): { dateStr: string; hhmm: string } {
  const baseMs = toTimestampMs(dateStr, hhmm);
  if (!baseMs) return { dateStr, hhmm };
  const dt = new Date(baseMs + addMins * 60_000);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  const h = String(dt.getUTCHours()).padStart(2, '0');
  const min = String(dt.getUTCMinutes()).padStart(2, '0');
  return { dateStr: `${y}-${m}-${d}`, hhmm: `${h}:${min}` };
}

function findTimeConflictsForRange(
  events: CalendarEvent[],
  startDate: string,
  startTime: string,
  endDate: string,
  endTime: string,
  excludeIdPrefix: string
): ConflictMatch[] {
  const startMs = toTimestampMs(startDate, startTime);
  let endMs = toTimestampMs(endDate, endTime);
  if (!startMs || !endMs) return [];
  if (endMs <= startMs) endMs += 86_400_000;

  const hits: ConflictMatch[] = [];
  for (const evt of events) {
    if (evt.isAllDay) continue;
    if (excludeIdPrefix && evt.id.startsWith(excludeIdPrefix)) continue;
    const evtStartDate = evt.startDate;
    const evtEndDate = evt.endDate || evt.startDate;
    if (evtEndDate < startDate && evtStartDate > endDate) continue;
    const sTime = evt.startTime || '00:00';
    const eTime = evt.endTime || sTime;
    const eStartMs = toTimestampMs(evtStartDate, sTime);
    let eEndMs = toTimestampMs(evtEndDate, eTime);
    if (!eStartMs) continue;
    if (eEndMs <= eStartMs) eEndMs += 30 * 60_000;
    if (startMs < eEndMs && endMs > eStartMs) {
      hits.push({
        id: evt.id,
        title: evt.title,
        startTime: sTime,
        endTime: eTime,
      });
    }
  }
  return hits.slice(0, 2);
}

function splitSmartTokens(raw: string): string[] {
  return raw
    .trim()
    .split(/[\s,，→\->/|]+/)
    .map((t) => normalizeSearchText(t))
    .filter(Boolean);
}

export const TravelPanel: React.FC<TravelPanelProps> = ({
  settings,
  todayStr,
  events,
  onUpdateEvent,
  showToast,
  onClose,
}) => {
  const lang = settings.language;
  const isTw = lang === 'zh-TW';
  const isZh = isChineseLocale(lang);
  const travelPro = useMemo(() => getTravelProLabels(lang), [lang]);

  // Top Dual-Tab State
  const [topTab, setTopTab] = useState<TravelTopTab>('intercity');
  const [categoryFilter, setCategoryFilter] = useState<TravelCategoryFilter>('all');
  const [sortOption, setSortOption] = useState<TravelSortOption>('default');
  const [showFavsOnly, setShowFavsOnly] = useState(false);

  // Unified Origin / Destination + YYYY-MM-DD Date
  const [originInput, setOriginInput] = useState('');
  const [destInput, setDestInput] = useState('');
  const [debouncedOrigin, setDebouncedOrigin] = useState('');
  const [debouncedDest, setDebouncedDest] = useState('');
  const [travelDate, setTravelDate] = useState(todayStr);

  // Hub Transit Tab Filters
  const [transitQuery, setTransitQuery] = useState('');
  const [transitRegionFilter, setTransitRegionFilter] = useState<'all' | TransitRegionTag>('all');

  // Expanded Card & Inline Transfer Checkbox State
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [includeTransferMap, setIncludeTransferMap] = useState<Record<string, boolean>>({});
  const [favIds, setFavIds] = useState<string[]>(() =>
    readStorageJson<string[]>(
      'tools_travel_favs_v1',
      (v): v is string[] => Array.isArray(v) && v.every((item) => typeof item === 'string')
    ) ?? []
  );

  // Live Sync & Route Cache State
  const [clockSync, setClockSync] = useState<LiveTravelSyncSnapshot>(() => loadCachedTravelSync());
  const [isQuerySyncing, setIsQuerySyncing] = useState(false);
  const [liveTrains, setLiveTrains] = useState<RichTrainItem[] | null>(null);
  const [liveFlights, setLiveFlights] = useState<RichFlightItem[] | null>(null);
  const [liveRouteSource, setLiveRouteSource] = useState<'none' | 'live' | 'cache'>('none');
  const [liveUpdatedHHMM, setLiveUpdatedHHMM] = useState<string>('');
  const requestSeqRef = useRef(0);

  // Custom / SMS Trip Modal State
  const [isCustomModalOpen, setIsCustomModalOpen] = useState(false);
  const [smsRawText, setSmsRawText] = useState('');
  const [customMode, setCustomMode] = useState<'train' | 'flight'>('train');
  const [customCode, setCustomCode] = useState('');
  const [customDate, setCustomDate] = useState(todayStr);
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [customDepart, setCustomDepart] = useState('09:00');
  const [customArrive, setCustomArrive] = useState('12:30');
  const [customNote, setCustomNote] = useState('');
  const [customIsIntl, setCustomIsIntl] = useState(false);

  // Register system hardware back for Custom Trip Modal
  useSystemBackLayer(
    isCustomModalOpen,
    () => setIsCustomModalOpen(false),
    BACK_PRIORITY.MODAL + 2,
    'travel-custom-sms-modal'
  );

  // Sync network clock once on mount
  useEffect(() => {
    let cancelled = false;
    fetchLiveTravelSync(false).then((snap) => {
      if (!cancelled) setClockSync(snap);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // 500ms Debounce on Origin & Destination inputs
  useEffect(() => {
    const timer = globalThis.setTimeout(() => {
      setDebouncedOrigin(originInput.trim());
      setDebouncedDest(destInput.trim());
    }, 500);
    return () => globalThis.clearTimeout(timer);
  }, [originInput, destInput]);

  // Evaluate 12306 Presale & Beijing Time Maintenance Window
  const bookingWindow = useMemo(
    () => evaluate12306BookingWindow(travelDate, clockSync.clockOffsetMs, lang),
    [travelDate, clockSync.clockOffsetMs, lang]
  );

  const originHubRes = useMemo(() => resolveDualCodeHub(debouncedOrigin), [debouncedOrigin]);
  const destHubRes = useMemo(() => resolveDualCodeHub(debouncedDest), [debouncedDest]);

  const executeLiveRouteSync = useCallback(
    async (forceClockRefresh = false) => {
      const seq = ++requestSeqRef.current;

      if (forceClockRefresh) {
        fetchLiveTravelSync(true).then((snap) => {
          if (requestSeqRef.current === seq) setClockSync(snap);
        });
      }

      const fromRes = resolveDualCodeHub(debouncedOrigin);
      const toRes = resolveDualCodeHub(debouncedDest);

      // Only attempt route-specific live sync when both endpoints resolve or user typed a route
      const railFrom = fromRes.railCode;
      const railTo = toRes.railCode;
      const airFrom = fromRes.iataCode;
      const airTo = toRes.iataCode;

      if (!railFrom && !railTo && !airFrom && !airTo) {
        setLiveTrains(null);
        setLiveFlights(null);
        setLiveRouteSource('none');
        setIsQuerySyncing(false);
        return;
      }

      const routeKey = `${railFrom || airFrom || debouncedOrigin}->${railTo || airTo || debouncedDest}:${travelDate}`;

      // 1) Read route+date cache first from unified openAppDB() store
      const cached = await loadTravelRouteCacheIdb(routeKey);
      const cachedPayload = (cached?.payload || {}) as {
        trains?: RichTrainItem[];
        flights?: RichFlightItem[];
      };
      if (requestSeqRef.current !== seq) return;
      if (cached && (Array.isArray(cachedPayload.trains) || Array.isArray(cachedPayload.flights))) {
        if (Array.isArray(cachedPayload.trains) && cachedPayload.trains.length > 0) {
          setLiveTrains(cachedPayload.trains);
        }
        if (Array.isArray(cachedPayload.flights) && cachedPayload.flights.length > 0) {
          setLiveFlights(cachedPayload.flights);
        }
        setLiveRouteSource('cache');
        const dt = new Date(cached.updatedAt);
        setLiveUpdatedHHMM(
          `${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`
        );
      } else {
        setLiveTrains(null);
        setLiveFlights(null);
        setLiveRouteSource('none');
      }

      // 2) Respect 12306 presale ceiling (>15 days) and 01:00–05:00 Beijing maintenance window
      const win = evaluate12306BookingWindow(travelDate, clockSync.clockOffsetMs, lang);
      if (win.beyondPresale || win.isMaintenance || win.isPastDate) {
        setIsQuerySyncing(false);
        return;
      }

      if (!railFrom || !railTo) {
        setIsQuerySyncing(false);
        return;
      }

      setIsQuerySyncing(true);
      try {
        const [railRes, flightRes] = await Promise.all([
          railFrom && railTo && railFrom !== railTo
            ? fetchLive12306ForRoute({
                fromCode: railFrom,
                toCode: railTo,
                travelDate,
                lang,
              })
            : Promise.resolve({ ok: false, trains: [] as RichTrainItem[], source: 'offline' as const }),
          airFrom && airTo && airFrom !== airTo
            ? fetchLiveFlightsForRoute({
                fromIata: airFrom,
                toIata: airTo,
                travelDate,
                lang,
              })
            : Promise.resolve({ ok: false, flights: [] as RichFlightItem[], source: 'offline' as const }),
        ]);

        if (requestSeqRef.current !== seq) return;

        let gotLive = false;
        if (railRes.ok && railRes.trains.length > 0) {
          setLiveTrains(railRes.trains);
          gotLive = true;
        }
        if (flightRes.ok && flightRes.flights.length > 0) {
          setLiveFlights(flightRes.flights);
          gotLive = true;
        }

        if (gotLive) {
          const now = new Date();
          setLiveUpdatedHHMM(
            `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
          );
          setLiveRouteSource('live');
          await saveTravelRouteCacheIdb(routeKey, {
            trains: railRes.ok ? railRes.trains : cachedPayload.trains || [],
            flights: flightRes.ok ? flightRes.flights : cachedPayload.flights || [],
          });
        }
      } finally {
        if (requestSeqRef.current === seq) {
          setIsQuerySyncing(false);
        }
      }
    },
    [debouncedOrigin, debouncedDest, travelDate, clockSync.clockOffsetMs, lang]
  );

  // Trigger dual-track sync when debounced inputs or travelDate change
  useEffect(() => {
    if (topTab !== 'intercity') return;
    void executeLiveRouteSync(false);
  }, [topTab, executeLiveRouteSync]);

  // Built-in rich static datasets
  const staticTrains = useMemo(() => getRichTrainList(lang), [lang]);
  const staticFlights = useMemo(() => getRichFlightList(lang), [lang]);
  const transitList = useMemo(() => getTransitTransfers(lang), [lang]);

  // Quick corridor chips (Row 3)
  const corridorChips = useMemo(
    () => [
      {
        id: 'bj-sh',
        label: isTw ? '京滬快線' : isZh ? '京沪快线' : 'BJ ⇄ SH',
        origin: isZh ? '北京' : 'Beijing',
        dest: isZh ? '上海' : 'Shanghai',
      },
      {
        id: 'bj-gz',
        label: isTw ? '京廣深' : isZh ? '京广深' : 'BJ ⇄ GZ',
        origin: isZh ? '北京' : 'Beijing',
        dest: isZh ? '广州' : 'Guangzhou',
      },
      {
        id: 'sh-cd',
        label: isTw ? '滬蓉/成渝' : isZh ? '沪蓉/成渝' : 'SH ⇄ CD',
        origin: isZh ? '上海' : 'Shanghai',
        dest: isZh ? '成都' : 'Chengdu',
      },
      {
        id: 'hk-intl',
        label: isTw ? '港澳台/國際' : isZh ? '港澳台/国际' : 'HK & Intl',
        origin: isZh ? '北京' : 'Beijing',
        dest: isZh ? '香港' : 'Hong Kong',
      },
    ],
    [isTw, isZh]
  );

  // Build unified filtered + merged intercity items (Trains + Flights in same screen)
  const unifiedItems = useMemo<UnifiedIntercityItem[]>(() => {
    const oTokens = splitSmartTokens(debouncedOrigin);
    const dTokens = splitSmartTokens(debouncedDest);
    const oCityAliases = originHubRes.cityAliases;
    const dCityAliases = destHubRes.cityAliases;

    const matchesEndpoint = (
      name: string,
      keys: string[],
      tokens: string[],
      resolvedAliases: string[],
      extraFields: string[] = []
    ): boolean => {
      if (tokens.length === 0) return true;
      const normalizedKeys = [
        normalizeSearchText(name),
        ...keys.map(normalizeSearchText),
        ...extraFields.map(normalizeSearchText),
      ];
      return tokens.every((tok) => {
        if (normalizedKeys.some((f) => f.includes(tok))) return true;
        if (resolvedAliases.length > 0) {
          return normalizedKeys.some((f) =>
            resolvedAliases.some((al) => al.length >= 2 && (f.includes(al) || al.includes(f)))
          );
        }
        return false;
      });
    };

    // --- 1) Collect Trains ---
    let candidateTrains: RichTrainItem[] = [];
    if (categoryFilter === 'all' || categoryFilter === 'train') {
      const staticMatchedTrains = staticTrains.filter((tr) => {
        if (showFavsOnly && !favIds.includes(tr.trainNo)) return false;
        const stopFields = tr.stops.map((s) => s.station);
        const matchO = matchesEndpoint(tr.from, tr.fromKeys, oTokens, oCityAliases, [
          tr.trainNo,
          tr.trainTag,
          ...stopFields,
        ]);
        const matchD = matchesEndpoint(tr.to, tr.toKeys, dTokens, dCityAliases, stopFields);
        if (!matchO || !matchD) return false;
        // Directionality guard for intermediate stop matching
        if (oTokens.length === 1 && dTokens.length === 1) {
          const oi = tr.stops.findIndex((s) =>
            normalizeSearchText(s.station).includes(oTokens[0])
          );
          const di = tr.stops.findIndex((s) =>
            normalizeSearchText(s.station).includes(dTokens[0])
          );
          if (oi !== -1 && di !== -1 && oi >= di) return false;
        }
        return true;
      });

      const merged = new Map<string, RichTrainItem>();
      if (liveTrains && liveTrains.length > 0 && !showFavsOnly) {
        liveTrains.forEach((tr) => merged.set(tr.trainNo, tr));
      }
      staticMatchedTrains.forEach((tr) => {
        const existing = merged.get(tr.trainNo);
        if (existing) {
          // Keep live stock + richer static amenities/stops if present
          merged.set(tr.trainNo, {
            ...tr,
            seats: existing.seats,
            isLive: true,
            from: existing.from || tr.from,
            to: existing.to || tr.to,
            depart: existing.depart || tr.depart,
            arrive: existing.arrive || tr.arrive,
          });
        } else {
          merged.set(tr.trainNo, tr);
        }
      });

      if (!showFavsOnly && merged.size < 2 && (debouncedOrigin || debouncedDest)) {
        const effO =
          debouncedOrigin ||
          (destHubRes.railHub && destHubRes.railHub.code !== 'BJP' ? '北京南' : '上海虹桥');
        const effD =
          debouncedDest ||
          (originHubRes.railHub && originHubRes.railHub.code !== 'BJP'
            ? originHubRes.railHub.region === 'international'
              ? '昆明南'
              : '北京南'
            : '上海虹桥');
        queryDynamic12306Trains(effO, effD, lang).forEach((dyn) => {
          if (!merged.has(dyn.trainNo)) merged.set(dyn.trainNo, dyn);
        });
      }
      candidateTrains = Array.from(merged.values());
    }

    // --- 2) Collect Flights ---
    let candidateFlights: RichFlightItem[] = [];
    if (categoryFilter === 'all' || categoryFilter === 'flight') {
      const staticMatchedFlights = staticFlights.filter((fl) => {
        if (showFavsOnly && !favIds.includes(fl.flightNo)) return false;
        const matchO = matchesEndpoint(fl.from, fl.fromKeys, oTokens, oCityAliases, [
          fl.flightNo,
          fl.airline,
          fl.aircraft,
        ]);
        const matchD = matchesEndpoint(fl.to, fl.toKeys, dTokens, dCityAliases);
        return matchO && matchD;
      });

      const merged = new Map<string, RichFlightItem>();
      if (liveFlights && liveFlights.length > 0 && !showFavsOnly) {
        liveFlights.forEach((fl) => merged.set(fl.flightNo, fl));
      }
      staticMatchedFlights.forEach((fl) => {
        if (!merged.has(fl.flightNo)) merged.set(fl.flightNo, fl);
      });

      if (!showFavsOnly && merged.size < 2 && (debouncedOrigin || debouncedDest)) {
        const effO =
          debouncedOrigin ||
          (destHubRes.airportHub && destHubRes.airportHub.code !== 'PEK' ? 'PEK' : 'PVG');
        const effD =
          debouncedDest ||
          (originHubRes.airportHub && originHubRes.airportHub.code !== 'PEK' ? 'PEK' : 'HKG');
        queryDynamicGlobalFlights(effO, effD, lang).forEach((dyn) => {
          if (!merged.has(dyn.flightNo)) merged.set(dyn.flightNo, dyn);
        });
      }
      candidateFlights = Array.from(merged.values());
    }

    // --- 3) Interleave or Combine Unified Cards ---
    const allItems: UnifiedIntercityItem[] = [
      ...candidateTrains.map((tr) => ({
        kind: 'train' as const,
        id: `train-${tr.trainNo}`,
        code: tr.trainNo,
        depart: tr.depart,
        arrive: tr.arrive,
        arrivalDayOffset:
          typeof tr.arrivalDayOffset === 'number'
            ? tr.arrivalDayOffset
            : computeArrivalDayOffset(tr.depart, tr.arrive, tr.durationMinutes),
        durationMinutes: tr.durationMinutes,
        minPrice: tr.minPrice,
        train: tr,
      })),
      ...candidateFlights.map((fl) => ({
        kind: 'flight' as const,
        id: `flight-${fl.flightNo}`,
        code: fl.flightNo,
        depart: fl.depart,
        arrive: fl.arrive,
        arrivalDayOffset:
          typeof fl.arrivalDayOffset === 'number'
            ? fl.arrivalDayOffset
            : computeArrivalDayOffset(fl.depart, fl.arrive, fl.durationMinutes),
        durationMinutes: fl.durationMinutes,
        minPrice: fl.minPrice,
        flight: fl,
      })),
    ];

    if (sortOption === 'earliest') {
      return allItems.sort((a, b) => a.depart.localeCompare(b.depart));
    }
    if (sortOption === 'fastest') {
      return allItems.sort((a, b) => a.durationMinutes - b.durationMinutes);
    }
    if (sortOption === 'cheapest') {
      return allItems.sort((a, b) => a.minPrice - b.minPrice);
    }
    // Default recommended sort: interleave departure times cleanly
    return allItems.sort((a, b) => a.depart.localeCompare(b.depart));
  }, [
    categoryFilter,
    debouncedOrigin,
    debouncedDest,
    originHubRes,
    destHubRes,
    staticTrains,
    staticFlights,
    liveTrains,
    liveFlights,
    showFavsOnly,
    favIds,
    sortOption,
    lang,
  ]);

  // Filtered Hub Transfers for Tab 2 (`枢纽接驳`)
  const filteredTransitList = useMemo(() => {
    const tokens = splitSmartTokens(transitQuery);
    return transitList.filter((item) => {
      if (showFavsOnly && !favIds.includes(item.id)) return false;
      if (transitRegionFilter !== 'all' && item.regionTag !== transitRegionFilter) return false;
      if (tokens.length === 0) return true;
      const pool = [
        normalizeSearchText(item.city),
        normalizeSearchText(item.hubPair),
        normalizeSearchText(item.modeLabel),
        normalizeSearchText(item.notes),
        normalizeSearchText(item.airportCode || ''),
        normalizeSearchText(item.railHub || ''),
        ...item.cityKeys.map(normalizeSearchText),
      ];
      return tokens.every((tok) => pool.some((f) => f.includes(tok)));
    });
  }, [transitList, transitQuery, transitRegionFilter, showFavsOnly, favIds]);

  const toggleFavorite = (codeOrId: string) => {
    setFavIds((prev) => {
      const next = prev.includes(codeOrId)
        ? prev.filter((item) => item !== codeOrId)
        : [...prev, codeOrId];
      writeStorageJson('tools_travel_favs_v1', next);
      return next;
    });
    showToast(travelPro.routeFavoritedToast);
  };

  const handleSwapEndpoints = () => {
    const prevO = originInput;
    const prevD = destInput;
    setOriginInput(prevD);
    setDestInput(prevO);
  };

  const handleApplyCorridor = (origin: string, dest: string) => {
    setOriginInput(origin);
    setDestInput(dest);
    setDebouncedOrigin(origin);
    setDebouncedDest(dest);
  };

  const isEventAlreadyInCalendar = useCallback(
    (id: string) => events.some((e) => e.id === id),
    [events]
  );

  // Add Unified Intercity Trip (+ optional linked Hub Transfer) Idempotently
  const handleAddIntercityToCalendar = (
    item: UnifiedIntercityItem,
    linkedTransfer?: TransitTransferOption | null
  ) => {
    const isFlight = item.kind === 'flight';
    const endDate =
      item.arrivalDayOffset > 0 ? addDaysToDateStr(travelDate, item.arrivalDayOffset) : travelDate;
    const baseEventId = `evt-travel-${item.kind}-${item.code.toLowerCase()}-${travelDate}-${item.depart.replace(':', '')}`;

    const fromName = isFlight ? item.flight.from : item.train.from;
    const toName = isFlight ? item.flight.to : item.train.to;
    const icon = isFlight ? '✈️' : '🚄';

    let recNote = '';
    if (isFlight) {
      const isIntl =
        item.flight.isInternational ||
        resolveDualCodeHub(fromName).isCrossBorderOrIntl ||
        resolveDualCodeHub(toName).isCrossBorderOrIntl;
      const offsetMin = isIntl ? 120 : 60;
      const rec = computeCrossDayRecommendation(travelDate, item.depart, offsetMin, lang);
      recNote = `${travelPro.recommendCheckinAt}: ${rec.displayLabel} · ${item.flight.baggage} · ${item.flight.meal}`;
    } else {
      const rec = computeCrossDayRecommendation(travelDate, item.depart, 25, lang);
      recNote = `${travelPro.recommendArriveAt}: ${rec.displayLabel} · ${item.train.trainTag}`;
    }

    const nowTs = Date.now();
    const tripEvent: CalendarEvent = {
      id: baseEventId,
      title: `${icon} ${item.code} ${fromName} ➔ ${toName}`,
      startDate: travelDate,
      endDate,
      startTime: item.depart,
      endTime: item.arrive,
      isAllDay: false,
      categoryId: 'travel',
      recurrence: 'none',
      location: fromName,
      description: `${item.code} · ${isFlight ? item.flight.duration : item.train.duration} · ${recNote}`,
      reminder: '1h',
      createdAt: nowTs,
      updatedAt: nowTs,
    };
    onUpdateEvent(tripEvent);

    const shouldAddTransfer = Boolean(
      linkedTransfer && (includeTransferMap[item.id] ?? true)
    );
    if (shouldAddTransfer && linkedTransfer) {
      const transferStart = addMinutesWithDate(endDate, item.arrive, 20);
      const transferEnd = addMinutesWithDate(transferStart.dateStr, transferStart.hhmm, 45);
      const transferEvent: CalendarEvent = {
        id: `${baseEventId}-transfer`,
        title: `🧭 ${linkedTransfer.hubPair}`,
        startDate: transferStart.dateStr,
        endDate: transferEnd.dateStr,
        startTime: transferStart.hhmm,
        endTime: transferEnd.hhmm,
        isAllDay: false,
        categoryId: 'travel',
        recurrence: 'none',
        location: linkedTransfer.city,
        description: `${linkedTransfer.modeLabel} · ${linkedTransfer.duration} · ${linkedTransfer.fare}`,
        reminder: '30m',
        createdAt: nowTs,
        updatedAt: nowTs,
      };
      onUpdateEvent(transferEvent);
    }

    showToast(
      shouldAddTransfer && linkedTransfer
        ? isTw
          ? `已將 ${item.code} 與接駁「${linkedTransfer.modeLabel}」寫入日曆`
          : isZh
          ? `已将 ${item.code} 与接驳「${linkedTransfer.modeLabel}」写入日历`
          : `Added ${item.code} + hub transfer to calendar`
        : isTw
        ? `已將 ${travelDate} ${item.depart} ${item.code} 寫入主日曆`
        : isZh
        ? `已将 ${travelDate} ${item.depart} ${item.code} 写入主日历`
        : `Added ${item.code} (${travelDate} ${item.depart}) to calendar`
    );
  };

  const handleAddStandaloneTransit = (tr: TransitTransferOption) => {
    const id = `evt-transit-${tr.id}-${travelDate}`;
    const nowTs = Date.now();
    onUpdateEvent({
      id,
      title: `🧭 ${tr.hubPair}`,
      startDate: travelDate,
      endDate: travelDate,
      startTime: '09:00',
      endTime: '10:00',
      isAllDay: false,
      categoryId: 'travel',
      recurrence: 'none',
      location: tr.city,
      description: `${tr.modeLabel} · ${tr.duration} · ${tr.fare} · ${tr.notes}`,
      reminder: '30m',
      createdAt: nowTs,
      updatedAt: nowTs,
    });
    showToast(travelPro.addedTransitToast.replace('{title}', tr.hubPair));
  };

  // SMS Recognition & Custom Modal Handlers
  const handleParseSms = () => {
    const parsed = parseTravelSmsText(smsRawText, travelDate);
    if (!parsed.matched) {
      showToast(
        isTw
          ? '未識別到明確車次/航班或時刻，請檢查簡訊文本或手動補全'
          : isZh
          ? '未识别到明确车次/航班或时刻，请检查文本或手动补全'
          : 'No structured train/flight pattern detected'
      );
      return;
    }
    setCustomMode(parsed.mode);
    if (parsed.code) setCustomCode(parsed.code);
    if (parsed.date) setCustomDate(parsed.date);
    if (parsed.from) setCustomFrom(parsed.from);
    if (parsed.to) setCustomTo(parsed.to);
    if (parsed.depart) setCustomDepart(parsed.depart);
    if (parsed.arrive) setCustomArrive(parsed.arrive);
    if (parsed.seatNote) setCustomNote(parsed.seatNote);
    setCustomIsIntl(parsed.isInternational);
    showToast(
      isTw
        ? '已自動識別簡訊關鍵資訊，請核對後寫入日曆'
        : isZh
        ? '已自动识别短信行程信息，请核对后写入日历'
        : 'Extracted itinerary from SMS'
    );
  };

  const customConflictList = useMemo(() => {
    if (!isCustomModalOpen || !customFrom.trim() || !customTo.trim()) return [];
    const arrOffset = computeArrivalDayOffset(customDepart, customArrive);
    const endDate = arrOffset > 0 ? addDaysToDateStr(customDate, arrOffset) : customDate;
    const prefix = `evt-travel-${customMode}-${(customCode || 'custom').toLowerCase()}-${customDate}-${customDepart.replace(':', '')}`;
    return findTimeConflictsForRange(events, customDate, customDepart, endDate, customArrive, prefix);
  }, [isCustomModalOpen, customFrom, customTo, customMode, customCode, customDate, customDepart, customArrive, events]);

  const customRecPreview = useMemo(() => {
    const offset = customMode === 'flight' ? (customIsIntl ? 120 : 60) : 25;
    return computeCrossDayRecommendation(customDate, customDepart, offset, lang);
  }, [customMode, customIsIntl, customDate, customDepart, lang]);

  const handleSubmitCustomTrip = () => {
    const fromVal = customFrom.trim();
    const toVal = customTo.trim();
    if (!fromVal || !toVal) return;
    const codeVal = customCode.trim().toUpperCase();
    const arrOffset = computeArrivalDayOffset(customDepart, customArrive);
    const endDate = arrOffset > 0 ? addDaysToDateStr(customDate, arrOffset) : customDate;
    const icon = customMode === 'flight' ? '✈️' : '🚄';
    const id = `evt-travel-${customMode}-${(codeVal || 'custom').toLowerCase()}-${customDate}-${customDepart.replace(':', '')}`;
    const routeTitle = `${icon} ${codeVal ? `${codeVal} ` : ''}${fromVal} ➔ ${toVal}`;
    const recLabel =
      customMode === 'flight' ? travelPro.recommendCheckinAt : travelPro.recommendArriveAt;
    const nowTs = Date.now();

    onUpdateEvent({
      id,
      title: routeTitle,
      startDate: customDate,
      endDate,
      startTime: customDepart,
      endTime: customArrive,
      isAllDay: false,
      categoryId: 'travel',
      recurrence: 'none',
      location: fromVal,
      description: `${codeVal ? `${codeVal} · ` : ''}${recLabel}: ${customRecPreview.displayLabel}${customNote.trim() ? ` · ${customNote.trim()}` : ''}`,
      reminder: '1h',
      createdAt: nowTs,
      updatedAt: nowTs,
    });
    showToast(travelPro.customTripAddedToast.replace('{title}', routeTitle));
    setIsCustomModalOpen(false);
    setSmsRawText('');
  };

  // Sync Status Pill Text (compact dot + label in Row 1)
  const syncStatusUi = useMemo(() => {
    if (bookingWindow.beyondPresale) {
      return {
        dotClass: 'bg-amber-500',
        textClass: 'text-amber-700 dark:text-amber-400',
        label: isTw
          ? `未到預售期(${bookingWindow.openSaleLabel}) · 時刻參考`
          : isZh
          ? `未到预售期(${bookingWindow.openSaleLabel}) · 时刻参考`
          : `Presale ${bookingWindow.openSaleLabel}`,
      };
    }
    if (bookingWindow.isMaintenance) {
      return {
        dotClass: 'bg-neutral-400',
        textClass: 'text-neutral-500 dark:text-neutral-400',
        label: isTw ? '夜間維護(01-05時) · 離線參考' : isZh ? '夜间维护 · 离线时刻参考' : 'Offline Ref',
      };
    }
    if (isQuerySyncing) {
      return {
        dotClass: 'bg-sky-500 animate-pulse',
        textClass: 'text-sky-600 dark:text-sky-400',
        label: isTw ? '同步實時班次...' : isZh ? '实时同步中...' : 'Syncing...',
      };
    }
    if (liveRouteSource === 'live' && liveUpdatedHHMM) {
      return {
        dotClass: 'bg-emerald-500',
        textClass: 'text-emerald-700 dark:text-emerald-400',
        label: isTw
          ? `實時已同步 · ${liveUpdatedHHMM}`
          : isZh
          ? `实时已同步 · ${liveUpdatedHHMM}`
          : `Live · ${liveUpdatedHHMM}`,
      };
    }
    if (liveRouteSource === 'cache' && liveUpdatedHHMM) {
      return {
        dotClass: 'bg-teal-500',
        textClass: 'text-teal-700 dark:text-teal-400',
        label: isTw
          ? `緩存時刻 · ${liveUpdatedHHMM}`
          : isZh
          ? `缓存时刻 · ${liveUpdatedHHMM}`
          : `Cached · ${liveUpdatedHHMM}`,
      };
    }
    return {
      dotClass: 'bg-neutral-400 dark:bg-neutral-500',
      textClass: 'text-neutral-500 dark:text-neutral-400',
      label: isTw ? '離線時刻參考' : isZh ? '离线时刻参考' : 'Offline Ref',
    };
  }, [bookingWindow, isQuerySyncing, liveRouteSource, liveUpdatedHHMM, isTw, isZh]);

  // Suggestions hint helper when user focuses/types
  const stationDatalistSuggestions = useMemo<TravelDirectoryHub[]>(
    () => [...RAIL_HUB_STATIONS.slice(0, 32), ...AIRPORT_HUB_DIRECTORY.slice(0, 24)],
    []
  );

  // Reusable Search + Date + Filter Controls Block (shared across responsive layout)
  const renderControlsBlock = () => (
    <div className="space-y-2 shrink-0">
      {topTab === 'intercity' ? (
        <>
          {/* Row 2: Unified Origin ⇄ Dest + YYYY-MM-DD Capsule */}
          <div className="p-2 rounded-2xl bg-neutral-100/80 dark:bg-neutral-900/90 border border-neutral-200/75 dark:border-neutral-800 space-y-1.5">
            <div className="flex items-center gap-1.5">
              <div className="relative flex-1 min-w-0">
                <input
                  type="text"
                  list="travel-dual-hubs"
                  value={originInput}
                  onChange={(e) => setOriginInput(e.target.value)}
                  placeholder={isTw ? '出發站/機場' : isZh ? '出发站/机场' : 'Origin hub'}
                  className="w-full min-h-[38px] px-2.5 pr-6 py-1.5 rounded-xl bg-white dark:bg-neutral-950 border border-neutral-200/80 dark:border-neutral-800 text-[12.5px] font-semibold text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-sky-500/35"
                />
                {originInput && (
                  <button
                    type="button"
                    onClick={() => setOriginInput('')}
                    aria-label="清空出发地"
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={handleSwapEndpoints}
                aria-label={isZh ? '互换起终点' : 'Swap'}
                className="w-8 h-9 rounded-xl bg-white dark:bg-neutral-950 border border-neutral-200/80 dark:border-neutral-800 text-sky-600 dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-900/20 flex items-center justify-center transition-colors active:scale-95 cursor-pointer shrink-0"
              >
                <ArrowRightLeft className="w-3.5 h-3.5" />
              </button>

              <div className="relative flex-1 min-w-0">
                <input
                  type="text"
                  list="travel-dual-hubs"
                  value={destInput}
                  onChange={(e) => setDestInput(e.target.value)}
                  placeholder={isTw ? '到達站/機場' : isZh ? '到达站/机场' : 'Dest hub'}
                  className="w-full min-h-[38px] px-2.5 pr-6 py-1.5 rounded-xl bg-white dark:bg-neutral-950 border border-neutral-200/80 dark:border-neutral-800 text-[12.5px] font-semibold text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-sky-500/35"
                />
                {destInput && (
                  <button
                    type="button"
                    onClick={() => setDestInput('')}
                    aria-label="清空目的地"
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>

              <input
                type="date"
                value={travelDate}
                onChange={(e) => {
                  if (e.target.value) setTravelDate(e.target.value);
                }}
                aria-label={isZh ? '出行日期' : 'Travel date'}
                className="w-[116px] sm:w-[126px] min-h-[38px] px-2 py-1.5 rounded-xl bg-white dark:bg-neutral-950 border border-neutral-200/80 dark:border-neutral-800 text-[11.5px] font-bold font-mono tabular-nums text-neutral-800 dark:text-neutral-200 focus:outline-none focus:ring-2 focus:ring-sky-500/35 shrink-0"
              />
            </div>
          </div>

          <datalist id="travel-dual-hubs">
            {stationDatalistSuggestions.map((h) => (
              <option key={`${h.kind}-${h.code}`} value={isTw ? h.nameTw : isZh ? h.nameZh : h.nameEn}>
                {h.code} · {isZh ? h.cityZh : h.cityEn}
              </option>
            ))}
          </datalist>

          {/* Row 3: Single Horizontal-Scroll Strip (Popular Corridors + Category + Sort) */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5 md:flex-wrap [@media(orientation:landscape)_and_(min-width:640px)]:flex-wrap">
            {corridorChips.map((chip) => {
              const active =
                originInput.trim() === chip.origin && destInput.trim() === chip.dest;
              return (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => handleApplyCorridor(chip.origin, chip.dest)}
                  className={`px-2.5 py-1 rounded-xl text-[11px] font-bold whitespace-nowrap transition-colors cursor-pointer border shrink-0 ${
                    active
                      ? 'bg-sky-600 text-white border-sky-600'
                      : 'bg-white dark:bg-neutral-900 border-neutral-200/80 dark:border-neutral-800 text-neutral-700 dark:text-neutral-300 hover:border-sky-400/50'
                  }`}
                >
                  {chip.label}
                </button>
              );
            })}

            <span className="w-px h-4 bg-neutral-200 dark:bg-neutral-800 shrink-0" />

            {(
              [
                { id: 'all', label: isZh ? '全部' : 'All' },
                { id: 'train', label: isTw ? '高鐵動車' : isZh ? '高铁动车' : 'Rail' },
                { id: 'flight', label: isTw ? '民航航班' : isZh ? '民航航班' : 'Flights' },
              ] as const
            ).map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategoryFilter(cat.id)}
                className={`px-2.5 py-1 rounded-xl text-[11px] font-bold whitespace-nowrap transition-colors cursor-pointer shrink-0 ${
                  categoryFilter === cat.id
                    ? 'bg-neutral-900 dark:bg-white text-white dark:text-neutral-900'
                    : 'bg-neutral-100 dark:bg-neutral-900 text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100'
                }`}
              >
                {cat.label}
              </button>
            ))}

            <span className="w-px h-4 bg-neutral-200 dark:bg-neutral-800 shrink-0" />

            {(
              [
                { id: 'default', label: isTw ? '綜合' : isZh ? '综合' : 'Top' },
                { id: 'earliest', label: isZh ? '最早' : 'Earliest' },
                { id: 'fastest', label: isTw ? '最快' : isZh ? '耗时短' : 'Fastest' },
                { id: 'cheapest', label: isTw ? '低價' : isZh ? '低价' : 'Lowest' },
              ] as const
            ).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setSortOption(s.id)}
                className={`px-2.5 py-1 rounded-xl text-[11px] font-semibold whitespace-nowrap transition-colors cursor-pointer shrink-0 ${
                  sortOption === s.id
                    ? 'bg-emerald-600 text-white'
                    : 'bg-neutral-100 dark:bg-neutral-900 text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
        </>
      ) : (
        /* Hub Transit Row 2 & Row 3 */
        <>
          <div className="p-2 rounded-2xl bg-neutral-100/80 dark:bg-neutral-900/90 border border-neutral-200/75 dark:border-neutral-800 flex items-center gap-1.5">
            <div className="relative flex-1 min-w-0">
              <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={transitQuery}
                onChange={(e) => setTransitQuery(e.target.value)}
                placeholder={isTw ? '搜尋城市/機場/高鐵站...' : isZh ? '搜索城市/机场/高铁站 (如 PKX / 虹桥 / 东京)' : 'Filter city or hub'}
                className="w-full min-h-[38px] pl-8 pr-7 py-1.5 rounded-xl bg-white dark:bg-neutral-950 border border-neutral-200/80 dark:border-neutral-800 text-[12.5px] font-semibold text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/35"
              />
              {transitQuery && (
                <button
                  type="button"
                  onClick={() => setTransitQuery('')}
                  aria-label="清空枢纽筛选"
                  className="absolute right-2 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
            <input
              type="date"
              value={travelDate}
              onChange={(e) => {
                if (e.target.value) setTravelDate(e.target.value);
              }}
              aria-label={isZh ? '出行日期' : 'Travel date'}
              className="w-[118px] min-h-[38px] px-2 py-1.5 rounded-xl bg-white dark:bg-neutral-950 border border-neutral-200/80 dark:border-neutral-800 text-[11.5px] font-bold font-mono tabular-nums text-neutral-800 dark:text-neutral-200 shrink-0"
            />
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5 md:flex-wrap [@media(orientation:landscape)_and_(min-width:640px)]:flex-wrap">
            {(
              [
                { id: 'all', label: isTw ? '全部樞紐 (46+)' : isZh ? '全部枢纽 (46+)' : 'All Hubs' },
                { id: 'municipality_capital', label: isTw ? '省會與主要城市' : isZh ? '直辖市/省会及核心枢纽' : 'Mainland Capitals' },
                { id: 'hk_mo_tw', label: isZh ? '港澳台' : 'HK/MO/TW' },
                { id: 'intl_hub', label: isTw ? '國際機場' : isZh ? '国际枢纽' : 'International' },
              ] as const
            ).map((rg) => (
              <button
                key={rg.id}
                type="button"
                onClick={() => setTransitRegionFilter(rg.id)}
                className={`px-2.5 py-1 rounded-xl text-[11px] font-bold whitespace-nowrap transition-colors cursor-pointer shrink-0 ${
                  transitRegionFilter === rg.id
                    ? 'bg-emerald-600 text-white'
                    : 'bg-neutral-100 dark:bg-neutral-900 text-neutral-600 dark:text-neutral-400'
                }`}
              >
                {rg.label}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );

  return (
    <div className="h-full flex flex-col max-w-6xl mx-auto w-full min-h-0">
      {/* Row 1: Compact Single-Line Header + Dual-Tab Switcher + Actions */}
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-neutral-200/80 dark:border-neutral-800 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-sky-500/12 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
            <Train className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-[15px] font-black text-neutral-900 dark:text-neutral-100 truncate">
                {isTw ? '交通出行' : isZh ? '交通出行' : 'Travel Hub'}
              </h2>
              <span className={`inline-flex items-center gap-1 text-[10.5px] font-semibold tabular-nums truncate ${syncStatusUi.textClass}`}>
                <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${syncStatusUi.dotClass}`} />
                <span className="truncate">{syncStatusUi.label}</span>
              </span>
            </div>
          </div>
        </div>

        {/* Dual-Tab Segmented Control (visible cleanly inline on >=sm, below on ultra-narrow) */}
        <div className="hidden sm:flex items-center p-0.5 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-neutral-200/75 dark:border-neutral-800 shrink-0">
          <button
            type="button"
            onClick={() => setTopTab('intercity')}
            className={`px-3 py-1.5 rounded-[10px] text-xs font-bold transition-all cursor-pointer ${
              topTab === 'intercity'
                ? 'bg-white dark:bg-neutral-800 text-neutral-950 dark:text-white shadow-xs'
                : 'text-neutral-500 dark:text-neutral-400'
            }`}
          >
            {isTw ? '城際班次' : isZh ? '城际班次' : 'Intercity'}
          </button>
          <button
            type="button"
            onClick={() => setTopTab('transit')}
            className={`px-3 py-1.5 rounded-[10px] text-xs font-bold transition-all cursor-pointer ${
              topTab === 'transit'
                ? 'bg-white dark:bg-neutral-800 text-neutral-950 dark:text-white shadow-xs'
                : 'text-neutral-500 dark:text-neutral-400'
            }`}
          >
            {isTw ? '樞紐接駁' : isZh ? '枢纽接驳' : 'Transfers'}
          </button>
        </div>

        {/* Right Actions: Favorites, + 自填, Refresh, Close X */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setShowFavsOnly((prev) => !prev)}
            aria-label={isZh ? '仅看已收藏' : 'Saved only'}
            className={`w-9 h-9 rounded-xl border flex items-center justify-center transition-colors cursor-pointer ${
              showFavsOnly
                ? 'bg-amber-500/15 border-amber-400/50 text-amber-600 dark:text-amber-400'
                : 'bg-white dark:bg-neutral-900 border-neutral-200/80 dark:border-neutral-800 text-neutral-500 dark:text-neutral-400'
            }`}
          >
            <Star className={`w-4 h-4 ${showFavsOnly ? 'fill-current' : ''}`} />
          </button>

          <button
            type="button"
            onClick={() => {
              setCustomDate(travelDate);
              setIsCustomModalOpen(true);
            }}
            className="h-9 px-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold flex items-center gap-1 transition-colors active:scale-95 cursor-pointer shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{isTw ? '自填' : isZh ? '自填' : 'Add'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (topTab === 'intercity') {
                void executeLiveRouteSync(true);
              } else {
                void fetchLiveTravelSync(true).then(setClockSync);
              }
            }}
            disabled={isQuerySyncing}
            aria-label={isZh ? '刷新班次' : 'Refresh'}
            className="w-9 h-9 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200/80 dark:border-neutral-800 text-neutral-600 dark:text-neutral-300 flex items-center justify-center transition-colors cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${isQuerySyncing ? 'animate-spin text-sky-500' : ''}`} />
          </button>

          <button
            type="button"
            data-back={isCustomModalOpen ? undefined : 'true'}
            aria-label="关闭"
            title={isZh ? '关闭' : 'Close'}
            onClick={onClose}
            className="w-9 h-9 rounded-xl bg-neutral-100/90 dark:bg-white/[0.08] hover:bg-neutral-200/80 dark:hover:bg-white/15 border border-neutral-200/70 dark:border-white/12 text-neutral-600 dark:text-neutral-300 flex items-center justify-center transition-all active:scale-95 cursor-pointer"
          >
            <X className="w-4 h-4 stroke-[2.2]" />
          </button>
        </div>
      </div>

      {/* Ultra-narrow mobile dual-tab switcher (< 640px) */}
      <div className="sm:hidden flex items-center p-0.5 mt-1.5 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-neutral-200/75 dark:border-neutral-800 shrink-0">
        <button
          type="button"
          onClick={() => setTopTab('intercity')}
          className={`flex-1 py-1.5 rounded-[10px] text-xs font-bold transition-all cursor-pointer ${
            topTab === 'intercity'
              ? 'bg-white dark:bg-neutral-800 text-neutral-950 dark:text-white shadow-xs'
              : 'text-neutral-500 dark:text-neutral-400'
          }`}
        >
          {isTw ? '城際班次 (高鐵 + 航班)' : isZh ? '城际班次 (高铁 + 航班)' : 'Intercity'}
        </button>
        <button
          type="button"
          onClick={() => setTopTab('transit')}
          className={`flex-1 py-1.5 rounded-[10px] text-xs font-bold transition-all cursor-pointer ${
            topTab === 'transit'
              ? 'bg-white dark:bg-neutral-800 text-neutral-950 dark:text-white shadow-xs'
              : 'text-neutral-500 dark:text-neutral-400'
          }`}
        >
          {isTw ? '樞紐接駁 (46+)' : isZh ? '枢纽接驳 (46+)' : 'Transfers'}
        </button>
      </div>

      {/* Main Content Area: Single column on mobile portrait, Split Panel on >= md or landscape */}
      <div className="flex-1 min-h-0 mt-2 flex flex-col md:grid md:grid-cols-[310px_minmax(0,1fr)] [@media(orientation:landscape)_and_(min-width:640px)]:grid [@media(orientation:landscape)_and_(min-width:640px)]:grid-cols-[280px_minmax(0,1fr)] gap-2.5 overflow-hidden">
        {/* Left/Top Control Pane */}
        <div className="shrink-0 md:overflow-y-auto [@media(orientation:landscape)_and_(min-width:640px)]:overflow-y-auto md:pb-24 space-y-2.5">
          {renderControlsBlock()}

          {/* Desktop / Landscape Info Card (kept off mobile portrait first screen to preserve vertical budget) */}
          <div className="hidden md:block [@media(orientation:landscape)_and_(min-width:640px)]:block p-3 rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200/80 dark:border-neutral-800 space-y-1.5">
            <div className="flex items-center justify-between text-[11px] font-bold text-neutral-700 dark:text-neutral-200">
              <span>{topTab === 'intercity' ? (isZh ? '当前匹配班次' : 'Matches') : (isZh ? '枢纽接驳方案' : 'Hub Transfers')}</span>
              <span className="font-mono tabular-nums text-sky-600 dark:text-sky-400">
                {topTab === 'intercity' ? unifiedItems.length : filteredTransitList.length}
              </span>
            </div>
            <p className="text-[11px] leading-relaxed text-neutral-500 dark:text-neutral-400">
              {topTab === 'intercity'
                ? isTw
                  ? '展開任意班次「經停與接駁」可連動匹配目的地末公里軌道交通，並一鍵合併寫入主日曆。'
                  : isZh
                  ? '展开任意班次「经停与接驳」可自动匹配目的地末公里接驳方案，勾选后一键合并写入主日历。'
                  : 'Expand any card to view matched destination hub transfers and add both to calendar.'
                : travelPro.transitHintTitle}
            </p>
          </div>
        </div>

        {/* Right/Bottom Scrollable List Area (always preserves pb-24 bottom clearance) */}
        <div className="flex-1 min-h-0 overflow-y-auto pb-24 pr-0.5 space-y-2.5">
          {topTab === 'intercity' ? (
            unifiedItems.length === 0 ? (
              <div className="p-6 rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200/80 dark:border-neutral-800 text-center space-y-2.5">
                <p className="text-sm font-bold text-neutral-700 dark:text-neutral-200">
                  {isTw ? '暫無符合條件的班次' : isZh ? '暂无符合筛选条件的班次' : 'No matching schedules'}
                </p>
                <p className="text-xs text-neutral-500 dark:text-neutral-400">
                  {isTw
                    ? '可嘗試更換起終點城市名稱，或透過右上角「+ 自填」識別簡訊行程。'
                    : isZh
                    ? '请尝试输入城市名/站名/三字码（如 北京、VNP、PVG），或点击右上角「+ 自填」录入行程。'
                    : 'Try another city/airport code or use + Add to log custom trips.'}
                </p>
                <div className="flex items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setOriginInput('');
                      setDestInput('');
                      setDebouncedOrigin('');
                      setDebouncedDest('');
                      setCategoryFilter('all');
                      setShowFavsOnly(false);
                      setSortOption('default');
                    }}
                    className="px-3.5 py-2 rounded-xl bg-neutral-100 dark:bg-neutral-800 text-xs font-bold text-neutral-700 dark:text-neutral-200 cursor-pointer"
                  >
                    {travelPro.resetFilterBtn}
                  </button>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
                {unifiedItems.map((item) => {
                  const isFlight = item.kind === 'flight';
                  const isExpanded = expandedId === item.id;
                  const isSaved = favIds.includes(item.code);
                  const fromName = isFlight ? item.flight.from : item.train.from;
                  const toName = isFlight ? item.flight.to : item.train.to;
                  const durationStr = isFlight ? item.flight.duration : item.train.duration;
                  const endDate =
                    item.arrivalDayOffset > 0
                      ? addDaysToDateStr(travelDate, item.arrivalDayOffset)
                      : travelDate;
                  const baseEventId = `evt-travel-${item.kind}-${item.code.toLowerCase()}-${travelDate}-${item.depart.replace(':', '')}`;
                  const alreadyAdded = isEventAlreadyInCalendar(baseEventId);

                  // Cross-day millisecond-accurate boarding / check-in suggestion
                  const isFlightIntl =
                    isFlight &&
                    (item.flight.isInternational ||
                      resolveDualCodeHub(fromName).isCrossBorderOrIntl ||
                      resolveDualCodeHub(toName).isCrossBorderOrIntl);
                  const offsetMin = isFlight ? (isFlightIntl ? 120 : 60) : 25;
                  const rec = computeCrossDayRecommendation(travelDate, item.depart, offsetMin, lang);

                  // Conflict detection against existing user calendar events
                  const conflicts = findTimeConflictsForRange(
                    events,
                    travelDate,
                    item.depart,
                    endDate,
                    item.arrive,
                    baseEventId
                  );

                  // Inline matched last-mile transfers for destination hub
                  const matchedTransfers = matchTransfersForArrivalHub(
                    (isFlight ? item.flight.toCode : item.train.toCode) || toName,
                    lang,
                    2
                  );
                  const primaryTransfer = matchedTransfers[0] || null;
                  const linkTransferChecked = includeTransferMap[item.id] ?? true;

                  const seats = isFlight ? item.flight.seats : item.train.seats;

                  return (
                    <div
                      key={item.id}
                      className="rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200/85 dark:border-neutral-800 p-3 flex flex-col gap-2.5 shadow-2xs"
                    >
                      {/* Top Header Line: Mode Badge + Code + Meta + Favorite */}
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold shrink-0 ${
                              isFlight
                                ? 'bg-indigo-500/12 text-indigo-700 dark:text-indigo-300'
                                : 'bg-sky-500/12 text-sky-700 dark:text-sky-300'
                            }`}
                          >
                            {isFlight ? <Plane className="w-3 h-3" /> : <Train className="w-3 h-3" />}
                            <span>
                              {isFlight
                                ? isTw
                                  ? '民航'
                                  : isZh
                                  ? '航班'
                                  : 'Flight'
                                : isTw
                                ? '高鐵動車'
                                : isZh
                                ? '高铁'
                                : 'HSR'}
                            </span>
                          </span>
                          <span className="text-[13px] font-black font-mono tabular-nums text-neutral-950 dark:text-white shrink-0">
                            {item.code}
                          </span>
                          <span className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                            {isFlight
                              ? `${item.flight.airline} · ${item.flight.aircraft}`
                              : item.train.trainTag}
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="text-[13px] font-black font-mono tabular-nums text-rose-600 dark:text-rose-400">
                            {seats[0]?.price || `¥${item.minPrice}`}
                          </span>
                          <button
                            type="button"
                            onClick={() => toggleFavorite(item.code)}
                            aria-label={isSaved ? travelPro.unfavoriteRouteLabel : travelPro.favoriteRouteLabel}
                            className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                              isSaved
                                ? 'text-amber-500 bg-amber-500/10'
                                : 'text-neutral-400 hover:text-amber-500'
                            }`}
                          >
                            <Star className={`w-3.5 h-3.5 ${isSaved ? 'fill-current' : ''}`} />
                          </button>
                        </div>
                      </div>

                      {/* Middle Timeline Row: Depart -> Duration -> Arrive (+1天) */}
                      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
                        <div className="min-w-0">
                          <div className="text-lg font-black font-mono tabular-nums text-neutral-950 dark:text-white leading-none">
                            {item.depart}
                          </div>
                          <div className="text-[11.5px] font-semibold text-neutral-600 dark:text-neutral-300 mt-1 truncate">
                            {fromName}
                          </div>
                        </div>

                        <div className="flex flex-col items-center px-2">
                          <span className="text-[10.5px] font-bold tabular-nums text-neutral-500 dark:text-neutral-400">
                            {durationStr}
                          </span>
                          <div className="w-16 sm:w-20 h-px bg-neutral-300 dark:bg-neutral-700 my-1 relative">
                            <span className="absolute right-0 -top-[3px] w-1.5 h-1.5 rounded-full bg-neutral-400 dark:bg-neutral-500" />
                          </div>
                          <span className="text-[10px] text-neutral-400 tabular-nums">
                            {isFlight
                              ? isFlightIntl
                                ? isZh
                                  ? '国际线'
                                  : 'Intl'
                                : isZh
                                ? '直飞'
                                : 'Direct'
                              : isZh
                              ? `${item.train.stops.length}站`
                              : `${item.train.stops.length} stops`}
                          </span>
                        </div>

                        <div className="min-w-0 text-right">
                          <div className="inline-flex items-baseline justify-end gap-1">
                            <span className="text-lg font-black font-mono tabular-nums text-neutral-950 dark:text-white leading-none">
                              {item.arrive}
                            </span>
                            {item.arrivalDayOffset > 0 && (
                              <span className="text-[10px] font-black text-amber-600 dark:text-amber-400 tabular-nums">
                                +{item.arrivalDayOffset}{isZh ? '天' : 'd'}
                              </span>
                            )}
                          </div>
                          <div className="text-[11.5px] font-semibold text-neutral-600 dark:text-neutral-300 mt-1 truncate">
                            {toName}
                          </div>
                        </div>
                      </div>

                      {/* Cross-Day Recommendation & Seat Stock Summary Line (clean metadata, zero pill clutter) */}
                      <div className="flex items-center justify-between gap-2 text-[11px] pt-1 border-t border-neutral-100 dark:border-neutral-800/80">
                        <div
                          className={`flex items-center gap-1 min-w-0 font-semibold tabular-nums ${
                            rec.isPrevDay
                              ? 'text-amber-700 dark:text-amber-300'
                              : 'text-neutral-500 dark:text-neutral-400'
                          }`}
                        >
                          <Clock className="w-3 h-3 shrink-0" />
                          <span className="truncate">
                            {isFlight ? travelPro.recommendCheckinAt : travelPro.recommendArriveAt}{' '}
                            <span className="font-mono font-bold">{rec.displayLabel}</span>
                          </span>
                        </div>

                        <div className="flex items-center gap-2 shrink-0 text-neutral-600 dark:text-neutral-300 font-medium tabular-nums">
                          {seats.slice(0, 2).map((s) => (
                            <span key={s.name} className="whitespace-nowrap">
                              {s.name}:{' '}
                              <span
                                className={
                                  /候补|候補|Waitlist|0/.test(s.left)
                                    ? 'text-amber-600 dark:text-amber-400 font-bold'
                                    : 'text-emerald-600 dark:text-emerald-400 font-bold'
                                }
                              >
                                {s.left}
                              </span>
                            </span>
                          ))}
                        </div>
                      </div>

                      {/* Lightweight Overlap Warning against Existing Calendar Events */}
                      {conflicts.length > 0 && (
                        <div className="px-2.5 py-1.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-[11px] text-amber-800 dark:text-amber-200 flex items-center gap-1.5">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                          <span className="truncate tabular-nums">
                            {isTw
                              ? `與日程「${conflicts[0].title}」(${conflicts[0].startTime}-${conflicts[0].endTime}) 重疊`
                              : isZh
                              ? `与日程「${conflicts[0].title}」(${conflicts[0].startTime}-${conflicts[0].endTime}) 重叠`
                              : `Overlaps "${conflicts[0].title}" (${conflicts[0].startTime}-${conflicts[0].endTime})`}
                          </span>
                        </div>
                      )}

                      {/* Footer Action Bar: 经停与接驳 ▾ + 加入日历 */}
                      <div className="flex items-center justify-between gap-2 pt-0.5">
                        <button
                          type="button"
                          onClick={() => setExpandedId(isExpanded ? null : item.id)}
                          className="min-h-[36px] px-2.5 rounded-xl bg-neutral-100 dark:bg-neutral-800/80 hover:bg-neutral-200/80 dark:hover:bg-neutral-800 text-[11.5px] font-bold text-neutral-700 dark:text-neutral-200 flex items-center gap-1 transition-colors cursor-pointer"
                        >
                          <span>
                            {isTw ? '經停與接駁' : isZh ? '经停与接驳' : 'Stops & Transfer'}
                          </span>
                          {isExpanded ? (
                            <ChevronUp className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5" />
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => handleAddIntercityToCalendar(item, primaryTransfer)}
                          className={`min-h-[36px] px-3 rounded-xl text-[11.5px] font-bold flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer ${
                            alreadyAdded
                              ? 'bg-emerald-600/12 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                              : conflicts.length > 0
                              ? 'bg-amber-600 hover:bg-amber-700 text-white'
                              : 'bg-sky-600 hover:bg-sky-700 text-white'
                          }`}
                        >
                          {alreadyAdded ? (
                            <>
                              <Check className="w-3.5 h-3.5" />
                              <span>{isTw ? '已加入日曆' : isZh ? '已加入日历' : 'Added'}</span>
                            </>
                          ) : (
                            <>
                              <CalendarPlus className="w-3.5 h-3.5" />
                              <span>
                                {conflicts.length > 0
                                  ? isZh
                                    ? '仍写入日历'
                                    : 'Add Anyway'
                                  : isTw
                                  ? '寫入日曆'
                                  : isZh
                                  ? '写入日历'
                                  : 'Add to Cal'}
                              </span>
                            </>
                          )}
                        </button>
                      </div>

                      {/* Inline Expandable Drawer: Stops/Cabin + Auto-Matched Destination Hub Transfers */}
                      {isExpanded && (
                        <div className="pt-2.5 border-t border-neutral-200/75 dark:border-neutral-800 space-y-2.5 text-[11.5px]">
                          {/* Section A: Train Stops or Flight Cabin/Baggage */}
                          {isFlight ? (
                            <div className="grid grid-cols-2 gap-2 text-neutral-600 dark:text-neutral-300">
                              <div>
                                <span className="text-neutral-400">{travelPro.baggageLabel}: </span>
                                <span className="font-semibold">{item.flight.baggage}</span>
                              </div>
                              <div>
                                <span className="text-neutral-400">{travelPro.mealLabel}: </span>
                                <span className="font-semibold">{item.flight.meal}</span>
                              </div>
                            </div>
                          ) : (
                            <div className="space-y-1">
                              <div className="text-[10.5px] font-bold text-neutral-400 uppercase tracking-wider">
                                {travelPro.stopsTitle}
                              </div>
                              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
                                {item.train.stops.map((st, idx) => (
                                  <div
                                    key={`${st.station}-${idx}`}
                                    className="px-2 py-1 rounded-lg bg-neutral-50 dark:bg-neutral-800/70 border border-neutral-200/60 dark:border-neutral-700/60 shrink-0 tabular-nums"
                                  >
                                    <div className="font-bold text-neutral-800 dark:text-neutral-100">
                                      {st.station}
                                    </div>
                                    <div className="text-[10px] text-neutral-500 font-mono">
                                      {st.arrive === '--' ? st.depart : `${st.arrive}/${st.depart}`}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}

                          {/* Section B: Matched Destination Hub Transfers */}
                          {matchedTransfers.length > 0 && (
                            <div className="p-2.5 rounded-xl bg-emerald-500/[0.06] dark:bg-emerald-500/[0.08] border border-emerald-500/20 space-y-2">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 flex items-center gap-1">
                                  <Bus className="w-3.5 h-3.5" />
                                  <span>
                                    {isTw ? '到達樞紐末公里接駁' : isZh ? '到达枢纽末公里接驳' : 'Arrival Transfers'}
                                  </span>
                                </span>
                                <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-neutral-700 dark:text-neutral-200 cursor-pointer select-none">
                                  <input
                                    type="checkbox"
                                    checked={linkTransferChecked}
                                    onChange={(e) =>
                                      setIncludeTransferMap((prev) => ({
                                        ...prev,
                                        [item.id]: e.target.checked,
                                      }))
                                    }
                                    className="rounded accent-emerald-600 w-3.5 h-3.5"
                                  />
                                  <span>
                                    {isTw ? '連同接駁寫入日曆' : isZh ? '连同接驳一起写入主日历' : 'Include in calendar'}
                                  </span>
                                </label>
                              </div>

                              {matchedTransfers.map((tr) => (
                                <div
                                  key={tr.id}
                                  className="text-[11px] text-neutral-700 dark:text-neutral-300 space-y-0.5"
                                >
                                  <div className="font-bold text-neutral-900 dark:text-neutral-100">
                                    {tr.modeLabel} · <span className="font-mono tabular-nums">{tr.duration}</span> ·{' '}
                                    <span className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                                      {tr.fare}
                                    </span>
                                  </div>
                                  <div className="text-[10.5px] text-neutral-500 dark:text-neutral-400">
                                    {tr.frequency} · {tr.operatingHours} · {tr.notes}
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )
          ) : /* Tab 2: Hub Transfers (枢纽接驳 46+) */
          filteredTransitList.length === 0 ? (
            <div className="p-6 rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200/80 dark:border-neutral-800 text-center text-xs text-neutral-500">
              {isZh ? '未找到匹配的枢纽接驳方案' : 'No matching transfers'}
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
              {filteredTransitList.map((tr) => {
                const isSaved = favIds.includes(tr.id);
                const trId = `evt-transit-${tr.id}-${travelDate}`;
                const added = isEventAlreadyInCalendar(trId);
                return (
                  <div
                    key={tr.id}
                    className="rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200/85 dark:border-neutral-800 p-3 flex flex-col justify-between gap-2"
                  >
                    <div className="space-y-1">
                      <div className="flex items-start justify-between gap-2">
                        <div className="text-[13px] font-black text-neutral-900 dark:text-neutral-100 leading-snug">
                          {tr.hubPair}
                        </div>
                        <button
                          type="button"
                          onClick={() => toggleFavorite(tr.id)}
                          aria-label={travelPro.favoriteRouteLabel}
                          className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 cursor-pointer ${
                            isSaved ? 'text-amber-500 bg-amber-500/10' : 'text-neutral-400'
                          }`}
                        >
                          <Star className={`w-3.5 h-3.5 ${isSaved ? 'fill-current' : ''}`} />
                        </button>
                      </div>

                      <div className="text-[11.5px] font-bold text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5 flex-wrap tabular-nums">
                        <Bus className="w-3.5 h-3.5 shrink-0" />
                        <span>{tr.modeLabel}</span>
                        <span className="text-neutral-300 dark:text-neutral-700">·</span>
                        <span>{tr.duration}</span>
                        <span className="text-neutral-300 dark:text-neutral-700">·</span>
                        <span>{tr.fare}</span>
                      </div>

                      <p className="text-[11px] text-neutral-500 dark:text-neutral-400 leading-relaxed">
                        {tr.frequency} · {tr.operatingHours} · {tr.notes}
                      </p>
                    </div>

                    <div className="flex justify-end pt-1 border-t border-neutral-100 dark:border-neutral-800">
                      <button
                        type="button"
                        onClick={() => handleAddStandaloneTransit(tr)}
                        className={`min-h-[34px] px-3 rounded-xl text-[11.5px] font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
                          added
                            ? 'bg-emerald-600/12 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                            : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                        }`}
                      >
                        {added ? <Check className="w-3.5 h-3.5" /> : <CalendarPlus className="w-3.5 h-3.5" />}
                        <span>{added ? (isZh ? '已加入' : 'Added') : travelPro.addTransitBtn}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* 【+ 自填 / 短信识别行程】 Modal */}
      {isCustomModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-2 sm:p-4">
          <div className="w-full max-w-lg max-h-[88dvh] overflow-y-auto rounded-3xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 shadow-2xl p-4 sm:p-5 space-y-3.5">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-neutral-100 dark:border-neutral-800">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-sky-500" />
                <h3 className="text-sm font-black text-neutral-900 dark:text-neutral-100">
                  {isTw ? '自填 / 簡訊識別行程' : isZh ? '自填 / 短信识别行程' : 'Custom / SMS Itinerary'}
                </h3>
              </div>
              <button
                type="button"
                data-back="true"
                aria-label="关闭"
                onClick={() => setIsCustomModalOpen(false)}
                className="w-8 h-8 rounded-xl bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* SMS Auto-Parse Box */}
            <div className="p-2.5 rounded-2xl bg-sky-500/[0.06] border border-sky-500/20 space-y-2">
              <textarea
                rows={2}
                value={smsRawText}
                onChange={(e) => setSmsRawText(e.target.value)}
                placeholder={
                  isTw
                    ? '貼上 12306 購票簡訊或航司出票通知，自動識別車次、時間與站點...'
                    : isZh
                    ? '粘贴 12306 购票短信或航司通知（如：12月10日G1次 北京南站07:00开，11:28到上海虹桥站）...'
                    : 'Paste 12306 or airline confirmation SMS to auto-fill...'
                }
                className="w-full rounded-xl bg-white dark:bg-neutral-950 border border-neutral-200/80 dark:border-neutral-800 p-2 text-xs text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-sky-500/35"
              />
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleParseSms}
                  disabled={!smsRawText.trim()}
                  className="px-3 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-45 text-white text-xs font-bold cursor-pointer"
                >
                  {isTw ? '智慧識別填入' : isZh ? '智能识别填充' : 'Auto-Parse SMS'}
                </button>
              </div>
            </div>

            {/* Structured Manual Form */}
            <div className="space-y-2.5 text-xs">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCustomMode('train')}
                  className={`flex-1 py-2 rounded-xl font-bold flex items-center justify-center gap-1.5 border cursor-pointer ${
                    customMode === 'train'
                      ? 'bg-sky-600 text-white border-sky-600'
                      : 'bg-neutral-50 dark:bg-neutral-800 border-neutral-200 dark:border-neutral-700 text-neutral-600 dark:text-neutral-300'
                  }`}
                >
                  <Train className="w-3.5 h-3.5" />
                  <span>{isZh ? '高铁动车' : 'Rail'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCustomMode('flight')}
                  className={`flex-1 py-2 rounded-xl font-bold flex items-center justify-center gap-1.5 border cursor-pointer ${
                    customMode === 'flight'
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-neutral-50 dark:bg-neutral-800 border-neutral-200 dark:border-neutral-700 text-neutral-600 dark:text-neutral-300'
                  }`}
                >
                  <Plane className="w-3.5 h-3.5" />
                  <span>{isZh ? '民航航班' : 'Flight'}</span>
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={customCode}
                  onChange={(e) => setCustomCode(e.target.value)}
                  placeholder={customMode === 'flight' ? '航班号 (如 CA1501)' : '车次号 (如 G101)'}
                  className="px-3 py-2 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 font-bold uppercase tabular-nums text-neutral-900 dark:text-neutral-100"
                />
                <input
                  type="date"
                  value={customDate}
                  onChange={(e) => {
                    if (e.target.value) setCustomDate(e.target.value);
                  }}
                  className="px-3 py-2 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 font-mono font-bold tabular-nums text-neutral-900 dark:text-neutral-100"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={customFrom}
                  onChange={(e) => setCustomFrom(e.target.value)}
                  placeholder={travelPro.customTripFromPh}
                  className="px-3 py-2 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 font-semibold text-neutral-900 dark:text-neutral-100"
                />
                <input
                  type="text"
                  value={customTo}
                  onChange={(e) => setCustomTo(e.target.value)}
                  placeholder={travelPro.customTripToPh}
                  className="px-3 py-2 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 font-semibold text-neutral-900 dark:text-neutral-100"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <label className="flex items-center justify-between px-3 py-2 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800">
                  <span className="text-neutral-400">{isZh ? '出发' : 'Depart'}</span>
                  <input
                    type="time"
                    value={customDepart}
                    onChange={(e) => setCustomDepart(e.target.value)}
                    className="font-mono font-bold tabular-nums bg-transparent text-neutral-900 dark:text-neutral-100"
                  />
                </label>
                <label className="flex items-center justify-between px-3 py-2 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800">
                  <span className="text-neutral-400">{isZh ? '到达' : 'Arrive'}</span>
                  <input
                    type="time"
                    value={customArrive}
                    onChange={(e) => setCustomArrive(e.target.value)}
                    className="font-mono font-bold tabular-nums bg-transparent text-neutral-900 dark:text-neutral-100"
                  />
                </label>
              </div>

              {customMode === 'flight' && (
                <label className="flex items-center gap-2 text-[11px] font-semibold text-neutral-600 dark:text-neutral-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={customIsIntl}
                    onChange={(e) => setCustomIsIntl(e.target.checked)}
                    className="rounded accent-indigo-600"
                  />
                  <span>
                    {isZh ? '国际 / 港澳台航班（按提前 120 分钟值机计算）' : 'International / HK-MO-TW (120m check-in)'}
                  </span>
                </label>
              )}

              <input
                type="text"
                value={customNote}
                onChange={(e) => setCustomNote(e.target.value)}
                placeholder={isZh ? '座位/航站楼/检票口备注（可选）' : 'Seat / Terminal / Gate note (optional)'}
                className="w-full px-3 py-2 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 text-neutral-900 dark:text-neutral-100"
              />

              {/* Recommendation & Conflict Live Preview */}
              <div className="text-[11px] text-neutral-500 dark:text-neutral-400 tabular-nums">
                {customMode === 'flight' ? travelPro.recommendCheckinAt : travelPro.recommendArriveAt}:{' '}
                <span className="font-mono font-bold text-neutral-800 dark:text-neutral-200">
                  {customRecPreview.displayLabel}
                </span>
              </div>

              {customConflictList.length > 0 && (
                <div className="px-3 py-2 rounded-xl bg-amber-500/12 border border-amber-500/25 text-[11px] text-amber-800 dark:text-amber-200 flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-600" />
                  <span>
                    {isZh
                      ? `时间冲突提醒：与当日「${customConflictList[0].title}」(${customConflictList[0].startTime}-${customConflictList[0].endTime}) 重叠`
                      : `Conflicts with "${customConflictList[0].title}"`}
                  </span>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setIsCustomModalOpen(false)}
                className="px-4 py-2 rounded-xl bg-neutral-100 dark:bg-neutral-800 text-xs font-bold text-neutral-700 dark:text-neutral-200 cursor-pointer"
              >
                {isZh ? '取消' : 'Cancel'}
              </button>
              <button
                type="button"
                disabled={!customFrom.trim() || !customTo.trim()}
                onClick={handleSubmitCustomTrip}
                className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-45 text-white text-xs font-bold cursor-pointer"
              >
                {travelPro.customTripAddBtn}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
