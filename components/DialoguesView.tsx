import React, { useEffect, useRef, useState } from 'react';
import { DialogueTurn, SCENARIOS, Scenario } from '../domain/dialogues';
import { CefrLevel } from '../domain/reviewExercise';
import { dialogueTurn } from '../services/dialogue';
import { playAndWait, stopAudio } from '../services/audio';
import { describeAiError } from '../services/client';
import { useSpeechRecording } from '../hooks/useSpeechRecording';
import SpokenConfirm from './SpokenConfirm';
import { notifyError, notifySuccess } from '../lib/notifications';
import { sounds } from '../lib/sounds';
import VoiceMeter from './VoiceMeter';
import { CheckCircleIcon, LoaderIcon, MicIcon, VolumeIcon, XIcon } from './Icons';

import { tr } from '../lib/i18n';
interface Props {
    level: CefrLevel;
    /** Saves a corrected phrase as a flashcard */
    onAddPhrase: (pt: string, ru: string) => Promise<void>;
}

const Say: React.FC<{ text: string }> = ({ text }) => {
    const [busy, setBusy] = useState(false);
    return (
        <button
            onClick={async () => { if (busy) return; setBusy(true); try { await playAndWait(text); } catch { /* audio unavailable */ } finally { setBusy(false); } }}
            className="inline-flex flex-shrink-0 rounded-full p-1 text-slate-400 hover:text-violet-600" title={tr('Послушать', 'Listen')}
        >
            {busy ? <LoaderIcon className="h-4 w-4 animate-spin" /> : <VolumeIcon className="h-4 w-4" />}
        </button>
    );
};

/**
 * Role-play dialogues: the AI plays a café owner, pharmacist, clerk…; you reach the scene's goals
 * by speaking (or typing). Each line gets a gentle correction.
 */
type AddState = 'idle' | 'adding' | 'added';

/** «+ в карточки» in the final list */
const AddButton: React.FC<{ state: AddState; onClick: () => void }> = ({ state, onClick }) =>
    state === 'added' ? <span className="whitespace-nowrap text-xs font-bold text-emerald-600">{tr('✓ в карточках', '✓ in cards')}</span>
        : <button onClick={onClick} disabled={state === 'adding'} className="flex items-center gap-1 whitespace-nowrap rounded-lg bg-emerald-600 px-2 py-1 text-xs font-bold text-white disabled:opacity-70">
            {state === 'adding' ? <><LoaderIcon className="h-3 w-3 animate-spin" /> {tr('добавляю…', 'adding…')}</> : tr('+ в карточки', '+ to cards')}</button>;

/** Small «+ в карточки» under a line in the chat */
const AddLink: React.FC<{ state: AddState; onClick: () => void }> = ({ state, onClick }) =>
    state === 'added' ? <span className="px-2 text-xs font-bold text-emerald-600">{tr('✓ в карточках', '✓ in cards')}</span>
        : <button onClick={onClick} disabled={state === 'adding'} className="flex items-center gap-1 px-2 text-xs font-bold text-emerald-600 hover:underline disabled:opacity-70 dark:text-emerald-400">
            {state === 'adding' ? <><LoaderIcon className="h-3 w-3 animate-spin" /> {tr('добавляю…', 'adding…')}</> : tr('+ в карточки', '+ to cards')}</button>;

