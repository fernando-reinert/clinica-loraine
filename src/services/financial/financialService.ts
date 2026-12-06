// src/services/financial/financialService.ts
import { supabase } from '../supabase/client';
import logger from '../../utils/logger';
import { addMonthsISO } from '../../utils/dateUtils';

// ============================================
// TIPOS
// ============================================

export interface ProcedureCatalogItem {
  id: string;
  name: string;
  category: string;
  cost_price: number;
  sale_price: number;
  is_active: boolean;
}

export interface FinancialProcedureItem {
  id?: string;
  procedure_catalog_id: string;
  procedure_name_snapshot: string;
  cost_price_snapshot: number;
  final_price_snapshot: number;
  quantity: number;
  discount: number;
  profit_snapshot: number;
}

export interface FinancialRecord {
  id: string;
  patient_id: string;
  client_name: string;
  procedure_type?: string; // Legado - para registros antigos
  total_amount: number;
  total_cost: number;
  total_profit: number;
  profit_margin: number;
  total_installments: number;
  payment_method: string;
  first_payment_date: string;
  status: string;
  appointment_id?: string | null;
  created_at: string;
  items?: FinancialProcedureItem[]; // Itens quando carregados com join
}

export interface Installment {
  id: string;
  procedure_id: string;
  installment_number: number;
  installment_value: number;
  due_date: string;
  status: string;
  paid_date?: string | null;
  payment_method?: string | null;
  created_at: string;
  fee_percent_applied?: number | null;
  fee_amount?: number | null;
  net_amount?: number | null;
  payment_provider?: string | null;
  paid_at?: string | null;
  /** Quanto já foi pago desta parcela (permite pagamento parcial via registerProcedurePayment). */
  amount_paid?: number;
}

/** Quanto ainda falta pagar de uma parcela, considerando pagamentos parciais já aplicados. */
export const getInstallmentRemaining = (installment: Installment): number =>
  round2(Number(installment.installment_value) - Number(installment.amount_paid ?? 0));

export interface ProcedurePaymentAllocation {
  installment_id: string;
  procedure_id?: string;
  amount_applied: number;
  fully_paid: boolean;
}

export interface PatientFinancialSummary {
  overdue_total: number;
  pending_total: number;
  overdue_installments_count: number;
  paid_total: number;
  last_paid_at?: string | null;
}

export interface GrossNetBucket {
  gross: number;
  fee: number;
  net: number;
  count: number;
}

export interface PatientFinancialSummaryGrossNet {
  overdue: GrossNetBucket;
  pending: GrossNetBucket;
}

export interface FeeRuleRow {
  payment_method: string;
  installments: number | null;
  fee_percent: number;
}

/** Valida a data do procedimento (YYYY-MM-DD): formato real e não futura. */
const assertValidProcedureDate = (procedureDate: string): void => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(procedureDate) || Number.isNaN(new Date(procedureDate).getTime())) {
    throw new Error('Data do procedimento inválida');
  }
  if (procedureDate > todayISO()) {
    throw new Error('A data do procedimento não pode ser no futuro');
  }
};

/** Meio-dia evita virar o dia por diferença de fuso (procedures.created_at é timestamp sem fuso). */
const procedureDateToCreatedAt = (procedureDate: string): string => `${procedureDate}T12:00:00`;

export interface CreateFinancialRecordInput {
  patientId: string;
  patientName: string;
  items: FinancialProcedureItem[];
  installmentsConfig: {
    count: number;
    paymentMethod: string;
    firstPaymentDate: string;
  };
  appointmentId?: string | null;
  procedureType?: string; // Legado - para compatibilidade
  /** Data em que o procedimento foi realizado (YYYY-MM-DD). Omitido = agora (comportamento anterior). */
  procedureDate?: string | null;
}

export interface CreateFinancialRecordResult {
  record: FinancialRecord;
  removedFields?: string[]; // Campos que foram removidos do payload por não existirem no schema
}

export interface PatientFinancialTimelineRecord {
  record: FinancialRecord;
  installments: Installment[];
}

/** Registro financeiro do paciente com itens e parcelas explícitos (para tela dedicada). */
export interface PatientFinancialRecord {
  record: FinancialRecord;
  items: FinancialProcedureItem[];
  installments: Installment[];
}

export interface PatientFinancialTimeline {
  patient?: { id: string; name: string };
  records: PatientFinancialTimelineRecord[];
  manualPayments?: ManualPayment[];
}

export interface MonthlyGoal {
  month_year: string;
  target_gross: number;
  target_net: number;
  target_profit: number;
  created_at?: string;
}

/** Pagamento manual/avulso (não vinculado a procedimento). */
export interface ManualPayment {
  id: string;
  user_id?: string | null;
  patient_id: string;
  patient_name_snapshot: string;
  payment_method: string;
  payment_date: string;
  total_amount: number;
  description: string;
  notes?: string | null;
  status: string;
  created_at: string;
}

export interface CreateManualPaymentInput {
  patientId: string;
  patientName: string;
  paymentMethod: string;
  paymentDate: string;
  amount: number;
  description: string;
  notes?: string;
}

// ============================================
// FUNÇÕES HELPER
// ============================================

/**
 * Arredondamento consistente para 2 casas decimais (valores monetários)
 */
export const round2 = (n: number): number => Math.round(n * 100) / 100;

/**
 * Hoje em America/Sao_Paulo no formato YYYY-MM-DD (comparação segura)
 */
export const todayISO = (): string =>
  new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });

/**
 * Range do mês para filtro semiaberto [start, nextStart): evita datas inválidas (ex.: -31).
 * Entrada: monthYear "YYYY-MM". Saída: start = primeiro dia, nextStart = primeiro dia do mês seguinte.
 */
export function getMonthDateRange(monthYear: string): { start: string; nextStart: string } {
  const parts = (monthYear || '').trim().split('-');
  const y = parseInt(parts[0], 10);
  const m = parseInt(parts[1], 10);
  if (!Number.isFinite(y) || !Number.isFinite(m) || m < 1 || m > 12) {
    if (import.meta.env?.DEV) {
      logger.warn('[FINANCIAL] getMonthDateRange: monthYear inválido', { monthYear, parsed: { y, m } });
    }
    const fallback = new Date();
    const fy = fallback.getFullYear();
    const fm = fallback.getMonth() + 1;
    const start = `${fy}-${String(fm).padStart(2, '0')}-01`;
    const nextStart = fm === 12 ? `${fy + 1}-01-01` : `${fy}-${String(fm + 1).padStart(2, '0')}-01`;
    return { start, nextStart };
  }
  const YYYY = String(y);
  const MM = String(m).padStart(2, '0');
  const start = `${YYYY}-${MM}-01`;
  const nextStart = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
  return { start, nextStart };
}

/**
 * Parcela está atrasada? (due_date < hoje)
 */
export const isOverdueISO = (dueISO: string, todayISOStr: string): boolean => {
  const due = (dueISO || '').toString().split('T')[0];
  return !!due && due < todayISOStr;
};

/**
 * Calcula taxa e líquido a partir do bruto e percentual
 */
export function computeFeeNet(
  gross: number,
  feePercent: number
): { feeAmount: number; netAmount: number } {
  const feeAmount = round2((gross * feePercent) / 100);
  const netAmount = round2(gross - feeAmount);
  return { feeAmount, netAmount };
}

/**
 * Detecta se o erro é relacionado a coluna inexistente no schema
 */
const isColumnNotFoundError = (error: any): boolean => {
  if (!error) return false;
  
  const errorMessage = error.message?.toLowerCase() || '';
  const errorCode = error.code || '';
  
  return (
    errorCode === 'PGRST204' ||
    errorMessage.includes('could not find') ||
    errorMessage.includes('column') && errorMessage.includes('does not exist') ||
    errorMessage.includes('schema cache') ||
    errorMessage.includes('not found') && errorMessage.includes('column')
  );
};

/**
 * Detecta se o erro é de relação/tabela inexistente
 */
