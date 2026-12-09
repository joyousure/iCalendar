import { Language } from '../types/calendar';
import { getWeekdayNames, parseDate } from './dateUtils';
import type {
  AccountingBudgetIdbRecord,
  AccountingTransactionIdbRecord,
} from './offlineDb';

export type AccountingTxType = 'expense' | 'income';

export interface AccountingRecord {
  id: string;
  type: AccountingTxType;
  amountCents: number; // Canonical integer cents (分)
  amount: number; // Derived Yuan for backward compatibility
  category: string;
  account: string;
  date: string; // Local YYYY-MM-DD
  note: string;
  createdAt?: number;
  updatedAt?: number;
}

export interface AccountingBudgetConfig {
  defaultCents: number;
  monthOverrides: Record<string, number>;
}

export interface CategoryVisualMeta {
  key: string;
  color: string;
  bgClass: string;
  textClass: string;
  defaultType: AccountingTxType;
}

export const DEFAULT_BUDGET_CENTS = 800000; // ¥8,000.00
export const MIN_AMOUNT_CENTS = 1; // ¥0.01
export const MAX_AMOUNT_CENTS = 9999999999; // ¥99,999,999.99

export const CANONICAL_CATEGORIES: CategoryVisualMeta[] = [
  {
    key: '餐饮美食',
    color: '#D97757',
    bgClass: 'bg-[#D97757]/12 dark:bg-[#D97757]/20',
    textClass: 'text-[#C25D3F] dark:text-[#EE9B7F]',
    defaultType: 'expense',
  },
  {
    key: '交通出行',
    color: '#5B7C99',
    bgClass: 'bg-[#5B7C99]/12 dark:bg-[#5B7C99]/20',
    textClass: 'text-[#486680] dark:text-[#8FB0CC]',
    defaultType: 'expense',
  },
  {
    key: '居家生活',
    color: '#6B8E78',
    bgClass: 'bg-[#6B8E78]/12 dark:bg-[#6B8E78]/20',
    textClass: 'text-[#4F725C] dark:text-[#8FB99E]',
    defaultType: 'expense',
  },
  {
    key: '购物消费',
    color: '#B07289',
    bgClass: 'bg-[#B07289]/12 dark:bg-[#B07289]/20',
    textClass: 'text-[#96556E] dark:text-[#D598AE]',
    defaultType: 'expense',
  },
  {
    key: '医疗健康',
    color: '#4F8A8B',
    bgClass: 'bg-[#4F8A8B]/12 dark:bg-[#4F8A8B]/20',
    textClass: 'text-[#3B7172] dark:text-[#7BB7B8]',
    defaultType: 'expense',
  },
  {
    key: '休闲娱乐',
    color: '#C8964B',
    bgClass: 'bg-[#C8964B]/12 dark:bg-[#C8964B]/20',
    textClass: 'text-[#A67630] dark:text-[#E2B46E]',
    defaultType: 'expense',
  },
  {
    key: '教育学习',
    color: '#66739E',
    bgClass: 'bg-[#66739E]/12 dark:bg-[#66739E]/20',
    textClass: 'text-[#4E5A84] dark:text-[#96A3CF]',
    defaultType: 'expense',
  },
  {
    key: '工资奖金',
    color: '#3E8E63',
    bgClass: 'bg-[#3E8E63]/12 dark:bg-[#3E8E63]/20',
    textClass: 'text-[#2D754E] dark:text-[#6CC092]',
    defaultType: 'income',
  },
  {
    key: '理财收益',
    color: '#B38B4D',
    bgClass: 'bg-[#B38B4D]/12 dark:bg-[#B38B4D]/20',
    textClass: 'text-[#8F6C34] dark:text-[#D8B275]',
    defaultType: 'income',
  },
  {
    key: '其他',
    color: '#7A7F85',
    bgClass: 'bg-[#7A7F85]/12 dark:bg-[#7A7F85]/20',
    textClass: 'text-[#5C6166] dark:text-[#A9AEB5]',
    defaultType: 'expense',
  },
];

const LEGACY_CATEGORY_MAP: Record<string, string> = {
  日用生活: '居家生活',
  数码设备: '购物消费',
  文娱休闲: '休闲娱乐',
  薪资报酬: '工资奖金',
  投资理财: '理财收益',
  Dining: '餐饮美食',
  Transit: '交通出行',
  Daily: '居家生活',
  Tech: '购物消费',
  Leisure: '休闲娱乐',
  Salary: '工资奖金',
  Investment: '理财收益',
};

