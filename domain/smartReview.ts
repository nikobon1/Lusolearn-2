import type { Flashcard } from '../types';
import { getDueReviews, getNewCards, interleave, isDue, isNewCard, uniqueByTerm, PORTION_SIZE } from './dailyPlan';
import type { NewOrder } from './dailyPlan';
import { retrievability } from './fsrs';
import { HARD_AFTER } from './memoryAid';

/** Words recalled with at least this chance are left alone: reviewing them now would be wasted time */
export const SOLID_RECALL = 0.95;
/** Hard words count as this much weaker when choosing what to review early */
const HARD_BONUS = 0.1;
/** New words in one portion, only when nothing is due */
const NEW_PER_PORTION = 4;

export interface SmartOptions {
    misses?: Map<string, number>;
    ranks?: Map<string, number> | null;
    newOrder?: NewOrder;
    /** New words still allowed today by the plan */
    newLimit?: number;
    exclude?: Set<string>;
    now?: number;
    size?: number;
}

/**
 * «Умное повторение» of a word list: what's due first (forgotten-today and most overdue first),
 * then the words most likely to be forgotten soon (lowest predicted recall, hard words first),
 * and a few new words by frequency only when nothing is due. Every answer is a real review.
 */
export const buildSmartQueue = (cards: Flashcard[], opts: SmartOptions = {}): Flashcard[] => {
    const { misses, ranks, newOrder, newLimit = NEW_PER_PORTION, exclude = new Set(), now = Date.now(), size = PORTION_SIZE } = opts;
    const pool = cards.filter(c => !exclude.has(c.id));
    const forgot = (c: Flashcard) => Math.max(misses?.get(c.id) || 0, c.fsrs?.lapses ?? 0);

    const due = getDueReviews(pool, now);
    let reviews = due.slice(0, size);

    if (reviews.length < size) {
        const soon = pool
            .filter(c => !isNewCard(c) && !isDue(c, now))
            .map(c => ({ c, score: retrievability(c, now) - (forgot(c) >= HARD_AFTER ? HARD_BONUS : 0) }))
            .filter(x => x.score < SOLID_RECALL)
            .sort((a, b) => a.score - b.score)
            .map(x => x.c);
        reviews = [...reviews, ...soon.slice(0, size - reviews.length)];
    }

    const fresh = due.length === 0
        ? getNewCards(pool, newOrder, ranks).slice(0, Math.max(0, Math.min(NEW_PER_PORTION, newLimit)))
        : [];
    return uniqueByTerm(interleave(reviews, fresh)).slice(0, size);
};

/** How many words a portion would hold right now (for the button) */
export const smartQueueSize = (cards: Flashcard[], opts: SmartOptions = {}) => buildSmartQueue(cards, opts).length;
