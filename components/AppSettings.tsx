import React, { useState } from 'react';
import { useInstallPrompt } from '../hooks/useInstallPrompt';
import LanguageSwitch from './LanguageSwitch';
import { SunIcon, MoonIcon, XIcon } from './Icons';
import { tr } from '../lib/i18n';

interface Props {
    theme: 'light' | 'dark';
    toggleTheme: () => void;
    onShowHelp: () => void;
    onLogout: () => void;
}

const row = 'flex w-full items-center gap-3 border-b border-slate-100 px-4 py-3.5 text-left font-semibold text-slate-700 transition-colors last:border-b-0 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-700/50';

/** «Прогресс» → Настройки: install, help, language, theme, sign out (they used to live in the «Ещё» menu). */
const AppSettings: React.FC<Props> = ({ theme, toggleTheme, onShowHelp, onLogout }) => {
    const { canPrompt, iosHint, install } = useInstallPrompt();
    const [showIosHint, setShowIosHint] = useState(false);
    return (
        <section>
            <h3 className="mb-2 px-1 text-xs font-bold uppercase tracking-wider text-slate-400">{tr('Настройки', 'Settings')}</h3>
            <div className="overflow-hidden rounded-2xl border border-slate-100 bg-white shadow-sm dark:border-slate-700 dark:bg-slate-800">
                {(canPrompt || iosHint) && (
                    <button onClick={() => (canPrompt ? void install() : setShowIosHint(true))} className={`${row} text-emerald-700 dark:text-emerald-400`}>
                        <span className="w-5 text-center">📲</span> {tr('Установить приложение', 'Install the app')}
                    </button>
                )}
                <button onClick={onShowHelp} className={row}>
                    <span className="flex h-5 w-5 items-center justify-center rounded-full border-2 border-current text-[11px] font-bold">?</span> {tr('Как это работает', 'How it works')}
                </button>
                <LanguageSwitch className={row} />
                <button onClick={toggleTheme} className={row}>
                    {theme === 'dark' ? <SunIcon className="h-5 w-5" /> : <MoonIcon className="h-5 w-5" />}
                    {theme === 'dark' ? tr('Светлая тема', 'Light theme') : tr('Тёмная тема', 'Dark theme')}
                </button>
                <button onClick={onLogout} className={`${row} text-rose-500 dark:text-rose-400`}>
                    <XIcon className="h-5 w-5" /> {tr('Выйти', 'Sign out')}
                </button>
            </div>
            <p className="mt-2 px-1 text-xs text-slate-400">{tr('Настройки плана (новых слов в день, порядок, уровень) — значок ⚙ в плане на вкладке «Сегодня».', 'Plan settings (new words per day, order, level) — the ⚙ icon in the plan on the “Today” tab.')}</p>

            {showIosHint && (
                <div className="fixed inset-0 z-[70] flex items-end justify-center bg-slate-950/40 p-3 backdrop-blur-sm sm:items-center" onClick={() => setShowIosHint(false)}>
                    <div className="w-full max-w-sm rounded-3xl bg-white p-5 shadow-2xl dark:bg-slate-800" onClick={(e) => e.stopPropagation()}>
                        <h3 className="mb-3 text-lg font-bold text-slate-800 dark:text-white">{tr('Установить на iPhone', 'Install on iPhone')}</h3>
                        <ol className="mb-4 list-decimal space-y-2 pl-5 text-sm text-slate-600 dark:text-slate-300">
                            <li>{tr('Откройте сайт в', 'Open the site in')} <b>Safari</b>.</li>
                            <li>{tr('Нажмите кнопку', 'Tap the')} <b>{tr('«Поделиться»', '“Share”')}</b> {tr('(квадрат со стрелкой вверх).', 'button (a square with an arrow pointing up).')}</li>
                            <li>{tr('Выберите', 'Choose')} <b>{tr('«На экран „Домой“»', '“Add to Home Screen”')}</b> {tr('и нажмите «Добавить».', 'and tap “Add”.')}</li>
                        </ol>
                        <button onClick={() => setShowIosHint(false)} className="w-full rounded-xl bg-emerald-600 py-3 font-bold text-white">{tr('Понятно', 'Got it')}</button>
                    </div>
                </div>
            )}
        </section>
    );
};

export default AppSettings;