export function getCategoryVisualMeta(category: string): CategoryVisualMeta {
  const canonical = LEGACY_CATEGORY_MAP[category] || category;
  return (
    CANONICAL_CATEGORIES.find((c) => c.key === canonical) ||
    CANONICAL_CATEGORIES[CANONICAL_CATEGORIES.length - 1]
  );
}

export const CANONICAL_ACCOUNTS = [
  '微信支付',
  '支付宝',
  '银行储蓄卡',
  '信用卡',
  '现金',
] as const;

export function isCreditCardAccount(account: string): boolean {
  return /信用卡|Credit\s*Card|貸記|貸记/i.test(account);
}

// -------------------------------------------------------------
// Local Timezone Date Lock (Never use .toISOString().slice(0, 10))
// -------------------------------------------------------------

export function getLocalTodayStr(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getLocalMonthKey(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function shiftMonthKey(monthKey: string, deltaMonths: number): string {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey);
  const base = match
    ? new Date(Number(match[1]), Number(match[2]) - 1, 1)
    : new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  base.setMonth(base.getMonth() + deltaMonths);
  return getLocalMonthKey(base);
}

export function getTrailingMonthKeys(anchorMonthKey: string, count = 6): string[] {
  const match = /^(\d{4})-(\d{2})$/.exec(anchorMonthKey);
  const year = match ? Number(match[1]) : new Date().getFullYear();
  const monthIdx = match ? Number(match[2]) - 1 : new Date().getMonth();
  const keys: string[] = [];
  for (let i = count - 1; i >= 0; i -= 1) {
    const d = new Date(year, monthIdx - i, 1);
    keys.push(getLocalMonthKey(d));
  }
  return keys;
}

export function getRemainingDaysInCurrentMonth(now: Date = new Date()): number {
  const daysInMon = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  return Math.max(1, daysInMon - now.getDate() + 1);
}

export function formatLedgerDateHeader(dateStr: string, lang: Language): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr;
  const d = parseDate(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  const weekdays = getWeekdayNames(lang, 0);
  const weekday = weekdays[d.getDay()] || '';
  return weekday ? `${dateStr} ${weekday}` : dateStr;
}

// -------------------------------------------------------------
// Banking Integer Cent (分) Arithmetic & Formatting Engine
// -------------------------------------------------------------

export function yuanToCents(val: number | string): number {
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return 0;
    const rounded = Math.round(val * 100);
    return Object.is(rounded, -0) || rounded === 0 ? 0 : rounded;
  }
  const cleaned = val.replace(/[¥￥$,\s]/g, '').trim();
  if (!cleaned) return 0;
  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed)) return 0;
  const rounded = Math.round(parsed * 100);
  return Object.is(rounded, -0) || rounded === 0 ? 0 : rounded;
}

export function centsToYuan(cents: number): number {
  if (!Number.isFinite(cents) || cents === 0) return 0;
  const safe = Math.round(cents);
  return safe === 0 ? 0 : safe / 100;
}

export function formatCents(
  cents: number,
  options?: {
    signed?: boolean;
    currencySymbol?: boolean;
    grouping?: boolean;
    decimals?: boolean;
  }
): string {
  const safe = Number.isFinite(cents) ? Math.round(cents) : 0;
  const normalized = safe === 0 ? 0 : safe;
  const abs = Math.abs(normalized);
  const yuanInt = Math.floor(abs / 100);
  const fenPart = String(abs % 100).padStart(2, '0');
  const useGrouping = options?.grouping !== false;
  const intText = useGrouping ? yuanInt.toLocaleString('en-US') : String(yuanInt);
  const showDecimals = options?.decimals !== false;
  const numText = showDecimals ? `${intText}.${fenPart}` : intText;
  const sym = options?.currencySymbol === false ? '' : '¥';

  if (normalized < 0) {
    return `-${sym}${numText}`;
  }
  if (options?.signed && normalized > 0) {
    return `+${sym}${numText}`;
  }
  return `${sym}${numText}`;
}

