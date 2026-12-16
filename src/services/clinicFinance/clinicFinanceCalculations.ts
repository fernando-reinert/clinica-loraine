// src/services/clinicFinance/clinicFinanceCalculations.ts
// Funções PURAS (sem rede, sem localStorage): recebem dados e devolvem resultado. Regras no registro
// docs/trabalho/2026-12-07-gestao-financeira-clinica.md, seção "Regras de cálculo".
// Dinheiro: somas em centavos inteiros; resultado devolvido em reais com 2 casas.
import { todayBrISO } from '../../utils/dateUtils';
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
  Withdrawal,
} from './types';
import { insightMoneyToken as money, LOW_MARGIN_PCT } from './types';

// ─── Helpers internos ────────────────────────────────────────────────────────

const toCents = (n: number | null | undefined): number => {
  const v = Number(n ?? 0);
  return Number.isFinite(v) ? Math.round(v * 100) : 0;
};
const fromCents = (c: number): number => c / 100;

const MONTH_NAMES_LONG = [
  'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro',
];
const MONTH_NAMES_SHORT = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

const parseMonth = (month: MonthKey): { y: number; m: number } | null => {
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  if (m < 1 || m > 12) return null;
  return { y, m };
};

/** Último dia do mês (aritmética de calendário; não depende do fuso do computador). */
const daysInMonth = (y: number, m: number): number => {
  if (m === 2) return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 29 : 28;
  return [4, 6, 9, 11].includes(m) ? 30 : 31;
};

const pad2 = (n: number): string => String(n).padStart(2, '0');

const dayMonth = (iso: DateISO): string => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

// ─── Meses ───────────────────────────────────────────────────────────────────

/** Mês atual "YYYY-MM" no fuso de Brasília. */
export const currentMonthKey = (): MonthKey => todayBrISO().slice(0, 7);

/** Soma `delta` meses (pode ser negativo) a um mês "YYYY-MM". */
export const shiftMonth = (month: MonthKey, delta: number): MonthKey => {
  const p = parseMonth(month);
  if (!p) return month;
  const idx = p.y * 12 + (p.m - 1) + Math.trunc(delta);
  const y = Math.floor(idx / 12);
  const m = idx - y * 12 + 1;
  return `${String(y).padStart(4, '0')}-${pad2(m)}`;
};

/** "dezembro de 2026". */
export const monthLabelLong = (month: MonthKey): string => {
  const p = parseMonth(month);
  return p ? `${MONTH_NAMES_LONG[p.m - 1]} de ${p.y}` : month;
};

/** "dez/26". */
export const monthLabelShort = (month: MonthKey): string => {
  const p = parseMonth(month);
  return p ? `${MONTH_NAMES_SHORT[p.m - 1]}/${pad2(p.y % 100)}` : month;
};

// ─── Despesas ────────────────────────────────────────────────────────────────

/** Despesas que valem em `month` (únicas do mês + mensais ativas), com valor do mês, situação e atraso (hoje = `today`). */
export const expandExpenses = (
  expenses: ClinicExpense[],
  month: MonthKey,
  today: DateISO
): ExpenseOccurrence[] => {
  const p = parseMonth(month);
  if (!p) return [];
  const out: ExpenseOccurrence[] = [];

  for (const e of expenses) {
    const startMonth = e.startDate.slice(0, 7);
    const monthly = e.recurrence === 'monthly';
    const applies = monthly
      ? month >= startMonth && (e.endMonth == null || month <= e.endMonth)
      : month === startMonth;
    if (!applies) continue;

    const startDay = Number(e.startDate.slice(8, 10)) || 1;
    const dueDate = `${month}-${pad2(Math.min(startDay, daysInMonth(p.y, p.m)))}`;
    const adjusted = e.amountByMonth[month];
    const amount = adjusted ?? e.amount;
    const paidDate = e.paidByMonth[month] ?? null;
    const paid = paidDate !== null;

    out.push({
      expenseId: e.id,
      month,
      description: e.description,
      category: e.category,
      kind: e.kind,
      amount,
      dueDate,
      paid,
      paidDate,
      overdue: !paid && dueDate < today,
      recurrence: e.recurrence,
      amountAdjusted: adjusted !== undefined && toCents(adjusted) !== toCents(e.amount),
      notes: e.notes,
    });
  }

  return out.sort((a, b) => (a.dueDate === b.dueDate ? a.description.localeCompare(b.description, 'pt-BR') : a.dueDate < b.dueDate ? -1 : 1));
};

