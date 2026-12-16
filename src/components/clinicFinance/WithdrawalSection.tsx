// src/components/clinicFinance/WithdrawalSection.tsx
// "Sua retirada": dinheiro pessoal x dinheiro da clínica.
import React, { useState } from 'react';
import { AlertTriangle, Pencil, Plus, Trash2 } from 'lucide-react';
import ConfirmDialog from '../ConfirmDialog';
import DateInputBR from '../DateInputBR';
import { formatDateBR } from '../../utils/dateUtils';
import { monthLabelLong } from '../../services/clinicFinance/clinicFinanceCalculations';
import type { ClinicFinanceSettings, DateISO, MonthKey, MonthSummary, Withdrawal } from '../../services/clinicFinance/types';
import Modal from './Modal';
import { cardClass, iconBtn, inputClass, labelClass, moneyToInput, NOTES_HINT, parseMoney, type Fmt } from './format';

interface Props {
  month: MonthKey;
  today: DateISO;
  summary: MonthSummary;
  settings: ClinicFinanceSettings;
  withdrawals: Withdrawal[];
  fmt: Fmt;
  hideValues: boolean;
  /** Mês sem venda e sem despesa: sem alerta vermelho. */
  noMovement: boolean;
  onAdd: (input: { amount: number; date: DateISO; notes?: string | null }) => boolean;
  onRemove: (id: string) => boolean;
  onSaveSettings: (patch: Partial<ClinicFinanceSettings>) => boolean;
}

const pad = (n: number) => String(n).padStart(2, '0');

