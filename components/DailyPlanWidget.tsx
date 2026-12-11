import React, { useState } from 'react';
import {
    BACKLOG_PAUSE_THRESHOLD, NEW_PER_DAY_OPTIONS, PlanSettings, PlanSummary, REVIEWS_PER_DAY_OPTIONS,
} from '../domain/dailyPlan';
import { CheckCircleIcon, SettingsIcon, TargetIcon } from './Icons';
import { RouteStep, nextStep, routeDone } from '../domain/todayRoute';
import { flowSteps } from './FlowGate';
import { CEFR_LEVELS, CefrLevel } from '../domain/reviewExercise';

import { tr } from '../lib/i18n';
import { PaceState, reducedNewPerDay } from '../domain/stats';
interface Props {
    summary: PlanSummary;
    settings: PlanSettings;
    onChangeSettings: (patch: Partial<PlanSettings>) => void;
    onStart: () => void;
    steps: RouteStep[];
    onStep: (step: RouteStep) => void;
    onStartFlow: () => void;
    onMorePhrases: () => void;
    /** Automatic pace guard: today's new words are cut */
    pace?: PaceState;
}

const Chips: React.FC<{ options: number[]; value: number; onChange: (n: number) => void }> = ({ options, value, onChange }) => (
    <div className="flex flex-wrap gap-1">
        {options.map(n => (
            <button key={n} onClick={() => onChange(n)} className={`h-8 min-w-[2.5rem] rounded-lg px-2 text-sm font-bold ${value === n ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-700 dark:text-slate-300'}`}>
                {n}
            </button>
        ))}
    </div>
);

const STEP_ICONS: Record<RouteStep['id'], string> = { reviews: '🔁', new: '✨', addWords: '➕', phrases: '💬', conjugation: '🔤', story: '📖' };

/**
 * «Занятие на сегодня»: today's route (reviews → new words → phrases → verbs) with one main button
 * that always leads to the next step.
 */