const isRelationNotFoundError = (error: any): boolean => {
  if (!error) return false;
  const msg = (error.message || '').toLowerCase();
  const code = error.code || '';
  return (
    code === 'PGRST116' ||
    (error as any)?.status === 404 ||
    msg.includes('relation') && msg.includes('does not exist') ||
    msg.includes('not found') && (msg.includes('relation') || msg.includes('table'))
  );
};

/**
 * Detecta se o erro indica que a tabela não existe (não auth/RLS/permission).
 * Usado para mostrar "execute migration" apenas quando a tabela realmente falta.
 */
function isTableMissingError(err: any, tableName: string): boolean {
  if (!err) return false;
  const code = err?.code || '';
  const status = (err as any)?.status ?? (err as any)?.statusCode;
  const msg = String(err?.message || '').toLowerCase();
  const details = String(err?.details || '').toLowerCase();
  const hint = String(err?.hint || '').toLowerCase();
  const combined = `${msg} ${details} ${hint}`;
  const tableLower = tableName.toLowerCase();

  // Postgres undefined_table
  if (code === '42P01') return true;

  // PostgREST "Not Found" / missing relation endpoint (varies)
  if (code === 'PGRST116') return true;

  // Some clients return 404 when resource doesn't exist
  if (status === 404 && combined.includes(tableLower)) return true;

  // Common text patterns
  if (combined.includes('does not exist') && combined.includes(tableLower)) return true;
  if (combined.includes('relation') && combined.includes('does not exist') && combined.includes(tableLower)) return true;

  return false;
}

/**
 * Tenta inserir registro financeiro com fallback automático para colunas ausentes
 * Retorna: { data, error, removedFields }
 */
const insertFinancialRecordWithFallback = async (
  payload: Record<string, any>
): Promise<{ data: any; error: any; removedFields: string[] }> => {
  // Campos opcionais que podem não existir no schema (ordem de remoção)
  const optionalFields = ['user_id', 'profit_margin', 'total_profit', 'total_cost'];
  
  // Log do payload inicial
  logger.info('[FINANCIAL] Tentando inserir registro financeiro', {
    payloadKeys: Object.keys(payload),
    optionalFieldsPresent: optionalFields.filter(f => payload[f] !== undefined),
  });

  // Primeira tentativa: com todos os campos
  let { data, error } = await supabase
    .from('procedures')
    .insert([payload])
    .select('*')
    .single();

  // Se sucesso, retornar
  if (!error && data) {
    logger.info('[FINANCIAL] Registro criado com todas as colunas', { id: data.id });
    return { data, error: null, removedFields: [] };
  }

  // Se erro não for de coluna inexistente, retornar erro original
  if (!isColumnNotFoundError(error)) {
    logger.error('[FINANCIAL] Erro não relacionado a coluna inexistente', { error });
    return { data: null, error, removedFields: [] };
  }

  // Fallback: remover campos opcionais e tentar novamente
  logger.warn('[FINANCIAL] Coluna não encontrada no schema, iniciando fallback', {
    errorMessage: error?.message,
    errorCode: error?.code,
  });

  const fallbackPayload = { ...payload };
  let removedFields: string[] = [];

  // Estratégia: remover todos os campos opcionais de uma vez e tentar
  // Se ainda falhar, tentar remover um por um
  for (const field of optionalFields) {
    if (fallbackPayload[field] !== undefined) {
      delete fallbackPayload[field];
      removedFields.push(field);
    }
  }

  // Tentar com todos os campos opcionais removidos
  logger.info('[FINANCIAL] Tentando sem campos opcionais', {
    removedFields,
    remainingPayloadKeys: Object.keys(fallbackPayload),
  });

  let retryResult = await supabase
    .from('procedures')
    .insert([fallbackPayload])
    .select('*')
    .single();

  if (!retryResult.error && retryResult.data) {
    logger.warn('[FINANCIAL] Registro criado com fallback (campos removidos)', {
      id: retryResult.data.id,
      removedFields,
    });
    return { data: retryResult.data, error: null, removedFields };
  }

  // Se ainda der erro de coluna, pode ser outro campo problemático
  if (isColumnNotFoundError(retryResult.error)) {
    logger.error('[FINANCIAL] Ainda há coluna inexistente após remover campos opcionais', {
      error: retryResult.error,
      removedFields,
    });
    // Retornar erro mas com informação dos campos já removidos
    return { data: null, error: retryResult.error, removedFields };
  }

  // Erro diferente (não é coluna inexistente)
  logger.error('[FINANCIAL] Erro diferente após remover campos opcionais', {
    error: retryResult.error,
    removedFields,
  });
  return { data: null, error: retryResult.error, removedFields };
};

// ============================================
// FUNÇÕES DE SERVIÇO
// ============================================

/**
 * Cria um registro financeiro completo:
 * 1. Calcula totais (amount, cost, profit, margin)
 * 2. Insere registro em procedures (com fallback para colunas ausentes)
 * 3. Insere itens em procedure_items (lote)
 * 4. Insere parcelas em installments (lote)
 * 
 * Retorna o registro criado e informações sobre campos removidos (se houver)
 */
