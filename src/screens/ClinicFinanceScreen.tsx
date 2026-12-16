// src/screens/ClinicFinanceScreen.tsx
// Gestão da Clínica (protótipo). A tela só orquestra: dados e regras ficam no hook e nos serviços.
import React, { useMemo, useState } from 'react';
import { AlertTriangle, ChevronLeft, ChevronRight, Eye, EyeOff, X } from 'lucide-react';
import ResponsiveAppLayout from '../components/Layout/ResponsiveAppLayout';
import LoadingSpinner from '../components/LoadingSpinner';
import { useClinicFinance } from '../hooks/useClinicFinance';
import { currentMonthKey, monthLabelLong, shiftMonth } from '../services/clinicFinance/clinicFinanceCalculations';
import MonthSummarySection from '../components/clinicFinance/MonthSummarySection';
import WithdrawalSection from '../components/clinicFinance/WithdrawalSection';
import ExpensesSection from '../components/clinicFinance/ExpensesSection';
import ProceduresSection from '../components/clinicFinance/ProceduresSection';
import EvolutionSection from '../components/clinicFinance/EvolutionSection';
import InsightsSection from '../components/clinicFinance/InsightsSection';
import { cardClass, iconBtn, makeFmt, secondaryBtn } from '../components/clinicFinance/format';

