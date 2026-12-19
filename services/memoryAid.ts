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
