import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Difficulty, Flashcard } from '../types';
import {
    PhraseDrillItem, PhraseStats, PhraseTemplate, PhraseVerdict as Verdict, SITUATIONS, Situation, SituationInfo, TEMPLATES, buildPhraseDrill, checkSentenceDetailed, fillerKnown, phraseHint, slotFiller, templatesBySituation, withIntros,
} from '../domain/phraseTemplates';
import { loadAudio, playAudio } from '../services/geminiService';
import { SlotWord, explainSlotWords, generatePhraseTemplates } from '../services/phrases';
import { buildFlashcard } from '../services/cardFactory';
import { normalizeTerm } from '../shared/wordKeys';
import { templateScene } from '../shared/imageStyle';
import { describeAiError } from '../services/client';
import { notifyError, notifySuccess } from '../lib/notifications';
import { CheckCircleIcon, LoaderIcon, MicIcon, PlusIcon, SparklesIcon, VolumeIcon, XIcon } from './Icons';
import PronunciationModal from './PronunciationModal';
import VoiceMeter from './VoiceMeter';
import { useSpeechRecording } from '../hooks/useSpeechRecording';
import SpokenConfirm from './SpokenConfirm';
import type { PracticeLog } from '../hooks/usePracticeLog';
import { useCustomPhrases } from '../hooks/useCustomPhrases';
import type { CefrLevel } from '../domain/reviewExercise';

import { tr } from '../lib/i18n';
interface Props {
    cards: Flashcard[];
    userId?: string;
    onCardsCreated: (cards: Flashcard[]) => Promise<void>;
    ensureFolder: (name: string) => Promise<string>;
    practice: PracticeLog;
    /** Started from «Занятие на сегодня»: a short drill in this situation, then back to the route */
    quickStart?: { situation: Situation; count: number } | null;
    onQuickDone?: () => void;
    level?: CefrLevel;
}

/** AI-made templates waiting for the learner to keep or drop them. */
interface Draft {
    /** New own situation (with its name) or more templates for an existing one */
    mode: 'new' | 'more';
    situation: SituationInfo & { request: string };
    templates: Omit<PhraseTemplate, 'id' | 'situation'>[];
    keep: Set<number>;
}

const EXAMPLE_REQUESTS = [tr('Снимаю квартиру: разговор с хозяином', 'Renting a flat: talking to the landlord'), tr('Ветеринар: записать собаку', 'Vet: booking an appointment for my dog'), tr('Парикмахерская', 'Hairdresser'), tr('Автосервис: машина не заводится', 'Car repair: the car won\'t start'), tr('Школа ребёнка: разговор с учителем', 'My child\'s school: talking to the teacher')];

const FOLDER = tr('Фразы-шаблоны', 'Phrase templates');
const TAG = 'шаблон';
const COUNTS = [10, 20];
const REQUEUE_GAP = 3;


const SayButton: React.FC<{ text: string }> = ({ text }) => {
    const [busy, setBusy] = useState(false);
    return (
        <button
            onClick={async (e) => {
                e.stopPropagation();
                if (busy) return;
                setBusy(true);
                try { await loadAudio(text); await playAudio(text, 0.9); } catch { /* audio unavailable */ } finally { setBusy(false); }
            }}
            className="flex-shrink-0 rounded-full p-1.5 text-slate-400 hover:bg-slate-100 hover:text-emerald-600 dark:hover:bg-slate-700"
            title={tr('Послушать', 'Listen')}
        >
            {busy ? <LoaderIcon className="h-4 w-4 animate-spin" /> : <VolumeIcon className="h-4 w-4" />}
        </button>
    );
};

const TemplateCard: React.FC<{ t: PhraseTemplate; inCards: boolean; open: boolean; onToggle: () => void; onRemove?: () => void }> = ({ t, inCards, open, onToggle, onRemove }) => {
    // Pronunciation practice: index of the example to start from (null = closed)
    const [sayFrom, setSayFrom] = useState<number | null>(null);
    return (
    <li className="rounded-2xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800">
        <button onClick={onToggle} className="flex w-full items-start justify-between gap-3 p-4 text-left">
            <span>
                <span className="block font-serif text-lg font-bold text-slate-800 dark:text-white">{t.pt}</span>
                <span className="block text-sm text-slate-500 dark:text-slate-400">{t.ru}</span>
            </span>
            {inCards && <span className="flex-shrink-0 rounded-md bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold uppercase text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300">{tr('в карточках', 'in cards')}</span>}
        </button>
        {open && (
            <div className="space-y-2 border-t border-slate-100 px-4 pb-4 pt-3 dark:border-slate-700">
                <p className="text-sm text-amber-800 dark:text-amber-300">💡 {t.note}</p>
                <ul className="space-y-1">
                    {t.examples.map((ex, i) => (
                        <li key={i} className="flex items-center gap-1 rounded-xl bg-slate-50 py-2 pl-3 pr-1 dark:bg-slate-700/40">
                            <span className="flex-1">
                                <span className="block font-serif text-slate-800 dark:text-slate-100">{ex.pt}</span>
                                <span className="block text-xs text-slate-500 dark:text-slate-400">{ex.ru}</span>
                            </span>
                            <SayButton text={ex.pt} />
                            <button
                                onClick={(e) => { e.stopPropagation(); setSayFrom(i); }}
                                className="flex-shrink-0 rounded-full p-1.5 text-slate-400 hover:bg-slate-100 hover:text-violet-600 dark:hover:bg-slate-700"
                                title={tr('Потренировать произношение', 'Practise pronunciation')}
                            >
                                <MicIcon className="h-4 w-4" />
                            </button>
                        </li>
                    ))}
                </ul>
                <div className="flex flex-wrap items-center justify-between gap-2">
                    {t.examples.length > 0 && (
                        <button onClick={() => setSayFrom(0)} className="flex items-center gap-1.5 rounded-xl bg-violet-50 px-3 py-2 text-sm font-bold text-violet-700 hover:bg-violet-100 dark:bg-violet-900/30 dark:text-violet-300 dark:hover:bg-violet-900/50">
                            <MicIcon className="h-4 w-4" /> {tr('Произнести все фразы', 'Say all phrases')}</button>
                    )}
                    {onRemove && (
                        <button onClick={onRemove} className="text-xs font-bold text-slate-400 hover:text-rose-500">{tr('Удалить этот шаблон', 'Delete this template')}</button>
                    )}
                </div>
            </div>
        )}
        {sayFrom !== null && (
            <PronunciationModal
                items={t.examples.map(ex => ({ text: ex.pt, sub: ex.ru }))}
                start={sayFrom}
                onClose={() => setSayFrom(null)}
            />
        )}
    </li>
    );
};

