import { Type } from "./geminiSchema";
import { generateContent, callWithRetry } from "./client";
import { MODELS, thinkingFor } from '../shared/models';
import { PhraseTemplate, sanitizeTemplate } from '../domain/phraseTemplates';
import type { CefrLevel } from '../domain/reviewExercise';
import { AI_LANG, lang } from '../lib/i18n';

export interface GeneratedPhraseSet {
    label: string;
    emoji: string;
    templates: Omit<PhraseTemplate, 'id' | 'situation'>[];
}

/**
 * Phrase templates for a situation the learner describes (or more templates for an existing one).
 * Same format as the hand-written set: a chunk with one «…» slot, a note and 3–5 fillers.
 */
export const generatePhraseTemplates = async (opts: {
    /** The learner's own words: "снимаю квартиру, разговор с хозяином" */
    situation: string;
    /** Templates already in this situation — the new ones must be different */
    existing?: string[];
    count?: number;
    level?: CefrLevel;
}): Promise<GeneratedPhraseSet> => {
    const count = opts.count ?? 6;
    const schema = {
        type: Type.OBJECT,
        properties: {
            label: { type: Type.STRING },
            emoji: { type: Type.STRING },
            templates: {
                type: Type.ARRAY,
                items: {
                    type: Type.OBJECT,
                    properties: {
                        pt: { type: Type.STRING },
                        ru: { type: Type.STRING },
                        note: { type: Type.STRING },
                        examples: {
                            type: Type.ARRAY,
                            items: { type: Type.OBJECT, properties: { pt: { type: Type.STRING }, ru: { type: Type.STRING } }, required: ['pt', 'ru'] },
                        },
                    },
                    required: ['pt', 'ru', 'note', 'examples'],
                },
            },
        },
        required: ['label', 'emoji', 'templates'],
    };

    const prompt = `You help a ${AI_LANG} speaker who lives in Portugal learn EUROPEAN Portuguese phrase templates (Portugal usage only: "autocarro", "pequeno-almoço", "estou a fazer", "se faz favor", "casa de banho"; never Brazilian forms).
The learner's situation (in their words, may be in any language): "${opts.situation}".
Learner level: ${opts.level || 'A2'} — keep phrases short and natural, the way people really speak in Portugal.

Make ${count} DIFFERENT reusable phrase templates the learner would actually need in this situation (asking, explaining, reacting).
${opts.existing?.length ? `They already have these — do NOT repeat them or make near-duplicates: ${opts.existing.join(' | ')}` : ''}

Each template:
- pt: the Portuguese pattern with EXACTLY ONE slot written as "…" (the Unicode ellipsis), e.g. "Queria …, se faz favor." or "A renda inclui …?". The slot is where the learner plugs in different words.
- ru: ${AI_LANG} meaning of the pattern, with "…" in the same place.
- note: one or two short sentences in ${AI_LANG}: when to use it, politeness, a grammar or usage point specific to Portugal.
- examples: exactly 2 full sentences made from the pattern by filling the slot ONLY — the text before and after "…" must stay exactly the same (same words, same punctuation). Each with a natural ${AI_LANG} translation (ru).

Also return:
- label: a short ${AI_LANG} name for the situation (2–4 words, capitalised), e.g. ${lang === 'en' ? '"Renting a flat"' : '"Аренда квартиры"'}.
- emoji: one emoji for it.`;

    const response = await callWithRetry(() => generateContent({
        model: MODELS.text,
        contents: { parts: [{ text: prompt }] },
        config: { responseMimeType: 'application/json', responseSchema: schema, temperature: 0.7, ...thinkingFor(MODELS.text) },
    }));
    const text = response.text;
    if (!text) throw new Error('No templates generated');
    const raw = JSON.parse(text) as { label: string; emoji: string; templates: Parameters<typeof sanitizeTemplate>[0][] };
    const seen = new Set((opts.existing || []).map(s => s.toLowerCase()));
    const templates = (raw.templates || [])
        .map(sanitizeTemplate)
        .filter((t): t is NonNullable<typeof t> => !!t && !seen.has(t.pt.toLowerCase()) && (seen.add(t.pt.toLowerCase()), true));
    if (templates.length === 0) throw new Error('No usable templates');
    return { label: (raw.label || opts.situation).trim().slice(0, 40), emoji: (raw.emoji || '💬').trim().slice(0, 4), templates };
};

export interface SlotWord { term: string; translation: string }

const SLOT_CACHE = 'luso_slot_words';
const readSlotCache = (): Record<string, SlotWord[]> => { try { return JSON.parse(localStorage.getItem(SLOT_CACHE) || '{}'); } catch { return {}; } };

/**
 * The new word(s) of a phrase's slot as dictionary entries: "Estou com tosse." / "tosse" → [{ term: "a tosse", translation: "кашель" }].
 * Cached on this device.
 */
export const explainSlotWords = async (examplePt: string, exampleRu: string, filler: string): Promise<SlotWord[]> => {
    const key = `${lang}|${filler.toLowerCase()}`;
    const cached = readSlotCache()[key];
    if (cached) return cached;
    const response = await callWithRetry(() => generateContent({
        model: MODELS.text,
        contents: { parts: [{ text: `A ${AI_LANG} speaker learning EUROPEAN Portuguese meets the phrase "${examplePt}" (${exampleRu}).
The part "${filler}" fills a template slot. List the 1–2 CONTENT words of "${filler}" a learner has to know (skip articles, prepositions, numbers and very basic words like "um", "para", "com").
For each: "term" — its dictionary form in European Portuguese (infinitive for verbs; singular with the definite article for nouns, e.g. "a tosse"; masculine singular for adjectives), and "translation" — a short ${AI_LANG} translation matching this phrase.` }] },
        config: {
            responseMimeType: 'application/json',
            responseSchema: { type: Type.OBJECT, properties: { words: { type: Type.ARRAY, items: { type: Type.OBJECT, properties: { term: { type: Type.STRING }, translation: { type: Type.STRING } }, required: ['term', 'translation'] } } }, required: ['words'] },
            temperature: 0.2,
            ...thinkingFor(MODELS.text),
        },
    }));
    if (!response.text) throw new Error('Empty answer');
    const words = ((JSON.parse(response.text).words || []) as SlotWord[])
        .filter(w => w?.term?.trim() && w?.translation?.trim()).slice(0, 2).map(w => ({ term: w.term.trim(), translation: w.translation.trim() }));
    try { localStorage.setItem(SLOT_CACHE, JSON.stringify({ ...readSlotCache(), [key]: words })); } catch { /* storage full */ }
    return words;
};
