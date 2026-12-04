import React, { useEffect, useState } from 'react';
import { UserProfile, ViewState } from '../types';
import {
    HomeIcon, PlusIcon, BookIcon, TrophyIcon,
    FireIcon, SunIcon, MoonIcon, XIcon, BrainIcon, SettingsIcon, TargetIcon, VolumeIcon, GridIcon, MicIcon
} from './Icons';
import { useInstallPrompt } from '../hooks/useInstallPrompt';
import { PRACTICE_MODES, ModeStatusBadge, modeStatus } from './practiceModes';
import type { RouteStep } from '../domain/todayRoute';
import { PlayIcon } from './Icons';
import LanguageSwitch from './LanguageSwitch';

import { tr } from '../lib/i18n';
import { useBackHandler } from '../lib/backStack';
interface LayoutProps {
    children: React.ReactNode;
    view: ViewState;
    setView: (view: ViewState) => void;
    user: UserProfile;
    theme: 'light' | 'dark';
    toggleTheme: () => void;
    onLogout: () => void;
    onOpenStudy: () => void;
    dueCount: number;
    onShowHelp: () => void;
    /** Today's route — marks practice modes as done / planned */
    routeSteps?: RouteStep[];
}

const Layout: React.FC<LayoutProps> = ({
    children, view, setView, user, theme, toggleTheme, onLogout, onOpenStudy, dueCount, onShowHelp, routeSteps
}) => {
    const [showMobileMenu, setShowMobileMenu] = useState(false);
    useBackHandler(showMobileMenu ? 'menu' : null, () => setShowMobileMenu(false));
    const { canPrompt, iosHint, install } = useInstallPrompt();
    const [showIosHint, setShowIosHint] = useState(false);
    const handleInstall = () => {
        setShowMobileMenu(false);
        if (canPrompt) void install();
        else setShowIosHint(true);
    };
    const installButton = (canPrompt || iosHint);
    // Typing on a phone: the keyboard takes half the screen — hide the bottom bar to keep the task visible
    const [typing, setTyping] = useState(false);
    useEffect(() => {
        const isField = (el: EventTarget | null) =>
            el instanceof HTMLElement && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !['checkbox', 'radio', 'range', 'button', 'submit'].includes((el as HTMLInputElement).type)));
        const onIn = (e: FocusEvent) => { if (isField(e.target)) setTyping(true); };
        const onOut = (e: FocusEvent) => { if (isField(e.target)) setTyping(false); };
        document.addEventListener('focusin', onIn);
        document.addEventListener('focusout', onOut);
        return () => { document.removeEventListener('focusin', onIn); document.removeEventListener('focusout', onOut); };
    }, []);
    // During a study session the card has its own Home button — the bottom bar only takes space
    const hideBottomBar = typing || view === ViewState.Study;

    const handleViewChange = (nextView: ViewState) => {
        setShowMobileMenu(false);
        setView(nextView);
    };

    const handleStudyOpen = () => {
        setShowMobileMenu(false);
        onOpenStudy();
    };

    const handleThemeToggle = () => {
        toggleTheme();
        setShowMobileMenu(false);
    };

    const handleLogout = () => {
        setShowMobileMenu(false);
        onLogout();
    };

    return (
        <div className="flex h-[100dvh] overflow-hidden bg-slate-50 font-sans text-slate-900 transition-colors dark:bg-slate-900 dark:text-white">
            <aside className="hidden w-64 flex-shrink-0 flex-col border-r border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800 md:flex">
                <div className="flex items-center gap-3 p-6">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-lg shadow-emerald-200 dark:shadow-emerald-900/30">
                        <BrainIcon className="h-6 w-6" />
                    </div>
                    <h1 className="serif text-xl font-bold tracking-tight text-slate-800 dark:text-white">LusoLearn</h1>
                </div>

                <nav className="mt-2 flex flex-1 flex-col px-4">
                    <p className="px-4 pb-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">{tr('Учёба', 'Study')}</p>
                    <div className="space-y-1">
                        <button onClick={() => setView(ViewState.Dashboard)} className={`flex w-full items-center gap-3 rounded-xl px-4 py-2.5 transition-all ${view === ViewState.Dashboard ? 'bg-emerald-50 font-bold text-emerald-700 dark:bg-emerald-900/20 dark:text-emerald-400' : 'text-slate-500 hover:bg-slate-50 dark:text-slate-400 dark:hover:bg-slate-700'}`}>
                            <HomeIcon className="h-5 w-5" /> {tr('Главная', 'Home')}</button>
                        <button onClick={handleStudyOpen} className={`flex w-full items-center gap-3 rounded-xl px-4 py-2.5 transition-all ${view === ViewState.Study ? 'bg-emerald-50 font-bold text-emerald-700 dark:bg-emerald-900/20 dark:text-emerald-400' : 'text-slate-500 hover:bg-slate-50 dark:text-slate-400 dark:hover:bg-slate-700'}`}>
                            <TrophyIcon className="h-5 w-5" /> {tr('Учить', 'Review')}{dueCount > 0 && <span className="ml-auto rounded-full bg-rose-500 px-1.5 text-[10px] text-white">{dueCount}</span>}
                        </button>
                        <button onClick={() => setView(ViewState.Frequency)} className={`flex w-full items-center gap-3 rounded-xl px-4 py-2.5 transition-all ${view === ViewState.Frequency ? 'bg-emerald-50 font-bold text-emerald-700 dark:bg-emerald-900/20 dark:text-emerald-400' : 'text-slate-500 hover:bg-slate-50 dark:text-slate-400 dark:hover:bg-slate-700'}`}>
                            <TargetIcon className="h-5 w-5" /> {tr('С нуля', 'From zero')}</button>
                        <button onClick={() => setView(ViewState.Create)} className={`flex w-full items-center gap-3 rounded-xl px-4 py-2.5 transition-all ${view === ViewState.Create ? 'bg-emerald-50 font-bold text-emerald-700 dark:bg-emerald-900/20 dark:text-emerald-400' : 'text-slate-500 hover:bg-slate-50 dark:text-slate-400 dark:hover:bg-slate-700'}`}>
                            <PlusIcon className="h-5 w-5" /> {tr('Создать', 'Create')}</button>
                    </div>

                    <p className="mt-5 px-4 pb-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">{tr('Практика', 'Practice')}</p>
                    <div className="space-y-1">
                        {PRACTICE_MODES.map(mode => {
                            const Icon = mode.icon;
                            return (
                                <button key={mode.id} onClick={() => setView(mode.view)} title={mode.subtitle} className={`flex w-full items-center gap-3 rounded-xl px-4 py-2.5 transition-all ${mode.views.includes(view) ? 'bg-emerald-50 font-bold text-emerald-700 dark:bg-emerald-900/20 dark:text-emerald-400' : 'text-slate-500 hover:bg-slate-50 dark:text-slate-400 dark:hover:bg-slate-700'}`}>
                                    <Icon className="h-5 w-5" /> {mode.label}
                                    <span className="ml-auto shrink-0"><ModeStatusBadge status={modeStatus(routeSteps, mode)} /></span>
                                </button>
                            );
                        })}
                        <button onClick={() => setView(ViewState.Lessons)} className={`flex w-full items-center gap-3 rounded-xl px-4 py-2.5 transition-all ${view === ViewState.Lessons ? 'bg-emerald-50 font-bold text-emerald-700 dark:bg-emerald-900/20 dark:text-emerald-400' : 'text-slate-500 hover:bg-slate-50 dark:text-slate-400 dark:hover:bg-slate-700'}`}>
                            <PlayIcon className="h-5 w-5" /> {tr('Видеоуроки', 'Video lessons')}</button>
                    </div>

                    <div className="mt-auto space-y-2 border-t border-slate-100 pt-4 dark:border-slate-700">
                        {installButton && (
                            <button onClick={handleInstall} className="flex w-full items-center gap-3 rounded-xl px-4 py-3 text-sm font-bold text-emerald-600 transition-all hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-900/20">
                                <span className="w-5 text-center">📲</span> {tr('Установить приложение', 'Install the app')}</button>
                        )}
                        <button onClick={onShowHelp} className="flex w-full items-center gap-3 rounded-xl px-4 py-3 text-sm font-medium text-slate-500 transition-all hover:bg-slate-50 dark:text-slate-400 dark:hover:bg-slate-700">
                            <span className="flex h-5 w-5 items-center justify-center rounded-full border-2 border-current text-[11px] font-bold">?</span> {tr('Как это работает', 'How it works')}</button>
                        <LanguageSwitch className="flex w-full items-center gap-3 rounded-xl px-4 py-3 text-sm font-medium text-slate-500 transition-all hover:bg-slate-50 disabled:opacity-50 dark:text-slate-400 dark:hover:bg-slate-700" />
                        <button onClick={toggleTheme} className="flex w-full items-center gap-3 rounded-xl px-4 py-3 text-sm font-medium text-slate-500 transition-all hover:bg-slate-50 dark:text-slate-400 dark:hover:bg-slate-700">
                            {theme === 'dark' ? <SunIcon className="h-5 w-5" /> : <MoonIcon className="h-5 w-5" />}
                            {theme === 'dark' ? tr('Светлая тема', 'Light theme') : tr('Тёмная тема', 'Dark theme')}
                        </button>
                        <button onClick={onLogout} className="flex w-full items-center gap-3 rounded-xl px-4 py-3 text-sm font-bold text-rose-500 transition-all hover:bg-rose-50 dark:hover:bg-rose-900/20">
                            {tr('Выйти', 'Sign out')}</button>
                    </div>
                </nav>

                <div className="p-6">
                    <div className="mb-2 flex items-end justify-between">
                        <div className="flex items-center gap-1 font-bold text-amber-500"><FireIcon className="h-5 w-5" /><span>{user.streak}</span></div>
                        <p className="text-xs font-bold uppercase text-slate-400">Lvl {user.level}</p>
                    </div>
                    <div className="overflow-hidden rounded-full border border-slate-200 bg-slate-50 p-1 dark:border-slate-600 dark:bg-slate-700">
                        <div className="h-1.5 rounded-full bg-emerald-500" style={{ width: `${Math.min(((user.xp % 500) / 500) * 100, 100)}%` }}></div>
                    </div>
                </div>
            </aside>

            <main className={`relative flex flex-1 flex-col overflow-hidden md:pb-0 ${hideBottomBar ? 'pb-0' : 'pb-24'}`}>
                {children}

                <nav className={`fixed inset-x-0 bottom-0 z-50 px-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] pt-2 md:hidden ${hideBottomBar ? 'hidden' : ''}`}>
                    <div className="mx-auto grid max-w-md grid-cols-4 items-end rounded-[28px] border border-slate-200 bg-white/95 px-2 py-2 shadow-[0_-10px_30px_rgba(15,23,42,0.12)] backdrop-blur dark:border-slate-700 dark:bg-slate-800/95">
                        <button onClick={() => handleViewChange(ViewState.Dashboard)} className={`flex flex-col items-center gap-1 rounded-2xl px-2 py-2 transition-colors ${view === ViewState.Dashboard ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400 dark:text-slate-500'}`}>
                            <HomeIcon className="h-5 w-5" />
                            <span className="text-[10px] font-bold uppercase tracking-wider">{tr('Главная', 'Home')}</span>
                        </button>

                        <button onClick={handleStudyOpen} className={`relative flex flex-col items-center gap-1 rounded-2xl px-2 py-2 transition-colors ${view === ViewState.Study ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400 dark:text-slate-500'}`}>
                            <span className="relative">
                                <TrophyIcon className="h-5 w-5" />
                                {dueCount > 0 && <span className="absolute -right-2 -top-2 min-w-[18px] rounded-full bg-rose-500 px-1 text-[10px] font-bold leading-[18px] text-white">{dueCount}</span>}
                            </span>
                            <span className="text-[10px] font-bold uppercase tracking-wider">{tr('Учить', 'Review')}</span>
                        </button>

                        <button onClick={() => handleViewChange(ViewState.Frequency)} className={`flex flex-col items-center gap-1 rounded-2xl px-2 py-2 transition-colors ${view === ViewState.Frequency ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400 dark:text-slate-500'}`}>
                            <TargetIcon className="h-5 w-5" />
                            <span className="text-[10px] font-bold uppercase tracking-wider">{tr('С нуля', 'From zero')}</span>
                        </button>

                        <button onClick={() => setShowMobileMenu(true)} className={`flex flex-col items-center gap-1 rounded-2xl px-2 py-2 transition-colors ${showMobileMenu || view === ViewState.Create || view === ViewState.Lessons || view === ViewState.Conjugation || view === ViewState.Phrases || view === ViewState.Dialogues || view === ViewState.StoryList || view === ViewState.Story ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400 dark:text-slate-500'}`}>
                            <SettingsIcon className="h-5 w-5" />
                            <span className="text-[10px] font-bold uppercase tracking-wider">{tr('Ещё', 'More')}</span>
                        </button>
                    </div>
                </nav>

                {showMobileMenu && (
                    <div className="fixed inset-0 z-[60] bg-slate-950/35 backdrop-blur-sm md:hidden" onClick={() => setShowMobileMenu(false)}>
                        <div className="absolute inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+6.5rem)] mx-auto max-w-md rounded-[28px] border border-slate-200 bg-white p-3 shadow-2xl dark:border-slate-700 dark:bg-slate-800" onClick={(e) => e.stopPropagation()}>
                            {installButton && (
                                <button onClick={handleInstall} className="mb-1 flex w-full items-center gap-3 rounded-2xl bg-emerald-50 px-4 py-3 text-left text-emerald-700 transition-colors dark:bg-emerald-900/30 dark:text-emerald-300">
                                    <span className="w-5 text-center">📲</span>
                                    <span className="font-bold">{tr('Установить приложение', 'Install the app')}</span>
                                </button>
                            )}
                            <button onClick={() => handleViewChange(ViewState.Create)} className="flex w-full items-center gap-3 rounded-2xl px-4 py-3 text-left text-slate-600 transition-colors hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-700">
                                <PlusIcon className="h-5 w-5" />
                                <span className="font-semibold">{tr('Создать', 'Create')}</span>
                                <span className="min-w-0 truncate text-xs text-slate-400">{tr('Свои слова из текста или фото', 'Your own words from text or a photo')}</span>
                            </button>
                            <div className="mx-4 my-1 border-t border-slate-100 dark:border-slate-700" />
                            {PRACTICE_MODES.map(mode => {
                                const Icon = mode.icon;
                                return (
                                    <button key={mode.id} onClick={() => handleViewChange(mode.view)} className="flex w-full items-center gap-3 rounded-2xl px-4 py-3 text-left text-slate-600 transition-colors hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-700">
                                        <Icon className="h-5 w-5" />
                                        <span className="font-semibold">{mode.label}</span>
                                        <span className="min-w-0 truncate text-xs text-slate-400">{mode.subtitle}</span>
                                        <span className="ml-auto shrink-0"><ModeStatusBadge status={modeStatus(routeSteps, mode)} /></span>
                                    </button>
                                );
                            })}
                            <button onClick={() => handleViewChange(ViewState.Lessons)} className="flex w-full items-center gap-3 rounded-2xl px-4 py-3 text-left text-slate-600 transition-colors hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-700">
                                <PlayIcon className="h-5 w-5" />
                                <span className="font-semibold">{tr('Видеоуроки', 'Video lessons')}</span>
                            </button>
                            <button onClick={() => { setShowMobileMenu(false); onShowHelp(); }} className="flex w-full items-center gap-3 rounded-2xl px-4 py-3 text-left text-slate-600 transition-colors hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-700">
                                <span className="flex h-5 w-5 items-center justify-center rounded-full border-2 border-current text-[11px] font-bold">?</span>
                                <span className="font-semibold">{tr('Как это работает', 'How it works')}</span>
                            </button>
                            <LanguageSwitch onDone={() => setShowMobileMenu(false)} className="flex w-full items-center gap-3 rounded-2xl px-4 py-3 text-left font-semibold text-slate-600 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:text-slate-300 dark:hover:bg-slate-700" />
                            <button onClick={handleThemeToggle} className="flex w-full items-center gap-3 rounded-2xl px-4 py-3 text-left text-slate-600 transition-colors hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-700">
                                {theme === 'dark' ? <SunIcon className="h-5 w-5" /> : <MoonIcon className="h-5 w-5" />}
                                <span className="font-semibold">{theme === 'dark' ? tr('Светлая тема', 'Light theme') : tr('Тёмная тема', 'Dark theme')}</span>
                            </button>
                            <button onClick={handleLogout} className="mt-1 flex w-full items-center gap-3 rounded-2xl px-4 py-3 text-left text-rose-500 transition-colors hover:bg-rose-50 dark:hover:bg-rose-900/20">
                                <XIcon className="h-5 w-5" />
                                <span className="font-semibold">{tr('Выйти', 'Sign out')}</span>
                            </button>
                        </div>
                    </div>
                )}
            </main>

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
        </div>
    );
};

export default Layout;
