import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRightLeft,
  Calendar as CalendarIcon,
  CalendarPlus,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Gift,
  Calculator,
  Sparkles,
  X,
} from 'lucide-react';
import { AppSettings, CalendarEvent } from '../types/calendar';
import { getExtraLabels, getLocaleCode, getTranslation, isChineseLocale } from '../utils/i18n';
import { autoLoadChineseHolidays } from '../utils/holidayCn';
import { upsertCalendarEventIdb } from '../utils/offlineDb';
import {
  BIRTH_DATE_STORAGE_KEY,
  MAX_CALC_YEAR,
  MAX_OFFSET_DAYS,
  MIN_CALC_YEAR,
  StatutoryHolidayDetailItem,
  YmdParts,
  addUtcDaysYmd,
  calculateAgeAndBirthdays,
  calculateDateInterval,
  calculateDateOffset,
  clampYmdParts,
  daysInGregorianMonth,
  formatYmdParts,
  getLocalTodayYmd,
  getUpcomingLunarBirthdayDates,
  normalizeYmdOrFallback,
  parseYmdParts,
  sanitizeOffsetDays,
} from '../utils/dateCalcEngine';

export interface DateCalcPanelProps {
  settings: AppSettings;
  onUpdateEvent: (event: CalendarEvent) => void;
  showToast: (msg: string) => void;
  onClose: () => void;
}

type AccentTheme = 'purple' | 'indigo' | 'rose';

const ACCENT_RING_MAP: Record<AccentTheme, string> = {
  purple: 'focus-within:border-purple-500 focus-within:ring-2 focus-within:ring-purple-500/20',
  indigo: 'focus-within:border-indigo-500 focus-within:ring-2 focus-within:ring-indigo-500/20',
  rose: 'focus-within:border-rose-500 focus-within:ring-2 focus-within:ring-rose-500/20',
};

const YEAR_OPTIONS: number[] = Array.from(
  { length: MAX_CALC_YEAR - MIN_CALC_YEAR + 1 },
  (_, idx) => MIN_CALC_YEAR + idx
);

const MONTH_OPTIONS: number[] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

interface CompactYmdPickerProps {
  label: string;
  value: string;
  onChange: (nextYmd: string) => void;
  accent?: AccentTheme;
  actionButton?: React.ReactNode;
  idPrefix: string;
}

