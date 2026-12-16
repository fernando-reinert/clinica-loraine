// src/components/clinicFinance/ExpensesSection.tsx
// "Despesas do mês": lista + CRUD. Os modais ficam aqui; a regra de salvar fica no hook.
import React, { useState } from 'react';
import { AlertTriangle, CheckCircle, Clock, Pencil, Plus, Trash2, Wallet } from 'lucide-react';
import ConfirmDialog from '../ConfirmDialog';
import DateInputBR from '../DateInputBR';
import { formatDateBR } from '../../utils/dateUtils';
import type {
  ClinicExpense,
  DateISO,
  ExpenseOccurrence,
  MonthKey,
  MonthSummary,
  NewExpenseInput,
} from '../../services/clinicFinance/types';
import ExpenseFormModal from './ExpenseFormModal';
import Modal from './Modal';
import { cardClass, categoryLabel, iconBtn, inputClass, labelClass, moneyToInput, parseMoney, secondaryBtn, type Fmt } from './format';

interface Props {
  month: MonthKey;
  today: DateISO;
  occurrences: ExpenseOccurrence[];
  expenses: ClinicExpense[];
  /** null enquanto o resumo depende da leitura do Controle Financeiro (erro/carregando). */
  summary: MonthSummary | null;
  fmt: Fmt;
  onCreate: (input: NewExpenseInput) => boolean;
  onEdit: (id: string, patch: Partial<NewExpenseInput>) => boolean;
  onDelete: (id: string) => boolean;
  onMarkPaid: (id: string, paidDate: DateISO | null) => boolean;
  onAdjust: (id: string, amount: number | null) => boolean;
}

const StatusBadge: React.FC<{ o: ExpenseOccurrence }> = ({ o }) => {
  if (o.paid)
    return (
      <span className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-emerald-200">
        <CheckCircle size={14} aria-hidden /> Paga
      </span>
    );
  if (o.overdue)
    return (
      <span className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded-full bg-red-500/15 border border-red-400/30 text-red-200">
        <AlertTriangle size={14} aria-hidden /> Atrasada
      </span>
    );
  return (
    <span className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded-full bg-yellow-500/15 border border-yellow-400/30 text-yellow-200">
      <Clock size={14} aria-hidden /> A pagar
    </span>
  );
};

