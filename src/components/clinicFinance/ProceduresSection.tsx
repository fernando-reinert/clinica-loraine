// src/components/clinicFinance/ProceduresSection.tsx
// "Procedimentos: o que custou e o que foi cobrado". Tabela no desktop, cartões no celular.
import React from 'react';
import { LOW_MARGIN_PCT, type ProcedureMarginRow } from '../../services/clinicFinance/types';
import { cardClass, formatPct, type Fmt } from './format';

// A linha "Ajustes e diferenças" não é procedimento (count 0): sem "0x" e sem selo de margem.
const isAdjustment = (r: ProcedureMarginRow) => r.count === 0;
const countLabel = (r: ProcedureMarginRow) => (isAdjustment(r) ? '—' : `${r.count}x`);

interface Props {
  rows: ProcedureMarginRow[];
  fmt: Fmt;
  hidden: boolean;
}

const Tags: React.FC<{ row: ProcedureMarginRow }> = ({ row }) => (
  <>
    {row.missingCostCount > 0 && (
      <span className="inline-block text-xs px-2 py-0.5 rounded-full bg-yellow-500/15 border border-yellow-400/30 text-yellow-200">
        Sem custo cadastrado{row.count > 1 ? ` (${row.missingCostCount})` : ''}
      </span>
    )}
    {!isAdjustment(row) && row.marginPct !== null && row.marginPct < LOW_MARGIN_PCT && row.missingCostCount === 0 && (
      <span className="inline-block text-xs px-2 py-0.5 rounded-full bg-red-500/15 border border-red-400/30 text-red-200">
        Margem baixa
      </span>
    )}
  </>
);

const ProceduresSection: React.FC<Props> = ({ rows, fmt, hidden }) => (
  <section className={cardClass} aria-labelledby="cf-proc">
    <h2 id="cf-proc" className="text-lg font-bold text-white mb-1">
      Procedimentos: o que custou e o que foi cobrado
    </h2>
    <p className="text-xs text-gray-400 mb-3">Margem baixa: abaixo de {LOW_MARGIN_PCT}%.</p>

    {rows.length === 0 ? (
      <p className="text-sm text-gray-400">Nenhum procedimento neste mês.</p>
    ) : (
      <>
        {/* celular */}
        <ul className="space-y-3 md:hidden">
          {rows.map((r) => (
            <li key={r.name} className="rounded-xl border border-white/10 bg-white/5 p-3 min-w-0">
              <div className="flex items-start justify-between gap-2">
                <p className="text-white font-medium break-words min-w-0">{r.name}</p>
                <span className="text-xs text-gray-400 flex-shrink-0">{countLabel(r)}</span>
              </div>
              <div className="flex flex-wrap gap-1 mt-1 empty:hidden">
                <Tags row={r} />
              </div>
              <dl className="grid grid-cols-2 gap-x-3 gap-y-1 mt-2 text-sm">
                <dt className="text-gray-400">Cobrado</dt>
                <dd className="text-white text-right">{fmt(r.billed)}</dd>
                <dt className="text-gray-400">Custo do produto</dt>
                <dd className="text-white text-right">{fmt(r.productCost)}</dd>
                <dt className="text-gray-400">Lucro</dt>
                <dd className="text-white text-right">{fmt(r.profit)}</dd>
                <dt className="text-gray-400">Margem</dt>
                <dd className="text-white text-right">{formatPct(r.marginPct, hidden)}</dd>
              </dl>
            </li>
          ))}
        </ul>
        {/* desktop */}
        <div className="hidden md:block">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-gray-400 border-b border-white/10">
                <th className="py-2 pr-3 font-medium">Procedimento</th>
                <th className="py-2 px-3 font-medium text-right">Qtd.</th>
                <th className="py-2 px-3 font-medium text-right">Cobrado</th>
                <th className="py-2 px-3 font-medium text-right">Custo do produto</th>
                <th className="py-2 px-3 font-medium text-right">Lucro</th>
                <th className="py-2 pl-3 font-medium text-right">Margem</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.name} className="border-b border-white/5 align-top">
                  <td className="py-2 pr-3 text-white">
                    <p className="break-words">{r.name}</p>
                    <div className="flex flex-wrap gap-1 mt-1 empty:hidden">
                      <Tags row={r} />
                    </div>
                  </td>
                  <td className="py-2 px-3 text-right text-gray-200">{isAdjustment(r) ? '—' : r.count}</td>
                  <td className="py-2 px-3 text-right text-gray-200">{fmt(r.billed)}</td>
                  <td className="py-2 px-3 text-right text-gray-200">{fmt(r.productCost)}</td>
                  <td className="py-2 px-3 text-right text-gray-200">{fmt(r.profit)}</td>
                  <td className="py-2 pl-3 text-right text-gray-200">{formatPct(r.marginPct, hidden)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </>
    )}
  </section>
);

export default ProceduresSection;
