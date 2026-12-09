import { GoogleGenAI } from "@google/genai";
import { createClient, SupabaseClient } from "@supabase/supabase-js";
import { normalizeTerm, senseKey, senseWords } from "../shared/wordKeys.js";
import { completeConjugation } from "../domain/conjugation.js";
import { buildCardDetailsRequest, buildMissingExamplesRequest, missingExampleLevels, EXAMPLE_LEVELS } from "../shared/cardDetailsSpec.js";

/**
 * POST /api/word  { term, translation, lang }  (lang: 'ru' | 'en' — language of the translation and explanations)
 *      { action: 'fill', term, translation, lang, examples } — adds example sentences for missing levels
 *      (A1–B2); the shared entry is completed too, so everyone gets the full set.
 * Shared word entries: returns an existing entry for this word+meaning, or generates one with
 * Gemini and saves it for everyone. Reading uses the public (anon) key; saving needs
 * SUPABASE_SERVICE_ROLE_KEY — without it the card is generated but not shared.
 */

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || 'https://qhyvcrwucjxsgylzmsdu.supabase.co';
const ANON_KEY = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_jlBgHpcHex4zHiuVBGiRvQ_sxijqujW';
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

interface EntryRow {
    id: string;
    term: string;
    term_key: string;
    sense_key: string;
    translation: string;
    definition: string | null;
    examples: unknown;
    conjugation: unknown;
    grammar_notes: string | null;
    image_prompt: string | null;
    frequency: string | null;
}

const client = (key: string): SupabaseClient =>
    createClient(SUPABASE_URL, key, { auth: { persistSession: false, autoRefreshToken: false } });

/** The model occasionally emits thousands of tabs/spaces in a row — collapse such runs. */
const clean = (text: string | null | undefined): string =>
    (text || '').replace(/[ \t\u00a0]{2,}/g, ' ').replace(/\s*\n\s*\n\s*(\n\s*)+/g, '\n\n').trim();

const cleanExamples = (examples: unknown) =>
    Array.isArray(examples)
        ? examples.map((ex: any) => ({
            ...ex,
            sentence: clean(ex?.sentence),
            translation: clean(ex?.translation),
            patterns: Array.isArray(ex?.patterns)
                ? ex.patterns.map((p: any) => ({ ...p, target: clean(p?.target), explanation: clean(p?.explanation) }))
                : ex?.patterns,
        }))
        : [];

const toDetails = (row: EntryRow) => ({
    definition: clean(row.definition),
    grammarNotes: clean(row.grammar_notes),
    visualPrompt: row.image_prompt || '',
    frequency: row.frequency || undefined,
    conjugation: row.conjugation || { isVerb: false },
    examples: cleanExamples(row.examples),
});

/** Same meaning? Exact sense key, or — when the word has a single entry — overlapping translation words. */
const pickEntry = (rows: EntryRow[], sense: string, translation: string): EntryRow | undefined => {
    const exact = rows.find(r => r.sense_key === sense);
    if (exact) return exact;
    if (rows.length === 1) {
        const want = new Set(senseWords(translation));
        if (senseWords(rows[0].translation).some(w => want.has(w))) return rows[0];
    }
    return undefined;
};


const levelOrder = (ex: any) => { const i = (EXAMPLE_LEVELS as readonly string[]).indexOf(ex?.level); return i < 0 ? 99 : i; };

/** Generates examples for the levels `examples` lacks; returns the merged list (or the same list if complete). */
const fillExamples = async (apiKey: string, term: string, translation: string, lang: 'ru' | 'en', examples: any[]): Promise<{ examples: any[]; added: number }> => {
    const levels = missingExampleLevels(examples);
    if (levels.length === 0) return { examples, added: 0 };
    const request = buildMissingExamplesRequest(term, translation, levels, examples.filter(e => !e?.source), lang === 'en' ? 'English' : 'Russian');
    const ai = new GoogleGenAI({ apiKey });
    const response = await ai.models.generateContent({ model: request.model, contents: request.contents as any, config: request.config as any });
    const generated = cleanExamples(JSON.parse(response.text || '[]')).filter((e: any) => levels.includes(e.level) && e.sentence);
    const seen = new Set<string>();
    const fresh = generated.filter((e: any) => !seen.has(e.level) && seen.add(e.level));
    const merged = [...examples, ...fresh].sort((a, b) => Number(!!a?.source) - Number(!!b?.source) || levelOrder(a) - levelOrder(b));
    return { examples: merged, added: fresh.length };
};

const saveEntryExamples = async (id: string, examples: any[]) => {
    if (!SERVICE_KEY) return;
    const { error } = await client(SERVICE_KEY).from('word_entries').update({ examples }).eq('id', id);
    if (error) console.error('[word] examples update failed', error);
};

/** Entries saved with part of the conjugation (the AI sometimes returned only the present): repaired once on lookup */
const saveEntryConjugation = async (id: string, conjugation: unknown) => {
    if (!SERVICE_KEY) return;
    const { error } = await client(SERVICE_KEY).from('word_entries').update({ conjugation }).eq('id', id);
    if (error) console.error('[word] conjugation update failed', error);
};

