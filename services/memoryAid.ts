import { Type } from './geminiSchema';
import { generateContent, callWithRetry } from './client';
import { MODELS, thinkingFor } from '../shared/models';
import { AI_LANG } from '../lib/i18n';

export interface KeywordHook { keyword: string; scene: string }

const ask = async <T>(prompt: string, schema: object, temperature: number): Promise<T> => {
    const response = await callWithRetry(() => generateContent({
        model: MODELS.text,
        contents: { parts: [{ text: prompt }] },
        config: { responseMimeType: 'application/json', responseSchema: schema, temperature, ...thinkingFor(MODELS.text) },
    }));
    if (!response.text) throw new Error('Empty answer');
    return JSON.parse(response.text) as T;
};

/**
 * Keyword method: a native-language word that sounds like the Portuguese one (as pronounced in Portugal)
 * and a short, vivid, slightly absurd scene that links that word with the meaning.
 */
export const generateKeywordHook = async (term: string, translation: string, avoid: string[] = []): Promise<KeywordHook> => {
    const raw = await ask<KeywordHook>(`You help a ${AI_LANG} speaker memorise a European Portuguese word with the keyword method.
Word: "${term}" — meaning: "${translation}".

1. keyword: ONE common ${AI_LANG} word (or a well-known name) that SOUNDS like the Portuguese word or its stressed part, as pronounced in Portugal (European Portuguese: reduced unstressed vowels, "s" before consonants like "sh"). Ignore the article. The closer the sound, the better; it does not need to be related in meaning.
2. scene: one or two short sentences in ${AI_LANG} — a vivid, concrete, a bit absurd picture where the keyword and the MEANING ("${translation}") meet. Write the keyword in CAPITALS inside the scene. No explanations, no Portuguese grammar.
${avoid.length ? `Do NOT use these keywords again: ${avoid.join(', ')}.` : ''}
Example (Russian): "esquecer" (забывать) → keyword "ЭСКЕЙП", scene: "Нажимаю ЭСКЕЙП — и всё забываю, что было на экране."`,
        { type: Type.OBJECT, properties: { keyword: { type: Type.STRING }, scene: { type: Type.STRING } }, required: ['keyword', 'scene'] }, 0.9);
    const keyword = (raw.keyword || '').trim(), scene = (raw.scene || '').trim();
    if (!keyword || !scene) throw new Error('No keyword');
    return { keyword: keyword.slice(0, 40), scene: scene.slice(0, 300) };
};

export interface SentenceCheck {
    /** The sentence is fine as written (maybe tiny punctuation) */
    ok: boolean;
    /** Corrected European Portuguese sentence (the same as given when ok) */
    corrected: string;
    /** Its translation */
    translation: string;
    /** One short line: what was fixed, or praise */
    comment: string;
    /** The word itself isn't in the sentence */
    missingWord: boolean;
}

/** The learner's own sentence with the word: corrected into natural European Portuguese, with a one-line comment */
export const checkOwnSentence = async (term: string, translation: string, sentence: string): Promise<SentenceCheck> => {
    const raw = await ask<SentenceCheck>(`A ${AI_LANG} speaker learning EUROPEAN Portuguese wrote their own sentence with the word "${term}" (${translation}).
Sentence: "${sentence}"

- missingWord: true if the sentence does not use "${term}" in any form (any conjugation, gender or number counts as using it).
- corrected: the sentence in correct, natural European Portuguese (Portugal usage: "estou a fazer", "autocarro", "pequeno-almoço"). Keep the learner's idea and words; fix only what's wrong. If it's already correct, return it unchanged.
- ok: true if no real correction was needed (ignore capitalisation and a missing final full stop).
- translation: ${AI_LANG} translation of the corrected sentence.
- comment: ONE short sentence in ${AI_LANG}: what was fixed and why, or brief praise if ok.`,
        {
            type: Type.OBJECT,
            properties: { ok: { type: Type.BOOLEAN }, corrected: { type: Type.STRING }, translation: { type: Type.STRING }, comment: { type: Type.STRING }, missingWord: { type: Type.BOOLEAN } },
            required: ['ok', 'corrected', 'translation', 'comment', 'missingWord'],
        }, 0.2);
    return { ok: !!raw.ok, corrected: (raw.corrected || sentence).trim(), translation: (raw.translation || '').trim(), comment: (raw.comment || '').trim(), missingWord: !!raw.missingWord };
};

export interface ConfusionExplained { difference: string; examples: { pt: string; ru: string }[] }