export function sanitizeAccountingDecimalInput(raw: string): string {
  const stripped = raw.replace(/[¥￥$,\s，]/g, '').replace(/[^\d.]/g, '');
  if (!stripped) return '';
  const firstDot = stripped.indexOf('.');
  if (firstDot === -1) {
    const trimmed = stripped.replace(/^0+(?=\d)/, '');
    return trimmed.slice(0, 8);
  }
  const intRaw = stripped.slice(0, firstDot).replace(/^0+(?=\d)/, '') || '0';
  const decRaw = stripped
    .slice(firstDot + 1)
    .replace(/\./g, '')
    .slice(0, 2);
  return `${intRaw.slice(0, 8)}.${decRaw}`;
}

// -------------------------------------------------------------
// Budget Inheritance & Risk Alert Computation
// -------------------------------------------------------------

export interface ResolvedBudgetState {
  monthKey: string;
  budgetCents: number;
  source: 'override' | 'default' | 'all';
  hasBudget: boolean;
  usedPct: number;
  barWidthPct: number;
  tier: 'unset' | 'safe' | 'warning' | 'overspent';
  remainingCents: number;
  isCurrentMonth: boolean;
  dailyAllowanceCents: number;
  savingsRatePct: number | null;
}

export function resolveEffectiveBudgetCents(
  monthKey: string,
  config: AccountingBudgetConfig
): { budgetCents: number; source: 'override' | 'default' | 'all' } {
  if (monthKey === 'ALL') {
    return { budgetCents: 0, source: 'all' };
  }
  if (Object.prototype.hasOwnProperty.call(config.monthOverrides, monthKey)) {
    const override = config.monthOverrides[monthKey];
    return {
      budgetCents: typeof override === 'number' && Number.isFinite(override) && override >= 0 ? Math.round(override) : 0,
      source: 'override',
    };
  }
  return {
    budgetCents: Number.isFinite(config.defaultCents) && config.defaultCents >= 0 ? Math.round(config.defaultCents) : 0,
    source: 'default',
  };
}

export function computeBudgetMetrics(
  monthKey: string,
  config: AccountingBudgetConfig,
  expenseCents: number,
  incomeCents: number,
  now: Date = new Date()
): ResolvedBudgetState {
  const { budgetCents, source } = resolveEffectiveBudgetCents(monthKey, config);
  const currentMonthKey = getLocalMonthKey(now);
  const isCurrentMonth = monthKey === currentMonthKey;

  if (monthKey === 'ALL' || budgetCents <= 0) {
    const savingsRatePct =
      incomeCents > 0
        ? Math.round(((incomeCents - expenseCents) / incomeCents) * 100)
        : null;
    return {
      monthKey,
      budgetCents: 0,
      source,
      hasBudget: false,
      usedPct: 0,
      barWidthPct: 0,
      tier: 'unset',
      remainingCents: 0,
      isCurrentMonth,
      dailyAllowanceCents: 0,
      savingsRatePct,
    };
  }

  const rawPct = (expenseCents / budgetCents) * 100;
  const usedPct = Math.round(rawPct);
  const barWidthPct = Math.min(100, Math.max(0, rawPct));
  const remainingCents = budgetCents - expenseCents;
  const tier: 'safe' | 'warning' | 'overspent' =
    rawPct > 100 ? 'overspent' : rawPct >= 80 ? 'warning' : 'safe';

  const remDays = getRemainingDaysInCurrentMonth(now);
  const dailyAllowanceCents =
    isCurrentMonth && remainingCents > 0 ? Math.round(remainingCents / remDays) : 0;

  let savingsRatePct: number | null = null;
  if (!isCurrentMonth) {
    if (incomeCents > 0) {
      savingsRatePct = Math.round(((incomeCents - expenseCents) / incomeCents) * 100);
    } else if (budgetCents > 0) {
      savingsRatePct = Math.round(((budgetCents - expenseCents) / budgetCents) * 100);
    }
  }

  return {
    monthKey,
    budgetCents,
    source,
    hasBudget: true,
    usedPct,
    barWidthPct,
    tier,
    remainingCents,
    isCurrentMonth,
    dailyAllowanceCents,
    savingsRatePct,
  };
}

// -------------------------------------------------------------
// Record Normalization & IndexedDB Serialization
// -------------------------------------------------------------

