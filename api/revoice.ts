import { GoogleGenAI } from "@google/genai";
import { createClient } from "@supabase/supabase-js";
import { MODELS } from "../shared/models.js";

/**
 * GET /api/revoice — nightly (Vercel cron): re-records shared audio made by the old voice model
 * (Gemini 2.5 TTS, raw PCM) with the current one (MODELS.tts, WAV).
 * Old recordings are found by their header: WAV files start with "RIFF", the old raw PCM doesn't.
 * The current model allows ~100 requests a day, so a run takes at most BATCH, leaving the rest
 * for the day's live use, and stops on a quota error. At most one run per day
 * (marker file in the bucket), so calling the URL by hand can't eat the limit.
 * Words and example sentences from learners' cards go first.
 */

export const config = { maxDuration: 300 };

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || 'https://qhyvcrwucjxsgylzmsdu.supabase.co';
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const BUCKET = 'global-audio';
const MARKER = '_revoice/last-run.txt';
const DONE_MARKER = '_revoice/done.txt';
const BATCH = 40;
const PARALLEL = 4;
const INSTRUCTION = '[Speak in European Portuguese (pt-PT), with a Lisbon accent. Do NOT use Brazilian Portuguese.] ';

const safeName = (text: string) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9-]/g, '_').substring(0, 64);

const isWav = async (url: string): Promise<boolean | null> => {
    try {
        const r = await fetch(url, { headers: { Range: 'bytes=0-3' } });
        if (!r.ok) return null;
        const b = new Uint8Array(await r.arrayBuffer());
        return b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46; // "RIFF"
    } catch { return null; }
};

const isDailyQuota = (e: any) => /per_?day|perday|per day/i.test(e?.message || '') || e?.status === 429;

export default async function handler(req: any, res: any) {
    const secret = process.env.CRON_SECRET;
    if (secret && req.headers?.authorization !== `Bearer ${secret}`) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
    }
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || !SERVICE_KEY) {
        res.status(500).json({ error: '[server] Missing GEMINI_API_KEY or SUPABASE_SERVICE_ROLE_KEY' });
        return;
    }
    const db = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
    const today = new Date().toISOString().slice(0, 10);
    const dryRun = req.query?.dry === '1';

    // Once a day at most; nothing to do once everything is re-recorded
    const readMarker = async (path: string) => {
        const { data } = await db.storage.from(BUCKET).download(path);
        return data ? (await data.text()).trim() : '';
    };
    if (await readMarker(DONE_MARKER)) { res.status(200).json({ done: true, message: 'Everything is already re-recorded' }); return; }
    if (!dryRun && (await readMarker(MARKER)) === today) { res.status(200).json({ skipped: true, message: 'Already ran today' }); return; }
    if (!dryRun) await db.storage.from(BUCKET).upload(MARKER, new Blob([today], { type: 'text/plain' }), { upsert: true, contentType: 'text/plain' });

    const { data: rows, error } = await db.from('global_word_audio').select('word, audio_url');
    if (error || !rows) { res.status(500).json({ error: error?.message || 'No rows' }); return; }

    // Terms and example sentences from learners' cards — re-recorded first
    const used = new Set<string>();
    const { data: cards } = await db.from('flashcards').select('original_term, examples').limit(20000);
    for (const c of cards || []) {
        if (c.original_term) used.add(String(c.original_term).trim().toLowerCase());
        for (const ex of Array.isArray(c.examples) ? c.examples : []) if (ex?.sentence) used.add(String(ex.sentence).trim().toLowerCase());
    }
    // Old recordings were all made before the switch; newer ones are WAV already — check the header to be sure
    const candidates = rows
        .filter(r => !/^(slow|very-slow): /.test(r.word))
        .sort((a, b) => Number(used.has(b.word)) - Number(used.has(a.word)) || Number(a.word.includes(' ')) - Number(b.word.includes(' ')));

    const old: typeof rows = [];
    let remaining = 0;
    for (let i = 0; i < candidates.length; i += 16) {
        const slice = candidates.slice(i, i + 16);
        const flags = await Promise.all(slice.map(r => isWav(r.audio_url)));
        slice.forEach((r, k) => { if (flags[k] === false) { if (old.length < BATCH) old.push(r); else remaining++; } });
    }
    if (dryRun) { res.status(200).json({ dryRun: true, oldTotal: old.length + remaining, firstBatch: old.slice(0, 10).map(r => r.word) }); return; }
    if (old.length === 0) {
        await db.storage.from(BUCKET).upload(DONE_MARKER, new Blob([today], { type: 'text/plain' }), { upsert: true, contentType: 'text/plain' });
        res.status(200).json({ done: true, message: 'Nothing left to re-record' });
        return;
    }

    const ai = new GoogleGenAI({ apiKey });
    const done: string[] = [];
    const failed: string[] = [];
    let quotaHit = false;
    for (let i = 0; i < old.length && !quotaHit; i += PARALLEL) {
        await Promise.all(old.slice(i, i + PARALLEL).map(async row => {
            if (quotaHit) return;
            try {
                const response: any = await ai.models.generateContent({
                    model: MODELS.tts,
                    contents: { parts: [{ text: INSTRUCTION + row.word }] } as any,
                    config: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Aoede' } } } } as any,
                });
                const data: string | undefined = response?.candidates?.[0]?.content?.parts?.find((p: any) => p?.inlineData?.data)?.inlineData?.data;
                if (!data) throw new Error('No audio generated');
                const bytes = Buffer.from(data, 'base64');
                if (bytes.subarray(0, 4).toString('ascii') !== 'RIFF') throw new Error('Unexpected audio format');
                const path = `${safeName(row.word)}_${Date.now()}.mp3`;
                const up = await db.storage.from(BUCKET).upload(path, bytes, { contentType: 'audio/mp3' });
                if (up.error) throw up.error;
                const url = db.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
                const upd = await db.from('global_word_audio').update({ audio_url: url }).eq('word', row.word);
                if (upd.error) throw upd.error;
                // The old file stays: a card may still keep its URL as a fallback
                done.push(row.word);
            } catch (e: any) {
                if (isDailyQuota(e)) quotaHit = true;
                failed.push(`${row.word}: ${(e?.message || String(e)).slice(0, 120)}`);
            }
        }));
    }
    res.status(200).json({ reRecorded: done.length, failed: failed.length, quotaHit, leftAfterThisRun: remaining + (old.length - done.length), failedSample: failed.slice(0, 3) });
}
