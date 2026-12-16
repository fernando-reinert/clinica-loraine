// src/services/clinicFinance/clinicFinanceService.ts
// Leitura dos dados REAIS do Controle Financeiro, reaproveitando os serviços de leitura que ele já usa
// (src/services/financial/financialService.ts). Somente leitura; não remove nenhum filtro existente;
// em erro, LANÇA exceção (a tela mostra erro; nunca devolver zeros silenciosos).
// Escopo de tenant/usuário: o mesmo das funções reaproveitadas (nenhuma query nova é feita aqui).
import {
  listFinancialRecordsWithItems,
  listInstallmentPayments,
  listInstallmentsByStatus,
  listManualPayments,
} from '../financial/financialService';
import type { FinancialRecord } from '../financial/financialService';
import { toBrDateISO } from '../../utils/dateUtils';
import { currentMonthKey, shiftMonth } from './clinicFinanceCalculations';
import type { ClinicOperations, MonthKey, MonthOperations, ProcedureMarginRow } from './types';

const cents = (v: unknown): number => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
};

interface RowAcc {
  name: string;
  count: number;
  billedC: number;
  costC: number;
  missingCostCount: number;
}

interface MonthAcc {
  procedureCount: number;
  billedC: number;
  costC: number;
  receivedC: number;
  missingCost: number;
  rows: Map<string, RowAcc>;
}

const newMonthAcc = (): MonthAcc => ({
  procedureCount: 0,
  billedC: 0,
  costC: 0,
  receivedC: 0,
  missingCost: 0,
  rows: new Map(),
});

const addRow = (acc: MonthAcc, rawName: string | null | undefined, count: number, billedC: number, costC: number, missing: number) => {
  const name = (rawName ?? '').trim() || 'Procedimento sem nome';
  const row = acc.rows.get(name) ?? { name, count: 0, billedC: 0, costC: 0, missingCostCount: 0 };
  row.count += count;
  row.billedC += billedC;
  row.costC += costC;
  row.missingCostCount += missing;
  acc.rows.set(name, row);
  acc.procedureCount += count;
  acc.missingCost += missing;
};

const addRecord = (acc: MonthAcc, record: FinancialRecord) => {
  const totalC = cents(record.total_amount);
  const totalCostC = cents(record.total_cost);
  acc.billedC += totalC;
  acc.costC += totalCostC;

  const items = record.items ?? [];
  let rowsBilledC = 0;
  let rowsCostC = 0;

  if (items.length > 0) {
    for (const it of items) {
      const qty = Number(it.quantity);
      const q = Number.isFinite(qty) && qty > 0 ? qty : 1;
      const itemBilledC = Math.round(Number(it.final_price_snapshot ?? 0) * q * 100) - cents(it.discount);
      const itemCostC = Math.round(Number(it.cost_price_snapshot ?? 0) * q * 100);
      rowsBilledC += itemBilledC;
      rowsCostC += itemCostC;
      addRow(acc, it.procedure_name_snapshot, q, itemBilledC, itemCostC, itemCostC > 0 ? 0 : q);
    }
    // Se os itens não fecham com o total do registro (dado antigo/editado), a diferença vira uma linha
    // visível, para a soma da tabela continuar igual ao "vendido" (nada some em silêncio).
    const diffBilled = totalC - rowsBilledC;
    const diffCost = totalCostC - rowsCostC;
    if (diffBilled !== 0 || diffCost !== 0) {
      addRow(acc, 'Ajustes e diferenças', 0, diffBilled, diffCost, 0);
    }
  } else {
    addRow(acc, record.procedure_type, 1, totalC, totalCostC, totalCostC > 0 ? 0 : 1);
  }
};

const toRow = (r: RowAcc): ProcedureMarginRow => {
  const profitC = r.billedC - r.costC;
  return {
    name: r.name,
    count: r.count,
    billed: r.billedC / 100,
    productCost: r.costC / 100,
    profit: profitC / 100,
    marginPct: r.billedC > 0 ? (profitC / r.billedC) * 100 : null,
    missingCostCount: r.missingCostCount,
  };
};

