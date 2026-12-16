import { useEffect, useState } from 'react';

export type Theme = 'light' | 'dark';
const KEY = 'rodovid-theme';
const dark = () => window.matchMedia('(prefers-color-scheme: dark)');

/** Тема, яку людина обрала сама, або null, якщо не обирала. */
function storedTheme(): Theme | null {
  try {
    const t = localStorage.getItem(KEY);
    return t === 'light' || t === 'dark' ? t : null;
  } catch {
    return null; // приватний режим або заборонене сховище
  }
}

export const initialTheme = (): Theme => storedTheme() ?? (dark().matches ? 'dark' : 'light');

export function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
}

/** Поки людина не натиснула кнопку, тема йде за системою; після натискання вибір запам'ятовується. */
export function useTheme(): [Theme, () => void] {
  const [theme, setTheme] = useState(initialTheme);
  useEffect(() => applyTheme(theme), [theme]);
  useEffect(() => {
    if (storedTheme()) return;
    const mq = dark();
    const follow = (e: MediaQueryListEvent) => { if (!storedTheme()) setTheme(e.matches ? 'dark' : 'light'); };
    mq.addEventListener('change', follow);
    return () => mq.removeEventListener('change', follow);
  }, []);
  const toggle = () => setTheme(t => {
    const next: Theme = t === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem(KEY, next); } catch { /* не запам'ятаємо, але перемкнемо */ }
    return next;
  });
  return [theme, toggle];
}