/** The new word(s) in place of «…», each with «+ В карточки» unless it's already among the learner's words */
const SlotWords: React.FC<{ example: { pt: string; ru: string }; filler: string; known: Set<string>; onAdd: (w: SlotWord) => Promise<void> }> = ({ example, filler, known, onAdd }) => {
    const [words, setWords] = useState<SlotWord[] | null>(null);
    const [failed, setFailed] = useState(false);
    const [busy, setBusy] = useState<string | null>(null);
    const [added, setAdded] = useState<Set<string>>(new Set());
    useEffect(() => {
        let alive = true;
        setWords(null); setFailed(false);
        explainSlotWords(example.pt, example.ru, filler).then(w => { if (alive) setWords(w); }).catch(() => { if (alive) setFailed(true); });
        return () => { alive = false; };
    }, [example.pt, example.ru, filler]);
    if (failed || (words && words.length === 0)) return null;
    return (
        <div className="space-y-1.5 rounded-xl border border-sky-100 bg-sky-50 px-3 py-2 dark:border-sky-900/50 dark:bg-sky-900/20">
            <p className="text-[11px] font-bold uppercase tracking-wider text-sky-700 dark:text-sky-300">{tr('Слово в этой фразе', 'Word in this phrase')}</p>
            {!words ? <LoaderIcon className="h-4 w-4 animate-spin text-sky-600" /> : words.map(w => {
                const has = known.has(normalizeTerm(w.term)) || added.has(w.term);
                return (
                    <div key={w.term} className="flex items-center justify-between gap-2">
                        <span className="text-slate-700 dark:text-slate-200"><b className="font-serif text-base">{w.term}</b> — {w.translation}</span>
                        {has ? <span className="flex-shrink-0 text-xs font-bold text-emerald-600 dark:text-emerald-400">✓ {tr('в карточках', 'in cards')}</span> : (
                            <button disabled={!!busy} onClick={async () => {
                                setBusy(w.term);
                                try { await onAdd(w); setAdded(prev => new Set(prev).add(w.term)); } finally { setBusy(null); }
                            }} className="flex flex-shrink-0 items-center gap-1 rounded-lg bg-sky-600 px-2.5 py-1 text-xs font-bold text-white hover:bg-sky-700 disabled:opacity-60">
                                {busy === w.term ? <LoaderIcon className="h-3.5 w-3.5 animate-spin" /> : <PlusIcon className="h-3.5 w-3.5" />} {tr('В карточки', 'To cards')}
                            </button>
                        )}
                    </div>
                );
            })}
        </div>
    );
};

