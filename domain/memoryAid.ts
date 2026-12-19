import type { Flashcard } from '../types';
import type { ReviewRecord } from './stats';

/** A word is «hard» after this many misses: more of the same repetitions rarely help, a different way in does */
export const HARD_AFTER = 4;
/** «Разбор» skipped entirely: offered again after this long */
const SKIP_PAUSE_DAYS = 30;
const DAY = 86_400_000;

/** Misses per card: «Не вспомнил» on the first showing in a session (repeats in the same session don't count) */
export const missCounts = (records: ReviewRecord[]): Map<string, number> => {
    const misses = new Map<string, number>();
    for (const r of records) if (r.rating === 'again' && r.attempt === 0) misses.set(r.cardId, (misses.get(r.cardId) || 0) + 1);
    return misses;
};

export const isHardCard = (card: Flashcard, misses: number): boolean =>
    Math.max(misses, card.fsrs?.lapses ?? 0) >= HARD_AFTER;

/** Hard and without a «Разбор» yet (or skipped long enough ago) */
export const needsMemoryAid = (card: Flashcard, misses: number, now = Date.now()): boolean => {
    if (!isHardCard(card, misses)) return false;
    const aid = card.memoryAid;
    if (!aid) return true;
    return !!aid.skipped && now - aid.at > SKIP_PAUSE_DAYS * DAY;
};

/** Cards that need a «Разбор» now → how many times each was missed (for the message) */
export const cardsNeedingAid = (records: ReviewRecord[], cards: Flashcard[], now = Date.now()): Map<string, number> => {
    const misses = missCounts(records);
    const out = new Map<string, number>();
    for (const c of cards) {
        const n = misses.get(c.id) || 0;
        if (needsMemoryAid(c, n, now)) out.set(c.id, Math.max(n, c.fsrs?.lapses ?? 0));
    }
    return out;
};