const ExpensesSection: React.FC<Props> = ({ month, today, occurrences, expenses, summary, fmt, onCreate, onEdit, onDelete, onMarkPaid, onAdjust }) => {
  const [formFor, setFormFor] = useState<ClinicExpense | 'new' | null>(null);
  const [payTarget, setPayTarget] = useState<ExpenseOccurrence | null>(null);
  const [adjustTarget, setAdjustTarget] = useState<ExpenseOccurrence | null>(null);
  const [removeTarget, setRemoveTarget] = useState<ExpenseOccurrence | null>(null);

  const sorted = [...occurrences].sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const defaultDate = today.slice(0, 7) === month ? today : `${month}-01`;

  return (
    <section className={cardClass} aria-labelledby="cf-despesas">
      <div className="flex items-center justify-between gap-3 mb-3">
        <h2 id="cf-despesas" className="text-lg font-bold text-white">
          Despesas do mês
        </h2>
        {sorted.length > 0 && (
          <button type="button" onClick={() => setFormFor('new')} className="neon-button min-h-[44px] px-4 py-2 inline-flex items-center gap-2 flex-shrink-0">
            <Plus size={18} aria-hidden /> Nova despesa
          </button>
        )}
      </div>

      {summary && sorted.length > 0 && (
        <dl className="grid grid-cols-2 gap-2 mb-3 text-sm">
          {[
            ['Fixas', summary.expensesFixed],
            ['Variáveis', summary.expensesVariable],
            ['Pagas', summary.expensesPaid],
            ['A pagar', summary.expensesPending],
          ].map(([label, value]) => (
            <div key={label as string} className="rounded-xl bg-white/5 border border-white/10 px-3 py-2 min-w-0">
              <dt className="text-xs text-gray-400">{label}</dt>
              <dd className="font-semibold text-white break-words">{fmt(value as number)}</dd>
            </div>
          ))}
        </dl>
      )}

      {sorted.length === 0 ? (
        <div className="text-center py-8">
          <Wallet className="mx-auto text-gray-500 mb-2" size={32} aria-hidden />
          <p className="text-gray-300 mb-3">Nenhuma despesa neste mês.</p>
          <button type="button" onClick={() => setFormFor('new')} className="neon-button min-h-[44px] px-4 py-2 inline-flex items-center gap-2">
            <Plus size={18} aria-hidden /> Cadastrar a primeira despesa
          </button>
        </div>
      ) : (
        <ul className="space-y-3">
          {sorted.map((o) => (
            <li key={o.expenseId} className="rounded-xl border border-white/10 bg-white/5 p-3 min-w-0">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs text-gray-400">
                    {categoryLabel(o.category)} · {o.kind === 'fixa' ? 'Fixa' : 'Variável'}
                    {o.recurrence === 'monthly' ? ' · Todo mês' : ''}
                  </p>
                  <p className="text-white font-medium break-words">{o.description}</p>
                  <p className="text-xs text-gray-400 mt-0.5">
                    Vence em {formatDateBR(o.dueDate)}
                    {o.paid && o.paidDate ? ` · paga em ${formatDateBR(o.paidDate)}` : ''}
                  </p>
                </div>
                <div className="text-right flex-shrink-0">
                  <p className="text-white font-bold">{fmt(o.amount)}</p>
                  {o.amountAdjusted && <p className="text-xs text-gray-400">valor ajustado</p>}
                  <div className="mt-1">
                    <StatusBadge o={o} />
                  </div>
                </div>
              </div>
              {o.notes && <p className="text-xs text-gray-400 mt-1 break-words">{o.notes}</p>}
              <div className="flex flex-wrap items-center gap-2 mt-3">
                {o.paid ? (
                  <button type="button" onClick={() => onMarkPaid(o.expenseId, null)} className={secondaryBtn}>
                    Desmarcar como paga
                  </button>
                ) : (
                  <button type="button" onClick={() => setPayTarget(o)} className={`${secondaryBtn} border-emerald-400/30 text-emerald-200`}>
                    Marcar como paga
                  </button>
                )}
                {o.recurrence === 'monthly' && (
                  <button type="button" onClick={() => setAdjustTarget(o)} className={secondaryBtn}>
                    Ajustar valor deste mês
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    const base = expenses.find((e) => e.id === o.expenseId);
                    if (base) setFormFor(base);
                  }}
                  className={iconBtn}
                  aria-label={`Editar despesa ${o.description}`}
                >
                  <Pencil size={18} aria-hidden />
                </button>
                <button type="button" onClick={() => setRemoveTarget(o)} className={iconBtn} aria-label={`Remover despesa ${o.description}`}>
                  <Trash2 size={18} aria-hidden />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {formFor && (
        <ExpenseFormModal
          expense={formFor === 'new' ? null : formFor}
          defaultDate={defaultDate}
          onClose={() => setFormFor(null)}
          onSave={(input) => {
            const ok = formFor === 'new' ? onCreate(input) : onEdit(formFor.id, input);
            if (ok) setFormFor(null);
          }}
        />
      )}
      {payTarget && (
        <PaidDateModal
          title={payTarget.description}
          defaultDate={today}
          onClose={() => setPayTarget(null)}
          onSave={(date) => {
            if (onMarkPaid(payTarget.expenseId, date)) setPayTarget(null);
          }}
        />
      )}
      {adjustTarget && (
        <AdjustModal
          occurrence={adjustTarget}
          onClose={() => setAdjustTarget(null)}
          onSave={(amount) => {
            if (onAdjust(adjustTarget.expenseId, amount)) setAdjustTarget(null);
          }}
        />
      )}
      <ConfirmDialog
        isOpen={!!removeTarget}
        title="Remover despesa"
        message={
          removeTarget
            ? `Remover "${removeTarget.description}"? Isso apaga a despesa inteira${
                removeTarget.recurrence === 'monthly' ? ', inclusive em todos os outros meses em que ela repete' : ''
              }. Não dá para desfazer.`
            : ''
        }
        confirmLabel="Remover"
        onCancel={() => setRemoveTarget(null)}
        onConfirm={() => {
          if (removeTarget) onDelete(removeTarget.expenseId);
          setRemoveTarget(null);
        }}
      />
    </section>
  );
};

const PaidDateModal: React.FC<{ title: string; defaultDate: DateISO; onClose: () => void; onSave: (d: DateISO) => void }> = ({ title, defaultDate, onClose, onSave }) => {
  const [date, setDate] = useState(defaultDate);
  const [err, setErr] = useState<string | null>(null);
  return (
    <Modal
      title="Marcar como paga"
      onClose={onClose}
      onSubmit={() => (date ? onSave(date) : setErr('Informe uma data válida (dd/mm/aaaa).'))}
      submitLabel="Confirmar"
    >
      <p className="text-sm text-gray-300 break-words">{title}</p>
      <div>
        <label htmlFor="cf-p-data" className={labelClass}>Data do pagamento</label>
        <DateInputBR id="cf-p-data" value={date} onChange={setDate} className={inputClass} />
      </div>
      {err && <p className="text-sm text-red-300" role="alert">{err}</p>}
    </Modal>
  );
};

const AdjustModal: React.FC<{ occurrence: ExpenseOccurrence; onClose: () => void; onSave: (a: number | null) => void }> = ({ occurrence, onClose, onSave }) => {
  const [amount, setAmount] = useState(moneyToInput(occurrence.amount));
  const [err, setErr] = useState<string | null>(null);
  const submit = () => {
    const v = parseMoney(amount);
    if (v === null || v <= 0) return setErr('Informe um valor maior que zero. Ex.: 189,90');
    onSave(v);
  };
  return (
    <Modal title="Ajustar valor deste mês" onClose={onClose} onSubmit={submit} submitLabel="Salvar">
      <p className="text-sm text-gray-300 break-words">{occurrence.description}: o novo valor vale só para este mês.</p>
      <div>
        <label htmlFor="cf-a-valor" className={labelClass}>Valor deste mês (R$)</label>
        <input id="cf-a-valor" inputMode="decimal" className={inputClass} value={amount} onChange={(e) => setAmount(e.target.value)} />
      </div>
      {occurrence.amountAdjusted && (
        <button type="button" onClick={() => onSave(null)} className={secondaryBtn}>
          Voltar ao valor padrão
        </button>
      )}
      {err && <p className="text-sm text-red-300" role="alert">{err}</p>}
    </Modal>
  );
};

export default ExpensesSection;
