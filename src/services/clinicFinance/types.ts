// src/services/clinicFinance/types.ts
// Contrato da página "Gestão da Clínica". NÃO mude nomes nem formatos sem avisar a sessão principal:
// a tela (Rafael) e os serviços (Noemi) são escritos em paralelo em cima destes tipos.
// Valores em reais (number, 2 casas); datas "YYYY-MM-DD"; meses "YYYY-MM" (fuso de Brasília).

export type MonthKey = string; // "YYYY-MM"
export type DateISO = string; // "YYYY-MM-DD"

// ─── Despesas ────────────────────────────────────────────────────────────────

export type ExpenseCategory =
  | 'aluguel'
  | 'agua'
  | 'luz'
  | 'internet'
  | 'faxineira'
  | 'manutencao'
  | 'reforma'
  | 'insumos'
  | 'marketing'
  | 'contador_impostos'
  | 'entrega'
  | 'salarios'
  | 'outros';

export type ExpenseKind = 'fixa' | 'variavel';
export type ExpenseRecurrence = 'none' | 'monthly';

export const EXPENSE_CATEGORIES: ReadonlyArray<{
  value: ExpenseCategory;
  label: string;
  defaultKind: ExpenseKind;
}> = [
  { value: 'aluguel', label: 'Aluguel', defaultKind: 'fixa' },
  { value: 'agua', label: 'Água', defaultKind: 'fixa' },
  { value: 'luz', label: 'Luz', defaultKind: 'fixa' },
  { value: 'internet', label: 'Internet', defaultKind: 'fixa' },
  { value: 'faxineira', label: 'Faxineira', defaultKind: 'fixa' },
  { value: 'salarios', label: 'Salários e equipe', defaultKind: 'fixa' },
  { value: 'contador_impostos', label: 'Contador e impostos', defaultKind: 'fixa' },
  { value: 'manutencao', label: 'Manutenção', defaultKind: 'variavel' },
  { value: 'reforma', label: 'Reforma e obras', defaultKind: 'variavel' },
  { value: 'insumos', label: 'Produtos e materiais', defaultKind: 'variavel' },
  { value: 'marketing', label: 'Marketing', defaultKind: 'variavel' },
  { value: 'entrega', label: 'Entrega e frete', defaultKind: 'variavel' },
  { value: 'outros', label: 'Outros', defaultKind: 'variavel' },
];