// ─── Resumo do mês ───────────────────────────────────────────────────────────

export interface BuildMonthSummaryArgs {
  month: MonthKey;
  operations: MonthOperations | undefined;
  totalReceivable: number;
  occurrences: ExpenseOccurrence[];
  withdrawals: Withdrawal[];
  settings: ClinicFinanceSettings;
  /** Margens (%) dos últimos até 3 meses com dados, para o ponto de equilíbrio. */
  recentMarginsPct: Array<number | null>;
  /** Despesas fixas dos últimos até 3 meses (para a reserva sugerida). */
  recentFixedExpenses: number[];
}

const sumCents = <T,>(list: T[], pick: (t: T) => number): number =>
  list.reduce((s, t) => s + toCents(pick(t)), 0);

/** Média simples das margens (%) conhecidas; null se não há nenhuma. */
const averageMargin = (list: Array<number | null>): number | null => {
  const margins = list.filter((m): m is number => m !== null && Number.isFinite(m));
  return margins.length > 0 ? margins.reduce((s, m) => s + m, 0) / margins.length : null;
};

export const buildMonthSummary =(args: BuildMonthSummaryArgs): MonthSummary => {
  const { month, operations: ops, occurrences, settings } = args;

  const billedC = toCents(ops?.billed);
  const costC = toCents(ops?.productCost);
  const grossC = billedC - costC;

  const expTotalC = sumCents(occurrences, (o) => o.amount);
  const expFixedC = sumCents(occurrences.filter((o) => o.kind === 'fixa'), (o) => o.amount);
  const expVarC = expTotalC - expFixedC;
  const expPaidC = sumCents(occurrences.filter((o) => o.paid), (o) => o.amount);
  const expPendingC = expTotalC - expPaidC;

  // Resultado da clínica = pelo que foi VENDIDO (competência) menos custo e despesas. NÃO é dinheiro em caixa:
  // o caixa é `received` (bruto, antes das taxas de cartão).
  const resultC = grossC - expTotalC;

  const plannedC = toCents(settings.monthlyWithdrawal);
  const doneC = sumCents(args.withdrawals.filter((w) => w.month === month), (w) => w.amount);
  const leftC = resultC - plannedC;

  // Ponto de equilíbrio: (fixas + retirada) / margem média. Sem margem positiva => null (não inventa número).
  const avgMargin = averageMargin(args.recentMarginsPct);
  const marginOk = avgMargin !== null && avgMargin > 0;
  const breakEvenBilled = marginOk ? fromCents(Math.round(((expFixedC + plannedC) / (avgMargin / 100)))) : null;

  // Reserva: meta de meses x média das despesas fixas recentes. null se não há despesa fixa nenhuma.
  // `recentFixedExpenses` vem do hook do mais recente para o mais antigo. Meses ANTERIORES à primeira despesa
  // cadastrada (zeros no fim da lista, os mais antigos) não entram na média; zeros no meio ou no começo entram.
  // Limitação: aqui só há os valores, sem o mês de cada um; se a ordem mudar no hook, esta regra precisa acompanhar.
  const fixedCents = args.recentFixedExpenses.map(toCents);
  while (fixedCents.length > 1 && fixedCents[fixedCents.length - 1] === 0 && fixedCents.some((c) => c > 0)) fixedCents.pop();
  const avgFixedC = fixedCents.length > 0 ? fixedCents.reduce((s, c) => s + c, 0) / fixedCents.length : 0;
  const reserveSuggested = avgFixedC > 0 ? fromCents(Math.round(avgFixedC * settings.reserveMonthsTarget)) : null;

  return {
    month,
    billed: fromCents(billedC),
    productCost: fromCents(costC),
    grossProfit: fromCents(grossC),
    marginPct: billedC > 0 ? (grossC / billedC) * 100 : null,
    proceduresMissingCost: ops?.proceduresMissingCost ?? 0,
    expensesTotal: fromCents(expTotalC),
    expensesFixed: fromCents(expFixedC),
    expensesVariable: fromCents(expVarC),
    expensesPaid: fromCents(expPaidC),
    expensesPending: fromCents(expPendingC),
    expensesOverdueCount: occurrences.filter((o) => o.overdue).length,
    operatingResult: fromCents(resultC),
    received: fromCents(toCents(ops?.received)),
    totalReceivable: fromCents(toCents(args.totalReceivable)),
    withdrawalPlanned: fromCents(plannedC),
    withdrawalDone: fromCents(doneC),
    withdrawalRemaining: fromCents(Math.max(0, plannedC - doneC)),
    leftAfterWithdrawal: fromCents(leftC),
    breakEvenBilled,
    breakEvenMarginPct: marginOk ? avgMargin : null,
    reserveSuggested,
  };
};

