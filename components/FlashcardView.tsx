import React, { useState, useEffect, useMemo, useRef } from 'react';

const FLIP_HALF_MS = 140;
import { Flashcard, Example, MemoryAid, Pattern } from '../types';
import { VolumeIcon, BookIcon, XIcon, HomeIcon, GridIcon, LoaderIcon, MicIcon } from './Icons';
import { playAudio, getOrGenerateAudio, preloadAudio, preloadCachedAudio, translateExplanationToRussian } from '../services/geminiService';
import PronunciationModal from './PronunciationModal';
import GrammarNote from './GrammarNote';
import KeywordPicker from './KeywordPicker';
import { useFrequencyRanks } from '../hooks/useFrequencyRanks';
import { normalizeTerm } from '../domain/frequencyDictionary';
import { ApproxRank, approxRank, loadWordforms } from '../domain/approxRank';
import { Exercise, stripArticle } from '../domain/reviewExercise';
import { completeConjugation, Tense } from '../domain/conjugation';
import ReviewFront, { AnswerResult } from './ReviewFront';
import { describeAiError } from '../services/client';
import { findConfusedCard } from '../domain/confusion';
import { TranslationCheck, checkTranslation, explainConfusion, generateWordFamily } from '../services/memoryAid';

import { lang, tr } from '../lib/i18n';
const DEFINITION_CACHE_KEY = lang === 'en' ? 'luso_definition_en' : 'luso_definition_ru';
const readDefinitionCache = (): Record<string, string> => {
    try { return JSON.parse(localStorage.getItem(DEFINITION_CACHE_KEY) || '{}'); } catch { return {}; }
};
const writeDefinitionCache = (source: string, ru: string) => {
    try {
        const cache = readDefinitionCache();
        cache[source] = ru;
        localStorage.setItem(DEFINITION_CACHE_KEY, JSON.stringify(cache));
    } catch { /* storage full/unavailable — translation still shown */ }
};

type Rating = 'again' | 'hard' | 'good' | 'easy';

const RATING_BUTTONS: { rating: Rating; label: string; base: string; ring: string }[] = [
    { rating: 'again', label: tr('Не вспомнил', 'Forgot'), base: 'bg-rose-50 dark:bg-rose-900/20 text-rose-600 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/40 border-rose-100 dark:border-rose-800/50', ring: 'ring-rose-400' },
    { rating: 'hard', label: tr('С трудом', 'Hard'), base: 'bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/40 border-amber-100 dark:border-amber-800/50', ring: 'ring-amber-400' },
    { rating: 'good', label: tr('Вспомнил', 'Remembered'), base: 'bg-slate-50 dark:bg-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-600 border-slate-200 dark:border-slate-600', ring: 'ring-slate-400' },
    { rating: 'easy', label: tr('Легко', 'Easy'), base: 'bg-emerald-50 dark:bg-emerald-900/20 text-emerald-600 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 border-emerald-100 dark:border-emerald-800/50', ring: 'ring-emerald-400' },
];

const suggestedRating = (result: AnswerResult | null): Rating | null => {
    if (!result) return null;
    if (result.verdict === 'correct') return result.hinted ? 'hard' : 'good';
    if (result.verdict === 'almost') return 'hard';
    return 'again';
};

interface Props {
    card: Flashcard;
    exercise: Exercise;
    onResult: (rating: 'again' | 'hard' | 'good' | 'easy') => void;
    /** First meeting with a new word: true = «Уже знаю», false = «Запомнил, дальше» */
    onIntro?: (known: boolean) => void;
    /** «Не учить это слово» — put the word on pause (on any card: first meeting, exercise or answer) */
    onSkip?: () => void;
    /** The learner's cards: known words for recognising a synonym in «как это по-португальски?» */
    synonymPool?: Flashcard[];
    onBack: () => void;
    onUpdate: (card: Flashcard) => void;
    /** Save a sound-alike hook (or own association) on the card */
    onSaveAid?: (aid: MemoryAid) => void;
    /** The learner corrected the translation */
    onSaveTranslation?: (translation: string) => void;
}

