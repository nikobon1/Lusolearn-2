import React, { useEffect, useRef, useState } from 'react';
import { Flashcard, MemoryAid } from '../types';
import { KeywordHook, SentenceCheck, checkOwnSentence, generateKeywordHook } from '../services/memoryAid';
import { describeAiError } from '../services/client';
import { playAudio } from '../services/geminiService';
import { LoaderIcon, VolumeIcon } from './Icons';
import { tr } from '../lib/i18n';

interface Props {
    card: Flashcard;
    misses: number;
    /** Whatever was made (or `skipped` when both steps were skipped) */
    onDone: (aid: MemoryAid) => void;
}

const Step: React.FC<{ n: number; title: string; children: React.ReactNode }> = ({ n, title, children }) => (
    <div className="space-y-3">
        <p className="text-[11px] font-bold uppercase tracking-widest text-violet-600 dark:text-violet-400">{tr(`Шаг ${n} из 2`, `Step ${n} of 2`)} · {title}</p>
        {children}
    </div>
);

const SkipLink: React.FC<{ onClick: () => void; label?: string }> = ({ onClick, label }) => (
    <button onClick={onClick} className="w-full py-2 text-sm font-semibold text-slate-400 hover:text-slate-600 dark:hover:text-slate-200">{label || tr('Пропустить', 'Skip')}</button>
);

/**
 * «Разбор» of a word that won't stick: instead of one more identical repetition —
 * 1) a sound-alike keyword with a vivid scene, 2) the learner's own sentence, corrected.
 * Every step can be skipped.
 */
