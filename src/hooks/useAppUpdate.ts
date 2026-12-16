// src/hooks/useAppUpdate.ts
// Avisa quando existe uma versão nova do app publicada enquanto a aba/app já está aberto.
// Compara o script principal carregado agora (assets/index-<hash>.js) com o do index.html no servidor.
// Só lê o index.html (sem cache); não toca em dados nem em login. Em desenvolvimento (sem hash) não faz nada.
import { useCallback, useEffect, useState } from 'react';

const ASSET_RE = /\/assets\/index-[A-Za-z0-9_-]+\.js/;
const CHECK_EVERY_MS = 5 * 60 * 1000;

const loadedAsset = (): string | null => {
  for (const script of Array.from(document.scripts)) {
    const match = script.src.match(ASSET_RE);
    if (match) return match[0];
  }
  return null;
};

export function useAppUpdate() {
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  const check = useCallback(async () => {
    const current = loadedAsset();
    if (!current) return; // dev server ou build sem hash
    try {
      const res = await fetch(`/index.html?v=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) return;
      const latest = (await res.text()).match(ASSET_RE)?.[0];
      if (latest && latest !== current) setUpdateAvailable(true);
    } catch {
      // Sem rede ou erro: tenta de novo na próxima checagem.
    }
  }, []);

  useEffect(() => {
    void check();
    const interval = window.setInterval(() => void check(), CHECK_EVERY_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void check();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onVisible);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onVisible);
    };
  }, [check]);

  return {
    show: updateAvailable && !dismissed,
    dismiss: () => setDismissed(true),
    reload: () => window.location.reload(),
  };
}
