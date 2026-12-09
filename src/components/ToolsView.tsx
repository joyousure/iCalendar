import React, { useState, useEffect, useRef, useMemo, useCallback, lazy, Suspense } from 'react';
import { AppSettings, CalendarEvent } from '../types/calendar';
import { CountdownItem } from '../types/countdown';
import { getTranslation, getExtraLabels, getLocaleCode, isChineseLocale, isRtlLanguage } from '../utils/i18n';
import { toDateString, parseDate } from '../utils/dateUtils';
import { getLunarInfo } from '../utils/lunarCalendar';
import { runSharedTransition, sharedTransitionStyle } from '../utils/viewTransitions';
import {
  LiveMarketQuote,
  MarketCategory,
  MarketRegion,
  LiveForexSnapshot,
  ForexPairSeries,
  ForexPairTimeframe,
  LiveBenchmarkRates,
  Big4DepositRatesSnapshot,
  MacroIndicator,
  fetchAllLiveMarketQuotes,
  loadCachedMarketQuotes,
  fetchLiveForexRates,
  loadCachedForexRates,
  loadOfflineCachedForexSnapshot,
  fetchForexPairSeries,
  fetchLiveBenchmarkRates,
  loadCachedBenchmarkRates,
  fetchLiveBig4DepositRates,
  loadCachedBig4DepositRates,
  fetchLiveMacroIndicators,
  loadCachedMacroIndicators,
  fetchLiveMajorMacroMatrix,
  getQuoteShortName,
  getMarketTrendTheme,
} from '../utils/financeService';
import {
  getNewYorkFxMarketStatus,
  computeCanonicalPairDeskInfo,
} from '../utils/forexDeskService';
import { BACK_PRIORITY, useSystemBackLayer } from '../utils/systemBack';
import type { NoteOpenIntent } from '../utils/notesDb';
import { resolvePolymarketLangMode } from '../utils/polymarketService';

const MarketAnalysisModal = lazy(() =>
  import('./MarketAnalysisModal').then((m) => ({ default: m.MarketAnalysisModal }))
);
const MajorMacroMatrixModal = lazy(() =>
  import('./MajorMacroMatrixModal').then((m) => ({ default: m.MajorMacroMatrixModal }))
);
const OpinionsHubPanel = lazy(() =>
  import('./OpinionsHubPanel').then((m) => ({ default: m.OpinionsHubPanel }))
);
const LifeGuidePanel = lazy(() =>
  import('./LifeGuidePanel').then((m) => ({ default: m.LifeGuidePanel }))
);
const MetalArbitrageTerminal = lazy(() =>
  import('./MetalArbitrageTerminal').then((m) => ({ default: m.MetalArbitrageTerminal }))
);
const AppleNotesWorkspace = lazy(() =>
  import('./AppleNotesWorkspace').then((m) => ({ default: m.AppleNotesWorkspace }))
);
const EnergyMarketPanel = lazy(() =>
  import('./EnergyMarketPanel').then((m) => ({ default: m.EnergyMarketPanel }))
);
const PolymarketPulsePanel = lazy(() =>
  import('./PolymarketPulsePanel').then((m) => ({ default: m.PolymarketPulsePanel }))
);
const TravelPanel = lazy(() =>
  import('./TravelPanel').then((m) => ({ default: m.TravelPanel }))
);
const RatesPanel = lazy(() =>
  import('./RatesPanel').then((m) => ({ default: m.RatesPanel }))
);
const SpeedTestPanel = lazy(() =>
  import('./SpeedTestPanel').then((m) => ({ default: m.SpeedTestPanel }))
);
const AccountingPanel = lazy(() =>
  import('./AccountingPanel').then((m) => ({ default: m.AccountingPanel }))
);
import { CountdownView } from './CountdownView';
import {
  Activity,
  Clock,
  Calculator,
  Sparkles,
  RefreshCw,
  ArrowRightLeft,
  Award,
  X,
  Leaf,
  Calendar as CalendarIcon,
  Gift,
  Copy,
  Check,
  TrendingUp,
} from 'lucide-react';

interface ToolsViewProps {
  settings: AppSettings;
  events?: CalendarEvent[];
  countdowns?: CountdownItem[];
  onUpdateEvent?: (event: CalendarEvent) => void;
  onUpdateCountdowns?: (items: CountdownItem[]) => void;
  onOpenWeather: () => void;
  onNavigateToCalendar: () => void;
  onOpenSettings: () => void;
  requestedSubTab?: {
    tab: ToolSubTab;
    seq: number;
    noteIntent?: NoteOpenIntent;
    articleId?: string;
  } | null;
  toolsResetSeq?: number;
  onSuppressFabChange?: (hidden: boolean) => void;
}

// 10 Tools categorized by Financial and Utilities
export type ToolSubTab =
  | 'stocks'      // 📈 股市能源 (原股指金属)
  | 'macro'       // 📊 经济指标 (原宏观经济)
  | 'rates'       // 💰 存贷测算 (商贷/公积金/组合贷 + 提前还贷 + 分期明细)
  | 'forex'       // 💱 实时汇率 (原极简汇率)
  | 'accounting'  // 💳 极简记账 (收支结余同框)
  | 'travel'      // 🚄 交通出行 (高铁/航班/接驳 + 排序 + 经停)
  | 'speedtest'   // ⚡ 网络测速 (全球网测体系)
  | 'countdowns'  // ⏱️ 倒数日
  | 'calc'        // 🔢 日期计算 (原日期推算：恢复偏移及生辰年龄精算)
  | 'notes'       // 📝 备忘录
  | 'opinions'    // 📰 观点荟萃 (5大权威媒体评论实时采集 + 离线备份)
  | 'life_guide'; // 🧭 人生指南 (高性价比循证生活手册 · 全离线IndexedDB存档)

type StockSubTab = MarketRegion | 'wind';

