import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Flashcard } from '../types';
import { TrophyIcon, HomeIcon, CheckCircleIcon } from './Icons';
import FlashcardView from './FlashcardView';
import MemoryAidView from './MemoryAidView';
import { MemoryAid } from '../types';
import { needsMemoryAid } from '../domain/memoryAid';
import { regenerateMissingImages } from '../services/images';
import { isTemplateCard, templateScene } from '../shared/imageStyle';
import { updateFlashcardMemoryAid, updateFlashcardSrs, updateFlashcardTranslation } from '../services/repositories/flashcardsRepository';
import { CefrLevel, Exercise, buildChoice, chooseExercise } from '../domain/reviewExercise';
import { ReviewOutcome, ReviewRating, getReviewOutcome } from '../domain/srs';
import { PORTION_SIZE, isNewCard, uniqueByTerm } from '../domain/dailyPlan';
import { normalizeTerm } from '../shared/wordKeys';

import { lang, tr } from '../lib/i18n';
interface StudyContainerProps {
    cards: Flashcard[];
    onComplete: () => void;
    /** «Дальше по занятию» instead of «На главную» (inside the «Заниматься» flow) */
    nextLabel?: string;
    onUpdateCard: (card: Flashcard) => void;
    onProgress: (amount: number) => void;
    /** Called for every rating (daily progress + review log). */
    onReviewed?: (event: { card: Flashcard; rating: ReviewRating; wasNew: boolean; attempt: number; exercise?: string; outcome: ReviewOutcome }) => void;
    /** Rest of today's plan not yet in this session; used to keep the session going. */
    getMoreCards?: (excludeIds: Set<string>) => Flashcard[];
    /** Extra due cards beyond today's plan (offered when the plan is done). */
    getExtraCards?: (excludeIds: Set<string>) => Flashcard[];
    /** Label of the «more» button on the finish screen (default: «Ещё N сверх плана») */
    extraLabel?: string;
    /** Learner's level for gap-fill sentences */
    level?: CefrLevel;
    /** Free practice: nothing is saved (schedule, plan, log, XP stay untouched) */
    practice?: boolean;
    /** Opened from the card list: show the card itself (word, picture → flip), not an exercise */
    showCardFirst?: boolean;
    /** All the learner's cards — wrong options for the first check of a new word */
    distractorPool?: Flashcard[];
    userId?: string;
    /** «Не учить»: put the word on pause (kept, but out of plans and reviews) */
    onSetPaused?: (ids: string[], paused: boolean) => Promise<void>;
    /** Misses per card so far (first showings only): a word missed again past the limit gets a «Разбор» */
    missCounts?: Map<string, number>;
}

/** A card answered "again" comes back after this many other cards in the same session. */
const RELEARN_GAP = 4;
const MAX_RELEARN_ATTEMPTS = 2;

interface QueueItem {
    card: Flashcard;
    attempt: number;
    /**
     * New word: first a card to get to know it, a few cards later a check.
     * quiz — after «Запомнил»: pick the translation;
     * verify — after «Уже знаю»: recall the word yourself from the translation. Only a correct answer
     * sends it to the long interval; a miss makes it an ordinary new word.
     */
    stage?: 'intro' | 'quiz' | 'verify' | 'aid';
    /** «Разбор»: how many times the word has been missed (for the message) */
    misses?: number;
}

/** The check of a new word comes after this many other cards. */
const INTRO_GAP = 2;

const pluralCards = (n: number) => {
    if (lang === 'en') return n === 1 ? 'card' : 'cards';
    const mod10 = n % 10;
    const mod100 = n % 100;
    if (mod10 === 1 && mod100 !== 11) return tr('карточка', 'card');
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return tr('карточки', 'cards');
    return tr('карточек', 'cards');
};

