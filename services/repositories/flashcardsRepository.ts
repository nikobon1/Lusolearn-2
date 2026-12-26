import { Difficulty, Flashcard } from '../../types';
import type { FsrsState } from '../../domain/fsrs';
import { supabase } from '../supabase';

/** Set once the database reports that flashcards.difficulty doesn't exist (migration not applied yet). */
let difficultyColumnMissing = false;
/** Same for flashcards.fsrs (migration 20261130_fsrs.sql). */
let fsrsColumnMissing = false;

const isMissingColumn = (error: { code?: string; message?: string } | null) =>
    !!error && (error.code === 'PGRST204' || error.code === '42703' || /difficulty/i.test(error.message || '') && /column/i.test(error.message || ''));

/**
 * Saves a card's schedule. If the `difficulty` column is missing, the whole update used to be
 * rejected (schedules were never saved); now it retries without that field.
 */
export const updateFlashcardSrs = async (
    cardId: string,
    interval: number,
    nextReviewDate: number,
    easeFactor: number,
    difficulty: Difficulty,
    fsrs?: FsrsState
) => {
    const base = { interval, next_review_date: nextReviewDate, ease_factor: easeFactor };
    if (fsrs && !fsrsColumnMissing) {
        const extra = difficultyColumnMissing ? {} : { difficulty };
        const result = await supabase.from('flashcards').update({ ...base, ...extra, fsrs }).eq('id', cardId);
        if (!(result.error && /fsrs/i.test(result.error.message || ''))) {
            if (!isMissingColumn(result.error)) return result;
        } else {
            fsrsColumnMissing = true;
            console.warn('[SRS] flashcards.fsrs column is missing — saving schedule without FSRS state. Run supabase/migrations/20261130_fsrs.sql.');
        }
    }
    const schedule = base;
    if (!difficultyColumnMissing) {
        const result = await supabase.from('flashcards').update({ ...schedule, difficulty }).eq('id', cardId);
        if (!isMissingColumn(result.error)) return result;
        difficultyColumnMissing = true;
        console.warn('[SRS] flashcards.difficulty column is missing — saving schedule without it. Run supabase/migrations/20261127_word_entries.sql.');
    }
    return supabase.from('flashcards').update(schedule).eq('id', cardId);
};

export const deleteFlashcardsByIds = async (cardIds: string[]) => {
    if (cardIds.length === 0) return { error: null };
    return supabase
        .from('flashcards')
        .delete()
        .in('id', cardIds);
};

/** Content merged from duplicate cards (folders, tags, examples, missing details). */
export const updateFlashcardMerged = async (card: Flashcard) => {
    return supabase
        .from('flashcards')
        .update({
            folder_ids: card.folderIds,
            tags: card.tags,
            examples: card.examples,
            definition: card.definition,
            grammar_notes: card.grammarNotes ?? null,
            conjugation: card.conjugation ?? null,
            image_url: card.imageUrl ?? null,
        })
        .eq('id', card.id);
};

export const updateFlashcardFolders = async (cardId: string, folderIds: string[]) => {
    return supabase
        .from('flashcards')
        .update({ folder_ids: folderIds })
        .eq('id', cardId);
};

export const updateFlashcardTags = async (cardId: string, tags: string[]) => {
    return supabase
        .from('flashcards')
        .update({ tags })
        .eq('id', cardId);
};

/** The learner corrected the card's translation */
export const updateFlashcardTranslation = async (cardId: string, translation: string) => {
    return supabase
        .from('flashcards')
        .update({ translation })
        .eq('id', cardId);
};

export const updateFlashcardExamples = async (cardId: string, examples: Flashcard['examples']) => {
    return supabase
        .from('flashcards')
        .update({ examples })
        .eq('id', cardId);
};

/** Set once the database reports that flashcards.memory_aid doesn't exist (migration 20261219_memory_aid.sql). */
let memoryAidColumnMissing = false;

/** «Разбор» result of a hard word; without the column it lives only in this session */
export const updateFlashcardMemoryAid = async (cardId: string, memoryAid: Flashcard['memoryAid']) => {
    if (memoryAidColumnMissing) return { error: null };
    const result = await supabase.from('flashcards').update({ memory_aid: memoryAid ?? null }).eq('id', cardId);
    if (result.error && /memory_aid/i.test(result.error.message || '')) {
        memoryAidColumnMissing = true;
        console.warn('[Aid] flashcards.memory_aid column is missing. Run supabase/migrations/20261219_memory_aid.sql.');
        return { error: null };
    }
    return result;
};