const ClinicFinanceScreen: React.FC = () => {
  const [month, setMonth] = useState(() => currentMonthKey());
  const [hideValues, setHideValues] = useState(false);
  const cf = useClinicFinance(month);
  const fmt = useMemo(() => makeFmt(hideValues), [hideValues]);

  const expensesSection = (
    <ExpensesSection
      month={month}
      today={cf.today}
      occurrences={cf.occurrences}
      expenses={cf.expenses}
      summary={cf.summary}
      fmt={fmt}
      onCreate={cf.createExpense}
      onEdit={cf.editExpense}
      onDelete={cf.deleteExpense}
      onMarkPaid={cf.markPaid}
      onAdjust={cf.adjustAmount}
    />
  );

  const thisMonth = currentMonthKey();
  const nextDisabled = month >= thisMonth; // não navega para o futuro
  const prevDisabled = !!cf.firstMonth && month <= shiftMonth(cf.firstMonth, -1); // um mês antes do primeiro com dados já é o limite

  // Todo estado tem um ramo: carregando, erro sem dados, normal (com ou sem aviso de dados antigos) e fallback.
  let body: React.ReactNode;
  if (cf.loading || (cf.refreshing && !cf.summary)) {
    body = (
      <div className="py-16 flex justify-center">
        <LoadingSpinner />
      </div>
    );
  } else if (!cf.summary) {
    // Sem leitura do Controle Financeiro não mostramos números (nem zeros): só erro e as despesas, que não dependem dela.
    body = (
      <div className="space-y-4">
        <div className={`${cardClass} border-red-400/30`} role="alert">
          <p className="text-red-200 font-semibold flex items-center gap-2">
            <AlertTriangle size={18} aria-hidden /> Não foi possível carregar os números da clínica
          </p>
          <p className="text-sm text-gray-300 mt-1">
            {cf.error ?? 'Os dados ainda não foram lidos.'} Os valores não estão sendo mostrados para não passar informação errada.
          </p>
          <button type="button" onClick={cf.reload} disabled={cf.refreshing} className="neon-button min-h-[44px] px-4 py-2 mt-3 disabled:opacity-50">
            {cf.refreshing ? 'Carregando...' : 'Tentar de novo'}
          </button>
        </div>
        {expensesSection}
      </div>
    );
  } else {
    const s = cf.summary;
    const noMovement = s.billed === 0 && s.expensesTotal === 0;
    body = (
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6 items-start">
        {cf.error && (
          <div className={`${cardClass} border-yellow-400/30 lg:col-span-2`} role="alert">
            <p className="text-sm text-yellow-200">Não consegui atualizar agora. Os números abaixo podem estar desatualizados.</p>
            <button type="button" onClick={cf.reload} className={`${secondaryBtn} mt-2`}>
              Tentar de novo
            </button>
          </div>
        )}
        <div className="lg:col-span-2">
          <MonthSummarySection summary={s} fmt={fmt} hasProcedures={(cf.monthOps?.procedureCount ?? 0) > 0} noMovement={noMovement} />
        </div>
        <WithdrawalSection
          month={month}
          today={cf.today}
          summary={s}
          settings={cf.settings}
          withdrawals={cf.monthWithdrawals}
          fmt={fmt}
          hideValues={hideValues}
          noMovement={noMovement}
          onAdd={cf.createWithdrawal}
          onRemove={cf.deleteWithdrawal}
          onSaveSettings={cf.saveSettings}
        />
        <div className="lg:row-span-2">{expensesSection}</div>
        <InsightsSection insights={cf.insights} fmt={fmt} />
        <div className="lg:col-span-2">
          <ProceduresSection rows={cf.monthOps?.byProcedure ?? []} fmt={fmt} hidden={hideValues} />
        </div>
        <div className="lg:col-span-2">
          <EvolutionSection series={cf.series} selectedMonth={month} fmt={fmt} />
        </div>
      </div>
    );
  }

  return (
    <ResponsiveAppLayout title="Gestão da Clínica" showBack>
      <div className="space-y-4 sm:space-y-6 pb-8 max-w-full min-w-0">
        <div className={`${cardClass} flex flex-wrap items-center justify-between gap-3`}>
          <div className="flex items-center gap-1 min-w-0">
            <button
              type="button"
              onClick={() => !prevDisabled && setMonth((m) => shiftMonth(m, -1))}
              className={`${iconBtn} ${prevDisabled ? 'opacity-40 cursor-not-allowed' : ''}`}
              aria-label="Mês anterior"
              aria-disabled={prevDisabled}
            >
              <ChevronLeft size={20} aria-hidden />
            </button>
            <h2 className="text-base sm:text-lg font-bold text-white px-2 text-center min-w-[11rem] capitalize" aria-live="polite">
              {monthLabelLong(month)}
            </h2>
            <button
              type="button"
              onClick={() => !nextDisabled && setMonth((m) => shiftMonth(m, 1))}
              className={`${iconBtn} ${nextDisabled ? 'opacity-40 cursor-not-allowed' : ''}`}
              aria-label="Próximo mês"
              aria-disabled={nextDisabled}
            >
              <ChevronRight size={20} aria-hidden />
            </button>
          </div>
          <button type="button" onClick={() => setHideValues((v) => !v)} className={`${secondaryBtn} inline-flex items-center gap-2`}>
            {hideValues ? <Eye size={18} aria-hidden /> : <EyeOff size={18} aria-hidden />}
            {hideValues ? 'Mostrar valores' : 'Ocultar valores'}
          </button>
        </div>

        {cf.saveError && (
          <div className={`${cardClass} border-red-400/40 flex items-start justify-between gap-3`} role="alert">
            <p className="text-sm text-red-200 flex items-start gap-2">
              <AlertTriangle size={16} className="mt-0.5 flex-shrink-0" aria-hidden />
              <span>{cf.saveError}</span>
            </p>
            <button type="button" onClick={cf.clearSaveError} className="min-h-[44px] min-w-[44px] flex items-center justify-center flex-shrink-0" aria-label="Fechar aviso">
              <X size={18} aria-hidden />
            </button>
          </div>
        )}

        {(cf.loadNotices.recoveredFromCorrupt || cf.loadNotices.discarded > 0) && (
          <div className={`${cardClass} border-yellow-400/30 flex items-start justify-between gap-3`} role="status">
            <div className="text-sm text-yellow-200 flex items-start gap-2">
              <AlertTriangle size={16} className="mt-0.5 flex-shrink-0" aria-hidden />
              <div className="space-y-1">
                {cf.loadNotices.recoveredFromCorrupt && (
                  <p>
                    {cf.loadNotices.backupSaved
                      ? 'Os dados salvos neste navegador estavam ilegíveis. Uma cópia foi guardada e a tela começou vazia.'
                      : 'Os dados salvos neste navegador estavam ilegíveis e NÃO foi possível guardar uma cópia. A tela começou vazia; se você salvar algo novo, o que estava salvo será substituído.'}
                  </p>
                )}
                {cf.loadNotices.discarded > 0 && (
                  <p>
                    {cf.loadNotices.discarded} {cf.loadNotices.discarded === 1 ? 'item salvo estava inválido e foi ignorado' : 'itens salvos estavam inválidos e foram ignorados'}.
                  </p>
                )}
              </div>
            </div>
            <button type="button" onClick={cf.clearLoadNotices} className="min-h-[44px] min-w-[44px] flex items-center justify-center flex-shrink-0" aria-label="Fechar aviso">
              <X size={18} aria-hidden />
            </button>
          </div>
        )}

        {body}

        <footer className="space-y-2 text-xs text-gray-400">
          <p>Valores de pró-labore e impostos: confirme com o seu contador.</p>
          <p>Não digite nomes de pacientes nas observações.</p>
          <p className="text-yellow-200/90">
            Protótipo: despesas e retiradas ficam salvas só neste navegador/aparelho. Estes dados não têm senha e ficam depois de sair da conta.
          </p>
        </footer>
      </div>
    </ResponsiveAppLayout>
  );
};

export default ClinicFinanceScreen;