/** Procedimentos (valor cobrado e custo do produto), pagamentos recebidos e a receber, agregados por mês. */
export const getClinicOperations = async (): Promise<ClinicOperations> => {
  // Promise.all rejeita no primeiro erro: nada de resultado parcial.
  const [records, pending, paid, manual, ledger] = await Promise.all([
    listFinancialRecordsWithItems(),
    listInstallmentsByStatus('pendente'),
    listInstallmentsByStatus('pago'),
    listManualPayments(),
    listInstallmentPayments(),
  ]);

  // listInstallmentPayments() devolve [] em caso de erro (não lança). Parcela pendente com valor já pago
  // só existe se houve pagamento parcial, que sempre passa pelo ledger. Então ledger vazio + parcial = leitura falhou.
  if (ledger.length === 0 && pending.some((i) => cents(i.amount_paid) > 0)) {
    throw new Error('Não foi possível ler o histórico de pagamentos. Tente de novo.');
  }

  const byMonth = new Map<MonthKey, MonthAcc>();
  const acc = (month: MonthKey): MonthAcc => {
    let a = byMonth.get(month);
    if (!a) {
      a = newMonthAcc();
      byMonth.set(month, a);
    }
    return a;
  };
  const monthOf = (value: string | null | undefined, what: string): MonthKey => {
    const m = toBrDateISO(value).slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(m)) throw new Error(`Data inválida em ${what}.`);
    return m;
  };

  // Procedimentos: mês = data do atendimento (created_at em Brasília).
  for (const rec of records) addRecord(acc(monthOf(rec.created_at, 'procedimento')), rec);

  // Entrou no caixa, cada pagamento UMA vez (mesma lógica de completedEntries em FinancialControl.tsx):
  // 1) ledger (installment_payments) por payment_date; 2) avulsos por payment_date;
  // 3) parcelas quitadas pelo fluxo antigo SEM nenhuma linha no ledger, por paid_date || created_at
  //    (idêntico a `completedEntries` em FinancialControl.tsx, para os números baterem com o Controle Financeiro).
  for (const row of ledger) acc(monthOf(row.payment_date, 'pagamento')).receivedC += cents(row.amount);
  for (const mp of manual) acc(monthOf(mp.payment_date, 'pagamento avulso')).receivedC += cents(mp.total_amount);
  const ledgerInstallmentIds = new Set(ledger.map((p) => p.installment_id));
  for (const inst of paid) {
    if (ledgerInstallmentIds.has(inst.id)) continue;
    const when = inst.paid_date || inst.created_at;
    acc(monthOf(when, 'parcela paga')).receivedC += cents(inst.installment_value);
  }

  // A receber hoje: saldo real das parcelas pendentes (valor - já pago), só saldo positivo.
  const totalReceivableC = pending.reduce((s, i) => {
    const rem = cents(i.installment_value) - cents(i.amount_paid);
    return rem > 0 ? s + rem : s;
  }, 0);

  // Meses: do primeiro com dado até o mês atual, incluindo meses vazios. Dado em mês futuro fica de fora.
  const nowMonth = currentMonthKey();
  const known = Array.from(byMonth.keys()).filter((m) => m <= nowMonth).sort();
  const months: MonthOperations[] = [];
  if (known.length > 0) {
    for (let m = known[0]; m <= nowMonth; m = shiftMonth(m, 1)) {
      const a = byMonth.get(m) ?? newMonthAcc();
      const grossC = a.billedC - a.costC;
      months.push({
        month: m,
        procedureCount: a.procedureCount,
        billed: a.billedC / 100,
        productCost: a.costC / 100,
        grossProfit: grossC / 100,
        marginPct: a.billedC > 0 ? (grossC / a.billedC) * 100 : null,
        received: a.receivedC / 100,
        proceduresMissingCost: a.missingCost,
        byProcedure: Array.from(a.rows.values()).map(toRow).sort((x, y) => y.billed - x.billed),
      });
    }
  }

  return { months, totalReceivable: totalReceivableC / 100, generatedAt: new Date().toISOString() };
};