/** Despesa cadastrada pelo usuário (uma vez ou todo mês). */
export interface ClinicExpense {
  id: string;
  description: string;
  category: ExpenseCategory;
  kind: ExpenseKind;
  /** Valor base (reais). */
  amount: number;
  /** Primeiro vencimento. Define o dia do mês das próximas ocorrências. */
  startDate: DateISO;
  recurrence: ExpenseRecurrence;
  /** Última competência (inclusive) de uma despesa mensal; null = sem fim. */
  endMonth: MonthKey | null;
  /** Competência -> data em que foi paga. */
  paidByMonth: Record<MonthKey, DateISO>;
  /** Competência -> valor diferente do base naquele mês (ex.: conta de luz). */
  amountByMonth: Record<MonthKey, number>;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Dados para criar uma despesa. */
export interface NewExpenseInput {
  description: string;
  category: ExpenseCategory;
  kind: ExpenseKind;
  amount: number;
  startDate: DateISO;
  recurrence: ExpenseRecurrence;
  endMonth?: MonthKey | null;
  notes?: string | null;
}

/** Uma despesa "expandida" para um mês específico (o que a tela lista). */
export interface ExpenseOccurrence {
  expenseId: string;
  month: MonthKey;
  description: string;
  category: ExpenseCategory;
  kind: ExpenseKind;
  /** Valor daquele mês (já considera `amountByMonth`). */
  amount: number;
  /** Vencimento daquele mês. */
  dueDate: DateISO;
  paid: boolean;
  paidDate: DateISO | null;
  /** true quando não está paga e o vencimento já passou (hoje em Brasília). */
  overdue: boolean;
  recurrence: ExpenseRecurrence;
  /** true quando o valor do mês foi ajustado (difere do base). */
  amountAdjusted: boolean;
  notes: string | null;
}

// ─── Retirada (pró-labore) e configurações ──────────────────────────────────

export interface Withdrawal {
  id: string;
  month: MonthKey;
  amount: number;
  date: DateISO;
  notes: string | null;
}

export interface NewWithdrawalInput {
  month: MonthKey;
  amount: number;
  date: DateISO;
  notes?: string | null;
}

export interface ClinicFinanceSettings {
  /** Retirada mensal planejada (padrão 4000). */
  monthlyWithdrawal: number;
  /** Dia do mês em que costuma retirar (1 a 28). */
  withdrawalDay: number;
  /** Meta de reserva, em meses de despesas fixas (padrão 3; sugestão, sem norma oficial). */
  reserveMonthsTarget: number;
}

/** Tudo o que o usuário cadastra (vai para o armazenamento). */
export interface ClinicFinanceData {
  version: 1;
  settings: ClinicFinanceSettings;
  expenses: ClinicExpense[];
  withdrawals: Withdrawal[];
}

// ─── Operações lidas do Controle Financeiro (dados reais) ───────────────────

export interface ProcedureMarginRow {
  name: string;
  count: number;
  billed: number; // valor cobrado
  productCost: number; // custo do produto
  profit: number; // billed - productCost
  marginPct: number | null; // profit / billed * 100; null se billed = 0
  /** Quantos desses procedimentos estão sem custo cadastrado (total_cost nulo ou 0). */
  missingCostCount: number;
}

export interface MonthOperations {
  month: MonthKey;
  procedureCount: number;
  billed: number;
  productCost: number;
  grossProfit: number;
  marginPct: number | null;
  /** Entrou no caixa no mês (pagamentos recebidos, bruto, cada um uma vez). */
  received: number;
  proceduresMissingCost: number;
  byProcedure: ProcedureMarginRow[];
}

export interface ClinicOperations {
  /** Ordem crescente, do primeiro mês com dados até o mês atual (meses sem movimento incluídos com zeros). */
  months: MonthOperations[];
  /** Total que ainda falta receber hoje (parcelas pendentes, saldo real). */
  totalReceivable: number;
  generatedAt: string;
}

// ─── Resumo, série e auxiliar ───────────────────────────────────────────────

export interface MonthSummary {
  month: MonthKey;
  // Vendido (competência)
  billed: number;
  productCost: number;
  grossProfit: number;
  marginPct: number | null;
  proceduresMissingCost: number;
  // Despesas do mês
  expensesTotal: number;
  expensesFixed: number;
  expensesVariable: number;
  expensesPaid: number;
  expensesPending: number;
  expensesOverdueCount: number;
  // Resultado da clínica = lucro bruto - despesas
  operatingResult: number;
  // Caixa
  received: number;
  totalReceivable: number;
  // Retirada
  withdrawalPlanned: number;
  withdrawalDone: number;
  withdrawalRemaining: number; // max(0, planejada - feita)
  /** Resultado da clínica - retirada planejada. Negativo = a clínica não cobre a retirada. */
  leftAfterWithdrawal: number;
  // Ponto de equilíbrio (vendido necessário no mês). null = sem dados suficientes.
  breakEvenBilled: number | null;
  /** Margem usada no ponto de equilíbrio (média dos últimos até 3 meses com dados). */
  breakEvenMarginPct: number | null;
  /** Reserva sugerida em reais (meta de meses x média de despesas fixas). null = sem dados. */
  reserveSuggested: number | null;
}

export interface MonthSeriesPoint {
  month: MonthKey;
  /** Ex.: "dez/26". */
  label: string;
  billed: number;
  expenses: number;
  result: number; // lucro bruto - despesas
  received: number;
  withdrawalDone: number;
}

export type InsightLevel = 'ok' | 'atencao' | 'alerta';

export interface Insight {
  id: string;
  level: InsightLevel;
  title: string;
  /** Frase simples, em português, para a Loraine. */
  text: string;
}

// ─── Valores dentro dos textos do Auxiliar ──────────────────────────────────
// O texto/título de um Insight NUNCA leva dinheiro já formatado: leva o marcador [[brl:1234.56]], e a tela troca
// pelo valor formatado (ou por "••••" quando "Ocultar valores" está ligado). Quem escreve insights usa
// `insightMoneyToken(valor)`; quem exibe usa `renderInsightText(texto, formatador)`.

/** Margem (%) abaixo da qual um procedimento é considerado de margem baixa. Número de protótipo, sem fonte oficial. */
export const LOW_MARGIN_PCT = 30;

export const insightMoneyToken = (reais: number): string => `[[brl:${(Math.round(reais * 100) / 100).toFixed(2)}]]`;

export const renderInsightText = (text: string, formatMoney: (reais: number) => string): string =>
  text.replace(/\[\[brl:(-?\d+(?:\.\d+)?)\]\]/g, (_match, n: string) => formatMoney(Number(n)));