const DailyPlanWidget: React.FC<Props> = ({ summary, settings, onChangeSettings, onStart, steps, onStep, onStartFlow, onMorePhrases, pace }) => {
    const [showSettings, setShowSettings] = useState(false);
    const next = nextStep(steps);
    const done = routeDone(steps);
    const started = steps.some(s => s.done) || summary.reviewsDone + summary.newDone > 0;
    // Sum of every remaining step shown in the list (optional ones too), so it matches what the learner sees
    const counted = flowSteps(steps);
    const stepNo = next ? counted.findIndex(s => s.id === next.id) + 1 : 0;
    const minutesLeft = steps.filter(s => !s.done && !s.skipped).reduce((m, s) => m + s.minutes, 0);

    return (
        <div className="rounded-2xl border border-slate-100 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-800">
            <div className="mb-4 flex items-center justify-between">
                <h3 className="flex items-center gap-2 font-bold text-slate-800 dark:text-white">
                    <TargetIcon className="h-5 w-5 text-emerald-600 dark:text-emerald-400" /> {tr('Занятие на сегодня', 'Today\'s session')}</h3>
                <button onClick={() => setShowSettings(v => !v)} className={`flex h-8 w-8 items-center justify-center rounded-full ${showSettings ? 'bg-emerald-500 text-white' : 'bg-slate-100 text-slate-500 hover:bg-slate-200 dark:bg-slate-700 dark:text-slate-300'}`} title={tr('Настройки плана', 'Plan settings')}>
                    <SettingsIcon className="h-4 w-4" />
                </button>
            </div>

            {showSettings && (
                <div className="mb-4 space-y-3 rounded-xl bg-slate-50 p-3 dark:bg-slate-700/40">
                    <div>
                        <p className="mb-1 text-xs font-bold text-slate-500 dark:text-slate-400">{tr('Новых слов в день', 'New words per day')}</p>
                        <Chips options={NEW_PER_DAY_OPTIONS} value={settings.newPerDay} onChange={n => onChangeSettings({ newPerDay: n })} />
                    </div>
                    <div>
                        <p className="mb-1 text-xs font-bold text-slate-500 dark:text-slate-400">{tr('Порядок новых слов', 'Order of new words')}</p>
                        <div className="flex flex-wrap gap-1">
                            {([['frequency', tr('Сначала самые частотные', 'Most common first')], ['own', tr('Сначала мои слова', 'My own words first')]] as const).map(([id, label]) => (
                                <button key={id} onClick={() => onChangeSettings({ newOrder: id })} className={`h-8 rounded-lg px-3 text-sm font-bold ${(settings.newOrder ?? 'frequency') === id ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-700 dark:text-slate-300'}`}>
                                    {label}
                                </button>
                            ))}
                        </div>
                        <p className="mt-1 text-[11px] leading-snug text-slate-400">
                            {(settings.newOrder ?? 'frequency') === 'frequency'
                                ? tr('Новые слова идут по месту в частотном словаре: 1, 2, 3… Слова не из словаря — после них.', 'New words follow the frequency list: 1, 2, 3… Words outside it come after.')
                                : tr('Сначала слова, которые вы добавили сами (видео, «Создать», истории), потом остальные.', 'Words you added yourself (videos, Create, stories) come first, then the rest.')}</p>
                    </div>
                    <div>
                        <p className="mb-1 text-xs font-bold text-slate-500 dark:text-slate-400">{tr('Повторений в день (максимум)', 'Reviews per day (maximum)')}</p>
                        <Chips options={REVIEWS_PER_DAY_OPTIONS} value={settings.reviewsPerDay} onChange={n => onChangeSettings({ reviewsPerDay: n })} />
                    </div>
                    <div>
                        <p className="mb-1 text-xs font-bold text-slate-500 dark:text-slate-400">{tr('Мой уровень (для упражнений с пропуском)', 'My level (for fill-in-the-gap exercises)')}</p>
                        <div className="flex flex-wrap gap-1">
                            {CEFR_LEVELS.map(lvl => (
                                <button key={lvl} onClick={() => onChangeSettings({ level: lvl as CefrLevel })} className={`h-8 min-w-[2.5rem] rounded-lg px-2 text-sm font-bold ${settings.level === lvl ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-700 dark:text-slate-300'}`}>
                                    {lvl}
                                </button>
                            ))}
                        </div>
                    </div>
                    <p className="text-[11px] leading-snug text-slate-400">
                        {tr('Каждое новое слово даёт ещё 5–8 повторений в ближайшие недели. Для начала разумно 5–10 новых в день.', 'Each new word brings 5–8 more reviews over the next weeks. 5–10 new words a day is a sensible start.')}</p>
                </div>
            )}

            <ol className="space-y-1.5">
                {steps.map((step, i) => {
                    const isNext = !done && next?.id === step.id;
                    return (
                        <li key={step.id}>
                            <button
                                onClick={() => !step.skipped && onStep(step)}
                                disabled={step.skipped}
                                className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors ${isNext ? 'bg-emerald-50 ring-1 ring-emerald-200 dark:bg-emerald-900/20 dark:ring-emerald-800' : 'hover:bg-slate-50 dark:hover:bg-slate-700/40'} ${step.skipped ? 'opacity-50' : ''}`}
                            >
                                <span className={`flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full text-sm ${step.done ? 'bg-emerald-500 text-white' : 'bg-slate-100 dark:bg-slate-700'}`}>
                                    {step.done ? '✓' : STEP_ICONS[step.id] || i + 1}
                                </span>
                                <span className="min-w-0 flex-1">
                                    <span className={`block text-sm font-bold ${step.done ? 'text-slate-400 line-through' : 'text-slate-800 dark:text-white'}`}>{step.title}</span>
                                    <span className="block text-xs text-slate-500 dark:text-slate-400">{step.detail}</span>
                                </span>
                                {!step.done && !step.skipped && step.minutes > 0 && <span className="flex-shrink-0 text-xs text-slate-400">~{step.minutes} {tr('мин', 'min')}</span>}
                            </button>
                        </li>
                    );
                })}
            </ol>

            {pace?.reduced && reducedNewPerDay(settings.newPerDay) < settings.newPerDay && (
                <p className="mt-3 rounded-xl bg-sky-50 px-3 py-2 text-xs text-sky-800 dark:bg-sky-900/20 dark:text-sky-200">
                    📉 {tr(`Слова стали забываться чаще нормы${pace.share !== null ? ` (с первого раза ${Math.round(pace.share * 100)}%)` : ''}, поэтому сегодня новых слов меньше: ${reducedNewPerDay(settings.newPerDay)} вместо ${settings.newPerDay}. Темп вернётся сам, когда повторения устоятся.`, `Words are slipping more often than normal${pace.share !== null ? ` (${Math.round(pace.share * 100)}% on the first try)` : ''}, so there are fewer new words today: ${reducedNewPerDay(settings.newPerDay)} instead of ${settings.newPerDay}. The pace will come back on its own once reviews settle.`)}
                </p>
            )}
            {summary.newPaused && (
                <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-900/20 dark:text-amber-300">
                    {tr('Накопилось', 'There are')} {summary.totalDue} {tr('повторений — пока их больше', 'reviews piled up — while there are more than')} {BACKLOG_PAUSE_THRESHOLD}{tr(', новые слова на паузе. Разберём завал за несколько дней.', ', new words are paused. We\'ll clear the backlog over a few days.')}</p>
            )}

            {done ? (
                <div className="mt-4 space-y-2 rounded-xl bg-emerald-50 px-3 py-3 dark:bg-emerald-900/20">
                    <p className="flex items-center gap-2 text-sm font-bold text-emerald-700 dark:text-emerald-300">
                        <CheckCircleIcon className="h-5 w-5" /> {tr('На сегодня всё! 🎉', 'All done for today! 🎉')}</p>
                    <div className="flex flex-wrap gap-2">
                        {summary.backlogBeyondLimit > 0 && <button onClick={onStart} className="rounded-lg bg-white px-3 py-1 text-xs font-bold text-emerald-700 shadow-sm dark:bg-emerald-900/40 dark:text-emerald-300">{tr('Ещё порция повторений', 'Another batch of reviews')}</button>}
                        {next?.optional && <button onClick={() => onStep(next)} className="rounded-lg bg-white px-3 py-1 text-xs font-bold text-emerald-700 shadow-sm dark:bg-emerald-900/40 dark:text-emerald-300">{next.title}</button>}
                        <button onClick={onMorePhrases} className="rounded-lg bg-white px-3 py-1 text-xs font-bold text-emerald-700 shadow-sm dark:bg-emerald-900/40 dark:text-emerald-300">{tr('Ещё фразы', 'More phrases')}</button>
                    </div>
                </div>
            ) : (
                <button onClick={onStartFlow} className="mt-4 flex min-h-[4rem] w-full items-center gap-2 rounded-2xl bg-emerald-600 px-5 py-3 text-left font-bold text-white shadow-lg transition-colors hover:bg-emerald-700">
                    <span className="min-w-0 flex-1 leading-tight">
                        <span className="block text-[11px] font-semibold uppercase tracking-wider text-emerald-100">
                            {started ? tr('Продолжить', 'Continue') : tr('Начать', 'Start')}{stepNo > 0 ? tr(` · шаг ${stepNo} из ${counted.length}`, ` · step ${stepNo} of ${counted.length}`) : ''}
                        </span>
                        <span className="block text-xl">{tr('Заниматься', 'Study')}</span>
                        <span className="block truncate text-xs font-medium text-emerald-100">{next!.title}</span>
                    </span>
                    {minutesLeft > 0 && <span className="flex-shrink-0 whitespace-nowrap rounded-full bg-white/20 px-2.5 py-1 text-xs font-semibold">~{minutesLeft} {tr('мин', 'min')}</span>}
                    <span className="hidden flex-shrink-0 text-xl leading-none min-[400px]:inline">→</span>
                </button>
            )}
            {!done && <p className="mt-2 text-center text-[11px] text-slate-400">{tr('После каждого шага сразу откроется следующий. Можно и по отдельности — нажмите на шаг в списке.', 'After each step the next one opens right away. You can also tap any step in the list.')}</p>}
            {summary.backlogBeyondLimit > 0 && !done && (
                <p className="mt-2 text-center text-[11px] text-slate-400">{tr('Ещё', 'Another')} {summary.backlogBeyondLimit} {tr('повторений подождут следующих дней — так завал разойдётся равномерно', 'reviews will wait for the next days — so the backlog spreads out evenly')}</p>
            )}
        </div>
    );
};

export default DailyPlanWidget;
