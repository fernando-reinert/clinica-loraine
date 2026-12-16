// src/services/clinicFinance/clinicFinanceStorage.ts
// Protótipo: grava no localStorage, por usuário (chave "clinic-finance:v1:<userId>"). Depois troca por Supabase
// sem mudar a tela (as funções de atualização são puras: recebem os dados e devolvem os dados novos).
// Não guarda dado clínico nem de paciente: só despesas, retiradas e configurações da clínica.
import type {
  ClinicExpense,
  ClinicFinanceData,
  ClinicFinanceSettings,
  DateISO,
  ExpenseCategory,
  ExpenseKind,
  MonthKey,
  NewExpenseInput,
  NewWithdrawalInput,
  Withdrawal,
} from './types';
import { EXPENSE_CATEGORIES } from './types';

export const DEFAULT_SETTINGS: ClinicFinanceSettings = {
  monthlyWithdrawal: 4000,
  withdrawalDay: 5,
  reserveMonthsTarget: 3,
};

export const defaultClinicFinanceData = (): ClinicFinanceData => ({
  version: 1,
  settings: { ...DEFAULT_SETTINGS },
  expenses: [],
  withdrawals: [],
});

// ─── Helpers ─────────────────────────────────────────────────────────────────

const storageKey = (userId: string): string => `clinic-finance:v1:${userId}`;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Reais com 2 casas; número inválido/negativo vira 0. */
const money = (v: unknown): number => {
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(n * 100) / 100;
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

const isDate = (v: unknown): v is DateISO => {
  if (typeof v !== 'string' || !DATE_RE.test(v)) return false;
  const [y, m, d] = v.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
};
const isMonth = (v: unknown): v is MonthKey => typeof v === 'string' && MONTH_RE.test(v);

const str = (v: unknown, max = 500): string => (typeof v === 'string' ? v.slice(0, max) : '');
const strOrNull = (v: unknown, max = 1000): string | null => {
  const s = str(v, max).trim();
  return s ? s : null;
};

const newId = (): string => {
  try {
    const c = (globalThis as { crypto?: Crypto }).crypto;
    if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  } catch {
    // cai no fallback
  }
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
};

const nowISO = (): string => new Date().toISOString();

const clamp = (n: number, min: number, max: number): number => Math.min(max, Math.max(min, n));

const CATEGORY_VALUES = new Set<string>(EXPENSE_CATEGORIES.map((c) => c.value));

const sanitizeSettings = (raw: unknown): ClinicFinanceSettings => {
  const r = isRecord(raw) ? raw : {};
  const wd = Number(r.withdrawalDay);
  const rm = Number(r.reserveMonthsTarget);
  const mw = Number(r.monthlyWithdrawal);
  return {
    monthlyWithdrawal: r.monthlyWithdrawal === undefined || !Number.isFinite(mw) || mw < 0 ? DEFAULT_SETTINGS.monthlyWithdrawal : money(mw),
    withdrawalDay: Number.isFinite(wd) ? clamp(Math.round(wd), 1, 28) : DEFAULT_SETTINGS.withdrawalDay,
    reserveMonthsTarget: Number.isFinite(rm) ? clamp(Math.round(rm), 0, 24) : DEFAULT_SETTINGS.reserveMonthsTarget,
  };
};

const sanitizeExpense = (raw: unknown): ClinicExpense | null => {
  if (!isRecord(raw)) return null;
  if (typeof raw.id !== 'string' || !raw.id) return null;
  if (!isDate(raw.startDate)) return null;

  const category: ExpenseCategory = CATEGORY_VALUES.has(String(raw.category))
    ? (raw.category as ExpenseCategory)
    : 'outros';
  const kind: ExpenseKind = raw.kind === 'fixa' ? 'fixa' : 'variavel';

  const paidByMonth: Record<MonthKey, DateISO> = {};
  if (isRecord(raw.paidByMonth)) {
    for (const [m, d] of Object.entries(raw.paidByMonth)) {
      if (isMonth(m) && isDate(d)) paidByMonth[m] = d;
    }
  }
  const amountByMonth: Record<MonthKey, number> = {};
  if (isRecord(raw.amountByMonth)) {
    for (const [m, a] of Object.entries(raw.amountByMonth)) {
      const n = Number(a);
      if (isMonth(m) && Number.isFinite(n) && n >= 0) amountByMonth[m] = money(n);
    }
  }

  const created = typeof raw.createdAt === 'string' && raw.createdAt ? raw.createdAt : nowISO();
  return {
    id: raw.id,
    description: str(raw.description, 200),
    category,
    kind,
    amount: money(raw.amount),
    startDate: raw.startDate,
    recurrence: raw.recurrence === 'monthly' ? 'monthly' : 'none',
    endMonth: isMonth(raw.endMonth) ? raw.endMonth : null,
    paidByMonth,
    amountByMonth,
    notes: strOrNull(raw.notes),
    createdAt: created,
    updatedAt: typeof raw.updatedAt === 'string' && raw.updatedAt ? raw.updatedAt : created,
  };
};

const sanitizeWithdrawal = (raw: unknown): Withdrawal | null => {
  if (!isRecord(raw)) return null;
  if (typeof raw.id !== 'string' || !raw.id) return null;
  if (!isDate(raw.date)) return null;
  const month = isMonth(raw.month) ? raw.month : raw.date.slice(0, 7);
  return { id: raw.id, month, amount: money(raw.amount), date: raw.date, notes: strOrNull(raw.notes) };
};

/** Dado legível (versão 1): descarta item inválido e conta quantos descartou. */
const sanitizeData = (raw: Record<string, unknown>): { data: ClinicFinanceData; discarded: number } => {
  const rawExpenses = Array.isArray(raw.expenses) ? raw.expenses : [];
  const rawWithdrawals = Array.isArray(raw.withdrawals) ? raw.withdrawals : [];
  const expenses = rawExpenses.map(sanitizeExpense).filter((e): e is ClinicExpense => e !== null);
  const withdrawals = rawWithdrawals.map(sanitizeWithdrawal).filter((w): w is Withdrawal => w !== null);
  const discarded = rawExpenses.length - expenses.length + (rawWithdrawals.length - withdrawals.length);
  return { data: { version: 1, settings: sanitizeSettings(raw.settings), expenses, withdrawals }, discarded };
};

// ─── Leitura e gravação ──────────────────────────────────────────────────────

/**
 * Antes de o próximo `save` sobrescrever dado ilegível (JSON inválido ou versão diferente), guarda o texto bruto em
 * "clinic-finance:v1:<userId>:corrupt". Uma vez só: se já existe um backup, NÃO sobrescreve (o mais antigo é o que vale).
 * Nunca lança. Devolve true se há backup (novo ou antigo) guardado.
 */
const backupUnreadable = (userId: string, raw: string): boolean => {
  try {
    const key = `${storageKey(userId)}:corrupt`;
    if (window.localStorage.getItem(key) !== null) return true;
    window.localStorage.setItem(key, raw);
    return true;
  } catch {
    return false;
  }
};

export interface ClinicFinanceLoadReport {
  data: ClinicFinanceData;
  /** Itens (despesas/retiradas) inválidos descartados dentro de um dado legível. */
  discarded: number;
  /** true = o dado salvo não pôde ser lido (JSON inválido ou versão diferente): voltou ao padrão e o texto bruto foi preservado no backup. */
  recoveredFromCorrupt: boolean;
  /** Só vale com `recoveredFromCorrupt`: true = o texto bruto ficou guardado no backup; false = NÃO foi possível guardar (o próximo `save` substitui o dado ilegível sem cópia). */
  backupSaved: boolean;
}

/** Igual a `loadClinicFinanceData`, mas diz também quantos itens foram descartados e se o dado salvo estava ilegível. Nunca lança. */
export const loadClinicFinanceDataWithReport = (userId: string): ClinicFinanceLoadReport => {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(storageKey(userId));
  } catch {
    return { data: defaultClinicFinanceData(), discarded: 0, recoveredFromCorrupt: false, backupSaved: false };
  }
  if (!raw) return { data: defaultClinicFinanceData(), discarded: 0, recoveredFromCorrupt: false, backupSaved: false };

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    const saved = backupUnreadable(userId, raw);
    return { data: defaultClinicFinanceData(), discarded: 0, recoveredFromCorrupt: true, backupSaved: saved };
  }
  if (!isRecord(parsed) || parsed.version !== 1) {
    const saved = backupUnreadable(userId, raw);
    return { data: defaultClinicFinanceData(), discarded: 0, recoveredFromCorrupt: true, backupSaved: saved };
  }
  const { data, discarded } = sanitizeData(parsed);
  return { data, discarded, recoveredFromCorrupt: false, backupSaved: false };
};