export const ToolsView: React.FC<ToolsViewProps> = ({
  settings,
  events = [],
  countdowns = [],
  onUpdateEvent = () => {},
  onUpdateCountdowns = () => {},
  requestedSubTab = null,
  toolsResetSeq = 0,
  onSuppressFabChange,
}) => {
  const t = getTranslation(settings.language);
  const ui = getExtraLabels(settings.language);
  const localeCode = getLocaleCode(settings.language);
  const isChinese = isChineseLocale(settings.language);
  const isRtl = isRtlLanguage(settings.language);
  const todayStr = toDateString(new Date());

  const [activeTab, setActiveTab] = useState<ToolSubTab>(() => requestedSubTab?.tab || 'stocks');
  const [viewMode, setViewMode] = useState<'hub' | 'detail'>(() => (requestedSubTab?.tab ? 'detail' : 'hub'));
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [notesInitialIntent, setNotesInitialIntent] = useState<NoteOpenIntent | null>(
    () => requestedSubTab?.noteIntent || null
  );
  const [opinionsRequestedArticle, setOpinionsRequestedArticle] = useState<{
    id: string;
    seq: number;
  } | null>(() =>
    requestedSubTab?.articleId
      ? { id: requestedSubTab.articleId, seq: requestedSubTab.seq }
      : null
  );

  const openToolDetail = useCallback((tab: ToolSubTab) => {
    runSharedTransition(
      () => {
        setActiveTab(tab);
        setViewMode('detail');
      },
      { direction: 'forward', sharedName: `hero-tool-${tab}` }
    );
  }, []);

  const closeToolDetail = useCallback(() => {
    runSharedTransition(
      () => {
        setViewMode('hub');
      },
      { direction: 'back', sharedName: `hero-tool-${activeTab}` }
    );
  }, [activeTab]);

  useEffect(() => {
    if (requestedSubTab?.tab) {
      if (requestedSubTab.noteIntent) {
        setNotesInitialIntent(requestedSubTab.noteIntent);
      }
      if (requestedSubTab.articleId) {
        setOpinionsRequestedArticle({ id: requestedSubTab.articleId, seq: requestedSubTab.seq });
      }
      openToolDetail(requestedSubTab.tab);
    }
  }, [requestedSubTab, openToolDetail]);

  const prevToolsResetSeqRef = useRef(toolsResetSeq);
  const viewModeRef = useRef(viewMode);
  viewModeRef.current = viewMode;

  useEffect(() => {
    if (toolsResetSeq !== prevToolsResetSeqRef.current) {
      prevToolsResetSeqRef.current = toolsResetSeq;
      if (toolsResetSeq > 0 && viewModeRef.current === 'detail') {
        closeToolDetail();
      }
    }
  }, [toolsResetSeq, closeToolDetail]);

  useSystemBackLayer(
    viewMode === 'detail',
    closeToolDetail,
    BACK_PRIORITY.SUB_VIEW,
    'tools-detail'
  );

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3000);
  }, []);

  // -------------------------------------------------------------
  // Tool 1: 📈 股市能源 (实时直连行情 + Google财经交互分析弹窗)
  // -------------------------------------------------------------
  const [liveQuotes, setLiveQuotes] = useState<LiveMarketQuote[]>(() => loadCachedMarketQuotes());
  const [selectedQuote, setSelectedQuote] = useState<LiveMarketQuote | null>(null);
  const [marketCategoryTab, setMarketCategoryTab] = useState<MarketCategory>('index');
  const [marketRegionTab, setMarketRegionTab] = useState<StockSubTab>('cn');
  const [isStockRefreshing, setIsStockRefreshing] = useState(false);
  const [isEnergySyncing, setIsEnergySyncing] = useState(false);
  const [isEnergyOverlayOpen, setIsEnergyOverlayOpen] = useState(false);
  const [energyRefreshSeq, setEnergyRefreshSeq] = useState(0);
  const [lastEnergyUpdateTime, setLastEnergyUpdateTime] = useState<string>('');
  const [isPolymarketSyncing, setIsPolymarketSyncing] = useState(false);
  const [isPolymarketOverlayOpen, setIsPolymarketOverlayOpen] = useState(false);
  const [polymarketRefreshSeq, setPolymarketRefreshSeq] = useState(0);
  const [lastPolymarketUpdateTime, setLastPolymarketUpdateTime] = useState<string>('');
  const [isMetalDrawerOpen, setIsMetalDrawerOpen] = useState(false);
  const [isOpinionsMobileReaderOpen, setIsOpinionsMobileReaderOpen] = useState(false);
  const [metalRefreshSeq, setMetalRefreshSeq] = useState(0);
  const [lastMetalUpdateTime, setLastMetalUpdateTime] = useState<string>('');
  useEffect(() => {
    if (viewMode !== 'detail' || activeTab !== 'stocks' || marketCategoryTab !== 'energy') {
      setIsEnergyOverlayOpen(false);
    }
    if (viewMode !== 'detail' || activeTab !== 'stocks' || marketCategoryTab !== 'metal') {
      setIsMetalDrawerOpen(false);
    }
  }, [viewMode, activeTab, marketCategoryTab]);
  useEffect(() => {
    if (
      viewMode !== 'detail' ||
      activeTab !== 'stocks' ||
      marketCategoryTab !== 'index' ||
      marketRegionTab !== 'wind'
    ) {
      setIsPolymarketOverlayOpen(false);
    }
  }, [viewMode, activeTab, marketCategoryTab, marketRegionTab]);
  useEffect(() => {
    const shouldHideFab = viewMode === 'detail';
    onSuppressFabChange?.(shouldHideFab);
  }, [viewMode, onSuppressFabChange]);
  useEffect(() => {
    return () => {
      onSuppressFabChange?.(false);
    };
  }, [onSuppressFabChange]);
  const [isGlobalSyncing, setIsGlobalSyncing] = useState(false);
  const [lastStockUpdateTime, setLastStockUpdateTime] = useState<string>(() => {
    const cached = loadCachedMarketQuotes();
    return (
      cached[0]?.updatedAt ||
      new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
    );
  });

  const refreshLiveMarkets = useCallback(async (manual = false) => {
    if (manual) setIsStockRefreshing(true);
    try {
      const updated = await fetchAllLiveMarketQuotes(manual);
      if (manual) {
        fetchLiveForexRates(true).then(setForexSnapshot);
      }
      setLiveQuotes(updated);
      const ts =
        updated.find((q) => q.isLive && q.updatedAt)?.updatedAt ||
        new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
      setLastStockUpdateTime(ts);
      setSelectedQuote((prev) => (prev ? updated.find((u) => u.id === prev.id) || prev : null));
      if (manual) {
        showToast(ui.toolToastMarketsSynced);
      }
    } finally {
      if (manual) setIsStockRefreshing(false);
    }
  }, [showToast, ui.toolToastMarketsSynced]);

  const handleRefreshStockMarket = () => {
    if (marketCategoryTab === 'energy') {
      setEnergyRefreshSeq((seq) => seq + 1);
      return;
    }
    if (marketCategoryTab === 'metal') {
      setMetalRefreshSeq((seq) => seq + 1);
      return;
    }
    if (marketCategoryTab === 'index' && marketRegionTab === 'wind') {
      setPolymarketRefreshSeq((seq) => seq + 1);
      return;
    }
    refreshLiveMarkets(true);
  };

  const [benchmarkRates, setBenchmarkRates] = useState<LiveBenchmarkRates>(() => loadCachedBenchmarkRates());
  const [big4RatesSnapshot, setBig4RatesSnapshot] = useState<Big4DepositRatesSnapshot>(() => loadCachedBig4DepositRates());
  const [isRatesRefreshing, setIsRatesRefreshing] = useState(false);

  const refreshBenchmarkRates = useCallback(async (manual = false, forceSync = false) => {
    const shouldForce = manual || forceSync;
    if (shouldForce) setIsRatesRefreshing(true);
    try {
      const [updated, big4Updated] = await Promise.all([
        fetchLiveBenchmarkRates(shouldForce),
        fetchLiveBig4DepositRates(shouldForce),
      ]);
      setBenchmarkRates(updated);
      setBig4RatesSnapshot(big4Updated);
      if (manual) {
        showToast(
          ui.toolToastRatesSynced
            .replace('{lpr1}', updated.lpr1Y.toFixed(2))
            .replace('{lpr5}', updated.lpr5Y.toFixed(2))
        );
      }
    } finally {
      if (shouldForce) setIsRatesRefreshing(false);
    }
  }, [showToast, ui.toolToastRatesSynced]);

  // -------------------------------------------------------------
  // Tool 2: 📊 经济指标 (直达主要宏观经济指标第一屏)
  // -------------------------------------------------------------
  const [macroIndicators, setMacroIndicators] = useState<MacroIndicator[]>(() => loadCachedMacroIndicators());

  const refreshLiveMacro = useCallback(async (manual = false, forceSync = false) => {
    const shouldForce = manual || forceSync;
    const [updated] = await Promise.all([
      fetchLiveMacroIndicators(shouldForce),
      fetchLiveMajorMacroMatrix(shouldForce),
    ]);
    if (manual) {
      fetchAllLiveMarketQuotes(true).then(setLiveQuotes);
      fetchLiveForexRates(true).then(setForexSnapshot);
    }
    setMacroIndicators(updated);
    if (manual) {
      showToast(ui.toolToastMacroSynced);
    }
  }, [showToast, ui.toolToastMacroSynced]);

  // Sync live feeds on mount, on tab entry, and on global app-live-sync
  useEffect(() => {
    refreshLiveMarkets(false);
    refreshBenchmarkRates(false);
    refreshLiveMacro(false);
    fetchLiveForexRates().then(setForexSnapshot);
    let syncTimeoutId: number | null = null;
    const onGlobalSyncStart = () => {
      setIsGlobalSyncing(true);
      if (syncTimeoutId) window.clearTimeout(syncTimeoutId);
      syncTimeoutId = window.setTimeout(() => setIsGlobalSyncing(false), 12000);
    };
    const onGlobalSync = () => {
      if (syncTimeoutId) {
        window.clearTimeout(syncTimeoutId);
        syncTimeoutId = null;
      }
      setIsGlobalSyncing(false);
      setLiveQuotes(loadCachedMarketQuotes());
      setMacroIndicators(loadCachedMacroIndicators());
      setForexSnapshot(loadCachedForexRates());
      const latestRates = loadCachedBenchmarkRates();
      const latestBig4 = loadCachedBig4DepositRates();
      setBenchmarkRates(latestRates);
      setBig4RatesSnapshot(latestBig4);
    };
    window.addEventListener('app-live-sync-start', onGlobalSyncStart);
    window.addEventListener('app-live-sync', onGlobalSync);
    return () => {
      if (syncTimeoutId) window.clearTimeout(syncTimeoutId);
      window.removeEventListener('app-live-sync-start', onGlobalSyncStart);
      window.removeEventListener('app-live-sync', onGlobalSync);
    };
  }, [refreshLiveMarkets, refreshBenchmarkRates, refreshLiveMacro]);

  useEffect(() => {
    let cancelled = false;
    if (activeTab === 'stocks') {
      refreshLiveMarkets(false);
      fetchLiveForexRates().then((snap) => {
        if (!cancelled) setForexSnapshot(snap);
      });
    } else if (activeTab === 'macro') {
      refreshLiveMacro(false, true);
      refreshLiveMarkets(false);
      fetchLiveForexRates().then((snap) => {
        if (!cancelled) setForexSnapshot(snap);
      });
    } else if (activeTab === 'rates') {
      refreshBenchmarkRates(false, true);
    } else if (activeTab === 'forex') {
      loadOfflineCachedForexSnapshot().then((offlineSnap) => {
        if (!cancelled && offlineSnap && !forexSnapshotRef.current?.deskMeta) {
          setForexSnapshot(offlineSnap);
        }
      });
      fetchLiveForexRates().then((snap) => {
        if (!cancelled) setForexSnapshot(snap);
      });
    }
    return () => {
      cancelled = true;
    };
  }, [activeTab, viewMode, refreshLiveMarkets, refreshBenchmarkRates, refreshLiveMacro]);

  // Periodic live polling every 15s while viewing stocks
  useEffect(() => {
    if (activeTab !== 'stocks') return;
    const timer = setInterval(() => {
      refreshLiveMarkets(false);
    }, 15000);
    return () => clearInterval(timer);
  }, [activeTab, refreshLiveMarkets]);

  const handleEnergySyncMetaChange = useCallback((syncing: boolean, updatedAt?: string) => {
    setIsEnergySyncing(syncing);
    if (updatedAt) {
      setLastEnergyUpdateTime(updatedAt);
    }
  }, []);

  const handlePolymarketSyncMetaChange = useCallback((syncing: boolean, updatedAt?: string) => {
    setIsPolymarketSyncing(syncing);
    if (updatedAt) {
      setLastPolymarketUpdateTime(updatedAt);
    }
  }, []);

  // Tool 3: 💰 存贷测算 now powered by RatesPanel

  // -------------------------------------------------------------
  // Tool 4: 💱 实时汇率 (四路交易台定价矩阵 + 防吞小数点双向换算 + 历史走势)
  // -------------------------------------------------------------
  const [forexSnapshot, setForexSnapshot] = useState<LiveForexSnapshot>(() => loadCachedForexRates());
  const forexSnapshotRef = useRef<LiveForexSnapshot>(forexSnapshot);
  forexSnapshotRef.current = forexSnapshot;
  const TROY_OZ_GRAMS = 31.1034768;
  const usdToCny = forexSnapshot.cnyRates?.USD || forexSnapshot.rates.CNY || 6.6757;
  const [forexBaseCurrency, setForexBaseCurrency] = useState('CNY');
  const [forexTargetCurrency, setForexTargetCurrency] = useState('USD');
  const [forexInputStr, setForexInputStr] = useState('100');
  const [forexTargetStr, setForexTargetStr] = useState('');
  const [forexActiveSide, setForexActiveSide] = useState<'base' | 'quote'>('base');
  const [isForexRefreshing, setIsForexRefreshing] = useState(false);
  const [forexPairTimeframe, setForexPairTimeframe] = useState<ForexPairTimeframe>('1M');
  const [forexPairSeries, setForexPairSeries] = useState<ForexPairSeries | null>(null);
  const [isForexHistoryLoading, setIsForexHistoryLoading] = useState(false);
  const [forexPairHoverIdx, setForexPairHoverIdx] = useState<number | null>(null);
  const [isForexChartInverted, setIsForexChartInverted] = useState(false);
  const [forexCopied, setForexCopied] = useState(false);
  const forexSvgRef = useRef<SVGSVGElement | null>(null);
  const forexChartSeqRef = useRef(0);

  const forexPro = useMemo(() => {
    const map: Record<
      string,
      {
        fromLabel: string;
        toLabel: string;
        swapLabel: string;
        copyLabel: string;
        copiedLabel: string;
        sourcePrefix: string;
        quoteDateLabel: string;
        trendTitle: string;
        chartSourceLabel: string;
        highLabel: string;
        lowLabel: string;
        baseBadge: string;
        targetBadge: string;
        disclaimer: string;
        marketOpen: string;
        marketClosed: string;
        offlineBadge: string;
        cnhSpotLabel: string;
        cfetsMidLabel: string;
        spreadPipsLabel: string;
        bocSpotLabel: string;
        cnhLabel: string;
        cnyLabel: string;
        spreadLabel: string;
        cnhPremiumLabel: string;
        cnhDiscountLabel: string;
        cnhParityLabel: string;
        cnySpotSubLabel: string;
        cfetsSubPrefix: string;
        crossRateLabel: string;
        dailyChangeLabel: string;
        amplitudeLabel: string;
        dailyMoveSubLabel: string;
        amplitudeSubSuffix: string;
        invertLabel: string;
        offlineRefLabel: string;
        percentilePrefix: string;
        percentileSuffix: string;
        tfLabels: Record<ForexPairTimeframe, string>;
        providers: Record<'er_api' | 'ecb' | 'fawaz' | 'cache', string>;
      }
    > = {
      'zh-CN': {
        fromLabel: '持有币种',
        toLabel: '目标币种',
        swapLabel: '互换币种',
        copyLabel: '复制换算结果',
        copiedLabel: '已复制',
        sourcePrefix: '数据来源',
        quoteDateLabel: '报价日期',
        trendTitle: '汇率走势',
        chartSourceLabel: '走势源',
        highLabel: '区间最高',
        lowLabel: '区间最低',
        baseBadge: '基准',
        targetBadge: '目标',
        disclaimer: '融合新浪在岸/离岸、CFETS中间价、中行现汇牌价及交叉盘参考，实际结售汇以银行牌价为准',
        marketOpen: '交易中',
        marketClosed: '周末休市 · 周五收盘',
        offlineBadge: '离线快照',
        cnhSpotLabel: '离岸CNH即期',
        cfetsMidLabel: 'CFETS中间价',
        spreadPipsLabel: '两地汇差',
        bocSpotLabel: '中行现汇买/卖',
        cnhLabel: '离岸 CNH',
        cnyLabel: '在岸 CNY',
        spreadLabel: '两地汇差',
        cnhPremiumLabel: '离岸升水',
        cnhDiscountLabel: '离岸贴水',
        cnhParityLabel: '两地平价',
        cnySpotSubLabel: '在岸即期',
        cfetsSubPrefix: '中间价 ',
        crossRateLabel: '当前汇率',
        dailyChangeLabel: '24H 涨跌',
        amplitudeLabel: '区间振幅',
        dailyMoveSubLabel: '最新日波动',
        amplitudeSubSuffix: '振幅',
        invertLabel: '反向',
        offlineRefLabel: '离线参考',
        percentilePrefix: '当前处于区间 ',
        percentileSuffix: '% 分位',
        tfLabels: { '7D': '7天', '1M': '1个月', '3M': '3个月', '1Y': '1年' },
        providers: {
          er_api: 'ExchangeRate-API（国际银行间中间价）',
          ecb: '欧洲央行 ECB（Frankfurter 参考汇率）',
          fawaz: 'CurrencyAPI 全球实时汇率源',
          cache: '本地离线汇率快照',
        },
      },
      'zh-TW': {
        fromLabel: '持有幣種',
        toLabel: '目標幣種',
        swapLabel: '互換幣種',
        copyLabel: '複製換算結果',
        copiedLabel: '已複製',
        sourcePrefix: '數據來源',
        quoteDateLabel: '報價日期',
        trendTitle: '匯率走勢',
        chartSourceLabel: '走勢源',
        highLabel: '區間最高',
        lowLabel: '區間最低',
        baseBadge: '基準',
        targetBadge: '目標',
        disclaimer: '融合新浪在岸/離岸、CFETS中間價、中行現匯牌價及交叉盤參考，實際交易以銀行牌價為準',
        marketOpen: '交易中',
        marketClosed: '週末休市 · 週五收盤',
        offlineBadge: '離線快照',
        cnhSpotLabel: '離岸CNH即期',
        cfetsMidLabel: 'CFETS中間價',
        spreadPipsLabel: '兩地匯差',
        bocSpotLabel: '中行現匯買/賣',
        cnhLabel: '離岸 CNH',
        cnyLabel: '在岸 CNY',
        spreadLabel: '兩地匯差',
        cnhPremiumLabel: '離岸升水',
        cnhDiscountLabel: '離岸貼水',
        cnhParityLabel: '兩地平價',
        cnySpotSubLabel: '在岸即期',
        cfetsSubPrefix: '中間價 ',
        crossRateLabel: '當前匯率',
        dailyChangeLabel: '24H 漲跌',
        amplitudeLabel: '區間振幅',
        dailyMoveSubLabel: '最新日波動',
        amplitudeSubSuffix: '振幅',
        invertLabel: '反向',
        offlineRefLabel: '離線參考',
        percentilePrefix: '當前處於區間 ',
        percentileSuffix: '% 分位',
        tfLabels: { '7D': '7天', '1M': '1個月', '3M': '3個月', '1Y': '1年' },
        providers: {
          er_api: 'ExchangeRate-API（國際銀行間中間價）',
          ecb: '歐洲央行 ECB（Frankfurter 參考匯率）',
          fawaz: 'CurrencyAPI 全球即時匯率源',
          cache: '本地離線匯率快照',
        },
      },
      ja: {
        fromLabel: '換算元',
        toLabel: '換算先',
        swapLabel: '通貨入替',
        copyLabel: '結果をコピー',
        copiedLabel: 'コピー済',
        sourcePrefix: 'データ出典',
        quoteDateLabel: '基準日',
        trendTitle: '為替推移',
        chartSourceLabel: '推移出典',
        highLabel: '高値',
        lowLabel: '安値',
        baseBadge: '基準',
        targetBadge: '対象',
        disclaimer: '銀行間仲値および主要銀行参考レート（実取引は各金融機関レートをご確認ください）',
        marketOpen: '取引中',
        marketClosed: '週末休場 · 金曜終値',
        offlineBadge: 'オフライン',
        cnhSpotLabel: 'オフショアCNH',
        cfetsMidLabel: 'CFETS仲値',
        spreadPipsLabel: 'CNY/CNH差',
        bocSpotLabel: 'BOC 買/売',
        cnhLabel: 'オフショア CNH',
        cnyLabel: 'オンショア CNY',
        spreadLabel: '内外差',
        cnhPremiumLabel: 'CNHプレミアム',
        cnhDiscountLabel: 'CNHディスカウント',
        cnhParityLabel: '同水準',
        cnySpotSubLabel: '直物仲値',
        cfetsSubPrefix: '基準値 ',
        crossRateLabel: '現在レート',
        dailyChangeLabel: '24H 騰落',
        amplitudeLabel: 'レンジ幅',
        dailyMoveSubLabel: '直近変動',
        amplitudeSubSuffix: '振幅',
        invertLabel: '反転',
        offlineRefLabel: 'オフライン参照',
        percentilePrefix: 'レンジ内 ',
        percentileSuffix: '% 水準',
        tfLabels: { '7D': '7日', '1M': '1ヶ月', '3M': '3ヶ月', '1Y': '1年' },
        providers: {
          er_api: 'ExchangeRate-API (銀行間仲値)',
          ecb: '欧州中央銀行 ECB (Frankfurter)',
          fawaz: 'CurrencyAPI 為替フィード',
          cache: 'オフラインスナップショット',
        },
      },
      ko: {
        fromLabel: '보유 통화',
        toLabel: '목표 통화',
        swapLabel: '통화 전환',
        copyLabel: '결과 복사',
        copiedLabel: '복사됨',
        sourcePrefix: '데이터 출처',
        quoteDateLabel: '기준일',
        trendTitle: '환율 추이',
        chartSourceLabel: '차트 출처',
        highLabel: '최고',
        lowLabel: '최저',
        baseBadge: '기준',
        targetBadge: '목표',
        disclaimer: '국제 매매기준율 참고치이며 실제 거래 시 은행 고시 환율을 확인하세요',
        marketOpen: '거래 중',
        marketClosed: '주말 휴장 · 금요일 종가',
        offlineBadge: '오프라인',
        cnhSpotLabel: '역외 CNH',
        cfetsMidLabel: 'CFETS 기준율',
        spreadPipsLabel: '역내외 스프레드',
        bocSpotLabel: 'BOC 매수/매도',
        cnhLabel: '역외 CNH',
        cnyLabel: '역내 CNY',
        spreadLabel: '역내외 차',
        cnhPremiumLabel: '역외 강세',
        cnhDiscountLabel: '역외 약세',
        cnhParityLabel: '동일 수준',
        cnySpotSubLabel: '현물 환율',
        cfetsSubPrefix: '기준율 ',
        crossRateLabel: '현재 환율',
        dailyChangeLabel: '24H 등락',
        amplitudeLabel: '구간 진폭',
        dailyMoveSubLabel: '일일 변동',
        amplitudeSubSuffix: '진폭',
        invertLabel: '반전',
        offlineRefLabel: '오프라인 참고',
        percentilePrefix: '구간 내 ',
        percentileSuffix: '% 분위',
        tfLabels: { '7D': '7일', '1M': '1개월', '3M': '3개월', '1Y': '1년' },
        providers: {
          er_api: 'ExchangeRate-API (은행간 기준율)',
          ecb: '유럽중앙은행 ECB (Frankfurter)',
          fawaz: 'CurrencyAPI 글로벌 환율',
          cache: '오프라인 스냅샷',
        },
      },
      en: {
        fromLabel: 'From',
        toLabel: 'To',
        swapLabel: 'Swap Currencies',
        copyLabel: 'Copy Result',
        copiedLabel: 'Copied',
        sourcePrefix: 'Source',
        quoteDateLabel: 'Quote Date',
        trendTitle: 'Pair Trend',
        chartSourceLabel: 'Chart Source',
        highLabel: 'High',
        lowLabel: 'Low',
        baseBadge: 'Base',
        targetBadge: 'Target',
        disclaimer: 'Multi-source FX desk reference (Sina/CFETS/BOC/Cross); check bank execution quotes',
        marketOpen: 'Trading',
        marketClosed: 'Weekend Closed · Fri Close',
        offlineBadge: 'Offline Snapshot',
        cnhSpotLabel: 'Offshore CNH',
        cfetsMidLabel: 'CFETS Mid',
        spreadPipsLabel: 'CNY/CNH Spread',
        bocSpotLabel: 'BOC Bid/Ask',
        cnhLabel: 'Offshore CNH',
        cnyLabel: 'Onshore CNY',
        spreadLabel: 'Spread',
        cnhPremiumLabel: 'CNH Premium',
        cnhDiscountLabel: 'CNH Discount',
        cnhParityLabel: 'Parity',
        cnySpotSubLabel: 'Onshore Spot',
        cfetsSubPrefix: 'Mid ',
        crossRateLabel: 'Spot Rate',
        dailyChangeLabel: '24H Change',
        amplitudeLabel: 'Range Amp',
        dailyMoveSubLabel: 'Latest Move',
        amplitudeSubSuffix: 'Range',
        invertLabel: 'Invert',
        offlineRefLabel: 'Offline Ref',
        percentilePrefix: 'At ',
        percentileSuffix: '% of period range',
        tfLabels: { '7D': '7D', '1M': '1M', '3M': '3M', '1Y': '1Y' },
        providers: {
          er_api: 'ExchangeRate-API (Mid-Market)',
          ecb: 'European Central Bank (Frankfurter)',
          fawaz: 'CurrencyAPI Global FX Feed',
          cache: 'Offline Snapshot',
        },
      },
    };
    return map[settings.language] || map.en;
  }, [settings.language]);

  const sanitizeForexDecimal = (raw: string): string => {
    const cleaned = raw.replace(/[^\d.]/g, '');
    const firstDot = cleaned.indexOf('.');
    const normalized =
      firstDot === -1
        ? cleaned
        : `${cleaned.slice(0, firstDot + 1)}${cleaned.slice(firstDot + 1).replace(/\./g, '')}`;
    return normalized.slice(0, 14);
  };

  const formatAdaptiveFx = (val: number): string => {
    if (!Number.isFinite(val) || val <= 0) return '0.0000';
    const dec = val < 0.1 ? 5 : val < 10 ? 4 : 2;
    return val.toFixed(dec);
  };

  const formatForexNumericInput = (val: number): string => {
    if (!Number.isFinite(val) || val <= 0) return '0.00';
    if (val < 0.01) return val.toFixed(4);
    return val.toFixed(2);
  };

  const currencyMatrix: Record<
    string,
    { name: string; nameTw: string; nameEn: string; symbol: string; flag: string; rateToUsd: number }
  > = useMemo(
    () => ({
      CNY: { name: '人民币', nameTw: '人民幣', nameEn: 'CNY', symbol: '¥', flag: '🇨🇳', rateToUsd: forexSnapshot.rates.CNY || 6.6757 },
      USD: { name: '美元', nameTw: '美元', nameEn: 'USD', symbol: '$', flag: '🇺🇸', rateToUsd: 1.0 },
      EUR: { name: '欧元', nameTw: '歐元', nameEn: 'EUR', symbol: '€', flag: '🇪🇺', rateToUsd: forexSnapshot.rates.EUR || 0.9145 },
      JPY: { name: '日元', nameTw: '日圓', nameEn: 'JPY', symbol: '¥', flag: '🇯🇵', rateToUsd: forexSnapshot.rates.JPY || 159.32 },
      HKD: { name: '港币', nameTw: '港幣', nameEn: 'HKD', symbol: 'HK$', flag: '🇭🇰', rateToUsd: forexSnapshot.rates.HKD || 7.838 },
      GBP: { name: '英镑', nameTw: '英鎊', nameEn: 'GBP', symbol: '£', flag: '🇬🇧', rateToUsd: forexSnapshot.rates.GBP || 0.7657 },
      TWD: { name: '新台币', nameTw: '新台幣', nameEn: 'TWD', symbol: 'NT$', flag: '🇹🇼', rateToUsd: forexSnapshot.rates.TWD || 31.85 },
      KRW: { name: '韩元', nameTw: '韓元', nameEn: 'KRW', symbol: '₩', flag: '🇰🇷', rateToUsd: forexSnapshot.rates.KRW || 1345.4 },
      SGD: { name: '新加坡元', nameTw: '新加坡幣', nameEn: 'SGD', symbol: 'S$', flag: '🇸🇬', rateToUsd: forexSnapshot.rates.SGD || 1.326 },
      AUD: { name: '澳元', nameTw: '澳幣', nameEn: 'AUD', symbol: 'A$', flag: '🇦🇺', rateToUsd: forexSnapshot.rates.AUD || 1.5221 },
      CAD: { name: '加拿大元', nameTw: '加幣', nameEn: 'CAD', symbol: 'C$', flag: '🇨🇦', rateToUsd: forexSnapshot.rates.CAD || 1.4258 },
      CHF: { name: '瑞士法郎', nameTw: '瑞士法郎', nameEn: 'CHF', symbol: 'Fr', flag: '🇨🇭', rateToUsd: forexSnapshot.rates.CHF || 0.8308 },
    }),
    [forexSnapshot.rates]
  );

  const getUnitExchangeRate = useCallback(
    (fromCode: string, toCode: string): number => {
      if (fromCode === toCode) return 1;
      const cnyRates = forexSnapshot.cnyRates;
      if (cnyRates) {
        const fromCny = fromCode === 'CNY' ? 1 : cnyRates[fromCode];
        const toCny = toCode === 'CNY' ? 1 : cnyRates[toCode];
        if (
          typeof fromCny === 'number' &&
          Number.isFinite(fromCny) &&
          fromCny > 0 &&
          typeof toCny === 'number' &&
          Number.isFinite(toCny) &&
          toCny > 0
        ) {
          const directRes = fromCny / toCny;
          if (Number.isFinite(directRes) && directRes > 0) return directRes;
        }
      }
      const baseItem = currencyMatrix[fromCode];
      const targetItem = currencyMatrix[toCode];
      if (!baseItem || !targetItem || baseItem.rateToUsd <= 0) return 0;
      const res = targetItem.rateToUsd / baseItem.rateToUsd;
      return Number.isFinite(res) ? res : 0;
    },
    [currencyMatrix, forexSnapshot.cnyRates]
  );

  const forexDirectUnitRate = getUnitExchangeRate(forexBaseCurrency, forexTargetCurrency);

  const forexInputAmount = useMemo(() => {
    if (forexActiveSide === 'base') {
      const parsed = parseFloat(forexInputStr);
      return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
    }
    const parsedTarget = parseFloat(forexTargetStr);
    if (!Number.isFinite(parsedTarget) || parsedTarget <= 0 || forexDirectUnitRate <= 0) return 0;
    return parsedTarget / forexDirectUnitRate;
  }, [forexActiveSide, forexInputStr, forexTargetStr, forexDirectUnitRate]);

  const getConvertedRate = useCallback(
    (targetCode: string) => {
      try {
        const unitRate = getUnitExchangeRate(forexBaseCurrency, targetCode);
        const res = forexInputAmount * unitRate;
        return Number.isFinite(res) ? res : 0;
      } catch {
        return 0;
      }
    },
    [forexBaseCurrency, forexInputAmount, getUnitExchangeRate]
  );

  const displayBaseStr =
    forexActiveSide === 'base'
      ? forexInputStr
      : forexTargetStr.trim() === ''
      ? ''
      : formatForexNumericInput(forexInputAmount);

  const displayTargetStr =
    forexActiveSide === 'quote'
      ? forexTargetStr
      : forexInputStr.trim() === ''
      ? ''
      : formatForexNumericInput(getConvertedRate(forexTargetCurrency));

  const handleForexInputChange = (raw: string) => {
    setForexActiveSide('base');
    setForexInputStr(sanitizeForexDecimal(raw));
  };

  const handleForexTargetInputChange = (raw: string) => {
    setForexActiveSide('quote');
    setForexTargetStr(sanitizeForexDecimal(raw));
  };

  const handleApplyQuickForexAmount = (amt: number) => {
    setForexActiveSide('base');
    setForexInputStr(String(amt));
  };

  const handleSwapForexPair = () => {
    const nextBase = forexTargetCurrency;
    const nextTarget = forexBaseCurrency;
    const anchorStr = forexActiveSide === 'quote' ? forexTargetStr : forexInputStr;
    setForexBaseCurrency(nextBase);
    setForexTargetCurrency(nextTarget);
    setForexActiveSide('base');
    setForexInputStr(anchorStr);
    setForexPairHoverIdx(null);
    setIsForexChartInverted(false);
  };

  const handleCopyForexResult = () => {
    const outVal = displayTargetStr || '0.00';
    const copyText = `${outVal} ${forexTargetCurrency}`;
    const notifyCopied = () => {
      setForexCopied(true);
      showToast(`${forexPro.copiedLabel} ${outVal} ${forexTargetCurrency}`);
      window.setTimeout(() => setForexCopied(false), 1800);
    };
    const fallbackExecCopy = () => {
      try {
        const ta = document.createElement('textarea');
        ta.value = copyText;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(ta);
        if (ok) notifyCopied();
      } catch {}
    };
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(copyText).then(notifyCopied).catch(fallbackExecCopy);
    } else {
      fallbackExecCopy();
    }
  };

  const handleRefreshForex = async () => {
    setIsForexRefreshing(true);
    try {
      const snap = await fetchLiveForexRates(true);
      setForexSnapshot(snap);
      showToast(`${ui.toolLastUpdated} ${snap.updatedAt}`);
    } finally {
      setIsForexRefreshing(false);
    }
  };

  useEffect(() => {
    if (activeTab !== 'forex') return;
    let active = true;
    const seq = ++forexChartSeqRef.current;
    const spot = getUnitExchangeRate(forexBaseCurrency, forexTargetCurrency);
    setIsForexHistoryLoading(true);
    setForexPairHoverIdx(null);
    fetchForexPairSeries(forexBaseCurrency, forexTargetCurrency, forexPairTimeframe, spot)
      .then((res) => {
        if (active && seq === forexChartSeqRef.current) {
          setForexPairSeries(res);
        }
      })
      .finally(() => {
        if (active && seq === forexChartSeqRef.current) {
          setIsForexHistoryLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [activeTab, forexBaseCurrency, forexTargetCurrency, forexPairTimeframe, getUnitExchangeRate]);

  // Tool 5: 💳 记账管理 now powered by AccountingPanel (IndexedDB transactions/budgets + Bottom Sheet)

  // -------------------------------------------------------------
  // Tool 9: 🔢 日期计算 (顶端三标签分拆：日期间隔 · 日期推算 · 年龄换算)
  // -------------------------------------------------------------
  const [dateCalcSubTab, setDateCalcSubTab] = useState<'diff' | 'offset' | 'age'>('diff');

  // 模块 1: 日期间隔计算
  const [intervalStart, setIntervalStart] = useState(todayStr);
  const [intervalEnd, setIntervalEnd] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 100);
    return toDateString(d);
  });
  const [includeEndDay, setIncludeEndDay] = useState(true);

  // 模块 2: 日期偏移推算
  const [offsetBaseDate, setOffsetBaseDate] = useState(todayStr);
  const [offsetDays, setOffsetDays] = useState(30);
  const [offsetDaysInput, setOffsetDaysInput] = useState('30');
  const [offsetDirection, setOffsetDirection] = useState<'forward' | 'backward'>('forward');
  const [workdaysOnly, setWorkdaysOnly] = useState(false);

  // Interval calculation between 2 dates (DST-safe UTC day diff + boundary-aligned workdays)
  const intervalResult = useMemo(() => {
    try {
      const s = parseDate(intervalStart);
      const e = parseDate(intervalEnd);
      if (isNaN(s.getTime()) || isNaN(e.getTime())) return null;

      const sUtc = Date.UTC(s.getFullYear(), s.getMonth(), s.getDate());
      const eUtc = Date.UTC(e.getFullYear(), e.getMonth(), e.getDate());
      const rawDiff = eUtc - sUtc;
      const isReverse = rawDiff < 0;
      let diffDays = Math.abs(Math.round(rawDiff / 86400000));
      if (includeEndDay) diffDays += 1;

      // Workdays count aligned with includeEndDay boundary
      let workdays = 0;
      const cur = new Date(isReverse ? e : s);
      const endD = new Date(isReverse ? s : e);
      while (includeEndDay ? cur <= endD : cur < endD) {
        const day = cur.getDay();
        if (day !== 0 && day !== 6) {
          workdays++;
        }
        cur.setDate(cur.getDate() + 1);
      }

      const weeks = Math.floor(diffDays / 7);
      const remDays = diffDays % 7;

      return {
        diffDays,
        weeks,
        remDays,
        workdays,
        weekendDays: Math.max(0, diffDays - workdays),
        isReverse,
      };
    } catch {
      return null;
    }
  }, [intervalStart, intervalEnd, includeEndDay]);

  const offsetCalcResult = (() => {
    try {
      const d = parseDate(offsetBaseDate);
      if (isNaN(d.getTime())) return null;

      const step = offsetDirection === 'forward' ? 1 : -1;
      let remaining = Math.max(1, offsetDays);

      while (remaining > 0) {
        d.setDate(d.getDate() + step);
        if (workdaysOnly) {
          const day = d.getDay();
          if (day !== 0 && day !== 6) {
            remaining--;
          }
        } else {
          remaining--;
        }
      }

      const lunar = getLunarInfo(d);
      const weekDayStr = new Intl.DateTimeFormat(localeCode === 'fa-IR' ? 'fa-IR' : localeCode, {
        weekday: 'short',
      }).format(d);
      return {
        targetDateStr: toDateString(d),
        weekDayStr,
        lunarMonthDay: `${lunar.lunarMonthName}${lunar.lunarDayName}`,
        fullGanZhi: lunar.fullGanZhi,
        solarTerm: lunar.solarTerm,
        festival: lunar.lunarFestival || lunar.solarFestival,
        yi: lunar.yi.slice(0, 4).join(' · '),
        ji: lunar.ji.slice(0, 3).join(' · '),
      };
    } catch {
      return null;
    }
  })();

  // Sub B: 生辰与年龄精算
  const [birthDateInput, setBirthDateInput] = useState('1998-06-18');

  const ageCalcResult = (() => {
    try {
      const birth = parseDate(birthDateInput);
      const now = new Date();
      const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      if (isNaN(birth.getTime())) return null;

      const diffTime = today.getTime() - birth.getTime();
      const livingDays = Math.max(0, Math.floor(diffTime / 86400000));

      let zhouSui = today.getFullYear() - birth.getFullYear();
      const mDiff = today.getMonth() - birth.getMonth();
      if (mDiff < 0 || (mDiff === 0 && today.getDate() < birth.getDate())) {
        zhouSui--;
      }
      zhouSui = Math.max(0, zhouSui);

      const xuSui = birth > today ? 0 : today.getFullYear() - birth.getFullYear() + 1;

      let nextBday = new Date(today.getFullYear(), birth.getMonth(), birth.getDate());
      if (nextBday.getTime() < today.getTime()) {
        nextBday = new Date(today.getFullYear() + 1, birth.getMonth(), birth.getDate());
      }
      const daysToNextBday = Math.round((nextBday.getTime() - today.getTime()) / 86400000);

      // Western 12 Zodiac Sign
      const m = birth.getMonth() + 1;
      const d = birth.getDate();
      const signs: { names: Partial<Record<typeof settings.language, string>> & { en: string }; symbol: string; startM: number; startD: number; endM: number; endD: number }[] = [
        { symbol: '♒', startM: 1, startD: 20, endM: 2, endD: 18, names: { 'zh-CN': '水瓶座', 'zh-TW': '水瓶座', en: 'Aquarius', ja: 'みずがめ座', ko: '물병자리', fr: 'Verseau', fa: 'دلو', mn: 'Хумх', ru: 'Водолей', ug: 'سۇغۇلغان' } },
        { symbol: '♓', startM: 2, startD: 19, endM: 3, endD: 20, names: { 'zh-CN': '双鱼座', 'zh-TW': '雙魚座', en: 'Pisces', ja: 'うお座', ko: '물고기자리', fr: 'Poissons', fa: 'حوت', mn: 'Загас', ru: 'Рыбы', ug: 'بېلىق' } },
        { symbol: '♈', startM: 3, startD: 21, endM: 4, endD: 19, names: { 'zh-CN': '白羊座', 'zh-TW': '牡羊座', en: 'Aries', ja: 'おひつじ座', ko: '양자리', fr: 'Bélier', fa: 'حمل', mn: 'Хонь', ru: 'Овен', ug: 'قوزا' } },
        { symbol: '♉', startM: 4, startD: 20, endM: 5, endD: 20, names: { 'zh-CN': '金牛座', 'zh-TW': '金牛座', en: 'Taurus', ja: 'おうし座', ko: '황소자리', fr: 'Taureau', fa: 'ثور', mn: 'Үхэр', ru: 'Телец', ug: 'بۇقا' } },
        { symbol: '♊', startM: 5, startD: 21, endM: 6, endD: 21, names: { 'zh-CN': '双子座', 'zh-TW': '雙子座', en: 'Gemini', ja: 'ふたご座', ko: '쌍둥이자리', fr: 'Gémeaux', fa: 'جوزا', mn: 'Ихэр', ru: 'Близнецы', ug: 'قوشماق' } },
        { symbol: '♋', startM: 6, startD: 22, endM: 7, endD: 22, names: { 'zh-CN': '巨蟹座', 'zh-TW': '巨蟹座', en: 'Cancer', ja: 'かに座', ko: '게자리', fr: 'Cancer', fa: 'سرطان', mn: 'Мэлхий', ru: 'Рак', ug: 'قىسقۇچپاقا' } },
        { symbol: '♌', startM: 7, startD: 23, endM: 8, endD: 22, names: { 'zh-CN': '狮子座', 'zh-TW': '獅子座', en: 'Leo', ja: 'しし座', ko: '사자자리', fr: 'Lion', fa: 'اسد', mn: 'Арслан', ru: 'Лев', ug: 'شىر' } },
        { symbol: '♍', startM: 8, startD: 23, endM: 9, endD: 22, names: { 'zh-CN': '处女座', 'zh-TW': '處女座', en: 'Virgo', ja: 'おとめ座', ko: '처녀자리', fr: 'Vierge', fa: 'سنبله', mn: 'Охин', ru: 'Дева', ug: 'سۇمبۇلە' } },
        { symbol: '♎', startM: 9, startD: 23, endM: 10, endD: 23, names: { 'zh-CN': '天秤座', 'zh-TW': '天秤座', en: 'Libra', ja: 'てんびん座', ko: '천칭자리', fr: 'Balance', fa: 'میزان', mn: 'Жинлүүр', ru: 'Весы', ug: 'تارازا' } },
        { symbol: '♏', startM: 10, startD: 24, endM: 11, endD: 22, names: { 'zh-CN': '天蝎座', 'zh-TW': '天蠍座', en: 'Scorpio', ja: 'さそり座', ko: '전갈자리', fr: 'Scorpion', fa: 'عقرب', mn: 'Хилэнц', ru: 'Скорпион', ug: 'چايان' } },
        { symbol: '♐', startM: 11, startD: 23, endM: 12, endD: 21, names: { 'zh-CN': '射手座', 'zh-TW': '射手座', en: 'Sagittarius', ja: 'いて座', ko: '사수자리', fr: 'Sagittaire', fa: 'قوس', mn: 'Нум', ru: 'Стрелец', ug: 'ياي' } },
        { symbol: '♑', startM: 12, startD: 22, endM: 1, endD: 19, names: { 'zh-CN': '摩羯座', 'zh-TW': '摩羯座', en: 'Capricorn', ja: 'やぎ座', ko: '염소자리', fr: 'Capricorne', fa: 'جدی', mn: 'Матар', ru: 'Козерог', ug: 'ئوغلاق' } },
      ];
      const matched = signs.find((s) => {
        if (s.startM === m && d >= s.startD) return true;
        if (s.endM === m && d <= s.endD) return true;
        return false;
      }) || signs[2];
      const sign = {
        name: matched.names[settings.language] || matched.names.en,
        symbol: matched.symbol,
      };

      const lunar = getLunarInfo(birth);

      return {
        zhouSui,
        xuSui,
        livingDays,
        daysToNextBday: daysToNextBday < 0 ? 0 : daysToNextBday,
        sign,
        zodiac: lunar.zodiac,
        lunarBirth: `${lunar.lunarYear} ${lunar.lunarMonthName}${lunar.lunarDayName}`,
      };
    } catch {
      return null;
    }
  })();

  // Tool 10 (备忘录) now powered by AppleNotesWorkspace (auto-migrates tools_memos_v1)

  // 12 Tools ordered logically: Market & Finance Suite -> Commentary, Life Guide, Time, Notes & Utilities
  const allToolTiles = useMemo(
    () => [
      { id: 'stocks' as ToolSubTab, icon: '📈', label: ui.toolTabStocks, aura: 'from-rose-500/10 via-transparent to-transparent' },
      { id: 'macro' as ToolSubTab, icon: '📊', label: ui.toolTabMacro, aura: 'from-indigo-500/10 via-transparent to-transparent' },
      { id: 'forex' as ToolSubTab, icon: '💱', label: ui.toolTabForex, aura: 'from-amber-500/10 via-transparent to-transparent' },
      { id: 'rates' as ToolSubTab, icon: '💰', label: ui.toolTabRates, aura: 'from-emerald-500/10 via-transparent to-transparent' },
      { id: 'opinions' as ToolSubTab, icon: '📰', label: ui.toolTabOpinions, aura: 'from-stone-500/10 via-transparent to-transparent' },
      { id: 'life_guide' as ToolSubTab, icon: '🧭', label: ui.toolTabLifeGuide, aura: 'from-emerald-500/12 via-teal-500/5 to-transparent' },
      { id: 'accounting' as ToolSubTab, icon: '💳', label: ui.toolTabAccounting, aura: 'from-cyan-500/10 via-transparent to-transparent' },
      { id: 'countdowns' as ToolSubTab, icon: '⏱️', label: ui.toolTabCountdown, aura: 'from-violet-500/10 via-transparent to-transparent' },
      { id: 'calc' as ToolSubTab, icon: '🔢', label: ui.toolTabDateCalc, aura: 'from-sky-500/10 via-transparent to-transparent' },
      { id: 'notes' as ToolSubTab, icon: '📝', label: ui.toolTabMemos, aura: 'from-teal-500/10 via-transparent to-transparent' },
      { id: 'travel' as ToolSubTab, icon: '🚄', label: ui.toolTabTravel, aura: 'from-blue-500/10 via-transparent to-transparent' },
      { id: 'speedtest' as ToolSubTab, icon: '⚡', label: ui.toolTabSpeedtest, aura: 'from-orange-500/10 via-transparent to-transparent' },
    ],
    [ui]
  );

  const stocksSyncActive =
    (marketCategoryTab === 'energy'
      ? isEnergySyncing
      : marketCategoryTab === 'index' && marketRegionTab === 'wind'
      ? isPolymarketSyncing
      : isStockRefreshing) || isGlobalSyncing;

  const suppressToolCloseDataBack =
    activeTab === 'travel' ||
    activeTab === 'rates' ||
    activeTab === 'speedtest' ||
    activeTab === 'accounting' ||
    Boolean(selectedQuote) ||
    (activeTab === 'opinions' && isOpinionsMobileReaderOpen) ||
    (activeTab === 'stocks' &&
      ((marketCategoryTab === 'energy' && isEnergyOverlayOpen) ||
        (marketCategoryTab === 'metal' && isMetalDrawerOpen) ||
        (marketCategoryTab === 'index' && marketRegionTab === 'wind' && isPolymarketOverlayOpen)));

  const polymarketLangMode = resolvePolymarketLangMode(settings.language);
  const windTabLabel =
    polymarketLangMode === 'zh-TW' ? '風向' : polymarketLangMode === 'zh-CN' ? '风向' : 'Pulse';

  const toolCloseBtn = (
    <button
      type="button"
      data-back={suppressToolCloseDataBack ? undefined : 'true'}
      onClick={closeToolDetail}
      aria-label="关闭"
      title="关闭"
      className="w-9 h-9 rounded-xl bg-neutral-100/90 dark:bg-white/[0.08] hover:bg-neutral-200/80 dark:hover:bg-white/15 border border-neutral-200/70 dark:border-white/12 text-neutral-600 dark:text-neutral-300 hover:text-neutral-950 dark:hover:text-white flex items-center justify-center transition-all active:scale-95 cursor-pointer shrink-0"
    >
      <X className="w-4 h-4 stroke-[2.2]" />
    </button>
  );

  const isOpinionsDetail = viewMode === 'detail' && activeTab === 'opinions';

  return (
    <div
      dir={isRtl ? 'rtl' : 'ltr'}
      className={`flex-1 flex flex-col h-dvh pt-[max(0.9rem,calc(var(--safe-top,env(safe-area-inset-top))+0.45rem))] sm:pt-[max(1.25rem,calc(var(--safe-top,env(safe-area-inset-top))+0.65rem))] [@media(max-height:560px)]:pt-[max(0.45rem,var(--safe-top,env(safe-area-inset-top)))] overflow-hidden relative px-2 pb-1.5 sm:px-4 sm:pb-3 [@media(max-height:560px)]:px-2 [@media(max-height:560px)]:pb-1 mx-auto w-full gap-1.5 sm:gap-2 bg-[#F2F2F7] dark:bg-black ${
        isOpinionsDetail ? 'max-w-[1440px] select-text' : 'max-w-7xl select-none'
      }`}
    >
      {/* Toast Feedback */}
      {toastMessage && (
        <div className="fixed top-[max(1rem,var(--safe-top,env(safe-area-inset-top)))] left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-2xl bg-neutral-900/90 text-white dark:bg-white/90 dark:text-neutral-900 shadow-xl backdrop-blur-md text-xs font-bold animate-fade-in flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-amber-400" />
          <span>{toastMessage}</span>
        </div>
      )}

      {viewMode === 'hub' ? (
        /* Single-Viewport 12-Tile Frosted Glass Hub */
        <div className="flex-1 min-h-0 flex flex-col justify-center pb-[72px] sm:pb-[84px] [@media(max-height:560px)]:pb-[60px] overflow-y-auto">
          <div className="grid grid-cols-3 sm:grid-cols-4 [@media(max-height:560px)]:grid-cols-4 auto-rows-[minmax(88px,1fr)] sm:auto-rows-[minmax(108px,1fr)] [@media(max-height:560px)]:auto-rows-[minmax(68px,1fr)] gap-2 sm:gap-3.5 [@media(max-height:560px)]:gap-1.5 my-auto py-0.5">
            {allToolTiles.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => openToolDetail(tab.id)}
                style={sharedTransitionStyle(`hero-tool-${tab.id}`)}
                className="group relative h-full min-h-0 rounded-2xl sm:rounded-3xl bg-white/75 dark:bg-neutral-900/60 [.amoled-mode_&]:bg-neutral-950/90 backdrop-blur-2xl border border-white/85 dark:border-white/10 hover:border-blue-400/55 dark:hover:border-blue-400/45 shadow-[0_6px_20px_rgba(0,0,0,0.03)] hover:shadow-[0_12px_28px_rgba(37,99,235,0.1)] p-2 sm:p-5 [@media(max-height:560px)]:p-1.5 flex flex-col items-center justify-center gap-1.5 sm:gap-3 [@media(max-height:560px)]:gap-1 text-center transition-all duration-200 active:scale-[0.97] cursor-pointer overflow-hidden"
              >
                <span
                  aria-hidden="true"
                  className={`pointer-events-none absolute inset-0 bg-gradient-to-br ${tab.aura} opacity-0 group-hover:opacity-100 transition-opacity duration-200`}
                />
                <span className="relative text-[24px] sm:text-[36px] [@media(max-height:560px)]:text-[22px] leading-none select-none transition-transform duration-200 group-hover:scale-110">
                  {tab.icon}
                </span>
                <span className="relative text-[12px] sm:text-[15px] [@media(max-height:560px)]:text-[11px] font-bold text-neutral-900 dark:text-neutral-50 tracking-tight truncate max-w-full">
                  {tab.label}
                </span>
              </button>
            ))}
          </div>
        </div>
      ) : (
        /* Detail Mode: Integrated X Close Button inside Tool Card & System Back Support */
        <div
          key={activeTab}
          className={`flex-1 min-h-0 flex flex-col animate-tool-expand ${
            activeTab === 'macro'
              ? 'pb-[calc(86px+env(safe-area-inset-bottom))] sm:pb-[calc(98px+env(safe-area-inset-bottom))] [@media(max-height:600px)]:pb-0'
              : activeTab === 'travel'
              ? 'pb-[env(safe-area-inset-bottom)]'
              : 'pb-[calc(76px+env(safe-area-inset-bottom))] sm:pb-[calc(90px+env(safe-area-inset-bottom))] [@media(max-height:560px)]:pb-[calc(62px+env(safe-area-inset-bottom))]'
          }`}
        >
          <div
            style={sharedTransitionStyle(`hero-tool-${activeTab}`)}
            className={`min-h-0 overflow-hidden flex flex-col bg-white/85 dark:bg-white/[0.06] backdrop-blur-2xl border border-white/85 dark:border-white/12 shadow-xs ${
              isOpinionsDetail
                ? 'flex-1 justify-between rounded-3xl p-2.5 sm:p-4 lg:p-5'
                : activeTab === 'notes'
                ? 'flex-1 justify-between rounded-3xl p-0'
                : activeTab === 'macro'
                ? 'flex-1 justify-between lg:max-h-[min(860px,100%)] lg:my-auto rounded-2xl sm:rounded-3xl p-2 sm:p-3.5 lg:p-4 [@media(max-height:600px)]:p-1.5'
                : 'flex-1 justify-between rounded-3xl p-2.5 sm:p-4 lg:p-5 [@media(max-height:560px)]:p-2'
            }`}
          >
        {/* ================= TAB 1: 📈 股市能源 (3大独立分类卡片 + 点击展开Google财经交互图表) ================= */}
        {activeTab === 'stocks' && (
          <div className="h-full flex flex-col justify-between overflow-hidden gap-2.5">
            <div className="flex items-center justify-between gap-2 border-b border-neutral-200/70 dark:border-white/10 pb-2.5 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <h2 className="text-base font-black text-neutral-900 dark:text-neutral-100 flex items-center gap-2 truncate">
                  <Activity className="w-4 h-4 text-rose-500 shrink-0" />
                  <span className="truncate">{ui.toolTabStocks}</span>
                </h2>
                <button
                  type="button"
                  onClick={handleRefreshStockMarket}
                  disabled={stocksSyncActive}
                  title={ui.toolRefreshLive}
                  aria-label={ui.toolRefreshLive}
                  className="relative w-7 h-7 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 border border-rose-500/20 flex items-center justify-center active:scale-95 transition-all cursor-pointer shrink-0"
                >
                  {stocksSyncActive && (
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute -inset-1 rounded-2xl border border-rose-400/55 animate-sync-halo"
                    />
                  )}
                  <RefreshCw className={`w-3.5 h-3.5 ${stocksSyncActive ? 'animate-spin' : ''}`} />
                </button>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <span className="text-[11px] font-mono tabular-nums text-neutral-500 dark:text-neutral-400 font-semibold">
                  {ui.toolLastUpdated}{' '}
                  {marketCategoryTab === 'energy' && lastEnergyUpdateTime
                    ? lastEnergyUpdateTime
                    : marketCategoryTab === 'metal' && lastMetalUpdateTime
                    ? lastMetalUpdateTime
                    : marketCategoryTab === 'index' && marketRegionTab === 'wind' && lastPolymarketUpdateTime
                    ? lastPolymarketUpdateTime
                    : lastStockUpdateTime}
                </span>
                {toolCloseBtn}
              </div>
            </div>

            {/* 3-Segment Category Switcher (股市 | 能源 | 贵金属) */}
            <div className="grid grid-cols-3 gap-1 p-1 rounded-full bg-neutral-100/95 dark:bg-white/[0.08] border border-neutral-200/75 dark:border-white/10 w-full shrink-0">
              <button
                type="button"
                onClick={() => {
                  setMarketCategoryTab('index');
                  if (marketRegionTab === 'wind') setMarketRegionTab('cn');
                }}
                className={`flex items-center justify-center gap-1.5 py-2 px-2 sm:px-3 rounded-full text-xs sm:text-sm transition-all cursor-pointer min-w-0 ${
                  marketCategoryTab === 'index' && marketRegionTab !== 'wind'
                    ? 'bg-white dark:bg-neutral-800 text-neutral-950 dark:text-white font-bold shadow-sm'
                    : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 font-semibold'
                }`}
              >
                <Activity className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-rose-500 shrink-0" />
                <span className="truncate">{ui.toolStocksCategory}</span>
              </button>
              <button
                type="button"
                onClick={() => setMarketCategoryTab('energy')}
                className={`flex items-center justify-center gap-1.5 py-2 px-2 sm:px-3 rounded-full text-xs sm:text-sm transition-all cursor-pointer min-w-0 ${
                  marketCategoryTab === 'energy'
                    ? 'bg-white dark:bg-neutral-800 text-neutral-950 dark:text-white font-bold shadow-sm'
                    : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 font-semibold'
                }`}
              >
                <Leaf className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-sky-500 shrink-0" />
                <span className="truncate">{ui.toolEnergyCategory}</span>
              </button>
              <button
                type="button"
                onClick={() => setMarketCategoryTab('metal')}
                className={`flex items-center justify-center gap-1.5 py-2 px-2 sm:px-3 rounded-full text-xs sm:text-sm transition-all cursor-pointer min-w-0 ${
                  marketCategoryTab === 'metal'
                    ? 'bg-white dark:bg-neutral-800 text-neutral-950 dark:text-white font-bold shadow-sm'
                    : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 font-semibold'
                }`}
              >
                <Award className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-amber-500 shrink-0" />
                <span className="truncate">{ui.toolMetalsCategory}</span>
              </button>
            </div>

            {/* Regional Filter Row + Wind Macro Sentiment Tab for Stocks */}
            {marketCategoryTab === 'index' && (
              <div className="grid grid-cols-5 gap-1 p-1 rounded-full bg-neutral-100/95 dark:bg-white/[0.08] border border-neutral-200/75 dark:border-white/10 w-full shrink-0">
                {(
                  [
                    { id: 'cn', label: ui.marketRegionCn },
                    { id: 'us', label: ui.marketRegionUs },
                    { id: 'asia', label: ui.marketRegionAsia },
                    { id: 'eu', label: ui.marketRegionEu },
                    { id: 'wind', label: windTabLabel },
                  ] as { id: StockSubTab; label: string }[]
                ).map((reg) => {
                  const isActive = marketRegionTab === reg.id;
                  return (
                    <button
                      key={reg.id}
                      type="button"
                      onClick={() => setMarketRegionTab(reg.id)}
                      className={`px-1 sm:px-3 py-1.5 rounded-full text-xs sm:text-[13px] transition-all text-center truncate cursor-pointer border min-w-0 ${
                        isActive
                          ? 'bg-white dark:bg-neutral-800 border-neutral-300/70 dark:border-white/25 text-neutral-950 dark:text-white font-bold shadow-sm'
                          : 'bg-transparent border-transparent text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-200 hover:bg-white/60 dark:hover:bg-white/[0.06] font-medium'
                      }`}
                    >
                      {reg.label}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Clean Stacked Quote Cards / Wind Macro Pulse / Energy Pro Panel / Cross-Market Metal Arbitrage Terminal */}
            {marketCategoryTab === 'metal' ? (
              <div className="flex-1 min-h-0 overflow-y-auto py-0.5 pb-24 pe-0.5">
                <Suspense
                  fallback={
                    <div className="py-12 text-center text-xs text-neutral-400">
                      正在加载双锚金属套利终端...
                    </div>
                  }
                >
                  <MetalArbitrageTerminal
                    onDrawerOpenChange={setIsMetalDrawerOpen}
                    refreshTrigger={metalRefreshSeq}
                    onUpdatedTimeChange={setLastMetalUpdateTime}
                  />
                </Suspense>
              </div>
            ) : marketCategoryTab === 'energy' ? (
              <Suspense
                fallback={
                  <div className="flex-1 flex items-center justify-center text-xs text-neutral-400">
                    正在加载能源现货与期货行情...
                  </div>
                }
              >
                <EnergyMarketPanel
                  language={settings.language}
                  refreshTrigger={energyRefreshSeq}
                  onSyncMetaChange={handleEnergySyncMetaChange}
                  onOverlayVisibilityChange={setIsEnergyOverlayOpen}
                  onToast={showToast}
                />
              </Suspense>
            ) : marketRegionTab === 'wind' ? (
              <Suspense
                fallback={
                  <div className="flex-1 flex items-center justify-center text-xs text-neutral-400">
                    {polymarketLangMode === 'en'
                      ? 'Loading macro sentiment...'
                      : polymarketLangMode === 'zh-TW'
                      ? '正在載入宏觀風向...'
                      : '正在加载宏观风向...'}
                  </div>
                }
              >
                <PolymarketPulsePanel
                  language={settings.language}
                  refreshTrigger={polymarketRefreshSeq}
                  onSyncMetaChange={handlePolymarketSyncMetaChange}
                  onOverlayVisibilityChange={setIsPolymarketOverlayOpen}
                  onToast={showToast}
                />
              </Suspense>
            ) : (
            <div className="flex-1 min-h-0 overflow-y-auto space-y-2.5 py-0.5 pb-24 pe-0.5">
              {liveQuotes
                .filter(
                  (q) =>
                    q.category === 'index' &&
                    ((q.region || 'cn') === marketRegionTab || Boolean(q.regions?.includes(marketRegionTab)))
                )
                .map((item) => {
                const isUp = item.change >= 0;
                const trendTheme = getMarketTrendTheme(settings.language, isUp);
                const isUsdCommodity = item.category === 'energy' || item.category === 'metal';
                const dec = item.category === 'energy' && item.price < 20 ? 3 : 2;
                const prefix = isUsdCommodity ? '$' : '';
                const priceStr = `${prefix}${item.price.toLocaleString('en-US', {
                  minimumFractionDigits: dec,
                  maximumFractionDigits: dec,
                })}`;
                const highStr = `${prefix}${item.high.toLocaleString('en-US', {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}`;
                const lowStr = `${prefix}${item.low.toLocaleString('en-US', {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}`;
                const changeStr = `${isUp ? '+' : ''}${item.change.toFixed(dec)}`;
                const pctStr = `${isUp ? '▲ +' : '▼ '}${item.changePct.toFixed(2)}%`;
                const shortName = getQuoteShortName(item, settings.language);

                const gramUnitMap: Record<string, string> = {
                  'zh-CN': '克',
                  'zh-TW': '克',
                  ja: 'g',
                  ko: 'g',
                  ru: 'г',
                  mn: 'г',
                  fa: 'گرم',
                  ug: 'گ',
                  en: 'g',
                  fr: 'g',
                };
                const bblUnitMap: Record<string, string> = {
                  'zh-CN': '桶',
                  'zh-TW': '桶',
                  ja: 'バレル',
                  ko: '배럴',
                  ru: 'барр.',
                  mn: 'баррель',
                  fa: 'بشکه',
                  ug: 'تۇڭ',
                  en: 'bbl',
                  fr: 'bbl',
                };
                const tonUnitMap: Record<string, string> = {
                  'zh-CN': '吨',
                  'zh-TW': '噸',
                  ja: 'トン',
                  ko: '톤',
                  ru: 'т',
                  mn: 'тн',
                  fa: 'تن',
                  ug: 'توننا',
                  en: 't',
                  fr: 't',
                };
                const gramUnit = gramUnitMap[settings.language] || 'g';
                const tonUnit = tonUnitMap[settings.language] || 't';
                const mmbtuUnit =
                  settings.language === 'zh-TW'
                    ? '百萬英熱'
                    : settings.language === 'zh-CN'
                    ? '百万英热'
                    : 'MMBtu';
                const bblUnit = bblUnitMap[settings.language] || 'bbl';
                const isTonMetal = item.unit === '$/t';

                const rmbNote =
                  item.category === 'metal'
                    ? isTonMetal
                      ? `≈ ¥${Math.round(item.price * usdToCny).toLocaleString('en-US')}/${tonUnit}`
                      : `≈ ¥${((item.price * usdToCny) / TROY_OZ_GRAMS).toFixed(item.id === 'silver' ? 2 : 1)}/${gramUnit}`
                    : item.category === 'energy'
                    ? `≈ ¥${(item.price * usdToCny).toFixed(2)}/${item.id === 'natgas' ? mmbtuUnit : bblUnit}`
                    : null;

                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedQuote(item)}
                    className="w-full text-start px-3.5 sm:px-4 py-3 sm:py-3.5 rounded-2xl bg-white/95 dark:bg-white/[0.05] border border-neutral-200/75 dark:border-white/10 hover:border-blue-400/60 dark:hover:border-blue-400/50 hover:bg-white dark:hover:bg-white/[0.09] transition-all cursor-pointer group flex items-center justify-between gap-2.5 shadow-2xs"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                        <span className="font-bold text-sm sm:text-[15px] text-neutral-900 dark:text-neutral-50 leading-snug group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors truncate">
                          {shortName}
                        </span>
                        {rmbNote && (
                          <span className="text-[11px] font-mono tabular-nums font-semibold text-amber-600 dark:text-amber-400 shrink-0">
                            {rmbNote}
                          </span>
                        )}
                      </div>
                      <div className="space-y-0.5 text-[11px] font-mono tabular-nums font-medium text-neutral-500 dark:text-neutral-400 leading-snug">
                        <div className="whitespace-nowrap">
                          {ui.gfHigh} {highStr}
                        </div>
                        <div className="whitespace-nowrap">
                          {ui.gfLow} {lowStr}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 sm:gap-2.5 shrink-0 font-mono tabular-nums">
                      <div className="text-end">
                        <div className="text-[15px] sm:text-base font-extrabold tracking-tight text-neutral-950 dark:text-white leading-tight">
                          {priceStr}
                        </div>
                        <div className={`text-[11.5px] font-bold tracking-tight leading-tight mt-0.5 ${trendTheme.textClass}`}>
                          {changeStr}
                        </div>
                      </div>
                      <span
                        className={`min-w-[78px] sm:min-w-[84px] px-2 sm:px-2.5 text-center py-1.5 rounded-xl text-[11.5px] sm:text-xs font-extrabold tracking-tight ${trendTheme.badgeClass}`}
                      >
                        {pctStr}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
            )}
          </div>
        )}

        {/* ================= TAB 2: 📊 经济指标 (直接展示主要宏观经济指标第一屏) ================= */}
        {activeTab === 'macro' && (
          <Suspense fallback={null}>
            <MajorMacroMatrixModal
              open={true}
              embedded={true}
              language={settings.language}
              liveIndicators={macroIndicators}
              onRefreshMacro={() => refreshLiveMacro(true)}
              onClose={closeToolDetail}
            />
          </Suspense>
        )}

        {/* ================= TAB 3: 💰 存贷测算 (国有大行/招行核心账务精算重构版) ================= */}
        {activeTab === 'rates' && (
          <Suspense fallback={null}>
            <RatesPanel
              settings={settings}
              todayStr={todayStr}
              events={events}
              onUpdateEvent={onUpdateEvent}
              showToast={showToast}
              onClose={closeToolDetail}
              benchmarkRates={benchmarkRates}
              big4RatesSnapshot={big4RatesSnapshot}
              isRatesRefreshing={isRatesRefreshing}
              isGlobalSyncing={isGlobalSyncing}
              onRefreshRates={() => refreshBenchmarkRates(true)}
            />
          </Suspense>
        )}

        {/* ================= TAB 4: 💱 实时汇率 (Apple HIG 双精度双向换算 + iOS Inset Grouped 三栏汇差条 + Apple Stocks 趋势图) ================= */}
        {activeTab === 'forex' && (() => {
          const providerCode = forexSnapshot.providerCode || (forexSnapshot.isLive ? 'er_api' : 'cache');
          const providerDisplay = forexSnapshot.sourceName || forexPro.providers[providerCode];
          const unitRateDirect = forexDirectUnitRate;
          const unitRateInverse = getUnitExchangeRate(forexTargetCurrency, forexBaseCurrency);

          const rawPts = (forexPairSeries?.points || []).filter(
            (p) => p && typeof p.rate === 'number' && Number.isFinite(p.rate) && p.rate > 0
          );
          const pairPts = isForexChartInverted
            ? rawPts.map((p) => ({ ...p, rate: 1 / p.rate }))
            : rawPts;

          const activeFxPt =
            forexPairHoverIdx !== null && pairPts[forexPairHoverIdx]
              ? pairPts[forexPairHoverIdx]
              : pairPts[pairPts.length - 1] || null;
          const fxVals = pairPts.map((p) => p.rate);
          const chartSpotRef = isForexChartInverted ? unitRateInverse : unitRateDirect;
          const fxMin = fxVals.length > 0 ? Math.min(...fxVals) : chartSpotRef;
          const fxMax = fxVals.length > 0 ? Math.max(...fxVals) : chartSpotRef;
          const fxRawDiff = fxMax - fxMin;
          const isFxFlat = !Number.isFinite(fxRawDiff) || fxRawDiff <= 1e-8;
          const fxPlotMin = isFxFlat ? fxMin - 1 : fxMin - fxRawDiff * 0.14;
          const fxPlotMax = isFxFlat ? fxMax + 1 : fxMax + fxRawDiff * 0.14;
          const fxPlotSpan = Math.max(fxPlotMax - fxPlotMin, 1e-8);

          const effectiveChangePct =
            pairPts.length >= 2 && pairPts[0].rate > 0
              ? Number(
                  (((pairPts[pairPts.length - 1].rate - pairPts[0].rate) / pairPts[0].rate) * 100).toFixed(2)
                )
              : 0;
          const daily24hPct =
            pairPts.length >= 2 && pairPts[pairPts.length - 2].rate > 0
              ? ((pairPts[pairPts.length - 1].rate - pairPts[pairPts.length - 2].rate) /
                  pairPts[pairPts.length - 2].rate) *
                100
              : 0;
          const amplitudePct =
            fxMin > 0 && fxMax >= fxMin ? ((fxMax - fxMin) / fxMin) * 100 : 0;

          const FX_W = 480;
          const FX_H = 92;
          const FX_PX = 8;
          const FX_PY = 10;
          const mapFxX = (idx: number) =>
            pairPts.length <= 1 ? FX_PX : FX_PX + (idx / (pairPts.length - 1)) * (FX_W - FX_PX * 2);
          const mapFxY = (r: number) =>
            isFxFlat
              ? FX_H / 2
              : FX_PY + ((fxPlotMax - r) / fxPlotSpan) * (FX_H - FX_PY * 2);
          const fxPolyline = pairPts
            .map((p, idx) => `${mapFxX(idx).toFixed(1)},${mapFxY(p.rate).toFixed(1)}`)
            .join(' ');
          const fxAreaPath =
            pairPts.length >= 2
              ? `M ${mapFxX(0).toFixed(1)} ${(FX_H - FX_PY).toFixed(1)} ${pairPts
                  .map((p, idx) => `L ${mapFxX(idx).toFixed(1)} ${mapFxY(p.rate).toFixed(1)}`)
                  .join(' ')} L ${mapFxX(pairPts.length - 1).toFixed(1)} ${(FX_H - FX_PY).toFixed(1)} Z`
              : '';
          const fxUp = effectiveChangePct >= 0;
          const fxTheme = getMarketTrendTheme(settings.language, fxUp);

          const nySession = getNewYorkFxMarketStatus();
          const isOfflineSnapshot = Boolean(forexSnapshot.deskMeta?.isOfflineSnapshot || !forexSnapshot.isLive);
          const deskInfo = computeCanonicalPairDeskInfo(
            forexBaseCurrency,
            forexTargetCurrency,
            forexSnapshot.rates,
            forexSnapshot.deskMeta
          );

          const rangePctRaw = isFxFlat
            ? 50
            : Math.max(0, Math.min(100, ((chartSpotRef - fxMin) / fxRawDiff) * 100));
          const rangePct = Math.round(rangePctRaw);

          const hoverPt =
            forexPairHoverIdx !== null && pairPts[forexPairHoverIdx]
              ? pairPts[forexPairHoverIdx]
              : null;
          const hoverBaseRate = pairPts.length > 0 ? pairPts[0].rate : 0;
          const hoverDeltaPct =
            hoverPt && hoverBaseRate > 0 ? ((hoverPt.rate - hoverBaseRate) / hoverBaseRate) * 100 : 0;
          const hoverLeftPct =
            forexPairHoverIdx !== null && pairPts.length > 1
              ? (forexPairHoverIdx / (pairPts.length - 1)) * 100
              : 50;

          const updateHoverFromClientX = (clientX: number) => {
            if (!forexSvgRef.current || pairPts.length < 2) return;
            const rect = forexSvgRef.current.getBoundingClientRect();
            if (!rect.width || rect.width <= 0) return;
            const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
            const clampedIdx = Math.max(
              0,
              Math.min(pairPts.length - 1, Math.round(ratio * (pairPts.length - 1)))
            );
            setForexPairHoverIdx(clampedIdx);
          };

          const releaseChartPointer = (el: SVGSVGElement, pointerId: number) => {
            try {
              if (el.hasPointerCapture?.(pointerId)) {
                el.releasePointerCapture?.(pointerId);
              }
            } catch {}
            setForexPairHoverIdx(null);
          };

          const chartPairLabel = isForexChartInverted
            ? `${forexTargetCurrency}/${forexBaseCurrency}`
            : `${forexBaseCurrency}/${forexTargetCurrency}`;

          const cnySpreadBadgeColor =
            deskInfo.usdCnyDirection === 'premium'
              ? 'text-emerald-600 dark:text-emerald-400'
              : deskInfo.usdCnyDirection === 'discount'
              ? 'text-amber-600 dark:text-amber-400'
              : 'text-neutral-500 dark:text-neutral-400';

          const cnySpreadDirectionText =
            deskInfo.usdCnyDirection === 'premium'
              ? forexPro.cnhPremiumLabel
              : deskInfo.usdCnyDirection === 'discount'
              ? forexPro.cnhDiscountLabel
              : deskInfo.usdCnyDirection === 'parity'
              ? forexPro.cnhParityLabel
              : '--';

          return (
            <div className="max-w-6xl mx-auto w-full h-full flex flex-col justify-between overflow-hidden gap-1.5">
              {/* Header Bar */}
              <div className="flex items-center justify-between gap-2 border-b border-neutral-200/70 dark:border-white/10 pb-1.5 shrink-0">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2 min-w-0">
                    <h2 className="text-sm sm:text-base font-black text-neutral-900 dark:text-neutral-100 flex items-center gap-1.5 truncate">
                      <ArrowRightLeft className="w-4 h-4 text-indigo-500 shrink-0" />
                      <span className="truncate">{ui.toolTabForex}</span>
                    </h2>
                    <button
                      type="button"
                      onClick={handleRefreshForex}
                      disabled={isForexRefreshing}
                      title={ui.toolRefreshLive}
                      aria-label={ui.toolRefreshLive}
                      className="relative w-7 h-7 rounded-xl bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20 flex items-center justify-center active:scale-95 transition-all cursor-pointer shrink-0"
                    >
                      {isForexRefreshing && (
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute -inset-1 rounded-2xl border border-indigo-400/55 animate-sync-halo"
                        />
                      )}
                      <RefreshCw className={`w-3.5 h-3.5 ${isForexRefreshing ? 'animate-spin' : ''}`} />
                    </button>
                    <span
                      className={`hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border truncate max-w-[230px] ${
                        forexSnapshot.isLive
                          ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25'
                          : 'bg-neutral-500/10 text-neutral-600 dark:text-neutral-300 border-neutral-500/20'
                      }`}
                      title={`${forexPro.sourcePrefix}: ${providerDisplay}`}
                    >
                      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${forexSnapshot.isLive ? 'bg-emerald-500' : 'bg-amber-500'}`} />
                      <span className="truncate">{forexPro.sourcePrefix}：{providerDisplay}</span>
                    </span>
                  </div>
                  <div className="text-[10px] font-mono tabular-nums text-neutral-500 dark:text-neutral-400 flex flex-wrap items-center gap-x-2 gap-y-0.5 ps-5.5">
                    <span>
                      {forexPro.quoteDateLabel}：{forexSnapshot.rateDate || toDateString(new Date())}
                      {forexSnapshot.updatedAt ? ` · ${forexSnapshot.updatedAt}` : ''}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 font-sans font-semibold ${
                        nySession.isOpen
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-neutral-500 dark:text-neutral-400'
                      }`}
                    >
                      {nySession.isOpen && (
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" aria-hidden="true" />
                      )}
                      <span>{nySession.isOpen ? forexPro.marketOpen : forexPro.marketClosed}</span>
                    </span>
                    {isOfflineSnapshot && (
                      <span className="px-1.5 py-0 rounded bg-amber-500/12 text-amber-700 dark:text-amber-300 border border-amber-500/25 font-sans text-[9.5px] font-semibold">
                        {forexPro.offlineBadge}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {toolCloseBtn}
                </div>
              </div>

              {/* Responsive 2-Column Trading Desk Split (>=768px & Landscape Short Viewports) */}
              <div className="flex-1 min-h-0 flex flex-col md:grid md:grid-cols-12 [@media(max-height:560px)]:grid [@media(max-height:560px)]:grid-cols-12 gap-2.5 py-0.5 overflow-y-auto md:overflow-hidden [@media(max-height:560px)]:overflow-hidden pb-24 md:pb-1 [@media(max-height:560px)]:pb-1">
                {/* Left Column: Bidirectional Converter + iOS Inset Grouped Strip + Trend Chart */}
                <div className="md:col-span-6 [@media(max-height:560px)]:col-span-6 flex flex-col gap-2 min-h-0 md:overflow-y-auto [@media(max-height:560px)]:overflow-y-auto md:pb-24 [@media(max-height:560px)]:pb-24">
                  {/* Bidirectional Dual-Currency Converter Card */}
                  <div className="rounded-2xl bg-gradient-to-br from-indigo-500/[0.09] via-blue-500/[0.06] to-sky-500/[0.09] dark:from-indigo-500/15 dark:via-blue-500/10 dark:to-sky-500/15 border border-indigo-500/20 dark:border-indigo-400/25 p-2.5 space-y-2 shadow-2xs shrink-0">
                    <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-1 sm:gap-1.5">
                      {/* From Side (Clean Decimal Input without Inner Crowded Icons) */}
                      <div
                        className={`rounded-xl bg-white/95 dark:bg-neutral-900/90 border px-2.5 py-2 space-y-1 shadow-2xs transition-all min-w-0 ${
                          forexActiveSide === 'base'
                            ? 'border-indigo-500/60 ring-1 ring-indigo-500/15'
                            : 'border-neutral-200/80 dark:border-white/10'
                        } focus-within:border-indigo-500 focus-within:ring-2 focus-within:ring-indigo-500/20`}
                      >
                        <div className="flex items-center gap-1 min-w-0">
                          <span className="text-sm leading-none shrink-0" aria-hidden="true">
                            {currencyMatrix[forexBaseCurrency]?.flag}
                          </span>
                          <select
                            value={forexBaseCurrency}
                            onChange={(e) => {
                              const next = e.target.value;
                              if (next === forexTargetCurrency) setForexTargetCurrency(forexBaseCurrency);
                              setForexBaseCurrency(next);
                              setForexPairHoverIdx(null);
                              setIsForexChartInverted(false);
                            }}
                            aria-label={forexPro.fromLabel}
                            className="w-full min-w-0 bg-transparent text-[11px] sm:text-[11.5px] font-bold text-neutral-900 dark:text-neutral-100 focus:outline-none cursor-pointer truncate"
                          >
                            {Object.keys(currencyMatrix).map((code) => (
                              <option key={code} value={code}>
                                {code} · {settings.language === 'zh-TW' ? currencyMatrix[code].nameTw : isChinese ? currencyMatrix[code].name : currencyMatrix[code].nameEn}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-xs font-black font-mono text-indigo-600 dark:text-indigo-400 shrink-0">
                            {currencyMatrix[forexBaseCurrency]?.symbol}
                          </span>
                          <input
                            type="text"
                            inputMode="decimal"
                            value={displayBaseStr}
                            onFocus={() => {
                              if (forexActiveSide !== 'base') {
                                setForexInputStr(displayBaseStr);
                                setForexActiveSide('base');
                              }
                            }}
                            onChange={(e) => handleForexInputChange(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') e.currentTarget.blur();
                            }}
                            placeholder="100"
                            className="flex-1 bg-transparent text-end font-black font-mono tabular-nums text-base sm:text-lg text-neutral-950 dark:text-white focus:outline-none min-w-0"
                          />
                        </div>
                      </div>

                      {/* Center Swap Button */}
                      <div className="flex items-center justify-center shrink-0">
                        <button
                          type="button"
                          onClick={handleSwapForexPair}
                          title={forexPro.swapLabel}
                          aria-label={forexPro.swapLabel}
                          className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-white/95 dark:bg-neutral-800 border border-indigo-200 dark:border-indigo-500/35 hover:bg-indigo-600 hover:text-white hover:border-indigo-600 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shadow-xs active:scale-95 transition-all cursor-pointer shrink-0"
                        >
                          <ArrowRightLeft className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {/* To Side (Copy Micro-Button Cleanly Beside Header Currency Label) */}
                      <div
                        className={`rounded-xl bg-white/95 dark:bg-neutral-900/90 border px-2.5 py-2 space-y-1 shadow-2xs transition-all min-w-0 ${
                          forexActiveSide === 'quote'
                            ? 'border-indigo-500/60 ring-1 ring-indigo-500/15'
                            : 'border-indigo-200/80 dark:border-indigo-500/30'
                        } focus-within:border-indigo-500 focus-within:ring-2 focus-within:ring-indigo-500/20`}
                      >
                        <div className="flex items-center justify-between gap-1 min-w-0">
                          <div className="flex items-center gap-1 min-w-0 flex-1">
                            <span className="text-sm leading-none shrink-0" aria-hidden="true">
                              {currencyMatrix[forexTargetCurrency]?.flag}
                            </span>
                            <select
                              value={forexTargetCurrency}
                              onChange={(e) => {
                                const next = e.target.value;
                                if (next === forexBaseCurrency) setForexBaseCurrency(forexTargetCurrency);
                                setForexTargetCurrency(next);
                                setForexPairHoverIdx(null);
                                setIsForexChartInverted(false);
                              }}
                              aria-label={forexPro.toLabel}
                              className="w-full min-w-0 bg-transparent text-[11px] sm:text-[11.5px] font-bold text-neutral-900 dark:text-neutral-100 focus:outline-none cursor-pointer truncate"
                            >
                              {Object.keys(currencyMatrix).map((code) => (
                                <option key={code} value={code}>
                                  {code} · {settings.language === 'zh-TW' ? currencyMatrix[code].nameTw : isChinese ? currencyMatrix[code].name : currencyMatrix[code].nameEn}
                                </option>
                              ))}
                            </select>
                          </div>
                          <button
                            type="button"
                            onClick={handleCopyForexResult}
                            title={forexPro.copyLabel}
                            aria-label={forexPro.copyLabel}
                            className="w-5 h-5 rounded-md bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 flex items-center justify-center cursor-pointer shrink-0 active:scale-95 transition-all"
                          >
                            {forexCopied ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                          </button>
                        </div>

                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-xs font-black font-mono text-emerald-600 dark:text-emerald-400 shrink-0">
                            {currencyMatrix[forexTargetCurrency]?.symbol}
                          </span>
                          <input
                            type="text"
                            inputMode="decimal"
                            value={displayTargetStr}
                            onFocus={() => {
                              if (forexActiveSide !== 'quote') {
                                setForexTargetStr(displayTargetStr);
                                setForexActiveSide('quote');
                              }
                            }}
                            onChange={(e) => handleForexTargetInputChange(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') e.currentTarget.blur();
                            }}
                            placeholder="0.00"
                            className="flex-1 bg-transparent text-end font-black font-mono tabular-nums text-base sm:text-lg text-neutral-950 dark:text-white focus:outline-none min-w-0"
                          />
                        </div>
                      </div>
                    </div>

                    {/* One-Handed Quick Amount Row + Adaptive Precision Quote */}
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <div className="flex items-center gap-1">
                        {[100, 1000, 5000, 10000].map((amt) => {
                          const activeMatch =
                            forexActiveSide === 'base' && displayBaseStr === String(amt);
                          return (
                            <button
                              key={amt}
                              type="button"
                              onClick={() => handleApplyQuickForexAmount(amt)}
                              className={`px-2 py-0.5 rounded-lg text-[10.5px] font-mono tabular-nums font-bold border transition-colors cursor-pointer ${
                                activeMatch
                                  ? 'bg-indigo-600 text-white border-indigo-600 shadow-2xs'
                                  : 'bg-white/80 dark:bg-neutral-900/70 text-neutral-700 dark:text-neutral-300 border-neutral-200/80 dark:border-white/10 hover:border-indigo-400/60'
                              }`}
                            >
                              {amt.toLocaleString('en-US')}
                            </button>
                          );
                        })}
                      </div>

                      <div className="text-[10.5px] font-mono tabular-nums font-semibold text-indigo-700 dark:text-indigo-300 text-end">
                        <span className="font-black text-neutral-900 dark:text-white me-1.5">
                          {deskInfo.pairLabel} {formatAdaptiveFx(deskInfo.spotRate)}
                        </span>
                        <span className="opacity-85 hidden sm:inline">
                          · 1 {forexBaseCurrency} = {formatAdaptiveFx(unitRateDirect)} {forexTargetCurrency} · 1 {forexTargetCurrency} = {formatAdaptiveFx(unitRateInverse)} {forexBaseCurrency}
                        </span>
                      </div>
                    </div>

                    {/* iOS Inset Grouped 3-Equal-Column Spread / Cross Reference Strip */}
                    <div className="rounded-xl bg-white/88 dark:bg-neutral-900/78 border border-neutral-200/75 dark:border-white/10 grid grid-cols-3 divide-x divide-neutral-200/80 dark:divide-white/10 overflow-hidden">
                      {deskInfo.involvesCny ? (
                        <>
                          <div className="px-2 py-1.5 min-w-0">
                            <div className="text-[9.5px] font-semibold text-neutral-500 dark:text-neutral-400 truncate">
                              {forexPro.cnhLabel}
                            </div>
                            <div className="text-xs sm:text-[13px] font-mono tabular-nums font-bold text-neutral-950 dark:text-white truncate">
                              {deskInfo.usdCnhOffshore > 0 ? deskInfo.usdCnhOffshore.toFixed(4) : '--'}
                            </div>
                            <div className="text-[9px] font-mono tabular-nums text-neutral-400 dark:text-neutral-500 truncate">
                              USD/CNH
                            </div>
                          </div>

                          <div className="px-2 py-1.5 min-w-0">
                            <div className="text-[9.5px] font-semibold text-neutral-500 dark:text-neutral-400 truncate">
                              {forexPro.cnyLabel}
                            </div>
                            <div className="text-xs sm:text-[13px] font-mono tabular-nums font-bold text-neutral-950 dark:text-white truncate">
                              {deskInfo.usdCnyOnshore > 0 ? deskInfo.usdCnyOnshore.toFixed(4) : '--'}
                            </div>
                            <div className="text-[9px] font-mono tabular-nums text-neutral-400 dark:text-neutral-500 truncate">
                              {deskInfo.usdCnyCfets && deskInfo.usdCnyCfets > 0
                                ? `${forexPro.cfetsSubPrefix}${deskInfo.usdCnyCfets.toFixed(4)}`
                                : forexPro.cnySpotSubLabel}
                            </div>
                          </div>

                          <div className="px-2 py-1.5 min-w-0">
                            <div className="text-[9.5px] font-semibold text-neutral-500 dark:text-neutral-400 truncate">
                              {forexPro.spreadLabel}
                            </div>
                            <div className="text-xs sm:text-[13px] font-mono tabular-nums font-bold text-neutral-950 dark:text-white truncate">
                              {deskInfo.usdCnyPips !== null ? `${deskInfo.usdCnyPips} pips` : '--'}
                            </div>
                            <div className={`text-[9px] font-semibold truncate ${cnySpreadBadgeColor}`}>
                              {cnySpreadDirectionText}
                            </div>
                          </div>
                        </>
                      ) : (
                        <>
                          <div className="px-2 py-1.5 min-w-0">
                            <div className="text-[9.5px] font-semibold text-neutral-500 dark:text-neutral-400 truncate">
                              {forexPro.crossRateLabel}
                            </div>
                            <div className="text-xs sm:text-[13px] font-mono tabular-nums font-bold text-neutral-950 dark:text-white truncate">
                              {formatAdaptiveFx(chartSpotRef)}
                            </div>
                            <div className="text-[9px] font-mono tabular-nums text-neutral-400 dark:text-neutral-500 truncate">
                              {chartPairLabel}
                            </div>
                          </div>

                          <div className="px-2 py-1.5 min-w-0">
                            <div className="text-[9.5px] font-semibold text-neutral-500 dark:text-neutral-400 truncate">
                              {forexPro.dailyChangeLabel}
                            </div>
                            <div
                              className={`text-xs sm:text-[13px] font-mono tabular-nums font-bold truncate ${
                                pairPts.length >= 2
                                  ? daily24hPct >= 0
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-rose-600 dark:text-rose-400'
                                  : 'text-neutral-500 dark:text-neutral-400'
                              }`}
                            >
                              {pairPts.length >= 2
                                ? `${daily24hPct >= 0 ? '+' : ''}${daily24hPct.toFixed(2)}%`
                                : '--'}
                            </div>
                            <div className="text-[9px] text-neutral-400 dark:text-neutral-500 truncate">
                              {forexPro.dailyMoveSubLabel}
                            </div>
                          </div>

                          <div className="px-2 py-1.5 min-w-0">
                            <div className="text-[9.5px] font-semibold text-neutral-500 dark:text-neutral-400 truncate">
                              {forexPro.amplitudeLabel}
                            </div>
                            <div className="text-xs sm:text-[13px] font-mono tabular-nums font-bold text-neutral-950 dark:text-white truncate">
                              {amplitudePct.toFixed(2)}%
                            </div>
                            <div className="text-[9px] text-neutral-400 dark:text-neutral-500 truncate">
                              {forexPro.tfLabels[forexPairTimeframe]}{forexPro.amplitudeSubSuffix}
                            </div>
                          </div>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Interactive Apple Stocks-Grade Pair Trend + Touch Scrub + Range Watermark Bar */}
                  <div className="rounded-2xl bg-neutral-50/90 dark:bg-neutral-800/65 [.amoled-mode_&]:bg-neutral-950 border border-neutral-200/75 dark:border-white/10 p-2.5 flex flex-col justify-between gap-2 shrink-0">
                    <div className="flex flex-wrap items-center justify-between gap-1.5 shrink-0">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <TrendingUp className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                        <span className="text-xs font-extrabold text-neutral-900 dark:text-neutral-100 truncate">
                          {chartPairLabel} {forexPro.trendTitle}
                        </span>
                        {forexPairSeries && (
                          <span className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono tabular-nums font-bold ${fxTheme.badgeClass}`}>
                            {effectiveChangePct > 0 ? '+' : ''}
                            {effectiveChangePct.toFixed(2)}%
                          </span>
                        )}
                        {forexPairSeries?.isOfflineFallback && (
                          <span className="px-1.5 py-0.5 rounded-md text-[9.5px] font-semibold bg-amber-500/12 text-amber-700 dark:text-amber-300 border border-amber-500/25 shrink-0">
                            {forexPro.offlineRefLabel}
                          </span>
                        )}
                        {activeFxPt && (
                          <span className="text-[10px] font-mono tabular-nums text-neutral-500 dark:text-neutral-400 truncate">
                            {activeFxPt.date} · {formatAdaptiveFx(activeFxPt.rate)}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <div className="grid grid-cols-4 gap-0.5 p-0.5 rounded-full bg-neutral-200/75 dark:bg-white/[0.08] border border-neutral-200/70 dark:border-white/10">
                          {(['7D', '1M', '3M', '1Y'] as ForexPairTimeframe[]).map((tf) => (
                            <button
                              key={tf}
                              type="button"
                              onClick={() => setForexPairTimeframe(tf)}
                              className={`px-2 py-0.5 rounded-full text-[10px] font-semibold cursor-pointer transition-colors ${
                                forexPairTimeframe === tf
                                  ? 'bg-white dark:bg-neutral-800 text-neutral-950 dark:text-white font-bold shadow-2xs'
                                  : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white'
                              }`}
                            >
                              {forexPro.tfLabels[tf]}
                            </button>
                          ))}
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setIsForexChartInverted((prev) => !prev);
                            setForexPairHoverIdx(null);
                          }}
                          aria-pressed={isForexChartInverted}
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold border transition-colors cursor-pointer whitespace-nowrap ${
                            isForexChartInverted
                              ? 'bg-indigo-600 text-white border-indigo-600 shadow-2xs'
                              : 'bg-white/80 dark:bg-neutral-800/80 text-neutral-600 dark:text-neutral-300 border-neutral-200/80 dark:border-white/10 hover:border-indigo-400/60'
                          }`}
                        >
                          ⇄ {forexPro.invertLabel}
                        </button>
                      </div>
                    </div>

                    <div className="relative w-full flex items-center min-h-[96px] touch-pan-y">
                      {hoverPt && (
                        <div
                          className="pointer-events-none absolute top-0 z-10 px-2 py-1 rounded-lg bg-neutral-900/92 dark:bg-neutral-950/95 text-white border border-white/15 shadow-lg text-[10px] font-mono tabular-nums whitespace-nowrap"
                          style={{
                            left: `${Math.max(18, Math.min(82, hoverLeftPct))}%`,
                            transform: 'translateX(-50%)',
                          }}
                        >
                          <span>{hoverPt.date}</span>
                          <span className="mx-1.5 font-bold">{formatAdaptiveFx(hoverPt.rate)}</span>
                          <span className={hoverDeltaPct >= 0 ? 'text-emerald-300' : 'text-rose-300'}>
                            {hoverDeltaPct >= 0 ? '+' : ''}
                            {hoverDeltaPct.toFixed(2)}%
                          </span>
                        </div>
                      )}

                      {isForexHistoryLoading && pairPts.length === 0 ? (
                        <div className="h-24 w-full flex items-center justify-center text-xs text-neutral-400 gap-1.5">
                          <RefreshCw className="w-3.5 h-3.5 animate-spin text-indigo-500" />
                          <span>{ui.gfSyncing}</span>
                        </div>
                      ) : pairPts.length < 2 ? (
                        <div className="h-24 w-full flex flex-col items-center justify-center text-[11px] font-mono tabular-nums text-neutral-400 gap-1">
                          <div className="w-full h-px bg-neutral-300/70 dark:bg-white/15" />
                          <span>{formatAdaptiveFx(chartSpotRef)}</span>
                        </div>
                      ) : (
                        <svg
                          ref={forexSvgRef}
                          viewBox={`0 0 ${FX_W} ${FX_H}`}
                          className="w-full h-24 sm:h-28 overflow-visible touch-pan-y cursor-crosshair select-none"
                          onPointerDown={(e) => {
                            e.currentTarget.setPointerCapture?.(e.pointerId);
                            updateHoverFromClientX(e.clientX);
                          }}
                          onPointerMove={(e) => updateHoverFromClientX(e.clientX)}
                          onPointerUp={(e) => releaseChartPointer(e.currentTarget, e.pointerId)}
                          onPointerCancel={(e) => releaseChartPointer(e.currentTarget, e.pointerId)}
                          onLostPointerCapture={() => setForexPairHoverIdx(null)}
                          onMouseLeave={() => setForexPairHoverIdx(null)}
                        >
                          <defs>
                            <linearGradient id="forexTrendFill" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor={fxTheme.strokeHex} stopOpacity="0.22" />
                              <stop offset="100%" stopColor={fxTheme.strokeHex} stopOpacity="0" />
                            </linearGradient>
                          </defs>
                          <path d={fxAreaPath} fill="url(#forexTrendFill)" />
                          <polyline
                            fill="none"
                            stroke={fxTheme.strokeHex}
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            points={fxPolyline}
                          />
                          {forexPairHoverIdx !== null && pairPts[forexPairHoverIdx] && (
                            <g>
                              <line
                                x1={mapFxX(forexPairHoverIdx)}
                                x2={mapFxX(forexPairHoverIdx)}
                                y1={FX_PY}
                                y2={FX_H - FX_PY}
                                stroke="currentColor"
                                className="text-neutral-400/80"
                                strokeDasharray="2 3"
                              />
                              <circle
                                cx={mapFxX(forexPairHoverIdx)}
                                cy={mapFxY(pairPts[forexPairHoverIdx].rate)}
                                r="4"
                                fill={fxTheme.strokeHex}
                                stroke="#ffffff"
                                strokeWidth="1.5"
                              />
                            </g>
                          )}
                        </svg>
                      )}
                    </div>

                    {/* Range Watermark Progress Bar */}
                    {forexPairSeries && (
                      <div className="space-y-1.5 shrink-0">
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-[10px] font-mono tabular-nums text-neutral-500 dark:text-neutral-400">
                            <span>
                              {forexPro.lowLabel} {formatAdaptiveFx(fxMin)}
                            </span>
                            <span className="font-sans font-semibold text-indigo-600 dark:text-indigo-400">
                              {forexPro.percentilePrefix}
                              <span className="font-mono tabular-nums">{rangePct}</span>
                              {forexPro.percentileSuffix}
                            </span>
                            <span>
                              {forexPro.highLabel} {formatAdaptiveFx(fxMax)}
                            </span>
                          </div>
                          <div className="relative h-1.5 rounded-full bg-neutral-200/80 dark:bg-white/10 overflow-visible">
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-indigo-400 to-indigo-600"
                              style={{ width: `${rangePctRaw}%` }}
                            />
                            <div
                              className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2.5 h-2.5 rounded-full bg-white dark:bg-neutral-900 border-2 border-indigo-600 shadow-2xs"
                              style={{ left: `${rangePctRaw}%` }}
                            />
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-2 text-[10px] text-neutral-400 dark:text-neutral-500">
                          <span className="font-mono tabular-nums whitespace-nowrap shrink-0">
                            {pairPts[0]?.timeLabel || ''}
                          </span>
                          <span className="truncate px-1 text-center">
                            {forexPro.chartSourceLabel}：{forexPairSeries.sourceName}
                          </span>
                          <span className="font-mono tabular-nums whitespace-nowrap shrink-0">
                            {pairPts[pairPts.length - 1]?.timeLabel || ''}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Right Column: Clean 2-Column Multi-Currency Grid (Tap-to-Target + Anti-Self-Exchange Swap) + Attribution */}
                <div className="md:col-span-6 [@media(max-height:560px)]:col-span-6 flex flex-col gap-2 min-h-0 md:overflow-y-auto [@media(max-height:560px)]:overflow-y-auto md:pb-24 [@media(max-height:560px)]:pb-24">
                  <div className="grid grid-cols-2 gap-1.5">
                    {Object.keys(currencyMatrix).map((code) => {
                      const item = currencyMatrix[code];
                      const isBase = code === forexBaseCurrency;
                      const isTarget = code === forexTargetCurrency;
                      const converted = getConvertedRate(code);
                      const unitRate = getUnitExchangeRate(forexBaseCurrency, code);
                      const displayDecimals = converted > 0 && converted < 0.01 ? 4 : code === 'JPY' || code === 'KRW' ? 0 : 2;

                      return (
                        <button
                          type="button"
                          key={code}
                          onClick={() => {
                            if (isBase) {
                              handleSwapForexPair();
                            } else {
                              setForexTargetCurrency(code);
                              setForexPairHoverIdx(null);
                              setIsForexChartInverted(false);
                            }
                          }}
                          className={`text-start px-2.5 py-2 rounded-xl border cursor-pointer transition-all flex flex-col justify-between gap-0.5 min-w-0 ${
                            isBase
                              ? 'bg-indigo-600/10 border-indigo-500 shadow-xs ring-1 ring-indigo-500/40'
                              : isTarget
                              ? 'bg-emerald-500/10 border-emerald-500/80 shadow-xs ring-1 ring-emerald-500/35'
                              : 'bg-white/90 dark:bg-neutral-800/65 [.amoled-mode_&]:bg-neutral-950 border-neutral-200/70 dark:border-neutral-700/60 hover:border-indigo-400/60 hover:bg-white dark:hover:bg-neutral-800'
                          }`}
                        >
                          <div className="flex items-center justify-between text-[11px] font-bold text-neutral-600 dark:text-neutral-300 gap-1">
                            <span className="flex items-center gap-1 min-w-0">
                              <span className="shrink-0">{item.flag}</span>
                              <span className="font-black text-neutral-900 dark:text-white">{code}</span>
                              {isBase && (
                                <span className="px-1 py-0 rounded bg-indigo-600 text-white text-[8.5px] font-bold leading-tight">
                                  {forexPro.baseBadge}
                                </span>
                              )}
                              {isTarget && (
                                <span className="px-1 py-0 rounded bg-emerald-600 text-white text-[8.5px] font-bold leading-tight">
                                  {forexPro.targetBadge}
                                </span>
                              )}
                            </span>
                            <span className="text-[9.5px] text-neutral-400 truncate">
                              {settings.language === 'zh-TW' ? item.nameTw : isChinese ? item.name : item.nameEn}
                            </span>
                          </div>

                          <div className="text-xs sm:text-sm font-black font-mono tabular-nums text-neutral-950 dark:text-neutral-50 truncate">
                            {item.symbol} {converted.toLocaleString('en-US', { minimumFractionDigits: displayDecimals, maximumFractionDigits: displayDecimals })}
                          </div>

                          <div className="text-[9.5px] font-mono tabular-nums text-neutral-400 truncate">
                            1 {forexBaseCurrency} = {formatAdaptiveFx(unitRate)} {code}
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {/* Authoritative Attribution Strip inside scrollable bottom clearance */}
                  <div className="text-[10px] text-neutral-500 dark:text-neutral-400 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 pt-1.5 px-1 border-t border-neutral-200/60 dark:border-white/10">
                    <span className="leading-relaxed">
                      {forexPro.sourcePrefix}：{providerDisplay} · {forexPro.disclaimer}
                    </span>
                    <span className="font-mono tabular-nums shrink-0 font-semibold">
                      {isOfflineSnapshot ? 'OFFLINE' : 'LIVE'}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          );
        })()}

        {/* ================= TAB 5: 💳 记账管理 (银行分账精度 + Bottom Sheet 抽屉 + 智能识别 + 3秒撤回) ================= */}
        {activeTab === 'accounting' && (
          <Suspense fallback={<div className="p-6 text-center text-xs text-neutral-400">...</div>}>
            <AccountingPanel
              settings={settings}
              showToast={showToast}
              onClose={closeToolDetail}
            />
          </Suspense>
        )}

        {/* ================= TAB 6: 🚄 交通出行 (3页整合双页签 + 12306/民航双轨引擎 + 内嵌接驳 + 短信识别) ================= */}
        {activeTab === 'travel' && (
          <Suspense fallback={<div className="p-6 text-center text-xs text-neutral-400">...</div>}>
            <TravelPanel
              settings={settings}
              todayStr={todayStr}
              events={events}
              onUpdateEvent={onUpdateEvent}
              showToast={showToast}
              onClose={closeToolDetail}
            />
          </Suspense>
        )}

        {/* ================= TAB 7: ⚡ 网络测速 (Apple HIG 极简仪器仪表盘 + 2×3 节点单测矩阵) ================= */}
        {activeTab === 'speedtest' && (
          <Suspense
            fallback={
              <div className="h-full flex items-center justify-center text-xs text-neutral-400">
                Loading...
              </div>
            }
          >
            <SpeedTestPanel
              isActive={activeTab === 'speedtest' && viewMode === 'detail'}
              onClose={closeToolDetail}
              showToast={showToast}
              toastDoneLabel={ui.toolTabSpeedtest}
            />
          </Suspense>
        )}

        {/* ================= TAB 8: ⏱️ 倒数日 ================= */}
        {activeTab === 'countdowns' && (
          <div className="h-full overflow-hidden flex flex-col justify-between">
            <CountdownView
              countdowns={countdowns}
              onUpdateCountdowns={onUpdateCountdowns}
              onAddToCalendar={onUpdateEvent}
              settings={settings}
              onClose={closeToolDetail}
            />
          </div>
        )}

        {/* ================= TAB 9: 🔢 日期计算 (顶端分拆三标签：日期间隔 · 日期推算 · 年龄换算) ================= */}
        {activeTab === 'calc' && (
          <div className="h-full flex flex-col justify-between overflow-hidden gap-2.5">
            <div className="flex items-center justify-between gap-2 border-b border-neutral-200/70 dark:border-white/10 pb-2.5 shrink-0">
              <div className="min-w-0">
                <h2 className="text-base font-black text-neutral-900 dark:text-neutral-100 flex items-center gap-2 truncate">
                  <span className="p-1.5 rounded-xl bg-purple-500/10 text-purple-600 dark:text-purple-400 shrink-0">
                    <Calculator className="w-4 h-4" />
                  </span>
                  <span className="truncate">{ui.toolTabDateCalc}</span>
                </h2>
              </div>
              {toolCloseBtn}
            </div>

            {/* 3-Segment Category Switcher (Matched to 行情市场 top bar) */}
            <div className="grid grid-cols-3 gap-1 p-1 rounded-full bg-neutral-100/95 dark:bg-white/[0.08] border border-neutral-200/75 dark:border-white/10 w-full shrink-0">
              <button
                type="button"
                onClick={() => setDateCalcSubTab('diff')}
                className={`flex items-center justify-center gap-1.5 py-2 px-2 sm:px-3 rounded-full text-xs sm:text-sm transition-all cursor-pointer min-w-0 ${
                  dateCalcSubTab === 'diff'
                    ? 'bg-white dark:bg-neutral-800 text-neutral-950 dark:text-white font-bold shadow-sm'
                    : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 font-semibold'
                }`}
              >
                <CalendarIcon className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-purple-500 shrink-0" />
                <span className="truncate">{ui.toolCalcTabDiff}</span>
              </button>
              <button
                type="button"
                onClick={() => setDateCalcSubTab('offset')}
                className={`flex items-center justify-center gap-1.5 py-2 px-2 sm:px-3 rounded-full text-xs sm:text-sm transition-all cursor-pointer min-w-0 ${
                  dateCalcSubTab === 'offset'
                    ? 'bg-white dark:bg-neutral-800 text-neutral-950 dark:text-white font-bold shadow-sm'
                    : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 font-semibold'
                }`}
              >
                <Clock className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-indigo-500 shrink-0" />
                <span className="truncate">{ui.toolCalcTabOffset}</span>
              </button>
              <button
                type="button"
                onClick={() => setDateCalcSubTab('age')}
                className={`flex items-center justify-center gap-1.5 py-2 px-2 sm:px-3 rounded-full text-xs sm:text-sm transition-all cursor-pointer min-w-0 ${
                  dateCalcSubTab === 'age'
                    ? 'bg-white dark:bg-neutral-800 text-neutral-950 dark:text-white font-bold shadow-sm'
                    : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 font-semibold'
                }`}
              >
                <Gift className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-rose-500 shrink-0" />
                <span className="truncate">{ui.toolCalcTabAge}</span>
              </button>
            </div>

            {/* Active Date Calc Sub-Module Content */}
            <div className="flex-1 min-h-0 overflow-y-auto py-0.5 pb-24">
              {dateCalcSubTab === 'diff' && (
                <div className="max-w-xl mx-auto p-4 sm:p-5 rounded-2xl bg-neutral-50/85 dark:bg-neutral-800/60 border border-neutral-200/70 dark:border-neutral-700/60 space-y-4">
                  <div className="flex items-center justify-between pb-2 border-b border-neutral-200/60 dark:border-neutral-700/60">
                    <span className="text-sm font-black text-purple-600 dark:text-purple-400 flex items-center gap-1.5">
                      <CalendarIcon className="w-4 h-4" />
                      <span>{ui.toolCalcDiffTitle}</span>
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-neutral-500">{t.startDate}</label>
                      <input
                        type="date"
                        value={intervalStart}
                        onChange={(e) => setIntervalStart(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-sm font-bold font-mono focus:outline-none focus:border-purple-500 transition-colors"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-neutral-500">{t.endDate}</label>
                      <input
                        type="date"
                        value={intervalEnd}
                        onChange={(e) => setIntervalEnd(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-sm font-bold font-mono focus:outline-none focus:border-purple-500 transition-colors"
                      />
                    </div>
                  </div>

                  <label className="flex items-center gap-2 text-xs font-bold text-neutral-600 dark:text-neutral-300 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={includeEndDay}
                      onChange={(e) => setIncludeEndDay(e.target.checked)}
                      className="rounded accent-purple-600"
                    />
                    <span>+1 {ui.daysUnit}</span>
                  </label>

                  <div className="p-4 rounded-xl bg-purple-500/10 border border-purple-500/20 space-y-2.5">
                    <div className="flex items-baseline justify-between">
                      <span className="text-xs text-neutral-500 font-bold">{ui.toolCalcDaysTotal}</span>
                      <div className="text-3xl font-black font-mono tabular-nums text-purple-700 dark:text-purple-300">
                        {intervalResult?.diffDays ?? 0} <span className="text-sm font-bold">{ui.daysUnit}</span>
                      </div>
                    </div>
                    <div className="text-xs text-neutral-500 font-mono tabular-nums">
                      {ui.toolCalcWeeksDays
                        .replace('{weeks}', String(intervalResult?.weeks ?? 0))
                        .replace('{days}', String(intervalResult?.remDays ?? 0))}
                    </div>

                    <div className="grid grid-cols-2 gap-2 pt-2 border-t border-purple-500/20 text-center">
                      <div className="p-2 rounded-lg bg-white/80 dark:bg-neutral-800/80">
                        <div className="text-[11px] text-neutral-400">{t.categoryWork}</div>
                        <div className="text-base font-black font-mono tabular-nums text-emerald-600">
                          {intervalResult?.workdays ?? 0} {ui.daysUnit}
                        </div>
                      </div>
                      <div className="p-2 rounded-lg bg-white/80 dark:bg-neutral-800/80">
                        <div className="text-[11px] text-neutral-400">{t.holidayOffBadge}</div>
                        <div className="text-base font-black font-mono tabular-nums text-blue-600">
                          {intervalResult?.weekendDays ?? 0} {ui.daysUnit}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {dateCalcSubTab === 'offset' && (
                <div className="max-w-xl mx-auto p-4 sm:p-5 rounded-2xl bg-neutral-50/85 dark:bg-neutral-800/60 border border-neutral-200/70 dark:border-neutral-700/60 space-y-4">
                  <div className="flex items-center justify-between pb-2 border-b border-neutral-200/60 dark:border-neutral-700/60">
                    <span className="text-sm font-black text-indigo-600 dark:text-indigo-400 flex items-center gap-1.5">
                      <Clock className="w-4 h-4" />
                      <span>{ui.toolCalcOffsetTitle}</span>
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-neutral-500">{t.startDate}</label>
                      <input
                        type="date"
                        value={offsetBaseDate}
                        onChange={(e) => setOffsetBaseDate(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-sm font-bold font-mono focus:outline-none focus:border-indigo-500"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-neutral-500">{ui.daysUnit}</label>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={offsetDaysInput}
                        onChange={(e) => {
                          const digits = e.target.value.replace(/\D/g, '').slice(0, 4);
                          setOffsetDaysInput(digits);
                          const parsed = parseInt(digits, 10);
                          if (Number.isFinite(parsed) && parsed >= 1) {
                            setOffsetDays(Math.min(3650, parsed));
                          }
                        }}
                        onBlur={() => {
                          const parsed = parseInt(offsetDaysInput, 10);
                          const safe = Number.isFinite(parsed) ? Math.max(1, Math.min(3650, parsed)) : 1;
                          setOffsetDays(safe);
                          setOffsetDaysInput(String(safe));
                        }}
                        className="w-full px-3 py-2 rounded-xl bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-sm font-bold font-mono tabular-nums focus:outline-none focus:border-indigo-500"
                      />
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="grid grid-cols-5 gap-1.5 w-full sm:flex-1">
                      {[7, 15, 30, 60, 100].map((d) => (
                        <button
                          key={d}
                          type="button"
                          onClick={() => {
                            setOffsetDays(d);
                            setOffsetDaysInput(String(d));
                          }}
                          className={`text-xs px-1.5 py-1 rounded-full border cursor-pointer font-mono text-center truncate min-w-0 transition-colors ${
                            offsetDays === d ? 'bg-indigo-600 text-white border-indigo-600 font-bold' : 'bg-white dark:bg-neutral-800 border-neutral-200 dark:border-neutral-700'
                          }`}
                        >
                          {d}{ui.wcDaysShort}
                        </button>
                      ))}
                    </div>

                    <div className="grid grid-cols-2 gap-1 p-1 rounded-full bg-neutral-100/95 dark:bg-white/[0.08] border border-neutral-200/75 dark:border-white/10 w-full sm:w-44 shrink-0">
                      <button
                        type="button"
                        onClick={() => setOffsetDirection('forward')}
                        className={`px-2 py-1 rounded-full text-xs text-center truncate min-w-0 cursor-pointer transition-all ${
                          offsetDirection === 'forward' ? 'bg-white dark:bg-neutral-800 text-neutral-950 dark:text-white font-bold shadow-sm' : 'text-neutral-600 dark:text-neutral-400 font-semibold'
                        }`}
                      >
                        +{ui.daysUnit}
                      </button>
                      <button
                        type="button"
                        onClick={() => setOffsetDirection('backward')}
                        className={`px-2 py-1 rounded-full text-xs text-center truncate min-w-0 cursor-pointer transition-all ${
                          offsetDirection === 'backward' ? 'bg-white dark:bg-neutral-800 text-neutral-950 dark:text-white font-bold shadow-sm' : 'text-neutral-600 dark:text-neutral-400 font-semibold'
                        }`}
                      >
                        -{ui.daysUnit}
                      </button>
                    </div>
                  </div>

                  <label className="flex items-center gap-2 text-xs font-bold text-neutral-600 dark:text-neutral-300 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={workdaysOnly}
                      onChange={(e) => setWorkdaysOnly(e.target.checked)}
                      className="rounded accent-indigo-600"
                    />
                    <span>{t.categoryWork}</span>
                  </label>

                  <div className="p-4 rounded-xl bg-indigo-500/10 border border-indigo-500/20 space-y-2.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-xs text-indigo-600 dark:text-indigo-400 font-bold">{t.countdownTargetDate}</span>
                      <div className="text-xl sm:text-2xl font-black font-mono tabular-nums text-indigo-700 dark:text-indigo-300">
                        {offsetCalcResult?.targetDateStr}
                        <span className="text-xs font-bold ms-1.5">({offsetCalcResult?.weekDayStr})</span>
                      </div>
                    </div>

                    {isChinese && (
                      <>
                        <div className="text-xs font-bold text-neutral-700 dark:text-neutral-200 flex items-center justify-between gap-1 flex-wrap">
                          <span>{offsetCalcResult?.lunarMonthDay}</span>
                          {offsetCalcResult?.solarTerm && (
                            <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-600 text-[11px]">
                              {offsetCalcResult.solarTerm}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] font-mono text-neutral-500 truncate">{offsetCalcResult?.fullGanZhi}</div>
                      </>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        if (offsetCalcResult) {
                          onUpdateEvent({
                            id: `evt-offset-${Date.now()}`,
                            title: `📌 ${offsetCalcResult.targetDateStr} (${offsetDirection === 'forward' ? '+' : '-'}${offsetDays})`,
                            startDate: offsetCalcResult.targetDateStr,
                            endDate: offsetCalcResult.targetDateStr,
                            isAllDay: true,
                            categoryId: 'default',
                            recurrence: 'none',
                            reminder: 'none',
                            description: `${offsetBaseDate} (${offsetDirection === 'forward' ? '+' : '-'}${offsetDays})`,
                            createdAt: Date.now(),
                            updatedAt: Date.now(),
                          });
                          showToast(`${offsetCalcResult.targetDateStr}`);
                        }
                      }}
                      className="w-full py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer shadow-xs active:scale-95 transition-all"
                    >
                      {ui.toolTravelAddScheduleBtn}
                    </button>
                  </div>
                </div>
              )}

              {dateCalcSubTab === 'age' && (
                <div className="max-w-xl mx-auto p-4 sm:p-5 rounded-2xl bg-neutral-50/85 dark:bg-neutral-800/60 border border-neutral-200/70 dark:border-neutral-700/60 space-y-4">
                  <div className="flex items-center justify-between pb-2 border-b border-neutral-200/60 dark:border-neutral-700/60">
                    <span className="text-sm font-black text-rose-600 dark:text-rose-400 flex items-center gap-1.5">
                      <Gift className="w-4 h-4" />
                      <span>{ui.toolCalcAgeTitle}</span>
                    </span>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-bold text-neutral-500">{ui.toolCalcBirthdayInput}</label>
                    <input
                      type="date"
                      value={birthDateInput}
                      onChange={(e) => setBirthDateInput(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-sm font-bold font-mono focus:outline-none focus:border-rose-500"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3 text-center">
                    <div className="p-3 rounded-xl bg-white dark:bg-neutral-800/80 border border-neutral-200/60 dark:border-neutral-700/60">
                      <div className="text-xs text-neutral-500 font-bold">{ui.toolCalcActualAge}</div>
                      <div className="text-2xl font-black font-mono tabular-nums text-rose-600 mt-1">{ageCalcResult?.zhouSui ?? 0}</div>
                    </div>
                    <div className="p-3 rounded-xl bg-white dark:bg-neutral-800/80 border border-neutral-200/60 dark:border-neutral-700/60">
                      <div className="text-xs text-neutral-500 font-bold">{ui.toolCalcNominalAge}</div>
                      <div className="text-2xl font-black font-mono tabular-nums text-neutral-800 dark:text-neutral-200 mt-1">{ageCalcResult?.xuSui ?? 0}</div>
                    </div>
                  </div>

                  <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/20 space-y-2.5">
                    <div className="grid grid-cols-3 gap-2 text-center">
                      <div className="p-2 rounded-lg bg-white/80 dark:bg-neutral-800/80">
                        <div className="text-[11px] text-neutral-400">{ui.toolCalcDaysAgo}</div>
                        <div className="text-sm font-black font-mono tabular-nums text-blue-600 mt-0.5">
                          {ageCalcResult?.livingDays?.toLocaleString('en-US') ?? 0} {ui.wcDaysShort}
                        </div>
                      </div>
                      <div className="p-2 rounded-lg bg-white/80 dark:bg-neutral-800/80">
                        <div className="text-[11px] text-neutral-400">{ui.toolCalcNextBday}</div>
                        <div className="text-sm font-black font-mono tabular-nums text-amber-600 mt-0.5">
                          {ageCalcResult?.daysToNextBday ?? 0} {ui.wcDaysShort}
                        </div>
                      </div>
                      <div className="p-2 rounded-lg bg-white/80 dark:bg-neutral-800/80">
                        <div className="text-[11px] text-neutral-400">{ui.toolCalcZodiacLabel}</div>
                        <div className="text-xs font-bold text-neutral-800 dark:text-neutral-200 mt-1 truncate">
                          {ageCalcResult?.sign.symbol} {ageCalcResult?.sign.name}
                        </div>
                      </div>
                    </div>

                    {isChinese && (
                      <div className="text-xs text-neutral-500 font-mono text-center pt-1.5 border-t border-rose-500/15 truncate">
                        {ageCalcResult?.zodiac} · <span className="font-bold text-neutral-700 dark:text-neutral-200">{ageCalcResult?.lunarBirth}</span>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="text-[10px] text-neutral-400 text-end shrink-0">
              1900–2100
            </div>
          </div>
        )}

        {/* ================= TAB 10: 📝 备忘录 (对标 iOS 27 Apple Notes) ================= */}
        {activeTab === 'notes' && (
          <div className="h-full flex flex-col overflow-hidden">
            <Suspense
              fallback={
                <div className="h-full flex items-center justify-center text-xs text-neutral-400">
                  正在加载备忘录工作区...
                </div>
              }
            >
              <AppleNotesWorkspace
                settings={settings}
                embedded
                onClose={closeToolDetail}
                onAddScheduleEvent={onUpdateEvent}
                headerTitle={ui.toolTabMemos}
                initialIntent={notesInitialIntent}
                onOpenArticle={(articleId) => {
                  setOpinionsRequestedArticle({ id: articleId, seq: Date.now() });
                  setActiveTab('opinions');
                }}
              />
            </Suspense>
          </div>
        )}
        {/* ================= TAB 11: 📰 观点荟萃 ================= */}
        {activeTab === 'opinions' && (
          <Suspense
            fallback={
              <div className="flex-1 flex items-center justify-center text-xs text-stone-500">
                正在加载观点荟萃...
              </div>
            }
          >
            <OpinionsHubPanel
              closeButton={toolCloseBtn}
              onToast={showToast}
              requestedArticleId={opinionsRequestedArticle}
              onMobileReaderOpenChange={setIsOpinionsMobileReaderOpen}
              onJumpToNote={(noteId) => {
                setNotesInitialIntent({ type: 'edit', noteId, seq: Date.now() });
                setActiveTab('notes');
              }}
            />
          </Suspense>
        )}
        {/* ================= TAB 12: 🧭 人生指南 ================= */}
        {activeTab === 'life_guide' && (
          <Suspense
            fallback={
              <div className="flex-1 flex items-center justify-center text-xs text-stone-500">
                正在从本地 IndexedDB 加载《高性价比人生指南》离线库...
              </div>
            }
          >
            <LifeGuidePanel closeButton={toolCloseBtn} onToast={showToast} />
          </Suspense>
        )}
          </div>
        </div>
      )}

      {/* ================= GOOGLE FINANCE STYLE INTERACTIVE MARKET MODAL ================= */}
      <Suspense fallback={null}>
        {selectedQuote && (
          <MarketAnalysisModal
            quote={selectedQuote}
            language={settings.language}
            usdToCny={usdToCny}
            onClose={() => setSelectedQuote(null)}
            onRefreshQuote={handleRefreshStockMarket}
          />
        )}
      </Suspense>
    </div>
  );
};
