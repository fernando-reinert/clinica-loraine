// src/components/clinicFinance/Modal.tsx
// Modal simples: Esc fecha, foco no primeiro campo, rolagem interna (cabe no iPhone).
import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { secondaryBtn } from './format';

interface ModalProps {
  title: string;
  onClose: () => void;
  /** Enter nos campos chama isto (o botão principal é type=submit dentro do form). */
  onSubmit: () => void;
  submitLabel: string;
  submitDisabled?: boolean;
  children: React.ReactNode;
}

const Modal: React.FC<ModalProps> = ({ title, onClose, onSubmit, submitLabel, submitDisabled, children }) => {
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    // Guarda quem abriu o modal (para devolver o foco) e trava a rolagem do fundo enquanto aberto.
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const first = formRef.current?.querySelector<HTMLElement>('input:not([type=hidden]), select, textarea');
    first?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previousOverflow;
      if (opener && opener.isConnected) opener.focus();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Portal no body: dentro de um card com backdrop-filter o `fixed` prende no card e o modal sai cortado.
  return createPortal(
    <div
      className="fixed inset-0 bg-black/90 z-50 flex items-end sm:items-center justify-center p-3 overflow-x-hidden"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="glass-card border border-white/10 w-full max-w-md max-h-[90vh] flex flex-col min-w-0"
      >
        <div className="flex items-center justify-between gap-3 p-4 border-b border-white/10 flex-shrink-0">
          <h3 className="text-lg font-bold text-white min-w-0 break-words">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg hover:bg-white/10"
          >
            <X size={20} className="text-gray-300" />
          </button>
        </div>
        <form
          ref={formRef}
          onSubmit={(e) => {
            e.preventDefault();
            if (!submitDisabled) onSubmit();
          }}
          className="flex flex-col min-h-0 flex-1"
        >
          <div className="p-4 space-y-4 overflow-y-auto min-h-0 flex-1">{children}</div>
          <div className="p-4 border-t border-white/10 flex flex-col-reverse sm:flex-row sm:justify-end gap-3 flex-shrink-0">
            <button type="button" onClick={onClose} className={secondaryBtn}>
              Cancelar
            </button>
            <button type="submit" disabled={submitDisabled} className="neon-button min-h-[44px] px-4 py-2 disabled:opacity-50">
              {submitLabel}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
};

export default Modal;
