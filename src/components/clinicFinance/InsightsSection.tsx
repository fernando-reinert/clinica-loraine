// src/components/clinicFinance/InsightsSection.tsx
import React from 'react';
import { AlertCircle, AlertTriangle, CheckCircle } from 'lucide-react';
import { renderInsightText, type Insight, type InsightLevel } from '../../services/clinicFinance/types';
import { cardClass, type Fmt } from './format';

const LEVEL: Record<InsightLevel, { label: string; Icon: typeof AlertCircle; box: string; text: string }> = {
  alerta: { label: 'Alerta', Icon: AlertTriangle, box: 'bg-red-500/10 border-red-400/30', text: 'text-red-200' },
  atencao: { label: 'Atenção', Icon: AlertCircle, box: 'bg-yellow-500/10 border-yellow-400/30', text: 'text-yellow-200' },
  ok: { label: 'Tudo certo', Icon: CheckCircle, box: 'bg-emerald-500/10 border-emerald-400/30', text: 'text-emerald-200' },
};

// `fmt` é o mesmo formatador da tela: com "Ocultar valores" ligado, todo marcador de dinheiro vira "••••".
const InsightsSection: React.FC<{ insights: Insight[]; fmt: Fmt }> = ({ insights, fmt }) => (
  <section className={cardClass} aria-labelledby="cf-auxiliar">
    <h2 id="cf-auxiliar" className="text-lg font-bold text-white">
      Auxiliar financeiro
    </h2>
    <p className="text-xs text-gray-400 mb-3">Avisos automáticos com base nos seus números</p>
    {insights.length === 0 ? (
      <p className="text-sm text-gray-400">Ainda sem avisos.</p>
    ) : (
      <ul className="space-y-3">
        {insights.map((i) => {
          const { label, Icon, box, text } = LEVEL[i.level] ?? LEVEL.atencao;
          return (
            <li key={i.id} className={`rounded-xl border p-3 min-w-0 ${box}`}>
              <p className={`text-sm font-semibold flex items-center gap-2 ${text}`}>
                <Icon size={16} className="flex-shrink-0" aria-hidden />
                <span className="break-words min-w-0">
                  {label}: {renderInsightText(i.title, fmt)}
                </span>
              </p>
              <p className="text-sm text-gray-200 mt-1 break-words">{renderInsightText(i.text, fmt)}</p>
            </li>
          );
        })}
      </ul>
    )}
  </section>
);

export default InsightsSection;