const StudyContainer: React.FC<StudyContainerProps> = ({
    cards, onComplete, nextLabel, onUpdateCard, onProgress, onReviewed, getMoreCards, getExtraCards, extraLabel, level = 'A1' as CefrLevel, practice = false, userId, showCardFirst = false, distractorPool = [], onSetPaused, missCounts
}) => {
    const toItem = (card: Flashcard): QueueItem => ({
        card, attempt: 0,
        stage: showCardFirst ? undefined : isNewCard(card) ? 'intro' : undefined,
    });
    const [queue, setQueue] = useState<QueueItem[]>(() => cards.map(toItem));
    const [currentIndex, setCurrentIndex] = useState(0);
    const [phase, setPhase] = useState<'card' | 'checkpoint' | 'finished'>('card');
    const [rated, setRated] = useState(0);
    const [stats, setStats] = useState({ reviews: 0, fresh: 0, relearned: 0 });
    const [extraAvailable, setExtraAvailable] = useState(0);
    // Free practice: first-attempt results per card (true = remembered)
    const [practiceResults, setPracticeResults] = useState<Map<string, boolean>>(new Map());

    const current = queue[currentIndex];
    const exercise: Exercise = useMemo(() => {
        if (!current || showCardFirst) return { type: 'recognition' };
        if (current.stage === 'intro') return { type: 'intro' };
        if (current.stage === 'verify') return { type: 'production' };
        if (current.stage === 'quiz') return buildChoice(current.card, [...distractorPool, ...queue.map(q => q.card)]) ?? { type: 'recognition' };
        return chooseExercise(current.card, current.attempt, Date.now(), level);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [current, level, showCardFirst]);

    /**
     * After the intro card a check comes a few cards later (not right away — then it would test
     * only what was on the screen a second ago): «Запомнил» → pick the translation,
     * «Уже знаю» → recall the word yourself.
     */
    const handleIntro = (known: boolean) => {
        const insertAt = currentIndex + 1 + Math.min(INTRO_GAP, queue.length - currentIndex - 1);
        const check: QueueItem = { card: current.card, attempt: 0, stage: known ? 'verify' : 'quiz' };
        setQueue([...queue.slice(0, insertAt), check, ...queue.slice(insertAt)]);
        setCurrentIndex(i => i + 1);
    };

    /** «Разбор» finished or skipped: save the hook on the card, then the usual exercise for this word */
    /** «Разбор» finished or skipped: save the hook on the card; the word's repeat later in the session shows it on the back */
    const handleAid = (aid: MemoryAid) => {
        const nextQueue = withAid(queue.filter((_, i) => i !== currentIndex), current.card, aid);
        setQueue(nextQueue);
        if (currentIndex >= nextQueue.length) finish(nextQueue);
    };

    /** Saves the hook on the card (app state + database) and on every copy of it in the queue */
    const withAid = (q: QueueItem[], card: Flashcard, aid: MemoryAid): QueueItem[] => {
        onUpdateCard({ ...card, memoryAid: aid });
        if (userId && userId !== 'offline') {
            updateFlashcardMemoryAid(card.id, aid).then(({ error }) => { if (error) console.error('Failed to save memory aid:', error); });
        }
        return q.map(item => (item.card.id === card.id ? { ...item, card: { ...item.card, memoryAid: aid } } : item));
    };
    /** Sound-alike made from a card's back (any word, not only hard ones) */
    const saveAid = (aid: MemoryAid) => setQueue(withAid(queue, current.card, aid));

    // Phrase-template cards were added without a picture: draw one in the background (a few cards ahead)
    const queueRef = useRef(queue);
    queueRef.current = queue;
    const imageTried = useRef(new Set<string>());
    useEffect(() => {
        const ahead = queue.slice(currentIndex, currentIndex + 4).map(q => q.card)
            .filter((c, i, arr) => arr.findIndex(x => x.id === c.id) === i && isTemplateCard(c) && !c.imageUrl && !imageTried.current.has(c.id));
        if (!ahead.length) return;
        ahead.forEach(c => imageTried.current.add(c.id));
        regenerateMissingImages(
            ahead.map(c => ({ ...c, imagePrompt: c.imagePrompt || templateScene(c) })),
            () => {},
            (cardId, imageUrl) => {
                const card = queueRef.current.find(q => q.card.id === cardId)?.card;
                if (card) onUpdateCard({ ...card, imageUrl });
                setQueue(q => q.map(item => (item.card.id === cardId ? { ...item, card: { ...item.card, imageUrl } } : item)));
            },
        ).catch(error => console.warn('Template pictures failed:', error));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [queue, currentIndex]);

    /** «✏️ Исправить перевод» on the card's back; the first translation is kept to bring it back */
    const saveTranslation = (translation: string) => {
        const card = current.card;
        const original = card.memoryAid?.originalTranslation ?? card.translation;
        const { originalTranslation: _o, ...restAid } = card.memoryAid || { at: Date.now() };
        const aid: MemoryAid = translation === original ? restAid : { ...restAid, originalTranslation: original };
        const updated = { ...card, translation, memoryAid: aid };
        onUpdateCard(updated);
        if (userId && userId !== 'offline') {
            updateFlashcardTranslation(card.id, translation).then(({ error }) => { if (error) console.error('Failed to save translation:', error); });
            updateFlashcardMemoryAid(card.id, aid).then(({ error }) => { if (error) console.error('Failed to save memory aid:', error); });
        }
        setQueue(queue.map(item => (item.card.id === card.id ? { ...item, card: { ...item.card, translation, memoryAid: aid } } : item)));
    };

    /** «Не учить»: the word goes on pause and leaves this session; nothing is rated */
    const handleSkip = () => {
        const id = current.card.id;
        void onSetPaused?.([id], true);
        let nextQueue = [...queue.slice(0, currentIndex), ...queue.slice(currentIndex + 1).filter(item => item.card.id !== id)];
        if (!practice && currentIndex >= nextQueue.length) {
            const sessionTerms = new Set<string>(nextQueue.map(item => normalizeTerm(item.card.originalTerm)));
            const ids = seenIds(nextQueue); ids.add(id);
            const more = uniqueByTerm(getMoreCards?.(ids) ?? [], sessionTerms);
            nextQueue = [...nextQueue, ...more.map(toItem)];
        }
        setQueue(nextQueue);
        if (currentIndex >= nextQueue.length) finish(nextQueue);
    };

    const seenIds = (q: QueueItem[]) => new Set(q.map(item => item.card.id));

    const finish = (q: QueueItem[]) => {
        setExtraAvailable(practice ? 0 : getExtraCards?.(seenIds(q)).length ?? 0);
        setPhase('finished');
    };

    const handleResult = async (answered: ReviewRating) => {
        // «Уже знаю» confirmed: recalled → the long interval; with effort → an ordinary one; missed → learn it as new
        const rating: ReviewRating = current.stage === 'verify'
            ? (answered === 'good' || answered === 'easy' ? 'easy' : answered === 'hard' ? 'good' : 'again')
            : answered;
        const currentCard = current.card;
        const wasNew = current.attempt === 0 && isNewCard(currentCard);
        const outcome = getReviewOutcome(currentCard, rating);

        const updatedCard = {
            ...currentCard,
            interval: outcome.interval,
            nextReviewDate: outcome.nextReviewDate,
            easeFactor: outcome.easeFactor,
            difficulty: outcome.difficulty,
            fsrs: outcome.fsrs ?? currentCard.fsrs,
        };

        if (practice) {
            // Free practice: remember the first answer per card for the summary, save nothing
            if (current.attempt === 0) {
                setPracticeResults(prev => new Map(prev).set(currentCard.id, rating === 'good' || rating === 'easy'));
            }
        } else {
            onUpdateCard(updatedCard);
            if (outcome.countsAsSuccess) onProgress(1);
            onReviewed?.({ card: currentCard, rating, wasNew, attempt: current.attempt, exercise: exercise.type, outcome });
            if (current.attempt === 0) {
                setStats(s => wasNew ? { ...s, fresh: s.fresh + 1 } : { ...s, reviews: s.reviews + 1 });
            }
        }

        if (!practice && userId && userId !== 'offline') {
            updateFlashcardSrs(
                currentCard.id,
                outcome.interval,
                outcome.nextReviewDate,
                outcome.easeFactor,
                outcome.difficulty,
                outcome.fsrs
            ).then(({ error }) => {
                if (error) console.error('Failed to update card SRS:', error);
            });
        }

        // Forgotten card: show it again a few cards later in this session
        let nextQueue = queue;
        // Never right after itself: at least one other card in between. If nothing else is left,
        // it isn't repeated now — it comes back in ~10 minutes through today's plan.
        const othersLeft = queue.slice(currentIndex + 1).filter(item => item.card.id !== currentCard.id).length;
        if (rating === 'again' && current.attempt < MAX_RELEARN_ATTEMPTS && othersLeft > 0) {
            const insertAt = currentIndex + 1 + Math.min(RELEARN_GAP, queue.length - currentIndex - 1);
            // In practice the card keeps its real state; in a real session it carries the new schedule
            const again = practice ? currentCard : updatedCard;
            nextQueue = [...queue.slice(0, insertAt), { card: again, attempt: current.attempt + 1 }, ...queue.slice(insertAt)];
            setStats(s => ({ ...s, relearned: s.relearned + 1 }));
        }

        // A word that won't stick, missed once more: right now a «Разбор» (sound-alike, own sentence) instead of
        // just one more identical repetition. Only after the attempt to recall — trying first helps memory too.
        const misses = (missCounts?.get(currentCard.id) || 0) + 1;
        if (rating === 'again' && current.attempt === 0 && !showCardFirst && needsMemoryAid(updatedCard, misses)) {
            nextQueue = [...nextQueue.slice(0, currentIndex + 1), { card: updatedCard, attempt: current.attempt, stage: 'aid', misses: Math.max(misses, updatedCard.fsrs?.lapses ?? 0) }, ...nextQueue.slice(currentIndex + 1)];
        }

        // Queue ran out: continue with the rest of today's plan
        if (!practice && currentIndex >= nextQueue.length - 1) {
            // skip duplicates of words already in this session (same word added twice to the deck)
            const sessionTerms = new Set<string>(nextQueue.map(item => normalizeTerm(item.card.originalTerm)));
            const more = uniqueByTerm(getMoreCards?.(seenIds(nextQueue)) ?? [], sessionTerms);
            nextQueue = [...nextQueue, ...more.map(toItem)];
        }
        setQueue(nextQueue);

        const nextRated = rated + 1;
        setRated(nextRated);

        if (currentIndex >= nextQueue.length - 1) {
            finish(nextQueue);
            return;
        }
        setCurrentIndex(i => i + 1);
        if (!practice && nextRated % PORTION_SIZE === 0) setPhase('checkpoint');
    };

    const startExtra = () => {
        const extra = getExtraCards?.(seenIds(queue)) ?? [];
        if (extra.length === 0) return;
        setQueue(q => [...q, ...extra.map(toItem)]);
        setCurrentIndex(queue.length);
        setPhase('card');
    };

    const retryHard = () => {
        const hardIds = new Set([...practiceResults.entries()].filter(([, ok]) => !ok).map(([id]) => id));
        const hard = queue.filter((item, i, arr) => item.attempt === 0 && hardIds.has(item.card.id) && arr.findIndex(x => x.card.id === item.card.id) === i);
        if (hard.length === 0) return;
        setQueue(hard.map(item => ({ card: item.card, attempt: 0 })));
        setPracticeResults(new Map());
        setCurrentIndex(0);
        setRated(0);
        setPhase('card');
    };

    const remainingInQueue = queue.length - currentIndex;
    // Progress of the current portion: real number of cards (e.g. 0/7), not the portion's maximum of 20.
    // Grows if a forgotten card is queued again.
    const portionDone = rated % PORTION_SIZE;
    const portionTotal = Math.min(PORTION_SIZE, portionDone + remainingInQueue);
    const studiedTotal = stats.reviews + stats.fresh;

    const StatLine = () => (
        <p className="mb-8 max-w-xs text-slate-500 dark:text-slate-400">
            {tr('Повторено:', 'Reviewed:')} <b className="text-slate-700 dark:text-slate-200">{stats.reviews}</b> {tr('· новых:', '· new:')} <b className="text-slate-700 dark:text-slate-200">{stats.fresh}</b>
            {stats.relearned > 0 && <> {tr('· вернулись к трудным:', '· back to hard ones:')} {stats.relearned}</>}
        </p>
    );

    if (phase === 'checkpoint') {
        return (
            <div className="relative flex h-full flex-col items-center justify-center rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-xl dark:border-slate-700 dark:bg-slate-800 md:mx-auto md:h-[28rem] md:w-96">
                <div className="mb-6 flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100 text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-400">
                    <CheckCircleIcon className="h-8 w-8" />
                </div>
                <h2 className="mb-2 text-2xl font-bold text-slate-800 dark:text-white">{tr('Порция готова!', 'Batch done!')}</h2>
                <StatLine />
                <p className="-mt-6 mb-8 text-sm text-slate-400">
                    {tr('Осталось в плане на сегодня:', 'Left in today\'s plan:')} {remainingInQueue} {pluralCards(remainingInQueue)}
                </p>
                <div className="flex w-full max-w-xs flex-col gap-2">
                    <button onClick={() => setPhase('card')} className="rounded-xl bg-emerald-600 px-6 py-3 font-bold text-white hover:bg-emerald-700">
                        {tr('Продолжить', 'Continue')}</button>
                    <button onClick={onComplete} className="rounded-xl bg-slate-100 px-6 py-3 font-semibold text-slate-600 hover:bg-slate-200 dark:bg-slate-700 dark:text-slate-300">
                        {tr('Закончить пока', 'Stop for now')}</button>
                </div>
            </div>
        );
    }

    if (phase === 'finished' && practice) {
        const total = practiceResults.size;
        const remembered = [...practiceResults.values()].filter(Boolean).length;
        const hardCount = total - remembered;
        return (
            <div className="relative flex h-full flex-col items-center justify-center rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-xl dark:border-slate-700 dark:bg-slate-800 md:mx-auto md:h-[28rem] md:w-96">
                <div className="mb-6 flex h-20 w-20 items-center justify-center rounded-full bg-sky-100 text-sky-600 dark:bg-sky-900/30 dark:text-sky-300">
                    <TrophyIcon className="h-10 w-10" />
                </div>
                <h2 className="mb-2 text-2xl font-bold text-slate-800 dark:text-white">{tr('Тренировка завершена', 'Practice finished')}</h2>
                <p className="mb-1 text-slate-600 dark:text-slate-300">{tr('Вспомнили сразу:', 'Remembered right away:')} <b>{remembered}</b> {tr('из', 'of')} <b>{total}</b></p>
                <p className="mb-8 text-xs text-slate-400">{tr('Расписание повторений не изменилось', 'Your review schedule hasn\'t changed')}</p>
                <div className="flex w-full max-w-xs flex-col gap-2">
                    {hardCount > 0 && (
                        <button onClick={retryHard} className="rounded-xl bg-sky-600 px-6 py-3 font-bold text-white hover:bg-sky-700">
                            {tr('Повторить трудные ·', 'Practise the hard ones ·')} {hardCount}
                        </button>
                    )}
                    <button onClick={onComplete} className="flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-6 py-3 font-semibold text-white hover:bg-slate-800 dark:bg-slate-700 dark:hover:bg-slate-600">
                        {nextLabel ? <>{nextLabel} →</> : <><HomeIcon className="h-5 w-5" /> {tr('На главную', 'Home')}</>}</button>
                </div>
            </div>
        );
    }

    if (phase === 'finished') {
        return (
            <div className="relative flex h-full flex-col items-center justify-center rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-xl dark:border-slate-700 dark:bg-slate-800 md:mx-auto md:h-[28rem] md:w-96">
                <div className="mb-6 flex h-20 w-20 items-center justify-center rounded-full bg-emerald-100 text-emerald-600 animate-bounce dark:bg-emerald-900/30 dark:text-emerald-400">
                    <TrophyIcon className="h-10 w-10" />
                </div>
                <h2 className="mb-2 text-2xl font-bold text-slate-800 dark:text-white">
                    {getMoreCards ? tr('План на сегодня выполнен!', 'Today\'s plan is done!') : tr('Сессия завершена!', 'Session complete!')}
                </h2>
                {studiedTotal > 0 ? <StatLine /> : <p className="mb-8 text-slate-500">{tr('Отличная работа!', 'Great job!')}</p>}
                <div className="flex w-full max-w-xs flex-col gap-2">
                    {extraAvailable > 0 && (
                        <button onClick={startExtra} className="rounded-xl bg-emerald-50 px-6 py-3 font-bold text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-900/30 dark:text-emerald-300">
                            {extraLabel ? `${extraLabel} · ${Math.min(extraAvailable, PORTION_SIZE)}` : <>{tr('Ещё', 'Another')} {Math.min(extraAvailable, PORTION_SIZE)} {tr('сверх плана', 'beyond the plan')}</>}</button>
                    )}
                    <button
                        onClick={onComplete}
                        className="flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-6 py-3 font-semibold text-white transition-colors hover:bg-slate-800 dark:bg-emerald-600 dark:hover:bg-emerald-700"
                    >
                        {nextLabel ? <>{nextLabel} →</> : <><HomeIcon className="h-5 w-5" /> {tr('На главную', 'Home')}</>}</button>
                </div>
            </div>
        );
    }

    return (
        <div className="flex h-full w-full max-w-md flex-col md:h-auto md:max-h-[85vh] md:max-w-lg md:aspect-[3/4] lg:max-w-xl">
            {practice && (
                <p className="mb-2 rounded-lg bg-sky-50 px-3 py-1.5 text-center text-xs font-bold text-sky-700 dark:bg-sky-900/30 dark:text-sky-300">
                    {tr('Свободная тренировка · расписание не меняется', 'Free practice · the schedule doesn\'t change')}</p>
            )}
            <div className="mb-2 flex items-center gap-3 px-1">
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                    <div className={`h-full rounded-full transition-all ${practice ? 'bg-sky-500' : 'bg-emerald-500'}`} style={{ width: `${practice ? (currentIndex / Math.max(queue.length, 1)) * 100 : (portionDone / Math.max(portionTotal, 1)) * 100}%` }} />
                </div>
                <span className="text-xs font-bold text-slate-400">{practice ? `${currentIndex}/${queue.length}` : `${portionDone}/${portionTotal}`}</span>
            </div>
            <div className="min-h-0 flex-1">
                {current.stage === 'aid' ? (
                    <MemoryAidView key={`aid-${current.card.id}`} card={current.card} misses={current.misses ?? 4} onDone={handleAid} />
                ) : (
                <FlashcardView
                    key={`${current.card.id}-${current.attempt}-${current.stage || ''}`}
                    card={current.card}
                    exercise={exercise}
                    onResult={handleResult}
                    onIntro={handleIntro}
                    onSkip={onSetPaused && !practice ? handleSkip : undefined}
                    synonymPool={distractorPool}
                    onBack={onComplete}
                    onUpdate={onUpdateCard}
                    onSaveAid={saveAid}
                    onSaveTranslation={saveTranslation}
                />
                )}
            </div>
        </div>
    );
};

export default StudyContainer;
