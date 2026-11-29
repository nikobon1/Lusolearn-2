import React, { useEffect, useState } from 'react';
import { UserProfile, ViewState } from '../types';
import {
    HomeIcon, PlusIcon, BookIcon, TrophyIcon,
    FireIcon, SunIcon, MoonIcon, XIcon, BrainIcon, SettingsIcon, TargetIcon, VolumeIcon, GridIcon, MicIcon
} from './Icons';
import { useInstallPrompt } from '../hooks/useInstallPrompt';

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
}

const Layout: React.FC<LayoutProps> = ({
    children, view, setView, user, theme, toggleTheme, onLogout, onOpenStudy, dueCount, onShowHelp
}) => {
    const [showMobileMenu, setShowMobileMenu] = useState(false);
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

                <nav className="mt-4 flex-1 space-y-2 px-4">
                    <button onClick={() => setView(ViewState.Dashboard)} className={`flex w-full items-center gap-3 rounded-xl px-4 py-3 transition-all ${view === ViewState.Dashboard ? 'bg-emerald-50 font-bold text-emerald-700 dark:bg-emerald-900/20 dark:text-emerald-400' : 'text-slate-500 hover:bg-slate-50 dark:text-slate-400 dark:hover:bg-slate-700'}`}>
                        <HomeIcon className="h-5 w-5" /> Главная
                    </button>
                    <button onClick={() => setView(ViewState.Frequency)} className={`flex w-full items-center gap-3 rounded-xl px-4 py-3 transition-all ${view === ViewState.Frequency ? 'bg-emerald-50 font-bold text-emerald-700 dark:bg-emerald-900/20 dark:text-emerald-400' : 'text-slate-500 hover:bg-slate-50 dark:text-slate-400 dark:hover:bg-slate-700'}`}>
                        <TargetIcon className="h-5 w-5" /> С нуля
                    </button>
                    <button onClick={() => setView(ViewState.Create)} className={`flex w-full items-center gap-3 rounded-xl px-4 py-3 transition-all ${view === ViewState.Create ? 'bg-emerald-50 font-bold text-emerald-700 dark:bg-emerald-900/20 dark:text-emerald-400' : 'text-slate-500 hover:bg-slate-50 dark:text-slate-400 dark:hover:bg-slate-700'}`}>
                        <PlusIcon className="h-5 w-5" /> Создать
                    </button>
                    <button onClick={handleStudyOpen} className={`flex w-full items-center gap-3 rounded-xl px-4 py-3 transition-all ${view === ViewState.Study ? 'bg-emerald-50 font-bold text-emerald-700 dark:bg-emerald-900/20 dark:text-emerald-400' : 'text-slate-500 hover:bg-slate-50 dark:text-slate-400 dark:hover:bg-slate-700'}`}>
                        <TrophyIcon className="h-5 w-5" /> Учить
                        {dueCount > 0 && <span className="ml-auto rounded-full bg-rose-500 px-1.5 text-[10px] text-white">{dueCount}</span>}
                    </button>
                    <button onClick={() => setView(ViewState.StoryList)} className={`flex w-full items-center gap-3 rounded-xl px-4 py-3 transition-all ${view === ViewState.StoryList || view === ViewState.Story ? 'bg-emerald-50 font-bold text-emerald-700 dark:bg-emerald-900/20 dark:text-emerald-400' : 'text-slate-500 hover:bg-slate-50 dark:text-slate-400 dark:hover:bg-slate-700'}`}>
                        <BookIcon className="h-5 w-5" /> Истории
                    </button>
                    <button onClick={() => setView(ViewState.Lessons)} className={`flex w-full items-center gap-3 rounded-xl px-4 py-3 transition-all ${view === ViewState.Lessons ? 'bg-emerald-50 font-bold text-emerald-700 dark:bg-emerald-900/20 dark:text-emerald-400' : 'text-slate-500 hover:bg-slate-50 dark:text-slate-400 dark:hover:bg-slate-700'}`}>
                        <VolumeIcon className="h-5 w-5" /> Видеоуроки
                    </button>
                    <button onClick={() => setView(ViewState.Conjugation)} className={`flex w-full items-center gap-3 rounded-xl px-4 py-3 transition-all ${view === ViewState.Conjugation ? 'bg-emerald-50 font-bold text-emerald-700 dark:bg-emerald-900/20 dark:text-emerald-400' : 'text-slate-500 hover:bg-slate-50 dark:text-slate-400 dark:hover:bg-slate-700'}`}>
                        <GridIcon className="h-5 w-5" /> Спряжения
                    </button>
                    <button onClick={() => setView(ViewState.Phrases)} className={`flex w-full items-center gap-3 rounded-xl px-4 py-3 transition-all ${view === ViewState.Phrases ? 'bg-emerald-50 font-bold text-emerald-700 dark:bg-emerald-900/20 dark:text-emerald-400' : 'text-slate-500 hover:bg-slate-50 dark:text-slate-400 dark:hover:bg-slate-700'}`}>
                        <BookIcon className="h-5 w-5" /> Фразы
                    </button>
                    <button onClick={() => setView(ViewState.Dialogues)} className={`flex w-full items-center gap-3 rounded-xl px-4 py-3 transition-all ${view === ViewState.Dialogues ? 'bg-emerald-50 font-bold text-emerald-700 dark:bg-emerald-900/20 dark:text-emerald-400' : 'text-slate-500 hover:bg-slate-50 dark:text-slate-400 dark:hover:bg-slate-700'}`}>
                        <MicIcon className="h-5 w-5" /> Диалоги
                    </button>

                    <div className="mt-auto space-y-2 border-t border-slate-100 pt-4 dark:border-slate-700">
                        {installButton && (
                            <button onClick={handleInstall} className="flex w-full items-center gap-3 rounded-xl px-4 py-3 text-sm font-bold text-emerald-600 transition-all hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-900/20">
                                <span className="w-5 text-center">📲</span> Установить приложение
                            </button>
                        )}
                        <button onClick={onShowHelp} className="flex w-full items-center gap-3 rounded-xl px-4 py-3 text-sm font-medium text-slate-500 transition-all hover:bg-slate-50 dark:text-slate-400 dark:hover:bg-slate-700">
                            <span className="flex h-5 w-5 items-center justify-center rounded-full border-2 border-current text-[11px] font-bold">?</span> Как это работает
                        </button>
                        <button onClick={toggleTheme} className="flex w-full items-center gap-3 rounded-xl px-4 py-3 text-sm font-medium text-slate-500 transition-all hover:bg-slate-50 dark:text-slate-400 dark:hover:bg-slate-700">
                            {theme === 'dark' ? <SunIcon className="h-5 w-5" /> : <MoonIcon className="h-5 w-5" />}
                            {theme === 'dark' ? 'Светлая тема' : 'Тёмная тема'}
                        </button>
                        <button onClick={onLogout} className="flex w-full items-center gap-3 rounded-xl px-4 py-3 text-sm font-bold text-rose-500 transition-all hover:bg-rose-50 dark:hover:bg-rose-900/20">
                            Выйти
                        </button>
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
                    <div className="mx-auto grid max-w-md grid-cols-5 items-end rounded-[28px] border border-slate-200 bg-white/95 px-2 py-2 shadow-[0_-10px_30px_rgba(15,23,42,0.12)] backdrop-blur dark:border-slate-700 dark:bg-slate-800/95">
                        <button onClick={() => handleViewChange(ViewState.Dashboard)} className={`flex flex-col items-center gap-1 rounded-2xl px-2 py-2 transition-colors ${view === ViewState.Dashboard ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400 dark:text-slate-500'}`}>
                            <HomeIcon className="h-5 w-5" />
                            <span className="text-[10px] font-bold uppercase tracking-wider">Главная</span>
                        </button>

                        <button onClick={handleStudyOpen} className={`relative flex flex-col items-center gap-1 rounded-2xl px-2 py-2 transition-colors ${view === ViewState.Study ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400 dark:text-slate-500'}`}>
                            <span className="relative">
                                <TrophyIcon className="h-5 w-5" />
                                {dueCount > 0 && <span className="absolute -right-2 -top-2 min-w-[18px] rounded-full bg-rose-500 px-1 text-[10px] font-bold leading-[18px] text-white">{dueCount}</span>}
                            </span>
                            <span className="text-[10px] font-bold uppercase tracking-wider">Учить</span>
                        </button>

                        <button onClick={() => handleViewChange(ViewState.Create)} className="flex flex-col items-center gap-1 rounded-2xl px-2 py-1 text-slate-500 transition-colors hover:text-emerald-600 dark:text-slate-400 dark:hover:text-emerald-400">
                            <span className={`flex h-12 w-12 items-center justify-center rounded-2xl text-white shadow-lg transition-transform active:scale-95 ${view === ViewState.Create ? 'bg-emerald-700' : 'bg-emerald-600'}`}>
                                <PlusIcon className="h-6 w-6" />
                            </span>
                            <span className="text-[10px] font-bold uppercase tracking-wider">Создать</span>
                        </button>

                        <button onClick={() => handleViewChange(ViewState.Frequency)} className={`flex flex-col items-center gap-1 rounded-2xl px-2 py-2 transition-colors ${view === ViewState.Frequency ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400 dark:text-slate-500'}`}>
                            <TargetIcon className="h-5 w-5" />
                            <span className="text-[10px] font-bold uppercase tracking-wider">С нуля</span>
                        </button>

                        <button onClick={() => setShowMobileMenu(true)} className={`flex flex-col items-center gap-1 rounded-2xl px-2 py-2 transition-colors ${showMobileMenu || view === ViewState.Lessons || view === ViewState.Conjugation || view === ViewState.Phrases || view === ViewState.Dialogues || view === ViewState.StoryList || view === ViewState.Story ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400 dark:text-slate-500'}`}>
                            <SettingsIcon className="h-5 w-5" />
                            <span className="text-[10px] font-bold uppercase tracking-wider">Ещё</span>
                        </button>
                    </div>
                </nav>

                {showMobileMenu && (
                    <div className="fixed inset-0 z-[60] bg-slate-950/35 backdrop-blur-sm md:hidden" onClick={() => setShowMobileMenu(false)}>
                        <div className="absolute inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+6.5rem)] mx-auto max-w-md rounded-[28px] border border-slate-200 bg-white p-3 shadow-2xl dark:border-slate-700 dark:bg-slate-800" onClick={(e) => e.stopPropagation()}>
                            {installButton && (
                                <button onClick={handleInstall} className="mb-1 flex w-full items-center gap-3 rounded-2xl bg-emerald-50 px-4 py-3 text-left text-emerald-700 transition-colors dark:bg-emerald-900/30 dark:text-emerald-300">
                                    <span className="w-5 text-center">📲</span>
                                    <span className="font-bold">Установить приложение</span>
                                </button>
                            )}
                            <button onClick={() => handleViewChange(ViewState.Dialogues)} className="flex w-full items-center gap-3 rounded-2xl px-4 py-3 text-left text-slate-600 transition-colors hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-700">
                                <MicIcon className="h-5 w-5" />
                                <span className="font-semibold">Диалоги</span>
                            </button>
                            <button onClick={() => handleViewChange(ViewState.Phrases)} className="flex w-full items-center gap-3 rounded-2xl px-4 py-3 text-left text-slate-600 transition-colors hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-700">
                                <BookIcon className="h-5 w-5" />
                                <span className="font-semibold">Фразы-шаблоны</span>
                            </button>
                            <button onClick={() => handleViewChange(ViewState.Conjugation)} className="flex w-full items-center gap-3 rounded-2xl px-4 py-3 text-left text-slate-600 transition-colors hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-700">
                                <GridIcon className="h-5 w-5" />
                                <span className="font-semibold">Спряжения</span>
                            </button>
                            <button onClick={() => handleViewChange(ViewState.Lessons)} className="flex w-full items-center gap-3 rounded-2xl px-4 py-3 text-left text-slate-600 transition-colors hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-700">
                                <VolumeIcon className="h-5 w-5" />
                                <span className="font-semibold">Видеоуроки</span>
                            </button>
                            <button onClick={() => handleViewChange(ViewState.StoryList)} className="flex w-full items-center gap-3 rounded-2xl px-4 py-3 text-left text-slate-600 transition-colors hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-700">
                                <BookIcon className="h-5 w-5" />
                                <span className="font-semibold">Истории</span>
                            </button>
                            <button onClick={() => { setShowMobileMenu(false); onShowHelp(); }} className="flex w-full items-center gap-3 rounded-2xl px-4 py-3 text-left text-slate-600 transition-colors hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-700">
                                <span className="flex h-5 w-5 items-center justify-center rounded-full border-2 border-current text-[11px] font-bold">?</span>
                                <span className="font-semibold">Как это работает</span>
                            </button>
                            <button onClick={handleThemeToggle} className="flex w-full items-center gap-3 rounded-2xl px-4 py-3 text-left text-slate-600 transition-colors hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-700">
                                {theme === 'dark' ? <SunIcon className="h-5 w-5" /> : <MoonIcon className="h-5 w-5" />}
                                <span className="font-semibold">{theme === 'dark' ? 'Светлая тема' : 'Тёмная тема'}</span>
                            </button>
                            <button onClick={handleLogout} className="mt-1 flex w-full items-center gap-3 rounded-2xl px-4 py-3 text-left text-rose-500 transition-colors hover:bg-rose-50 dark:hover:bg-rose-900/20">
                                <XIcon className="h-5 w-5" />
                                <span className="font-semibold">Выйти</span>
                            </button>
                        </div>
                    </div>
                )}
            </main>

            {showIosHint && (
                <div className="fixed inset-0 z-[70] flex items-end justify-center bg-slate-950/40 p-3 backdrop-blur-sm sm:items-center" onClick={() => setShowIosHint(false)}>
                    <div className="w-full max-w-sm rounded-3xl bg-white p-5 shadow-2xl dark:bg-slate-800" onClick={(e) => e.stopPropagation()}>
                        <h3 className="mb-3 text-lg font-bold text-slate-800 dark:text-white">Установить на iPhone</h3>
                        <ol className="mb-4 list-decimal space-y-2 pl-5 text-sm text-slate-600 dark:text-slate-300">
                            <li>Откройте сайт в <b>Safari</b>.</li>
                            <li>Нажмите кнопку <b>«Поделиться»</b> (квадрат со стрелкой вверх).</li>
                            <li>Выберите <b>«На экран „Домой“»</b> и нажмите «Добавить».</li>
                        </ol>
                        <button onClick={() => setShowIosHint(false)} className="w-full rounded-xl bg-emerald-600 py-3 font-bold text-white">Понятно</button>
                    </div>
                </div>
            )}
        </div>
    );
};

export default Layout;
