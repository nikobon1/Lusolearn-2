import React from 'react';
import { RouteStep, nextStep, routeDone } from '../domain/todayRoute';
import { CheckCircleIcon } from './Icons';
import { tr } from '../lib/i18n';

const STEP_ICONS: Record<RouteStep['id'], string> = { reviews: '🔁', new: '✨', addWords: '➕', phrases: '💬', conjugation: '🔤', story: '📖' };

/** Steps that the «Заниматься» flow walks through (adding words isn't an exercise). */
export const flowSteps = (steps: RouteStep[]) => steps.filter(s => !s.skipped && s.id !== 'addWords');
export const flowNext = (steps: RouteStep[]) => nextStep(flowSteps(steps));

interface Props {
    steps: RouteStep[];
    /** The step that was just open — if it isn't finished, the learner stopped in the middle */
    lastStep: RouteStep['id'] | null;
    onNext: (step: RouteStep) => void;
    onFinish: () => void;
}

/** Between two steps of «Заниматься»: what's done, what's next — one tap to continue. */
const FlowGate: React.FC<Props> = ({ steps, lastStep, onNext, onFinish }) => {
    const all = flowSteps(steps);
    const next = flowNext(steps);
    const requiredDone = routeDone(all);
    const paused = !!next && next.id === lastStep;
    const doneCount = all.filter(s => s.done).length;

    return (
        <div className="flex flex-1 items-center justify-center overflow-y-auto p-4">
            <div className="w-full max-w-md rounded-3xl border border-slate-100 bg-white p-6 shadow-xl dark:border-slate-700 dark:bg-slate-800">
                <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-400">
                    {paused ? <span className="text-2xl">⏸</span> : <CheckCircleIcon className="h-7 w-7" />}
                </div>
                <h2 className="text-2xl font-bold text-slate-800 dark:text-white">
                    {!next ? tr('План на сегодня выполнен! 🎉', 'Today\'s plan is done! 🎉') : requiredDone ? tr('Главное на сегодня сделано! 🎉', 'The main part is done for today! 🎉') : paused ? tr('Пауза', 'Paused') : tr('Шаг готов', 'Step done')}
                </h2>
                <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{tr(`Пройдено шагов: ${doneCount} из ${all.length}`, `Steps done: ${doneCount} of ${all.length}`)}</p>

                <ol className="mt-4 space-y-1.5">
                    {all.map(s => (
                        <li key={s.id} className={`flex items-center gap-2 text-sm ${s.done ? 'text-slate-400 line-through' : s.id === next?.id ? 'font-bold text-slate-800 dark:text-white' : 'text-slate-500 dark:text-slate-400'}`}>
                            <span className={`flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full text-xs ${s.done ? 'bg-emerald-500 text-white no-underline' : 'bg-slate-100 dark:bg-slate-700'}`}>{s.done ? '✓' : STEP_ICONS[s.id]}</span>
                            <span className="min-w-0 flex-1">{s.title}{s.optional && !s.done ? tr(' · по желанию', ' · optional') : ''}</span>
                        </li>
                    ))}
                </ol>

                {next ? (
                    <>
                        <button onClick={() => onNext(next)} className="mt-6 flex w-full items-center gap-2 rounded-2xl bg-emerald-600 px-4 py-3 text-left font-bold text-white shadow-lg hover:bg-emerald-700">
                            <span className="min-w-0 flex-1 leading-tight">
                                <span className="block text-[11px] font-semibold uppercase tracking-wider text-emerald-100">{paused ? tr('Продолжить', 'Continue') : next.optional ? tr('По желанию', 'Optional') : tr('Дальше', 'Next')}</span>
                                <span className="block">{next.title}</span>
                                <span className="block text-xs font-medium text-emerald-100">{next.detail}</span>
                            </span>
                            {next.minutes > 0 && <span className="flex-shrink-0 whitespace-nowrap rounded-full bg-white/20 px-2.5 py-1 text-xs font-semibold">~{next.minutes} {tr('мин', 'min')}</span>}
                            <span className="flex-shrink-0 text-xl leading-none">→</span>
                        </button>
                        <button onClick={onFinish} className="mt-2 w-full rounded-2xl py-3 text-sm font-semibold text-slate-500 hover:bg-slate-50 dark:text-slate-400 dark:hover:bg-slate-700">
                            {requiredDone ? tr('Закончить на сегодня', 'Finish for today') : tr('Остановиться — продолжу позже', 'Stop — I\'ll continue later')}
                        </button>
                    </>
                ) : (
                    <button onClick={onFinish} className="mt-6 w-full rounded-2xl bg-emerald-600 py-3 font-bold text-white hover:bg-emerald-700">{tr('Готово', 'Done')}</button>
                )}
            </div>
        </div>
    );
};

export default FlowGate;
