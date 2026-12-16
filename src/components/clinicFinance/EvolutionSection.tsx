// src/components/clinicFinance/EvolutionSection.tsx
// Barras horizontais simples (CSS), uma linha por mês, cabem em 375px.
import React from 'react';
import type { MonthSeriesPoint } from '../../services/clinicFinance/types';
import { cardClass, type Fmt } from './format';

interface Props {
  series: MonthSeriesPoint[];
  selectedMonth: string;
  fmt: Fmt;
}

const Bar: React.FC<{ label: string; value: number; max: number; color: string; fmt: Fmt }> = ({ label, value, max, color, fmt }) => {
  const width = max > 0 ? Math.max(value !== 0 ? 2 : 0, Math.round((Math.abs(value) / max) * 100)) : 0;
  return (
    <div className="flex items-center gap-2 text-xs">
      <span className="w-16 flex-shrink-0 text-gray-400">{label}</span>
      <div className="flex-1 h-3 rounded bg-white/5 overflow-hidden min-w-0">
        <div className={`h-full ${color}`} style={{ width: `${width}%` }} />
      </div>
      <span className="w-24 flex-shrink-0 text-right text-gray-200 tabular-nums">{fmt(value)}</span>
    </div>
  );
};

const EvolutionSection: React.FC<Props> = ({ series, selectedMonth, fmt }) => {
  const max = series.reduce((m, p) => Math.max(m, Math.abs(p.billed), Math.abs(p.expenses), Math.abs(p.result)), 0);
  return (
    <section className={cardClass} aria-labelledby="cf-evolucao">
      <h2 id="cf-evolucao" className="text-lg font-bold text-white mb-1">
        Evolução (6 meses)
      </h2>
      <p className="text-xs text-gray-400 mb-3">Vendido, despesas e resultado de cada mês.</p>
      {series.length === 0 ? (
        <p className="text-sm text-gray-400">Ainda sem meses para comparar.</p>
      ) : (
        <ul className="space-y-4">
          {series.map((p) => (
            <li key={p.month} className="space-y-1">
              <p className={`text-sm font-semibold ${p.month === selectedMonth ? 'text-cyan-300' : 'text-white'}`}>
                {p.label}
                {p.month === selectedMonth ? ' (mês escolhido)' : ''}
              </p>
              <Bar label="Vendido" value={p.billed} max={max} color="bg-cyan-400" fmt={fmt} />
              <Bar label="Despesas" value={p.expenses} max={max} color="bg-orange-400" fmt={fmt} />
              <Bar label={p.result >= 0 ? 'Sobrou' : 'Faltou'} value={p.result} max={max} color={p.result >= 0 ? 'bg-emerald-400' : 'bg-red-400'} fmt={fmt} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};

export default EvolutionSection;