// ─── Série ───────────────────────────────────────────────────────────────────

/** Série dos últimos `count` meses terminando em `endMonth` (inclusive), em ordem crescente. */
export const buildSeries = (
  operations: ClinicOperations,
  data: ClinicFinanceData,
  endMonth: MonthKey,
  count: number,
  today: DateISO
): MonthSeriesPoint[] => {
  const points: MonthSeriesPoint[] = [];
  const n = Math.max(0, Math.trunc(count));
  for (let i = n - 1; i >= 0; i--) {
    const month = shiftMonth(endMonth, -i);
    const ops = operations.months.find((m) => m.month === month);
    const expC = sumCents(expandExpenses(data.expenses, month, today), (o) => o.amount);
    const grossC = toCents(ops?.billed) - toCents(ops?.productCost);
    points.push({
      month,
      label: monthLabelShort(month),
      billed: fromCents(toCents(ops?.billed)),
      expenses: fromCents(expC),
      result: fromCents(grossC - expC),
      received: fromCents(toCents(ops?.received)),
      withdrawalDone: fromCents(sumCents(data.withdrawals.filter((w) => w.month === month), (w) => w.amount)),
    });
  }
  return points;
};

// ─── Auxiliar financeiro ─────────────────────────────────────────────────────

export interface BuildInsightsArgs {
  month: MonthKey;
  summary: MonthSummary;
  /** Série dos últimos 6 meses (inclui o mês selecionado quando é um dos últimos). */
  series: MonthSeriesPoint[];
  occurrences: ExpenseOccurrence[];
  /** Despesas dos próximos 7 dias a partir de `today` (de qualquer mês), não pagas. */
  upcomingExpenses: ExpenseOccurrence[];
  /** Procedimentos do mês (para margem baixa). */
  byProcedure: MonthOperations['byProcedure'];
  settings: ClinicFinanceSettings;
  today: DateISO;
  /**
   * Opcional: as mesmas margens (%) recentes passadas a `buildMonthSummary`. Serve só para distinguir "margem zero ou
   * negativa" de "sem dados" no ponto de equilíbrio. Sem ela, usa a margem do próprio mês (`summary.marginPct`).
   */
  recentMarginsPct?: Array<number | null>;
}

const MAX_INSIGHTS = 6;
/** Limiares (ajustáveis; são regras práticas, não normas). A margem baixa vem de `LOW_MARGIN_PCT` (types.ts). */
const RENT_SHARE_PCT = 25; // aluguel acima disso do vendido => atenção
const OVER_WITHDRAWAL_MONTHS = 2; // retirou mais que o resultado em 2 dos últimos 3 meses

const LEVEL_ORDER: Record<Insight['level'], number> = { alerta: 0, atencao: 1, ok: 2 };

/**
 * Avisos do "Auxiliar financeiro", por regras (sem IA), em português simples. Mais importante primeiro.
 * Dinheiro dentro de texto/título SÓ como marcador `[[brl:1234.56]]` (insightMoneyToken); a tela formata ou esconde.
 */