/** «Пара-путаница»: how two easily mixed-up words differ, with one short example for each */
export const explainConfusion = async (termA: string, trA: string, termB: string, trB: string): Promise<ConfusionExplained> => {
    const raw = await ask<ConfusionExplained>(`A ${AI_LANG} speaker learning EUROPEAN Portuguese keeps mixing up two words:
A: "${termA}" (${trA})
B: "${termB}" (${trB})

- difference: ONE or TWO short sentences in ${AI_LANG} on how to tell them apart: the meaning/usage difference: when you say one and when the other. Add a memory trick ONLY if it is genuinely clear and accurate (a real related word, an obvious spelling cue); never invent etymologies or far-fetched sound associations. Mention both words in quotes. No grammar lecture.
- examples: exactly 2 items — first a short natural European Portuguese sentence with A, then one with B (Portugal usage), each with its ${AI_LANG} translation in "ru".`,
        {
            type: Type.OBJECT,
            properties: {
                difference: { type: Type.STRING },
                examples: { type: Type.ARRAY, items: { type: Type.OBJECT, properties: { pt: { type: Type.STRING }, ru: { type: Type.STRING } }, required: ['pt', 'ru'] } },
            },
            required: ['difference', 'examples'],
        }, 0.3);
    const difference = (raw.difference || '').trim();
    if (!difference) throw new Error('No difference');
    return { difference: difference.slice(0, 400), examples: (raw.examples || []).filter(e => e?.pt).slice(0, 2).map(e => ({ pt: e.pt.trim(), ru: (e.ru || '').trim() })) };
};

export interface WordFamily { words: { pt: string; ru: string }[]; cognates: { word: string; lang: string }[]; tip?: string }

/** «Семья слова»: same-root European Portuguese words plus genuinely related words in English/Spanish/French */
export const generateWordFamily = async (term: string, translation: string): Promise<WordFamily> => {
    const raw = await ask<WordFamily>(`Help a ${AI_LANG} speaker learning EUROPEAN Portuguese remember "${term}" (${translation}) through its word family.

- words: 2–4 COMMON European Portuguese words with the same root (other parts of speech or close derivatives, e.g. viajar → viagem, viajante). Do not repeat "${term}" itself. Include an article for nouns. Each with a short ${AI_LANG} translation in "ru". Only real, commonly used words.
- cognates: 0–3 words from English, Spanish, French or ${AI_LANG} that share the SAME origin and look/sound similar enough to help (e.g. "voyage" (French)). "lang" is the language name in ${AI_LANG}. Only genuine etymological relatives, no false friends; empty if none are helpful.
- tip: ONE short sentence in ${AI_LANG} — the root and its general meaning, or how the cognate helps remember the word. Only well-established etymology; if unsure, return an empty string.`,
        {
            type: Type.OBJECT,
            properties: {
                words: { type: Type.ARRAY, items: { type: Type.OBJECT, properties: { pt: { type: Type.STRING }, ru: { type: Type.STRING } }, required: ['pt', 'ru'] } },
                cognates: { type: Type.ARRAY, items: { type: Type.OBJECT, properties: { word: { type: Type.STRING }, lang: { type: Type.STRING } }, required: ['word', 'lang'] } },
                tip: { type: Type.STRING },
            },
            required: ['words', 'cognates', 'tip'],
        }, 0.3);
    const words = (raw.words || []).filter(w => w?.pt?.trim()).slice(0, 4).map(w => ({ pt: w.pt.trim(), ru: (w.ru || '').trim() }));
    const cognates = (raw.cognates || []).filter(c => c?.word?.trim()).slice(0, 3).map(c => ({ word: c.word.trim(), lang: (c.lang || '').trim() }));
    if (!words.length && !cognates.length) throw new Error('No family');
    return { words, cognates, tip: (raw.tip || '').trim() || undefined };
};

export interface TranslationCheck { fits: boolean; suggestion: string; comment: string }

/** The learner's own translation of a card: does it fit the Portuguese word/phrase? */
export const checkTranslation = async (term: string, current: string, proposed: string): Promise<TranslationCheck> => {
    const raw = await ask<TranslationCheck>(`A ${AI_LANG} speaker learning EUROPEAN Portuguese wants to change the translation of a flashcard.
Portuguese: "${term}"
Current translation: "${current}"
New translation: "${proposed}"

- fits: true if the new translation is a correct ${AI_LANG} rendering of "${term}" in at least one common meaning (synonyms, a narrower or broader but correct wording, extra clarifications in brackets and small typos all count as fitting). false only if it is clearly wrong: another meaning, another word, nonsense.
- suggestion: if not fitting, a short correct ${AI_LANG} translation (may be the current one if it is right); otherwise empty.
- comment: if not fitting, ONE short sentence in ${AI_LANG} on what "${term}" means; otherwise empty.`,
        { type: Type.OBJECT, properties: { fits: { type: Type.BOOLEAN }, suggestion: { type: Type.STRING }, comment: { type: Type.STRING } }, required: ['fits', 'suggestion', 'comment'] }, 0.1);
    return { fits: !!raw.fits, suggestion: (raw.suggestion || '').trim(), comment: (raw.comment || '').trim() };
};
