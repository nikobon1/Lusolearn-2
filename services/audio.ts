import { generateContent, callWithRetry, isDailyQuotaError } from "./client";
import { MODELS } from "../shared/models";
import { findGlobalAudio, saveGlobalAudio } from "./supabase";
import { prefixedHash } from "../lib/hash";
import { env } from "../config/env";

// --- Audio System ---

let audioContext: AudioContext | null = null;

// Cache for DECODED audio buffers (Instant playback)
const bufferCache = new Map<string, AudioBuffer>();
// Cache for pending promises (Prevent duplicate API calls)
const pendingRequests = new Map<string, Promise<AudioBuffer>>();
// Cache for strings (Base64 or URL) to prevent re-lookup
const stringCache = new Map<string, string>();

function getAudioContext() {
    if (!audioContext) {
        audioContext = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 24000 });
    }
    if (audioContext.state === 'suspended') {
        audioContext.resume();
    }
    return audioContext;
}

async function decodePCMToAudioBuffer(
    arrayBuffer: ArrayBuffer,
    ctx: AudioContext,
    sampleRate: number = 24000
): Promise<AudioBuffer> {
    if (arrayBuffer.byteLength === 0) {
        throw new Error("Audio buffer is empty");
    }

    let bufferToUse = arrayBuffer;

    try {
        // Try native browser decoding first (works for MP3/WAV/Ogg from URL)
        const tempBuffer = arrayBuffer.slice(0);
        return await ctx.decodeAudioData(tempBuffer);
    } catch (e) {
        // If native decode fails, assume it's Gemini Raw PCM Int16
        if (arrayBuffer.byteLength % 2 !== 0) {
            bufferToUse = arrayBuffer.slice(0, arrayBuffer.byteLength - 1);
        }

        const dataInt16 = new Int16Array(bufferToUse);
        const float32 = new Float32Array(dataInt16.length);

        for (let i = 0; i < dataInt16.length; i++) {
            float32[i] = dataInt16[i] / 32768.0;
        }

        const audioBuffer = ctx.createBuffer(1, float32.length, sampleRate);
        audioBuffer.copyToChannel(float32, 0);
        return audioBuffer;
    }
}

function base64ToArrayBuffer(base64: string): ArrayBuffer {
    const binaryString = atob(base64.replace(/\s/g, ''));
    const len = binaryString.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
        bytes[i] = binaryString.charCodeAt(i);
    }
    return bytes.buffer;
}

/**
 * Core function to load audio from any source (Cache -> URL -> Base64 -> GenAI)
 * Returns a decoded AudioBuffer ready for instant playback.
 */
export const loadAudio = async (text: string, source?: string): Promise<AudioBuffer> => {
    // 1. Check Memory Cache (Fastest)
    if (bufferCache.has(text)) {
        console.log(`[Audio] ⚡ Memory Cache HIT: "${text.substring(0, 20)}..."`);
        return bufferCache.get(text)!;
    }

    // 2. Check Pending Requests (Deduplication)
    if (pendingRequests.has(text)) {
        console.log(`[Audio] ⏳ Pending Request JOIN: "${text.substring(0, 20)}..."`);
        return pendingRequests.get(text)!;
    }

    const ctx = getAudioContext();

    const promise = (async () => {
        try {
            let arrayBuffer: ArrayBuffer;
            let finalSource = source;

            // 2.5 Always try finding in Global Cache first (even if source provided)
            const cachedUrl = await findGlobalAudio(text);
            if (cachedUrl) {
                console.log(`[Audio] ☁️ Global DB Cache HIT: "${text.substring(0, 20)}..."`);
                finalSource = cachedUrl;
                stringCache.set(text, cachedUrl);
            } else {
                console.log(`[Audio] 💨 Global DB Cache MISS: "${text.substring(0, 20)}..."`);
                // Use provided source if available
                if (source) {
                    console.log(`[Audio] 📦 Using provided source for: "${text.substring(0, 20)}..."`);
                    // Try to save provided base64 to global cache for others
                    if (source.length > 100 && !source.startsWith('http')) {
                        console.log(`[Audio] 📤 Saving provided audio to Global Cache...`);
                        saveGlobalAudio(text, source).then(url => {
                            if (url) {
                                console.log(`[Audio] 💾 Saved to Global Cache: "${text.substring(0, 20)}..."`);
                                stringCache.set(text, url);
                            }
                        });
                    }
                }
            }

            // 3. Determine Source Processing
            if (finalSource && finalSource.startsWith('http')) {
                const response = await fetch(finalSource, { mode: 'cors' });
                if (!response.ok) throw new Error(`Failed to fetch audio: ${response.statusText}`);
                arrayBuffer = await response.arrayBuffer();
            } else if (finalSource && finalSource.length > 100) {
                const cleanBase64 = finalSource.includes(',') ? finalSource.split(',')[1] : finalSource;
                arrayBuffer = base64ToArrayBuffer(cleanBase64);
                stringCache.set(text, finalSource);
            } else if (source && source.length > 100) {
                // Use provided source (base64)
                const cleanBase64 = source.includes(',') ? source.split(',')[1] : source;
                arrayBuffer = base64ToArrayBuffer(cleanBase64);
                stringCache.set(text, source);
            } else if (stringCache.has(text)) {
                const cached = stringCache.get(text)!;
                if (cached.startsWith('http')) {
                    const response = await fetch(cached, { mode: 'cors' });
                    arrayBuffer = await response.arrayBuffer();
                } else {
                    const cleanBase64 = cached.includes(',') ? cached.split(',')[1] : cached;
                    arrayBuffer = base64ToArrayBuffer(cleanBase64);
                }
            } else {
                // 4. Generate via AI (Slowest)
                console.log(`[Audio] 🤖 Generating AI Audio for: "${text.substring(0, 20)}..."`);
                const { text: spoken, pace } = splitPaceKey(text);
                const generatedBase64 = await generateAudio(spoken, 'card', pace);

                // Fire and forget: Save to global cache for future users
                saveGlobalAudio(text, generatedBase64).then(url => {
                    if (url) {
                        console.log(`[Audio] 💾 Saved to Global Cache: "${text.substring(0, 20)}..."`);
                        stringCache.set(text, url);
                    }
                });

                arrayBuffer = base64ToArrayBuffer(generatedBase64);
                stringCache.set(text, generatedBase64);
            }

            // 5. Decode
            const audioBuffer = await decodePCMToAudioBuffer(arrayBuffer, ctx, 24000);

            // 6. Cache Result
            bufferCache.set(text, audioBuffer);
            return audioBuffer;

        } catch (error) {
            console.error(`Error loading audio for "${text}":`, error);
            throw error;
        } finally {
            pendingRequests.delete(text);
        }
    })();

    pendingRequests.set(text, promise);
    return promise;
};