export const createFinancialRecord = async (
  input: CreateFinancialRecordInput
): Promise<CreateFinancialRecordResult> => {
  try {
    const { patientId, patientName, items, installmentsConfig, appointmentId, procedureType, procedureDate } = input;

    // Validar itens
    if (!items || items.length === 0) {
      throw new Error('É necessário pelo menos um item de procedimento');
    }

    // Data retroativa: o financeiro usa procedures.created_at como data do atendimento.
    // Só sobrescreve quando a data é válida, não é futura e difere de hoje (hoje mantém o default do banco).
    let createdAtOverride: string | null = null;
    if (procedureDate) {
      assertValidProcedureDate(procedureDate);
      if (procedureDate !== todayISO()) createdAtOverride = procedureDateToCreatedAt(procedureDate);
    }

    // Calcular totais
    const totalAmount = items.reduce(
      (sum, item) => sum + (item.final_price_snapshot * item.quantity - item.discount),
      0
    );
    const totalCost = items.reduce(
      (sum, item) => sum + (item.cost_price_snapshot * item.quantity),
      0
    );
    const totalProfit = items.reduce((sum, item) => sum + item.profit_snapshot, 0);
    const profitMargin = totalAmount > 0 ? (totalProfit / totalAmount) * 100 : 0;

    // Preparar nome do procedimento (legado ou concatenado)
    const procedureTypeName = procedureType || items.map(i => i.procedure_name_snapshot).join(' + ');

    // 1. Criar registro financeiro com fallback
    // Obter user_id do contexto de autenticação
    const { data: { user } } = await supabase.auth.getUser();
    
    // Montar payload completo
    const fullPayload: Record<string, any> = {
      patient_id: patientId,
      client_name: patientName,
      procedure_type: procedureTypeName,
      total_amount: totalAmount,
      total_installments: installmentsConfig.count,
      payment_method: installmentsConfig.paymentMethod,
      first_payment_date: installmentsConfig.firstPaymentDate,
      status: 'pendente',
    };

    // Adicionar campos opcionais (podem não existir no schema)
    if (user?.id) {
      fullPayload.user_id = user.id;
    }
    if (appointmentId) {
      fullPayload.appointment_id = appointmentId;
    }
    if (createdAtOverride) {
      fullPayload.created_at = createdAtOverride;
    }
    fullPayload.total_cost = totalCost;
    fullPayload.total_profit = totalProfit;
    fullPayload.profit_margin = Number(profitMargin.toFixed(2));

    // Tentar inserir com fallback
    const insertResult = await insertFinancialRecordWithFallback(fullPayload);

    if (insertResult.error || !insertResult.data) {
      logger.error('[FINANCIAL] Erro ao criar registro financeiro após fallback', {
        error: insertResult.error,
        removedFields: insertResult.removedFields,
      });
      throw new Error(insertResult.error?.message || 'Erro ao criar registro financeiro');
    }

    const financialRecord = insertResult.data;
    
    // Se campos foram removidos, logar aviso
    if (insertResult.removedFields && insertResult.removedFields.length > 0) {
      logger.warn('[FINANCIAL] Registro criado sem alguns campos (schema desatualizado)', {
        removedFields: insertResult.removedFields,
        procedureId: financialRecord.id,
      });
    }

    const procedureId = financialRecord.id;

    // 2. Inserir itens em lote
    const itemsPayload = items.map(item => ({
      procedure_id: procedureId,
      procedure_catalog_id: item.procedure_catalog_id,
      procedure_name_snapshot: item.procedure_name_snapshot,
      cost_price_snapshot: item.cost_price_snapshot,
      final_price_snapshot: item.final_price_snapshot,
      quantity: item.quantity,
      discount: item.discount,
      profit_snapshot: item.profit_snapshot,
    }));

    const { error: itemsError } = await supabase.from('procedure_items').insert(itemsPayload);

    if (itemsError) {
      // Se a tabela não existir, apenas logar warning mas não falhar (compatibilidade)
      if (
        itemsError.code === 'PGRST116' || 
        itemsError.message?.includes('relation') || 
        itemsError.message?.includes('does not exist') ||
        itemsError.message?.includes('Not Found') ||
        (itemsError as any)?.status === 404
      ) {
        logger.warn('[FINANCIAL] Tabela procedure_items não encontrada. Execute a migration 20260121000000_financial_procedure_items.sql no Supabase.', { itemsError });
        // Não fazer rollback - permitir que o registro financeiro seja criado sem itens
        // Isso mantém compatibilidade enquanto a migration não é executada
      } else {
        // Rollback: remover registro financeiro apenas se for outro tipo de erro
        await supabase.from('procedures').delete().eq('id', procedureId);
        logger.error('[FINANCIAL] Erro ao inserir itens', { itemsError });
        throw new Error(itemsError.message || 'Erro ao inserir itens de procedimento');
      }
    }

    // 3. Calcular e inserir parcelas em lote
    const installmentValue = totalAmount / installmentsConfig.count;
    const installmentsPayload: any[] = [];

    for (let i = 0; i < installmentsConfig.count; i++) {
      installmentsPayload.push({
        procedure_id: procedureId,
        installment_number: i + 1,
        installment_value: Number(installmentValue.toFixed(2)),
        due_date: addMonthsISO(installmentsConfig.firstPaymentDate, i),
        status: 'pendente',
        payment_method: installmentsConfig.paymentMethod,
      });
    }

    const { error: installmentsError } = await supabase.from('installments').insert(installmentsPayload);

    if (installmentsError) {
      // Rollback: remover registro e itens (se a tabela existir)
      try {
        await supabase.from('procedure_items').delete().eq('procedure_id', procedureId);
      } catch (err: any) {
        // Ignorar se a tabela não existir
        logger.warn('[FINANCIAL] Não foi possível remover itens no rollback (tabela pode não existir)', { err });
      }
      await supabase.from('procedures').delete().eq('id', procedureId);
      logger.error('[FINANCIAL] Erro ao inserir parcelas', { installmentsError });
      throw new Error(installmentsError.message || 'Erro ao criar parcelas');
    }

    logger.info('[FINANCIAL] Registro financeiro criado com sucesso', {
      procedureId,
      totalAmount,
      itemsCount: items.length,
      installmentsCount: installmentsConfig.count,
      removedFields: insertResult.removedFields || [],
    });

    return {
      record: financialRecord as FinancialRecord,
      removedFields: insertResult.removedFields || [],
    };
  } catch (error: any) {
    logger.error('[FINANCIAL] Falha ao criar registro financeiro', {
      error: error?.message || String(error),
    });
    throw error;
  }
};

/**
 * Lista registros financeiros com seus itens (se existirem)
 */
export const listFinancialRecordsWithItems = async (): Promise<FinancialRecord[]> => {
  try {
    const { data: records, error } = await supabase
      .from('procedures')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) {
      logger.error('[FINANCIAL] Erro ao listar registros', { error });
      throw new Error(error.message || 'Erro ao listar registros financeiros');
    }

    if (!records || records.length === 0) {
      return [];
    }

    // Buscar itens para cada registro (se a tabela existir)
    const recordsWithItems = await Promise.all(
      records.map(async (record) => {
        try {
          const { data: items, error } = await supabase
            .from('procedure_items')
            .select('*')
            .eq('procedure_id', record.id)
            .order('created_at');

          // Se a tabela não existir (404), retornar sem itens (compatibilidade)
          if (error && (
            error.code === 'PGRST116' || 
            error.message?.includes('relation') || 
            error.message?.includes('does not exist') ||
            error.message?.includes('Not Found') ||
            (error as any)?.status === 404
          )) {
            logger.warn('[FINANCIAL] Tabela procedure_items não encontrada, retornando sem itens', { procedureId: record.id });
            return {
              ...record,
              items: [] as FinancialProcedureItem[],
            } as FinancialRecord;
          }

          if (error) {
            logger.warn('[FINANCIAL] Erro ao buscar itens', { error, procedureId: record.id });
          }

          return {
            ...record,
            items: (items || []) as FinancialProcedureItem[],
          } as FinancialRecord;
        } catch (err: any) {
          // Se der erro (tabela não existe), retornar sem itens
          logger.warn('[FINANCIAL] Erro ao buscar itens, retornando sem itens', { error: err?.message, procedureId: record.id });
          return {
            ...record,
            items: [] as FinancialProcedureItem[],
          } as FinancialRecord;
        }
      })
    );

    return recordsWithItems;
  } catch (error: any) {
    logger.error('[FINANCIAL] Falha ao listar registros com itens', {
      error: error?.message || String(error),
    });
    throw error;
  }
};

/**
 * Obtém percentual de taxa para provedor/método/parcelas (ex: InfinityPay).
 * pix/cash/bank_transfer => 0. debit_card => regra com installments IS NULL.
 * credit_card e infinit_tag => regra com installments (1..12).
 */
export const getFeePercent = async (
  provider: string,
  paymentMethod: string,
  installments?: number
): Promise<number> => {
  if (['pix', 'cash', 'bank_transfer'].includes(paymentMethod)) return 0;

  try {
    let query = supabase
      .from('payment_fee_rules')
      .select('fee_percent')
      .eq('provider', provider)
      .eq('payment_method', paymentMethod)
      .eq('is_active', true);

    if (paymentMethod === 'credit_card' || paymentMethod === 'infinit_tag') {
      const inst = installments != null ? Math.min(12, Math.max(1, installments)) : 1;
      query = query.eq('installments', inst);
    } else if (paymentMethod === 'debit_card') {
      query = query.is('installments', null);
    } else {
      return 0;
    }

    const { data, error } = await query.limit(1).maybeSingle();

    if (error) {
      if (isRelationNotFoundError(error)) {
        logger.warn('[FINANCIAL] Tabela payment_fee_rules não encontrada (execute a migration de fee rules)', {
          provider,
          paymentMethod,
        });
        return 0;
      }
      logger.warn('[FINANCIAL] Erro ao buscar regra de taxa', { error, provider, paymentMethod });
      return 0;
    }

    if (data?.fee_percent != null) return Number(data.fee_percent);
    return 0;
  } catch (err: any) {
    logger.warn('[FINANCIAL] getFeePercent falhou', { error: err?.message, provider, paymentMethod });
    return 0;
  }
};

/**
 * Lista regras de taxa ativas para um provedor (para cache em UI).
 */
