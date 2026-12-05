import { AICardDetails } from '../types';
import { enforceRussianPatternExplanations, generateCardDetails } from './vocabulary';
import { lang } from '../lib/i18n';

export interface WordDetailsResult {
    details: AICardDetails;
    /** Taken from the shared base (no generation needed) */
    cached: boolean;
    /** Stored in the shared base for everyone */
    saved: boolean;
    entryId?: string;
}

/**
 * Card details for a word in a given meaning: from the shared word base (/api/word),
 * generated there once if missing. Falls back to direct generation when the server
 * function isn't available (local dev, older deployment).
 */
export const getWordDetails = async (term: string, translation: string): Promise<WordDetailsResult> => {
    let response: Response | null = null;
    try {
        response = await fetch('/api/word', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ term, translation, lang }),
        });
    } catch {
        response = null;
    }

    const payload = response ? await response.json().catch(() => null) : null;

    // Shared word service unavailable (not deployed, crashed, non-JSON error page): generate directly,
    // so creating cards keeps working. Real AI errors (402, 429…) come back as JSON and are re-thrown below.
    const serviceDown = !response || response.status === 404 || response.status === 405
        || (response.status >= 500 && !payload?.error);
    if (serviceDown) {
        if (response) console.warn(`[word] /api/word unavailable (${response.status}), generating directly`);
        const details = await generateCardDetails(term);
        return { details, cached: false, saved: false };
    }

    if (!response.ok || !payload?.details) {
        const message = payload?.error || `Word service error (${response.status})`;
        const error = new Error(message) as Error & { status?: number };
        error.status = response!.status;
        throw error;
    }

    const details = payload.details as AICardDetails;
    details.examples = await enforceRussianPatternExplanations(details.examples || []);
    return { details, cached: !!payload.cached, saved: !!payload.saved, entryId: payload.entryId };
};

/** Adds example sentences for the levels a card lacks (A1–B2); the shared word entry is completed too. */
export const fillMissingExamples = async (term: string, translation: string, examples: AICardDetails['examples']): Promise<AICardDetails['examples']> => {
    const response = await fetch('/api/word', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'fill', term, translation, lang, examples }),
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok || !Array.isArray(payload?.examples)) {
        const error = new Error(payload?.error || `Word service error (${response.status})`) as Error & { status?: number };
        error.status = response.status;
        throw error;
    }
    return enforceRussianPatternExplanations(payload.examples);
};
