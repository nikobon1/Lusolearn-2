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
    if (!aid || aid.scene || aid.sentence) return !aid;
    if (!aid.skipped) return true; // only other additions (pair, family, own translation) — «Разбор» not done yet
    return now - aid.at > SKIP_PAUSE_DAYS * DAY;
};
