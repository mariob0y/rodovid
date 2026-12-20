import type { MetricRecord } from './metrics';
/** Зміни в родоводі через dev-сервер (vite.config.ts → data/media і data/family.ged). */
/** Надсилає готове фото. */
export async function uploadPhoto(id: string, photo: Blob): Promise<string> {
  let r: Response;
  try {
    r = await fetch('/local/photo/' + encodeURIComponent(id), {
      method: 'PUT',
      headers: { 'Content-Type': 'image/jpeg', 'X-Rodovid': 'photo' },
      body: photo,
    });
  } catch {
    throw new Error('Немає зв\'язку із сайтом. Перевірте, чи запущено npm run dev.');
  }
  const body = await r.json().catch(() => ({})) as { file?: string; error?: string };
  if (!r.ok || !body.file) throw new Error(body.error || `Фото не збережено (помилка ${r.status}).`);
  return body.file;
}

/** Надсилає змінені дати народження й смерті (значення DATE у GEDCOM; '' – невідомо). */
export async function uploadDates(id: string, dates: Partial<Record<'BIRT' | 'DEAT', string>>): Promise<void> {
  let r: Response;
  try {
    r = await fetch('/local/dates/' + encodeURIComponent(id), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'X-Rodovid': 'dates' },
      body: JSON.stringify(dates),
    });
  } catch {
    throw new Error('Немає зв\'язку із сайтом. Перевірте, чи запущено npm run dev.');
  }
  if (r.ok) return;
  const body = await r.json().catch(() => ({})) as { error?: string };
  throw new Error(body.error || `Дати не збережено (помилка ${r.status}).`);
}

/** Метричний запис: was – який змінюємо (null – новий), next – яким стане (null – прибрати), scan – новий скріншот. */
export async function uploadMetric(id: string, was: MetricRecord | null, next: MetricRecord | null, scan: Blob | null): Promise<void> {
  const body = JSON.stringify({ was, next, scan: scan ? await base64(scan) : null });
  let r: Response;
  try {
    r = await fetch('/local/metrics/' + encodeURIComponent(id), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'X-Rodovid': 'metrics' },
      body,
    });
  } catch {
    throw new Error('Немає зв\'язку із сайтом. Перевірте інтернет і спробуйте ще раз.');
  }
  if (r.ok) return;
  const answer = await r.json().catch(() => ({})) as { error?: string };
  throw new Error(answer.error || `Запис не збережено (помилка ${r.status}).`);
}

const base64 = (blob: Blob) => new Promise<string>((ok, fail) => {
  const reader = new FileReader();
  reader.onload = () => ok(String(reader.result).split(',')[1] ?? '');
  reader.onerror = () => fail(new Error('Не вдалося прочитати скріншот.'));
  reader.readAsDataURL(blob);
});
