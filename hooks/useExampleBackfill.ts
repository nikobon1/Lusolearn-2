import { useEffect, useRef, type Dispatch, type SetStateAction } from 'react';
import { Flashcard } from '../types';
import { fillMissingExamples } from '../services/wordEntries';
import { updateFlashcardExamples } from '../services/repositories/flashcardsRepository';
import { isAiAccountError } from '../services/client';

/**
 * Cards created while card details had only 2 examples (A1 + B1) get the missing A2 and B2 examples,
 * once, quietly in the background. The shared word entries are completed along the way.
 */
const isTwoExampleCard = (card: Flashcard) => {
    const levels = (card.examples || []).filter(ex => !ex.source).map(ex => ex.level).sort().join(',');
    return levels === 'A1,B1';
};

export const useExampleBackfill = (cards: Flashcard[], setCards: Dispatch<SetStateAction<Flashcard[]>>, userId: string | undefined, ready: boolean) => {
    const started = useRef(false);
    useEffect(() => {
        if (!ready || started.current || !userId || userId === 'offline') return;
        const todo = cards.filter(isTwoExampleCard);
        if (todo.length === 0) return;
        started.current = true;
        (async () => {
            for (const card of todo) {
                try {
                    const examples = (await fillMissingExamples(card.originalTerm, card.translation, card.examples)) as Flashcard['examples'];
                    if (examples.filter(ex => !ex.source).length <= 2) continue;
                    const { error } = await updateFlashcardExamples(card.id, examples);
                    if (error) { console.error('[examples] save failed', error); continue; }
                    setCards(prev => prev.map(c => (c.id === card.id ? { ...c, examples } : c)));
                } catch (error) {
                    console.error('[examples] fill failed', card.originalTerm, error);
                    if (isAiAccountError(error)) return;
                }
            }
        })();
    }, [ready, userId, cards, setCards]);
};
