// src/hooks/useClinicFinance.ts
// Orquestra a página "Gestão da Clínica": lê as operações reais (Controle Financeiro), guarda despesas/retiradas
// (protótipo: localStorage via storage) e monta os números derivados com as funções puras de cálculo.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { todayISO } from '../services/financial/financialService';
import { getClinicOperations } from '../services/clinicFinance/clinicFinanceService';
import {
  addExpense,
  addWithdrawal,
  defaultClinicFinanceData,
  loadClinicFinanceDataWithReport,
  removeExpense,
  removeWithdrawal,
  saveClinicFinanceData,
  setExpenseAmountForMonth,
  setExpensePaid,
  updateExpense,
  updateSettings,
} from '../services/clinicFinance/clinicFinanceStorage';
import {
  buildInsights,
  buildMonthSummary,
  buildSeries,
  expandExpenses,
  shiftMonth,
} from '../services/clinicFinance/clinicFinanceCalculations';
import type {
  ClinicExpense,
  ClinicFinanceData,
  ClinicFinanceSettings,
  ClinicOperations,
  DateISO,
  ExpenseOccurrence,
  Insight,
  MonthKey,
  MonthOperations,
  MonthSeriesPoint,
  MonthSummary,
  NewExpenseInput,
  Withdrawal,
} from '../services/clinicFinance/types';

const addDaysISO = (iso: DateISO, days: number): DateISO => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
};

export interface LoadNotices {
  discarded: number;
  recoveredFromCorrupt: boolean;
  /** Com `recoveredFromCorrupt`: se a cópia do dado ilegível foi de fato guardada. */
  backupSaved: boolean;
}

export interface UseClinicFinanceResult {
  /** Avisos da leitura do armazenamento local (dado ilegível / itens ignorados). */
  loadNotices: LoadNotices;
  clearLoadNotices: () => void;
  userReady: boolean;
  // leitura real
  loading: boolean; // primeira carga das operações (sem dados ainda)
  refreshing: boolean; // recarregando com dados já na tela
  error: string | null;
  reload: () => void;
  // dados do usuário
  expenses: ClinicExpense[];
  settings: ClinicFinanceSettings;
  monthWithdrawals: Withdrawal[];
  saveError: string | null;
  clearSaveError: () => void;
  // derivados
  monthOps: MonthOperations | undefined;
  occurrences: ExpenseOccurrence[];
  summary: MonthSummary | null;
  series: MonthSeriesPoint[];
  insights: Insight[];
  today: DateISO;
  /** Primeiro mês com dados do Controle Financeiro (null enquanto não leu). */
  firstMonth: MonthKey | null;
  // ações: devolvem true se gravou
  createExpense: (input: NewExpenseInput) => boolean;
  editExpense: (id: string, patch: Parameters<typeof updateExpense>[2]) => boolean;
  deleteExpense: (id: string) => boolean;
  markPaid: (id: string, paidDate: DateISO | null) => boolean;
  adjustAmount: (id: string, amount: number | null) => boolean;
  createWithdrawal: (input: { amount: number; date: DateISO; notes?: string | null }) => boolean;
  deleteWithdrawal: (id: string) => boolean;
  saveSettings: (patch: Partial<ClinicFinanceSettings>) => boolean;
}

