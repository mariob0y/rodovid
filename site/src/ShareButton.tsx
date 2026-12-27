import { useEffect, useState } from 'react';
import { useText } from './i18n';

/**
 * «Поділитися»: на телефоні – звичне вікно «надіслати», на комп'ютері – посилання копіюється.
 * Надсилаємо лише адресу, без імені людини.
 */
export function ShareButton({ url }: { url: string }) {
  const t = useText();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2500);
    return () => clearTimeout(timer);
  }, [copied]);
  const share = async () => {
    if (typeof navigator.share === 'function' && window.matchMedia('(pointer: coarse)').matches) {
      try {
        await navigator.share({ url });
        return;
      } catch (e) {
        if (e instanceof DOMException && e.name === 'AbortError') return; // людина передумала
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      window.prompt(t.copyLink, url); // браузер не дає копіювати – хай людина скопіює сама
    }
  };
  return (
    <button type="button" className="round-button" onClick={() => { void share(); }}>
      <span aria-live="polite">{copied ? t.linkCopied : t.share}</span>
    </button>
  );
}
