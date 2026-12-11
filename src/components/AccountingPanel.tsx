import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  Banknote,
  Briefcase,
  Car,
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardPaste,
  Copy,
  CreditCard,
  Download,
  FileText,
  GraduationCap,
  HeartPulse,
  Home,
  Pencil,
  PieChart,
  Plus,
  RotateCcw,
  Search,
  ShoppingBag,
  Smartphone,
  Sparkles,
  Trash2,
  TrendingUp,
  Utensils,
  Wallet,
  X,
} from 'lucide-react';
import { AppSettings } from '../types/calendar';
import { getExtraLabels } from '../utils/i18n';
import { readStorageJson, writeStorageJson } from '../utils/storage';
import { useSearchHistory } from '../utils/searchHistory';
import { SearchHistoryBar } from './SearchHistoryBar';
import { saveFileToDevice } from '../utils/fileTransfer';
import { copyTextToClipboardSafe } from '../utils/safeBackup';
import { BACK_PRIORITY, useSystemBackLayer } from '../utils/systemBack';
import { triggerHaptic } from '../utils/haptics';
import {
  deleteAccountingBudgetIdb,
  deleteAccountingTransactionIdb,
  loadAccountingBudgetsIdb,
  loadAccountingTransactionsIdb,
  putAccountingBudgetIdb,
  putAccountingTransactionIdb,
  replaceAllAccountingTransactionsIdb,
} from '../utils/offlineDb';
import {
  AccountingBudgetConfig,
  AccountingRecord,
  AccountingTxType,
  CANONICAL_ACCOUNTS,
  CANONICAL_CATEGORIES,
  DEFAULT_BUDGET_CENTS,
  MAX_AMOUNT_CENTS,
  MIN_AMOUNT_CENTS,
  buildAccountingCsvContent,
  buildAccountingStatementText,
  centsToYuan,
  computeBudgetMetrics,
  formatCents,
  formatLedgerDateHeader,
  getCategoryVisualMeta,
  getLocalMonthKey,
  getLocalTodayStr,
  getTrailingMonthKeys,
  isCreditCardAccount,
  normalizeAccountingRecord,
  parseBudgetRowsToConfig,
  parseSmartBillText,
  sanitizeAccountingDecimalInput,
  shiftMonthKey,
  toIdbTransactionRecord,
  yuanToCents,
} from '../utils/accountingEngine';

interface AccountingPanelProps {
  settings: AppSettings;
  showToast: (msg: string) => void;
  onClose: () => void;
}

type AccountFilterChip = 'all' | 'expense' | 'income' | string;

interface UndoDeleteState {
  record: AccountingRecord;
  remainingSec: number;
}

const CategoryIcon: React.FC<{ category: string; className?: string }> = ({
  category,
  className = 'w-4 h-4',
}) => {
  const meta = getCategoryVisualMeta(category);
  switch (meta.key) {
    case '餐饮美食':
      return <Utensils className={className} />;
    case '交通出行':
      return <Car className={className} />;
    case '居家生活':
      return <Home className={className} />;
    case '购物消费':
      return <ShoppingBag className={className} />;
    case '医疗健康':
      return <HeartPulse className={className} />;
    case '休闲娱乐':
      return <Sparkles className={className} />;
    case '教育学习':
      return <GraduationCap className={className} />;
    case '工资奖金':
      return <Briefcase className={className} />;
    case '理财收益':
      return <TrendingUp className={className} />;
    default:
      return <Award className={className} />;
  }
};

const AccountMiniIcon: React.FC<{ account: string; className?: string }> = ({
  account,
  className = 'w-3.5 h-3.5',
}) => {
  if (isCreditCardAccount(account)) return <CreditCard className={className} />;
  if (/微信|支付宝/.test(account)) return <Smartphone className={className} />;
  if (/现金/.test(account)) return <Banknote className={className} />;
  return <Wallet className={className} />;
};