export function useClinicFinance(month: MonthKey): UseClinicFinanceResult {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const today = todayISO();

  // ── operações reais ──
  const [operations, setOperations] = useState<ClinicOperations | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef(0);

  const load = useCallback(async () => {
    const id = ++requestId.current;
    setError(null);
    setRefreshing(true);
    try {
      const ops = await getClinicOperations();
      if (id !== requestId.current) return;
      setOperations(ops);
    } catch (e) {
      if (id !== requestId.current) return;
      console.error('[useClinicFinance] getClinicOperations falhou', e);
      setError('Não foi possível carregar os dados do Controle Financeiro.');
    } finally {
      if (id === requestId.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  // Uma leitura ao montar (trocar de mês não refaz a leitura: a série já traz todos os meses).
  useEffect(() => {
    void load();
    return () => {
      requestId.current++;
    };
  }, [load]);

  // ── dados do usuário (despesas, retiradas, configurações) ──
  const [data, setData] = useState<ClinicFinanceData>(() => defaultClinicFinanceData());
  const dataRef = useRef(data);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [loadNotices, setLoadNotices] = useState<LoadNotices>({ discarded: 0, recoveredFromCorrupt: false, backupSaved: false });
  const clearLoadNotices = useCallback(() => setLoadNotices({ discarded: 0, recoveredFromCorrupt: false, backupSaved: false }), []);

  useEffect(() => {
    // Sem usuário (saiu da conta): não deixa despesas/retiradas da sessão anterior na tela.
    const report = userId
      ? loadClinicFinanceDataWithReport(userId)
      : { data: defaultClinicFinanceData(), discarded: 0, recoveredFromCorrupt: false, backupSaved: false };
    dataRef.current = report.data;
    setData(report.data);
    setLoadNotices({ discarded: report.discarded, recoveredFromCorrupt: report.recoveredFromCorrupt, backupSaved: report.backupSaved });
  }, [userId]);

  const apply = useCallback(
    (update: (d: ClinicFinanceData) => ClinicFinanceData): boolean => {
      if (!userId) {
        setSaveError('Sessão não encontrada. Entre de novo para salvar.');
        return false;
      }
      const next = update(dataRef.current);
      if (!saveClinicFinanceData(userId, next)) {
        setSaveError('Não foi possível salvar neste aparelho (armazenamento cheio ou bloqueado). A alteração NÃO foi gravada.');
        return false;
      }
      dataRef.current = next;
      setData(next);
      setSaveError(null);
      return true;
    },
    [userId]
  );

  const createExpense = useCallback((input: NewExpenseInput) => apply((d) => addExpense(d, input)), [apply]);
  const editExpense = useCallback<UseClinicFinanceResult['editExpense']>(
    (id, patch) => apply((d) => updateExpense(d, id, patch)),
    [apply]
  );
  const deleteExpense = useCallback((id: string) => apply((d) => removeExpense(d, id)), [apply]);
  const markPaid = useCallback(
    (id: string, paidDate: DateISO | null) => apply((d) => setExpensePaid(d, id, month, paidDate)),
    [apply, month]
  );
  const adjustAmount = useCallback(
    (id: string, amount: number | null) => apply((d) => setExpenseAmountForMonth(d, id, month, amount)),
    [apply, month]
  );
  const createWithdrawal = useCallback<UseClinicFinanceResult['createWithdrawal']>(
    (input) => apply((d) => addWithdrawal(d, { ...input, month })),
    [apply, month]
  );
  const deleteWithdrawal = useCallback((id: string) => apply((d) => removeWithdrawal(d, id)), [apply]);
  const saveSettings = useCallback(
    (patch: Partial<ClinicFinanceSettings>) => apply((d) => updateSettings(d, patch)),
    [apply]
  );
  const clearSaveError = useCallback(() => setSaveError(null), []);

  // ── derivados ──
  const monthOps = useMemo(() => operations?.months.find((m) => m.month === month), [operations, month]);

  const occurrences = useMemo(
    () => expandExpenses(data.expenses, month, today),
    [data.expenses, month, today]
  );

  const monthWithdrawals = useMemo(
    () => data.withdrawals.filter((w) => w.month === month),
    [data.withdrawals, month]
  );

  // Últimos até 3 meses (incluindo o selecionado): margens só dos meses com procedimentos. Mesma lista vai para resumo e avisos.
  const recentMarginsPct = useMemo(
    () =>
      [0, -1, -2]
        .map((delta) => shiftMonth(month, delta))
        .map((m) => operations?.months.find((o) => o.month === m))
        .filter((o): o is MonthOperations => !!o && o.procedureCount > 0)
        .map((o) => o.marginPct),
    [operations, month]
  );

  const summary = useMemo<MonthSummary | null>(() => {
    if (!operations) return null;
    const recent = [0, -1, -2].map((delta) => shiftMonth(month, delta));
    const recentFixedExpenses = recent.map((m) =>
      expandExpenses(data.expenses, m, today)
        .filter((o) => o.kind === 'fixa')
        .reduce((sum, o) => sum + o.amount, 0)
    );
    return buildMonthSummary({
      month,
      operations: monthOps,
      totalReceivable: operations.totalReceivable,
      occurrences,
      withdrawals: monthWithdrawals,
      settings: data.settings,
      recentMarginsPct,
      recentFixedExpenses,
    });
  }, [operations, month, monthOps, occurrences, monthWithdrawals, data.expenses, data.settings, today, recentMarginsPct]);

  const series = useMemo(
    () => (operations ? buildSeries(operations, data, month, 6, today) : []),
    [operations, data, month, today]
  );

  const insights = useMemo(() => {
    if (!operations || !summary) return [];
    const limit = addDaysISO(today, 7);
    const upcomingExpenses = [...new Set([today.slice(0, 7), limit.slice(0, 7)])]
      .flatMap((m) => expandExpenses(data.expenses, m, today))
      .filter((o) => !o.paid && o.dueDate >= today && o.dueDate <= limit);
    return buildInsights({
      month,
      summary,
      series,
      occurrences,
      upcomingExpenses,
      byProcedure: monthOps?.byProcedure ?? [],
      settings: data.settings,
      today,
      recentMarginsPct,
    });
  }, [operations, summary, series, occurrences, monthOps, data.expenses, data.settings, month, today, recentMarginsPct]);

  return {
    userReady: !!userId,
    loadNotices,
    clearLoadNotices,
    loading,
    refreshing,
    error,
    reload: () => void load(),
    expenses: data.expenses,
    settings: data.settings,
    monthWithdrawals,
    saveError,
    clearSaveError,
    monthOps,
    occurrences,
    summary,
    series,
    insights,
    today,
    firstMonth: operations?.months[0]?.month ?? null,
    createExpense,
    editExpense,
    deleteExpense,
    markPaid,
    adjustAmount,
    createWithdrawal,
    deleteWithdrawal,
    saveSettings,
  };
}
