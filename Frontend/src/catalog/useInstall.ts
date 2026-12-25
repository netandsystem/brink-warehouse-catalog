import { useEffect, useRef, useState } from 'react';

type InstallPrompt = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{outcome: string}>;
};
const dismissKey = 'brink_install_dismissed';
const standalone = matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & {standalone?: boolean}).standalone;
const iosSafari = /iphone|ipad|ipod/i.test(navigator.userAgent) && !/CriOS|FxiOS|EdgiOS/i.test(navigator.userAgent);

export function useInstall() {
  const [native, setNative] = useState<InstallPrompt>();
  const [installed, setInstalled] = useState(Boolean(standalone));
  const [open, setOpen] = useState(false);
  const [toast, setToast] = useState('');
  const timer = useRef<number>(0);
  const canInstall = !installed && (iosSafari || !!native);

  useEffect(() => {
    const before = (event: Event) => { event.preventDefault(); setNative(event as InstallPrompt); };
    const done = () => {
      setInstalled(true);
      setOpen(false);
      setToast('✓ La aplicación se agregó correctamente a la pantalla de inicio.');
      timer.current = window.setTimeout(() => setToast(''), 3500);
    };
    window.addEventListener('beforeinstallprompt', before);
    window.addEventListener('appinstalled', done);
    return () => {
      clearTimeout(timer.current);
      window.removeEventListener('beforeinstallprompt', before);
      window.removeEventListener('appinstalled', done);
    };
  }, []);
  useEffect(() => {
    if (!canInstall) return;
    try { if (localStorage.getItem(dismissKey) === '1') return; } catch { /* Storage can be disabled. */ }
    const id = window.setTimeout(() => { if (!document.querySelector('dialog[open]')) setOpen(true); }, 1500);
    return () => clearTimeout(id);
  }, [canInstall]);

  async function install() {
    if (!canInstall) return;
    if (!native) { setOpen(true); return; }
    setOpen(false);
    try {
      await native.prompt();
      const {outcome} = await native.userChoice;
      if (outcome === 'accepted') setInstalled(true);
    } finally { setNative(undefined); }
  }

  return { canInstall, open, ios: iosSafari && !native, toast, install: () => { void install().catch(() => {}); },
    dismiss: () => {
      setOpen(false);
      try { localStorage.setItem(dismissKey, '1'); } catch { /* Storage can be disabled. */ }
    }
  };
}