export const AccountingPanel: React.FC<AccountingPanelProps> = ({
  settings,
  showToast,
  onClose,
}) => {
  const ui = getExtraLabels(settings.language);
  const hapticsEnabled = settings.enableHaptics !== false;
  const todayStr = getLocalTodayStr();
  const currentMonthKey = getLocalMonthKey();

  // -------------------------------------------------------------
  // Unified IndexedDB + Legacy localStorage State & Hydration
  // -------------------------------------------------------------
  const [records, setRecords] = useState<AccountingRecord[]>(() => {
    const legacy = readStorageJson<unknown[]>(
      'tools_accounting_v1',
      (val): val is unknown[] => Array.isArray(val)
    );
    if (!legacy) return [];
    return legacy
      .map((item) =>
        item && typeof item === 'object'
          ? normalizeAccountingRecord(item as Record<string, unknown>)
          : null
      )
      .filter((r): r is AccountingRecord => r !== null);
  });

  const [budgetConfig, setBudgetConfig] = useState<AccountingBudgetConfig>(() => {
    const legacyBudget = readStorageJson<number>(
      'tools_monthly_budget_v1',
      (val): val is number => typeof val === 'number' && Number.isFinite(val) && val >= 0
    );
    return {
      defaultCents:
        typeof legacyBudget === 'number'
          ? Math.round(legacyBudget * 100)
          : DEFAULT_BUDGET_CENTS,
      monthOverrides: {},
    };
  });

  const hydrateFromIdb = useCallback(async () => {
    const [idbTxRows, idbBudgetRows] = await Promise.all([
      loadAccountingTransactionsIdb(),
      loadAccountingBudgetsIdb(),
    ]);

    if (idbTxRows.length > 0) {
      const normalized = idbTxRows
        .map((r) => normalizeAccountingRecord(r as unknown as Record<string, unknown>))
        .filter((r): r is AccountingRecord => r !== null);
      setRecords(normalized);
      writeStorageJson(
        'tools_accounting_v1',
        normalized.map((r) => ({
          id: r.id,
          type: r.type,
          amount: r.amount,
          amountCents: r.amountCents,
          category: r.category,
          account: r.account,
          date: r.date,
          note: r.note,
        }))
      );
    } else {
      const legacy = readStorageJson<unknown[]>(
        'tools_accounting_v1',
        (val): val is unknown[] => Array.isArray(val)
      );
      if (legacy && legacy.length > 0) {
        const migrated = legacy
          .map((item) =>
            item && typeof item === 'object'
              ? normalizeAccountingRecord(item as Record<string, unknown>)
              : null
          )
          .filter((r): r is AccountingRecord => r !== null);
        if (migrated.length > 0) {
          setRecords(migrated);
          void replaceAllAccountingTransactionsIdb(migrated.map(toIdbTransactionRecord));
        }
      }
    }

    const legacyBudget = readStorageJson<number>(
      'tools_monthly_budget_v1',
      (val): val is number => typeof val === 'number' && Number.isFinite(val) && val >= 0
    );

    if (idbBudgetRows.length > 0) {
      const parsedCfg = parseBudgetRowsToConfig(idbBudgetRows, legacyBudget);
      setBudgetConfig(parsedCfg);
      writeStorageJson('tools_monthly_budget_v1', centsToYuan(parsedCfg.defaultCents));
    } else {
      const initDefaultCents =
        typeof legacyBudget === 'number'
          ? Math.round(legacyBudget * 100)
          : DEFAULT_BUDGET_CENTS;
      void putAccountingBudgetIdb({
        id: 'default',
        amountCents: initDefaultCents,
        updatedAt: Date.now(),
      });
    }
  }, []);

  useEffect(() => {
    void hydrateFromIdb();
    const onRestored = () => {
      void hydrateFromIdb();
    };
    window.addEventListener('app-data-restored', onRestored);
    return () => window.removeEventListener('app-data-restored', onRestored);
  }, [hydrateFromIdb]);

  // -------------------------------------------------------------
  // Filter, Search & Panel State
  // -------------------------------------------------------------
  const [selectedMonth, setSelectedMonth] = useState<string>(currentMonthKey);
  const [filterChip, setFilterChip] = useState<AccountFilterChip>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const searchHistory = useSearchHistory('accounting');
  const [subPanel, setSubPanel] = useState<'records' | 'analytics'>('records');
  const [analyticsType, setAnalyticsType] = useState<AccountingTxType>('expense');

  // Export Menu Popover
  const [isExportMenuOpen, setIsExportMenuOpen] = useState(false);

  // Budget Editor Sheet
  const [isBudgetSheetOpen, setIsBudgetSheetOpen] = useState(false);
  const [budgetInputStr, setBudgetInputStr] = useState('');

  // Bottom Sheet Add/Edit Drawer
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [editingRecordId, setEditingRecordId] = useState<string | null>(null);
  const [draftType, setDraftType] = useState<AccountingTxType>('expense');
  const [draftAmountStr, setDraftAmountStr] = useState('');
  const [draftDate, setDraftDate] = useState(todayStr);
  const [draftCategory, setDraftCategory] = useState<string>(CANONICAL_CATEGORIES[0].key);
  const [draftAccount, setDraftAccount] = useState<string>(CANONICAL_ACCOUNTS[0]);
  const [draftNote, setDraftNote] = useState('');
  const [showSmartPaste, setShowSmartPaste] = useState(false);
  const [smartPasteText, setSmartPasteText] = useState('');
  const [drawerDragOffsetY, setDrawerDragOffsetY] = useState(0);
  const grabTouchStartYRef = useRef<number | null>(null);

  // 3-Second Delete Undo Bar
  const [undoDelete, setUndoDelete] = useState<UndoDeleteState | null>(null);
  const undoDeleteTimerRef = useRef<number | null>(null);
  const undoDeleteTickRef = useRef<number | null>(null);

  const clearUndoDeleteTimers = useCallback(() => {
    if (undoDeleteTimerRef.current !== null) {
      window.clearTimeout(undoDeleteTimerRef.current);
      undoDeleteTimerRef.current = null;
    }
    if (undoDeleteTickRef.current !== null) {
      window.clearInterval(undoDeleteTickRef.current);
      undoDeleteTickRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => clearUndoDeleteTimers();
  }, [clearUndoDeleteTimers]);

  // Unique System Back Layers for Overlay Drawers
  useSystemBackLayer(
    isExportMenuOpen,
    () => setIsExportMenuOpen(false),
    BACK_PRIORITY.MENU_POPOVER,
    'accounting-export-menu'
  );
  useSystemBackLayer(
    isBudgetSheetOpen,
    () => setIsBudgetSheetOpen(false),
    BACK_PRIORITY.INNER_OVERLAY,
    'accounting-budget-sheet'
  );
  useSystemBackLayer(
    isDrawerOpen,
    () => {
      setIsDrawerOpen(false);
      setDrawerDragOffsetY(0);
    },
    BACK_PRIORITY.INNER_OVERLAY,
    'accounting-entry-drawer'
  );

  // -------------------------------------------------------------
  // Available Months & Integer-Cent Aggregations
  // -------------------------------------------------------------
  const availableMonths = useMemo(() => {
    const set = new Set<string>([currentMonthKey]);
    for (let i = 1; i <= 5; i += 1) {
      set.add(shiftMonthKey(currentMonthKey, -i));
    }
    records.forEach((r) => {
      if (r.date && r.date.length >= 7) {
        set.add(r.date.slice(0, 7));
      }
    });
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [records, currentMonthKey]);

  const monthRecords = useMemo(() => {
    if (selectedMonth === 'ALL') return records;
    return records.filter((r) => r.date.startsWith(selectedMonth));
  }, [records, selectedMonth]);

  const { totalExpenseCents, totalIncomeCents, monthBalanceCents } = useMemo(() => {
    let exp = 0;
    let inc = 0;
    for (const r of monthRecords) {
      if (r.type === 'expense') exp += r.amountCents;
      else inc += r.amountCents;
    }
    return {
      totalExpenseCents: exp,
      totalIncomeCents: inc,
      monthBalanceCents: inc - exp,
    };
  }, [monthRecords]);

  const budgetMetrics = useMemo(
    () =>
      computeBudgetMetrics(
        selectedMonth,
        budgetConfig,
        totalExpenseCents,
        totalIncomeCents
      ),
    [selectedMonth, budgetConfig, totalExpenseCents, totalIncomeCents]
  );

  // Filtered & Reverse-Chronological Daily Grouped Records
  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return monthRecords
      .filter((r) => {
        if (filterChip === 'all') return true;
        if (filterChip === 'expense') return r.type === 'expense';
        if (filterChip === 'income') return r.type === 'income';
        return r.account === filterChip;
      })
      .filter((r) => {
        if (!q) return true;
        return (
          r.category.toLowerCase().includes(q) ||
          r.account.toLowerCase().includes(q) ||
          r.note.toLowerCase().includes(q) ||
          r.date.includes(q)
        );
      })
      .sort(
        (a, b) =>
          b.date.localeCompare(a.date) ||
          (b.createdAt || 0) - (a.createdAt || 0) ||
          b.id.localeCompare(a.id)
      );
  }, [monthRecords, filterChip, searchQuery]);

  const dailyGroups = useMemo(() => {
    const map = new Map<
      string,
      { date: string; expenseCents: number; incomeCents: number; items: AccountingRecord[] }
    >();
    for (const r of filteredRecords) {
      let group = map.get(r.date);
      if (!group) {
        group = { date: r.date, expenseCents: 0, incomeCents: 0, items: [] };
        map.set(r.date, group);
      }
      if (r.type === 'expense') group.expenseCents += r.amountCents;
      else group.incomeCents += r.amountCents;
      group.items.push(r);
    }
    return Array.from(map.values()).sort((a, b) => b.date.localeCompare(a.date));
  }, [filteredRecords]);

  // -------------------------------------------------------------
  // Analytics Computations (Category Donut, Account Spend & Credit Card, 6-Month Trend)
  // -------------------------------------------------------------
  const categoryBreakdown = useMemo(() => {
    const totals = new Map<string, number>();
    let sumCents = 0;
    for (const r of monthRecords) {
      if (r.type !== analyticsType) continue;
      totals.set(r.category, (totals.get(r.category) || 0) + r.amountCents);
      sumCents += r.amountCents;
    }
    const sorted = Array.from(totals.entries())
      .map(([name, amountCents]) => ({
        name,
        amountCents,
        pct: sumCents > 0 ? Math.round((amountCents / sumCents) * 100) : 0,
        exactRatio: sumCents > 0 ? amountCents / sumCents : 0,
        color: getCategoryVisualMeta(name).color,
      }))
      .sort((a, b) => b.amountCents - a.amountCents);
    return { items: sorted, sumCents };
  }, [monthRecords, analyticsType]);

  const accountStats = useMemo(() => {
    const map = new Map<string, { incomeCents: number; expenseCents: number; count: number }>();
    for (const acc of CANONICAL_ACCOUNTS) {
      map.set(acc, { incomeCents: 0, expenseCents: 0, count: 0 });
    }
    for (const r of monthRecords) {
      const cur = map.get(r.account) || { incomeCents: 0, expenseCents: 0, count: 0 };
      if (r.type === 'income') cur.incomeCents += r.amountCents;
      else cur.expenseCents += r.amountCents;
      cur.count += 1;
      map.set(r.account, cur);
    }
    const list = Array.from(map.entries())
      .map(([account, v]) => ({
        account,
        incomeCents: v.incomeCents,
        expenseCents: v.expenseCents,
        netCents: v.incomeCents - v.expenseCents,
        count: v.count,
        isCreditCard: isCreditCardAccount(account),
      }))
      .filter((a) => a.count > 0 || a.isCreditCard)
      .sort((a, b) => b.expenseCents - a.expenseCents || b.count - a.count);

    const creditCardExpenseCents = list
      .filter((a) => a.isCreditCard)
      .reduce((sum, a) => sum + a.expenseCents, 0);

    const maxExpenseCents = Math.max(1, ...list.map((a) => a.expenseCents));
    return { list, creditCardExpenseCents, maxExpenseCents };
  }, [monthRecords]);

  const sixMonthTrend = useMemo(() => {
    const anchor = selectedMonth === 'ALL' ? currentMonthKey : selectedMonth;
    const keys = getTrailingMonthKeys(anchor, 6);
    const byMonth = new Map<string, { incomeCents: number; expenseCents: number }>();
    keys.forEach((k) => byMonth.set(k, { incomeCents: 0, expenseCents: 0 }));

    for (const r of records) {
      const m = r.date.slice(0, 7);
      const bucket = byMonth.get(m);
      if (!bucket) continue;
      if (r.type === 'income') bucket.incomeCents += r.amountCents;
      else bucket.expenseCents += r.amountCents;
    }

    const points = keys.map((k) => {
      const b = byMonth.get(k) || { incomeCents: 0, expenseCents: 0 };
      return {
        monthKey: k,
        label: `${k.slice(5)}月`,
        incomeCents: b.incomeCents,
        expenseCents: b.expenseCents,
        balanceCents: b.incomeCents - b.expenseCents,
      };
    });

    const maxFlowCents = Math.max(
      100,
      ...points.flatMap((p) => [p.incomeCents, p.expenseCents])
    );
    return { points, maxFlowCents };
  }, [records, selectedMonth, currentMonthKey]);

  // -------------------------------------------------------------
  // Persistence Helpers (React State + IDB + localStorage mirror)
  // -------------------------------------------------------------
  const syncLocalMirror = useCallback((nextList: AccountingRecord[]) => {
    writeStorageJson(
      'tools_accounting_v1',
      nextList.map((r) => ({
        id: r.id,
        type: r.type,
        amount: r.amount,
        amountCents: r.amountCents,
        category: r.category,
        account: r.account,
        date: r.date,
        note: r.note,
      }))
    );
  }, []);

  // -------------------------------------------------------------
  // Drawer Actions (Add / Edit / Delete + 3s Undo / Smart Paste)
  // -------------------------------------------------------------
  const openAddDrawer = () => {
    triggerHaptic('selection', hapticsEnabled);
    setEditingRecordId(null);
    setDraftType('expense');
    setDraftAmountStr('');
    const defaultDate =
      selectedMonth !== 'ALL' && selectedMonth !== currentMonthKey
        ? `${selectedMonth}-01`
        : getLocalTodayStr();
    setDraftDate(defaultDate);
    setDraftCategory(CANONICAL_CATEGORIES[0].key);
    setDraftAccount(CANONICAL_ACCOUNTS[0]);
    setDraftNote('');
    setShowSmartPaste(false);
    setSmartPasteText('');
    setDrawerDragOffsetY(0);
    setIsDrawerOpen(true);
  };

  const openEditDrawer = (rec: AccountingRecord) => {
    triggerHaptic('selection', hapticsEnabled);
    setEditingRecordId(rec.id);
    setDraftType(rec.type);
    setDraftAmountStr(centsToYuan(rec.amountCents).toFixed(2));
    setDraftDate(rec.date || getLocalTodayStr());
    setDraftCategory(rec.category || '其他');
    setDraftAccount(rec.account || '微信支付');
    setDraftNote(rec.note || '');
    setShowSmartPaste(false);
    setSmartPasteText('');
    setDrawerDragOffsetY(0);
    setIsDrawerOpen(true);
  };

  const closeDrawer = () => {
    setIsDrawerOpen(false);
    setDrawerDragOffsetY(0);
  };

  const handleSaveRecord = () => {
    const cleanStr = sanitizeAccountingDecimalInput(draftAmountStr);
    const cents = yuanToCents(cleanStr);
    if (cents < MIN_AMOUNT_CENTS || cents > MAX_AMOUNT_CENTS) {
      showToast('请输入 ¥0.01 ~ ¥99,999,999.99 之间的有效金额');
      return;
    }

    const cleanDate = /^\d{4}-\d{2}-\d{2}$/.test(draftDate)
      ? draftDate
      : getLocalTodayStr();
    const cleanNote = draftNote.trim() || draftCategory;
    const nowTs = Date.now();

    triggerHaptic('success', hapticsEnabled);

    if (editingRecordId) {
      let updatedRec: AccountingRecord | null = null;
      setRecords((prev) => {
        const next = prev.map((item) => {
          if (item.id !== editingRecordId) return item;
          updatedRec = {
            ...item,
            type: draftType,
            amountCents: cents,
            amount: centsToYuan(cents),
            category: draftCategory,
            account: draftAccount,
            date: cleanDate,
            note: cleanNote,
            updatedAt: nowTs,
          };
          return updatedRec;
        });
        syncLocalMirror(next);
        return next;
      });
      if (updatedRec) {
        void putAccountingTransactionIdb(toIdbTransactionRecord(updatedRec));
      }
      closeDrawer();
      showToast('已保存账单修改');
      return;
    }

    const created: AccountingRecord = {
      id: `acc-${nowTs}-${Math.random().toString(36).slice(2, 6)}`,
      type: draftType,
      amountCents: cents,
      amount: centsToYuan(cents),
      category: draftCategory,
      account: draftAccount,
      date: cleanDate,
      note: cleanNote,
      createdAt: nowTs,
      updatedAt: nowTs,
    };

    setRecords((prev) => {
      const next = [created, ...prev];
      syncLocalMirror(next);
      return next;
    });
    void putAccountingTransactionIdb(toIdbTransactionRecord(created));

    // Switch month view cleanly if user logged a record into another month while viewing a specific month
    if (selectedMonth !== 'ALL' && cleanDate.slice(0, 7) !== selectedMonth) {
      setSelectedMonth(cleanDate.slice(0, 7));
    }

    closeDrawer();
    const typeLabel = draftType === 'expense' ? '支出' : '收入';
    showToast(`记账成功：${typeLabel} ${formatCents(cents)}`);
  };

  const handleDeleteFromDrawer = () => {
    if (!editingRecordId) return;
    const target = records.find((r) => r.id === editingRecordId);
    if (!target) return;

    triggerHaptic('selection', hapticsEnabled);
    setRecords((prev) => {
      const next = prev.filter((r) => r.id !== target.id);
      syncLocalMirror(next);
      return next;
    });
    void deleteAccountingTransactionIdb(target.id);
    closeDrawer();

    clearUndoDeleteTimers();
    setUndoDelete({ record: target, remainingSec: 3 });
    undoDeleteTickRef.current = window.setInterval(() => {
      setUndoDelete((prev) =>
        prev ? { ...prev, remainingSec: Math.max(1, prev.remainingSec - 1) } : null
      );
    }, 1000);
    undoDeleteTimerRef.current = window.setTimeout(() => {
      clearUndoDeleteTimers();
      setUndoDelete(null);
    }, 3000);
  };

  const handleUndoDelete = () => {
    if (!undoDelete) return;
    const restored = undoDelete.record;
    clearUndoDeleteTimers();
    setUndoDelete(null);
    triggerHaptic('success', hapticsEnabled);

    setRecords((prev) => {
      if (prev.some((r) => r.id === restored.id)) return prev;
      const next = [restored, ...prev];
      syncLocalMirror(next);
      return next;
    });
    void putAccountingTransactionIdb(toIdbTransactionRecord(restored));
    showToast(`已撤回删除：${restored.category} ${formatCents(restored.amountCents)}`);
  };

  // Smart SMS / Bill Paste Handler
  const handleRunSmartParse = (textToParse: string) => {
    const parsed = parseSmartBillText(textToParse);
    setDraftType(parsed.type);
    if (parsed.amountStr) setDraftAmountStr(parsed.amountStr);
    setDraftDate(parsed.date);
    setDraftCategory(parsed.category);
    setDraftAccount(parsed.account);
    if (parsed.note) setDraftNote(parsed.note);

    if (parsed.matched) {
      triggerHaptic('success', hapticsEnabled);
      setShowSmartPaste(false);
      showToast(`已识别：${parsed.category} ¥${parsed.amountStr} · ${parsed.account}`);
    } else {
      showToast('未检测到有效交易金额，请检查短信内容或手动输入');
    }
  };

  const handlePasteAndParseFromClipboard = async () => {
    if (navigator.clipboard?.readText) {
      try {
        const clip = await navigator.clipboard.readText();
        if (clip && clip.trim()) {
          setSmartPasteText(clip);
          handleRunSmartParse(clip);
          return;
        }
      } catch {
        // Fallback to opening manual paste box
      }
    }
    setShowSmartPaste(true);
  };

  // Grab-Handle-Only Swipe-Down Gesture for Drawer Close
  const handleGrabTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) return;
    grabTouchStartYRef.current = e.touches[0].clientY;
  };
  const handleGrabTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (grabTouchStartYRef.current === null || e.touches.length !== 1) return;
    const deltaY = Math.max(0, e.touches[0].clientY - grabTouchStartYRef.current);
    setDrawerDragOffsetY(deltaY);
  };
  const handleGrabTouchEnd = () => {
    if (grabTouchStartYRef.current === null) return;
    grabTouchStartYRef.current = null;
    if (drawerDragOffsetY >= 64) {
      closeDrawer();
    } else {
      setDrawerDragOffsetY(0);
    }
  };

  // -------------------------------------------------------------
  // Budget Sheet Actions (Global Default vs Current Month Override)
  // -------------------------------------------------------------
  const openBudgetSheet = () => {
    triggerHaptic('selection', hapticsEnabled);
    const activeYuan = centsToYuan(
      selectedMonth === 'ALL' ? budgetConfig.defaultCents : budgetMetrics.budgetCents
    );
    setBudgetInputStr(activeYuan > 0 ? String(activeYuan) : '0');
    setIsBudgetSheetOpen(true);
  };

  const saveBudgetAsDefault = (explicitCents?: number) => {
    const cents =
      explicitCents !== undefined
        ? explicitCents
        : yuanToCents(sanitizeAccountingDecimalInput(budgetInputStr));
    if (cents < 0 || cents > MAX_AMOUNT_CENTS) {
      showToast('请输入有效的预算金额');
      return;
    }
    const nowTs = Date.now();
    setBudgetConfig((prev) => {
      const nextOverrides = { ...prev.monthOverrides };
      if (selectedMonth !== 'ALL' && Object.prototype.hasOwnProperty.call(nextOverrides, selectedMonth)) {
        delete nextOverrides[selectedMonth];
      }
      return {
        defaultCents: cents,
        monthOverrides: nextOverrides,
      };
    });
    writeStorageJson('tools_monthly_budget_v1', centsToYuan(cents));
    void putAccountingBudgetIdb({
      id: 'default',
      amountCents: cents,
      updatedAt: nowTs,
    });
    if (selectedMonth !== 'ALL') {
      void deleteAccountingBudgetIdb(`month:${selectedMonth}`);
    }
    setIsBudgetSheetOpen(false);
    showToast(
      cents > 0
        ? `已将全局默认月预算设为 ${formatCents(cents, { decimals: false })}`
        : '已将全局默认月预算设为未设预算'
    );
  };

  const saveBudgetForCurrentMonthOnly = (explicitCents?: number) => {
    if (selectedMonth === 'ALL') {
      saveBudgetAsDefault(explicitCents);
      return;
    }
    const cents =
      explicitCents !== undefined
        ? explicitCents
        : yuanToCents(sanitizeAccountingDecimalInput(budgetInputStr));
    if (cents < 0 || cents > MAX_AMOUNT_CENTS) {
      showToast('请输入有效的预算金额');
      return;
    }
    const nowTs = Date.now();
    setBudgetConfig((prev) => ({
      ...prev,
      monthOverrides: {
        ...prev.monthOverrides,
        [selectedMonth]: cents,
      },
    }));
    void putAccountingBudgetIdb({
      id: `month:${selectedMonth}`,
      monthKey: selectedMonth,
      amountCents: cents,
      updatedAt: nowTs,
    });
    setIsBudgetSheetOpen(false);
    showToast(
      cents > 0
        ? `已将 ${selectedMonth} 预算单独设为 ${formatCents(cents, { decimals: false })}`
        : `已将 ${selectedMonth} 设为未设预算`
    );
  };

  const resetCurrentMonthOverride = () => {
    if (selectedMonth === 'ALL') return;
    setBudgetConfig((prev) => {
      const nextOverrides = { ...prev.monthOverrides };
      delete nextOverrides[selectedMonth];
      return { ...prev, monthOverrides: nextOverrides };
    });
    void deleteAccountingBudgetIdb(`month:${selectedMonth}`);
    setIsBudgetSheetOpen(false);
    showToast(`${selectedMonth} 已恢复继承全局默认预算`);
  };

  // -------------------------------------------------------------
  // Dual-Channel Export (Clipboard Statement + Safe CSV File)
  // -------------------------------------------------------------
  const handleCopyStatementToClipboard = async () => {
    setIsExportMenuOpen(false);
    if (filteredRecords.length === 0) {
      showToast('当前筛选暂无可复制的账单明细');
      return;
    }
    const text = buildAccountingStatementText(filteredRecords, {
      periodLabel: selectedMonth === 'ALL' ? '全部月份' : selectedMonth,
      incomeCents: totalIncomeCents,
      expenseCents: totalExpenseCents,
      balanceCents: monthBalanceCents,
    });
    const ok = await copyTextToClipboardSafe(text);
    showToast(ok ? '已一键复制对账单到剪贴板' : '复制受限，请尝试导出 CSV 文件');
  };

  const handleExportSafeCsv = () => {
    setIsExportMenuOpen(false);
    if (filteredRecords.length === 0) {
      showToast('当前筛选暂无可导出的账单明细');
      return;
    }
    const csv = buildAccountingCsvContent(filteredRecords, {
      date: '日期',
      type: '类型',
      category: ui.toolAccCategoryLabel || '分类',
      account: ui.toolAccAccountLabel || '账户',
      amount: '金额(元)',
      note: '备注',
      expense: '支出',
      income: '收入',
    });
    void saveFileToDevice(
      `ledger-${selectedMonth}.csv`,
      csv,
      'text/csv;charset=utf-8;'
    ).then((res) => {
      if (res.ok) {
        showToast('已导出防注入对账单 CSV');
      }
    });
  };

  // -------------------------------------------------------------
  // Filter Chips (Single Horizontal Scrollable Strip)
  // -------------------------------------------------------------
  const filterChips = useMemo(
    () => [
      { id: 'all', label: '全部' },
      { id: 'expense', label: '支出' },
      { id: 'income', label: '收入' },
      ...CANONICAL_ACCOUNTS.map((acc) => ({ id: acc, label: acc })),
    ],
    []
  );

  // -------------------------------------------------------------
  // Reusable UI Blocks (Summary Card, Analytics Charts, Daily Ledger)
  // -------------------------------------------------------------
  const hasModalOverlay = isDrawerOpen || isBudgetSheetOpen;

  const summaryCard = (
    <div className="p-3.5 sm:p-4 rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] shadow-xs space-y-3 shrink-0">
      {/* Top Bar: Month Switcher + Clickable Budget Capsule */}
      <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-black/[0.06] dark:border-white/[0.08]">
        <div className="flex items-center gap-1 min-w-0">
          <button
            type="button"
            onClick={() => {
              const base = selectedMonth === 'ALL' ? currentMonthKey : selectedMonth;
              setSelectedMonth(shiftMonthKey(base, -1));
            }}
            aria-label="上一月"
            className="w-7 h-7 rounded-lg bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] text-neutral-600 dark:text-neutral-300 flex items-center justify-center hover:bg-neutral-200/70 dark:hover:bg-white/15 cursor-pointer shrink-0 active:scale-95 transition-transform"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <select
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            aria-label="选择月份"
            className="px-2 py-1 rounded-lg bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] text-base sm:text-xs font-mono font-bold tabular-nums text-neutral-900 dark:text-neutral-100 cursor-pointer"
          >
            <option value="ALL">全部月份</option>
            {availableMonths.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => {
              const base = selectedMonth === 'ALL' ? currentMonthKey : selectedMonth;
              setSelectedMonth(shiftMonthKey(base, 1));
            }}
            aria-label="下一月"
            className="w-7 h-7 rounded-lg bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] text-neutral-600 dark:text-neutral-300 flex items-center justify-center hover:bg-neutral-200/70 dark:hover:bg-white/15 cursor-pointer shrink-0 active:scale-95 transition-transform"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <button
          type="button"
          onClick={openBudgetSheet}
          className="px-2.5 py-1 rounded-full bg-[#F2F2F7] dark:bg-[#2C2C2E] hover:bg-neutral-200/70 dark:hover:bg-white/15 border border-black/[0.06] dark:border-white/[0.08] text-[11px] font-mono font-semibold tabular-nums text-neutral-700 dark:text-neutral-200 flex items-center gap-1.5 cursor-pointer shrink-0 active:scale-95 transition-all"
        >
          <span className="text-neutral-500 dark:text-neutral-400">月预算</span>
          <span className="font-bold text-neutral-900 dark:text-white">
            {selectedMonth === 'ALL'
              ? formatCents(budgetConfig.defaultCents, { decimals: false })
              : budgetMetrics.hasBudget
              ? formatCents(budgetMetrics.budgetCents, { decimals: false })
              : '未设预算'}
          </span>
          {selectedMonth !== 'ALL' && (
            <span className="text-[10px] text-neutral-400">
              {budgetMetrics.source === 'override' ? '本月' : '默认'}
            </span>
          )}
          <Pencil className="w-3 h-3 text-neutral-400 shrink-0" />
        </button>
      </div>

      {/* 3-Column Bank Statement Metrics (Integer Cents + tabular-nums) */}
      <div className="grid grid-cols-3 gap-2 text-center">
        <div className="min-w-0">
          <div className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
            {selectedMonth === 'ALL' ? '累计收入' : '本月收入'}
          </div>
          <div className="text-base sm:text-lg font-black font-mono tabular-nums text-emerald-600 dark:text-emerald-400 truncate mt-0.5">
            {formatCents(totalIncomeCents, { signed: true })}
          </div>
        </div>
        <div className="min-w-0">
          <div className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
            {selectedMonth === 'ALL' ? '累计支出' : '本月支出'}
          </div>
          <div className="text-base sm:text-lg font-black font-mono tabular-nums text-rose-600 dark:text-rose-400 truncate mt-0.5">
            {totalExpenseCents > 0 ? `-${formatCents(totalExpenseCents)}` : formatCents(0)}
          </div>
        </div>
        <div className="min-w-0">
          <div className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
            本月结余
          </div>
          <div
            className={`text-base sm:text-lg font-black font-mono tabular-nums truncate mt-0.5 ${
              monthBalanceCents >= 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            {formatCents(monthBalanceCents, { signed: true })}
          </div>
        </div>
      </div>

      {/* Budget Progress Bar (Zero-Guard + 3-Color Risk + Current vs Historical Smart Status) */}
      {selectedMonth !== 'ALL' && (
        <div className="pt-1 space-y-1.5">
          {!budgetMetrics.hasBudget ? (
            <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-neutral-500 dark:text-neutral-400">
              <span>未设预算</span>
              <button
                type="button"
                onClick={openBudgetSheet}
                className="text-emerald-600 dark:text-emerald-400 font-semibold hover:underline cursor-pointer"
              >
                设置月度预算
              </button>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
                <span
                  className={`font-semibold ${
                    budgetMetrics.tier === 'overspent'
                      ? 'text-rose-600 dark:text-rose-400'
                      : budgetMetrics.tier === 'warning'
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-neutral-600 dark:text-neutral-300'
                  }`}
                >
                  预算已用 {budgetMetrics.usedPct}%
                  {budgetMetrics.tier === 'overspent' && ' · 超支警示'}
                </span>
                <span
                  className={`font-bold ${
                    budgetMetrics.tier === 'overspent'
                      ? 'text-rose-600 dark:text-rose-400'
                      : budgetMetrics.tier === 'warning'
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {budgetMetrics.isCurrentMonth ? (
                    budgetMetrics.remainingCents >= 0 ? (
                      `日均可用 ${formatCents(budgetMetrics.dailyAllowanceCents, { decimals: false })}`
                    ) : (
                      `已超支 ${formatCents(Math.abs(budgetMetrics.remainingCents))}`
                    )
                  ) : (
                    <>
                      {budgetMetrics.savingsRatePct !== null
                        ? `该月节余率 ${budgetMetrics.savingsRatePct}% · `
                        : ''}
                      {budgetMetrics.remainingCents >= 0
                        ? `节余 ${formatCents(budgetMetrics.remainingCents, { decimals: false })}`
                        : `超支 ${formatCents(Math.abs(budgetMetrics.remainingCents), { decimals: false })}`}
                    </>
                  )}
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-neutral-200/90 dark:bg-neutral-700/90 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    budgetMetrics.tier === 'overspent'
                      ? 'bg-rose-500'
                      : budgetMetrics.tier === 'warning'
                      ? 'bg-amber-500'
                      : 'bg-emerald-500'
                  }`}
                  style={{ width: `${budgetMetrics.barWidthPct}%` }}
                />
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );

  // SVG Donut Breakdown + Category Ranked Bars
  const donutRadius = 46;
  const donutCircumference = 2 * Math.PI * donutRadius;
  let donutOffsetAccum = 0;

  const categoryAnalyticsCard = (
    <div className="p-3.5 sm:p-4 rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] shadow-xs space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-bold text-neutral-800 dark:text-neutral-100">
          分类占比分析
        </span>
        <div className="grid grid-cols-2 gap-0.5 p-0.5 rounded-full bg-[#F2F2F7] dark:bg-[#2C2C2E] text-[11px]">
          <button
            type="button"
            onClick={() => setAnalyticsType('expense')}
            className={`px-2.5 py-0.5 rounded-full font-semibold cursor-pointer transition-all ${
              analyticsType === 'expense'
                ? 'bg-white dark:bg-[#1C1C1E] text-rose-600 dark:text-rose-400 shadow-2xs'
                : 'text-neutral-600 dark:text-neutral-300'
            }`}
          >
            支出
          </button>
          <button
            type="button"
            onClick={() => setAnalyticsType('income')}
            className={`px-2.5 py-0.5 rounded-full font-semibold cursor-pointer transition-all ${
              analyticsType === 'income'
                ? 'bg-white dark:bg-[#1C1C1E] text-emerald-600 dark:text-emerald-400 shadow-2xs'
                : 'text-neutral-600 dark:text-neutral-300'
            }`}
          >
            收入
          </button>
        </div>
      </div>

      {categoryBreakdown.items.length === 0 ? (
        <div className="py-6 text-center text-xs text-neutral-400">
          当前月份暂无{analyticsType === 'expense' ? '支出' : '收入'}分类数据
        </div>
      ) : (
        <div className="flex flex-col sm:flex-row items-center gap-4">
          {/* SVG Donut Ring */}
          <div className="relative w-32 h-32 shrink-0 flex items-center justify-center">
            <svg
              viewBox="0 0 120 120"
              className="w-full h-full -rotate-90 pointer-events-none"
              aria-hidden="true"
            >
              <circle
                cx="60"
                cy="60"
                r={donutRadius}
                fill="none"
                stroke="currentColor"
                className="text-neutral-200/80 dark:text-neutral-700/80"
                strokeWidth="14"
              />
              {categoryBreakdown.items.map((seg) => {
                const segLen = seg.exactRatio * donutCircumference;
                const strokeDasharray = `${Math.max(1.5, segLen)} ${donutCircumference}`;
                const strokeDashoffset = -donutOffsetAccum;
                donutOffsetAccum += segLen;
                return (
                  <circle
                    key={seg.name}
                    cx="60"
                    cy="60"
                    r={donutRadius}
                    fill="none"
                    stroke={seg.color}
                    strokeWidth="14"
                    strokeDasharray={strokeDasharray}
                    strokeDashoffset={strokeDashoffset}
                    strokeLinecap="butt"
                  />
                );
              })}
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-2">
              <span className="text-[10px] text-neutral-400 font-semibold">
                {analyticsType === 'expense' ? '总支出' : '总收入'}
              </span>
              <span className="text-xs font-black font-mono tabular-nums text-neutral-900 dark:text-neutral-100 truncate max-w-[84px]">
                {formatCents(categoryBreakdown.sumCents, { decimals: false })}
              </span>
            </div>
          </div>

          {/* Ranked Progress Bars */}
          <div className="flex-1 w-full space-y-2 min-w-0">
            {categoryBreakdown.items.map((cat) => (
              <div key={cat.name} className="space-y-1">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-bold text-neutral-800 dark:text-neutral-200 flex items-center gap-1.5 truncate">
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: cat.color }}
                    />
                    <span className="truncate">{cat.name}</span>
                  </span>
                  <span className="font-mono tabular-nums text-neutral-600 dark:text-neutral-300 shrink-0">
                    {formatCents(cat.amountCents)} ({cat.pct}%)
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-neutral-200/80 dark:bg-neutral-700/80 overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${Math.max(4, cat.pct)}%`,
                      backgroundColor: cat.color,
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );

  // Account Spending Comparison (Explicit Credit Card Highlight)
  const accountComparisonCard = (
    <div className="p-3.5 sm:p-4 rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] shadow-xs space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-bold text-neutral-800 dark:text-neutral-100">
          多账户消费对比
        </span>
        <span className="text-[11px] font-mono font-bold tabular-nums text-rose-600 dark:text-rose-400">
          {selectedMonth === 'ALL' ? '信用卡累计消费' : '本月信用卡消费'}{' '}
          {formatCents(accountStats.creditCardExpenseCents)}
        </span>
      </div>

      <div className="space-y-2">
        {accountStats.list.map((acc) => {
          const barPct =
            acc.expenseCents > 0
              ? Math.max(5, Math.round((acc.expenseCents / accountStats.maxExpenseCents) * 100))
              : 0;
          return (
            <div
              key={acc.account}
              className={`p-2.5 rounded-xl border transition-colors ${
                acc.isCreditCard
                  ? 'bg-amber-500/[0.06] dark:bg-amber-400/[0.08] border-amber-400/40 dark:border-amber-500/30'
                  : 'bg-[#F2F2F7]/70 dark:bg-[#2C2C2E]/80 border-black/[0.06] dark:border-white/[0.08]'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-1.5 min-w-0">
                  <AccountMiniIcon
                    account={acc.account}
                    className={`w-3.5 h-3.5 shrink-0 ${
                      acc.isCreditCard
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-neutral-500 dark:text-neutral-400'
                    }`}
                  />
                  <span className="font-bold text-neutral-900 dark:text-neutral-100 truncate">
                    {acc.account}
                  </span>
                  {acc.isCreditCard && (
                    <span className="text-[10px] font-bold text-amber-700 dark:text-amber-300 shrink-0">
                      重点还款关注
                    </span>
                  )}
                </div>
                <span className="font-mono font-bold tabular-nums text-neutral-800 dark:text-neutral-100 shrink-0">
                  支出 {formatCents(acc.expenseCents)}
                </span>
              </div>
              <div className="mt-1.5 flex items-center gap-2">
                <div className="flex-1 h-1.5 rounded-full bg-neutral-200/80 dark:bg-neutral-700/80 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${
                      acc.isCreditCard ? 'bg-amber-500' : 'bg-slate-500 dark:bg-slate-400'
                    }`}
                    style={{ width: `${barPct}%` }}
                  />
                </div>
                <span className="text-[10px] font-mono tabular-nums text-neutral-500 dark:text-neutral-400 shrink-0">
                  净额 {formatCents(acc.netCents, { signed: true })}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );

  // 6-Month Income / Expense / Balance Trend Chart (SVG)
  const sixMonthTrendCard = (
    <div className="p-3.5 sm:p-4 rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] shadow-xs space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-bold text-neutral-800 dark:text-neutral-100">
          近 6 个月收支与结余趋势
        </span>
        <div className="flex items-center gap-3 text-[10px] font-semibold text-neutral-500 dark:text-neutral-400">
          <span className="flex items-center gap-1">
            <span className="w-2 h-2 rounded-xs bg-emerald-500 inline-block" />
            收入
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2 h-2 rounded-xs bg-rose-500 inline-block" />
            支出
          </span>
        </div>
      </div>

      <div className="w-full overflow-x-auto no-scrollbar">
        <svg
          viewBox="0 0 360 128"
          className="w-full min-w-[280px] h-32 pointer-events-none"
          aria-hidden="true"
        >
          {/* Baseline */}
          <line
            x1="12"
            y1="92"
            x2="348"
            y2="92"
            stroke="currentColor"
            className="text-neutral-200 dark:text-neutral-700"
            strokeWidth="1"
          />
          {sixMonthTrend.points.map((pt, idx) => {
            const slotW = 336 / 6;
            const centerX = 12 + slotW * idx + slotW / 2;
            const incH = Math.round((pt.incomeCents / sixMonthTrend.maxFlowCents) * 72);
            const expH = Math.round((pt.expenseCents / sixMonthTrend.maxFlowCents) * 72);
            const barW = 11;
            const isSelected = pt.monthKey === selectedMonth;
            return (
              <g key={pt.monthKey}>
                <rect
                  x={centerX - barW - 1.5}
                  y={92 - Math.max(2, incH)}
                  width={barW}
                  height={Math.max(2, incH)}
                  rx="3"
                  fill={pt.incomeCents > 0 ? '#10B981' : 'rgba(16,185,129,0.2)'}
                />
                <rect
                  x={centerX + 1.5}
                  y={92 - Math.max(2, expH)}
                  width={barW}
                  height={Math.max(2, expH)}
                  rx="3"
                  fill={pt.expenseCents > 0 ? '#F43F5E' : 'rgba(244,63,94,0.2)'}
                />
                <text
                  x={centerX}
                  y="108"
                  textAnchor="middle"
                  fontSize="10"
                  fontWeight={isSelected ? '700' : '500'}
                  fill="currentColor"
                  className={
                    isSelected
                      ? 'text-neutral-900 dark:text-white'
                      : 'text-neutral-500 dark:text-neutral-400'
                  }
                >
                  {pt.label}
                </text>
                <text
                  x={centerX}
                  y="122"
                  textAnchor="middle"
                  fontSize="8.5"
                  fontFamily="ui-monospace, monospace"
                  fill="currentColor"
                  className={
                    pt.balanceCents >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-500'
                  }
                >
                  {pt.balanceCents === 0
                    ? '0'
                    : formatCents(pt.balanceCents, {
                        signed: true,
                        currencySymbol: false,
                        decimals: false,
                      })}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );

  // Daily Grouped Ledger Section
  const ledgerSection = (
    <div className="flex flex-col gap-2 min-h-0 flex-1">
      {/* Compact Search Bar */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const clean = searchQuery.trim();
          if (clean.length >= 2) searchHistory.recordQuery(clean);
        }}
        className="relative shrink-0"
      >
        <Search className="w-3.5 h-3.5 text-neutral-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          onBlur={() => {
            const clean = searchQuery.trim();
            if (clean.length >= 2) searchHistory.recordQuery(clean);
          }}
          placeholder="搜索分类、账户或备注"
          className="w-full ps-8 pe-8 py-2 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] text-base sm:text-xs text-neutral-900 dark:text-neutral-100 focus:outline-none focus:border-emerald-500"
        />
        {searchQuery && (
          <button
            type="button"
            onClick={() => setSearchQuery('')}
            aria-label="清除搜索"
            className="absolute end-2.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </form>

      <SearchHistoryBar
        history={searchHistory.history}
        language={settings.language}
        onSelectQuery={(q) => {
          setSearchQuery(q);
          searchHistory.recordQuery(q);
        }}
        onRemoveQuery={searchHistory.removeQuery}
        onClearHistory={searchHistory.clearHistory}
        compact
      />

      {/* Single-Row Horizontally Scrollable Filter Chips */}
      <div className="flex items-center gap-1.5 overflow-x-auto flex-nowrap no-scrollbar mask-fade-x pr-4 py-0.5 shrink-0">
        {filterChips.map((chip) => {
          const active = filterChip === chip.id;
          return (
            <button
              key={chip.id}
              type="button"
              onClick={() => setFilterChip(chip.id)}
              className={`px-3 py-1.5 rounded-full text-[11px] whitespace-nowrap shrink-0 border transition-all cursor-pointer active:scale-[0.98] ${
                active
                  ? 'bg-[var(--ios-accent)] text-white border-transparent font-bold shadow-2xs'
                  : 'bg-[#F2F2F7] dark:bg-[#2C2C2E] text-neutral-600 dark:text-neutral-300 border-black/[0.06] dark:border-white/[0.08] font-medium hover:bg-neutral-200/70 dark:hover:bg-white/15'
              }`}
            >
              {chip.label}
            </button>
          );
        })}
      </div>

      {/* Daily Grouped Ledger Rows (Zero Horizontal Swipe-to-Delete!) */}
      {dailyGroups.length === 0 ? (
        <div className="p-8 rounded-2xl bg-white dark:bg-[#1C1C1E] border border-dashed border-black/[0.1] dark:border-white/[0.12] text-center space-y-2">
          <Wallet className="w-7 h-7 text-neutral-300 dark:text-neutral-600 mx-auto" />
          <div className="text-xs font-semibold text-neutral-500 dark:text-neutral-400">
            {records.length === 0 ? '暂无记账记录，点击右下角「+」开始记账' : '当前筛选暂无匹配的流水明细'}
          </div>
        </div>
      ) : (
        <div className="space-y-3 touch-pan-y">
          {dailyGroups.map((group) => (
            <div
              key={group.date}
              className="rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] overflow-hidden shadow-xs ios-list-cv"
            >
              {/* Daily Group Header */}
              <div className="px-3.5 py-2 bg-[#F2F2F7]/80 dark:bg-[#2C2C2E]/70 border-b border-black/[0.06] dark:border-white/[0.08] flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
                <span className="font-bold text-neutral-700 dark:text-neutral-200 truncate">
                  {formatLedgerDateHeader(group.date, settings.language)}
                </span>
                <span className="text-neutral-500 dark:text-neutral-400 shrink-0">
                  {group.expenseCents > 0 && `当日支出 ${formatCents(group.expenseCents)}`}
                  {group.expenseCents > 0 && group.incomeCents > 0 && ' · '}
                  {group.incomeCents > 0 && `收入 ${formatCents(group.incomeCents)}`}
                </span>
              </div>

              {/* Group Transactions */}
              <div className="divide-y divide-neutral-100 dark:divide-neutral-700/50">
                {group.items.map((rec) => {
                  const meta = getCategoryVisualMeta(rec.category);
                  return (
                    <button
                      key={rec.id}
                      type="button"
                      onClick={() => openEditDrawer(rec)}
                      className="w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-start hover:bg-neutral-50 dark:hover:bg-white/[0.04] active:bg-neutral-100 dark:active:bg-white/[0.08] transition-colors cursor-pointer touch-pan-y"
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <span
                          className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${meta.bgClass} ${meta.textClass}`}
                        >
                          <CategoryIcon category={rec.category} className="w-4 h-4" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="text-xs sm:text-[13px] font-bold text-neutral-900 dark:text-neutral-100 truncate">
                            {rec.note || rec.category}
                          </div>
                          <div className="text-[11px] text-neutral-500 dark:text-neutral-400 flex items-center gap-1.5 truncate mt-0.5">
                            <span>{rec.category}</span>
                            <span aria-hidden="true">·</span>
                            <span>{rec.account}</span>
                          </div>
                        </div>
                      </div>
                      <span
                        className={`font-mono font-black text-sm tabular-nums shrink-0 ${
                          rec.type === 'expense'
                            ? 'text-neutral-900 dark:text-neutral-100'
                            : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {rec.type === 'expense'
                          ? `-${formatCents(rec.amountCents)}`
                          : formatCents(rec.amountCents, { signed: true })}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );

  return (
    <div className="h-full max-w-6xl mx-auto w-full flex flex-col overflow-hidden relative gap-2.5">
      {/* Top Single-Row Header */}
      <div className="flex items-center justify-between gap-2 border-b border-neutral-200/70 dark:border-white/10 pb-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <h2 className="text-base font-black text-neutral-900 dark:text-neutral-100 flex items-center gap-2 truncate">
            <Wallet className="w-4 h-4 text-emerald-500 shrink-0" />
            <span className="truncate">{ui.toolTabAccounting}</span>
          </h2>

          {/* Dual-Channel Export Trigger */}
          <div className="relative shrink-0">
            <button
              type="button"
              onClick={() => setIsExportMenuOpen((prev) => !prev)}
              className="px-2.5 py-1 rounded-xl bg-emerald-500/12 hover:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 text-[11px] font-bold flex items-center gap-1 cursor-pointer transition-all"
            >
              <Download className="w-3.5 h-3.5 shrink-0" />
              <span>导出对账</span>
            </button>

            {isExportMenuOpen && (
              <>
                <div
                  className="fixed inset-0 z-30"
                  onClick={() => setIsExportMenuOpen(false)}
                />
                <div className="absolute start-0 top-full mt-1.5 z-40 w-52 rounded-2xl bg-white/95 dark:bg-[#1C1C1E]/95 backdrop-blur-2xl backdrop-saturate-180 border border-black/[0.06] dark:border-white/[0.12] shadow-xl p-1.5 space-y-1">
                  <button
                    type="button"
                    onClick={() => void handleCopyStatementToClipboard()}
                    className="w-full px-3 py-2 rounded-xl text-start text-xs font-semibold text-neutral-800 dark:text-neutral-100 hover:bg-[#F2F2F7] dark:hover:bg-white/10 flex items-center gap-2 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                    <span>一键复制对账单（剪贴板）</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleExportSafeCsv}
                    className="w-full px-3 py-2 rounded-xl text-start text-xs font-semibold text-neutral-800 dark:text-neutral-100 hover:bg-[#F2F2F7] dark:hover:bg-white/10 flex items-center gap-2 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                    <span>导出文件 (.csv)</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Page Top-Right Close Button (owns data-back ONLY when overlays are closed) */}
        <button
          type="button"
          data-back={hasModalOverlay ? undefined : 'true'}
          onClick={onClose}
          aria-label="关闭"
          title="关闭"
          className="w-9 h-9 rounded-full bg-[#F2F2F7] dark:bg-[#2C2C2E] hover:bg-neutral-200/80 dark:hover:bg-white/15 border border-black/[0.06] dark:border-white/[0.08] text-neutral-600 dark:text-neutral-300 hover:text-neutral-950 dark:hover:text-white flex items-center justify-center transition-all active:scale-95 cursor-pointer shrink-0"
        >
          <X className="w-4 h-4 stroke-[2.2]" />
        </button>
      </div>

      {/* Responsive Workspace Body */}
      {/* Mobile Portrait (< 768px portrait): Single column with [明细流水 | 收支分析] switcher */}
      <div className="flex-1 min-h-0 flex flex-col tablet-up:hidden phone-land:hidden overflow-y-auto gap-2.5 pb-24 pe-0.5">
        {summaryCard}

        {/* Panel Switcher */}
        <div className="grid grid-cols-2 gap-1 p-1 rounded-full bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] w-full shrink-0">
          <button
            type="button"
            onClick={() => setSubPanel('records')}
            className={`flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-full text-xs transition-all cursor-pointer ${
              subPanel === 'records'
                ? 'bg-white dark:bg-[#1C1C1E] text-neutral-950 dark:text-white font-bold shadow-sm'
                : 'text-neutral-600 dark:text-neutral-400 font-semibold'
            }`}
          >
            <FileText className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
            <span>明细流水</span>
          </button>
          <button
            type="button"
            onClick={() => setSubPanel('analytics')}
            className={`flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-full text-xs transition-all cursor-pointer ${
              subPanel === 'analytics'
                ? 'bg-white dark:bg-[#1C1C1E] text-neutral-950 dark:text-white font-bold shadow-sm'
                : 'text-neutral-600 dark:text-neutral-400 font-semibold'
            }`}
          >
            <PieChart className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
            <span>收支分析</span>
          </button>
        </div>

        {subPanel === 'records' ? (
          ledgerSection
        ) : (
          <div className="space-y-3">
            {categoryAnalyticsCard}
            {accountComparisonCard}
            {sixMonthTrendCard}
          </div>
        )}
      </div>

      {/* Tablet & Phone Landscape Split: Left Summary & Trend Analysis + Right Ledger / Analytics */}
      <div className="hidden tablet-up:grid phone-land:grid grid-cols-12 gap-3.5 flex-1 min-h-0 overflow-hidden">
        {/* Left Column: Monthly Summary + 6-Month Trend + Account Credit Card Alert */}
        <div className="col-span-5 min-h-0 overflow-y-auto space-y-3 pb-24 pe-1">
          {summaryCard}
          {sixMonthTrendCard}
          {accountComparisonCard}
        </div>

        {/* Right Column: Switcher + Ledger or Category Donut */}
        <div className="col-span-7 min-h-0 flex flex-col gap-2.5 overflow-hidden">
          <div className="grid grid-cols-2 gap-1 p-1 rounded-full bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] w-full shrink-0">
            <button
              type="button"
              onClick={() => setSubPanel('records')}
              className={`flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-full text-xs transition-all cursor-pointer ${
                subPanel === 'records'
                  ? 'bg-white dark:bg-[#1C1C1E] text-neutral-950 dark:text-white font-bold shadow-sm'
                  : 'text-neutral-600 dark:text-neutral-400 font-semibold'
              }`}
            >
              <FileText className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
              <span>明细流水 ({filteredRecords.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setSubPanel('analytics')}
              className={`flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-full text-xs transition-all cursor-pointer ${
                subPanel === 'analytics'
                  ? 'bg-white dark:bg-[#1C1C1E] text-neutral-950 dark:text-white font-bold shadow-sm'
                  : 'text-neutral-600 dark:text-neutral-400 font-semibold'
              }`}
            >
              <PieChart className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
              <span>收支分析</span>
            </button>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto pb-24 pe-0.5 space-y-3">
            {subPanel === 'records' ? (
              ledgerSection
            ) : (
              <>
                {categoryAnalyticsCard}
                {accountComparisonCard}
                {sixMonthTrendCard}
              </>
            )}
          </div>
        </div>
      </div>

      {/* 3-Second Floating Delete Undo Bar */}
      {undoDelete && (
        <div
          role="status"
          aria-live="polite"
          className="absolute bottom-16 left-1/2 -translate-x-1/2 z-30 w-[min(92%,380px)] px-3.5 py-2.5 rounded-2xl bg-neutral-900/92 dark:bg-[#2C2C2E]/95 text-white backdrop-blur-2xl backdrop-saturate-180 shadow-xl border border-white/15 flex items-center justify-between gap-2 animate-fade-in"
        >
          <span className="text-xs font-semibold truncate">
            已删除 {undoDelete.record.category} {formatCents(undoDelete.record.amountCents)}
          </span>
          <button
            type="button"
            onClick={handleUndoDelete}
            className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-emerald-500 hover:bg-emerald-400 text-white text-xs font-bold tabular-nums shrink-0 cursor-pointer active:scale-95 transition-all"
          >
            <RotateCcw className="w-3 h-3" />
            <span>撤回 ({undoDelete.remainingSec}s)</span>
          </button>
        </div>
      )}

      {/* Bottom-Right Floating '+' CTA */}
      <button
        type="button"
        onClick={openAddDrawer}
        aria-label="记一笔"
        title="记一笔"
        className="absolute bottom-3 end-3 z-20 min-w-[44px] min-h-[44px] w-11 h-11 rounded-full bg-[var(--ios-accent)] hover:opacity-95 text-white shadow-lg flex items-center justify-center active:scale-95 transition-all cursor-pointer"
      >
        <Plus className="w-5 h-5 stroke-[2.5]" />
      </button>

      {/* ========================================================= */}
      {/* Bottom Sheet Drawer: Add / Edit / Smart SMS Bill Paste    */}
      {/* ========================================================= */}
      {isDrawerOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={editingRecordId ? '编辑账单' : '记一笔'}
          className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-xs animate-fade-in"
          onClick={closeDrawer}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={
              drawerDragOffsetY > 0
                ? { transform: `translateY(${drawerDragOffsetY}px)` }
                : undefined
            }
            className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl bg-white/95 dark:bg-[#1C1C1E]/95 backdrop-blur-2xl backdrop-saturate-180 border-t sm:border border-black/[0.06] dark:border-white/[0.12] shadow-2xl max-h-[90dvh] flex flex-col overflow-hidden transition-transform duration-150"
          >
            {/* Exclusive Swipe-to-Close Grab Handle Bar */}
            <div
              onTouchStart={handleGrabTouchStart}
              onTouchMove={handleGrabTouchMove}
              onTouchEnd={handleGrabTouchEnd}
              className="pt-2.5 pb-1.5 px-4 flex flex-col items-center justify-center shrink-0 cursor-grab active:cursor-grabbing select-none"
            >
              <span className="w-10 h-1.5 rounded-full bg-neutral-300 dark:bg-neutral-700" />
            </div>

            {/* Drawer Header */}
            <div className="px-4 pb-2.5 flex items-center justify-between gap-2 border-b border-black/[0.06] dark:border-white/[0.08] shrink-0">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-black text-neutral-900 dark:text-white">
                  {editingRecordId ? '编辑账单' : '记一笔'}
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    if (showSmartPaste) {
                      setShowSmartPaste(false);
                    } else {
                      void handlePasteAndParseFromClipboard();
                    }
                  }}
                  className="px-2.5 py-1 rounded-full bg-emerald-500/12 hover:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 text-[11px] font-bold flex items-center gap-1 cursor-pointer transition-colors"
                >
                  <ClipboardPaste className="w-3 h-3" />
                  <span>智能识别账单</span>
                </button>
              </div>
              <button
                type="button"
                data-back="true"
                onClick={closeDrawer}
                aria-label="关闭"
                className="w-8 h-8 rounded-full bg-[#F2F2F7] dark:bg-[#2C2C2E] text-neutral-600 dark:text-neutral-300 flex items-center justify-center cursor-pointer active:scale-95"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Independently Scrollable Form Body (Does NOT trigger swipe-down close) */}
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 space-y-4">
              {/* Optional Smart SMS / WeChat / Alipay Paste Panel */}
              {showSmartPaste && (
                <div className="p-3 rounded-2xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] space-y-2">
                  <div className="text-[11px] font-semibold text-neutral-600 dark:text-neutral-300">
                    粘贴银行短信、微信或支付宝账单通知（自动排除尾号与余额干扰）：
                  </div>
                  <textarea
                    rows={3}
                    value={smartPasteText}
                    onChange={(e) => setSmartPasteText(e.target.value)}
                    placeholder="例如：您尾号8821的招商银行信用卡12月6日消费人民币128.50元，商户：星巴克，可用余额38420.00元"
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] text-base sm:text-xs text-neutral-900 dark:text-neutral-100 focus:outline-none focus:border-emerald-500 resize-none"
                  />
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowSmartPaste(false)}
                      className="px-3 py-1 rounded-lg text-xs font-semibold text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200 cursor-pointer"
                    >
                      收起
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRunSmartParse(smartPasteText)}
                      className="px-3.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
                    >
                      立即识别填充
                    </button>
                  </div>
                </div>
              )}

              {/* Segmented Control: 支出 / 收入 */}
              <div className="grid grid-cols-2 gap-1 p-1 rounded-full bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08]">
                <button
                  type="button"
                  onClick={() => setDraftType('expense')}
                  className={`py-2 rounded-full text-xs font-bold transition-all cursor-pointer ${
                    draftType === 'expense'
                      ? 'bg-white dark:bg-[#1C1C1E] text-rose-600 dark:text-rose-400 shadow-xs'
                      : 'text-neutral-500 dark:text-neutral-400'
                  }`}
                >
                  支出
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDraftType('income');
                    if (
                      draftCategory === '餐饮美食' ||
                      draftCategory === '交通出行'
                    ) {
                      setDraftCategory('工资奖金');
                    }
                  }}
                  className={`py-2 rounded-full text-xs font-bold transition-all cursor-pointer ${
                    draftType === 'income'
                      ? 'bg-white dark:bg-[#1C1C1E] text-emerald-600 dark:text-emerald-400 shadow-xs'
                      : 'text-neutral-500 dark:text-neutral-400'
                  }`}
                >
                  收入
                </button>
              </div>

              {/* Large Amount Input + Date Picker */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center">
                <div className="sm:col-span-7 flex items-baseline gap-1.5 px-3.5 py-2.5 rounded-2xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] focus-within:border-emerald-500">
                  <span className="text-xl font-black font-mono text-neutral-500 dark:text-neutral-400">
                    ¥
                  </span>
                  <input
                    type="text"
                    inputMode="decimal"
                    placeholder="0.00"
                    value={draftAmountStr}
                    onChange={(e) =>
                      setDraftAmountStr(sanitizeAccountingDecimalInput(e.target.value))
                    }
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.currentTarget.blur();
                      }
                    }}
                    className="w-full bg-transparent text-2xl sm:text-3xl font-black font-mono tabular-nums text-neutral-900 dark:text-white focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-5">
                  <input
                    type="date"
                    value={draftDate}
                    onChange={(e) => setDraftDate(e.target.value)}
                    aria-label="记账日期"
                    className="w-full px-3 py-3 rounded-2xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] text-base sm:text-xs font-mono font-bold tabular-nums text-neutral-800 dark:text-neutral-100 focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              {/* 2-Row Colored Category Icon Grid */}
              <div className="space-y-1.5">
                <div className="text-[11px] font-bold text-neutral-500 dark:text-neutral-400">
                  选择分类
                </div>
                <div className="grid grid-cols-5 gap-2">
                  {CANONICAL_CATEGORIES.map((cat) => {
                    const selected = draftCategory === cat.key;
                    return (
                      <button
                        key={cat.key}
                        type="button"
                        onClick={() => setDraftCategory(cat.key)}
                        className={`py-2 px-1 rounded-2xl flex flex-col items-center justify-center gap-1 border transition-all cursor-pointer ${
                          selected
                            ? 'bg-neutral-900/5 dark:bg-white/10 border-emerald-500 ring-1 ring-emerald-500/40'
                            : 'bg-neutral-50/80 dark:bg-neutral-800/50 border-neutral-200/60 dark:border-white/10 hover:bg-neutral-100 dark:hover:bg-neutral-800'
                        }`}
                      >
                        <span
                          className={`w-8 h-8 rounded-full flex items-center justify-center ${cat.bgClass} ${cat.textClass}`}
                        >
                          <CategoryIcon category={cat.key} className="w-4 h-4" />
                        </span>
                        <span className="text-[10px] font-semibold text-neutral-700 dark:text-neutral-200 truncate max-w-full">
                          {cat.key}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Payment Account Selector */}
              <div className="space-y-1.5">
                <div className="text-[11px] font-bold text-neutral-500 dark:text-neutral-400">
                  支付账户
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {CANONICAL_ACCOUNTS.map((acc) => {
                    const active = draftAccount === acc;
                    return (
                      <button
                        key={acc}
                        type="button"
                        onClick={() => setDraftAccount(acc)}
                        className={`px-3 py-1.5 rounded-full text-[11px] font-semibold border flex items-center gap-1 cursor-pointer transition-all active:scale-[0.98] ${
                          active
                            ? 'bg-[var(--ios-accent)] text-white border-transparent font-bold'
                            : 'bg-[#F2F2F7] dark:bg-[#2C2C2E] text-neutral-600 dark:text-neutral-300 border-black/[0.06] dark:border-white/[0.08]'
                        }`}
                      >
                        <AccountMiniIcon account={acc} className="w-3 h-3" />
                        <span>{acc}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Memo / Note Input */}
              <div className="space-y-1.5">
                <div className="text-[11px] font-bold text-neutral-500 dark:text-neutral-400">
                  备注说明
                </div>
                <input
                  type="text"
                  value={draftNote}
                  onChange={(e) => setDraftNote(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.currentTarget.blur();
                    }
                  }}
                  placeholder="输入商户或用途备注（选填）"
                  className="w-full px-3.5 py-2.5 rounded-2xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] text-base sm:text-xs text-neutral-900 dark:text-neutral-100 focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>

            {/* Sticky Bottom Sheet Action Footer */}
            <div className="px-4 py-3 pb-[max(0.9rem,env(safe-area-inset-bottom))] border-t border-black/[0.06] dark:border-white/[0.08] bg-white/95 dark:bg-[#1C1C1E]/95 backdrop-blur-2xl backdrop-saturate-180 flex items-center gap-2.5 shrink-0">
              {editingRecordId && (
                <button
                  type="button"
                  onClick={handleDeleteFromDrawer}
                  className="min-h-[44px] px-4 py-2.5 rounded-full bg-rose-500/12 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 text-xs font-bold flex items-center gap-1.5 cursor-pointer active:scale-95 transition-all shrink-0"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>删除</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleSaveRecord}
                className="flex-1 min-h-[44px] py-3 rounded-full bg-[var(--ios-accent)] text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 cursor-pointer active:scale-[0.98] transition-all shadow-md"
              >
                <Check className="w-4 h-4" />
                <span>{editingRecordId ? '保存修改' : '确认记账'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* Budget Editor Sheet (Global Default vs Month Override)    */}
      {/* ========================================================= */}
      {isBudgetSheetOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="设置月度预算"
          className="fixed inset-0 z-[95] flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-xs animate-fade-in"
          onClick={() => setIsBudgetSheetOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-white/95 dark:bg-[#1C1C1E]/95 backdrop-blur-2xl backdrop-saturate-180 border-t sm:border border-black/[0.06] dark:border-white/[0.12] shadow-2xl p-4 pb-[max(1.1rem,env(safe-area-inset-bottom))] space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-black text-neutral-900 dark:text-white">
                  月度预算管理
                </h3>
                <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5">
                  {selectedMonth === 'ALL'
                    ? '设置全局默认预算（新月份自动继承）'
                    : `当前视图：${selectedMonth}（未单独调整的月份自动继承默认预算）`}
                </p>
              </div>
              <button
                type="button"
                data-back={!isDrawerOpen ? 'true' : undefined}
                onClick={() => setIsBudgetSheetOpen(false)}
                aria-label="关闭"
                className="w-8 h-8 rounded-full bg-[#F2F2F7] dark:bg-[#2C2C2E] text-neutral-600 dark:text-neutral-300 flex items-center justify-center cursor-pointer active:scale-95"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-baseline gap-2 px-4 py-3 rounded-2xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] focus-within:border-emerald-500">
              <span className="text-lg font-black font-mono text-neutral-500">¥</span>
              <input
                type="text"
                inputMode="decimal"
                value={budgetInputStr}
                onChange={(e) =>
                  setBudgetInputStr(sanitizeAccountingDecimalInput(e.target.value))
                }
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.currentTarget.blur();
                }}
                placeholder="0（输入 0 表示未设预算）"
                className="w-full bg-transparent text-2xl font-black font-mono tabular-nums text-neutral-900 dark:text-white focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap gap-1.5">
              {[3000, 5000, 8000, 12000, 0].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setBudgetInputStr(String(preset))}
                  className="px-3 py-1.5 rounded-full bg-[#F2F2F7] dark:bg-[#2C2C2E] hover:bg-neutral-200/80 dark:hover:bg-white/15 text-[11px] font-mono font-semibold text-neutral-700 dark:text-neutral-200 cursor-pointer"
                >
                  {preset === 0 ? '未设预算 (¥0)' : `¥${preset.toLocaleString('en-US')}`}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
              {selectedMonth !== 'ALL' && (
                <button
                  type="button"
                  onClick={() => saveBudgetForCurrentMonthOnly()}
                  className="min-h-[44px] py-2.5 px-3 rounded-full bg-[#F2F2F7] dark:bg-[#2C2C2E] hover:bg-neutral-200/80 dark:hover:bg-white/15 text-neutral-900 dark:text-white text-xs font-bold cursor-pointer active:scale-[0.98]"
                >
                  仅调整本月预算
                </button>
              )}
              <button
                type="button"
                onClick={() => saveBudgetAsDefault()}
                className={`min-h-[44px] py-2.5 px-3 rounded-full bg-[var(--ios-accent)] text-white text-xs font-bold cursor-pointer active:scale-[0.98] ${
                  selectedMonth === 'ALL' ? 'sm:col-span-2' : ''
                }`}
              >
                设为全局默认预算
              </button>
            </div>

            {selectedMonth !== 'ALL' && budgetMetrics.source === 'override' && (
              <button
                type="button"
                onClick={resetCurrentMonthOverride}
                className="w-full py-2 text-[11px] font-semibold text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200 cursor-pointer"
              >
                清除本月单独设置，恢复继承默认预算（
                {formatCents(budgetConfig.defaultCents, { decimals: false })}）
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
