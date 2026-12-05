import React, { useEffect, useState } from 'react';
import { UserProfile, ViewState } from '../types';
import { HomeIcon, BookIcon, PlayIcon, ChartIcon, FireIcon, BrainIcon } from './Icons';
import { TabId, TAB_ROOT, tabOf } from '../domain/tabs';

import { tr } from '../lib/i18n';
interface LayoutProps {
    children: React.ReactNode;
    view: ViewState;
    setView: (view: ViewState) => void;
    user: UserProfile;
    dueCount: number;
}

const TABS: { id: TabId; label: () => string; icon: React.FC<{ className?: string }> }[] = [
    { id: 'today', label: () => tr('Сегодня', 'Today'), icon: HomeIcon },
    { id: 'words', label: () => tr('Слова', 'Words'), icon: BookIcon },
    { id: 'practice', label: () => tr('Практика', 'Practice'), icon: PlayIcon },
    { id: 'progress', label: () => tr('Прогресс', 'Progress'), icon: ChartIcon },
];

const Layout: React.FC<LayoutProps> = ({ children, view, setView, user, dueCount }) => {
    // Typing on a phone: the keyboard takes half the screen — hide the bottom bar to keep the task visible
    const [typing, setTyping] = useState(false);
    useEffect(() => {
        const isField = (el: EventTarget | null) =>
            el instanceof HTMLElement && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !['checkbox', 'radio', 'range', 'button', 'submit'].includes((el as HTMLInputElement).type)));
        // Only when the on-screen keyboard is really open: a field can be focused without it (autofocus in a card)
        const vv = window.visualViewport;
        const keyboardOpen = () => !vv || window.innerHeight - vv.height > 150;
        const update = () => { const el = document.activeElement; setTyping(isField(el) && keyboardOpen()); };
        const onOut = () => setTimeout(update, 0);
        document.addEventListener('focusin', update);
        document.addEventListener('focusout', onOut);
        vv?.addEventListener('resize', update);
        return () => { document.removeEventListener('focusin', update); document.removeEventListener('focusout', onOut); vv?.removeEventListener('resize', update); };
    }, []);
    // The tabs stay visible everywhere (also in cards) — only an open keyboard hides them
    const hideBottomBar = typing;
    const activeTab = tabOf(view);

    return (
        <div className="flex h-[100dvh] overflow-hidden bg-slate-50 font-sans text-slate-900 transition-colors dark:bg-slate-900 dark:text-white">
            <aside className="hidden w-64 flex-shrink-0 flex-col border-r border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800 md:flex">
                <div className="flex items-center gap-3 p-6">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-lg shadow-emerald-200 dark:shadow-emerald-900/30">
                        <BrainIcon className="h-6 w-6" />
                    </div>
                    <h1 className="serif text-xl font-bold tracking-tight text-slate-800 dark:text-white">LusoLearn</h1>
                </div>

                <nav className="mt-2 flex flex-1 flex-col space-y-1 px-4">
                    {TABS.map(tab => {
                        const Icon = tab.icon;
                        return (
                            <button key={tab.id} onClick={() => setView(TAB_ROOT[tab.id])} className={`flex w-full items-center gap-3 rounded-xl px-4 py-2.5 transition-all ${activeTab === tab.id ? 'bg-emerald-50 font-bold text-emerald-700 dark:bg-emerald-900/20 dark:text-emerald-400' : 'text-slate-500 hover:bg-slate-50 dark:text-slate-400 dark:hover:bg-slate-700'}`}>
                                <Icon className="h-5 w-5" /> {tab.label()}
                                {tab.id === 'today' && dueCount > 0 && <span className="ml-auto rounded-full bg-rose-500 px-1.5 text-[10px] text-white">{dueCount}</span>}
                            </button>
                        );
                    })}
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
                        {TABS.map(tab => {
                            const Icon = tab.icon;
                            return (
                                <button key={tab.id} onClick={() => setView(TAB_ROOT[tab.id])} aria-current={activeTab === tab.id ? 'page' : undefined}
                                    className={`flex flex-col items-center gap-1 rounded-2xl px-1 py-2 transition-colors ${activeTab === tab.id ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400 dark:text-slate-500'}`}>
                                    <span className="relative">
                                        <Icon className="h-5 w-5" />
                                        {tab.id === 'today' && dueCount > 0 && <span className="absolute -right-2.5 -top-2 min-w-[18px] rounded-full bg-rose-500 px-1 text-center text-[10px] font-bold leading-[18px] text-white">{dueCount}</span>}
                                    </span>
                                    <span className="text-[11px] font-bold">{tab.label()}</span>
                                </button>
                            );
                        })}
                    </div>
                </nav>
            </main>

        </div>
    );
};

export default Layout;