export const listFeeRules = async (provider: string): Promise<FeeRuleRow[]> => {
  try {
    const { data, error } = await supabase
      .from('payment_fee_rules')
      .select('payment_method, installments, fee_percent')
      .eq('provider', provider)
      .eq('is_active', true);

    if (error) {
      if (isRelationNotFoundError(error)) {
        logger.warn('[FINANCIAL] Tabela payment_fee_rules não encontrada', { provider });
        return [];
      }
      logger.warn('[FINANCIAL] Erro ao listar regras de taxa', { error, provider });
      return [];
    }
    return (data || []).map((r: any) => ({
      payment_method: r.payment_method,
      installments: r.installments ?? null,
      fee_percent: Number(r.fee_percent ?? 0),
    }));
  } catch (err: any) {
    logger.warn('[FINANCIAL] listFeeRules falhou', { provider, error: err?.message });
    return [];
  }
};

/**
 * Lista parcelas agrupadas por status
 */
export const listInstallmentsByStatus = async (status: 'pendente' | 'pago'): Promise<Installment[]> => {
  try {
    const { data, error } = await supabase
      .from('installments')
      .select('*')
      .eq('status', status)
      .order('due_date', { ascending: true });

    if (error) {
      logger.error('[FINANCIAL] Erro ao listar parcelas', { error, status });
      throw new Error(error.message || 'Erro ao listar parcelas');
    }

    return (data || []) as Installment[];
  } catch (error: any) {
    logger.error('[FINANCIAL] Falha ao listar parcelas', {
      error: error?.message || String(error),
      status,
    });
    throw error;
  }
};

/**
 * Marca uma parcela como paga: calcula taxa pela regra (provider/método/parcelas), persiste snapshot na parcela.
 */
export const markInstallmentAsPaid = async (
  installmentId: string,
  paymentMethod: string
): Promise<void> => {
  try {
    const { data: installment, error: fetchInstError } = await supabase
      .from('installments')
      .select('*')
      .eq('id', installmentId)
      .single();

    if (fetchInstError || !installment) {
      logger.error('[FINANCIAL] Parcela não encontrada', { installmentId, error: fetchInstError });
      throw new Error(fetchInstError?.message || 'Parcela não encontrada');
    }

    const { data: procedure, error: procError } = await supabase
      .from('procedures')
      .select('id, total_installments, payment_method')
      .eq('id', (installment as any).procedure_id)
      .single();

    if (procError || !procedure) {
      logger.warn('[FINANCIAL] Procedimento não encontrado para parcela, usando fallback', {
        procedureId: (installment as any).procedure_id,
      });
    }

    const totalInstallments = (procedure as any)?.total_installments ?? 1;
    const provider =
      ['credit_card', 'debit_card', 'infinit_tag'].indexOf(paymentMethod) >= 0 ? 'infinitypay' : null;
    const installmentsCount =
      paymentMethod === 'credit_card' || paymentMethod === 'infinit_tag'
        ? Math.min(12, Math.max(1, totalInstallments))
        : undefined;

    let feePercent = 0;
    if (provider) {
      feePercent = await getFeePercent(provider, paymentMethod, installmentsCount);
    }

    const gross = Number((installment as any).installment_value);
    const { feeAmount, netAmount } = computeFeeNet(gross, feePercent);

    const now = new Date();
    const paidDateIso = todayISO();

    const fullUpdate: Record<string, any> = {
      status: 'pago',
      paid_date: paidDateIso,
      payment_method: paymentMethod,
      paid_at: now.toISOString(),
      payment_provider: provider,
      fee_percent_applied: feePercent,
      fee_amount: feeAmount,
      net_amount: netAmount,
    };

    let result = await supabase.from('installments').update(fullUpdate).eq('id', installmentId).select();

    if (result.error && isColumnNotFoundError(result.error)) {
      logger.warn('[FINANCIAL] Colunas de fee não existem, atualizando apenas campos legados', {
        installmentId,
      });
      const legacyUpdate = {
        status: 'pago',
        paid_date: paidDateIso,
        payment_method: paymentMethod,
      };
      result = await supabase.from('installments').update(legacyUpdate).eq('id', installmentId).select();
    }

    if (result.error) {
      logger.error('[FINANCIAL] Erro ao marcar parcela como paga', { error: result.error, installmentId });
      throw new Error(result.error.message || 'Erro ao atualizar parcela');
    }

    logger.info('[FINANCIAL] Parcela marcada como paga', {
      installmentId,
      paymentMethod,
      provider,
      feePercent,
      feeAmount,
      netAmount,
    });
  } catch (error: any) {
    logger.error('[FINANCIAL] Falha ao marcar parcela como paga', {
      error: error?.message || String(error),
      installmentId,
    });
    throw error;
  }
};

/**
 * Registra um valor recebido de um paciente, abatendo automaticamente das
 * parcelas pendentes de TODOS os procedimentos dele (vencimento mais antigo
 * primeiro, cruzando procedimentos diferentes se necessário). Não exige que o
 * valor bata com nenhuma parcela específica. Roda no banco (RPC atômica),
 * rejeitando valores acima do total pendente do paciente.
 */
export const registerPatientPayment = async (
  patientId: string,
  amount: number,
  paymentMethod: string,
  paymentDate?: string
): Promise<ProcedurePaymentAllocation[]> => {
  if (!amount || amount <= 0) {
    throw new Error('Informe um valor maior que zero.');
  }
  try {
    const { data, error } = await supabase.rpc('register_patient_payment', {
      p_patient_id: patientId,
      p_amount: round2(amount),
      p_payment_method: paymentMethod,
      p_payment_date: paymentDate || todayISO(),
    });

    if (error) {
      logger.error('[FINANCIAL] registerPatientPayment erro', { error, patientId, amount });
      throw new Error(error.message || 'Erro ao registrar pagamento.');
    }

    const allocations = (data ?? []) as ProcedurePaymentAllocation[];
    logger.info('[FINANCIAL] Pagamento do paciente registrado e alocado', { patientId, amount, allocations });
    return allocations;
  } catch (err: any) {
    logger.error('[FINANCIAL] registerPatientPayment falhou', { error: err?.message, patientId, amount });
    throw err;
  }
};

/**
 * Atualiza método de pagamento de um registro e suas parcelas pendentes.
 * Não altera parcelas já pagas (preserva fee snapshot).
 */
export const updatePaymentMethod = async (
  procedureId: string,
  paymentMethod: string
): Promise<void> => {
  try {
    const procedurePayload: Record<string, any> = { payment_method: paymentMethod };
    if (['credit_card', 'debit_card', 'infinit_tag'].indexOf(paymentMethod) >= 0) {
      procedurePayload.payment_provider = 'infinitypay';
    }

    let recordResult = await supabase
      .from('procedures')
      .update(procedurePayload)
      .eq('id', procedureId);

    if (recordResult.error) {
      if (isColumnNotFoundError(recordResult.error) && procedurePayload.payment_provider) {
        delete procedurePayload.payment_provider;
        recordResult = await supabase.from('procedures').update(procedurePayload).eq('id', procedureId);
      }
      if (recordResult.error) {
        throw new Error(recordResult.error.message || 'Erro ao atualizar método de pagamento');
      }
    }

    // Apenas parcelas pendentes (não reescreve fee de parcelas já pagas)
    const { error: installmentsError } = await supabase
      .from('installments')
      .update({ payment_method: paymentMethod })
      .eq('procedure_id', procedureId)
      .eq('status', 'pendente');

    if (installmentsError) {
      logger.warn('[FINANCIAL] Erro ao atualizar método nas parcelas', { installmentsError });
    }

    logger.info('[FINANCIAL] Método de pagamento atualizado', { procedureId, paymentMethod });
  } catch (error: any) {
    logger.error('[FINANCIAL] Falha ao atualizar método de pagamento', {
      error: error?.message || String(error),
      procedureId,
    });
    throw error;
  }
};

/**
 * Corrige a data em que o procedimento foi realizado (procedures.created_at).
 * Não altera valores, parcelas nem pagamentos; apenas a data usada no histórico e nos relatórios.
 */
