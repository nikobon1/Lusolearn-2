import { conjugate, TENSES } from './conjugation';
import { normalizeTerm } from '../shared/wordKeys';

/**
 * Approximate frequency rank of a word outside the curated dictionary, from a ranked list of
 * word forms (OpenSubtitles). Word-form ranks run ~1.7× higher than lemma ranks of the same words
 * (calibrated against the curated dictionary), so they are scaled down to the same rank scale.
 */
export const FORM_TO_LEMMA = 1.7;

/** Word form → its rank in the word-form list (1 = most common) */
export const parseWordforms = (text: string): Map<string, number> => {
    const map = new Map<string, number>();
    text.split('\n').forEach((w, i) => { if (w && !map.has(w)) map.set(w, i + 1); });
    return map;
};

let cache: Promise<Map<string, number>> | null = null;
export const loadWordforms = (): Promise<Map<string, number>> => {
    if (!cache) {
        cache = import('../data/wordformRanks.txt?raw')
            .then(mod => parseWordforms(mod.default))
            .catch(error => { cache = null; throw error; });
    }
    return cache;
};

export type ApproxRank = { rank: number } | { rare: true } | null;

/**
 * ≈ rank for a single word (article ignored): the most frequent of its forms — plural for nouns
 * and adjectives, all conjugated forms for verbs. Rounded so it doesn't look exact.
 * null for phrases (nothing to say), { rare } when no form is in the list.
 */
export const approxRank = (term: string, forms: Map<string, number>): ApproxRank => {
    const word = normalizeTerm(term);
    if (!word || /\s/.test(word)) return null;
    const candidates = new Set([word, word + 's', word.replace(/ão$/, 'ões'), word.replace(/l$/, 'is'), word.replace(/m$/, 'ns')]);
    const hadArticle = /^(o|a|os|as|um|uma|uns|umas)\s/i.test(term.trim());
    if (!hadArticle && /(ar|er|ir|or)$/.test(word)) {
        const conj = conjugate(word);
        if (conj) for (const t of TENSES) Object.values(conj[t]).forEach(f => candidates.add(String(f).toLowerCase()));
    }
    let best = Infinity;
    candidates.forEach(c => { const r = forms.get(c); if (r && r < best) best = r; });
    if (!isFinite(best)) return { rare: true };
    const lemma = best / FORM_TO_LEMMA;
    const step = lemma < 1000 ? 50 : lemma < 10000 ? 100 : 1000;
    return { rank: Math.max(step, Math.round(lemma / step) * step) };
};