/** `stored` — the card's own recording of this text (base64/URL), used at normal speed */
export const playAudio = async (textOrSource: string, rate: number = 1.0, stored?: string) => {
    console.log(`🔊🔊🔊 [NEW AUDIO CODE] playAudio called! Text: "${textOrSource.substring(0, 30)}...", Rate: ${rate}`);

    // Determine if input is URL, base64, or plain text.
    const isUrl = /^https?:\/\//i.test(textOrSource);
    // Base64 audio is typically very long (>500 chars) and doesn't contain spaces.
    const isBase64 = textOrSource.length > 500 && !textOrSource.includes(' ') && !isUrl;

    // For regular text use text directly as key.
    // For direct audio sources (base64/URL) use hash as key to avoid huge cache keys.
    const isDirectSource = isBase64 || isUrl;
    const key = isDirectSource ? prefixedHash(textOrSource, 'h') : textOrSource;
    const source = isDirectSource ? textOrSource : stored;

    try {
        const ctx = getAudioContext();
        if (ctx.state === 'suspended') await ctx.resume();

        // Slow speeds: the voice reads it slowly (natural); a stretched recording only if that fails
        const pace = isDirectSource ? null : paceForRate(rate);
        let audioBuffer: AudioBuffer;
        let playRate = isDirectSource || !pace ? rate : 1;
        try {
            audioBuffer = await loadAudio(pace ? paceKey(key, pace) : key, pace ? undefined : source);
        } catch (e) {
            if (!pace) throw e;
            audioBuffer = await loadAudio(key, source);
            playRate = rate;
        }

        const sourceNode = ctx.createBufferSource();
        sourceNode.buffer = audioBuffer;
        sourceNode.playbackRate.value = playRate;
        sourceNode.connect(ctx.destination);
        sourceNode.start(0);

    } catch (e) {
        console.error("[Audio] Playback failed:", e);
        if (!isDirectSource) await speakWithDevice(textOrSource, rate);
    }
};

/** Preload only what is already recorded (shared audio base) — generating every example ahead burned the daily voice limit */
export const preloadCachedAudio = (text: string) => {
    if (bufferCache.has(text)) return;
    findGlobalAudio(text).then(url => { if (url) preloadAudio(text, url); }).catch(() => undefined);
};

export const preloadAudio = (text: string, source?: string) => {
    loadAudio(text, source).catch(e => console.debug("Preload failed (non-fatal):", e));
};

/**
 * Retrieve the Audio source (URL preferred, or Base64) for DB saving.
 */
export const getOrGenerateAudio = async (text: string, cachedSource?: string): Promise<string> => {
    if (cachedSource && cachedSource.length > 50) return cachedSource;

    if (stringCache.has(text)) return stringCache.get(text)!;

    const globalUrl = await findGlobalAudio(text);
    if (globalUrl) {
        stringCache.set(text, globalUrl);
        return globalUrl;
    }

    const audioBase64 = await generateAudio(text);
    const savedUrl = await saveGlobalAudio(text, audioBase64);

    const result = savedUrl || audioBase64;
    stringCache.set(text, result);
    return result;
};