const DialoguesView: React.FC<Props> = ({ level, onAddPhrase }) => {
    const [scenario, setScenario] = useState<Scenario | null>(null);
    const [turns, setTurns] = useState<DialogueTurn[]>([]);
    const [goalsDone, setGoalsDone] = useState<number[]>([]);
    const [hint, setHint] = useState<{ pt: string; ru: string } | null>(null);
    const [showHint, setShowHint] = useState(false);
    const [showRu, setShowRu] = useState<Set<number>>(new Set());
    const [finished, setFinished] = useState(false);
    const [thinking, setThinking] = useState(false);
    const [text, setText] = useState('');
    const [autoVoice, setAutoVoice] = useState(true);
    // Phrases added to cards / being added now (keyed by the Portuguese text)
    const [added, setAdded] = useState<Set<string>>(new Set());
    const [adding, setAdding] = useState<Set<string>>(new Set());
    const speech = useSpeechRecording();
    const bottomRef = useRef<HTMLDivElement>(null);

    useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [turns, thinking, finished]);
    useEffect(() => () => stopAudio(), []);

    const start = (s: Scenario) => {
        setScenario(s);
        setTurns([{ who: 'ai', pt: s.opening.pt, ru: s.opening.ru }]);
        setGoalsDone([]);
        setHint(null);
        setShowHint(false);
        setShowRu(new Set());
        setFinished(false);
        setAdded(new Set());
        if (autoVoice) playAndWait(s.opening.pt).catch(() => undefined);
    };

    const send = async (line: string) => {
        if (!scenario || !line.trim() || thinking || finished) return;
        const mine: DialogueTurn = { who: 'me', pt: line.trim() };
        const history = turns;
        setTurns(prev => [...prev, mine]);
        setText('');
        setShowHint(false);
        setThinking(true);
        try {
            const r = await dialogueTurn(scenario, history, mine.pt, level, goalsDone);
            const newlyDone = r.goalsDone.filter(g => !goalsDone.includes(g));
            if (newlyDone.length) sounds.success(); else if (!r.check.ok) sounds.almost();
            setTurns(prev => [
                ...prev.slice(0, -1),
                { ...mine, check: r.check },
                { who: 'ai', pt: r.reply, ru: r.replyRu },
            ]);
            setGoalsDone(r.goalsDone);
            setHint(r.hint ? { pt: r.hint, ru: r.hintRu } : null);
            if (r.finished || r.goalsDone.length === scenario.goals.length) setFinished(true);
            if (autoVoice) playAndWait(r.reply).catch(() => undefined);
        } catch (e) {
            notifyError(describeAiError(e, tr('Собеседник не ответил. Попробуйте ещё раз.', 'No reply from your partner. Please try again.')));
            setTurns(prev => prev.slice(0, -1));
            setText(mine.pt);
        } finally {
            setThinking(false);
        }
    };

    // Voice answer → shown for confirmation first (recognition can mishear), then sent
    const [pending, setPending] = useState<string | null>(null);
    useEffect(() => {
        if (speech.result?.heard) setPending(speech.result.heard);
    }, [speech.result]);
    const retrySpoken = async () => {
        setPending(null);
        stopAudio();
        speech.reset();
        await speech.startRecording({ autoStopText: hint?.pt || ' ' });
    };

    const toggleMic = async () => {
        stopAudio();
        if (speech.isRecording) await speech.stopAndEvaluate(hint?.pt || '');
        else { speech.reset(); await speech.startRecording({ autoStopText: hint?.pt || ' ' }); }
    };

    // ---------- Scenario list ----------
    if (!scenario) {
        return (
            <div className="flex-1 overflow-y-auto p-4 md:p-8">
                <div className="mx-auto max-w-2xl space-y-5">
                    <header>
                        <h2 className="serif text-3xl font-bold text-slate-800 dark:text-white">{tr('Диалоги', 'Dialogues')}</h2>
                        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                            {tr('Разговор в бытовой ситуации: ИИ играет продавца, фармацевта, соседку… Отвечайте голосом или текстом — каждая ваша фраза получит мягкую поправку. В каждой сцене есть цели.', 'A conversation in an everyday situation: the AI plays a shop assistant, a pharmacist, a neighbour… Answer by voice or text — each line you say gets a gentle correction. Every scene has goals.')}</p>
                    </header>
                    <div className="grid gap-2 sm:grid-cols-2">
                        {SCENARIOS.map(s => (
                            <button key={s.id} onClick={() => start(s)} className="rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-sm transition-colors hover:border-violet-300 hover:bg-violet-50/40 dark:border-slate-700 dark:bg-slate-800 dark:hover:bg-violet-900/10">
                                <span className="text-2xl">{s.emoji}</span>
                                <span className="mt-1 block font-bold text-slate-800 dark:text-white">{s.title}</span>
                                <span className="block text-sm text-slate-500 dark:text-slate-400">{s.setting}</span>
                            </button>
                        ))}
                    </div>
                    <p className="text-xs text-slate-400">{tr('Уровень речи собеседника:', 'Your partner\'s speaking level:')} {level} {tr('(меняется в ⚙️ «Занятия на сегодня»).', '(change it in ⚙️ “Today\'s session”).')}</p>
                </div>
            </div>
        );
    }

    // ---------- Conversation ----------
    const corrections = turns.map((t, i) => ({ t, i })).filter(({ t }) => t.who === 'me' && t.check && !t.check.ok);
    // Every line the learner said, in its correct form (corrected ones first) — any can go to the cards
    const myPhrases = [...corrections, ...turns.map((t, i) => ({ t, i })).filter(({ t }) => t.who === 'me' && t.check?.ok)]
        .map(({ t }) => ({ pt: t.check!.corrected || t.pt, ru: t.check!.correctedRu || '', fixed: !t.check!.ok }))
        .filter((p, i, arr) => p.pt.trim() && arr.findIndex(q => q.pt === p.pt) === i);

    /** Card creation takes a while (details, picture): the button shows it, and the result is announced */
    const addPhrase = async (pt: string, ru: string) => {
        const key = pt.trim();
        if (!key || added.has(key) || adding.has(key)) return;
        setAdding(prev => new Set(prev).add(key));
        try {
            await onAddPhrase(key, ru.trim());
            setAdded(prev => new Set(prev).add(key));
            notifySuccess(tr(`«${key}» — в карточках (папка «Из диалогов»)`, `“${key}” added to cards (folder “From dialogues”)`));
        } catch (e) {
            notifyError(describeAiError(e, tr('Не удалось добавить фразу.', 'Couldn\'t add the phrase.')));
        } finally {
            setAdding(prev => { const n = new Set(prev); n.delete(key); return n; });
        }
    };
    return (
        <div className="flex h-full flex-col bg-slate-50 dark:bg-slate-900">
            {/* Header with goals */}
            <div className="border-b border-slate-200 bg-white px-4 py-3 dark:border-slate-700 dark:bg-slate-800">
                <div className="mx-auto flex max-w-2xl items-start gap-3">
                    <button onClick={() => { stopAudio(); setScenario(null); }} className="rounded-full p-1 text-slate-400 hover:text-slate-600" title={tr('К сценам', 'Back to scenes')}><XIcon className="h-5 w-5" /></button>
                    <div className="min-w-0 flex-1">
                        <p className="font-bold text-slate-800 dark:text-white">{scenario.emoji} {scenario.title}</p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">{scenario.setting}</p>
                        <ul className="mt-1.5 flex flex-wrap gap-1">
                            {scenario.goals.map((g, i) => (
                                <li key={i} className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${goalsDone.includes(i) ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300' : 'bg-slate-100 text-slate-500 dark:bg-slate-700 dark:text-slate-300'}`}>
                                    {goalsDone.includes(i) ? '✓ ' : ''}{g}
                                </li>
                            ))}
                        </ul>
                    </div>
                    <button onClick={() => setAutoVoice(v => !v)} className={`rounded-lg px-2 py-1 text-xs font-bold ${autoVoice ? 'bg-violet-100 text-violet-700 dark:bg-violet-900/40 dark:text-violet-300' : 'bg-slate-100 text-slate-400 dark:bg-slate-700'}`} title={tr('Озвучивать ответы собеседника', 'Read your partner\'s replies aloud')}>
                        🔊 {autoVoice ? tr('вкл', 'on') : tr('выкл', 'off')}
                    </button>
                </div>
            </div>

            {/* Messages */}
            <div className="flex-1 overflow-y-auto px-4 py-4">
                <div className="mx-auto max-w-2xl space-y-3">
                    {turns.map((t, i) => t.who === 'ai' ? (
                        <div key={i} className="flex max-w-[85%] flex-col items-start">
                            <div className="rounded-2xl rounded-tl-sm bg-white px-4 py-2.5 shadow-sm dark:bg-slate-800">
                                <p className="flex items-start gap-1 font-serif text-lg text-slate-800 dark:text-slate-100">{t.pt} <Say text={t.pt} /></p>
                                {showRu.has(i) && <p className="text-sm text-slate-500 dark:text-slate-400">{t.ru}</p>}
                            </div>
                            <div className="mt-0.5 flex items-center gap-1">
                                {!showRu.has(i) && t.ru && (
                                    <button onClick={() => setShowRu(prev => new Set(prev).add(i))} className="px-2 text-xs font-bold text-slate-400 hover:text-slate-600">{tr('перевод', 'translation')}</button>
                                )}
                                <AddLink state={added.has(t.pt.trim()) ? 'added' : adding.has(t.pt.trim()) ? 'adding' : 'idle'} onClick={() => void addPhrase(t.pt, t.ru || '')} />
                            </div>
                        </div>
                    ) : (
                        <div key={i} className="ml-auto flex max-w-[85%] flex-col items-end">
                            <div className="rounded-2xl rounded-tr-sm bg-violet-600 px-4 py-2.5 text-white shadow-sm">
                                <p className="font-serif text-lg">{t.pt}</p>
                            </div>
                            {t.check && (t.check.ok ? (
                                <div className="mt-0.5 flex items-center gap-1">
                                    <p className="px-2 text-xs font-bold text-emerald-600 dark:text-emerald-400">{tr('✓ хорошо', '✓ good')}</p>
                                    <AddLink state={added.has((t.check.corrected || t.pt).trim()) ? 'added' : adding.has((t.check.corrected || t.pt).trim()) ? 'adding' : 'idle'} onClick={() => void addPhrase(t.check!.corrected || t.pt, t.check!.correctedRu || '')} />
                                </div>
                            ) : (
                                <div className="mt-1 rounded-xl bg-amber-50 px-3 py-1.5 text-sm dark:bg-amber-900/20">
                                    <p className="flex items-center gap-1 font-serif text-slate-800 dark:text-slate-100">{tr('Лучше:', 'Better:')} <b>{t.check.corrected}</b> <Say text={t.check.corrected} /></p>
                                    {t.check.note && <p className="text-xs text-amber-800 dark:text-amber-300">{t.check.note}</p>}
                                    <AddLink state={added.has(t.check.corrected.trim()) ? 'added' : adding.has(t.check.corrected.trim()) ? 'adding' : 'idle'} onClick={() => void addPhrase(t.check!.corrected, t.check!.correctedRu || '')} />
                                </div>
                            ))}
                        </div>
                    ))}
                    {thinking && (
                        <div className="flex items-center gap-2 text-sm text-slate-400"><LoaderIcon className="h-4 w-4 animate-spin" /> {tr('собеседник отвечает…', 'your partner is replying…')}</div>
                    )}

                    {finished && (
                        <div className="space-y-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 dark:border-emerald-800 dark:bg-emerald-900/20">
                            <p className="flex items-center gap-2 font-bold text-emerald-800 dark:text-emerald-200"><CheckCircleIcon className="h-5 w-5" /> {tr('Сцена пройдена:', 'Scene complete:')} {goalsDone.length} {tr('из', 'of')} {scenario.goals.length} {tr('целей', 'goals')}</p>
                            {corrections.length === 0 && <p className="text-sm text-slate-600 dark:text-slate-300">{tr('Ни одной ошибки — отлично! 🎉', 'Not a single mistake — great! 🎉')}</p>}
                            {myPhrases.length > 0 && (
                                <div>
                                    <p className="mb-1 text-sm text-slate-600 dark:text-slate-300">{tr('Ваши фразы — добавьте в карточки те, что хотите запомнить:', 'Your phrases — add the ones you want to remember to your cards:')}</p>
                                    <ul className="space-y-1">
                                        {myPhrases.map(p => (
                                            <li key={p.pt} className="flex items-center gap-2 rounded-xl bg-white px-3 py-2 text-sm dark:bg-slate-800">
                                                <span className="flex-1 font-serif text-slate-800 dark:text-slate-100">
                                                    {p.pt}
                                                    {p.fixed && <span className="ml-1 rounded bg-amber-100 px-1 font-sans text-[10px] font-bold text-amber-700 dark:bg-amber-900/40 dark:text-amber-300">{tr('исправлено', 'corrected')}</span>}
                                                </span>
                                                <AddButton state={added.has(p.pt) ? 'added' : adding.has(p.pt) ? 'adding' : 'idle'} onClick={() => void addPhrase(p.pt, p.ru)} />
                                            </li>
                                        ))}
                                    </ul>
                                </div>
                            )}
                            <div className="flex gap-2">
                                <button onClick={() => start(scenario)} className="flex-1 rounded-xl bg-white py-2 text-sm font-bold text-slate-700 shadow-sm dark:bg-slate-800 dark:text-slate-200">{tr('Ещё раз', 'Again')}</button>
                                <button onClick={() => setScenario(null)} className="flex-1 rounded-xl bg-violet-600 py-2 text-sm font-bold text-white">{tr('Другая сцена', 'Another scene')}</button>
                            </div>
                        </div>
                    )}
                    <div ref={bottomRef} />
                </div>
            </div>

            {/* Input */}
            {!finished && (
                <div className="border-t border-slate-200 bg-white px-4 py-3 dark:border-slate-700 dark:bg-slate-800">
                    <div className="mx-auto max-w-2xl space-y-2">
                        {hint && (showHint ? (
                            <p className="flex items-center gap-1 rounded-xl bg-violet-50 px-3 py-1.5 text-sm text-violet-900 dark:bg-violet-900/20 dark:text-violet-200">
                                💡 <span className="font-serif">{hint.pt}</span> <Say text={hint.pt} /> <span className="text-xs text-violet-500">— {hint.ru}</span>
                            </p>
                        ) : (
                            <button onClick={() => setShowHint(true)} className="text-xs font-bold text-violet-600 hover:underline dark:text-violet-300">{tr('💡 Подсказка: что можно сказать', '💡 Hint: what you could say')}</button>
                        ))}
                        {(speech.isRecording || speech.isProcessing) && <VoiceMeter level={speech.level} voiceDetected={speech.voiceDetected} processing={speech.isProcessing} autoStop />}
                        {speech.error && <p className="text-sm text-rose-600">{speech.error}</p>}
                        {pending ? (
                            <SpokenConfirm heard={pending} confirmLabel={tr('Отправить', 'Send')} onConfirm={t => { setPending(null); void send(t); }} onRetry={() => void retrySpoken()} />
                        ) : (
                        <div className="flex gap-2">
                            <input
                                value={text}
                                onChange={e => setText(e.target.value)}
                                onKeyDown={e => { if (e.key === 'Enter') send(text); }}
                                placeholder={tr('Ответьте по-португальски…', 'Reply in Portuguese…')}
                                lang="pt-PT" autoComplete="off" autoCorrect="off" spellCheck={false}
                                disabled={thinking}
                                className="min-w-0 flex-1 rounded-2xl border-2 border-slate-200 bg-white px-4 py-3 text-slate-800 outline-none focus:border-violet-500 dark:border-slate-600 dark:bg-slate-700 dark:text-white"
                            />
                            {text.trim() ? (
                                <button onClick={() => send(text)} disabled={thinking} className="rounded-2xl bg-violet-600 px-4 font-bold text-white disabled:opacity-50">→</button>
                            ) : (
                                <button onClick={toggleMic} disabled={thinking || speech.isProcessing} title={speech.isRecording ? tr('Остановить запись', 'Stop recording') : tr('Ответить голосом', 'Answer by voice')}
                                    className={`flex h-[52px] w-[52px] items-center justify-center rounded-2xl text-white ${speech.isRecording ? 'animate-pulse bg-rose-500' : 'bg-violet-600 hover:bg-violet-700'} disabled:opacity-50`}>
                                    {speech.isProcessing ? <LoaderIcon className="h-5 w-5 animate-spin" /> : speech.isRecording ? <span className="h-4 w-4 rounded-sm bg-white" /> : <MicIcon className="h-5 w-5" />}
                                </button>
                            )}
                        </div>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
};

export default DialoguesView;