export const updateProcedureDate = async (
  procedureId: string,
  procedureDate: string
): Promise<void> => {
  assertValidProcedureDate(procedureDate);

  const { data, error } = await supabase
    .from('procedures')
    .update({ created_at: procedureDateToCreatedAt(procedureDate) })
    .eq('id', procedureId)
    .select('id');

  if (error) {
    logger.error('[FINANCIAL] Falha ao atualizar data do procedimento', { error, procedureId });
    throw new Error(error.message || 'Erro ao atualizar data do procedimento');
  }
  // RLS pode filtrar a linha sem erro: sem linha retornada, nada foi alterado
  if (!data || data.length === 0) {
    throw new Error('Registro não encontrado ou sem permissão para alterar');
  }
  logger.info('[FINANCIAL] Data do procedimento atualizada', { procedureId, procedureDate });
};

const emptyGrossNetBucket: GrossNetBucket = { gross: 0, fee: 0, net: 0, count: 0 };

/**
 * Resumo financeiro do paciente com bruto/taxa/líquido para atrasados e pendentes.
 */
export const getPatientFinancialSummaryGrossNet = async (
  patientId: string
): Promise<PatientFinancialSummaryGrossNet> => {
  const empty: PatientFinancialSummaryGrossNet = {
    overdue: { ...emptyGrossNetBucket },
    pending: { ...emptyGrossNetBucket },
  };

  try {
    const { data: procedures, error: procError } = await supabase
      .from('procedures')
      .select('id, payment_method, total_installments')
      .eq('patient_id', patientId);

    if (procError || !procedures?.length) return empty;

    const procedureIds = procedures.map((p: any) => p.id);
    const procMap = new Map<string, { payment_method: string; total_installments: number }>();
    procedures.forEach((p: any) => procMap.set(p.id, { payment_method: p.payment_method || 'pix', total_installments: p.total_installments ?? 1 }));

    const { data: installments, error: instError } = await supabase
      .from('installments')
      .select('procedure_id, installment_value, amount_paid, due_date')
      .in('procedure_id', procedureIds)
      .eq('status', 'pendente');

    if (instError || !installments?.length) return empty;

    const todayStr = todayISO();
    const feeCache = new Map<string, number>();

    const getCachedFeePercent = async (method: string, installmentsCount: number | undefined): Promise<number> => {
      const key = `${method}:${installmentsCount ?? 'null'}`;
      if (feeCache.has(key)) return feeCache.get(key)!;
      const pct = await getFeePercent('infinitypay', method, installmentsCount);
      feeCache.set(key, pct);
      return pct;
    };

    const overdue: GrossNetBucket = { gross: 0, fee: 0, net: 0, count: 0 };
    const pending: GrossNetBucket = { gross: 0, fee: 0, net: 0, count: 0 };

    for (const i of installments as any[]) {
      // Usa o saldo restante (não o valor cheio da parcela), já que pagamentos
      // parciais podem ter abatido parte dela sem mudar o status para "pago".
      const gross = Number(i.installment_value ?? 0) - Number(i.amount_paid ?? 0);
      if (gross <= 0) continue;
      const proc = procMap.get(i.procedure_id);
      const method = proc?.payment_method ?? 'pix';
      const installmentsCount =
        ['credit_card', 'infinit_tag'].includes(method) ? (proc?.total_installments ?? 1) : undefined;
      const feePercent = await getCachedFeePercent(method, installmentsCount);
      const { feeAmount, netAmount } = computeFeeNet(gross, feePercent);

      const dueStr = (i.due_date || '').toString().split('T')[0];
      const isOverdue = !!dueStr && dueStr < todayStr;

      if (isOverdue) {
        overdue.gross += gross;
        overdue.fee += feeAmount;
        overdue.net += netAmount;
        overdue.count += 1;
      } else {
        pending.gross += gross;
        pending.fee += feeAmount;
        pending.net += netAmount;
        pending.count += 1;
      }
    }

    return {
      overdue: {
        gross: round2(overdue.gross),
        fee: round2(overdue.fee),
        net: round2(overdue.net),
        count: overdue.count,
      },
      pending: {
        gross: round2(pending.gross),
        fee: round2(pending.fee),
        net: round2(pending.net),
        count: pending.count,
      },
    };
  } catch (err: any) {
    logger.error('[FINANCIAL] getPatientFinancialSummaryGrossNet falhou', { patientId, error: err?.message });
    return empty;
  }
};

/**
 * Resumo financeiro do paciente (view ou agregação em cliente).
 */
export const getPatientFinancialSummary = async (
  patientId: string
): Promise<PatientFinancialSummary> => {
  const empty: PatientFinancialSummary = {
    overdue_total: 0,
    pending_total: 0,
    overdue_installments_count: 0,
    paid_total: 0,
  };

  try {
    const { data, error } = await supabase
      .from('patient_financial_summary')
      .select('overdue_installments_count, overdue_total, pending_total, paid_total, last_paid_at')
      .eq('patient_id', patientId)
      .maybeSingle();

    if (!error && data) {
      return {
        overdue_total: Number(data.overdue_total ?? 0),
        pending_total: Number(data.pending_total ?? 0),
        overdue_installments_count: Number(data.overdue_installments_count ?? 0),
        paid_total: Number(data.paid_total ?? 0),
        last_paid_at: data.last_paid_at ?? null,
      };
    }

    if (error && isRelationNotFoundError(error)) {
      logger.warn('[FINANCIAL] View patient_financial_summary não encontrada, usando fallback por procedimentos/parcelas');
    }

    const { data: procedures, error: procError } = await supabase
      .from('procedures')
      .select('id')
      .eq('patient_id', patientId);

    if (procError || !procedures?.length) return empty;

    const procedureIds = procedures.map((p: { id: string }) => p.id);
    const { data: installments, error: instError } = await supabase
      .from('installments')
      .select('status, due_date, installment_value, paid_at, paid_date')
      .in('procedure_id', procedureIds);

    if (instError || !installments?.length) return empty;

    const todayStr = todayISO();
    let overdue_total = 0;
    let pending_total = 0;
    let paid_total = 0;

    for (const i of installments as any[]) {
      const due = (i.due_date || '').toString().split('T')[0];
      if (i.status === 'pendente') {
        pending_total += Number(i.installment_value ?? 0);
        if (due && due < todayStr) overdue_total += Number(i.installment_value ?? 0);
      } else if (i.status === 'pago') {
        paid_total += Number(i.installment_value ?? 0);
      }
    }

    const overdue_installments_count = (installments as any[]).filter(
      (i) => i.status === 'pendente' && ((i.due_date || '').toString().split('T')[0] || '') < todayStr
    ).length;

    return {
      overdue_total: round2(overdue_total),
      pending_total: round2(pending_total),
      overdue_installments_count,
      paid_total: round2(paid_total),
    };
  } catch (err: any) {
    logger.error('[FINANCIAL] getPatientFinancialSummary falhou', { patientId, error: err?.message });
    return empty;
  }
};

/**
 * Timeline financeira do paciente: registros (procedures) com parcelas + pagamentos manuais.
 */