export function normalizeAccountingRecord(raw: Partial<AccountingRecord> & Record<string, unknown>): AccountingRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : `acc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const type: AccountingTxType = raw.type === 'income' ? 'income' : 'expense';
  const rawCents =
    typeof raw.amountCents === 'number' && Number.isFinite(raw.amountCents)
      ? Math.round(raw.amountCents)
      : typeof raw.amount === 'number' && Number.isFinite(raw.amount)
      ? Math.round(raw.amount * 100)
      : 0;
  if (rawCents <= 0) return null;
  const today = getLocalTodayStr();
  const dateStr = typeof raw.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.date) ? raw.date : today;
  const category = typeof raw.category === 'string' && raw.category.trim() ? raw.category.trim() : '其他';
  const account = typeof raw.account === 'string' && raw.account.trim() ? raw.account.trim() : '微信支付';
  const note = typeof raw.note === 'string' && raw.note.trim() ? raw.note.trim() : category;
  const createdAt = typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt) ? raw.createdAt : Date.now();
  const updatedAt = typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt) ? raw.updatedAt : createdAt;

  return {
    id,
    type,
    amountCents: rawCents,
    amount: centsToYuan(rawCents),
    category,
    account,
    date: dateStr,
    note,
    createdAt,
    updatedAt,
  };
}

export function toIdbTransactionRecord(rec: AccountingRecord): AccountingTransactionIdbRecord {
  const now = Date.now();
  return {
    id: rec.id,
    type: rec.type,
    amountCents: rec.amountCents,
    amount: centsToYuan(rec.amountCents),
    category: rec.category,
    account: rec.account,
    date: rec.date,
    monthKey: rec.date.slice(0, 7),
    note: rec.note,
    createdAt: rec.createdAt || now,
    updatedAt: rec.updatedAt || now,
  };
}

export function parseBudgetRowsToConfig(
  rows: AccountingBudgetIdbRecord[],
  legacyDefaultYuan?: number | null
): AccountingBudgetConfig {
  let defaultCents =
    typeof legacyDefaultYuan === 'number' && Number.isFinite(legacyDefaultYuan) && legacyDefaultYuan >= 0
      ? Math.round(legacyDefaultYuan * 100)
      : DEFAULT_BUDGET_CENTS;
  const monthOverrides: Record<string, number> = {};

  for (const row of rows) {
    if (!row || typeof row.id !== 'string') continue;
    const cents = typeof row.amountCents === 'number' && Number.isFinite(row.amountCents) && row.amountCents >= 0
      ? Math.round(row.amountCents)
      : null;
    if (cents === null) continue;
    if (row.id === 'default') {
      defaultCents = cents;
    } else if (row.id.startsWith('month:')) {
      const mKey = row.monthKey || row.id.slice(6);
      if (/^\d{4}-\d{2}$/.test(mKey)) {
        monthOverrides[mKey] = cents;
      }
    }
  }

  return { defaultCents, monthOverrides };
}

// -------------------------------------------------------------
// Smart Bank SMS / WeChat / Alipay Bill Paste Parser
// -------------------------------------------------------------

export interface ParsedBillDraft {
  matched: boolean;
  type: AccountingTxType;
  amountStr: string;
  date: string;
  category: string;
  account: string;
  note: string;
}

export function parseSmartBillText(rawText: string, now: Date = new Date()): ParsedBillDraft {
  const today = getLocalTodayStr(now);
  const text = rawText.replace(/\r/g, ' ').replace(/\s+/g, ' ').trim();
  if (!text) {
    return {
      matched: false,
      type: 'expense',
      amountStr: '',
      date: today,
      category: '餐饮美食',
      account: '微信支付',
      note: '',
    };
  }

  // 1. Detect transaction direction
  const isIncome =
    /(?:收入|入账|到账|转入|收款|工资|奖金|代发|分红|返现|退款|理财收益|红包收款)/.test(text) &&
    !/(?:支出|消费|扣款|付款|刷卡|转出|代扣)/.test(text);
  const type: AccountingTxType = isIncome ? 'income' : 'expense';

  // 2. Strip interference numbers (tail digits, card numbers, account balances, order/ref numbers, verification codes)
  const sanitizedForAmount = text
    .replace(/(?:尾号|后四位|卡号|账号)[为:：\s*]*[\d*]+/g, ' ')
    .replace(/(?:账户)?(?:可用)?(?:余额|剩余额度|可用额度|授信额度)[为:：\s]*(?:人民币|RMB|CNY|¥|￥)?\s*[0-9,]+(?:\.\d{1,2})?元?/gi, ' ')
    .replace(/(?:流水号|订单号|交易号|参考号|验证码|单号)[:：\s]*[A-Za-z0-9-]+/gi, ' ')
    .replace(/\d{4}[-年/]\d{1,2}[-月/]\d{1,2}[日]?/g, ' ')
    .replace(/\d{1,2}月\d{1,2}日/g, ' ')
    .replace(/\d{1,2}:\d{2}(?::\d{2})?/g, ' ');

  // 3. Prefer post-action transaction amount, fallback to currency-prefixed number
  let amountStr = '';
  const actionAmountMatch = sanitizedForAmount.match(
    /(?:支出|消费|扣款|付款|支付|刷卡|转出|代扣|入账|收入|收款|到账|转入|返现|退款|金额|共计|实付|合计)\s*[:：]?\s*(?:人民币|RMB|CNY|¥|￥)?\s*([0-9][0-9,]*(?:\.\d{1,2})?)/i
  );
  const currencyAmountMatch = sanitizedForAmount.match(
    /(?:人民币|RMB|CNY|¥|￥)\s*([0-9][0-9,]*(?:\.\d{1,2})?)|([0-9][0-9,]*(?:\.\d{1,2})?)\s*元/i
  );
  const rawNumToken =
    actionAmountMatch?.[1] ||
    currencyAmountMatch?.[1] ||
    currencyAmountMatch?.[2] ||
    sanitizedForAmount.match(/\b([1-9]\d{0,7}(?:\.\d{1,2})?|0\.\d{1,2})\b/)?.[1] ||
    '';

  if (rawNumToken) {
    const cleanNum = sanitizeAccountingDecimalInput(rawNumToken);
    const cents = yuanToCents(cleanNum);
    if (cents >= MIN_AMOUNT_CENTS && cents <= MAX_AMOUNT_CENTS) {
      amountStr = cleanNum;
    }
  }

  // 4. Extract local date
  let date = today;
  const fullDateMatch = text.match(/(\d{4})[-年/](\d{1,2})[-月/](\d{1,2})/);
  const shortDateMatch = text.match(/(\d{1,2})[-月/](\d{1,2})[日号]?/);
  if (fullDateMatch) {
    const y = Number(fullDateMatch[1]);
    const m = Number(fullDateMatch[2]);
    const d = Number(fullDateMatch[3]);
    if (y >= 2000 && y <= 2099 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      date = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  } else if (shortDateMatch) {
    const y = now.getFullYear();
    const m = Number(shortDateMatch[1]);
    const d = Number(shortDateMatch[2]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      date = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  } else if (/昨日|昨天/.test(text)) {
    const yest = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    date = getLocalTodayStr(yest);
  }

  // 5. Match payment account
  let account = '微信支付';
  if (/信用卡|贷记卡|白金卡|招行卡信用/.test(text)) {
    account = '信用卡';
  } else if (/支付宝|花呗|余额宝/.test(text)) {
    account = '支付宝';
  } else if (/微信|财付通|WeChat/i.test(text)) {
    account = '微信支付';
  } else if (/储蓄卡|借记卡|银行|工行|建行|农行|中行|招行|交行|邮储|招商|工商|建设|农业/.test(text)) {
    account = '银行储蓄卡';
  } else if (/现金/.test(text)) {
    account = '现金';
  }

  // 6. Match category
  let category = type === 'income' ? '工资奖金' : '其他';
  if (type === 'income') {
    if (/理财|基金|利息|分红|收益|红利|余额宝|股票/.test(text)) category = '理财收益';
    else if (/工资|薪酬|薪资|代发|奖金|绩效|年终|津贴|报销/.test(text)) category = '工资奖金';
    else category = '其他';
  } else {
    if (/星巴克|瑞幸|美团|饿了么|肯德基|麦当劳|海底捞|奶茶|喜茶|霸王茶姬|餐饮|餐厅|食堂|早餐|午餐|晚餐|外卖|咖啡|火锅|面馆/.test(text)) {
      category = '餐饮美食';
    } else if (/滴滴|高德|打车|出租|地铁|公交|12306|高铁|火车|机票|航班|加油|中石化|中石油|高速|ETC|停车|单车|出行/.test(text)) {
      category = '交通出行';
    } else if (/水费|电费|燃气|物业|房租|宽带|话费|联通|移动|电信|超市|盒马|山姆|沃尔玛|永辉|菜市场|家居|宜家/.test(text)) {
      category = '居家生活';
    } else if (/淘宝|天猫|京东|拼多多|唯品会|苹果|Apple|数码|服饰|购物|商场|百货|亚马逊/.test(text)) {
      category = '购物消费';
    } else if (/医院|药店|药房|体检|诊所|挂号|医保|口腔|眼科|医疗/.test(text)) {
      category = '医疗健康';
    } else if (/电影|影院|猫眼|大麦|游戏|腾讯视频|爱奇艺|网易云|QQ音乐|会员|旅游|门票|酒店|KTV/.test(text)) {
      category = '休闲娱乐';
    } else if (/学费|书店|图书|课程|考试|报名费|培训|教育|学习/.test(text)) {
      category = '教育学习';
    }
  }

  // 7. Extract concise merchant / memo
  const merchantMatch = text.match(/(?:商户|对方账户|收款方|交易对象|门店|商品说明|在)\s*[:：]?\s*([^\s,，。；;()（）]{2,20})/);
  const bankPrefixMatch = text.match(/【([^】]{2,12})】/);
  let note = merchantMatch?.[1] || '';
  if (!note) {
    const cleanedSummary = text
      .replace(/【[^】]+】/g, '')
      .replace(/您尾号\d+的?(?:储蓄卡|信用卡|借记卡|账户)?/g, '')
      .replace(/余额[^\s,，。]+/g, '')
      .trim()
      .slice(0, 24);
    note = bankPrefixMatch ? `${bankPrefixMatch[1]} · ${cleanedSummary}` : cleanedSummary;
  }

  return {
    matched: Boolean(amountStr),
    type,
    amountStr,
    date,
    category,
    account,
    note: note.slice(0, 48),
  };
}

// -------------------------------------------------------------
// CSV Injection-Proof Export & Clipboard Statement Formatter
// -------------------------------------------------------------

/**
 * Escapes commas/quotes/newlines and neutralizes CSV formula injection
 * (`=`, `+`, `-`, `@`, tab, CR) by prefixing an apostrophe `'`.
 */