const FlashcardView: React.FC<Props> = ({ card, exercise, onResult, onIntro, onSkip, synonymPool, onBack, onUpdate, onSaveAid, onSaveTranslation }) => {
    const [editingTr, setEditingTr] = useState<string | null>(null);
    const [trCheck, setTrCheck] = useState<{ loading?: boolean; result?: TranslationCheck } | null>(null);
    const closeTr = () => { setEditingTr(null); setTrCheck(null); };
    const saveTr = (v: string) => { if (v !== card.translation) onSaveTranslation?.(v); closeTr(); };
    /** Own translation: checked by AI first; a clearly wrong one gets a warning, the learner decides */
    const submitTr = async () => {
        const v = (editingTr || '').trim();
        if (!v || v === card.translation) { closeTr(); return; }
        setTrCheck({ loading: true });
        try {
            const result = await checkTranslation(card.originalTerm, card.translation, v);
            if (result.fits) saveTr(v); else setTrCheck({ result });
        } catch { saveTr(v); } // AI unavailable — the learner's word stands
    };
    const [keywordOpen, setKeywordOpen] = useState(false);
    const [aidLoading, setAidLoading] = useState<'confusion' | 'family' | null>(null);
    const [aidError, setAidError] = useState<string | null>(null);
    const isIntro = exercise.type === 'intro';
    const [isFlipped, setIsFlipped] = useState(isIntro);
    const [imageFailed, setImageFailed] = useState(false);
    /**
     * Flip animation: the card turns edge-on (out), the side is swapped,
     * then it turns back from the other edge (in). ~300 ms in total.
     */
    const [flipPhase, setFlipPhase] = useState<'idle' | 'out' | 'in-start'>('idle');
    const flipTimer = useRef<number | null>(null);
    useEffect(() => () => { if (flipTimer.current) window.clearTimeout(flipTimer.current); }, []);
    const flipTo = (value: boolean) => {
        const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        if (reduced || flipPhase !== 'idle') { setIsFlipped(value); return; }
        setFlipPhase('out');
        flipTimer.current = window.setTimeout(() => {
            setIsFlipped(value);
            setFlipPhase('in-start');
            // next frame: animate from the far edge back to flat
            requestAnimationFrame(() => requestAnimationFrame(() => setFlipPhase('idle')));
        }, FLIP_HALF_MS);
    };
    const flipStyle: React.CSSProperties = {
        transform: flipPhase === 'out' ? 'perspective(1400px) rotateY(90deg)'
            : flipPhase === 'in-start' ? 'perspective(1400px) rotateY(-90deg)'
            : 'none', // no transform at rest: it would trap position:fixed overlays inside the card
        transition: flipPhase === 'in-start' ? 'none'
            : flipPhase === 'out' ? `transform ${FLIP_HALF_MS}ms cubic-bezier(0.55, 0, 0.9, 0.5)`
            : `transform ${FLIP_HALF_MS + 30}ms cubic-bezier(0.1, 0.5, 0.45, 1)`,
    };
    const [answerResult, setAnswerResult] = useState<AnswerResult | null>(null);
    // «Пара-путаница»: the wrong answer is another word from the learner's cards
    const confusedWith = useMemo(() => findConfusedCard(answerResult, exercise, card, synonymPool), [answerResult, exercise, card, synonymPool]);
    const knownTerms = useMemo(() => new Set((synonymPool || []).map(c => stripArticle(c.originalTerm.toLowerCase().trim()))), [synonymPool]);
    const saveAidPart = (part: Partial<MemoryAid>) => {
        if (!onSaveAid) return;
        const { skipped: _skipped, ...rest } = card.memoryAid || { at: 0 };
        onSaveAid({ ...rest, ...part, at: Date.now() });
    };
    const loadConfusion = async (other: Flashcard) => {
        setAidLoading('confusion'); setAidError(null);
        try {
            const r = await explainConfusion(card.originalTerm, card.translation, other.originalTerm, other.translation);
            saveAidPart({ confusion: { term: other.originalTerm, translation: other.translation, ...r } });
        } catch (e) { setAidError(describeAiError(e)); } finally { setAidLoading(null); }
    };
    const loadFamily = async () => {
        setAidLoading('family'); setAidError(null);
        try { saveAidPart({ family: await generateWordFamily(card.originalTerm, card.translation) }); }
        catch (e) { setAidError(describeAiError(e)); } finally { setAidLoading(null); }
    };
    // Track which audio source is currently active: 'main' | 'example' | null
    const [playingTarget, setPlayingTarget] = useState<'main' | 'example' | null>(null);
    const [selectedPattern, setSelectedPattern] = useState<Pattern | null>(null);
    const [selectedPatternExplanation, setSelectedPatternExplanation] = useState<string>('');

    // Russian translation of the (Portuguese) definition — on demand, cached on this device
    const [definitionRu, setDefinitionRu] = useState<{ shown: boolean; text?: string; loading?: boolean; error?: string }>(() => {
        const cached = readDefinitionCache()[(card.definition || '').trim()];
        return { shown: false, text: cached };
    });
    const toggleDefinitionRu = async () => {
        if (definitionRu.shown) return setDefinitionRu(s => ({ ...s, shown: false }));
        if (definitionRu.text) return setDefinitionRu(s => ({ ...s, shown: true }));
        const source = (card.definition || '').trim();
        if (!source) return;
        setDefinitionRu({ shown: true, loading: true });
        try {
            const ru = await translateExplanationToRussian(source, true);
            writeDefinitionCache(source, ru);
            setDefinitionRu({ shown: true, text: ru });
        } catch (error) {
            setDefinitionRu({ shown: true, error: describeAiError(error, tr('Не удалось перевести. Попробуйте ещё раз.', 'Couldn\'t translate. Please try again.')) });
        }
    };

    // Restored Features State
    const [playbackSpeed, setPlaybackSpeed] = useState(1.0);
    const [activeLevel, setActiveLevel] = useState<'A1' | 'A2' | 'B1' | 'B2'>('A1');
    const [showConjugation, setShowConjugation] = useState(false);
    const [conjugationTense, setConjugationTense] = useState<Tense>('presente');
    /**
     * Forms for the table: the card's own (from card details), and where a tense or a form is missing —
     * some cards were saved with the present only — the built-in conjugator fills it in (completeConjugation).
     * Never throws: a missing tense used to blank the whole app.
     */
    const fullConjugation = useMemo(() => completeConjugation(card.originalTerm, card.conjugation), [card.originalTerm, card.conjugation]);
    const conjugationForm = (tense: Tense, person: string): string => (fullConjugation?.tenses as any)?.[tense]?.[person] || '—';

    // Pronunciation Practice State
    const [showPronunciationMode, setShowPronunciationMode] = useState(false);
    const [pronunciationTarget, setPronunciationTarget] = useState<'word' | 'sentence'>('word');
    const ranks = useFrequencyRanks();
    const frequencyRank = ranks?.get(normalizeTerm(card.originalTerm)) ?? null;
    // Outside the curated dictionary: an approximate rank from the word-form list
    const [approx, setApprox] = useState<ApproxRank>(null);
    useEffect(() => {
        setApprox(null);
        if (!ranks || frequencyRank !== null) return;
        let alive = true;
        loadWordforms().then(forms => { if (alive) setApprox(approxRank(card.originalTerm, forms)); }).catch(() => {});
        return () => { alive = false; };
    }, [ranks, frequencyRank, card.originalTerm]);


    // Preload audio on mount - AGGRESSIVE PRELOADING
    useEffect(() => {
        // Start generating main word audio immediately if not cached
        preloadAudio(card.originalTerm, card.audioBase64);

        // Start generating audio for the current active example immediately
        const ex = card.examples.find(e => e.level === activeLevel);
        if (ex) {
            preloadCachedAudio(ex.sentence);
        }
    }, [card, activeLevel]);

    // Reset state when card changes
    useEffect(() => {
        setIsFlipped(exercise.type === 'intro');
        setImageFailed(false);
        setAnswerResult(null); setAidError(null); setEditingTr(null); setTrCheck(null);
        setSelectedPattern(null);
        setSelectedPatternExplanation('');
        setPlaybackSpeed(1.0);
        setActiveLevel('A1');
        setShowConjugation(false);
        setPlayingTarget(null);
        setShowPronunciationMode(false);
    }, [card.id]);

    useEffect(() => {
        let cancelled = false;

        const localizePatternExplanation = async () => {
            if (!selectedPattern) {
                setSelectedPatternExplanation('');
                return;
            }

            const original = selectedPattern.explanation || '';
            setSelectedPatternExplanation(original);

            try {
                const ru = await translateExplanationToRussian(original);
                if (!cancelled && ru) setSelectedPatternExplanation(ru);
            } catch {
                if (!cancelled) setSelectedPatternExplanation(original);
            }
        };

        localizePatternExplanation();
        return () => { cancelled = true; };
    }, [selectedPattern]);

    const processAudioPlayback = async (target: 'main' | 'example', text: string, source?: string) => {
        if (playingTarget) return; // Prevent overlapping playback

        setPlayingTarget(target);
        try {
            // Use loadAudio to ensure caching. 
            // If it was preloaded, this will be instant (promise resolves immediately).
            // If it wasn't, it handles generation/fetching transparently.
            // playAudio loads (cache → shared base → AI voice → the phone's voice) and plays
            await playAudio(text, playbackSpeed, source);

            // If we generated new audio for the main word (and didn't have it before), save it
            if (target === 'main' && !card.audioBase64) {
                const audioStr = await getOrGenerateAudio(text); // Helper to get string for DB
                onUpdate({ ...card, audioBase64: audioStr });
            }
        } catch (err) {
            console.error("Audio playback failed", err);
        } finally {
            setPlayingTarget(null);
        }
    };

    // New word: say it once when the intro card opens
    useEffect(() => {
        if (!isIntro) return;
        const t = window.setTimeout(() => { processAudioPlayback('main', card.originalTerm, card.audioBase64).catch(() => undefined); }, 350);
        return () => window.clearTimeout(t);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [card.id, isIntro]);

    const handleMainAudio = async (e: React.MouseEvent) => {
        e.stopPropagation();
        await processAudioPlayback('main', card.originalTerm, card.audioBase64);
    };

    const handleExampleAudio = async (text: string, e: React.MouseEvent) => {
        e.stopPropagation();
        await processAudioPlayback('example', text);
    };

    // Generated examples by level; lines from video lessons are shown separately and never take a level slot
    const levelExamples = useMemo(() => card.examples.filter(ex => !ex.source), [card.examples]);
    // Lines from stories only: video-lesson lines (often the teacher's English) took space without helping
    const videoExamples = useMemo(() => card.examples.filter(ex => ex.source && !ex.source.url && !ex.source.lessonId), [card.examples]);
    const [showFullVideo, setShowFullVideo] = useState(false);

    // Level tabs only for the levels this card has (new cards: A1 + B1, older ones: A1–B2)
    const availableLevels = useMemo(() => (['A1', 'A2', 'B1', 'B2'] as const).filter(l => levelExamples.some(ex => ex.level === l)), [levelExamples]);

    const currentExample = useMemo(() => {
        return levelExamples.find(ex => ex.level === activeLevel) || levelExamples[0];
    }, [levelExamples, activeLevel]);

    // Helper to highlight patterns in text
    const renderSentenceWithHighlights = (example: Example) => {
        if (!example.patterns || example.patterns.length === 0) return example.sentence;

        const text = example.sentence;
        const sortedPatterns = [...example.patterns].sort((a, b) => b.target.length - a.target.length);

        const parts: React.ReactNode[] = [];
        let lastIndex = 0;
        const highlights: { start: number, end: number, pattern: Pattern }[] = [];

        sortedPatterns.forEach(p => {
            const regex = new RegExp(p.target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
            const match = text.match(regex);
            if (match && match.index !== undefined) {
                const start = match.index;
                const end = start + match[0].length;
                const isOverlap = highlights.some(h => (start < h.end && end > h.start));
                if (!isOverlap) {
                    highlights.push({ start, end, pattern: p });
                }
            }
        });

        highlights.sort((a, b) => a.start - b.start);

        highlights.forEach(h => {
            if (h.start > lastIndex) {
                parts.push(text.substring(lastIndex, h.start));
            }
            parts.push(
                <span
                    key={h.start}
                    onClick={(e) => { e.stopPropagation(); setSelectedPattern(h.pattern); }}
                    className="text-indigo-700 dark:text-indigo-400 font-medium border-b-2 border-dashed border-indigo-300 dark:border-indigo-600 cursor-pointer hover:bg-indigo-50 dark:hover:bg-indigo-900/50 transition-colors"
                >
                    {text.substring(h.start, h.end)}
                </span>
            );
            lastIndex = h.end;
        });

        if (lastIndex < text.length) {
            parts.push(text.substring(lastIndex));
        }

        return <>{parts}</>;
    };

    return (
        <div style={flipStyle} className="flex flex-col h-full bg-white dark:bg-slate-800 rounded-3xl shadow-xl overflow-hidden relative border border-slate-200 dark:border-slate-700">

            {/* Top Navigation Bar */}
            <div className="absolute top-0 left-0 w-full p-4 flex justify-between items-center z-20 pointer-events-none">
                <button
                    onClick={(e) => { e.stopPropagation(); onBack(); }}
                    className="p-2 bg-white/80 dark:bg-slate-800/80 backdrop-blur rounded-full text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white shadow-sm pointer-events-auto"
                >
                    <HomeIcon className="w-5 h-5" />
                </button>

                {/* Speed Controls */}
                <div className="pointer-events-auto flex bg-white/90 dark:bg-slate-800/90 backdrop-blur rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 shadow-sm">
                    {[1.0, 0.75, 0.5].map(rate => (
                        <button
                            key={rate}
                            onClick={(e) => { e.stopPropagation(); setPlaybackSpeed(rate); }}
                            className={`px-2 py-1 text-[10px] font-bold rounded-md transition-colors ${playbackSpeed === rate ? 'bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900' : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700'}`}
                        >
                            {rate}x
                        </button>
                    ))}
                </div>
            </div>

            {/* CARD CONTENT AREA */}
            <div className="flex-1 relative overflow-hidden flex flex-col">

                {/* FRONT SIDE: exercise (recognition / cloze / production) */}
                {!isFlipped && (
                    <ReviewFront
                        card={card}
                        exercise={exercise}
                        isPlaying={playingTarget === 'main'}
                        onPlayWord={handleMainAudio}
                        pool={synonymPool?.map(c => ({ term: c.originalTerm, translation: c.translation }))}
                        footer={onSkip && (
                            <button onClick={(e) => { e.stopPropagation(); onSkip(); }} className="mx-auto mt-6 block rounded-full px-3 py-1 text-xs font-semibold text-slate-400 hover:text-slate-600 dark:hover:text-slate-200">
                                ⏸ {tr('Не учить это слово', 'Don\'t learn this word')}
                            </button>
                        )}
                        onReveal={(result) => {
                            if (exercise.type !== 'recognition') {
                                const expected = exercise.type === 'cloze' ? exercise.answer : card.originalTerm;
                                setAnswerResult(result ?? { verdict: 'wrong', given: '', expected });
                            }
                            flipTo(true);
                        }}
                    />
                )}
                {/* BACK SIDE (Details) */}
                {isFlipped && (
                    <div className="absolute inset-0 bg-white dark:bg-slate-800 flex flex-col animate-in fade-in duration-300">
                        {isIntro && (
                            <div className="absolute left-6 top-[4.4rem] z-10 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-amber-800 dark:bg-amber-900/40 dark:text-amber-200">
                                ✨ {tr('Новое слово', 'New word')}
                            </div>
                        )}
                        {/* Header Area with Padding Top */}
                        <div className={`${isIntro ? 'pt-[6.25rem]' : 'pt-20'} px-6 pb-4 border-b border-slate-100 dark:border-slate-700 flex items-start justify-between bg-slate-50/50 dark:bg-slate-800/50 ${exercise.type === 'recognition' ? 'cursor-pointer' : ''}`} onClick={() => { if (exercise.type === 'recognition') flipTo(false); }}>
                            <div className="min-w-0 flex-1">
                                <h2 className="text-2xl font-bold text-slate-800 dark:text-white leading-tight">
                                    {card.originalTerm}
                                    {frequencyRank !== null && (
                                        <span
                                            className="ml-2 inline-block rounded-md bg-slate-100 px-1.5 py-0.5 align-middle font-mono text-[11px] font-semibold text-slate-500 dark:bg-slate-700 dark:text-slate-300"
                                            title={tr(`${frequencyRank}-е по частоте слово португальского языка`, `No. ${frequencyRank} most frequent word in Portuguese`)}
                                        >
                                            #{frequencyRank}
                                        </span>
                                    )}
                                    {frequencyRank === null && approx && (
                                        <span
                                            className="ml-2 inline-block rounded-md border border-dashed border-slate-300 px-1.5 py-0.5 align-middle font-mono text-[11px] font-semibold text-slate-400 dark:border-slate-600 dark:text-slate-400"
                                            title={'rank' in approx
                                                ? tr(`Примерно ${approx.rank}-е по частоте слово (оценка по субтитрам; в основном словаре его нет)`, `Roughly the No. ${approx.rank} most frequent word (estimated from subtitles; not in the main dictionary)`)
                                                : tr('Редкое слово: нет среди 50 000 самых частых форм', 'Rare word: not among the 50,000 most frequent forms')}
                                        >
                                            {'rank' in approx ? `≈ #${approx.rank}` : tr('редкое', 'rare')}
                                        </span>
                                    )}
                                </h2>
                                {editingTr !== null ? (
                                    <form className="mt-1 flex flex-wrap items-center gap-1.5" onClick={e => e.stopPropagation()} onSubmit={e => { e.preventDefault(); submitTr(); }}>
                                        <input autoFocus value={editingTr} onChange={e => { setEditingTr(e.target.value); if (trCheck?.result) setTrCheck(null); }} onKeyDown={e => { if (e.key === 'Escape') closeTr(); }}
                                            className="w-full basis-full rounded-lg border-2 border-indigo-300 bg-white px-2 py-1 text-base text-slate-800 outline-none focus:border-indigo-500 dark:border-indigo-700 dark:bg-slate-700 dark:text-white" />
                                        {trCheck?.result ? (
                                            <div className="w-full basis-full space-y-1.5 rounded-lg border border-amber-200 bg-amber-50 p-2 text-sm dark:border-amber-800 dark:bg-amber-900/20">
                                                <p className="text-amber-900 dark:text-amber-100">⚠️ {tr('Похоже, перевод не подходит.', 'This translation doesn\'t seem to fit.')} {trCheck.result.comment}</p>
                                                <div className="flex flex-wrap gap-1.5">
                                                    {trCheck.result.suggestion && trCheck.result.suggestion !== card.translation && (
                                                        <button type="button" onClick={() => saveTr(trCheck.result!.suggestion)} className="rounded-lg bg-indigo-600 px-2.5 py-1 font-bold text-white hover:bg-indigo-700">{tr('Взять', 'Use')} «{trCheck.result.suggestion}»</button>
                                                    )}
                                                    <button type="button" onClick={() => saveTr((editingTr || '').trim())} className="rounded-lg border border-slate-300 px-2.5 py-1 font-semibold text-slate-600 hover:bg-white dark:border-slate-600 dark:text-slate-300">{tr('Сохранить мой всё равно', 'Save mine anyway')}</button>
                                                    <button type="button" onClick={closeTr} className="rounded-lg px-2 py-1 font-semibold text-slate-500 hover:bg-white dark:hover:bg-slate-700">{tr('Отмена', 'Cancel')}</button>
                                                </div>
                                            </div>
                                        ) : (<>
                                            <button type="submit" disabled={!(editingTr || '').trim() || trCheck?.loading} className="flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-sm font-bold text-white hover:bg-indigo-700 disabled:opacity-40">
                                                {trCheck?.loading && <LoaderIcon className="h-3.5 w-3.5 animate-spin" />}{trCheck?.loading ? tr('Проверяю…', 'Checking…') : tr('Сохранить', 'Save')}</button>
                                            <button type="button" onClick={closeTr} className="rounded-lg px-2 py-1 text-sm font-semibold text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-700">{tr('Отмена', 'Cancel')}</button>
                                        </>)}
                                    </form>
                                ) : (
                                    <p className="text-slate-500 dark:text-slate-400 text-lg">{card.translation}
                                        {onSaveTranslation && (
                                            <button onClick={(e) => { e.stopPropagation(); setEditingTr(card.translation); }} title={tr('Исправить перевод', 'Fix the translation')}
                                                className="ml-1.5 rounded-md px-1 align-middle text-sm text-slate-400 hover:bg-slate-100 hover:text-indigo-600 dark:hover:bg-slate-700 dark:hover:text-indigo-300">✏️</button>
                                        )}
                                    </p>
                                )}
                                {editingTr === null && onSaveTranslation && card.memoryAid?.originalTranslation && card.memoryAid.originalTranslation !== card.translation && (
                                    <button onClick={(e) => { e.stopPropagation(); onSaveTranslation(card.memoryAid!.originalTranslation!); }}
                                        className="text-xs font-semibold text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-300">↩ {tr('вернуть исходный:', 'restore the original:')} «{card.memoryAid.originalTranslation}»</button>
                                )}
                            </div>
                            <div className="flex gap-2 items-center">
                                {card.conjugation?.isVerb && (
                                    <button
                                        onClick={(e) => { e.stopPropagation(); setShowConjugation(true); }}
                                        className="p-3 rounded-full bg-indigo-50 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-300 border border-indigo-100 dark:border-indigo-800 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 transition-colors"
                                    >
                                        <GridIcon className="w-5 h-5" />
                                    </button>
                                )}
                                <button
                                    onClick={handleMainAudio}
                                    disabled={playingTarget !== null}
                                    className={`p-3 rounded-full transition-all flex-shrink-0 relative ${playingTarget === 'main' ? 'bg-emerald-50 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400 border-emerald-100 dark:border-emerald-800 cursor-wait' : 'bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 text-slate-500 dark:text-slate-300 hover:text-emerald-600 hover:border-emerald-200'}`}
                                >
                                    {playingTarget === 'main' ? (
                                        <>
                                            <span className="absolute inset-0 rounded-full border-2 border-emerald-400 opacity-50 animate-ping"></span>
                                            <LoaderIcon className="w-6 h-6 animate-spin" />
                                        </>
                                    ) : (
                                        <VolumeIcon className="w-6 h-6" />
                                    )}
                                </button>
                                <button
                                    onClick={(e) => { e.stopPropagation(); setPronunciationTarget('word'); setShowPronunciationMode(true); }}
                                    className="p-3 rounded-full bg-violet-50 dark:bg-violet-900/30 text-violet-600 dark:text-violet-300 border border-violet-100 dark:border-violet-800 hover:bg-violet-100 dark:hover:bg-violet-900/50 transition-colors"
                                    title={tr('Практика произношения', 'Pronunciation practice')}
                                >
                                    <MicIcon className="w-5 h-5" />
                                </button>
                            </div>
                        </div>

                        {/* Scrollable Content */}
                        <div className="flex-1 overflow-y-auto p-6 space-y-6">
                            {/* Picture: the front of gap-fill / production exercises doesn't show it */}
                            {card.imageUrl && exercise.type !== 'recognition' && !imageFailed && (
                                <img src={card.imageUrl} alt="" onError={() => setImageFailed(true)} className="h-40 w-full rounded-2xl object-cover" />
                            )}

                            {answerResult && (
                                <div className={`p-4 rounded-2xl border ${answerResult.verdict === 'correct' ? 'bg-emerald-50 border-emerald-200 dark:bg-emerald-900/20 dark:border-emerald-800' : answerResult.verdict === 'almost' ? 'bg-amber-50 border-amber-200 dark:bg-amber-900/20 dark:border-amber-800' : 'bg-rose-50 border-rose-200 dark:bg-rose-900/20 dark:border-rose-800'}`}>
                                    <p className={`font-bold ${answerResult.verdict === 'correct' ? 'text-emerald-700 dark:text-emerald-300' : answerResult.verdict === 'almost' ? 'text-amber-700 dark:text-amber-300' : 'text-rose-700 dark:text-rose-300'}`}>
                                        {answerResult.verdict === 'correct' ? tr('✓ Верно!', '✓ Correct!') : answerResult.verdict === 'almost' ? (answerResult.partial ? tr('≈ Почти! Слова верные, но нужен весь шаблон', '≈ Almost! The words are right, but the whole template is needed') : tr('≈ Почти! Обратите внимание на написание', '≈ Almost! Check the spelling')) : answerResult.given ? tr('✗ Не совсем', '✗ Not quite') : tr('Правильный ответ', 'Correct answer')}
                                    </p>
                                    {answerResult.verdict === 'correct' && answerResult.accentOnly && (
                                        <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
                                            {tr('Со знаками пишется так:', 'With accents it\'s written:')} <span className="font-bold text-slate-800 dark:text-white">{answerResult.expected}</span>
                                        </p>
                                    )}
                                    {answerResult.verdict !== 'correct' && (
                                        <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
                                            {tr('Правильно:', 'Correct:')} <span className="font-bold text-slate-800 dark:text-white">{answerResult.expected}</span>
                                            {answerResult.given && <> · {answerResult.spoken ? tr('распознано', 'recognised') : tr('ваш ответ', 'your answer')}: <span className="line-through decoration-rose-400">{answerResult.given}</span></>}
                                        </p>
                                    )}
                                    {answerResult.synonym && (
                                        <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
                                            {answerResult.verdict === 'correct'
                                                ? tr(`Со второй попытки: сначала был синоним «${answerResult.synonym}»${answerResult.hinted ? ' и подсказка' : ''}.`, `On the second try: first came the synonym “${answerResult.synonym}”${answerResult.hinted ? ' and the hint' : ''}.`)
                                                : tr(`Ваш вариант «${answerResult.synonym}» тоже подходит по смыслу — запомните и это слово.`, `Your “${answerResult.synonym}” fits the meaning too — remember this word as well.`)}
                                        </p>
                                    )}
                                    {exercise.type === 'cloze' && (
                                        <p className="mt-2 font-serif text-lg text-slate-800 dark:text-slate-100">
                                            {exercise.before}<span className="font-bold text-emerald-700 dark:text-emerald-400 underline decoration-2 underline-offset-4">{exercise.answer}</span>{exercise.after}
                                        </p>
                                    )}
                                </div>
                            )}

                            {/* The learner's own hook: a sound-alike (any card) and/or own sentence («Разбор» of a hard word) */}
                            {/* «Пара-путаница»: the answer was another word from the learner's cards */}
                            {confusedWith && card.memoryAid?.confusion?.term !== confusedWith.originalTerm && (
                                <div className="space-y-2 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm dark:border-amber-800/60 dark:bg-amber-900/20">
                                    <p className="text-amber-900 dark:text-amber-100">↔ {tr('Похоже, вы спутали с', 'Looks like you mixed it up with')} <b>«{confusedWith.originalTerm}»</b> — {confusedWith.translation}</p>
                                    {onSaveAid && (
                                        <button onClick={(e) => { e.stopPropagation(); loadConfusion(confusedWith); }} disabled={aidLoading === 'confusion'}
                                            className="flex items-center gap-2 rounded-xl bg-amber-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-amber-700 disabled:opacity-60">
                                            {aidLoading === 'confusion' && <LoaderIcon className="h-3.5 w-3.5 animate-spin" />}
                                            {tr('Объяснить разницу', 'Explain the difference')}
                                        </button>
                                    )}
                                </div>
                            )}

                            {/* The learner's own hooks: sound-alike, own sentence («Разбор»), confused pair, word family */}
                            {(card.memoryAid?.scene || card.memoryAid?.sentence || card.memoryAid?.confusion || card.memoryAid?.family) && (
                                <div className="space-y-2.5 rounded-2xl border border-violet-100 bg-violet-50 p-4 text-sm dark:border-violet-900/50 dark:bg-violet-900/20">
                                    <div className="flex items-center justify-between gap-2">
                                        <p className="text-xs font-bold uppercase tracking-wider text-violet-600 dark:text-violet-400">🧠 {tr('Ваша зацепка', 'Your hook')}</p>
                                        {onSaveAid && card.memoryAid?.scene && (
                                            <button onClick={(e) => { e.stopPropagation(); setKeywordOpen(true); }} className="text-xs font-semibold text-violet-600 hover:underline dark:text-violet-300">
                                                {tr('Другое созвучие', 'Another one')}</button>
                                        )}
                                    </div>
                                    {card.memoryAid.scene && <p className="text-slate-700 dark:text-slate-200">{card.memoryAid.keyword && <b>≈ {card.memoryAid.keyword} · </b>}{card.memoryAid.scene}</p>}
                                    {card.memoryAid.sentence && (
                                        <p className="text-slate-700 dark:text-slate-200"><span className="font-serif text-base">{card.memoryAid.sentence.pt}</span>
                                            {card.memoryAid.sentence.ru && <span className="block text-xs text-slate-500 dark:text-slate-400">{card.memoryAid.sentence.ru}</span>}</p>
                                    )}
                                    {card.memoryAid.confusion && (
                                        <div className={`space-y-1 ${card.memoryAid.scene || card.memoryAid.sentence ? 'border-t border-violet-100 pt-2 dark:border-violet-900/50' : ''}`}>
                                            <p className="font-semibold text-slate-800 dark:text-slate-100">↔ {tr('Не путать с', 'Don\'t mix up with')} «{card.memoryAid.confusion.term}» — {card.memoryAid.confusion.translation}</p>
                                            <p className="text-slate-700 dark:text-slate-200">{card.memoryAid.confusion.difference}</p>
                                            {card.memoryAid.confusion.examples.map((ex, i) => (
                                                <p key={i} className="text-slate-700 dark:text-slate-200"><span className="font-serif">{ex.pt}</span>
                                                    {ex.ru && <span className="block text-xs text-slate-500 dark:text-slate-400">{ex.ru}</span>}</p>
                                            ))}
                                        </div>
                                    )}
                                    {card.memoryAid.family && (
                                        <div className={`space-y-1 ${card.memoryAid.scene || card.memoryAid.sentence || card.memoryAid.confusion ? 'border-t border-violet-100 pt-2 dark:border-violet-900/50' : ''}`}>
                                            <p className="font-semibold text-slate-800 dark:text-slate-100">🌳 {tr('Семья слова', 'Word family')}</p>
                                            <div className="flex flex-wrap gap-1.5">
                                                {card.memoryAid.family.words.map((w, i) => (
                                                    <span key={i} className="rounded-lg bg-white px-2 py-1 text-xs text-slate-700 shadow-sm dark:bg-slate-700 dark:text-slate-200">
                                                        <b>{w.pt}</b> — {w.ru}{knownTerms.has(stripArticle(w.pt.toLowerCase().trim())) && <span className="ml-1 text-emerald-600" title={tr('Уже в ваших карточках', 'Already in your cards')}>✓</span>}
                                                    </span>
                                                ))}
                                            </div>
                                            {card.memoryAid.family.cognates.length > 0 && (
                                                <p className="text-xs text-slate-600 dark:text-slate-300">{tr('Родственные:', 'Related:')} {card.memoryAid.family.cognates.map(c => `${c.word} (${c.lang})`).join(', ')}</p>
                                            )}
                                            {card.memoryAid.family.tip && <p className="text-xs text-slate-500 dark:text-slate-400">{card.memoryAid.family.tip}</p>}
                                        </div>
                                    )}
                                </div>
                            )}
                            {onSaveAid && (!card.memoryAid?.scene || !card.memoryAid?.family) && (
                                <div className="grid grid-cols-2 gap-2">
                                    {!card.memoryAid?.scene && (
                                        <button onClick={(e) => { e.stopPropagation(); setKeywordOpen(true); }}
                                            className={`${card.memoryAid?.family ? 'col-span-2' : ''} flex items-center justify-center gap-1.5 rounded-2xl border border-dashed border-violet-300 py-2.5 text-sm font-bold text-violet-700 hover:bg-violet-50 dark:border-violet-700 dark:text-violet-300 dark:hover:bg-violet-900/20`}>
                                            🧠 {tr('Созвучие', 'Sound-alike')}
                                        </button>
                                    )}
                                    {!card.memoryAid?.family && (
                                        <button onClick={(e) => { e.stopPropagation(); loadFamily(); }} disabled={aidLoading === 'family'}
                                            className={`${card.memoryAid?.scene ? 'col-span-2' : ''} flex items-center justify-center gap-1.5 rounded-2xl border border-dashed border-emerald-300 py-2.5 text-sm font-bold text-emerald-700 hover:bg-emerald-50 disabled:opacity-60 dark:border-emerald-700 dark:text-emerald-300 dark:hover:bg-emerald-900/20`}>
                                            {aidLoading === 'family' ? <LoaderIcon className="h-4 w-4 animate-spin" /> : '🌳'} {tr('Семья слова', 'Word family')}
                                        </button>
                                    )}
                                </div>
                            )}
                            {aidError && <p className="text-xs text-rose-600 dark:text-rose-400">{aidError}</p>}

                            {/* Definition (Portuguese) with an on-demand Russian translation */}
                            {card.definition && (
                                <div>
                                    <div className="flex items-center justify-between mb-2">
                                        <h4 className="text-xs font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider">{tr('Определение', 'Definition')}</h4>
                                        <button
                                            onClick={(e) => { e.stopPropagation(); toggleDefinitionRu(); }}
                                            disabled={definitionRu.loading}
                                            className={`flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-bold transition-colors ${definitionRu.shown ? 'bg-indigo-600 text-white' : 'bg-indigo-50 text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-900/30 dark:text-indigo-300'}`}
                                        >
                                            {definitionRu.loading ? <LoaderIcon className="h-3 w-3 animate-spin" /> : (lang === 'en' ? '🇬🇧' : '🇷🇺')} {definitionRu.shown ? tr('Скрыть перевод', 'Hide translation') : tr('Перевод', 'Translation')}
                                        </button>
                                    </div>
                                    <div className="bg-slate-50 dark:bg-slate-700/50 p-3 rounded-xl border border-slate-100 dark:border-slate-700">
                                        <p className="text-slate-700 dark:text-slate-300 leading-relaxed text-sm md:text-base italic">"{card.definition}"</p>
                                        {definitionRu.shown && definitionRu.text && (
                                            <p className="mt-2 border-t border-slate-200 pt-2 text-sm leading-relaxed text-slate-600 dark:border-slate-600 dark:text-slate-300">{definitionRu.text}</p>
                                        )}
                                        {definitionRu.error && <p className="mt-2 text-xs text-rose-500">{definitionRu.error}</p>}
                                    </div>
                                </div>
                            )}

                            {/* Context / Examples with Level Tabs */}
                            <div>
                                <div className="flex justify-between items-end mb-3">
                                    <h4 className="text-xs font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider">{tr('Пример контекста', 'Example in context')}</h4>
                                    {availableLevels.length > 1 && <div className="flex bg-slate-100 dark:bg-slate-700 p-0.5 rounded-lg">
                                        {availableLevels.map(lvl => (
                                            <button
                                                key={lvl}
                                                onClick={(e) => { e.stopPropagation(); setActiveLevel(lvl); }}
                                                className={`px-2 py-1 text-[10px] font-bold rounded-md transition-all ${activeLevel === lvl ? 'bg-white dark:bg-slate-600 shadow text-emerald-600 dark:text-emerald-400' : 'text-slate-400 dark:text-slate-400 hover:text-slate-600 dark:hover:text-slate-200'}`}
                                            >
                                                {lvl}
                                            </button>
                                        ))}
                                    </div>}
                                </div>

                                {currentExample ? (
                                    <div className="p-4 bg-emerald-50/50 dark:bg-emerald-900/10 rounded-2xl border border-emerald-100 dark:border-emerald-800/30 transition-all">
                                        <div className="flex justify-between items-start gap-3 mb-2">
                                            <p className="text-slate-800 dark:text-slate-200 font-serif text-lg leading-relaxed">
                                                {renderSentenceWithHighlights(currentExample)}
                                            </p>
                                            <button
                                                onClick={(e) => handleExampleAudio(currentExample.sentence, e)}
                                                disabled={playingTarget !== null}
                                                className="text-emerald-600 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-200 transition-opacity p-1 flex-shrink-0"
                                            >
                                                {playingTarget === 'example' ? <LoaderIcon className="w-5 h-5 animate-spin" /> : <VolumeIcon className="w-5 h-5 opacity-60 hover:opacity-100" />}
                                            </button>
                                        </div>
                                        <p className="text-slate-500 dark:text-slate-400 text-sm">{currentExample.translation}</p>
                                    </div>
                                ) : (
                                    <p className="text-sm text-slate-400 italic p-4">{tr('Пример для этого уровня не найден.', 'No example for this level.')}</p>
                                )}
                            </div>

                            {/* Lines from stories — separate from the level examples */}
                            {videoExamples.length > 0 && (
                                <div>
                                    <h4 className="text-xs font-bold text-slate-400 dark:text-slate-500 uppercase mb-2 tracking-wider">{tr('📖 Из истории', '📖 From a story')}</h4>
                                    {videoExamples.map((ex, i) => {
                                        const long = ex.sentence.length > 220;
                                        return (
                                            <div key={i} className="p-4 mb-2 bg-rose-50/50 dark:bg-rose-900/10 rounded-2xl border border-rose-100 dark:border-rose-800/30">
                                                <p className={`text-slate-800 dark:text-slate-200 font-serif leading-relaxed ${long && !showFullVideo ? 'line-clamp-3' : ''}`}>{ex.sentence.replace(/^\[?(\d{1,2}:)?\d{1,2}:\d{2}\]?\s*/, '')}</p>
                                                {long && (
                                                    <button onClick={(e) => { e.stopPropagation(); setShowFullVideo(v => !v); }} className="mt-1 text-xs font-bold text-slate-400 hover:text-slate-600">
                                                        {showFullVideo ? tr('Свернуть', 'Collapse') : tr('Показать полностью', 'Show in full')}
                                                    </button>
                                                )}
                                                {ex.translation && <p className="mt-1 text-slate-500 dark:text-slate-400 text-sm">{ex.translation}</p>}
                                                <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                                                    {ex.source?.title ? <>«{ex.source.title}»</> : null}
                                                </p>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}

                            {/* Grammar Notes */}
                            {card.grammarNotes && (
                                <div className="p-4 bg-amber-50 dark:bg-amber-900/20 rounded-2xl text-sm text-amber-900/80 dark:text-amber-100/80 border border-amber-100 dark:border-amber-800/30">
                                    <div className="flex items-center gap-2 mb-2 text-amber-600 dark:text-amber-400 font-bold uppercase text-xs">
                                        <BookIcon className="w-3 h-3" /> {tr('Грамматика', 'Grammar')}</div>
                                    <GrammarNote text={card.grammarNotes} />
                                </div>
                            )}

                            <div className="h-32"></div> {/* Bottom Spacer for buttons */}
                        </div>

                        {/* ACTION BUTTONS (Only on Back) */}
                        {isIntro && onIntro ? (
                        <div className="absolute bottom-0 left-0 w-full p-4 bg-white/95 dark:bg-slate-800/95 backdrop-blur border-t border-slate-100 dark:border-slate-700 shadow-[0_-4px_20px_rgba(0,0,0,0.05)]">
                            <p className="mb-2 text-center text-xs text-slate-400">{tr('Посмотрите, послушайте и запомните — через пару карточек проверим.', 'Look, listen and remember — we\'ll check in a couple of cards.')}</p>
                            <div className="grid grid-cols-2 gap-3">
                                <button onClick={() => onIntro(true)} title={tr('Слово уже знакомо — через пару карточек вспомните его сами, и оно уйдёт в повторение с большим интервалом', 'You already know it — recall it yourself in a couple of cards and it goes to reviews with a long interval')}
                                    className="py-3.5 font-bold rounded-2xl border border-slate-200 bg-slate-50 text-slate-600 transition-colors hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-700 dark:text-slate-200">
                                    {tr('Уже знаю', 'I know it')}
                                </button>
                                <button onClick={() => onIntro(false)} className="py-3.5 font-bold rounded-2xl bg-emerald-600 text-white transition-colors hover:bg-emerald-700">
                                    {tr('Запомнил →', 'Got it →')}
                                </button>
                            </div>
                            {onSkip && (
                                <button onClick={onSkip} className="mx-auto mt-2 block px-3 py-1 text-xs font-semibold text-slate-400 underline-offset-2 hover:text-slate-600 hover:underline dark:hover:text-slate-200">
                                    {tr('Не учить это слово', 'Don\'t learn this word')}
                                </button>
                            )}
                        </div>
                        ) : (
                        <div className="absolute bottom-0 left-0 w-full p-4 bg-white/95 dark:bg-slate-800/95 backdrop-blur border-t border-slate-100 dark:border-slate-700 grid grid-cols-2 gap-3 shadow-[0_-4px_20px_rgba(0,0,0,0.05)]">
                            {RATING_BUTTONS.map(({ rating, label, base, ring }) => (
                                <button
                                    key={rating}
                                    onClick={() => onResult(rating)}
                                    className={`py-3.5 font-bold rounded-2xl transition-colors border ${base} ${suggestedRating(answerResult) === rating ? `ring-2 ring-offset-2 dark:ring-offset-slate-800 ${ring}` : ''}`}
                                >
                                    {label}
                                </button>
                            ))}
                            {onSkip && (
                                <button onClick={(e) => { e.stopPropagation(); onSkip(); }} className="col-span-2 -mb-2 -mt-1 py-1 text-xs font-semibold text-slate-400 hover:text-slate-600 dark:hover:text-slate-200">
                                    ⏸ {tr('Не учить это слово', 'Don\'t learn this word')}
                                </button>
                            )}
                        </div>
                        )}
                    </div>
                )}
            </div>

            {/* Sound-alike hook for this word */}
            {keywordOpen && onSaveAid && (
                <div className="absolute inset-0 z-50 flex items-end justify-center bg-black/30 p-3 backdrop-blur-sm sm:items-center" onClick={(e) => { e.stopPropagation(); setKeywordOpen(false); }}>
                    <div className="max-h-full w-full max-w-md space-y-3 overflow-y-auto rounded-3xl bg-white p-5 shadow-2xl dark:bg-slate-800" onClick={e => e.stopPropagation()}>
                        <p className="text-[11px] font-bold uppercase tracking-widest text-violet-600 dark:text-violet-400">🧠 {tr('Созвучие', 'Sound-alike')}</p>
                        <p className="text-sm text-slate-500 dark:text-slate-400">{tr('Похожее по звучанию слово и смешная сценка со значением. Представьте её ярко — на 5 секунд.', 'A similar-sounding word and a funny scene with the meaning. Picture it vividly for 5 seconds.')}</p>
                        <div><p className="text-xl font-bold text-slate-800 dark:text-white">{card.originalTerm}</p><p className="text-slate-500 dark:text-slate-300">{card.translation}</p></div>
                        <KeywordPicker term={card.originalTerm} translation={card.translation}
                            avoid={card.memoryAid?.keyword ? [card.memoryAid.keyword] : []}
                            current={card.memoryAid?.scene ? { keyword: card.memoryAid.keyword || '', scene: card.memoryAid.scene } : undefined}
                            keepLabel={tr('Сохранить в карточку', 'Save to the card')} skipLabel={tr('Отмена', 'Cancel')}
                            onKeep={(hook) => {
                                setKeywordOpen(false);
                                if (!hook) return;
                                const { skipped: _skipped, ...rest } = card.memoryAid || { at: 0 };
                                onSaveAid({ ...rest, keyword: hook.keyword || undefined, scene: hook.scene, at: Date.now() });
                            }} />
                    </div>
                </div>
            )}

            {/* Pattern Explanation Popup */}
            {selectedPattern && (
                <div
                    className="absolute inset-0 z-50 bg-black/30 backdrop-blur-sm flex items-end sm:items-center justify-center p-4 animate-in fade-in duration-200"
                    onClick={(e) => { e.stopPropagation(); setSelectedPattern(null); }}
                >
                    <div
                        className="bg-white dark:bg-slate-800 w-full max-w-sm p-6 rounded-2xl shadow-2xl animate-in slide-in-from-bottom-10 sm:zoom-in duration-300 border border-slate-100 dark:border-slate-700"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="flex justify-between items-start mb-3">
                            <h4 className="font-bold text-indigo-700 dark:text-indigo-300 text-xl">{selectedPattern.target}</h4>
                            <button onClick={() => setSelectedPattern(null)} className="p-1 bg-slate-100 dark:bg-slate-700 rounded-full hover:bg-slate-200 dark:hover:bg-slate-600 text-slate-500 dark:text-slate-400"><XIcon className="w-5 h-5" /></button>
                        </div>
                        <p className="text-slate-700 dark:text-slate-300 leading-relaxed text-base">{selectedPatternExplanation || selectedPattern.explanation}</p>
                    </div>
                </div>
            )}

            {/* Conjugation Modal */}
            {showConjugation && card.conjugation?.isVerb && (
                <div
                    className="absolute inset-0 z-50 bg-white dark:bg-slate-800 flex flex-col animate-in slide-in-from-bottom duration-300"
                    onClick={(e) => e.stopPropagation()}
                >
                    <div className="p-4 border-b border-slate-100 dark:border-slate-700 flex justify-between items-center bg-slate-50 dark:bg-slate-800">
                        <h3 className="font-bold text-slate-800 dark:text-white flex items-center gap-2"><GridIcon className="w-5 h-5 text-indigo-600 dark:text-indigo-400" /> {tr('Спряжение', 'Conjugation')}</h3>
                        <button onClick={() => setShowConjugation(false)} className="p-2 bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-full text-slate-500 dark:text-slate-400"><XIcon className="w-5 h-5" /></button>
                    </div>

                    <div className="p-4">
                        <select
                            value={conjugationTense}
                            onChange={(e) => setConjugationTense(e.target.value as Tense)}
                            className="w-full p-3 rounded-xl border border-indigo-100 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-900/20 text-indigo-900 dark:text-indigo-200 font-bold mb-6 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        >
                            <option value="presente">{tr('Presente (Настоящее)', 'Presente (present)')}</option>
                            <option value="perfeito">{tr('Pretérito Perfeito (Прош. сов.)', 'Pretérito Perfeito (simple past)')}</option>
                            <option value="imperfeito">{tr('Pretérito Imperfeito (Прош. несов.)', 'Pretérito Imperfeito (imperfect)')}</option>
                            <option value="futuro">{tr('Futuro (Будущее)', 'Futuro (future)')}</option>
                        </select>

                        <div className="space-y-4">
                            {['eu', 'tu', 'ele', 'nos', 'eles'].map((pronoun) => (
                                <div key={pronoun} className="flex items-center justify-between p-3 bg-white dark:bg-slate-700/50 border border-slate-100 dark:border-slate-600 rounded-xl shadow-sm">
                                    <span className="text-slate-400 dark:text-slate-500 font-medium w-12">{pronoun === 'nos' ? 'nós' : pronoun}</span>
                                    <span className="text-slate-800 dark:text-slate-200 font-bold text-lg">
                                        {conjugationForm(conjugationTense, pronoun)}
                                    </span>
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
            )}

            {/* Pronunciation Practice Modal */}
            {showPronunciationMode && (
                <PronunciationModal
                    position="absolute"
                    items={[pronunciationTarget === 'word'
                        ? { text: card.originalTerm, sub: card.translation }
                        : { text: currentExample?.sentence || '' }]}
                    onClose={() => setShowPronunciationMode(false)}
                />
            )}
        </div>
    );
};

export default FlashcardView;