export const getPatientFinancialTimeline = async (
  patientId: string
): Promise<PatientFinancialTimeline> => {
  const empty: PatientFinancialTimeline = { records: [], manualPayments: [] };

  try {
    const { data: procedures, error: procError } = await supabase
      .from('procedures')
      .select('*')
      .eq('patient_id', patientId)
      .order('created_at', { ascending: false });

    if (procError) return empty;

    const procedureIds = (procedures || []).map((p: any) => p.id);
    const itemsByProcedure = new Map<string, any[]>();
    const installmentsByProcedure = new Map<string, Installment[]>();

    if (procedureIds.length > 0) {
      const { data: itemsRows, error: itemsError } = await supabase
        .from('procedure_items')
        .select('*')
        .in('procedure_id', procedureIds)
        .order('created_at');

      if (!itemsError && itemsRows?.length) {
        (itemsRows as any[]).forEach((row: any) => {
          const list = itemsByProcedure.get(row.procedure_id) || [];
          list.push(row);
          itemsByProcedure.set(row.procedure_id, list);
        });
      }

      const { data: installmentsRows, error: instError } = await supabase
        .from('installments')
        .select('*')
        .in('procedure_id', procedureIds)
        .order('due_date', { ascending: true });

      if (!instError && installmentsRows?.length) {
        (installmentsRows as any[]).forEach((inst: any) => {
          const list = installmentsByProcedure.get(inst.procedure_id) || [];
          list.push(inst as Installment);
          installmentsByProcedure.set(inst.procedure_id, list);
        });
      }
    }

    const records: PatientFinancialTimelineRecord[] = (procedures || []).map((p: any) => {
      const items = itemsByProcedure.get(p.id) || [];
      const record: FinancialRecord = {
        ...p,
        items: items as FinancialProcedureItem[],
      } as FinancialRecord;
      const installments = installmentsByProcedure.get(p.id) || [];
      return { record, installments };
    });

    const firstRecord = (procedures || [])[0];
    let patient: { id: string; name: string } | undefined = firstRecord
      ? { id: patientId, name: (firstRecord as any).client_name || 'Paciente' }
      : undefined;

    let manualPaymentsList: ManualPayment[] = [];
    try {
      const { data: manualRows } = await supabase
        .from('manual_payments')
        .select('*')
        .eq('patient_id', patientId)
        .eq('status', 'pago')
        .order('payment_date', { ascending: false });
      manualPaymentsList = (manualRows || []) as ManualPayment[];
      if (manualPaymentsList.length > 0 && !patient) {
        patient = { id: patientId, name: manualPaymentsList[0].patient_name_snapshot || 'Paciente' };
      }
    } catch {
      // Tabela pode não existir; ignora
    }

    return { patient, records, manualPayments: manualPaymentsList };
  } catch (err: any) {
    logger.error('[FINANCIAL] getPatientFinancialTimeline falhou', { patientId, error: err?.message });
    return empty;
  }
};

/** Uma linha do extrato financeiro do paciente (histórico completo, estilo extrato bancário). */
export interface PatientStatementEntry {
  id: string;
  /** ISO date/timestamp usado para ordenação e exibição. */
  date: string;
  kind: 'procedure_created' | 'payment' | 'manual_payment';
  title: string;
  description?: string;
  amount: number;
  paymentMethod?: string | null;
  feeAmount?: number | null;
  netAmount?: number | null;
  procedureId?: string;
  /** true quando o pagamento não quitou a parcela inteira (ficou saldo residual). */
  partial?: boolean;
}

/**
 * Extrato financeiro completo do paciente: cada procedimento criado + cada
 * pagamento recebido (parcial ou total, via registerPatientPayment/
 * registerProcedurePayment) + pagamentos avulsos — tudo em uma única linha do
 * tempo ordenada por data, como um extrato bancário. É só leitura (nenhuma
 * escrita), então não tem risco de corromper dado nenhum; reaproveita
 * getPatientFinancialTimeline (já testada) como base.
 */
export const getPatientFinancialStatement = async (
  patientId: string
): Promise<PatientStatementEntry[]> => {
  const entries: PatientStatementEntry[] = [];

  try {
    const timeline = await getPatientFinancialTimeline(patientId);
    const procedureIds = timeline.records.map(({ record }) => record.id);

    // 1) Procedimento/tratamento criado
    timeline.records.forEach(({ record }) => {
      const title =
        record.items && record.items.length > 0
          ? record.items.map((i) => i.procedure_name_snapshot).join(' + ') + ` (${record.items.length} itens)`
          : record.procedure_type || 'Procedimento';
      entries.push({
        id: `created-${record.id}`,
        date: record.created_at,
        kind: 'procedure_created',
        title,
        description: `${record.total_installments}x`,
        amount: record.total_amount,
        paymentMethod: record.payment_method,
        procedureId: record.id,
      });
    });

    // 2) Pagamentos via ledger (registerProcedurePayment/registerPatientPayment) — cobre parciais e totais
    let ledgerRows: InstallmentPaymentRow[] = [];
    if (procedureIds.length > 0) {
      const { data, error } = await supabase
        .from('installment_payments')
        .select('*')
        .in('procedure_id', procedureIds);
      if (!error) ledgerRows = (data ?? []) as InstallmentPaymentRow[];
    }
    const ledgerInstallmentIds = new Set(ledgerRows.map((r) => r.installment_id));

    // Mapa parcela -> valor total, para saber se o pagamento deixou saldo (parcial) ou quitou
    const installmentValueById = new Map<string, number>();
    timeline.records.forEach(({ installments }) =>
      installments.forEach((i) => installmentValueById.set(i.id, Number(i.installment_value ?? 0)))
    );

    const paidByInstallment = new Map<string, number>();
    ledgerRows.forEach((r) => {
      paidByInstallment.set(r.installment_id, (paidByInstallment.get(r.installment_id) ?? 0) + Number(r.amount ?? 0));
    });

    // Um pagamento que cobriu várias parcelas vira UMA linha no extrato (ex.: R$ 500, e não 250 + 250).
    groupLedgerPayments(ledgerRows).forEach((pay) => {
      const procedureIds = Array.from(new Set(pay.rows.map((r) => r.procedure_id)));
      entries.push({
        id: `payment-${pay.rows[0].id}`,
        date: pay.date,
        kind: 'payment',
        title: 'Pagamento recebido',
        amount: pay.amount,
        paymentMethod: pay.paymentMethod,
        feeAmount: pay.feeAmount,
        netAmount: pay.netAmount,
        procedureId: procedureIds.length === 1 ? procedureIds[0] : undefined,
        partial: pay.rows.some(
          (r) => (paidByInstallment.get(r.installment_id) ?? 0) < (installmentValueById.get(r.installment_id) ?? 0) - 0.01
        ),
      });
    });

    // 3) Parcelas quitadas pelo fluxo legado (markInstallmentAsPaid), sem linha no ledger
    timeline.records.forEach(({ record, installments }) => {
      installments
        .filter((i) => i.status === 'pago' && i.paid_date && !ledgerInstallmentIds.has(i.id))
        .forEach((i) => {
          entries.push({
            id: `legacy-payment-${i.id}`,
            date: i.paid_date as string,
            kind: 'payment',
            title: 'Pagamento recebido',
            amount: Number(i.installment_value ?? 0),
            paymentMethod: i.payment_method ?? record.payment_method,
            feeAmount: i.fee_amount ?? undefined,
            netAmount: i.net_amount ?? undefined,
            procedureId: record.id,
            partial: false,
          });
        });
    });

    // 4) Pagamentos avulsos (não vinculados a procedimento)
    (timeline.manualPayments ?? []).forEach((mp) => {
      entries.push({
        id: `manual-${mp.id}`,
        date: mp.payment_date,
        kind: 'manual_payment',
        title: mp.description,
        description: mp.notes ?? undefined,
        amount: Number(mp.total_amount ?? 0),
        paymentMethod: mp.payment_method,
      });
    });

    entries.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    return entries;
  } catch (err: any) {
    logger.error('[FINANCIAL] getPatientFinancialStatement falhou', { patientId, error: err?.message });
    return entries;
  }
};

/**
 * Lista registros financeiros do paciente com itens e parcelas (para tela dedicada).
 */
export const listPatientFinancialRecords = async (
  patientId: string
): Promise<PatientFinancialRecord[]> => {
  try {
    const timeline = await getPatientFinancialTimeline(patientId);
    return timeline.records.map(({ record, installments }) => ({
      record,
      items: record.items ?? [],
      installments,
    }));
  } catch (err: any) {
    logger.error('[FINANCIAL] listPatientFinancialRecords falhou', { patientId, error: err?.message });
    return [];
  }
};

/**
 * Lista parcelas do paciente por status (procedure_id filtrado por patient_id).
 */