export default async function handler(req: any, res: any) {
    if (req.method !== 'POST') {
        res.status(405).json({ error: 'Method not allowed' });
        return;
    }

    let body: { term?: unknown; translation?: unknown; lang?: unknown; action?: unknown; examples?: unknown };
    try {
        body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    } catch {
        res.status(400).json({ error: 'Invalid JSON' });
        return;
    }
    const term = typeof body.term === 'string' ? body.term.trim() : '';
    const translation = typeof body.translation === 'string' ? body.translation.trim() : '';
    const lang = body.lang === 'en' ? 'en' : 'ru';
    if (!term || !translation || term.length > 150 || translation.length > 300) {
        res.status(400).json({ error: 'term and translation are required (max 150/300 chars)' });
        return;
    }

    const termKey = normalizeTerm(term);
    const sense = senseKey(translation);
    if (!termKey || !sense) {
        res.status(400).json({ error: 'Empty term or translation after normalization' });
        return;
    }

    // Fill missing example levels of an existing card (and of the shared entry)
    if (body.action === 'fill') {
        const apiKey = process.env.GEMINI_API_KEY;
        if (!apiKey) { res.status(500).json({ error: '[server] Missing GEMINI_API_KEY' }); return; }
        try {
            let entry: EntryRow | undefined;
            const { data } = await client(ANON_KEY).from('word_entries').select('*').eq('term_key', termKey).eq('lang', lang).limit(20);
            if (data) entry = pickEntry(data as EntryRow[], sense, translation);
            const cardExamples = cleanExamples(body.examples);
            // Complete the shared entry first, then give the card the levels it lacks
            let entryExamples = entry ? cleanExamples(entry.examples) : [];
            if (entry && entryExamples.length) {
                const filled = await fillExamples(apiKey, term, translation, lang, entryExamples);
                if (filled.added) { entryExamples = filled.examples; await saveEntryExamples(entry.id, entryExamples); }
            }
            const cardLevels = missingExampleLevels(cardExamples);
            const fromEntry = entryExamples.filter((e: any) => !e.source && cardLevels.includes(e.level));
            let examples = [...cardExamples, ...fromEntry].sort((a, b) => Number(!!a?.source) - Number(!!b?.source) || levelOrder(a) - levelOrder(b));
            if (missingExampleLevels(examples).length) examples = (await fillExamples(apiKey, term, translation, lang, examples)).examples;
            res.status(200).json({ examples });
        } catch (error: any) {
            res.status(error?.status || 500).json({ error: error?.message || 'Fill failed' });
        }
        return;
    }

    // 1. Look up a shared entry
    try {
        const { data, error } = await client(ANON_KEY)
            .from('word_entries')
            .select('*')
            .eq('term_key', termKey)
            .eq('lang', lang)
            .limit(20);
        if (!error && data) {
            const hit = pickEntry(data as EntryRow[], sense, translation);
            if (hit && Array.isArray(hit.examples) && hit.examples.length > 0) {
                const details = toDetails(hit);
                const fullConj = completeConjugation(hit.term, details.conjugation as any);
                if (fullConj !== details.conjugation) { details.conjugation = fullConj as any; await saveEntryConjugation(hit.id, fullConj); }
                // Entries made while cards had only 2 examples: complete them on the way
                const apiKey = process.env.GEMINI_API_KEY;
                if (apiKey && missingExampleLevels(details.examples).length) {
                    try {
                        const filled = await fillExamples(apiKey, term, translation, lang, details.examples);
                        if (filled.added) { details.examples = filled.examples; await saveEntryExamples(hit.id, filled.examples); }
                    } catch (e) { console.error('[word] fill on lookup failed', e); }
                }
                res.status(200).json({ details, entryId: hit.id, cached: true, saved: true });
                return;
            }
        }
        // a missing table (migration not applied) just means "not found"
    } catch (e) {
        console.error('[word] lookup failed', e);
    }

    // 2. Generate with Gemini
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
        res.status(500).json({ error: '[server] Missing GEMINI_API_KEY' });
        return;
    }
    let details: any;
    try {
        const request = buildCardDetailsRequest(term, translation, lang === 'en' ? 'English' : 'Russian');
        const ai = new GoogleGenAI({ apiKey });
        const response = await ai.models.generateContent({
            model: request.model,
            contents: request.contents as any,
            config: request.config as any,
        });
        if (!response.text) throw Object.assign(new Error('No details generated'), { status: 502 });
        details = JSON.parse(response.text);
        details.definition = clean(details.definition);
        details.grammarNotes = clean(details.grammarNotes);
        details.examples = cleanExamples(details.examples);
        details.conjugation = completeConjugation(term, details.conjugation);
    } catch (error: any) {
        res.status(error?.status || 500).json({ error: error?.message || 'Generation failed' });
        return;
    }

    // 3. Save for everyone (only with the service key — browsers can't write shared entries)
    let saved = false;
    let entryId: string | undefined;
    if (SERVICE_KEY) {
        const row = {
            term,
            term_key: termKey,
            sense_key: sense,
            translation,
            definition: details.definition || null,
            examples: Array.isArray(details.examples) ? details.examples : [],
            conjugation: details.conjugation || null,
            grammar_notes: details.grammarNotes || null,
            image_prompt: details.visualPrompt || null,
            frequency: details.frequency || null,
            source: 'ai',
            lang,
        };
        const { data, error } = await client(SERVICE_KEY)
            .from('word_entries')
            .upsert(row, { onConflict: 'term_key,sense_key', ignoreDuplicates: true })
            .select('id')
            .maybeSingle();
        if (error) console.error('[word] save failed', error);
        else { saved = true; entryId = data?.id; }
    }

    res.status(200).json({ details, entryId, cached: false, saved });
}