/** Lê os dados do usuário. Nunca lança: dado ausente/corrompido => devolve o padrão (e a tela segue). */
export const loadClinicFinanceData = (userId: string): ClinicFinanceData =>
  loadClinicFinanceDataWithReport(userId).data;

/** Grava os dados do usuário. Devolve false se não conseguiu gravar (a tela avisa o usuário). */
export const saveClinicFinanceData = (userId: string, data: ClinicFinanceData): boolean => {
  try {
    window.localStorage.setItem(storageKey(userId), JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
};

// ─── Atualizações puras (devolvem um objeto NOVO; não mutam o recebido) ──────

export const addExpense = (data: ClinicFinanceData, input: NewExpenseInput): ClinicFinanceData => {
  const now = nowISO();
  const expense: ClinicExpense = {
    id: newId(),
    description: input.description.trim(),
    category: input.category,
    kind: input.kind,
    amount: money(input.amount),
    startDate: input.startDate,
    recurrence: input.recurrence,
    endMonth: input.recurrence === 'monthly' ? input.endMonth ?? null : null,
    paidByMonth: {},
    amountByMonth: {},
    notes: input.notes ? input.notes.trim() || null : null,
    createdAt: now,
    updatedAt: now,
  };
  return { ...data, expenses: [...data.expenses, expense] };
};

export const updateExpense = (
  data: ClinicFinanceData,
  id: string,
  patch: Partial<Omit<ClinicExpense, 'id' | 'createdAt' | 'paidByMonth' | 'amountByMonth'>>
): ClinicFinanceData => ({
  ...data,
  expenses: data.expenses.map((e) => {
    if (e.id !== id) return e;
    const next: ClinicExpense = { ...e, ...patch, updatedAt: nowISO() };
    if (patch.amount !== undefined) next.amount = money(patch.amount);
    if (patch.description !== undefined) next.description = patch.description.trim();
    if (next.recurrence === 'none') next.endMonth = null;
    return next;
  }),
});

export const removeExpense = (data: ClinicFinanceData, id: string): ClinicFinanceData => ({
  ...data,
  expenses: data.expenses.filter((e) => e.id !== id),
});

/** paidDate = null desmarca como paga naquele mês. */
export const setExpensePaid = (
  data: ClinicFinanceData,
  expenseId: string,
  month: MonthKey,
  paidDate: DateISO | null
): ClinicFinanceData => ({
  ...data,
  expenses: data.expenses.map((e) => {
    if (e.id !== expenseId) return e;
    const paidByMonth = { ...e.paidByMonth };
    if (paidDate === null) delete paidByMonth[month];
    else paidByMonth[month] = paidDate;
    return { ...e, paidByMonth, updatedAt: nowISO() };
  }),
});

/** amount = null remove o ajuste e volta ao valor base naquele mês. */
export const setExpenseAmountForMonth = (
  data: ClinicFinanceData,
  expenseId: string,
  month: MonthKey,
  amount: number | null
): ClinicFinanceData => ({
  ...data,
  expenses: data.expenses.map((e) => {
    if (e.id !== expenseId) return e;
    const amountByMonth = { ...e.amountByMonth };
    if (amount === null) delete amountByMonth[month];
    else amountByMonth[month] = money(amount);
    return { ...e, amountByMonth, updatedAt: nowISO() };
  }),
});

export const addWithdrawal = (data: ClinicFinanceData, input: NewWithdrawalInput): ClinicFinanceData => {
  const w: Withdrawal = {
    id: newId(),
    month: input.month,
    amount: money(input.amount),
    date: input.date,
    notes: input.notes ? input.notes.trim() || null : null,
  };
  return { ...data, withdrawals: [...data.withdrawals, w] };
};

export const removeWithdrawal = (data: ClinicFinanceData, id: string): ClinicFinanceData => ({
  ...data,
  withdrawals: data.withdrawals.filter((w) => w.id !== id),
});

export const updateSettings = (data: ClinicFinanceData, patch: Partial<ClinicFinanceSettings>): ClinicFinanceData => {
  const s = { ...data.settings };
  if (patch.monthlyWithdrawal !== undefined) s.monthlyWithdrawal = money(patch.monthlyWithdrawal);
  if (patch.withdrawalDay !== undefined && Number.isFinite(patch.withdrawalDay)) {
    s.withdrawalDay = clamp(Math.round(patch.withdrawalDay), 1, 28);
  }
  if (patch.reserveMonthsTarget !== undefined && Number.isFinite(patch.reserveMonthsTarget)) {
    s.reserveMonthsTarget = clamp(Math.round(patch.reserveMonthsTarget), 0, 24);
  }
  return { ...data, settings: s };
};
