/**
 * «Встановити як додаток»: іконка на головному екрані телефона, сайт відкривається на весь екран.
 * Chrome і Samsung Internet на Android (і Chrome чи Edge на комп'ютері) дають власне вікно встановлення
 * (подія beforeinstallprompt). На iPhone і iPad такого немає: там лише пояснюємо, де це в меню «Поділитися».
 * Вже встановлений сайт пункту не показує.
 */
import { useSyncExternalStore } from 'react';

type InstallPromptEvent = Event & { prompt(): Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> };

let deferred: InstallPromptEvent | null = null;
let installed = false;
const listeners = new Set<() => void>();
const notify = () => { for (const l of listeners) l(); };

/** До першого малювання: подія приходить один раз, рано, і пізніше її вже не впіймати. */
export function listenForInstall() {
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault(); // своє вікно браузер покаже, коли людина натисне пункт у меню
    deferred = e as InstallPromptEvent;
    notify();
  });
  window.addEventListener('appinstalled', () => { deferred = null; installed = true; notify(); });
}

/** iPhone чи iPad (новий iPad називає себе Macintosh, але має сенсорний екран). */
export const isIos = (userAgent: string, touchPoints: number) =>
  /\b(iPhone|iPad|iPod)\b/.test(userAgent) || (/\bMacintosh\b/.test(userAgent) && touchPoints > 1);

export type InstallWay = 'prompt' | 'ios' | null;

/** Як запропонувати встановлення: вікном браузера, підказкою для iPhone чи ніяк (уже встановлено або браузер не вміє). */
export function installWay(s: { canPrompt: boolean; ios: boolean; standalone: boolean; installed: boolean }): InstallWay {
  if (s.standalone || s.installed) return null;
  if (s.canPrompt) return 'prompt';
  return s.ios ? 'ios' : null;
}

const standalone = () =>
  window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;

const snapshot = () => installWay({
  canPrompt: !!deferred,
  ios: isIos(navigator.userAgent, navigator.maxTouchPoints ?? 0),
  standalone: standalone(),
  installed,
});
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

export function useInstall(): { way: InstallWay; install: () => void } {
  const way = useSyncExternalStore(subscribe, snapshot);
  const install = () => {
    const e = deferred;
    if (!e) return;
    deferred = null; // вікно можна показати лише раз
    e.prompt().then(() => e.userChoice).then(c => { if (c.outcome === 'accepted') installed = true; }).catch(() => {}).finally(notify);
  };
  return { way, install };
}