export function sanitizeCsvCell(raw: string | number): string {
  const str = String(raw ?? '');
  const trimmedLeading = str.replace(/^[\s\uFEFF\xA0]+/, '');
  const neutralized = /^[=+\-@\t\r]/.test(trimmedLeading) ? `'${str}` : str;
  const escaped = neutralized.replace(/"/g, '""');
  return `"${escaped}"`;
}

export function buildAccountingCsvContent(
  records: AccountingRecord[],
  labels: {
    date: string;
    type: string;
    category: string;
    account: string;
    amount: string;
    note: string;
    expense: string;
    income: string;
  }
): string {
  const header = [
    labels.date,
    labels.type,
    labels.category,
    labels.account,
    labels.amount,
    labels.note,
  ]
    .map((h) => sanitizeCsvCell(h))
    .join(',');

  const lines = records.map((r) =>
    [
      sanitizeCsvCell(r.date),
      sanitizeCsvCell(r.type === 'expense' ? labels.expense : labels.income),
      sanitizeCsvCell(r.category),
      sanitizeCsvCell(r.account),
      centsToYuan(r.amountCents).toFixed(2),
      sanitizeCsvCell(r.note || r.category),
    ].join(',')
  );

  return '\uFEFF' + [header, ...lines].join('\r\n');
}

export function buildAccountingStatementText(
  records: AccountingRecord[],
  meta: {
    periodLabel: string;
    incomeCents: number;
    expenseCents: number;
    balanceCents: number;
  }
): string {
  const header = [
    `【记账对账单 · ${meta.periodLabel}】`,
    `收入：${formatCents(meta.incomeCents, { signed: true })}  |  支出：-${formatCents(meta.expenseCents)}  |  结余：${formatCents(meta.balanceCents, { signed: true })}`,
    `共 ${records.length} 笔明细：`,
    '────────────────────────',
  ];
  const rows = records.slice(0, 120).map((r) => {
    const sign = r.type === 'expense' ? '-' : '+';
    return `${r.date} | ${r.category} | ${r.account} | ${sign}${formatCents(r.amountCents)} | ${r.note}`;
  });
  if (records.length > 120) {
    rows.push(`... 其余 ${records.length - 120} 笔请使用导出 CSV 查看完整流水`);
  }
  return [...header, ...rows].join('\n');
}