/** Slow playback is a real slower reading by the voice (natural sound), not a stretched recording. */
export type SpeechPace = 'slow' | 'veryslow';
const PACE_PREFIX: Record<SpeechPace, string> = { slow: 'slow: ', veryslow: 'very-slow: ' };
const PACE_INSTRUCTION: Record<SpeechPace, string> = {
    slow: ' Speak slowly and clearly, like a teacher dictating to a beginner, keeping a natural intonation.',
    veryslow: ' Speak very slowly and clearly, like a teacher dictating to a beginner: articulate every syllable and make a short pause between words, keeping a natural voice.',
};
/** 1× / 0.9× → normal voice; ~0.75× → slow reading; ~0.5× → very slow reading. */
export const paceForRate = (rate: number): SpeechPace | null => (rate >= 0.85 ? null : rate >= 0.65 ? 'slow' : 'veryslow');
/** Cache key of a text read at a given pace (memory and shared audio base). */
export const paceKey = (text: string, pace: SpeechPace | null) => (pace ? PACE_PREFIX[pace] + text : text);
const splitPaceKey = (key: string): { text: string; pace?: SpeechPace } => {
    for (const pace of Object.keys(PACE_PREFIX) as SpeechPace[]) {
        if (key.startsWith(PACE_PREFIX[pace])) return { text: key.slice(PACE_PREFIX[pace].length), pace };
    }
    return { text: key };
};

export const generateAudio = async (text: string, mode: 'card' | 'story' = 'card', pace?: SpeechPace): Promise<string> => {
    // Prepend language instruction for European Portuguese accent (and the pace for slow versions)
    const ptPTInstruction = `[Speak in European Portuguese (pt-PT), with a Lisbon accent. Do NOT use Brazilian Portuguese.${pace ? PACE_INSTRUCTION[pace] : ''}] `;
    const textWithInstruction = ptPTInstruction + text;

    console.log(`[Gemini TTS] Generating audio for: "${text.substring(0, 30)}..."`);

    // Main voice model first; when its daily limit is used up — the next one (separate quota)
    const models = [env.geminiTtsModel, ...MODELS.ttsFallbacks].filter(m => !exhaustedTtsModels.has(m));
    if (models.length === 0) throw new Error('TTS daily limit reached (per day) for every voice model');
    let lastError: unknown;
    for (const model of models) {
    try {
        const response = await callWithRetry(() => generateContent({
            model,
            contents: { parts: [{ text: textWithInstruction }] },
            config: {
                responseModalities: ["AUDIO"],
                speechConfig: {
                    voiceConfig: {
                        prebuiltVoiceConfig: {
                            voiceName: "Aoede"
                        }
                    }
                }
            }
        }));

        if (response.inlineData?.data) {
            console.log('[Gemini TTS] Audio generated successfully');
            return response.inlineData.data;
        }

        throw new Error("No audio generated");
    } catch (error) {
        lastError = error;
        if (isDailyQuotaError(error)) {
            console.warn(`[Gemini TTS] Daily limit reached for ${model}, trying the next voice model`);
            exhaustedTtsModels.add(model);
            continue;
        }
        console.error('[Gemini TTS] Error:', error);
        throw error;
    }
    }
    throw lastError;
};

/** Voice models whose daily limit is used up in this session — not asked again until reload */
const exhaustedTtsModels = new Set<string>();

/** Last resort: the phone's own voice (pt-PT if installed) — so the 🔊 button never stays silent. */
const speakWithDevice = (text: string, rate = 1): Promise<void> => new Promise(resolve => {
    try {
        const synth = window.speechSynthesis;
        if (!synth) return resolve();
        synth.cancel();
        const u = new SpeechSynthesisUtterance(text);
        const voices = synth.getVoices();
        u.voice = voices.find(v => v.lang === 'pt-PT') || voices.find(v => v.lang.replace('_', '-').toLowerCase() === 'pt-pt') || voices.find(v => v.lang.toLowerCase().startsWith('pt')) || null;
        u.lang = 'pt-PT';
        u.rate = rate;
        u.onend = () => resolve();
        u.onerror = () => resolve();
        synth.speak(u);
    } catch { resolve(); }
});

// ---------- Sequential playback (story read-aloud with highlighting) ----------

let currentNode: AudioBufferSourceNode | null = null;

/** Stops whatever playAndWait started. */
export const stopAudio = () => {
    try { currentNode?.stop(); } catch { /* already stopped */ }
    currentNode = null;
};

/** Plays a text (generated/cached TTS) and resolves when playback ends or is stopped. */
export const playAndWait = async (text: string, rate = 1.0): Promise<void> => {
    const ctx = getAudioContext();
    if (ctx.state === 'suspended') await ctx.resume();
    const pace = paceForRate(rate);
    let buffer: AudioBuffer;
    let playRate = pace ? 1 : rate;
    try {
        try { buffer = await loadAudio(paceKey(text, pace)); }
        catch (e) { if (!pace) throw e; buffer = await loadAudio(text); playRate = rate; }
    } catch {
        return speakWithDevice(text, rate);
    }
    stopAudio();
    await new Promise<void>(resolve => {
        const node = ctx.createBufferSource();
        node.buffer = buffer;
        node.playbackRate.value = playRate;
        node.connect(ctx.destination);
        node.onended = () => { if (currentNode === node) currentNode = null; resolve(); };
        currentNode = node;
        node.start(0);
    });
};
