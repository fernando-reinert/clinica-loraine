// src/components/clinicFinance/MonthSummarySection.tsx
import React from 'react';
import { AlertTriangle, TrendingDown, TrendingUp } from 'lucide-react';
import type { MonthSummary } from '../../services/clinicFinance/types';
import { cardClass, type Fmt } from './format';

interface Props {
  summary: MonthSummary;
  fmt: Fmt;
  hasProcedures: boolean;
  /** Mês sem venda e sem despesa: resultado neutro, sem vermelho. */
  noMovement: boolean;
}

const Stat: React.FC<{ label: string; value: string; hint?: string }> = ({ label, value, hint }) => (
  <div className="rounded-xl bg-white/5 border border-white/10 p-3 min-w-0">
    <p className="text-xs text-gray-400">{label}</p>
    <p className="text-lg sm:text-xl font-bold text-white break-words">{value}</p>
    {hint && <p className="text-xs text-gray-500 mt-0.5">{hint}</p>}
  </div>
);

const MonthSummarySection: React.FC<Props> = ({ summary, fmt, hasProcedures, noMovement }) => {
  const positive = summary.operatingResult >= 0;
  const missing = summary.proceduresMissingCost;
  return (
    <section className={cardClass} aria-labelledby="cf-resumo">
      <h2 id="cf-resumo" className="text-lg font-bold text-white mb-3">
        Como está a clínica neste mês
      </h2>
      <div className="grid grid-cols-2 gap-3">
        <Stat label="Vendido" value={fmt(summary.billed)} hint="Valor cobrado nos procedimentos" />
        <Stat label="Custo dos produtos" value={fmt(summary.productCost)} />
        <Stat label="Despesas" value={fmt(summary.expensesTotal)} />
        {noMovement ? (
          <div className="rounded-xl border border-white/10 bg-white/5 p-3 min-w-0">
            <p className="text-xs text-gray-300">Resultado do que foi vendido</p>
            <p className="text-lg sm:text-xl font-bold text-gray-300">Sem movimento neste mês</p>
            <p className="text-xs text-gray-500 mt-0.5">Nenhuma venda e nenhuma despesa.</p>
          </div>
        ) : (
          <div
            className={`rounded-xl border p-3 min-w-0 ${
              positive ? 'bg-emerald-500/10 border-emerald-400/30' : 'bg-red-500/10 border-red-400/30'
            }`}
          >
            <p className="text-xs text-gray-300">Resultado do que foi vendido</p>
            <p className={`text-lg sm:text-xl font-bold break-words ${positive ? 'text-emerald-300' : 'text-red-300'}`}>
              {fmt(summary.operatingResult)}
            </p>
            <p className={`text-xs mt-0.5 flex items-center gap-1 font-semibold ${positive ? 'text-emerald-300' : 'text-red-300'}`}>
              {positive ? <TrendingUp size={14} aria-hidden /> : <TrendingDown size={14} aria-hidden />}
              {positive ? 'Positivo' : 'Negativo'}
            </p>
            <p className="text-xs text-gray-400 mt-1">Vendido − custo dos produtos − despesas (não é o dinheiro em caixa)</p>
            {missing > 0 && (
              <p className="text-xs text-yellow-200 mt-2 flex items-start gap-1.5 font-medium" role="note">
                <AlertTriangle size={14} className="mt-0.5 flex-shrink-0" aria-hidden />
                <span>
                  Calculado sem o custo de {missing} {missing === 1 ? 'procedimento' : 'procedimentos'}: o resultado pode estar maior do que é de
                  verdade.
                </span>
              </p>
            )}
          </div>
        )}
        {/* Caixa: mesmo destaque do resultado, para não confundir os dois números. */}
        <Stat label="Entrou no caixa (bruto, antes das taxas de cartão)" value={fmt(summary.received)} />
        <Stat label="A receber hoje" value={fmt(summary.totalReceivable)} />
      </div>

      {!hasProcedures && <p className="mt-3 text-sm text-gray-400">Nenhum procedimento registrado neste mês.</p>}
      {noMovement && missing > 0 && (
        <p className="mt-3 text-sm text-yellow-200 flex items-start gap-2" role="note">
          <AlertTriangle size={16} className="mt-0.5 flex-shrink-0" aria-hidden />
          <span>Calculado sem o custo de {missing} {missing === 1 ? 'procedimento' : 'procedimentos'}.</span>
        </p>
      )}
    </section>
  );
};

export default MonthSummarySection;
