// src/components/UpdateBanner.tsx
// Faixa discreta "nova versão disponível". Não recarrega sozinho para não perder o que está sendo digitado.
import React from 'react';
import { useAppUpdate } from '../hooks/useAppUpdate';

const UpdateBanner: React.FC = () => {
  const { show, dismiss, reload } = useAppUpdate();
  if (!show) return null;

  return (
    <div
      role="status"
      className="fixed left-3 right-3 z-[60] mx-auto max-w-md glass-card border border-cyan-400/40 p-3 flex items-center justify-between gap-3"
      style={{ bottom: 'calc(env(safe-area-inset-bottom, 0px) + 12px)' }}
    >
      <p className="text-sm text-white min-w-0">Há uma nova versão do sistema.</p>
      <div className="flex items-center gap-2 flex-shrink-0">
        <button type="button" onClick={dismiss} className="min-h-[44px] px-3 text-sm text-gray-300">
          Depois
        </button>
        <button type="button" onClick={reload} className="neon-button min-h-[44px] px-4 py-2 text-sm">
          Atualizar
        </button>
      </div>
    </div>
  );
};

export default UpdateBanner;
