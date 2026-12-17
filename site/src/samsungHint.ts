// Samsung Internet за замовчуванням сам перефарбовує сторінки, коли на телефоні темна тема
// («примусовий темний режим»). Сайт не може ні вимкнути це, ні дізнатися, чи воно ввімкнене,
// тож людям саме в цьому браузері на сторінці входу пояснюємо, як його вимкнути. Іншим – нічого.

const KEY = 'rodovid-samsung-hint-hidden';

/** Samsung Internet пише про себе в User-Agent «SamsungBrowser/<версія>». */
export const isSamsungInternet = (userAgent: string) => /\bSamsungBrowser\/\d/.test(userAgent);

/** Показувати підказку: лише в Samsung Internet і поки людина не натиснула «Зрозуміло». */
export function samsungHintWanted(userAgent = navigator.userAgent): boolean {
  if (!isSamsungInternet(userAgent)) return false;
  try {
    return localStorage.getItem(KEY) !== '1';
  } catch {
    return true; // сховище заборонене: краще показати зайвий раз
  }
}

export function hideSamsungHint() {
  try { localStorage.setItem(KEY, '1'); } catch { /* закриємо лише до перезавантаження */ }
}
