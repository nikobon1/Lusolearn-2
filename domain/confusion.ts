import { Flashcard } from '../types';
import { Exercise, stripArticle } from './reviewExercise';

const key = (s: string) => stripArticle(s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[.,!?¿¡;:"«»()…]/g, '').replace(/\s+/g, ' ').trim());

/**
 * «Пара-путаница»: a wrong answer that is another word from the learner's own cards.
 * Typed/spoken answers are matched by the Portuguese term, a picked choice option by its translation.
 */
export const findConfusedCard = (
    result: { verdict: string; given: string } | null | undefined,
    exercise: Exercise,
    card: Flashcard,
    cards: Flashcard[] = [],
): Flashcard | null => {
    if (!result || result.verdict !== 'wrong' || !result.given.trim()) return null;
    const given = key(result.given);
    if (!given) return null;
    const byTranslation = exercise.type === 'choice';
    const own = key(byTranslation ? card.translation : card.originalTerm);
    if (given === own) return null;
    return cards.find(c => c.id !== card.id && key(byTranslation ? c.translation : c.originalTerm) === given
        && key(c.originalTerm) !== key(card.originalTerm)) || null;
};
