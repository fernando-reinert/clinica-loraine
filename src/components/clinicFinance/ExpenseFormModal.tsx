// src/components/clinicFinance/ExpenseFormModal.tsx
// Nova despesa / editar despesa.
import React, { useState } from 'react';
import DateInputBR from '../DateInputBR';
import {
  EXPENSE_CATEGORIES,
  type ClinicExpense,
  type ExpenseCategory,
  type ExpenseKind,
  type NewExpenseInput,
} from '../../services/clinicFinance/types';
import Modal from './Modal';
import { inputClass, labelClass, moneyToInput, NOTES_HINT, parseMoney } from './format';

interface Props {
  /** null = nova despesa. */
  expense: ClinicExpense | null;
  defaultDate: string;
  onClose: () => void;
  onSave: (input: NewExpenseInput) => void;
}

const ExpenseFormModal: React.FC<Props> = ({ expense, defaultDate, onClose, onSave }) => {
  const [category, setCategory] = useState<ExpenseCategory>(expense?.category ?? 'aluguel');
  const [kind, setKind] = useState<ExpenseKind>(expense?.kind ?? 'fixa');
  const [kindTouched, setKindTouched] = useState(!!expense);
  const [description, setDescription] = useState(expense?.description ?? '');
  const [amount, setAmount] = useState(expense ? moneyToInput(expense.amount) : '');
  const [startDate, setStartDate] = useState(expense?.startDate ?? defaultDate);
  const [monthly, setMonthly] = useState(expense ? expense.recurrence === 'monthly' : false);
  const [endMonth, setEndMonth] = useState(expense?.endMonth ?? '');
  const [notes, setNotes] = useState(expense?.notes ?? '');
  const [err, setErr] = useState<string | null>(null);

  const onCategory = (value: ExpenseCategory) => {
    setCategory(value);
    if (!kindTouched) {
      const def = EXPENSE_CATEGORIES.find((c) => c.value === value)?.defaultKind;
      if (def) setKind(def);
    }
  };

  const submit = () => {
    const desc = description.trim();
    if (!desc) return setErr('Escreva uma descrição. Ex.: Aluguel da sala.');
    const value = parseMoney(amount);
    if (value === null || value <= 0) return setErr('Informe um valor maior que zero. Ex.: 1.234,56');
    if (!startDate) return setErr('Informe uma data de vencimento válida (dd/mm/aaaa).');
    if (monthly && endMonth && !/^\d{4}-(0[1-9]|1[0-2])$/.test(endMonth)) return setErr('Mês final inválido. Use o formato aaaa-mm, por exemplo 2027-03.');
    if (monthly && endMonth && endMonth < startDate.slice(0, 7)) return setErr('O mês final não pode ser antes do primeiro vencimento.');
    onSave({
      description: desc,
      category,
      kind,
      amount: value,
      startDate,
      recurrence: monthly ? 'monthly' : 'none',
      endMonth: monthly && endMonth ? endMonth : null,
      notes: notes.trim() || null,
    });
  };

  return (
    <Modal title={expense ? 'Editar despesa' : 'Nova despesa'} onClose={onClose} onSubmit={submit} submitLabel={expense ? 'Salvar' : 'Adicionar'}>
      <div>
        <label htmlFor="cf-e-cat" className={labelClass}>Categoria</label>
        <select id="cf-e-cat" className={inputClass} value={category} onChange={(e) => onCategory(e.target.value as ExpenseCategory)}>
          {EXPENSE_CATEGORIES.map((c) => (
            <option key={c.value} value={c.value} className="bg-gray-900">
              {c.label}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor="cf-e-desc" className={labelClass}>Descrição</label>
        <input id="cf-e-desc" className={inputClass} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={80} placeholder="Ex.: Aluguel da sala" />
      </div>
      <div>
        <label htmlFor="cf-e-valor" className={labelClass}>Valor (R$)</label>
        <input id="cf-e-valor" inputMode="decimal" className={inputClass} value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0,00" />
      </div>
      <div>
        <label htmlFor="cf-e-venc" className={labelClass}>{monthly ? '1º vencimento' : 'Vencimento'}</label>
        <DateInputBR id="cf-e-venc" value={startDate} onChange={setStartDate} className={inputClass} />
      </div>
      <fieldset>
        <legend className={labelClass}>Tipo</legend>
        <div className="grid grid-cols-2 gap-2">
          {(['fixa', 'variavel'] as const).map((k) => (
            <label
              key={k}
              className={`min-h-[44px] flex items-center justify-center rounded-xl border cursor-pointer text-sm ${
                kind === k ? 'border-cyan-400/60 bg-cyan-500/15 text-white' : 'border-white/15 bg-white/5 text-gray-300'
              }`}
            >
              <input
                type="radio"
                name="cf-kind"
                className="sr-only"
                checked={kind === k}
                onChange={() => {
                  setKind(k);
                  setKindTouched(true);
                }}
              />
              {k === 'fixa' ? 'Fixa' : 'Variável'}
            </label>
          ))}
        </div>
        <p className="text-xs text-gray-500 mt-1">Fixa: quase sempre o mesmo valor (aluguel). Variável: muda de mês para mês.</p>
      </fieldset>
      <label className="flex items-center gap-3 min-h-[44px] cursor-pointer text-sm text-gray-200">
        {/* O CSS global remove a aparência nativa dos inputs; por isso a caixa e o "check" são desenhados aqui. */}
        <input
          type="checkbox"
          className={`w-6 h-6 flex-shrink-0 rounded-md border-2 ${monthly ? 'border-cyan-400 bg-cyan-500' : 'border-gray-400 bg-transparent'}`}
          style={
            monthly
              ? {
                  backgroundImage:
                    "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 20' fill='none' stroke='white' stroke-width='3' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M4 10.5l4 4 8-9'/%3E%3C/svg%3E\")",
                  backgroundSize: '100% 100%',
                }
              : undefined
          }
          checked={monthly}
          onChange={(e) => setMonthly(e.target.checked)}
        />
        Repete todo mês
      </label>
      {monthly && (
        <div>
          <label htmlFor="cf-e-fim" className={labelClass}>Último mês (opcional)</label>
          <input
            id="cf-e-fim"
            inputMode="numeric"
            className={inputClass}
            value={endMonth}
            onChange={(e) => {
              const digits = e.target.value.replace(/\D/g, '').slice(0, 6);
              setEndMonth(digits.length > 4 ? `${digits.slice(0, 4)}-${digits.slice(4)}` : digits);
            }}
            placeholder="aaaa-mm"
            maxLength={7}
          />
          <p className="text-xs text-gray-500 mt-1">Formato aaaa-mm (ex.: 2027-03). Deixe vazio para repetir sem data para acabar.</p>
        </div>
      )}
      <div>
        <label htmlFor="cf-e-obs" className={labelClass}>Observação (opcional)</label>
        <textarea id="cf-e-obs" rows={2} className={inputClass} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={200} aria-describedby="cf-e-obs-ajuda" />
        <p id="cf-e-obs-ajuda" className="text-xs text-gray-500 mt-1">{NOTES_HINT}</p>
      </div>
      {err && <p className="text-sm text-red-300" role="alert">{err}</p>}
    </Modal>
  );
};

export default ExpenseFormModal;
