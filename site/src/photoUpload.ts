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