const PhrasesView: React.FC<Props> = ({ cards, userId, onCardsCreated, ensureFolder, practice, quickStart, onQuickDone, level }) => {
    const custom = useCustomPhrases(userId);
    const allTemplates = useMemo(() => [...TEMPLATES, ...custom.templates], [custom.templates]);
    const allSituations: SituationInfo[] = useMemo(() => [...SITUATIONS, ...custom.situations], [custom.situations]);
    const customIds = useMemo(() => new Set(custom.templates.map(t => t.id)), [custom.templates]);
    const situationLabel = (id: Situation) => allSituations.find(s => s.id === id)?.label || tr('Свои фразы', 'My phrases');

    // Generation: own situation or more templates
    const [askOpen, setAskOpen] = useState(false);
    const [request, setRequest] = useState('');
    const [generating, setGenerating] = useState(false);
    const [draft, setDraft] = useState<Draft | null>(null);
    const [phase, setPhase] = useState<'browse' | 'drill' | 'summary'>('browse');
    const [situations, setSituations] = useState<Set<Situation>>(new Set(['cafe']));
    const [openId, setOpenId] = useState<string | null>(null);
    const [count, setCount] = useState(10);
    const [adding, setAdding] = useState(false);

    const [queue, setQueue] = useState<(PhraseDrillItem & { retry?: boolean })[]>([]);
    const [index, setIndex] = useState(0);
    const [value, setValue] = useState('');
    const [checked, setChecked] = useState<{ verdict: Verdict; given: string; overridden?: boolean; bySlot?: boolean } | null>(null);
    const [results, setResults] = useState<{ item: PhraseDrillItem; verdict: Verdict }[]>([]);
    const [showHint, setShowHint] = useState(false);
    const inputRef = useRef<HTMLInputElement>(null);
    const checkedAt = useRef(0);

    const cardTerms = useMemo(() => new Set(cards.map(c => c.originalTerm.trim())), [cards]);
    // The learner's words (no article): sentences whose slot word is known come first, the rest get a first meeting
    const knownKeys = useMemo(() => new Set(cards.map(c => normalizeTerm(c.originalTerm))), [cards]);

    /** «+ В карточки» for a word met in a phrase: a regular word card with this sentence as an example */
    const addSlotWord = async (w: SlotWord, example: { pt: string; ru: string }) => {
        try {
            const folderId = await ensureFolder(tr('Слова из фраз', 'Words from phrases'));
            const card = await buildFlashcard(w.term, w.translation, { folderIds: [folderId], tags: [tr('из фраз', 'from phrases')], allowFallback: true, extraExample: { level: 'A1', sentence: example.pt, translation: example.ru } });
            await onCardsCreated([card]);
            notifySuccess(tr(`«${w.term}» добавлено в карточки`, `“${w.term}” added to cards`));
        } catch (error) {
            notifyError(describeAiError(error, tr('Не удалось добавить слово в карточки.', 'Couldn\'t add the word to cards.')));
            throw error;
        }
    };
    const visible = allTemplates.filter(t => situations.has(t.situation));
    const toAdd = visible.filter(t => !cardTerms.has(t.pt));

    const toggleSituation = (s: Situation) => setSituations(prev => {
        const next = new Set(prev);
        if (next.has(s) && next.size > 1) next.delete(s); else next.add(s);
        return next;
    });

    /** Templates become regular flashcards (examples are the hand-written sentences — no AI). */
    const addToCards = async () => {
        if (toAdd.length === 0 || adding) return;
        setAdding(true);
        try {
            const folderId = await ensureFolder(FOLDER);
            const now = Date.now();
            const newCards: Flashcard[] = toAdd.map((t, i) => ({
                id: self.crypto.randomUUID(),
                folderIds: [folderId],
                tags: [TAG, situationLabel(t.situation)],
                originalTerm: t.pt,
                translation: t.ru,
                definition: t.note,
                examples: t.examples.map(ex => ({ level: 'A1' as const, sentence: ex.pt, translation: ex.ru })),
                // The picture is drawn in the background when the card first comes up in study
                imagePrompt: templateScene({ originalTerm: t.pt, translation: t.ru, examples: t.examples.map(ex => ({ sentence: ex.pt, translation: ex.ru })) }),
                difficulty: Difficulty.New,
                interval: 0,
                easeFactor: 2.5,
                nextReviewDate: now,
                createdAt: now + i,
            }));
            await onCardsCreated(newCards);
            notifySuccess(tr(`Добавлено в карточки: ${newCards.length} (папка «${FOLDER}»)`, `Added to cards: ${newCards.length} (folder “${FOLDER}”)`));
        } catch (error) {
            console.error(error);
            notifyError(tr('Не удалось добавить шаблоны в карточки.', 'Couldn\'t add the templates to cards.'));
        } finally {
            setAdding(false);
        }
    };

    const readStats = (): PhraseStats => practice.stats('phrase');

    const start = (items?: PhraseDrillItem[], only?: { situations: Situation[]; count: number }) => {
        setQueue(items ?? withIntros(buildPhraseDrill(only?.situations ?? [...situations], only?.count ?? count, readStats(), Math.random, allTemplates, knownKeys)));
        setIndex(0);
        setResults([]);
        setValue('');
        setChecked(null);
        setShowHint(false);
        setPhase('drill');
    };

    const current = queue[index];

    /** Own situation from the learner's description. */
    const generateNew = async (text: string) => {
        const req = text.trim();
        if (!req || generating) return;
        setGenerating(true);
        try {
            const set = await generatePhraseTemplates({ situation: req, level });
            setDraft({ mode: 'new', situation: { id: `u-${self.crypto.randomUUID().slice(0, 8)}`, label: set.label, emoji: set.emoji, request: req }, templates: set.templates, keep: new Set(set.templates.map((_, i) => i)) });
            setAskOpen(false);
        } catch (error) {
            notifyError(describeAiError(error, tr('Не получилось составить шаблоны. Попробуйте описать ситуацию иначе.', 'Couldn\'t create templates. Try describing the situation differently.')));
        } finally {
            setGenerating(false);
        }
    };

    /** More templates for the chosen situation (built-in or own). */
    const generateMore = async (sit: SituationInfo, extraFor?: Draft) => {
        if (generating) return;
        setGenerating(true);
        try {
            const own = custom.situations.find(c => c.id === sit.id);
            const existing = [...templatesBySituation(sit.id, allTemplates).map(t => t.pt), ...(extraFor?.templates.map(t => t.pt) || [])];
            const set = await generatePhraseTemplates({ situation: own?.request || sit.label, existing, count: 5, level });
            if (extraFor) {
                // "Ещё варианты" inside the preview: append to the draft
                const start = extraFor.templates.length;
                setDraft({ ...extraFor, templates: [...extraFor.templates, ...set.templates], keep: new Set([...extraFor.keep, ...set.templates.map((_, i) => start + i)]) });
            } else {
                setDraft({ mode: 'more', situation: { ...sit, request: own?.request || sit.label }, templates: set.templates, keep: new Set(set.templates.map((_, i) => i)) });
            }
        } catch (error) {
            notifyError(describeAiError(error, tr('Не получилось составить новые шаблоны. Попробуйте ещё раз.', 'Couldn\'t create new templates. Please try again.')));
        } finally {
            setGenerating(false);
        }
    };

    const saveDraft = () => {
        if (!draft) return;
        const kept = draft.templates.filter((_, i) => draft.keep.has(i));
        if (kept.length === 0) { setDraft(null); return; }
        const sitId = draft.situation.id;
        const made: PhraseTemplate[] = kept.map(t => ({ ...t, id: `c-${self.crypto.randomUUID().slice(0, 8)}`, situation: sitId }));
        if (draft.mode === 'new') {
            custom.addSituation({ id: sitId, label: draft.situation.label, emoji: draft.situation.emoji, request: draft.situation.request, createdAt: Date.now() }, made);
        } else {
            custom.addTemplates(made);
        }
        setSituations(new Set([sitId]));
        setDraft(null);
        notifySuccess(draft.mode === 'new' ? tr(`Ситуация «${draft.situation.label}»: ${made.length} шаблонов`, `Situation “${draft.situation.label}”: ${made.length} templates`) : tr(`Добавлено шаблонов: ${made.length}`, `Templates added: ${made.length}`));
    };

    const removeOwnSituation = (id: Situation) => {
        custom.removeSituation(id);
        setSituations(new Set(['cafe']));
    };

    // Quick start from the daily route
    const quickStarted = useRef(false);
    useEffect(() => {
        if (!quickStart || quickStarted.current) return;
        quickStarted.current = true;
        setSituations(new Set([quickStart.situation]));
        start(undefined, { situations: [quickStart.situation], count: quickStart.count });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [quickStart]);

    useEffect(() => {
        if (phase === 'drill' && !checked) inputRef.current?.focus({ preventScroll: true });
    }, [phase, index, checked]);

    const record = (item: PhraseDrillItem, verdict: Verdict) => practice.record('phrase', item.key, verdict);

    const check = (giveUp = false, spoken?: { heard: string; score: number }) => {
        if (!current || checked) return;
        const given = giveUp ? '' : spoken ? spoken.heard.trim() : value.trim();
        if (!giveUp && !given) return;
        const result = giveUp ? { verdict: 'wrong' as Verdict, bySlot: false } : checkSentenceDetailed(given, current.example.pt, current.template.pt);
        // Speech recognition loses punctuation and sometimes accents: a close whole-sentence match counts
        if (spoken && result.verdict !== 'correct' && spoken.score >= 85) result.verdict = 'correct';
        const verdict = result.verdict;
        checkedAt.current = Date.now();
        setChecked({ verdict, given, bySlot: result.bySlot });
        if (!current.retry) {
            setResults(prev => [...prev, { item: current, verdict }]);
            record(current, verdict);
        }
        if (verdict === 'wrong' && !current.retry) {
            setQueue(prev => {
                const at = Math.min(index + 1 + REQUEUE_GAP, prev.length);
                return [...prev.slice(0, at), { ...current, retry: true }, ...prev.slice(at)];
            });
        }
    };

    /** "My answer is also right": count it, drop the retry. */
    // Answer by voice: recorded speech is transcribed and checked like a typed answer
    const speech = useSpeechRecording();
    const toggleVoice = async () => {
        if (!current) return;
        if (speech.isRecording) await speech.stopAndEvaluate(current.example.pt);
        else await speech.startRecording({ autoStopText: current.example.pt });
    };
    // Spoken answer: shown for confirmation first — recognition can mishear a right answer
    const [pending, setPending] = useState<{ heard: string; score: number } | null>(null);
    useEffect(() => {
        if (!speech.result || !current || checked) return;
        setPending({ heard: speech.result.heard, score: speech.result.score });
    }, [speech.result]);
    useEffect(() => { speech.reset(); setPending(null); }, [index]);
    /** Confirmed as heard → checked as speech (pronunciation score counts); fixed by hand → as typed */
    const confirmSpoken = (text: string) => {
        if (!pending) return;
        const p = pending;
        setPending(null);
        setValue(text);
        if (text === p.heard.trim()) check(false, { heard: p.heard, score: p.score });
        else check(false, { heard: text, score: 0 });
    };
    const retrySpoken = async () => {
        if (!current) return;
        setPending(null);
        speech.reset();
        await speech.startRecording({ autoStopText: current.example.pt });
    };

    const acceptMine = () => {
        if (!current || !checked || checked.verdict !== 'wrong') return;
        setChecked({ ...checked, verdict: 'correct', overridden: true });
        if (!current.retry) {
            setResults(prev => prev.map(r => (r.item.key === current.key ? { ...r, verdict: 'correct' } : r)));
            practice.record('phrase', current.key, 'override');
            setQueue(prev => prev.filter((q, i) => !(i > index && q.retry && q.key === current.key)));
        }
    };

    const next = () => {
        if (Date.now() - checkedAt.current < 400) return;
        setChecked(null);
        setValue('');
        setShowHint(false);
        if (index + 1 >= queue.length) setPhase('summary');
        else setIndex(i => i + 1);
    };

    // ---------- Summary ----------
    if (phase === 'summary') {
        const ok = results.filter(r => r.verdict !== 'wrong').length;
        const wrong = results.filter(r => r.verdict === 'wrong');
        return (
            <div className="flex-1 overflow-y-auto p-4 md:p-8">
                <div className="mx-auto max-w-2xl space-y-4">
                    <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center dark:border-slate-700 dark:bg-slate-800">
                        <CheckCircleIcon className="mx-auto mb-2 h-10 w-10 text-emerald-500" />
                        <h2 className="text-2xl font-bold text-slate-800 dark:text-white">{tr('Собрано:', 'Built:')} {ok} {tr('из', 'of')} {results.length}</h2>
                    </div>
                    {wrong.length > 0 && (
                        <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white dark:divide-slate-700 dark:border-slate-700 dark:bg-slate-800">
                            {wrong.map((r, i) => (
                                <li key={i} className="px-4 py-3">
                                    <p className="font-serif text-slate-800 dark:text-white">{r.item.example.pt}</p>
                                    <p className="text-xs text-slate-500">{r.item.example.ru}</p>
                                </li>
                            ))}
                        </ul>
                    )}
                    <div className="grid gap-2 sm:grid-cols-2">
                        {wrong.length > 0 && <button onClick={() => start(wrong.map(w => w.item))} className="rounded-2xl bg-emerald-600 py-3 font-bold text-white hover:bg-emerald-700">{tr('Повторить ошибки ·', 'Retry mistakes ·')} {wrong.length}</button>}
                        {quickStart && onQuickDone && (
                            <button onClick={onQuickDone} className="rounded-2xl bg-emerald-600 py-3 font-bold text-white hover:bg-emerald-700 sm:col-span-2">{tr('Дальше по занятию →', 'Continue today\'s session →')}</button>
                        )}
                        <button onClick={() => setPhase('browse')} className="rounded-2xl bg-slate-100 py-3 font-bold text-slate-700 hover:bg-slate-200 dark:bg-slate-700 dark:text-slate-200">{tr('К фразам', 'Back to phrases')}</button>
                    </div>
                </div>
            </div>
        );
    }

    // ---------- Drill ----------
    if (phase === 'drill' && current) {
        const t = current.template;
        return (
            <div className="flex-1 overflow-y-auto p-4 md:p-8">
                <div className="mx-auto max-w-xl space-y-4">
                    <div className="flex items-center gap-3">
                        <button onClick={() => setPhase('browse')} className="rounded-full p-1 text-slate-400 hover:text-slate-600" title={tr('Закончить', 'Finish')}><XIcon className="h-5 w-5" /></button>
                        <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                            <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${(index / queue.length) * 100}%` }} />
                        </div>
                        <span className="text-xs font-bold text-slate-400">{index}/{queue.length}</span>
                    </div>

                    {current.intro ? (
                    <div className="space-y-4 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-700 dark:bg-slate-800">
                        <p className="inline-block rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-amber-800 dark:bg-amber-900/40 dark:text-amber-200">✨ {tr('Новая фраза', 'New phrase')}</p>
                        <div>
                            <div className="flex items-center gap-2">
                                <p className="flex-1 font-serif text-2xl font-bold text-slate-800 dark:text-white">{current.example.pt}</p>
                                <SayButton text={current.example.pt} />
                            </div>
                            <p className="text-lg text-slate-500 dark:text-slate-400">{current.example.ru}</p>
                        </div>
                        <p className="rounded-xl bg-slate-50 px-3 py-2 text-sm text-slate-600 dark:bg-slate-700/40 dark:text-slate-300">
                            {tr('Шаблон:', 'Template:')} <span className="font-serif font-bold text-slate-800 dark:text-white">{t.pt}</span> — {t.ru}</p>
                        {slotFiller(t.pt, current.example.pt) && !fillerKnown(slotFiller(t.pt, current.example.pt), knownKeys) && (
                            <SlotWords example={current.example} filler={slotFiller(t.pt, current.example.pt)!} known={knownKeys} onAdd={w => addSlotWord(w, current.example)} />
                        )}
                        <p className="text-sm text-amber-800 dark:text-amber-300">💡 {t.note}</p>
                        <p className="text-center text-sm text-slate-500 dark:text-slate-400">{tr('Послушайте и запомните — через пару карточек спросим.', 'Listen and remember — we\'ll ask in a couple of cards.')}</p>
                        <button onClick={next} autoFocus className="w-full rounded-2xl bg-emerald-600 py-3 font-bold text-white hover:bg-emerald-700">{tr('Запомнил →', 'Got it →')}</button>
                    </div>
                    ) : (
                    <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-700 dark:bg-slate-800">
                        <p className="mb-1 text-[11px] font-bold uppercase tracking-widest text-emerald-600 dark:text-emerald-400">
                            {tr('Скажите по-португальски', 'Say it in Portuguese')} {current.retry && <span className="ml-1 text-rose-500">{tr('· ещё раз', '· once more')}</span>}
                        </p>
                        <p className="mb-4 text-2xl font-bold text-slate-800 dark:text-white">{current.example.ru}</p>
                        <p className="mb-4 rounded-xl bg-slate-50 px-3 py-2 text-sm text-slate-600 dark:bg-slate-700/40 dark:text-slate-300">
                            {tr('Шаблон:', 'Template:')} <span className="font-serif font-bold text-slate-800 dark:text-white">{t.pt}</span>
                            <span className="mt-0.5 block text-xs text-slate-400">{tr('Напишите или скажите 🎤 всю фразу или только то, что стоит вместо «…»', 'Type or say 🎤 the whole phrase or just what goes in place of “…”')}</span>
                        </p>

                        {!checked && pending ? (
                            <SpokenConfirm heard={pending.heard} onConfirm={confirmSpoken} onRetry={() => void retrySpoken()} />
                        ) : !checked ? (
                            <div className="space-y-2">
                                <div className="flex gap-2">
                                    <input ref={inputRef} value={value} onChange={e => setValue(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') check(); }}
                                        placeholder={tr('Фраза по-португальски', 'Phrase in Portuguese')} autoComplete="off" autoCorrect="off" spellCheck={false} lang="pt-PT"
                                        className="min-w-0 flex-1 rounded-2xl border-2 border-slate-200 bg-white px-4 py-3 text-lg text-slate-800 outline-none focus:border-emerald-500 dark:border-slate-600 dark:bg-slate-700 dark:text-white" />
                                    <button onClick={toggleVoice} disabled={speech.isProcessing}
                                        title={speech.isRecording ? tr('Остановить запись', 'Stop recording') : tr('Ответить голосом', 'Answer by voice')}
                                        className={`flex h-[56px] w-[56px] flex-shrink-0 items-center justify-center rounded-2xl text-white transition-colors ${speech.isRecording ? 'animate-pulse bg-rose-500' : speech.isProcessing ? 'bg-slate-300 dark:bg-slate-600' : 'bg-violet-600 hover:bg-violet-700'}`}>
                                        {speech.isProcessing ? <LoaderIcon className="h-5 w-5 animate-spin" /> : speech.isRecording ? <span className="h-4 w-4 rounded-sm bg-white" /> : <MicIcon className="h-5 w-5" />}
                                    </button>
                                </div>
                                {(speech.isRecording || speech.isProcessing) && <VoiceMeter level={speech.level} voiceDetected={speech.voiceDetected} processing={speech.isProcessing} autoStop />}
                                {speech.error && <p className="text-center text-sm text-rose-600 dark:text-rose-400">{speech.error}</p>}
                                {showHint && <p className="text-sm text-slate-500">{tr('Подсказка:', 'Hint:')} <span className="font-serif text-base font-bold tracking-wide text-slate-700 dark:text-slate-200">{phraseHint(t.pt, current.example.pt)}</span></p>}
                                <div className="grid grid-cols-3 gap-2">
                                    <button onClick={() => check(true)} className="rounded-2xl bg-slate-100 py-3 text-sm font-bold text-slate-600 hover:bg-slate-200 dark:bg-slate-700 dark:text-slate-300">{tr('Не знаю', 'I don\'t know')}</button>
                                    <button onClick={() => setShowHint(true)} disabled={showHint} className="rounded-2xl bg-amber-50 py-3 text-sm font-bold text-amber-700 hover:bg-amber-100 disabled:opacity-40 dark:bg-amber-900/20 dark:text-amber-300">{tr('Подсказка', 'Hint')}</button>
                                    <button onClick={() => check()} disabled={!value.trim()} className="rounded-2xl bg-emerald-600 py-3 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-40">{tr('Проверить', 'Check')}</button>
                                </div>
                            </div>
                        ) : (
                            <div className="space-y-3">
                                <div className={`rounded-2xl border p-3 ${checked.verdict === 'correct' ? 'border-emerald-200 bg-emerald-50 dark:border-emerald-800 dark:bg-emerald-900/20' : checked.verdict === 'almost' ? 'border-amber-200 bg-amber-50 dark:border-amber-800 dark:bg-amber-900/20' : 'border-rose-200 bg-rose-50 dark:border-rose-800 dark:bg-rose-900/20'}`}>
                                    <p className="font-bold text-slate-800 dark:text-white">
                                        {checked.verdict === 'correct' ? (checked.overridden ? tr('✓ Засчитано', '✓ Accepted') : checked.bySlot ? tr('✓ Верно! Целиком фраза звучит так:', '✓ Correct! The whole phrase is:') : tr('✓ Верно', '✓ Correct')) : checked.verdict === 'almost' ? tr('≈ Почти — сравните написание', '≈ Almost — compare the spelling') : tr('✗ Правильно так:', '✗ The correct version:')}
                                    </p>
                                    <div className="mt-1 flex items-center gap-2">
                                        <p className="flex-1 font-serif text-lg text-slate-800 dark:text-slate-100">{current.example.pt}</p>
                                        <SayButton text={current.example.pt} />
                                    </div>
                                    {checked.given && checked.verdict !== 'correct' && <p className="text-sm text-slate-500">{tr('ваш ответ:', 'your answer:')} {checked.given}</p>}
                                </div>
                                {checked.verdict !== 'correct' && slotFiller(t.pt, current.example.pt) && !fillerKnown(slotFiller(t.pt, current.example.pt), knownKeys) && (
                                    <SlotWords example={current.example} filler={slotFiller(t.pt, current.example.pt)!} known={knownKeys} onAdd={w => addSlotWord(w, current.example)} />
                                )}
                                <p className="text-sm text-amber-800 dark:text-amber-300">💡 {t.note}</p>
                                {checked.verdict === 'wrong' && checked.given && (
                                    <button onClick={acceptMine} className="w-full rounded-2xl border border-slate-200 py-2 text-sm font-bold text-slate-500 hover:bg-slate-50 dark:border-slate-600 dark:hover:bg-slate-700">{tr('Мой вариант тоже правильный', 'My answer is also correct')}</button>
                                )}
                                <button onClick={next} autoFocus className="w-full rounded-2xl bg-emerald-600 py-3 font-bold text-white hover:bg-emerald-700">
                                    {index + 1 >= queue.length ? tr('Итоги', 'Results') : tr('Дальше', 'Next')}
                                </button>
                            </div>
                        )}
                    </div>
                    )}
                </div>
            </div>
        );
    }

    // ---------- Browse ----------
    return (
        <div className="flex-1 overflow-y-auto p-4 md:p-8">
            <div className="mx-auto max-w-2xl space-y-5">
                <header>
                    <h2 className="serif text-3xl font-bold text-slate-800 dark:text-white">{tr('Фразы-шаблоны', 'Phrase templates')}</h2>
                    <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                        {tr('Готовые конструкции для бытовых ситуаций: выучите шаблон — и подставляйте нужные слова. Европейский португальский.', 'Ready-made chunks for everyday situations: learn the template and plug in the words you need. European Portuguese.')}</p>
                </header>

                <div className="flex flex-wrap gap-1.5">
                    {allSituations.map(s => (
                        <button key={s.id} onClick={() => toggleSituation(s.id)}
                            className={`rounded-full px-3 py-1.5 text-sm font-bold transition-colors ${situations.has(s.id) ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-700 dark:text-slate-300'}`}>
                            {s.emoji} {s.label} <span className="opacity-70">· {templatesBySituation(s.id, allTemplates).length}</span>
                        </button>
                    ))}
                    <button onClick={() => setAskOpen(true)}
                        className="rounded-full border-2 border-dashed border-emerald-400 px-3 py-1 text-sm font-bold text-emerald-700 hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-emerald-900/20">
                        {tr('＋ Своя ситуация', '＋ My own situation')}</button>
                </div>

                <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-emerald-100 bg-emerald-50 p-3 dark:border-emerald-900 dark:bg-emerald-900/20">
                    <span className="text-sm font-bold text-emerald-800 dark:text-emerald-300">{tr('Тренировка «Соберите фразу»:', '“Build the phrase” practice:')}</span>
                    {COUNTS.map(n => (
                        <button key={n} onClick={() => setCount(n)} className={`h-8 w-10 rounded-lg text-sm font-bold ${count === n ? 'bg-emerald-600 text-white' : 'bg-white text-slate-600 dark:bg-slate-700 dark:text-slate-300'}`}>{n}</button>
                    ))}
                    <button onClick={() => start()} className="ml-auto rounded-xl bg-emerald-600 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-700">{tr('Начать', 'Start')}</button>
                </div>

                <ul className="space-y-2">
                    {visible.map(t => (
                        <TemplateCard key={t.id} t={t} inCards={cardTerms.has(t.pt)} open={openId === t.id} onToggle={() => setOpenId(openId === t.id ? null : t.id)}
                            onRemove={customIds.has(t.id) ? () => custom.removeTemplate(t.id) : undefined} />
                    ))}
                </ul>

                <div className="space-y-2">
                    {allSituations.filter(x => situations.has(x.id)).map(sit => {
                        const own = custom.situations.some(c => c.id === sit.id);
                        return (
                            <div key={sit.id} className="flex flex-wrap items-center gap-2">
                                <button onClick={() => generateMore(sit)} disabled={generating}
                                    className="flex flex-1 items-center justify-center gap-2 rounded-2xl bg-indigo-50 py-3 text-sm font-bold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50 dark:bg-indigo-900/20 dark:text-indigo-300">
                                    {generating ? <LoaderIcon className="h-4 w-4 animate-spin" /> : <SparklesIcon className="h-4 w-4" />}
                                    {generating ? tr('Составляю шаблоны…', 'Creating templates…') : tr(`Ещё шаблоны · ${sit.emoji} ${sit.label}`, `More templates · ${sit.emoji} ${sit.label}`)}
                                </button>
                                {own && <button onClick={() => removeOwnSituation(sit.id)} className="px-2 text-xs font-bold text-slate-400 hover:text-rose-500">{tr('Удалить ситуацию', 'Delete situation')}</button>}
                            </div>
                        );
                    })}
                </div>

                <button onClick={addToCards} disabled={toAdd.length === 0 || adding}
                    className="flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-emerald-600 py-3 font-bold text-emerald-700 hover:bg-emerald-50 disabled:opacity-40 dark:text-emerald-300 dark:hover:bg-emerald-900/20">
                    {adding ? <LoaderIcon className="h-5 w-5 animate-spin" /> : <PlusIcon className="h-5 w-5" />}
                    {toAdd.length === 0 ? tr('Все шаблоны этих ситуаций уже в карточках', 'All templates of these situations are already in your cards') : tr(`Добавить в карточки · ${toAdd.length}`, `Add to cards · ${toAdd.length}`)}
                </button>
                <p className="text-center text-xs text-slate-400">{tr('Шаблоны попадут в папку «', 'Templates go into the folder “')}{FOLDER}{tr('» и будут повторяться в дневном плане.', '” and will be reviewed in your daily plan.')}</p>
            </div>

            {askOpen && (
                <div className="fixed inset-0 z-[80] flex items-end justify-center bg-slate-950/40 p-3 backdrop-blur-sm sm:items-center" onClick={() => !generating && setAskOpen(false)}>
                    <div className="w-full max-w-md space-y-3 rounded-3xl bg-white p-5 shadow-2xl dark:bg-slate-800" onClick={e => e.stopPropagation()}>
                        <h3 className="text-lg font-bold text-slate-800 dark:text-white">{tr('Своя ситуация', 'My own situation')}</h3>
                        <p className="text-sm text-slate-500 dark:text-slate-400">{tr('Опишите своими словами, где нужны фразы. ИИ составит 5–6 шаблонов на европейском португальском — вы выберете, какие оставить.', 'Describe in your own words where you need phrases. The AI will write 5–6 templates in European Portuguese — you choose which to keep.')}</p>
                        <textarea value={request} onChange={e => setRequest(e.target.value)} rows={3} maxLength={300} autoFocus
                            placeholder={tr('Например: снимаю квартиру, разговор с хозяином', 'For example: renting a flat, talking to the landlord')}
                            className="w-full resize-none rounded-2xl border-2 border-slate-200 bg-white px-3 py-2 text-slate-800 outline-none focus:border-emerald-500 dark:border-slate-600 dark:bg-slate-700 dark:text-white" />
                        <div className="flex flex-wrap gap-1.5">
                            {EXAMPLE_REQUESTS.map(r => (
                                <button key={r} onClick={() => setRequest(r)} className="rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-200 dark:bg-slate-700 dark:text-slate-300">{r}</button>
                            ))}
                        </div>
                        <div className="grid grid-cols-2 gap-2 pt-1">
                            <button onClick={() => setAskOpen(false)} disabled={generating} className="rounded-2xl bg-slate-100 py-3 font-bold text-slate-600 dark:bg-slate-700 dark:text-slate-300">{tr('Отмена', 'Cancel')}</button>
                            <button onClick={() => generateNew(request)} disabled={!request.trim() || generating}
                                className="flex items-center justify-center gap-2 rounded-2xl bg-emerald-600 py-3 font-bold text-white hover:bg-emerald-700 disabled:opacity-40">
                                {generating ? <><LoaderIcon className="h-4 w-4 animate-spin" /> {tr('~10 с…', '~10 s…')}</> : tr('Составить', 'Create')}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {draft && (
                <div className="fixed inset-0 z-[80] flex items-end justify-center bg-slate-950/40 p-3 backdrop-blur-sm sm:items-center">
                    <div className="flex max-h-[90dvh] w-full max-w-lg flex-col rounded-3xl bg-white shadow-2xl dark:bg-slate-800">
                        <div className="border-b border-slate-100 p-5 pb-3 dark:border-slate-700">
                            <p className="text-xs font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">{draft.mode === 'new' ? tr('Новая ситуация', 'New situation') : tr('Новые шаблоны', 'New templates')}</p>
                            <h3 className="text-lg font-bold text-slate-800 dark:text-white">{draft.situation.emoji} {draft.situation.label}</h3>
                            <p className="text-xs text-slate-400">{tr('Снимите галочку с тех, что не нужны. Нажмите на шаблон, чтобы увидеть примеры.', 'Untick the ones you don\'t need. Tap a template to see examples.')}</p>
                        </div>
                        <ul className="flex-1 space-y-2 overflow-y-auto p-4">
                            {draft.templates.map((t, i) => {
                                const on = draft.keep.has(i);
                                return (
                                    <li key={i} className={`rounded-2xl border p-3 transition-colors ${on ? 'border-emerald-300 bg-emerald-50/50 dark:border-emerald-800 dark:bg-emerald-900/10' : 'border-slate-200 opacity-60 dark:border-slate-700'}`}>
                                        <label className="flex cursor-pointer items-start gap-3">
                                            <input type="checkbox" checked={on} className="mt-1.5 h-4 w-4 accent-emerald-600"
                                                onChange={() => setDraft(d => { if (!d) return d; const keep = new Set(d.keep); if (keep.has(i)) keep.delete(i); else keep.add(i); return { ...d, keep }; })} />
                                            <span className="min-w-0 flex-1">
                                                <span className="block font-serif text-lg font-bold text-slate-800 dark:text-white">{t.pt}</span>
                                                <span className="block text-sm text-slate-500 dark:text-slate-400">{t.ru}</span>
                                            </span>
                                        </label>
                                        <details className="mt-2 pl-7">
                                            <summary className="cursor-pointer text-xs font-bold text-slate-400">{tr('Примеры ·', 'Examples ·')} {t.examples.length}</summary>
                                            <p className="mt-1 text-sm text-amber-800 dark:text-amber-300">💡 {t.note}</p>
                                            <ul className="mt-1 space-y-1">
                                                {t.examples.map((ex, j) => (
                                                    <li key={j} className="text-sm"><span className="font-serif text-slate-800 dark:text-slate-100">{ex.pt}</span> <span className="text-xs text-slate-500">— {ex.ru}</span></li>
                                                ))}
                                            </ul>
                                        </details>
                                    </li>
                                );
                            })}
                        </ul>
                        <div className="grid grid-cols-2 gap-2 border-t border-slate-100 p-4 dark:border-slate-700">
                            <button onClick={() => generateMore(draft.situation, draft)} disabled={generating}
                                className="flex items-center justify-center gap-2 rounded-2xl bg-indigo-50 py-3 text-sm font-bold text-indigo-700 disabled:opacity-50 dark:bg-indigo-900/20 dark:text-indigo-300">
                                {generating ? <LoaderIcon className="h-4 w-4 animate-spin" /> : <SparklesIcon className="h-4 w-4" />} {tr('Ещё варианты', 'More options')}</button>
                            <button onClick={saveDraft} disabled={generating} className="rounded-2xl bg-emerald-600 py-3 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-40">
                                {draft.keep.size ? tr(`Сохранить · ${draft.keep.size}`, `Save · ${draft.keep.size}`) : tr('Закрыть', 'Close')}
                            </button>
                            <button onClick={() => setDraft(null)} disabled={generating} className="col-span-2 py-1 text-xs font-bold text-slate-400 hover:text-slate-600">{tr('Отмена — ничего не сохранять', 'Cancel — don\'t save anything')}</button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default PhrasesView;