export const listPatientInstallmentsByStatus = async (
  patientId: string,
  status: string
): Promise<Installment[]> => {
  try {
    const { data: procedures, error: procError } = await supabase
      .from('procedures')
      .select('id')
      .eq('patient_id', patientId);

    if (procError || !procedures?.length) return [];
    const procedureIds = procedures.map((p: any) => p.id);

    const { data: installments, error: instError } = await supabase
      .from('installments')
      .select('*')
      .in('procedure_id', procedureIds)
      .eq('status', status)
      .order('due_date', { ascending: true });

    if (instError) {
      logger.warn('[FINANCIAL] listPatientInstallmentsByStatus erro', { patientId, status, error: instError.message });
      return [];
    }
    return (installments ?? []) as Installment[];
  } catch (err: any) {
    logger.error('[FINANCIAL] listPatientInstallmentsByStatus falhou', { patientId, status, error: err?.message });
    return [];
  }
};

/**
 * Totais bruto/taxa/líquido do paciente no mês (parcelas pagas no monthYear).
 */
export const getPatientPaidByMonthGrossNet = async (
  patientId: string,
  monthYear: string
): Promise<GrossNetBucket> => {
  const empty: GrossNetBucket = { gross: 0, fee: 0, net: 0, count: 0 };
  try {
    const { data: procedures, error: procError } = await supabase
      .from('procedures')
      .select('id, payment_method, total_installments')
      .eq('patient_id', patientId);

    if (procError || !procedures?.length) return empty;
    const procedureIds = procedures.map((p: any) => p.id);
    const procMap = new Map<string, { payment_method: string; total_installments: number }>();
    procedures.forEach((p: any) =>
      procMap.set(p.id, { payment_method: p.payment_method ?? 'pix', total_installments: p.total_installments ?? 1 })
    );

    const { start, nextStart } = getMonthDateRange(monthYear);

    // Pagamentos via registerProcedurePayment (parciais ou não) — já têm fee/net calculados no momento do abatimento.
    const { data: ledgerPayments } = await supabase
      .from('installment_payments')
      .select('installment_id, amount, fee_amount, net_amount')
      .in('procedure_id', procedureIds)
      .gte('payment_date', start)
      .lt('payment_date', nextStart);

    // Parcelas quitadas pelo fluxo legado (botão "Registrar Pagamento" de uma parcela inteira),
    // que não passam pelo ledger novo — evita contar duas vezes as que já têm registro acima.
    const ledgerInstallmentIds = new Set((ledgerPayments ?? []).map((p: any) => p.installment_id));
    const { data: installments } = await supabase
      .from('installments')
      .select('*')
      .in('procedure_id', procedureIds)
      .eq('status', 'pago')
      .gte('paid_date', start)
      .lt('paid_date', nextStart);

    const legacyInstallments = (installments ?? []).filter((i: any) => !ledgerInstallmentIds.has(i.id));

    if (!ledgerPayments?.length && !legacyInstallments.length) return empty;

    const feeCache = new Map<string, number>();
    const getCachedFeePercent = async (method: string, installmentsCount: number | undefined): Promise<number> => {
      const key = `${method}:${installmentsCount ?? 'null'}`;
      if (feeCache.has(key)) return feeCache.get(key)!;
      const pct = await getFeePercent('infinitypay', method, installmentsCount);
      feeCache.set(key, pct);
      return pct;
    };

    let gross = 0;
    let feeSum = 0;
    let netSum = 0;
    let count = 0;

    for (const p of ledgerPayments ?? []) {
      gross += Number(p.amount ?? 0);
      feeSum += Number(p.fee_amount ?? 0);
      netSum += Number(p.net_amount ?? 0);
      count += 1;
    }

    for (const i of legacyInstallments as any[]) {
      const g = Number(i.installment_value ?? 0);
      gross += g;
      count += 1;
      if (i.net_amount != null && i.fee_amount != null) {
        feeSum += Number(i.fee_amount);
        netSum += Number(i.net_amount);
        continue;
      }
      const method = i.payment_method ?? procMap.get(i.procedure_id)?.payment_method ?? 'pix';
      const instCount = ['credit_card', 'infinit_tag'].includes(method) ? (procMap.get(i.procedure_id)?.total_installments ?? 1) : undefined;
      const pct = await getCachedFeePercent(method, instCount);
      const { feeAmount, netAmount } = computeFeeNet(g, pct);
      feeSum += feeAmount;
      netSum += netAmount;
    }

    return {
      gross: round2(gross),
      fee: round2(feeSum),
      net: round2(netSum),
      count,
    };
  } catch (err: any) {
    logger.error('[FINANCIAL] getPatientPaidByMonthGrossNet falhou', { patientId, monthYear, error: err?.message });
    return empty;
  }
};

/**
 * Meta mensal (YYYY-MM). Retorna goal + tableMissing; só tableMissing=true quando tabela não existe.
 */
export const getMonthlyGoal = async (
  monthYear: string
): Promise<{ goal: MonthlyGoal | null; tableMissing: boolean }> => {
  try {
    const { data, error } = await supabase
      .from('financial_goals')
      .select('*')
      .eq('month_year', monthYear)
      .maybeSingle();

    if (error) {
      logger.warn('[GOALS] getMonthlyGoal error', {
        code: error?.code,
        status: (error as any)?.status,
        message: error?.message,
        details: (error as any)?.details,
        hint: (error as any)?.hint,
      });
      if (isTableMissingError(error, 'financial_goals')) {
        return { goal: null, tableMissing: true };
      }
      throw new Error(error.message || 'Failed to load goals');
    }

    if (!data) return { goal: null, tableMissing: false };
    return {
      goal: {
        month_year: data.month_year,
        target_gross: Number(data.target_gross ?? 0),
        target_net: Number(data.target_net ?? 0),
        target_profit: Number(data.target_profit ?? 0),
        created_at: data.created_at,
      },
      tableMissing: false,
    };
  } catch (err: any) {
    logger.warn('[FINANCIAL] getMonthlyGoal falhou', { monthYear, error: err?.message });
    throw err;
  }
};

/**
 * Cria ou atualiza meta mensal. Retorna goal + tableMissing; só tableMissing quando tabela não existe.
 */
export const upsertMonthlyGoal = async (
  monthYear: string,
  payload: { target_gross: number; target_net: number; target_profit: number }
): Promise<{ goal: MonthlyGoal | null; tableMissing: boolean }> => {
  try {
    const { data, error } = await supabase
      .from('financial_goals')
      .upsert(
        { month_year: monthYear, ...payload },
        { onConflict: 'month_year' }
      )
      .select()
      .single();

    if (error) {
      logger.warn('[GOALS] upsertMonthlyGoal error', {
        code: error?.code,
        status: (error as any)?.status,
        message: error?.message,
      });
      if (isTableMissingError(error, 'financial_goals')) {
        return { goal: null, tableMissing: true };
      }
      throw new Error(error.message || 'Erro ao salvar meta');
    }

    return {
      goal: data
        ? {
            month_year: data.month_year,
            target_gross: Number(data.target_gross ?? 0),
            target_net: Number(data.target_net ?? 0),
            target_profit: Number(data.target_profit ?? 0),
            created_at: data.created_at,
          }
        : null,
      tableMissing: false,
    };
  } catch (err: any) {
    logger.error('[FINANCIAL] upsertMonthlyGoal falhou', { monthYear, error: err?.message });
    throw err;
  }
};

/**
 * Cria um pagamento manual/avulso.
 * Mensagens de erro específicas para cada cenário de falha.
 */
