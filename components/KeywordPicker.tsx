import React, { useEffect, useRef, useState } from 'react';
import { KeywordHook, generateKeywordHook } from '../services/memoryAid';
import { describeAiError } from '../services/client';
import { LoaderIcon } from './Icons';
import { tr } from '../lib/i18n';

interface Props {
    term: string;
    translation: string;
    /** The chosen hook, or null for «Пропустить» / «Отмена» */
    onKeep: (hook: KeywordHook | null) => void;
    keepLabel?: string;
    skipLabel?: string;
    /** Keywords already used for this word — the first suggestion avoids them */
    avoid?: string[];
    /** The hook already saved in the card: stays in the history to come back to */
    current?: KeywordHook;
}

const btn = 'rounded-2xl py-3 text-sm font-bold transition-colors disabled:opacity-40';

/** Sound-alike hook for a word: AI suggestion (another one on request) or the learner's own association */
const KeywordPicker: React.FC<Props> = ({ term, translation, onKeep, keepLabel, skipLabel, avoid = [], current }) => {
    // Every suggestion stays: the learner can go back to an earlier one
    const [history, setHistory] = useState<KeywordHook[]>(current ? [current] : []);
    const [pos, setPos] = useState(0);
    const hook: KeywordHook | null = history[pos] ?? null;
    const [tried, setTried] = useState<string[]>(avoid);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [ownMode, setOwnMode] = useState(false);
    const [own, setOwn] = useState('');
    const started = useRef(false);

    const makeHook = async (skip: string[]) => {
        setLoading(true);
        setError(null);
        try {
            const h = await generateKeywordHook(term, translation, skip);
            setHistory(prev => { setPos(prev.length); return [...prev, h]; });
            setTried(prev => [...prev, h.keyword]);
        } catch (e) {
            setError(describeAiError(e, tr('Не получилось придумать созвучие.', 'Couldn\'t come up with a sound-alike.')));
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        if (started.current) return;
        started.current = true;
        void makeHook(avoid);
    }, []);

    if (ownMode) {
        return (
            <div className="space-y-2">
                <textarea value={own} onChange={e => setOwn(e.target.value)} rows={3} autoFocus
                    placeholder={tr('Своя ассоциация: на что похоже слово и какая картинка', 'Your own association: what it sounds like and the picture')}
                    className="w-full rounded-2xl border-2 border-slate-200 bg-white px-4 py-3 text-base text-slate-800 outline-none focus:border-violet-500 dark:border-slate-600 dark:bg-slate-700 dark:text-white" />
                <div className="grid grid-cols-2 gap-2">
                    <button onClick={() => setOwnMode(false)} className={`${btn} bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300`}>{tr('Назад', 'Back')}</button>
                    <button onClick={() => onKeep({ keyword: '', scene: own.trim() })} disabled={!own.trim()} className={`${btn} bg-violet-600 text-white hover:bg-violet-700`}>{tr('Сохранить', 'Save')}</button>
                </div>
            </div>
        );
    }

    return (
        <div className="space-y-3">
            <div className="min-h-[96px] rounded-2xl border border-violet-100 bg-violet-50 p-4 dark:border-violet-900/50 dark:bg-violet-900/20">
                {loading ? (
                    <p className="flex items-center gap-2 text-sm text-violet-700 dark:text-violet-300"><LoaderIcon className="h-4 w-4 animate-spin" /> {tr('Подбираю созвучие…', 'Finding a sound-alike…')}</p>
                ) : hook ? (
                    <>
                        <p className="text-lg font-bold text-violet-800 dark:text-violet-200">{term.replace(/^(o|a|os|as|um|uma)\s+/i, '')}{hook.keyword && <> ≈ {hook.keyword}</>}</p>
                        <p className="mt-1 text-slate-700 dark:text-slate-200">{hook.scene}</p>
                        {current && pos === 0 && <p className="mt-1 text-xs font-semibold text-violet-500 dark:text-violet-400">{tr('сейчас в карточке', 'now in the card')}</p>}
                    </>
                ) : error ? (
                    <p className="text-sm text-rose-600 dark:text-rose-400">{error}</p>
                ) : null}
            </div>
            {history.length > 1 && !loading && (
                <div className="flex items-center justify-between text-sm font-semibold text-violet-700 dark:text-violet-300">
                    <button onClick={() => setPos(p => p - 1)} disabled={pos === 0} className="rounded-lg px-2 py-1 hover:bg-violet-50 disabled:opacity-30 dark:hover:bg-violet-900/30">‹ {tr('Предыдущее', 'Previous')}</button>
                    <span className="text-xs text-slate-400">{pos + 1} {tr('из', 'of')} {history.length}</span>
                    <button onClick={() => setPos(p => p + 1)} disabled={pos >= history.length - 1} className="rounded-lg px-2 py-1 hover:bg-violet-50 disabled:opacity-30 dark:hover:bg-violet-900/30">{tr('Следующее', 'Next')} ›</button>
                </div>
            )}
            <div className="grid grid-cols-2 gap-2">
                <button onClick={() => void makeHook(tried)} disabled={loading} className={`${btn} bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-700 dark:text-slate-300`}>
                    {hook ? tr('Другое созвучие', 'Another one') : tr('Ещё раз', 'Try again')}</button>
                <button onClick={() => setOwnMode(true)} disabled={loading} className={`${btn} bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-700 dark:text-slate-300`}>{tr('Придумать своё', 'My own')}</button>
            </div>
            <button onClick={() => onKeep(hook)} disabled={!hook || loading} className={`${btn} w-full bg-violet-600 text-white hover:bg-violet-700`}>{keepLabel || tr('Запомнил картинку →', 'Got the picture →')}</button>
            <button onClick={() => onKeep(null)} className="w-full py-2 text-sm font-semibold text-slate-400 hover:text-slate-600 dark:hover:text-slate-200">{skipLabel || tr('Пропустить', 'Skip')}</button>
        </div>
    );
};

export default KeywordPicker;
