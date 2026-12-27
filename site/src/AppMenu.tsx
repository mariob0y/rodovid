import { useEffect, useRef, useState } from 'react';
import type { Account } from './auth';
import { useText } from './i18n';
import { useInstall } from './offline/install';

/**
 * Меню ліворуч у шапці: завантажити свій .ged чи .zip (родовід із фото) і зберегти відкритий родовід файлом.
 * Файли читаються й зберігаються в самому браузері, нікуди не надсилаються.
 * Після входу тут же видно, хто увійшов, і є «Вийти».
 */
export function AppMenu({ account, onOpenFile, onExport, onExportWithPhotos, onPrint, printName, onCases, onUsers, onLogout }: {
  account?: Account;
  /** undefined – завантажувати свій файл не можна (користувач лише переглядає). */
  onOpenFile?: (file: File) => void;
  /** undefined – родовід ще не відкрито, експортувати нічого. */
  onExport?: () => void;
  onExportWithPhotos?: () => void;
  /** Друк нащадків людини в центрі дерева; printName – її ім'я під пунктом. */
  onPrint?: () => void;
  printName?: string;
  /** «Справи репресованих» – для адміна й акаунта «повний перегляд»; undefined – пункту немає. */
  onCases?: () => void;
  /** «Користувачі та входи» – лише для адміна. */
  onUsers?: () => void;
  onLogout?: () => void;
}) {
  const t = useText();
  const [open, setOpen] = useState(false);
  const { way: installWay, install } = useInstall();
  /** На iPhone пункт «Встановити» лише розгортає пояснення: встановлює сам Safari. */
  const [installHelp, setInstallHelp] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    // Перший пункт одразу під фокусом: меню можна пройти клавішею Tab.
    list.current?.querySelector<HTMLElement>('input, button:not(:disabled)')?.focus();
    const outside = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    // Escape закриває спершу меню, а не картку людини (її слухач стоїть на window без capture).
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      setOpen(false);
      toggle.current?.focus();
    };
    document.addEventListener('pointerdown', outside);
    window.addEventListener('keydown', esc, true);
    return () => { document.removeEventListener('pointerdown', outside); window.removeEventListener('keydown', esc, true); };
  }, [open]);

  return (
    <div className="app-menu" ref={root}>
      <button ref={toggle} type="button" className="round-button menu-toggle" aria-expanded={open}
        aria-controls="app-menu-list" aria-label={t.menu} onClick={() => setOpen(o => !o)}>
        <MenuIcon />
      </button>
      {open && (
        <div ref={list} id="app-menu-list" className="app-menu-list" role="group" aria-label={t.menu}>
          {account && (
            <p className="menu-account">
              {t.signedInAs} <strong>{account.name}</strong><br />
              <span>{t.roles[account.role]}</span>
            </p>
          )}
          {/* Пункт – це підпис до прихованого поля вибору файлу. */}
          {onOpenFile && <label className="menu-item">
            <input type="file" accept=".ged,.zip" className="file-input" onChange={async e => {
              const input = e.currentTarget;
              const f = input.files?.[0];
              input.value = ''; // той самий файл можна відкрити ще раз
              if (!f) return;
              setOpen(false);
              onOpenFile(f);
            }} />
            <UploadIcon /><span>{t.openGedcom}</span>
          </label>}
          <button type="button" className="menu-item" disabled={!onExport}
            onClick={() => { setOpen(false); onExport?.(); }}>
            <DownloadIcon /><span>{t.exportGedcom}</span>
          </button>
          <button type="button" className="menu-item" disabled={!onExportWithPhotos}
            onClick={() => { setOpen(false); onExportWithPhotos?.(); }}>
            <PackageIcon /><span>{t.exportWithPhotos}</span>
          </button>
          <button type="button" className="menu-item" disabled={!onPrint}
            onClick={() => { setOpen(false); onPrint?.(); }}>
            <PrintIcon />
            {/* Позначка «У центрі» – така сама, як над карткою в дереві: видно, чиїх нащадків друкуємо. */}
            <span>{t.printDescendants}{printName && (
              <small className="menu-hint"><span className="menu-center">{t.inCenter}</span> {printName}</small>
            )}</span>
          </button>
          {onCases && (
            <button type="button" className="menu-item" onClick={() => { setOpen(false); onCases(); }}>
              <CasesIcon /><span>{t.cases}<small className="menu-hint">{t.casesHint}</small></span>
            </button>
          )}
          {onUsers && (
            <button type="button" className="menu-item" onClick={() => { setOpen(false); onUsers(); }}>
              <UsersIcon /><span>{t.users}<small className="menu-hint">{t.usersHint}</small></span>
            </button>
          )}
          {installWay && (
            <button type="button" className="menu-item" aria-expanded={installWay === 'ios' ? installHelp : undefined}
              onClick={() => {
                if (installWay === 'ios') return setInstallHelp(h => !h);
                setOpen(false);
                install();
              }}>
              <InstallIcon />
              <span>{t.installApp}<small className="menu-hint">{t.installAppHint}</small></span>
            </button>
          )}
          {installWay === 'ios' && installHelp && <p className="menu-install-help">{t.installIosHelp}</p>}
          {onLogout && (
            <button type="button" className="menu-item menu-logout" onClick={() => { setOpen(false); onLogout(); }}>
              <LogoutIcon /><span>{t.logout}</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function MenuIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 6.5h16M4 12h16M4 17.5h16" />
    </svg>
  );
}

function UploadIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M3 7.5V18a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V9.5a2 2 0 0 0-2-2h-7L10 5H5a2 2 0 0 0-2 2.5Z" />
      <path d="M12 16.5v-6M9.5 13 12 10.5 14.5 13" />
    </svg>
  );
}

function DownloadIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 4v11M7.5 10.5 12 15l4.5-4.5" />
      <path d="M4.5 16v2.5a1.5 1.5 0 0 0 1.5 1.5h12a1.5 1.5 0 0 0 1.5-1.5V16" />
    </svg>
  );
}

function PackageIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="3.5" y="5" width="17" height="14" rx="2" />
      <circle cx="9" cy="10" r="1.6" />
      <path d="m20.5 15.5-4.5-4.5-8 8" />
    </svg>
  );
}

function PrintIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M7 8.5V4h10v4.5" />
      <rect x="3.5" y="8.5" width="17" height="8" rx="2" />
      <path d="M7 14h10v6H7z" />
    </svg>
  );
}

function CasesIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M3.5 7.5v11a1.5 1.5 0 0 0 1.5 1.5h14a1.5 1.5 0 0 0 1.5-1.5V9A1.5 1.5 0 0 0 19 7.5h-7L10 5H5a1.5 1.5 0 0 0-1.5 1.5Z" />
      <path d="M8 12h8M8 15.5h5" />
    </svg>
  );
}

function UsersIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="9" cy="8.5" r="3.5" />
      <path d="M2.5 19.5a6.5 6.5 0 0 1 13 0M15.5 5.3a3.5 3.5 0 0 1 0 6.4M18 14.2a6.5 6.5 0 0 1 3.5 5.3" />
    </svg>
  );
}

function InstallIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="6.5" y="2.5" width="11" height="19" rx="2.5" />
      <path d="M12 7v7M9 11l3 3 3-3M10.5 18.5h3" />
    </svg>
  );
}

function LogoutIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M14 4.5H6.5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2H14" />
      <path d="M10.5 12H20M16.5 8.5 20 12l-3.5 3.5" />
    </svg>
  );
}