export const createManualPayment = async (
  input: CreateManualPaymentInput
): Promise<ManualPayment> => {
  const { patientId, patientName, paymentMethod, paymentDate, amount, description, notes } = input;

  // Validações com mensagens específicas
  if (!patientId || !patientName?.trim()) {
    throw new Error('Selecione um paciente antes de registrar o pagamento.');
  }
  if (!amount || amount <= 0) {
    throw new Error('Informe um valor maior que zero.');
  }
  if (!paymentMethod?.trim()) {
    throw new Error('Escolha a forma de pagamento.');
  }
  if (!paymentDate?.trim()) {
    throw new Error('A data do pagamento é obrigatória.');
  }
  if (!description?.trim()) {
    throw new Error('Informe a que este pagamento se refere.');
  }

  const trimmedDescription = description.trim();
  const trimmedNotes = notes?.trim() || null;

  try {
    // Verificar se o paciente existe
    const { data: patient, error: patientError } = await supabase
      .from('patients')
      .select('id, name')
      .eq('id', patientId)
      .single();

    if (patientError) {
      logger.error('[FINANCIAL] createManualPayment: erro ao verificar paciente', {
        patientId,
        error: patientError,
      });
      throw new Error('Não foi possível verificar o paciente. Tente novamente.');
    }
    if (!patient) {
      throw new Error('O paciente selecionado não foi encontrado.');
    }

    const { data: { user } } = await supabase.auth.getUser();

    const payload: Record<string, unknown> = {
      patient_id: patientId,
      patient_name_snapshot: patientName.trim(),
      payment_method: paymentMethod,
      payment_date: paymentDate.split('T')[0],
      total_amount: round2(amount),
      description: trimmedDescription,
      notes: trimmedNotes || null,
      status: 'pago',
    };
    if (user?.id) {
      (payload as Record<string, unknown>).user_id = user.id;
    }

    const { data, error } = await supabase
      .from('manual_payments')
      .insert([payload])
      .select('*')
      .single();

    if (error) {
      if (isTableMissingError(error, 'manual_payments')) {
        throw new Error(
          'Não foi possível salvar o pagamento porque a tabela manual_payments não existe no banco. Execute a migration 20260209190000_manual_payments.sql.'
        );
      }
      const msg = String(error?.message || '').toLowerCase();
      if (msg.includes('permission') || msg.includes('policy') || msg.includes('rls')) {
        throw new Error(
          'Não foi possível salvar o pagamento porque o usuário não tem permissão para inserir registros em manual_payments.'
        );
      }
      if (msg.includes('foreign key') || msg.includes('violates')) {
        throw new Error(
          'Não foi possível salvar o pagamento. Verifique se o paciente ainda existe no cadastro.'
        );
      }
      logger.error('[FINANCIAL] createManualPayment: erro ao inserir', { error });
      throw new Error(`Não foi possível salvar o pagamento: ${error.message}`);
    }

    if (!data) {
      throw new Error('O pagamento foi processado mas nenhum registro foi retornado.');
    }

    logger.info('[FINANCIAL] Pagamento manual criado com sucesso', { id: data.id, patientId });
    return data as ManualPayment;
  } catch (err: any) {
    if (err?.message?.startsWith('Selecione um paciente') ||
        err?.message?.startsWith('Informe um valor') ||
        err?.message?.startsWith('Escolha a forma') ||
        err?.message?.startsWith('A data do pagamento') ||
        err?.message?.startsWith('Informe a que este') ||
        err?.message?.startsWith('O paciente selecionado') ||
        err?.message?.startsWith('Não foi possível')) {
      throw err;
    }
    logger.error('[FINANCIAL] createManualPayment falhou', { input, error: err?.message });
    throw err;
  }
};

/**
 * Lista pagamentos manuais (ordem decrescente por data de pagamento).
 */
export const listManualPayments = async (): Promise<ManualPayment[]> => {
  try {
    const { data, error } = await supabase
      .from('manual_payments')
      .select('*')
      .eq('status', 'pago')
      .order('payment_date', { ascending: false })
      .order('created_at', { ascending: false });

    if (error) {
      if (isTableMissingError(error, 'manual_payments')) {
        logger.warn('[FINANCIAL] Tabela manual_payments não encontrada');
        return [];
      }
      logger.error('[FINANCIAL] listManualPayments erro', { error });
      throw new Error(`Não foi possível carregar pagamentos manuais: ${error.message}`);
    }

    return (data ?? []) as ManualPayment[];
  } catch (err: any) {
    logger.error('[FINANCIAL] listManualPayments falhou', { error: err?.message });
    throw err;
  }
};

export interface InstallmentPaymentRow {
  id: string;
  installment_id: string;
  procedure_id: string;
  patient_id: string | null;
  amount: number;
  payment_method: string;
  payment_date: string;
  fee_percent: number;
  fee_amount: number;
  net_amount: number;
  created_at: string;
}

/** Um pagamento registrado pelo usuário, que pode ter sido abatido em várias parcelas (várias linhas no ledger). */
export interface LedgerPayment {
  key: string;
  rows: InstallmentPaymentRow[];
  /** Dia do pagamento (YYYY-MM-DD). */
  date: string;
  paymentMethod: string;
  /** Valor total que o paciente pagou (soma das linhas). */
  amount: number;
  feeAmount: number;
  netAmount: number;
}

/**
 * Junta as linhas do ledger que pertencem a UM mesmo pagamento.
 * Quando o usuário registra R$ 500 e o valor cobre duas parcelas de R$ 250, o banco grava duas linhas
 * (uma por parcela) no mesmo instante (mesmo `created_at`). Para exibição, isso é UM pagamento de R$ 500.
 * Só afeta a exibição: os valores por parcela continuam intactos no banco.
 */
export const groupLedgerPayments = (rows: InstallmentPaymentRow[]): LedgerPayment[] => {
  const groups = new Map<string, InstallmentPaymentRow[]>();
  rows.forEach((row) => {
    // Sem created_at não dá para provar que são o mesmo pagamento: fica como linha própria.
    const key = row.created_at
      ? `${row.patient_id ?? ''}|${row.payment_date}|${row.payment_method}|${row.created_at}`
      : `row-${row.id}`;
    const list = groups.get(key);
    if (list) list.push(row);
    else groups.set(key, [row]);
  });

  const cents = (v: unknown) => Math.round(Number(v ?? 0) * 100);
  return Array.from(groups.entries()).map(([key, list]) => ({
    key,
    rows: list,
    date: list[0].payment_date,
    paymentMethod: list[0].payment_method,
    amount: list.reduce((s, r) => s + cents(r.amount), 0) / 100,
    feeAmount: list.reduce((s, r) => s + cents(r.fee_amount), 0) / 100,
    netAmount: list.reduce((s, r) => s + cents(r.net_amount), 0) / 100,
  }));
};

/**
 * Lista o extrato de abatimentos (registerProcedurePayment/registerPatientPayment).
 * Necessário para faturamento/indicadores enxergarem pagamentos parciais — uma
 * parcela parcialmente paga continua com status "pendente" e não aparece nas
 * consultas que filtram por installments.status = 'pago'.
 */
export const listInstallmentPayments = async (): Promise<InstallmentPaymentRow[]> => {
  try {
    const { data, error } = await supabase
      .from('installment_payments')
      .select('*')
      .order('payment_date', { ascending: false });

    if (error) {
      if (isRelationNotFoundError(error)) {
        logger.warn('[FINANCIAL] Tabela installment_payments não encontrada');
        return [];
      }
      logger.error('[FINANCIAL] listInstallmentPayments erro', { error });
      return [];
    }

    return (data ?? []) as InstallmentPaymentRow[];
  } catch (err: any) {
    logger.error('[FINANCIAL] listInstallmentPayments falhou', { error: err?.message });
    return [];
  }
};

/**
 * Resolve percentual de taxa localmente a partir de regras (para UI/cache).
 */
export function resolveFeePercentLocal(
  method: string,
  installments: number | undefined,
  feeRules: FeeRuleRow[]
): number {
  if (['pix', 'cash', 'bank_transfer'].includes(method)) return 0;
  const inst =
    method === 'credit_card' || method === 'infinit_tag'
      ? (installments != null ? Math.min(12, Math.max(1, installments)) : 1)
      : null;
  const row = feeRules.find(
    (r) =>
      r.payment_method === method &&
      (method === 'debit_card' ? r.installments === null : r.installments === (inst ?? 1))
  );
  return row?.fee_percent ?? 0;
}
