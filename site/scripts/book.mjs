// Книга родоводу для вичитки: два PDF у data/export (для телефона й для друку).
// Запуск: npm run book. Інша папка даних: RODOVID_DATA=<папка з family.ged>.
// Закритої лінії (src/privacy.ts) у книзі немає; книга з нею – node scripts/book.mjs --full (окремі файли).
// PDF друкує Chrome чи Edge у фоні (без вікна); у мережу нічого не йде, фото беруться з data/media.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createServer } from 'vite';

const site = fileURLToPath(new URL('..', import.meta.url));
const data = resolve(process.env.RODOVID_DATA ?? join(site, '..', 'data'));
const gedFile = join(data, 'family.ged');
if (!existsSync(gedFile)) {
  console.error(`Немає файлу ${gedFile}.`);
  process.exit(1);
}

const browsers = [
  process.env.CHROME,
  join(process.env.PROGRAMFILES ?? 'C:/Program Files', 'Google/Chrome/Application/chrome.exe'),
  join(process.env['PROGRAMFILES(X86)'] ?? 'C:/Program Files (x86)', 'Google/Chrome/Application/chrome.exe'),
  join(process.env.LOCALAPPDATA ?? '', 'Google/Chrome/Application/chrome.exe'),
  join(process.env['PROGRAMFILES(X86)'] ?? 'C:/Program Files (x86)', 'Microsoft/Edge/Application/msedge.exe'),
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/chromium',
].filter(Boolean);
const browser = browsers.find(b => existsSync(b));
if (!browser) {
  console.error('Не знайдено Chrome чи Edge. Вкажіть шлях до нього: CHROME=<шлях> npm run book');
  process.exit(1);
}

// TypeScript-код книги читаємо через Vite, як і тести.
const vite = await createServer({ root: site, configFile: false, logLevel: 'error', appType: 'custom', server: { middlewareMode: true, hmr: false } });
const { familyBook } = await vite.ssrLoadModule('/src/book/familyBook.ts');
const { publicGedcom } = await vite.ssrLoadModule('/src/privacy.ts');
const { mediaPath } = await vite.ssrLoadModule('/src/photo.ts');
await vite.close();

const full = process.argv.includes('--full');
const whole = readFileSync(gedFile, 'utf8');
const ged = full ? whole : publicGedcom(whole) ?? whole;
const media = join(data, 'media');
const photoSrc = file => {
  const rel = mediaPath(file);
  const path = rel && resolve(media, rel);
  return path && path.startsWith(media) && existsSync(path) ? pathToFileURL(path).href : undefined;
};

const out = join(data, 'export');
mkdirSync(out, { recursive: true });
const work = mkdtempSync(join(tmpdir(), 'rodovid-book-'));
try {
  for (const [format, name] of [['phone', 'Родовід – для телефона.pdf'], ['print', 'Родовід – для друку.pdf']]) {
    const html = join(work, `${format}.html`);
    writeFileSync(html, familyBook(ged, { format, today: new Date(), photoSrc }), 'utf8');
    const pdf = join(out, full ? name.replace('.pdf', ' (повна).pdf') : name);
    rmSync(pdf, { force: true });
    const r = spawnSync(browser, [
      '--headless', '--disable-gpu', '--no-first-run', '--disable-extensions', '--allow-file-access-from-files',
      `--user-data-dir=${join(work, 'profile')}`,
      '--no-pdf-header-footer', '--generate-pdf-document-outline', `--print-to-pdf=${pdf}`,
      pathToFileURL(html).href,
    ], { stdio: 'ignore', timeout: 180_000 });
    if (!existsSync(pdf)) {
      console.error(`Не вдалося зробити ${name} (код ${r.status ?? r.error?.message}).`);
      process.exitCode = 1;
      continue;
    }
    console.log(`Готово: ${pdf}`);
  }
} finally {
  rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
}