const WithdrawalSection: React.FC<Props> = ({ month, today, summary, settings, withdrawals, fmt, hideValues, noMovement, onAdd, onRemove, onSaveSettings }) => {
  const [addOpen, setAddOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [removeTarget, setRemoveTarget] = useState<Withdrawal | null>(null);

  const planned = summary.withdrawalPlanned;
  const pct = planned > 0 ? Math.min(100, Math.round((summary.withdrawalDone / planned) * 100)) : 0;
  const left = summary.leftAfterWithdrawal;
  const covered = left >= 0;

  return (
    <section className={cardClass} aria-labelledby="cf-retirada">
      <div className="flex items-start justify-between gap-3 mb-3">
        <div className="min-w-0">
          <h2 id="cf-retirada" className="text-lg font-bold text-white">
            Sua retirada
          </h2>
          <p className="text-xs text-gray-400">Dinheiro pessoal x dinheiro da clínica</p>
        </div>
        <button type="button" onClick={() => setSettingsOpen(true)} className={`${iconBtn} flex-shrink-0`} aria-label="Alterar meta da retirada">
          <Pencil size={18} aria-hidden />
        </button>
      </div>

      <p className="text-sm text-gray-300">
        Meta do mês: <strong className="text-white">{fmt(planned)}</strong>
        <span className="text-gray-400"> (todo dia {settings.withdrawalDay})</span>
      </p>
      <div className="grid grid-cols-2 gap-3 mt-3">
        <div className="rounded-xl bg-white/5 border border-white/10 p-3 min-w-0">
          <p className="text-xs text-gray-400">Já retirou</p>
          <p className="text-lg font-bold text-white break-words">{fmt(summary.withdrawalDone)}</p>
        </div>
        <div className="rounded-xl bg-white/5 border border-white/10 p-3 min-w-0">
          <p className="text-xs text-gray-400">Falta retirar</p>
          <p className="text-lg font-bold text-white break-words">{fmt(summary.withdrawalRemaining)}</p>
        </div>
      </div>

      {hideValues ? (
        <div className="mt-3" aria-hidden>
          <div className="h-3 rounded-full bg-white/10" />
        </div>
      ) : (
        <div className="mt-3" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Quanto da meta já foi retirado">
          <div className="h-3 rounded-full bg-white/10 overflow-hidden">
            <div className="h-full bg-cyan-400" style={{ width: `${pct}%` }} />
          </div>
        </div>
      )}
      <p className="text-xs text-gray-400 mt-1">
        {hideValues
          ? '••% da meta retirada'
          : `${planned > 0 ? `${pct}% da meta retirada` : 'Meta zerada'}${summary.withdrawalDone > planned && planned > 0 ? ' (retirou mais que a meta)' : ''}`}
      </p>

      <button type="button" onClick={() => setAddOpen(true)} className="neon-button min-h-[44px] px-4 py-2 mt-3 w-full sm:w-auto inline-flex items-center justify-center gap-2">
        <Plus size={18} aria-hidden /> Registrar retirada
      </button>

      {withdrawals.length > 0 ? (
        <ul className="mt-3 divide-y divide-white/10 border border-white/10 rounded-xl">
          {withdrawals.map((w) => (
            <li key={w.id} className="flex items-center justify-between gap-2 px-3 py-1 min-w-0">
              <div className="min-w-0">
                <p className="text-sm text-white">{fmt(w.amount)}</p>
                <p className="text-xs text-gray-400">
                  {formatDateBR(w.date)}
                  {w.notes ? ` · ${w.notes}` : ''}
                </p>
              </div>
              <button type="button" onClick={() => setRemoveTarget(w)} className={`${iconBtn} flex-shrink-0`} aria-label={`Remover retirada de ${formatDateBR(w.date)}`}>
                <Trash2 size={18} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-gray-400 mt-3">Nenhuma retirada registrada em {monthLabelLong(month)}.</p>
      )}

      {noMovement ? (
        <div className="mt-4 rounded-xl border border-white/10 bg-white/5 p-3">
          <p className="text-xs text-gray-300">Sobra depois da retirada, pelo que foi vendido</p>
          <p className="text-lg font-bold text-gray-300">Sem movimento neste mês</p>
        </div>
      ) : (
        <div
          className={`mt-4 rounded-xl border p-3 ${covered ? 'bg-emerald-500/10 border-emerald-400/30' : 'bg-red-500/10 border-red-400/30'}`}
        >
          <p className="text-xs text-gray-300">Sobra depois da retirada, pelo que foi vendido</p>
          <p className={`text-xl font-bold break-words ${covered ? 'text-emerald-300' : 'text-red-300'}`}>
            {fmt(left)} <span className="text-sm font-semibold">{covered ? 'Positivo' : 'Negativo'}</span>
          </p>
          <p className="text-xs text-gray-400 mt-1">
            Considera a retirada planejada ({fmt(planned)}), não só a que já foi registrada. Não é o dinheiro em caixa.
          </p>
          {!covered && (
            <p className="text-sm text-red-200 mt-1 flex items-start gap-2" role="alert">
              <AlertTriangle size={16} className="mt-0.5 flex-shrink-0" aria-hidden />
              <span>Pelo que foi vendido, a clínica não cobre a sua retirada neste mês. Faltam {fmt(Math.abs(left))}.</span>
            </p>
          )}
        </div>
      )}

      {addOpen && (
        <AddWithdrawalModal
          month={month}
          defaultAmount={summary.withdrawalRemaining}
          defaultDate={today.slice(0, 7) === month ? today : `${month}-${pad(Math.min(28, Math.max(1, settings.withdrawalDay)))}`}
          onClose={() => setAddOpen(false)}
          onSave={(input) => {
            if (onAdd(input)) setAddOpen(false);
          }}
        />
      )}
      {settingsOpen && (
        <SettingsModal
          settings={settings}
          onClose={() => setSettingsOpen(false)}
          onSave={(patch) => {
            if (onSaveSettings(patch)) setSettingsOpen(false);
          }}
        />
      )}
      <ConfirmDialog
        isOpen={!!removeTarget}
        title="Remover retirada"
        message={removeTarget ? `Remover a retirada de ${fmt(removeTarget.amount)} do dia ${formatDateBR(removeTarget.date)}?` : ''}
        confirmLabel="Remover"
        onCancel={() => setRemoveTarget(null)}
        onConfirm={() => {
          if (removeTarget) onRemove(removeTarget.id);
          setRemoveTarget(null);
        }}
      />
    </section>
  );
};

const AddWithdrawalModal: React.FC<{
  month: MonthKey;
  defaultAmount: number;
  defaultDate: DateISO;
  onClose: () => void;
  onSave: (input: { amount: number; date: DateISO; notes?: string | null }) => void;
}> = ({ month, defaultAmount, defaultDate, onClose, onSave }) => {
  const [amount, setAmount] = useState(defaultAmount > 0 ? moneyToInput(defaultAmount) : '');
  const [date, setDate] = useState(defaultDate);
  const [notes, setNotes] = useState('');
  const [err, setErr] = useState<string | null>(null);

  const submit = () => {
    const value = parseMoney(amount);
    if (value === null || value <= 0) return setErr('Informe um valor maior que zero. Ex.: 1.500,00');
    if (!date) return setErr('Informe uma data válida (dd/mm/aaaa).');
    // A retirada é gravada no mês que está na tela: a data precisa estar dentro dele.
    if (date.slice(0, 7) !== month) return setErr(`A data precisa ser em ${monthLabelLong(month)}, o mês que está na tela.`);
    onSave({ amount: value, date, notes: notes.trim() || null });
  };

  return (
    <Modal title="Registrar retirada" onClose={onClose} onSubmit={submit} submitLabel="Registrar">
      <div>
        <label htmlFor="cf-w-valor" className={labelClass}>Valor (R$)</label>
        <input id="cf-w-valor" inputMode="decimal" className={inputClass} value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0,00" />
      </div>
      <div>
        <label htmlFor="cf-w-data" className={labelClass}>Data da retirada</label>
        <DateInputBR id="cf-w-data" value={date} onChange={setDate} className={inputClass} />
      </div>
      <div>
        <label htmlFor="cf-w-obs" className={labelClass}>Observação (opcional)</label>
        <input id="cf-w-obs" className={inputClass} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={120} aria-describedby="cf-w-obs-ajuda" />
        <p id="cf-w-obs-ajuda" className="text-xs text-gray-500 mt-1">{NOTES_HINT}</p>
      </div>
      {err && <p className="text-sm text-red-300" role="alert">{err}</p>}
    </Modal>
  );
};

const SettingsModal: React.FC<{
  settings: ClinicFinanceSettings;
  onClose: () => void;
  onSave: (patch: Partial<ClinicFinanceSettings>) => void;
}> = ({ settings, onClose, onSave }) => {
  const [amount, setAmount] = useState(moneyToInput(settings.monthlyWithdrawal));
  const [day, setDay] = useState(String(settings.withdrawalDay));
  const [err, setErr] = useState<string | null>(null);

  const submit = () => {
    const value = parseMoney(amount);
    const d = Number(day);
    if (value === null) return setErr('Informe um valor válido. Ex.: 4.000,00');
    if (!Number.isInteger(d) || d < 1 || d > 28) return setErr('O dia deve ser de 1 a 28.');
    onSave({ monthlyWithdrawal: value, withdrawalDay: d });
  };

  return (
    <Modal title="Meta da retirada" onClose={onClose} onSubmit={submit} submitLabel="Salvar">
      <div>
        <label htmlFor="cf-s-valor" className={labelClass}>Quanto quer retirar por mês (R$)</label>
        <input id="cf-s-valor" inputMode="decimal" className={inputClass} value={amount} onChange={(e) => setAmount(e.target.value)} />
      </div>
      <div>
        <label htmlFor="cf-s-dia" className={labelClass}>Dia do mês (1 a 28)</label>
        <input id="cf-s-dia" inputMode="numeric" className={inputClass} value={day} onChange={(e) => setDay(e.target.value.replace(/\D/g, '').slice(0, 2))} />
      </div>
      <p className="text-xs text-gray-400">Valores de pró-labore e impostos: confirme com o seu contador.</p>
      {err && <p className="text-sm text-red-300" role="alert">{err}</p>}
    </Modal>
  );
};

export default WithdrawalSection;