export const buildInsights = (args: BuildInsightsArgs): Insight[] => {
  const { summary: s, occurrences, upcomingExpenses, byProcedure, series, settings } = args;
  const list: Insight[] = [];
  const add = (id: string, level: Insight['level'], title: string, text: string) =>
    list.push({ id, level, title, text });

  // Mês sem venda e sem despesa (inclui meses futuros): só um aviso neutro, nunca alerta de retirada.
  if (toCents(s.billed) === 0 && toCents(s.expensesTotal) === 0) {
    return [
      {
        id: 'sem-movimento',
        level: 'ok',
        title: 'Ainda sem movimento neste mês',
        text: 'Não há procedimentos nem despesas neste mês. Quando houver, eu aviso o que merece atenção.',
      },
    ];
  }

  const hasSales = s.billed > 0;

  // Procedimento sem custo cadastrado deixa lucro, margem e equilíbrio otimistas: nenhum aviso "ok" que dependa
  // deles pode sair verde, e o texto diz isso.
  const missing = s.proceduresMissingCost;
  const missingNote = missing > 0
    ? ` Calculado sem o custo de ${missing === 1 ? '1 procedimento' : `${missing} procedimentos`}.`
    : '';
  const okIfCostKnown: Insight['level'] = missing > 0 ? 'atencao' : 'ok';

  // 1. Resultado do mês (pelo que foi vendido, não é caixa)
  if (s.operatingResult < 0) {
    if (hasSales) {
      add('resultado-negativo', 'alerta', 'A clínica está no vermelho neste mês',
        `Pelo que foi vendido, depois dos produtos e das despesas, o mês está em ${money(s.operatingResult)}. Isso é antes da sua retirada.`);
    } else {
      add('sem-vendas', 'atencao', 'Ainda não há procedimentos neste mês',
        `As despesas do mês somam ${money(s.expensesTotal)} e ainda não há vendas registradas para cobri-las.`);
    }
  }

  // 2. Não cobre a retirada
  if (hasSales && s.withdrawalPlanned > 0 && s.leftAfterWithdrawal < 0) {
    add('retirada-nao-coberta', 'alerta', 'A clínica não cobre a sua retirada',
      `Pelo que foi vendido, para retirar ${money(s.withdrawalPlanned)} neste mês faltam ${money(-s.leftAfterWithdrawal)}. Retirar mais do que a clínica gera tira dinheiro do caixa.`);
  }

  // 3. Despesas atrasadas
  const overdue = occurrences.filter((o) => o.overdue);
  if (overdue.length > 0) {
    const total = fromCents(sumCents(overdue, (o) => o.amount));
    add('despesas-atrasadas', 'alerta',
      overdue.length === 1 ? '1 despesa atrasada' : `${overdue.length} despesas atrasadas`,
      `Total atrasado: ${money(total)}. Veja a lista de despesas e marque como paga as que já pagou.`);
  }

  // 4. Vencendo em 7 dias
  if (upcomingExpenses.length > 0) {
    const total = fromCents(sumCents(upcomingExpenses, (o) => o.amount));
    const first = upcomingExpenses.reduce((a, b) => (b.dueDate < a.dueDate ? b : a)).dueDate;
    add('despesas-vencendo', 'atencao',
      upcomingExpenses.length === 1 ? '1 despesa vence em até 7 dias' : `${upcomingExpenses.length} despesas vencem em até 7 dias`,
      `Somam ${money(total)}; a primeira vence em ${dayMonth(first)}.`);
  }

  // 5. Procedimentos sem custo
  if (missing > 0) {
    add('sem-custo', 'atencao',
      missing === 1 ? '1 procedimento sem custo cadastrado' : `${missing} procedimentos sem custo cadastrado`,
      'O lucro deles está maior do que o real, porque o custo do produto não entrou na conta. Cadastre o custo para ver o número certo.');
  }

  // 6. Margem baixa (a linha "Ajustes e diferenças", count 0, não é procedimento: fica de fora)
  if (hasSales && s.marginPct !== null && s.marginPct < LOW_MARGIN_PCT) {
    const lowest = byProcedure
      .filter((r) => r.count > 0 && r.marginPct !== null && r.billed > 0)
      .sort((a, b) => (a.marginPct as number) - (b.marginPct as number))
      .slice(0, 2);
    const names = lowest.map((r) => `${r.name} (${Math.round(r.marginPct as number)}%)`).join(' e ');
    const base = s.marginPct <= 0
      ? 'O que foi vendido neste mês não cobre nem o custo dos produtos.'
      : `De cada 100 reais vendidos, sobram ${Math.round(s.marginPct)} reais depois do produto.`;
    add('margem-baixa', 'atencao', 'Margem do mês baixa', base + (names ? ` Menor margem: ${names}.` : ''));
  }

  // 7. Retirou mais do que o resultado
  const last3 = series.slice(-3);
  const overMonths = last3.filter((p) => p.withdrawalDone > 0 && p.withdrawalDone > p.result).length;
  if (overMonths >= OVER_WITHDRAWAL_MONTHS) {
    add('retirada-acima-do-resultado', 'atencao', 'Você retirou mais do que a clínica gerou',
      `Em ${overMonths} dos últimos ${last3.length} meses a retirada foi maior que o resultado da clínica (pelo que foi vendido). Vale rever o valor da retirada ou as despesas.`);
  }

  // 8. Peso do aluguel
  if (hasSales) {
    const rent = fromCents(sumCents(occurrences.filter((o) => o.category === 'aluguel'), (o) => o.amount));
    const share = (rent / s.billed) * 100;
    if (rent > 0 && share > RENT_SHARE_PCT) {
      add('aluguel-pesado', 'atencao', 'O aluguel pesa no faturamento',
        `O aluguel (${money(rent)}) é ${Math.round(share)}% do que foi vendido neste mês. Acima de ${RENT_SHARE_PCT}% costuma apertar o caixa.`);
    }
  }

  // 9. Cobre a retirada: só "ok" se o resultado cobre E o caixa também (e sem custo faltando).
  if (hasSales && s.withdrawalPlanned > 0 && s.leftAfterWithdrawal >= 0) {
    if (toCents(s.received) >= toCents(s.withdrawalPlanned)) {
      add('retirada-coberta', okIfCostKnown, 'A clínica cobre a sua retirada',
        `Pelo que foi vendido, sobraram ${money(s.leftAfterWithdrawal)} depois da sua retirada de ${money(s.withdrawalPlanned)}. ` +
          `No caixa entraram ${money(s.received)} neste mês (bruto, antes das taxas de cartão).${missingNote}`);
    } else {
      add('retirada-sem-caixa', 'atencao', 'No papel a clínica cobre a retirada, mas o caixa não',
        `No papel a clínica cobre a sua retirada, mas só entraram ${money(s.received)} no caixa neste mês ` +
          `(bruto, antes das taxas de cartão); a retirada planejada é ${money(s.withdrawalPlanned)}. ` +
          `Parte do que foi vendido ainda não foi recebido. Confira o saldo antes de retirar.${missingNote}`);
    }
  }

  // 10. Ponto de equilíbrio
  if (s.breakEvenBilled === null) {
    const margin = averageMargin(args.recentMarginsPct ?? [s.marginPct]);
    if (margin !== null && margin <= 0) {
      add('equilibrio-margem-ruim', 'atencao', 'Ponto de equilíbrio: a margem recente é zero ou negativa',
        'Com a margem dos últimos meses em zero ou negativa, não dá para calcular quanto precisa vender para empatar: ' +
          'cada venda não cobre o custo do produto. Vale rever os preços e os custos dos procedimentos.');
    } else {
      add('equilibrio-sem-dados', 'atencao', 'Ponto de equilíbrio: ainda sem dados suficientes',
        'Preciso de procedimentos com valor cobrado e custo cadastrado nos últimos meses para calcular quanto você precisa vender.');
    }
  } else if (s.billed >= s.breakEvenBilled) {
    add('equilibrio-ok', okIfCostKnown, 'Você já passou do ponto de equilíbrio',
      `Para pagar as despesas fixas e a retirada, precisa vender ${money(s.breakEvenBilled)} no mês. Já vendeu ${money(s.billed)}.${missingNote}`);
  } else {
    add('equilibrio-falta', 'atencao', 'Ainda falta vender para empatar',
      `Para pagar as despesas fixas e a retirada, precisa vender ${money(s.breakEvenBilled)} no mês. Já vendeu ${money(s.billed)}; faltam ${money(s.breakEvenBilled - s.billed)}.` +
        (missing > 0 ? ` Esse valor está calculado sem o custo de ${missing === 1 ? '1 procedimento' : `${missing} procedimentos`}; o real pode ser maior.` : ''));
  }

  // 11. Reserva
  if (s.reserveSuggested !== null && s.reserveSuggested > 0) {
    add('reserva', 'ok', 'Reserva sugerida',
      `Uma meta prática é guardar ${money(s.reserveSuggested)} (${settings.reserveMonthsTarget} meses de despesas fixas). É uma sugestão sua para ajustar, não uma regra oficial.`);
  }

  // Ordem: alerta > atenção > ok (estável: mantém a ordem das regras dentro do mesmo nível).
  return list
    .map((ins, i) => ({ ins, i }))
    .sort((a, b) => LEVEL_ORDER[a.ins.level] - LEVEL_ORDER[b.ins.level] || a.i - b.i)
    .map((x) => x.ins)
    .slice(0, MAX_INSIGHTS);
};