const CompactYmdPicker: React.FC<CompactYmdPickerProps> = ({
  label,
  value,
  onChange,
  accent = 'purple',
  actionButton,
  idPrefix,
}) => {
  const parts: YmdParts = useMemo(
    () => parseYmdParts(value) || parseYmdParts(getLocalTodayYmd()) || { y: 2026, m: 1, d: 1 },
    [value]
  );

  const maxDay = useMemo(() => daysInGregorianMonth(parts.y, parts.m), [parts.y, parts.m]);
  const dayOptions = useMemo(
    () => Array.from({ length: maxDay }, (_, idx) => idx + 1),
    [maxDay]
  );

  const handleSelectChange = (nextY: number, nextM: number, nextD: number) => {
    const clamped = clampYmdParts(nextY, nextM, nextD);
    onChange(formatYmdParts(clamped));
  };

  return (
    <div className="space-y-1.5 min-w-0">
      <div className="flex items-center justify-between gap-2 min-w-0">
        <label
          htmlFor={`${idPrefix}-year`}
          className="text-xs font-bold text-neutral-600 dark:text-neutral-300 truncate"
        >
          {label}
        </label>
        {actionButton}
      </div>

      <div
        className={`flex items-center w-full min-h-[44px] px-2 sm:px-2.5 py-1 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] transition-all ${ACCENT_RING_MAP[accent]}`}
      >
        <select
          id={`${idPrefix}-year`}
          aria-label={`${label} 年`}
          value={parts.y}
          onChange={(e) => handleSelectChange(Number(e.target.value), parts.m, parts.d)}
          className="flex-[1.35] min-w-0 bg-transparent text-center text-base sm:text-sm font-bold font-mono tabular-nums text-neutral-900 dark:text-neutral-100 focus:outline-none cursor-pointer py-1"
        >
          {YEAR_OPTIONS.map((yr) => (
            <option key={yr} value={yr} className="bg-white dark:bg-[#1C1C1E] text-neutral-900 dark:text-neutral-100">
              {yr}
            </option>
          ))}
        </select>

        <span aria-hidden="true" className="text-neutral-300 dark:text-neutral-600 font-mono text-sm select-none px-0.5">
          -
        </span>

        <select
          id={`${idPrefix}-month`}
          aria-label={`${label} 月`}
          value={parts.m}
          onChange={(e) => handleSelectChange(parts.y, Number(e.target.value), parts.d)}
          className="flex-1 min-w-0 bg-transparent text-center text-base sm:text-sm font-bold font-mono tabular-nums text-neutral-900 dark:text-neutral-100 focus:outline-none cursor-pointer py-1"
        >
          {MONTH_OPTIONS.map((mo) => (
            <option key={mo} value={mo} className="bg-white dark:bg-[#1C1C1E] text-neutral-900 dark:text-neutral-100">
              {String(mo).padStart(2, '0')}
            </option>
          ))}
        </select>

        <span aria-hidden="true" className="text-neutral-300 dark:text-neutral-600 font-mono text-sm select-none px-0.5">
          -
        </span>

        <select
          id={`${idPrefix}-day`}
          aria-label={`${label} 日`}
          value={parts.d}
          onChange={(e) => handleSelectChange(parts.y, parts.m, Number(e.target.value))}
          className="flex-1 min-w-0 bg-transparent text-center text-base sm:text-sm font-bold font-mono tabular-nums text-neutral-900 dark:text-neutral-100 focus:outline-none cursor-pointer py-1"
        >
          {dayOptions.map((dy) => (
            <option key={dy} value={dy} className="bg-white dark:bg-[#1C1C1E] text-neutral-900 dark:text-neutral-100">
              {String(dy).padStart(2, '0')}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
};

interface GroupedHolidaySpan {
  name: string;
  isOffDay: boolean;
  startDate: string;
  endDate: string;
  count: number;
}

function groupConsecutiveHolidayItems(items: StatutoryHolidayDetailItem[]): GroupedHolidaySpan[] {
  if (!items.length) return [];
  const out: GroupedHolidaySpan[] = [];
  for (const item of items) {
    const prev = out[out.length - 1];
    if (
      prev &&
      prev.name === item.name &&
      prev.isOffDay === item.isOffDay &&
      addUtcDaysYmd(prev.endDate, 1) === item.date
    ) {
      prev.endDate = item.date;
      prev.count += 1;
    } else {
      out.push({
        name: item.name,
        isOffDay: item.isOffDay,
        startDate: item.date,
        endDate: item.date,
        count: 1,
      });
    }
  }
  return out;
}

function readPersistedBirthDate(): string {
  const defaultBirth = '1998-06-18';
  if (typeof localStorage === 'undefined') return defaultBirth;
  try {
    const saved = localStorage.getItem(BIRTH_DATE_STORAGE_KEY);
    if (saved) {
      return normalizeYmdOrFallback(saved, defaultBirth);
    }
  } catch {
    // ignore storage failures
  }
  return defaultBirth;
}

export const DateCalcPanel: React.FC<DateCalcPanelProps> = ({
  settings,
  onUpdateEvent,
  showToast,
  onClose,
}) => {
  const t = getTranslation(settings.language);
  const ui = getExtraLabels(settings.language);
  const localeCode = getLocaleCode(settings.language);
  const isChinese = isChineseLocale(settings.language);
  const isZhTw = settings.language === 'zh-TW';

  const todayYmd = useMemo(() => getLocalTodayYmd(), []);

  const [subTab, setSubTab] = useState<'diff' | 'offset' | 'age'>('diff');
  const [holidaySyncTick, setHolidaySyncTick] = useState(0);

  // Sync statutory holiday schedules when online and refresh on updates
  useEffect(() => {
    if (!settings.offlineMode && settings.autoQueryOnlineHolidays !== false) {
      autoLoadChineseHolidays(new Date().getFullYear());
    }
    const onHolidayUpdated = () => setHolidaySyncTick((prev) => prev + 1);
    window.addEventListener('holiday-cn-updated', onHolidayUpdated);
    return () => window.removeEventListener('holiday-cn-updated', onHolidayUpdated);
  }, [settings.offlineMode, settings.autoQueryOnlineHolidays]);

  // ---------------------------------------------------------------------------
  // Tab 1: Date Interval State
  // ---------------------------------------------------------------------------
  const [intervalStart, setIntervalStart] = useState<string>(() => todayYmd);
  const [intervalEnd, setIntervalEnd] = useState<string>(() => addUtcDaysYmd(todayYmd, 100));
  const [includeEndDay, setIncludeEndDay] = useState<boolean>(true);
  const [showHolidayDetails, setShowHolidayDetails] = useState<boolean>(false);

  const intervalResult = useMemo(() => {
    void holidaySyncTick;
    return calculateDateInterval(intervalStart, intervalEnd, includeEndDay);
  }, [intervalStart, intervalEnd, includeEndDay, holidaySyncTick]);

  const groupedHolidaySpans = useMemo(
    () => groupConsecutiveHolidayItems(intervalResult?.holidaysInRange || []),
    [intervalResult]
  );

  // ---------------------------------------------------------------------------
  // Tab 2: Date Offset State
  // ---------------------------------------------------------------------------
  const [offsetBaseDate, setOffsetBaseDate] = useState<string>(() => todayYmd);
  const [offsetDays, setOffsetDays] = useState<number>(30);
  const [offsetDaysInput, setOffsetDaysInput] = useState<string>('30');
  const [offsetDirection, setOffsetDirection] = useState<'forward' | 'backward'>('forward');
  const [workdaysOnly, setWorkdaysOnly] = useState<boolean>(false);
  const [offsetAdded, setOffsetAdded] = useState<boolean>(false);
  const offsetLockRef = useRef<boolean>(false);

  useEffect(() => {
    setOffsetAdded(false);
  }, [offsetBaseDate, offsetDays, offsetDirection, workdaysOnly]);

  const offsetCalcResult = useMemo(() => {
    void holidaySyncTick;
    return calculateDateOffset(offsetBaseDate, offsetDays, offsetDirection, workdaysOnly);
  }, [offsetBaseDate, offsetDays, offsetDirection, workdaysOnly, holidaySyncTick]);

  // ---------------------------------------------------------------------------
  // Tab 3: Age & Dual-Calendar Birthday State (Persisted)
  // ---------------------------------------------------------------------------
  const [birthDateInput, setBirthDateInput] = useState<string>(() => readPersistedBirthDate());
  const [reminderCalendarType, setReminderCalendarType] = useState<'solar' | 'lunar'>('solar');
  const [birthdayReminderAdded, setBirthdayReminderAdded] = useState<'solar' | 'lunar' | null>(null);
  const birthdayLockRef = useRef<boolean>(false);

  useEffect(() => {
    try {
      localStorage.setItem(BIRTH_DATE_STORAGE_KEY, birthDateInput);
    } catch {
      // ignore storage errors
    }
    setBirthdayReminderAdded(null);
  }, [birthDateInput]);

  useEffect(() => {
    const onRestored = () => {
      setBirthDateInput(readPersistedBirthDate());
    };
    window.addEventListener('app-data-restored', onRestored);
    return () => window.removeEventListener('app-data-restored', onRestored);
  }, []);

  const ageCalcResult = useMemo(
    () => calculateAgeAndBirthdays(birthDateInput, todayYmd, settings.language),
    [birthDateInput, todayYmd, settings.language]
  );

  // Format localized weekday label from UTC weekday index (0=Sun..6=Sat)
  const formatWeekdayLabel = useCallback(
    (weekdayIdx: number): string => {
      const refUtc = new Date(Date.UTC(2024, 0, 7 + weekdayIdx)); // 2024-01-07 is Sunday
      return new Intl.DateTimeFormat(localeCode === 'fa-IR' ? 'fa-IR' : localeCode, {
        weekday: 'short',
        timeZone: 'UTC',
      }).format(refUtc);
    },
    [localeCode]
  );

  // Localized labels preserving exact prompt terminology in Chinese + graceful i18n fallback
  const copy = useMemo(() => {
    if (isZhTw) {
      return {
        setToday: '設為今天',
        swapDates: '起止互換',
        includeHeadTail: '包含首尾兩天（算頭算尾）',
        naturalSpanLabel: '自然日曆跨度',
        yearUnit: '年',
        monthUnit: '個月',
        dayUnit: '天',
        statutoryWorkdays: '法定工作日',
        weekendAndHolidays: '週末及節假日',
        tapToViewHolidays: '點擊展開區間節假日明細',
        tapToHideHolidays: '點擊收起節假日明細',
        holidayDetailsTitle: '區間法定節假日與調休明細',
        noStatutoryEntries: '該區間內無國家法定調休或節假日記錄（僅常規雙休）',
        fallbackYearHint: '部分跨年區間超出已知法定節假日表，已自動按週一至週五工作日折算',
        reverseOrderNote: '已自動按時間先後順序統計（原結束日期早於開始日期）',
        holidayBadgeOff: '休',
        holidayBadgeWork: '班',
        offsetBaseLabel: '基準日期',
        offsetDaysLabel: '推算天數',
        offsetForwardBtn: '向後推算 (+)',
        offsetBackwardBtn: '向前推算 (-)',
        offsetWorkdaysOnly: '僅計工作日（自動跳過週末及法定節假日）',
        offsetBoundWarning: '已自動鉗制在 1900-01-01 至 2100-12-31 合法曆法範圍內',
        addToSchedule: '加入行程',
        addedToSchedule: '已加入行程',
        actualAgeLabel: '實足周歲',
        nominalAgeLabel: '傳統虛歲',
        nominalAgeHint: '按農曆正月初一跨年計歲',
        nextSolarBday: '距下次公曆生日',
        nextLunarBday: '距下次農曆生日',
        feb29FallbackHint: '非閏年自動按 2月28日 計算',
        day29FallbackHint: '當年臘月無三十，自動按臘月廿九計算',
        leapFallbackHint: '當年無對應閏月，已自動按平月推算',
        futureBirthHint: '所選出生日期晚於今天',
        birthLunarPrefix: '農曆生辰',
        birthZodiacPrefix: '生肖',
        solarBdayOption: '公曆生日',
        lunarBdayOption: '農曆生日',
        addBirthdayReminder: '加入生日提醒',
        addedBirthdayReminder: '已寫入日曆提醒',
        maxDaysCapHint: `單次最多支援推算 ${MAX_OFFSET_DAYS} 天`,
        todayTag: '就是今天',
      };
    }
    if (isChinese) {
      return {
        setToday: '设为今天',
        swapDates: '起止互换',
        includeHeadTail: '包含首尾两天（算头算尾）',
        naturalSpanLabel: '自然日历跨度',
        yearUnit: '年',
        monthUnit: '个月',
        dayUnit: '天',
        statutoryWorkdays: '法定工作日',
        weekendAndHolidays: '周末及节假日',
        tapToViewHolidays: '点击查看区间节假日明细',
        tapToHideHolidays: '点击收起节假日明细',
        holidayDetailsTitle: '区间法定节假日与调休明细',
        noStatutoryEntries: '该区间内无国家法定节假日或调休记录（仅常规双休）',
        fallbackYearHint: '部分年份超出已知法定节假日表，已自动按周一至周五工作日折算',
        reverseOrderNote: '已自动按时间先后顺序统计（原结束日期早于开始日期）',
        holidayBadgeOff: '休',
        holidayBadgeWork: '班',
        offsetBaseLabel: '基准日期',
        offsetDaysLabel: '推算天数',
        offsetForwardBtn: '向后推算 (+)',
        offsetBackwardBtn: '向前推算 (-)',
        offsetWorkdaysOnly: '仅计工作日（自动跳过周末及法定节假日）',
        offsetBoundWarning: '已自动钳制在 1900-01-01 至 2100-12-31 合法历法范围内',
        addToSchedule: '加入行程',
        addedToSchedule: '已加入行程',
        actualAgeLabel: '实足周岁',
        nominalAgeLabel: '传统虚岁',
        nominalAgeHint: '按农历正月初一跨年计算',
        nextSolarBday: '距下次公历生日',
        nextLunarBday: '距下次农历生日',
        feb29FallbackHint: '非闰年自动按 2月28日 计算',
        day29FallbackHint: '当年腊月无三十，自动按腊月廿九计算',
        leapFallbackHint: '当年无对应闰月，已自动按平月推算',
        futureBirthHint: '所选出生日期晚于今天',
        birthLunarPrefix: '农历生辰',
        birthZodiacPrefix: '生肖',
        solarBdayOption: '公历生日',
        lunarBdayOption: '农历生日',
        addBirthdayReminder: '加入生日提醒',
        addedBirthdayReminder: '已写入日历提醒',
        maxDaysCapHint: `单次最多支持推算 ${MAX_OFFSET_DAYS} 天`,
        todayTag: '就是今天',
      };
    }
    return {
      setToday: t.today || 'Today',
      swapDates: 'Swap',
      includeHeadTail: 'Include start & end dates (+1 day)',
      naturalSpanLabel: 'Calendar Span',
      yearUnit: 'y',
      monthUnit: 'm',
      dayUnit: 'd',
      statutoryWorkdays: 'Workdays',
      weekendAndHolidays: 'Weekends & Holidays',
      tapToViewHolidays: 'Tap to view holidays in range',
      tapToHideHolidays: 'Tap to hide details',
      holidayDetailsTitle: 'Statutory Holidays & Adjusted Workdays',
      noStatutoryEntries: 'No statutory holidays or makeup workdays in this range',
      fallbackYearHint: 'Years outside known holiday tables fall back to Mon–Fri workdays',
      reverseOrderNote: 'Dates normalized chronologically (end date precedes start date)',
      holidayBadgeOff: 'Off',
      holidayBadgeWork: 'Work',
      offsetBaseLabel: t.startDate || 'Base Date',
      offsetDaysLabel: 'Offset Days',
      offsetForwardBtn: 'Forward (+)',
      offsetBackwardBtn: 'Backward (-)',
      offsetWorkdaysOnly: 'Workdays only (skip weekends & holidays)',
      offsetBoundWarning: 'Clamped within valid range (1900-01-01 to 2100-12-31)',
      addToSchedule: ui.toolTravelAddScheduleBtn || 'Add to Calendar',
      addedToSchedule: 'Added to Calendar',
      actualAgeLabel: ui.toolCalcActualAge || 'Age',
      nominalAgeLabel: ui.toolCalcNominalAge || 'Nominal Age',
      nominalAgeHint: 'Increments on Lunar New Year',
      nextSolarBday: 'Next Gregorian Birthday',
      nextLunarBday: 'Next Lunar Birthday',
      feb29FallbackHint: 'Feb 28 used in non-leap year',
      day29FallbackHint: 'Clamped to 29th of 12th lunar month',
      leapFallbackHint: 'Regular lunar month used when no leap month',
      futureBirthHint: 'Selected birth date is in the future',
      birthLunarPrefix: 'Lunar Birth',
      birthZodiacPrefix: 'Zodiac',
      solarBdayOption: 'Gregorian',
      lunarBdayOption: 'Lunar',
      addBirthdayReminder: 'Add Birthday Reminder',
      addedBirthdayReminder: 'Reminder Saved',
      maxDaysCapHint: `Max ${MAX_OFFSET_DAYS} days`,
      todayTag: 'Today',
    };
  }, [isChinese, isZhTw, t, ui]);

  const handleSwapIntervalDates = () => {
    setIntervalStart(intervalEnd);
    setIntervalEnd(intervalStart);
  };

  const handleAddOffsetToCalendar = async () => {
    if (!offsetCalcResult || offsetLockRef.current) return;
    offsetLockRef.current = true;
    try {
      const signPrefix = offsetDirection === 'forward' ? '+' : '-';
      const safeDays = sanitizeOffsetDays(offsetDays);
      const modeTag = workdaysOnly ? 'wd' : 'cal';
      const now = Date.now();
      const evt: CalendarEvent = {
        id: `evt-calc-offset-${offsetBaseDate}-${offsetDirection}-${safeDays}-${modeTag}`,
        title: `📌 ${offsetCalcResult.targetDateStr} (${signPrefix}${safeDays}${ui.daysUnit})`,
        startDate: offsetCalcResult.targetDateStr,
        endDate: offsetCalcResult.targetDateStr,
        isAllDay: true,
        categoryId: 'default',
        recurrence: 'none',
        reminder: '10m',
        description: `${offsetBaseDate} ${signPrefix}${safeDays}${ui.daysUnit}${workdaysOnly ? ` · ${copy.offsetWorkdaysOnly}` : ''} (${offsetCalcResult.lunarMonthDay})`,
        createdAt: now,
        updatedAt: now,
      };
      await upsertCalendarEventIdb(evt);
      onUpdateEvent(evt);
      window.dispatchEvent(new CustomEvent('events-updated'));
      window.dispatchEvent(new CustomEvent('calendar-events-updated'));
      setOffsetAdded(true);
      showToast(`${copy.addedToSchedule} · ${offsetCalcResult.targetDateStr}`);
    } finally {
      offsetLockRef.current = false;
    }
  };

  const handleAddBirthdayReminder = async () => {
    if (!ageCalcResult || birthdayLockRef.current) return;
    birthdayLockRef.current = true;
    try {
      const now = Date.now();
      if (reminderCalendarType === 'solar') {
        const startYmd = ageCalcResult.isFutureBirth
          ? ageCalcResult.nextSolarBirthday.dateStr
          : birthDateInput;
        const evt: CalendarEvent = {
          id: `evt-calc-bday-solar-${birthDateInput}`,
          title: `🎂 ${copy.solarBdayOption} (${birthDateInput.slice(5)})`,
          startDate: startYmd,
          endDate: startYmd,
          isAllDay: true,
          categoryId: 'cat-birthday',
          recurrence: 'yearly',
          reminder: '1d',
          description: `${copy.solarBdayOption}: ${birthDateInput} · ${ageCalcResult.sign.symbol} ${ageCalcResult.sign.name}`,
          createdAt: now,
          updatedAt: now,
        };
        await upsertCalendarEventIdb(evt);
        onUpdateEvent(evt);
        window.dispatchEvent(new CustomEvent('events-updated'));
        window.dispatchEvent(new CustomEvent('calendar-events-updated'));
        setBirthdayReminderAdded('solar');
        showToast(`${copy.addedBirthdayReminder} · ${ageCalcResult.nextSolarBirthday.dateStr}`);
      } else {
        const upcoming = getUpcomingLunarBirthdayDates(
          ageCalcResult.birthLunarMonth,
          ageCalcResult.birthLunarDay,
          ageCalcResult.birthLunarIsLeap,
          todayYmd,
          10
        );
        for (const item of upcoming) {
          const evt: CalendarEvent = {
            id: `evt-calc-bday-lunar-${ageCalcResult.birthLunarMonth}-${ageCalcResult.birthLunarDay}-${ageCalcResult.birthLunarIsLeap ? 'leap' : 'reg'}-${item.lunarYear}`,
            title: `🏮 ${copy.lunarBdayOption} (${item.lunarLabel})`,
            startDate: item.solarDateStr,
            endDate: item.solarDateStr,
            isAllDay: true,
            categoryId: 'cat-birthday',
            recurrence: 'none',
            reminder: '1d',
            description: `${copy.birthLunarPrefix}: ${ageCalcResult.lunarBirth} · ${item.solarDateStr}`,
            createdAt: now,
            updatedAt: now,
          };
          await upsertCalendarEventIdb(evt);
          onUpdateEvent(evt);
        }
        window.dispatchEvent(new CustomEvent('events-updated'));
        window.dispatchEvent(new CustomEvent('calendar-events-updated'));
        setBirthdayReminderAdded('lunar');
        showToast(
          isChinese
            ? `已写入未来 ${upcoming.length} 年农历生日提醒`
            : `${copy.addedBirthdayReminder} (${upcoming.length}y)`
        );
      }
    } finally {
      birthdayLockRef.current = false;
    }
  };

  const dualColGridClass =
    'grid grid-cols-1 md:grid-cols-12 [@media(orientation:landscape)_and_(min-width:560px)]:grid-cols-12 gap-3.5 sm:gap-4 items-start';
  const leftColClass =
    'md:col-span-5 [@media(orientation:landscape)_and_(min-width:560px)]:col-span-5 space-y-3';
  const rightColClass =
    'md:col-span-7 [@media(orientation:landscape)_and_(min-width:560px)]:col-span-7 space-y-3';

  return (
    <div className="h-full max-w-5xl mx-auto w-full flex flex-col overflow-hidden gap-2.5 pl-[max(0px,env(safe-area-inset-left))] pr-[max(0px,env(safe-area-inset-right))]">
      {/* Top Bar: Violet Title + Single Unique Close X */}
      <div className="flex items-center justify-between gap-2 border-b border-black/[0.06] dark:border-white/[0.08] pb-2.5 shrink-0">
        <div className="min-w-0">
          <h2 className="text-base font-black text-neutral-900 dark:text-neutral-100 flex items-center gap-2 truncate">
            <span className="p-1.5 rounded-xl bg-purple-500/12 text-purple-600 dark:text-purple-400 shrink-0">
              <Calculator className="w-4 h-4" />
            </span>
            <span className="truncate">{ui.toolTabDateCalc}</span>
          </h2>
        </div>

        <button
          type="button"
          data-back="true"
          onClick={onClose}
          aria-label="关闭"
          title="关闭"
          className="w-9 h-9 rounded-full bg-black/[0.05] dark:bg-white/[0.1] hover:bg-black/[0.09] dark:hover:bg-white/[0.16] border border-black/[0.06] dark:border-white/[0.1] text-neutral-600 dark:text-neutral-300 hover:text-neutral-950 dark:hover:text-white flex items-center justify-center transition-all active:scale-95 cursor-pointer shrink-0"
        >
          <X className="w-4 h-4 stroke-[2.2]" />
        </button>
      </div>

      {/* 3-Segment Switcher */}
      <div className="grid grid-cols-3 gap-1 p-1 rounded-full bg-black/[0.05] dark:bg-white/[0.08] border border-black/[0.04] dark:border-white/[0.08] w-full shrink-0">
        <button
          type="button"
          onClick={() => setSubTab('diff')}
          className={`flex items-center justify-center gap-1.5 py-2 px-2 sm:px-3 rounded-full text-xs sm:text-sm transition-all cursor-pointer min-w-0 ${
            subTab === 'diff'
              ? 'bg-white dark:bg-[#2C2C2E] text-neutral-950 dark:text-white font-bold shadow-sm'
              : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 font-semibold'
          }`}
        >
          <CalendarIcon className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-purple-500 shrink-0" />
          <span className="truncate">{ui.toolCalcTabDiff}</span>
        </button>
        <button
          type="button"
          onClick={() => setSubTab('offset')}
          className={`flex items-center justify-center gap-1.5 py-2 px-2 sm:px-3 rounded-full text-xs sm:text-sm transition-all cursor-pointer min-w-0 ${
            subTab === 'offset'
              ? 'bg-white dark:bg-[#2C2C2E] text-neutral-950 dark:text-white font-bold shadow-sm'
              : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 font-semibold'
          }`}
        >
          <Clock className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-indigo-500 shrink-0" />
          <span className="truncate">{ui.toolCalcTabOffset}</span>
        </button>
        <button
          type="button"
          onClick={() => setSubTab('age')}
          className={`flex items-center justify-center gap-1.5 py-2 px-2 sm:px-3 rounded-full text-xs sm:text-sm transition-all cursor-pointer min-w-0 ${
            subTab === 'age'
              ? 'bg-white dark:bg-[#2C2C2E] text-neutral-950 dark:text-white font-bold shadow-sm'
              : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 font-semibold'
          }`}
        >
          <Gift className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-rose-500 shrink-0" />
          <span className="truncate">{ui.toolCalcTabAge}</span>
        </button>
      </div>

      {/* Scrollable Body with pb-24 clearance */}
      <div className="flex-1 min-h-0 overflow-y-auto py-0.5 pb-24">
        {/* ================= TAB 1: 日期间隔 ================= */}
        {subTab === 'diff' && (
          <div className={dualColGridClass}>
            {/* Left Input Card */}
            <div
              className={`${leftColClass} p-4 rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] shadow-xs`}
            >
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-neutral-200/60 dark:border-neutral-700/60">
                <span className="text-sm font-black text-purple-600 dark:text-purple-400 flex items-center gap-1.5 truncate">
                  <CalendarIcon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{ui.toolCalcDiffTitle}</span>
                </span>
                <button
                  type="button"
                  onClick={handleSwapIntervalDates}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-purple-500/10 hover:bg-purple-500/20 text-purple-700 dark:text-purple-300 text-xs font-bold transition-colors cursor-pointer active:scale-95 shrink-0"
                >
                  <ArrowRightLeft className="w-3.5 h-3.5" />
                  <span>{copy.swapDates}</span>
                </button>
              </div>

              <div className="space-y-3">
                <CompactYmdPicker
                  idPrefix="calc-diff-start"
                  label={t.startDate}
                  value={intervalStart}
                  onChange={setIntervalStart}
                  accent="purple"
                  actionButton={
                    <button
                      type="button"
                      onClick={() => setIntervalStart(getLocalTodayYmd())}
                      className="text-[11px] font-bold text-purple-600 dark:text-purple-400 hover:underline px-1.5 py-0.5 rounded-md hover:bg-purple-500/10 transition-colors cursor-pointer shrink-0"
                    >
                      {copy.setToday}
                    </button>
                  }
                />

                <CompactYmdPicker
                  idPrefix="calc-diff-end"
                  label={t.endDate}
                  value={intervalEnd}
                  onChange={setIntervalEnd}
                  accent="purple"
                  actionButton={
                    <button
                      type="button"
                      onClick={() => setIntervalEnd(getLocalTodayYmd())}
                      className="text-[11px] font-bold text-purple-600 dark:text-purple-400 hover:underline px-1.5 py-0.5 rounded-md hover:bg-purple-500/10 transition-colors cursor-pointer shrink-0"
                    >
                      {copy.setToday}
                    </button>
                  }
                />
              </div>

              <label className="flex items-center gap-2.5 pt-1 text-xs font-bold text-neutral-700 dark:text-neutral-200 cursor-pointer select-none min-h-[36px]">
                <input
                  type="checkbox"
                  checked={includeEndDay}
                  onChange={(e) => setIncludeEndDay(e.target.checked)}
                  className="w-4 h-4 rounded accent-purple-600 shrink-0"
                />
                <span>{copy.includeHeadTail}</span>
              </label>

              {intervalResult?.isReverse && (
                <div className="px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/20 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                  {copy.reverseOrderNote}
                </div>
              )}
            </div>

            {/* Right Result Dashboard */}
            <div className={rightColClass}>
              <div className="p-4 sm:p-5 rounded-2xl bg-purple-500/[0.08] dark:bg-purple-500/10 border border-purple-500/20 space-y-3.5">
                <div className="flex items-baseline justify-between gap-3 flex-wrap">
                  <span className="text-xs text-neutral-600 dark:text-neutral-300 font-bold">
                    {ui.toolCalcDaysTotal}
                  </span>
                  <div className="text-3xl sm:text-4xl font-black font-mono tabular-nums text-purple-700 dark:text-purple-300">
                    {(intervalResult?.diffDays ?? 0).toLocaleString('en-US')}{' '}
                    <span className="text-sm font-bold">{ui.daysUnit}</span>
                  </div>
                </div>

                {/* Natural Span + Weeks & Days */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div className="px-3 py-2 rounded-xl bg-white dark:bg-[#1C1C1E] border border-purple-500/15 flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-neutral-500 dark:text-neutral-400">
                      {copy.naturalSpanLabel}
                    </span>
                    <span className="text-xs sm:text-sm font-black font-mono tabular-nums text-neutral-900 dark:text-neutral-100">
                      {intervalResult?.naturalYears ?? 0}
                      {copy.yearUnit} {intervalResult?.naturalMonths ?? 0}
                      {copy.monthUnit} {intervalResult?.naturalDays ?? 0}
                      {copy.dayUnit}
                    </span>
                  </div>

                  <div className="px-3 py-2 rounded-xl bg-white dark:bg-[#1C1C1E] border border-purple-500/15 flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-neutral-500 dark:text-neutral-400">
                      {isChinese ? '周数折算' : 'Weeks'}
                    </span>
                    <span className="text-xs sm:text-sm font-black font-mono tabular-nums text-neutral-900 dark:text-neutral-100">
                      {ui.toolCalcWeeksDays
                        .replace('{weeks}', String(intervalResult?.weeks ?? 0))
                        .replace('{days}', String(intervalResult?.remDays ?? 0))}
                    </span>
                  </div>
                </div>

                {/* Statutory Workdays vs Weekends & Holidays (Clickable to toggle breakdown) */}
                <div className="grid grid-cols-2 gap-2.5 pt-1 items-stretch">
                  <button
                    type="button"
                    onClick={() => setShowHolidayDetails((v) => !v)}
                    aria-expanded={showHolidayDetails}
                    className="p-3 rounded-xl bg-white dark:bg-[#1C1C1E] hover:bg-neutral-50 dark:hover:bg-[#2C2C2E] border border-emerald-500/20 text-center transition-all cursor-pointer active:scale-[0.98]"
                  >
                    <div className="text-[11px] font-bold text-neutral-500 dark:text-neutral-400">
                      {copy.statutoryWorkdays}
                    </div>
                    <div className="text-lg sm:text-xl font-black font-mono tabular-nums text-emerald-600 dark:text-emerald-400 mt-0.5">
                      {(intervalResult?.workdays ?? 0).toLocaleString('en-US')}{' '}
                      <span className="text-xs font-bold">{ui.daysUnit}</span>
                    </div>
                    {(intervalResult?.adjustedWorkdayCount ?? 0) > 0 && (
                      <div className="text-[10px] font-semibold font-mono tabular-nums text-amber-600 dark:text-amber-400 mt-0.5">
                        {isChinese
                          ? `含调休补班 ${intervalResult?.adjustedWorkdayCount} 天`
                          : `+${intervalResult?.adjustedWorkdayCount} makeup`}
                      </div>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowHolidayDetails((v) => !v)}
                    aria-expanded={showHolidayDetails}
                    className="p-3 rounded-xl bg-white dark:bg-[#1C1C1E] hover:bg-neutral-50 dark:hover:bg-[#2C2C2E] border border-blue-500/20 text-center transition-all cursor-pointer active:scale-[0.98]"
                  >
                    <div className="text-[11px] font-bold text-neutral-500 dark:text-neutral-400">
                      {copy.weekendAndHolidays}
                    </div>
                    <div className="text-lg sm:text-xl font-black font-mono tabular-nums text-blue-600 dark:text-blue-400 mt-0.5">
                      {(intervalResult?.offDays ?? 0).toLocaleString('en-US')}{' '}
                      <span className="text-xs font-bold">{ui.daysUnit}</span>
                    </div>
                    {(intervalResult?.statutoryOffCount ?? 0) > 0 && (
                      <div className="text-[10px] font-semibold font-mono tabular-nums text-blue-600/80 dark:text-blue-300/80 mt-0.5">
                        {isChinese
                          ? `含法定休假 ${intervalResult?.statutoryOffCount} 天`
                          : `${intervalResult?.statutoryOffCount} statutory`}
                      </div>
                    )}
                  </button>
                </div>

                {/* Expandable Toggle Hint & Holiday Breakdown Panel */}
                <div className="pt-1 border-t border-purple-500/15">
                  <button
                    type="button"
                    onClick={() => setShowHolidayDetails((v) => !v)}
                    className="w-full flex items-center justify-between gap-2 py-1 text-[11px] font-bold text-purple-700 dark:text-purple-300 hover:opacity-80 cursor-pointer"
                  >
                    <span>
                      {showHolidayDetails ? copy.tapToHideHolidays : copy.tapToViewHolidays}
                      {groupedHolidaySpans.length > 0 && (
                        <span className="ms-1.5 font-mono tabular-nums opacity-75">
                          ({intervalResult?.holidaysInRange.length ?? 0})
                        </span>
                      )}
                    </span>
                    {showHolidayDetails ? (
                      <ChevronUp className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                    )}
                  </button>

                  {showHolidayDetails && (
                    <div className="mt-2 p-3 rounded-xl bg-white/85 dark:bg-neutral-900/80 border border-neutral-200/70 dark:border-neutral-700/60 space-y-2 max-h-56 overflow-y-auto">
                      <div className="text-[11px] font-bold text-neutral-500 dark:text-neutral-400">
                        {copy.holidayDetailsTitle} ({intervalResult?.effectiveStartYmd} ~ {intervalResult?.effectiveEndYmd})
                      </div>

                      {groupedHolidaySpans.length === 0 ? (
                        <div className="text-xs text-neutral-500 dark:text-neutral-400 py-1">
                          {copy.noStatutoryEntries}
                        </div>
                      ) : (
                        <div className="space-y-1.5">
                          {groupedHolidaySpans.map((span, idx) => (
                            <div
                              key={`${span.startDate}-${span.name}-${idx}`}
                              className="flex items-center justify-between gap-2 text-xs py-1 border-b last:border-b-0 border-neutral-100 dark:border-neutral-800"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-bold shrink-0 ${
                                    span.isOffDay
                                      ? 'bg-blue-500/15 text-blue-700 dark:text-blue-300'
                                      : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                  }`}
                                >
                                  {span.isOffDay ? copy.holidayBadgeOff : copy.holidayBadgeWork}
                                </span>
                                <span className="font-bold text-neutral-800 dark:text-neutral-200 truncate">
                                  {span.name}
                                </span>
                              </div>
                              <span className="font-mono tabular-nums text-[11px] text-neutral-500 dark:text-neutral-400 shrink-0">
                                {span.startDate === span.endDate
                                  ? span.startDate
                                  : `${span.startDate} ~ ${span.endDate} (${span.count}${ui.daysUnit})`}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}

                      {intervalResult?.hasFallbackYears && (
                        <div className="text-[10px] text-neutral-400 pt-1">
                          {copy.fallbackYearHint}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ================= TAB 2: 日期推算 ================= */}
        {subTab === 'offset' && (
          <div className={dualColGridClass}>
            {/* Left Input Card */}
            <div
              className={`${leftColClass} p-4 rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] shadow-xs`}
            >
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-black/[0.06] dark:border-white/[0.08]">
                <span className="text-sm font-black text-indigo-600 dark:text-indigo-400 flex items-center gap-1.5 truncate">
                  <Clock className="w-4 h-4 shrink-0" />
                  <span className="truncate">{ui.toolCalcOffsetTitle}</span>
                </span>
                <span className="text-[10px] font-mono tabular-nums text-neutral-400 shrink-0">
                  0–{MAX_OFFSET_DAYS}
                </span>
              </div>

              <CompactYmdPicker
                idPrefix="calc-offset-base"
                label={copy.offsetBaseLabel}
                value={offsetBaseDate}
                onChange={setOffsetBaseDate}
                accent="indigo"
                actionButton={
                  <button
                    type="button"
                    onClick={() => setOffsetBaseDate(getLocalTodayYmd())}
                    className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline px-1.5 py-0.5 rounded-md hover:bg-indigo-500/10 transition-colors cursor-pointer shrink-0"
                  >
                    {copy.setToday}
                  </button>
                }
              />

              <div className="space-y-1.5">
                <label
                  htmlFor="calc-offset-days-input"
                  className="text-xs font-bold text-neutral-600 dark:text-neutral-300"
                >
                  {copy.offsetDaysLabel}
                </label>
                <input
                  id="calc-offset-days-input"
                  type="text"
                  inputMode="numeric"
                  value={offsetDaysInput}
                  onChange={(e) => {
                    const digits = e.target.value.replace(/\D/g, '').slice(0, 4);
                    setOffsetDaysInput(digits);
                    if (digits === '') {
                      setOffsetDays(0);
                      return;
                    }
                    const clamped = sanitizeOffsetDays(digits);
                    setOffsetDays(clamped);
                    if (String(clamped) !== digits && Number(digits) > MAX_OFFSET_DAYS) {
                      setOffsetDaysInput(String(clamped));
                    }
                  }}
                  onBlur={() => {
                    const safe = sanitizeOffsetDays(offsetDaysInput);
                    setOffsetDays(safe);
                    setOffsetDaysInput(String(safe));
                  }}
                  placeholder="0"
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] text-base sm:text-sm font-bold font-mono tabular-nums text-neutral-900 dark:text-neutral-100 focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 transition-all"
                />
              </div>

              {/* Preset Days Pills */}
              <div className="grid grid-cols-5 gap-1.5 w-full">
                {[7, 15, 30, 60, 100].map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => {
                      setOffsetDays(d);
                      setOffsetDaysInput(String(d));
                    }}
                    className={`text-xs px-1.5 py-1.5 rounded-xl border cursor-pointer font-mono tabular-nums text-center truncate min-w-0 transition-colors ${
                      offsetDays === d
                        ? 'bg-indigo-600 text-white border-indigo-600 font-bold shadow-2xs'
                        : 'bg-[#F2F2F7] dark:bg-[#2C2C2E] border-black/[0.05] dark:border-white/[0.08] text-neutral-700 dark:text-neutral-200 hover:border-indigo-400'
                    }`}
                  >
                    {d}
                    {ui.wcDaysShort}
                  </button>
                ))}
              </div>

              {/* Direction Switcher */}
              <div className="grid grid-cols-2 gap-1 p-1 rounded-full bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.04] dark:border-white/[0.08] w-full">
                <button
                  type="button"
                  onClick={() => setOffsetDirection('forward')}
                  className={`px-2 py-1.5 rounded-full text-xs text-center truncate min-w-0 cursor-pointer transition-all ${
                    offsetDirection === 'forward'
                      ? 'bg-white dark:bg-[#1C1C1E] text-indigo-700 dark:text-indigo-300 font-bold shadow-sm'
                      : 'text-neutral-600 dark:text-neutral-400 font-semibold'
                  }`}
                >
                  {copy.offsetForwardBtn}
                </button>
                <button
                  type="button"
                  onClick={() => setOffsetDirection('backward')}
                  className={`px-2 py-1.5 rounded-full text-xs text-center truncate min-w-0 cursor-pointer transition-all ${
                    offsetDirection === 'backward'
                      ? 'bg-white dark:bg-[#1C1C1E] text-indigo-700 dark:text-indigo-300 font-bold shadow-sm'
                      : 'text-neutral-600 dark:text-neutral-400 font-semibold'
                  }`}
                >
                  {copy.offsetBackwardBtn}
                </button>
              </div>

              <label className="flex items-center gap-2.5 pt-0.5 text-xs font-bold text-neutral-700 dark:text-neutral-200 cursor-pointer select-none min-h-[36px]">
                <input
                  type="checkbox"
                  checked={workdaysOnly}
                  onChange={(e) => setWorkdaysOnly(e.target.checked)}
                  className="w-4 h-4 rounded accent-indigo-600 shrink-0"
                />
                <span>{copy.offsetWorkdaysOnly}</span>
              </label>
            </div>

            {/* Right Result Dashboard */}
            <div className={rightColClass}>
              <div className="p-4 sm:p-5 rounded-2xl bg-indigo-500/[0.08] dark:bg-indigo-500/10 border border-indigo-500/20 space-y-3.5">
                <div className="flex items-start justify-between gap-2 flex-wrap">
                  <span className="text-xs text-indigo-600 dark:text-indigo-400 font-bold pt-1">
                    {t.countdownTargetDate}
                  </span>
                  <div className="text-end">
                    <div className="text-2xl sm:text-3xl font-black font-mono tabular-nums text-indigo-700 dark:text-indigo-300 tracking-tight">
                      {offsetCalcResult?.targetDateStr}
                    </div>
                    <div className="mt-1 inline-flex items-center gap-1.5 flex-wrap justify-end">
                      <span className="px-2 py-0.5 rounded-md bg-white/80 dark:bg-neutral-800 text-xs font-bold text-neutral-700 dark:text-neutral-200">
                        {offsetCalcResult ? formatWeekdayLabel(offsetCalcResult.weekdayIdx) : ''}
                      </span>
                      {offsetCalcResult?.statutoryBadge && (
                        <span
                          className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${
                            offsetCalcResult.statutoryBadge.isOffDay
                              ? 'bg-blue-500/15 text-blue-700 dark:text-blue-300'
                              : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                          }`}
                        >
                          {offsetCalcResult.statutoryBadge.name} ·{' '}
                          {offsetCalcResult.statutoryBadge.isOffDay
                            ? copy.holidayBadgeOff
                            : copy.holidayBadgeWork}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {isChinese && offsetCalcResult && (
                  <div className="p-3 rounded-xl bg-white/80 dark:bg-neutral-900/65 border border-indigo-500/15 space-y-1.5">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-sm font-black text-neutral-800 dark:text-neutral-100">
                        {offsetCalcResult.lunarMonthDay}
                      </span>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {offsetCalcResult.solarTerm && (
                          <span className="px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[11px] font-bold">
                            {offsetCalcResult.solarTerm}
                          </span>
                        )}
                        {offsetCalcResult.festival && (
                          <span className="px-2 py-0.5 rounded-md bg-rose-500/15 text-rose-600 dark:text-rose-300 text-[11px] font-bold">
                            {offsetCalcResult.festival}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="text-xs font-mono text-neutral-500 dark:text-neutral-400">
                      {offsetCalcResult.fullGanZhi}
                    </div>
                    {(offsetCalcResult.yi || offsetCalcResult.ji) && (
                      <div className="text-[11px] text-neutral-500 dark:text-neutral-400 pt-1 border-t border-neutral-200/60 dark:border-neutral-800 flex flex-col gap-0.5">
                        {offsetCalcResult.yi && (
                          <span className="truncate">
                            <span className="font-bold text-emerald-600 dark:text-emerald-400 me-1">宜</span>
                            {offsetCalcResult.yi}
                          </span>
                        )}
                        {offsetCalcResult.ji && (
                          <span className="truncate">
                            <span className="font-bold text-rose-600 dark:text-rose-400 me-1">忌</span>
                            {offsetCalcResult.ji}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {offsetCalcResult?.clampedAtBounds && (
                  <div className="text-[11px] font-semibold text-amber-700 dark:text-amber-300 bg-amber-500/10 border border-amber-500/20 rounded-xl px-3 py-1.5">
                    {copy.offsetBoundWarning}
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleAddOffsetToCalendar}
                  className={`w-full min-h-[44px] py-2.5 px-4 rounded-full text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 cursor-pointer shadow-xs active:scale-[0.98] transition-all ${
                    offsetAdded
                      ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                      : 'bg-indigo-600 hover:bg-indigo-700 text-white'
                  }`}
                >
                  {offsetAdded ? (
                    <>
                      <Check className="w-4 h-4" />
                      <span>{copy.addedToSchedule}</span>
                    </>
                  ) : (
                    <>
                      <CalendarPlus className="w-4 h-4" />
                      <span>{copy.addToSchedule}</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ================= TAB 3: 年龄换算 ================= */}
        {subTab === 'age' && (
          <div className={dualColGridClass}>
            {/* Left Input Card */}
            <div
              className={`${leftColClass} p-4 rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] shadow-xs`}
            >
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-black/[0.06] dark:border-white/[0.08]">
                <span className="text-sm font-black text-rose-600 dark:text-rose-400 flex items-center gap-1.5 truncate">
                  <Gift className="w-4 h-4 shrink-0" />
                  <span className="truncate">{ui.toolCalcAgeTitle}</span>
                </span>
              </div>

              <CompactYmdPicker
                idPrefix="calc-age-birth"
                label={ui.toolCalcBirthdayInput}
                value={birthDateInput}
                onChange={setBirthDateInput}
                accent="rose"
              />

              {ageCalcResult?.isFutureBirth && (
                <div className="px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/20 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                  {copy.futureBirthHint}
                </div>
              )}

              {/* Dual-Calendar Birthday Reminder Card */}
              <div className="pt-2 border-t border-black/[0.06] dark:border-white/[0.08] space-y-2.5">
                <div className="grid grid-cols-2 gap-1 p-1 rounded-full bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.04] dark:border-white/[0.08]">
                  <button
                    type="button"
                    onClick={() => setReminderCalendarType('solar')}
                    className={`py-1.5 px-2 rounded-full text-xs transition-all cursor-pointer truncate ${
                      reminderCalendarType === 'solar'
                        ? 'bg-white dark:bg-[#1C1C1E] text-rose-600 dark:text-rose-300 font-bold shadow-sm'
                        : 'text-neutral-600 dark:text-neutral-400 font-semibold'
                    }`}
                  >
                    {copy.solarBdayOption}
                  </button>
                  <button
                    type="button"
                    onClick={() => setReminderCalendarType('lunar')}
                    className={`py-1.5 px-2 rounded-full text-xs transition-all cursor-pointer truncate ${
                      reminderCalendarType === 'lunar'
                        ? 'bg-white dark:bg-[#1C1C1E] text-rose-600 dark:text-rose-300 font-bold shadow-sm'
                        : 'text-neutral-600 dark:text-neutral-400 font-semibold'
                    }`}
                  >
                    {copy.lunarBdayOption}
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleAddBirthdayReminder}
                  className={`w-full min-h-[44px] py-2.5 px-4 rounded-full text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 cursor-pointer shadow-xs active:scale-[0.98] transition-all ${
                    birthdayReminderAdded === reminderCalendarType
                      ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                      : 'bg-rose-600 hover:bg-rose-700 text-white'
                  }`}
                >
                  {birthdayReminderAdded === reminderCalendarType ? (
                    <>
                      <Check className="w-4 h-4" />
                      <span>{copy.addedBirthdayReminder}</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-4 h-4" />
                      <span>{copy.addBirthdayReminder}</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Right Result Dashboard */}
            <div className={rightColClass}>
              <div className="grid grid-cols-2 gap-3 text-center items-stretch">
                <div className="p-3.5 rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] shadow-xs">
                  <div className="text-xs text-neutral-500 dark:text-neutral-400 font-bold">
                    {copy.actualAgeLabel}
                  </div>
                  <div className="text-3xl font-black font-mono tabular-nums text-rose-600 dark:text-rose-400 mt-1">
                    {ageCalcResult?.zhouSui ?? 0}
                  </div>
                </div>

                <div className="p-3.5 rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] shadow-xs">
                  <div className="text-xs text-neutral-500 dark:text-neutral-400 font-bold">
                    {copy.nominalAgeLabel}
                  </div>
                  <div className="text-3xl font-black font-mono tabular-nums text-neutral-900 dark:text-neutral-100 mt-1">
                    {ageCalcResult?.xuSui ?? 0}
                  </div>
                  <div className="text-[10px] text-neutral-400 mt-0.5 truncate">
                    {copy.nominalAgeHint}
                  </div>
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-rose-500/[0.08] dark:bg-rose-500/10 border border-rose-500/20 space-y-3">
                {/* Living Days & Cultural Profile */}
                <div className="grid grid-cols-3 gap-2 text-center items-stretch">
                  <div className="p-2.5 rounded-xl bg-white dark:bg-[#1C1C1E]">
                    <div className="text-[11px] text-neutral-500 dark:text-neutral-400 font-semibold">
                      {ui.toolCalcDaysAgo}
                    </div>
                    <div className="text-sm sm:text-base font-black font-mono tabular-nums text-blue-600 dark:text-blue-400 mt-0.5">
                      {(ageCalcResult?.livingDays ?? 0).toLocaleString('en-US')} {ui.wcDaysShort}
                    </div>
                  </div>

                  <div className="p-2.5 rounded-xl bg-white dark:bg-[#1C1C1E]">
                    <div className="text-[11px] text-neutral-500 dark:text-neutral-400 font-semibold">
                      {copy.birthZodiacPrefix}
                    </div>
                    <div className="text-sm sm:text-base font-black text-neutral-800 dark:text-neutral-100 mt-0.5 truncate">
                      {ageCalcResult?.zodiac || '—'}
                    </div>
                  </div>

                  <div className="p-2.5 rounded-xl bg-white dark:bg-[#1C1C1E]">
                    <div className="text-[11px] text-neutral-500 dark:text-neutral-400 font-semibold">
                      {ui.toolCalcZodiacLabel}
                    </div>
                    <div className="text-xs sm:text-sm font-bold text-neutral-800 dark:text-neutral-100 mt-1 truncate">
                      {ageCalcResult?.sign.symbol} {ageCalcResult?.sign.name}
                    </div>
                  </div>
                </div>

                {/* Next Gregorian & Next Lunar Birthdays */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-stretch">
                  <div className="p-3 rounded-xl bg-white dark:bg-[#1C1C1E] border border-rose-500/15 space-y-1 flex flex-col justify-between">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-neutral-500 dark:text-neutral-400">
                        {copy.nextSolarBday}
                      </span>
                      <span className="text-sm font-black font-mono tabular-nums text-amber-600 dark:text-amber-400">
                        {ageCalcResult?.nextSolarBirthday.daysLeft === 0
                          ? copy.todayTag
                          : `${ageCalcResult?.nextSolarBirthday.daysLeft ?? 0} ${ui.wcDaysShort}`}
                      </span>
                    </div>
                    <div className="text-xs font-mono tabular-nums font-bold text-neutral-800 dark:text-neutral-200">
                      {ageCalcResult?.nextSolarBirthday.dateStr}
                    </div>
                    {ageCalcResult?.nextSolarBirthday.usedFeb28Fallback && (
                      <div className="text-[10px] text-amber-600 dark:text-amber-400 font-medium">
                        {copy.feb29FallbackHint}
                      </div>
                    )}
                  </div>

                  <div className="p-3 rounded-xl bg-white dark:bg-[#1C1C1E] border border-rose-500/15 space-y-1 flex flex-col justify-between">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-neutral-500 dark:text-neutral-400">
                        {copy.nextLunarBday}
                      </span>
                      <span className="text-sm font-black font-mono tabular-nums text-rose-600 dark:text-rose-400">
                        {ageCalcResult?.nextLunarBirthday.daysLeft === 0
                          ? copy.todayTag
                          : `${ageCalcResult?.nextLunarBirthday.daysLeft ?? 0} ${ui.wcDaysShort}`}
                      </span>
                    </div>
                    <div className="text-xs font-mono tabular-nums font-bold text-neutral-800 dark:text-neutral-200 truncate">
                      {ageCalcResult?.nextLunarBirthday.dateStr}{' '}
                      <span className="text-neutral-500 dark:text-neutral-400 font-sans font-semibold">
                        ({ageCalcResult?.nextLunarBirthday.lunarLabel})
                      </span>
                    </div>
                    {(ageCalcResult?.nextLunarBirthday.usedDay29Fallback ||
                      ageCalcResult?.nextLunarBirthday.usedLeapFallback) && (
                      <div className="text-[10px] text-rose-600 dark:text-rose-400 font-medium">
                        {ageCalcResult.nextLunarBirthday.usedDay29Fallback
                          ? copy.day29FallbackHint
                          : copy.leapFallbackHint}
                      </div>
                    )}
                  </div>
                </div>

                {isChinese && ageCalcResult && (
                  <div className="text-xs text-neutral-600 dark:text-neutral-300 font-mono text-center pt-2 border-t border-rose-500/15 truncate">
                    {copy.birthLunarPrefix}：
                    <span className="font-bold text-neutral-900 dark:text-neutral-100">
                      {ageCalcResult.lunarBirth}
                    </span>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
