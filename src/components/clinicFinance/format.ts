// src/components/clinicFinance/format.ts
// Formatação e leitura de dinheiro para a tela "Gestão da Clínica".
import { EXPENSE_CATEGORIES, type ExpenseCategory } from '../../services/clinicFinance/types';

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

export const HIDDEN_VALUE = '••••';

/** Formata dinheiro; com `hidden` mostra "••••". */
export type Fmt = (n: number | null | undefined) => string;

export const makeFmt =
  (hidden: boolean): Fmt =>
  (n) => {
    if (hidden) return HIDDEN_VALUE;
    return brl.format(Number.isFinite(n as number) ? (n as number) : 0);
  };

export const formatPct = (n: number | null | undefined, hidden = false): string => {
  if (hidden) return HIDDEN_VALUE;
  if (n == null || !Number.isFinite(n)) return '—';
  return `${n.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;
};

/** Aceita "1.234,56", "1234,56", "1234.56", "1.234". Devolve null se inválido. */
export const parseMoney = (raw: string): number | null => {
  const s = raw.replace(/\s|R\$/g, '');
  if (!s) return null;
  let normalized: string;
  if (s.includes(',')) {
    normalized = s.replace(/\./g, '').replace(',', '.');
  } else if (/^\d{1,3}(\.\d{3})+$/.test(s)) {
    normalized = s.replace(/\./g, '');
  } else {
    normalized = s;
  }
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return null;
  const n = Number(normalized);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
};

/** Número -> texto para o campo ("1234,50"). */
export const moneyToInput = (n: number): string => n.toFixed(2).replace('.', ',');

export const categoryLabel = (c: ExpenseCategory): string =>
  EXPENSE_CATEGORIES.find((x) => x.value === c)?.label ?? 'Outros';

/** Aviso curto sob campos de observação (texto livre fica em claro no navegador). */
export const NOTES_HINT = 'Não digite nomes de pacientes aqui. Os dados ficam só neste aparelho, sem senha.';

export const cardClass = 'glass-card p-4 sm:p-5 border border-white/10 min-w-0';
export const inputClass =
  'w-full min-h-[44px] px-3 py-2 rounded-xl bg-white/5 border border-white/15 text-white placeholder-gray-500 focus:outline-none focus:border-cyan-400/60';
export const labelClass = 'block text-sm text-gray-300 mb-1';
export const secondaryBtn =
  'min-h-[44px] px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-gray-200 text-sm disabled:opacity-50';
export const iconBtn =
  'min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-gray-200';