const MemoryAidView: React.FC<Props> = ({ card, misses, onDone }) => {
    const [step, setStep] = useState<1 | 2>(1);
    const [hook, setHook] = useState<KeywordHook | null>(null);
    const [tried, setTried] = useState<string[]>([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [ownMode, setOwnMode] = useState(false);
    const [own, setOwn] = useState('');
    const [kept, setKept] = useState<KeywordHook | null>(null);

    const [sentence, setSentence] = useState('');
    const [checking, setChecking] = useState(false);
    const [check, setCheck] = useState<SentenceCheck | null>(null);
    const started = useRef(false);

    const term = card.originalTerm;

    const makeHook = async (avoid: string[]) => {
        setLoading(true);
        setError(null);
        try {
            const h = await generateKeywordHook(term, card.translation, avoid);
            setHook(h);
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
        void makeHook([]);
    }, []);

    const keepHook = (h: KeywordHook | null) => { setKept(h); setStep(2); };

    const runCheck = async () => {
        if (!sentence.trim() || checking) return;
        setChecking(true);
        setError(null);
        try {
            setCheck(await checkOwnSentence(term, card.translation, sentence.trim()));
        } catch (e) {
            setError(describeAiError(e, tr('Не получилось проверить фразу.', 'Couldn\'t check the sentence.')));
        } finally {
            setChecking(false);
        }
    };

    const finish = (withSentence: boolean) => {
        const s = withSentence && check && !check.missingWord ? { pt: check.corrected, ru: check.translation } : undefined;
        if (!kept && !s) return onDone({ skipped: true, at: Date.now() });
        onDone({ ...(kept ? { ...(kept.keyword ? { keyword: kept.keyword } : {}), scene: kept.scene } : {}), ...(s ? { sentence: s } : {}), at: Date.now() });
    };

    const btn = 'rounded-2xl py-3 text-sm font-bold transition-colors disabled:opacity-40';

    return (
        <div className="flex h-full flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-xl dark:border-slate-700 dark:bg-slate-800">
            <div className="flex-1 space-y-5 overflow-y-auto p-6">
                <div>
                    <div className="flex items-center justify-between gap-2">
                        <p className="text-[11px] font-bold uppercase tracking-widest text-violet-600 dark:text-violet-400">🧠 {tr('Разбор трудного слова', 'Hard word workshop')}</p>
                        <button onClick={() => onDone({ skipped: true, at: Date.now() })} className="text-xs font-semibold text-slate-400 hover:text-slate-600 dark:hover:text-slate-200">{tr('Пропустить разбор', 'Skip workshop')}</button>
                    </div>
                    <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                        {tr(`Это слово не вспомнилось уже ${misses} раз. Обычные повторения не помогают — зацепим его по-другому.`, `You've missed this word ${misses} times. More of the same won't help — let's hook it differently.`)}</p>
                </div>

                <div className="flex items-center justify-between gap-3 rounded-2xl bg-slate-50 p-4 dark:bg-slate-700/40">
                    <div className="min-w-0">
                        <p className="text-2xl font-bold text-slate-800 dark:text-white">{term}</p>
                        <p className="text-slate-500 dark:text-slate-300">{card.translation}</p>
                    </div>
                    <button onClick={() => void playAudio(term, 1, card.audioBase64)} title={tr('Послушать', 'Listen')}
                        className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full bg-white text-slate-600 shadow-sm hover:text-emerald-600 dark:bg-slate-700 dark:text-slate-200">
                        <VolumeIcon className="h-5 w-5" /></button>
                </div>

                {step === 1 && (
                    <Step n={1} title={tr('Созвучие', 'Sound-alike')}>
                        <p className="text-sm text-slate-500 dark:text-slate-400">{tr('Похожее по звучанию русское слово и смешная сценка, где оно встречается со значением. Представьте её ярко — на 5 секунд.', 'A similar-sounding word and a funny scene where it meets the meaning. Picture it vividly for 5 seconds.')}</p>
                        {ownMode ? (
                            <div className="space-y-2">
                                <textarea value={own} onChange={e => setOwn(e.target.value)} rows={3} autoFocus
                                    placeholder={tr('Своя ассоциация: на что похоже слово и какая картинка', 'Your own association: what it sounds like and the picture')}
                                    className="w-full rounded-2xl border-2 border-slate-200 bg-white px-4 py-3 text-base text-slate-800 outline-none focus:border-violet-500 dark:border-slate-600 dark:bg-slate-700 dark:text-white" />
                                <div className="grid grid-cols-2 gap-2">
                                    <button onClick={() => setOwnMode(false)} className={`${btn} bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300`}>{tr('Назад', 'Back')}</button>
                                    <button onClick={() => keepHook({ keyword: '', scene: own.trim() })} disabled={!own.trim()} className={`${btn} bg-violet-600 text-white hover:bg-violet-700`}>{tr('Сохранить →', 'Save →')}</button>
                                </div>
                            </div>
                        ) : (
                            <>
                                <div className="min-h-[96px] rounded-2xl border border-violet-100 bg-violet-50 p-4 dark:border-violet-900/50 dark:bg-violet-900/20">
                                    {loading ? (
                                        <p className="flex items-center gap-2 text-sm text-violet-700 dark:text-violet-300"><LoaderIcon className="h-4 w-4 animate-spin" /> {tr('Подбираю созвучие…', 'Finding a sound-alike…')}</p>
                                    ) : hook ? (
                                        <>
                                            <p className="text-lg font-bold text-violet-800 dark:text-violet-200">{term.replace(/^(o|a|os|as|um|uma)\s+/i, '')} ≈ {hook.keyword}</p>
                                            <p className="mt-1 text-slate-700 dark:text-slate-200">{hook.scene}</p>
                                        </>
                                    ) : error ? (
                                        <p className="text-sm text-rose-600 dark:text-rose-400">{error}</p>
                                    ) : null}
                                </div>
                                <div className="grid grid-cols-2 gap-2">
                                    <button onClick={() => void makeHook(tried)} disabled={loading} className={`${btn} bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-700 dark:text-slate-300`}>
                                        {hook ? tr('Другое созвучие', 'Another one') : tr('Ещё раз', 'Try again')}</button>
                                    <button onClick={() => setOwnMode(true)} disabled={loading} className={`${btn} bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-700 dark:text-slate-300`}>{tr('Придумать своё', 'My own')}</button>
                                </div>
                                <button onClick={() => keepHook(hook)} disabled={!hook || loading} className={`${btn} w-full bg-violet-600 text-white hover:bg-violet-700`}>{tr('Запомнил картинку →', 'Got the picture →')}</button>
                                <SkipLink onClick={() => keepHook(null)} />
                            </>
                        )}
                    </Step>
                )}

                {step === 2 && (
                    <Step n={2} title={tr('Своя фраза', 'Your own sentence')}>
                        {kept && (
                            <p className="rounded-xl bg-violet-50 px-3 py-2 text-sm text-violet-800 dark:bg-violet-900/20 dark:text-violet-200">
                                {kept.keyword && <b>≈ {kept.keyword} · </b>}{kept.scene}</p>
                        )}
                        <p className="text-sm text-slate-500 dark:text-slate-400">
                            {tr(`Напишите фразу с «${term}» про себя или свою жизнь — так слово запоминается гораздо лучше. Ошибки не страшны, я поправлю.`, `Write a sentence with “${term}” about yourself or your life — that makes it stick much better. Mistakes are fine, I'll fix them.`)}</p>
                        {!check || check.missingWord ? (
                            <>
                                <textarea value={sentence} onChange={e => { setSentence(e.target.value); if (check) setCheck(null); }} rows={2} lang="pt-PT" spellCheck={false}
                                    placeholder={tr('Фраза по-португальски', 'Sentence in Portuguese')}
                                    className="w-full rounded-2xl border-2 border-slate-200 bg-white px-4 py-3 text-lg text-slate-800 outline-none focus:border-violet-500 dark:border-slate-600 dark:bg-slate-700 dark:text-white" />
                                {check?.missingWord && <p className="text-sm text-amber-700 dark:text-amber-300">{tr(`В фразе нет слова «${term}» — добавьте его.`, `The sentence doesn't use “${term}” — add it.`)}</p>}
                                {error && <p className="text-sm text-rose-600 dark:text-rose-400">{error}</p>}
                                <button onClick={runCheck} disabled={!sentence.trim() || checking} className={`${btn} flex w-full items-center justify-center gap-2 bg-violet-600 text-white hover:bg-violet-700`}>
                                    {checking && <LoaderIcon className="h-4 w-4 animate-spin" />} {tr('Проверить', 'Check')}</button>
                                <SkipLink onClick={() => finish(false)} />
                            </>
                        ) : (
                            <>
                                <div className={`rounded-2xl border p-4 ${check.ok ? 'border-emerald-200 bg-emerald-50 dark:border-emerald-800 dark:bg-emerald-900/20' : 'border-amber-200 bg-amber-50 dark:border-amber-800 dark:bg-amber-900/20'}`}>
                                    <p className="font-bold text-slate-800 dark:text-white">{check.ok ? tr('✓ Отлично', '✓ Great') : tr('Чуть поправил:', 'A small fix:')}</p>
                                    <div className="mt-1 flex items-start gap-2">
                                        <p className="flex-1 font-serif text-lg text-slate-800 dark:text-slate-100">{check.corrected}</p>
                                        <button onClick={() => void playAudio(check.corrected)} title={tr('Послушать', 'Listen')} className="p-1 text-slate-400 hover:text-emerald-600"><VolumeIcon className="h-5 w-5" /></button>
                                    </div>
                                    {check.translation && <p className="text-sm text-slate-500 dark:text-slate-400">{check.translation}</p>}
                                    {check.comment && <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">💡 {check.comment}</p>}
                                </div>
                                <button onClick={() => finish(true)} className={`${btn} w-full bg-emerald-600 text-white hover:bg-emerald-700`}>{tr('Сохранить в карточку →', 'Save to the card →')}</button>
                                <button onClick={() => setCheck(null)} className="w-full py-2 text-sm font-semibold text-slate-400 hover:text-slate-600 dark:hover:text-slate-200">{tr('Написать другую фразу', 'Write another sentence')}</button>
                            </>
                        )}
                    </Step>
                )}
            </div>
        </div>
    );
};

export default MemoryAidView;
