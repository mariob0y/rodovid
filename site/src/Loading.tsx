import { useState } from 'react';
import { useText } from './i18n';

/**
 * Кружечок «Завантаження…» на місці дерева. Якщо сторінка вантажиться вже довше, ніж затримка появи
 * (у index.html його вже видно), показуємо одразу, щоб він не зник і не з'явився знову.
 */
export function Loading() {
  const t = useText();
  const [now] = useState(() => performance.now() > 400);
  return (
    <div className={`loading${now ? ' loading-now' : ''}`} role="status">
      <span className="spinner" aria-hidden="true" />
      <span>{t.loading}</span>
    </div>
  );
}
