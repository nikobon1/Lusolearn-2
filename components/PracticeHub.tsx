import React, { useState } from 'react';
import { ViewState } from '../types';
import type { RouteStep } from '../domain/todayRoute';
import { PRACTICE_MODES, ModeStatusBadge, modeStatus } from './practiceModes';
import { ShuffleIcon } from './Icons';
import { tr } from '../lib/i18n';

interface Props {
    routeSteps: RouteStep[];
    setView: (view: ViewState) => void;
    /** Free practice of any words — doesn't touch the review schedule */
    onFreePractice: () => void;
}

/** «Практика» tab: everything beyond today's plan. */
const PracticeHub: React.FC<Props> = ({ routeSteps, setView, onFreePractice }) => {
    const [openInfo, setOpenInfo] = useState<string | null>(null);
    const info = PRACTICE_MODES.find(m => m.id === openInfo);
    return (
        <div className="flex-1 overflow-y-auto p-4 md:p-8">
            <div className="mx-auto max-w-2xl space-y-4">
                <header>
                    <h1 className="serif text-3xl font-bold text-slate-800 dark:text-white">{tr('Практика', 'Practice')}</h1>
                    <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{tr('Занятия сверх плана — когда хочется ещё. Отмеченные «в плане» уже есть в «Сегодня».', 'Extra practice beyond the plan. Ones marked “in plan” are already in “Today”.')}</p>
                </header>
                <div className="grid grid-cols-2 gap-3">
                    {PRACTICE_MODES.map(mode => {
                        const Icon = mode.icon;
                        return (
                            <div key={mode.id} className={`relative rounded-2xl border ${mode.tone}`}>
                                <button onClick={() => setView(mode.view)} className="flex min-h-[8.5rem] w-full flex-col items-start gap-1.5 p-4 pr-9 text-left">
                                    <span className="flex items-center gap-1.5"><Icon className="h-6 w-6" /><ModeStatusBadge status={modeStatus(routeSteps, mode)} /></span>
                                    <span className="text-lg font-bold leading-tight">{mode.label}</span>
                                    <span className="text-xs leading-snug opacity-75">{mode.subtitle}</span>
                                </button>
                                <button onClick={() => setOpenInfo(v => (v === mode.id ? null : mode.id))} aria-label={tr(`Как работает: ${mode.label}`, `How it works: ${mode.label}`)} aria-expanded={openInfo === mode.id}
                                    className={`absolute right-1.5 top-1.5 flex h-8 w-8 items-center justify-center rounded-full text-sm font-bold opacity-60 hover:opacity-100 ${openInfo === mode.id ? 'bg-black/5 opacity-100 dark:bg-white/10' : ''}`}>?</button>
                            </div>
                        );
                    })}
                </div>
                {info && (
                    <p className="rounded-xl bg-white p-3 text-sm leading-relaxed text-slate-600 shadow-sm dark:bg-slate-800 dark:text-slate-300">
                        <b>{info.label}.</b> {info.details}
                    </p>
                )}
                <button onClick={onFreePractice} className="flex w-full items-center gap-3 rounded-2xl border border-slate-100 bg-white p-4 text-left shadow-sm hover:border-emerald-200 dark:border-slate-700 dark:bg-slate-800">
                    <span className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300"><ShuffleIcon className="h-5 w-5" /></span>
                    <span className="min-w-0 flex-1">
                        <span className="block font-bold text-slate-800 dark:text-white">{tr('Свободная тренировка', 'Free practice')}</span>
                        <span className="block text-sm text-slate-500 dark:text-slate-400">{tr('Любые слова по папкам — расписание повторений не меняется', 'Any words by folder — your review schedule doesn\'t change')}</span>
                    </span>
                </button>
            </div>
        </div>
    );
};

export default PracticeHub;
