import { imageMime } from "../lib/imageMime";
import { generateContent, callWithRetry, isAiAccountError } from "./client";
import { findGlobalImage, saveGlobalImage, uploadBase64File } from "./supabase";
import { supabase } from "./supabase";
import { MODELS } from '../shared/models';
import { buildImagePrompt, defaultScene, isCurrentStyle, STYLE_FOLDER } from '../shared/imageStyle';

// Orchestrator for Images: Cache -> GenAI -> Save -> Return
export const getOrGenerateImage = async (prompt: string, word: string): Promise<string> => {
    // 1. Check Global Cache first
    const cachedUrl = await findGlobalImage(word);
    if (cachedUrl) {
        console.log(`[Image] ☁️ Global Cache HIT: "${word}"`);
        return cachedUrl;
    }

    console.log(`[Image] 💨 Global Cache MISS: "${word}"`);

    // 2. Generate
    console.log(`[Image] 🤖 Generating AI Image for: "${word}"`);
    const base64Image = await generateImage(prompt);

    // 3. Save to Global Cache (async)
    const savedUrl = await saveGlobalImage(word, base64Image);

    if (savedUrl) {
        console.log(`[Image] 💾 Saved to Global Cache: "${word}"`);
        return savedUrl;
    }

    return `data:${imageMime(base64Image).mime};base64,${base64Image}`;
};

export const generateImage = async (prompt: string): Promise<string> => {
    const response = await callWithRetry(() => generateContent({
        model: MODELS.image,
        contents: { parts: [{ text: prompt }] },
        // Gemini 3.x image models default to a wide 16:9 frame; cards show a square-ish picture
        config: { imageConfig: { aspectRatio: '1:1' } },
    }));

    if (response.inlineData?.data) {
        return response.inlineData.data;
    }

    throw new Error("No image generated");
};

/** Does the picture actually load? (false for deleted files / dead links). */
export const imageLoads = (url: string, timeoutMs = 10000): Promise<boolean> =>
    new Promise(resolve => {
        const img = new Image();
        const timer = window.setTimeout(() => { img.src = ''; resolve(false); }, timeoutMs);
        img.onload = () => { window.clearTimeout(timer); resolve(img.naturalWidth > 0); };
        img.onerror = () => { window.clearTimeout(timer); resolve(false); };
        img.src = url;
    });

/** Cards whose picture is missing, doesn't load, or is in an old style. Checks several at a time. */
export const findCardsNeedingImages = async <T extends { id: string; imageUrl?: string }>(
    cards: T[],
    onProgress?: (checked: number, total: number) => void,
): Promise<T[]> => {
    const result: T[] = [];
    let checked = 0;
    const queue = [...cards];
    const worker = async () => {
        while (queue.length) {
            const card = queue.shift()!;
            // Old-style pictures are redrawn anyway — only current-style ones need a load check
            const ok = isCurrentStyle(card.imageUrl) && await imageLoads(card.imageUrl!);
            if (!ok) result.push(card);
            onProgress?.(++checked, cards.length);
        }
    };
    await Promise.all(Array.from({ length: 6 }, worker));
    return result;
};

/**
 * Draws pictures in the current house style for the given cards (missing, broken or old-style).
 * The shared picture base is used first; one picture per word even if several cards share it.
 */
export const regenerateMissingImages = async (
    cards: Array<{ id: string; originalTerm: string; translation: string; imageUrl?: string; imagePrompt?: string }>,
    onProgress: (current: number, total: number, word: string) => void,
    onCardUpdated: (cardId: string, imageUrl: string) => void
): Promise<number> => {
    let done = 0;
    let regenerated = 0;
    const byWord = new Map<string, Promise<string>>();
    const queue = [...cards];

    const pictureFor = (card: typeof cards[number]) => {
        const key = card.originalTerm.trim().toLowerCase();
        if (!byWord.has(key)) {
            byWord.set(key, (async () => {
                const prompt = buildImagePrompt(card.imagePrompt || defaultScene(card.originalTerm, card.translation));
                let imageUrl = await getOrGenerateImage(prompt, card.originalTerm);
                // The shared picture for this word may itself be broken — then make a fresh one
                if (imageUrl.startsWith('http') && !(await imageLoads(imageUrl))) {
                    const base64 = await generateImage(prompt);
                    const { mime, ext } = imageMime(base64);
                    imageUrl = (await uploadBase64File('global-images', `${STYLE_FOLDER}repair/${card.id}_${Date.now()}.${ext}`, base64, mime)) || `data:${mime};base64,${base64}`;
                }
                return imageUrl;
            })());
        }
        return byWord.get(key)!;
    };

    const worker = async () => {
        while (queue.length) {
            const card = queue.shift()!;
            try {
                const imageUrl = await pictureFor(card);
                await supabase.from('flashcards').update({ image_url: imageUrl }).eq('id', card.id);
                onCardUpdated(card.id, imageUrl);
                regenerated++;
            } catch (error) {
                console.error(`Failed to regenerate image for ${card.originalTerm}:`, error);
                // A spend cap or billing problem won't fix itself — stop instead of failing every card
                if (isAiAccountError(error)) { queue.length = 0; throw error; }
            }
            onProgress(++done, cards.length, card.originalTerm);
        }
    };
    await Promise.all(Array.from({ length: 3 }, worker));
    return regenerated;
};

/**
 * Draws pictures in advance for words the learner will add later (e.g. the next words of «С нуля»),
 * so cards made from them get a picture instantly. Words already drawn in the current style are skipped.
 * Scenes come from the shared word base when the word is there.
 */
export const findWordsWithoutPictures = async (words: string[]): Promise<string[]> => {
    const missing: string[] = [];
    const queue = [...words];
    const worker = async () => {
        while (queue.length) {
            const w = queue.shift()!;
            if (!(await findGlobalImage(w))) missing.push(w);
        }
    };
    await Promise.all(Array.from({ length: 6 }, worker));
    return words.filter(w => missing.includes(w));
};

export const pregenerateImages = async (
    entries: Array<{ word: string; translation: string }>,
    onProgress: (done: number, total: number, word: string) => void,
): Promise<{ drawn: number; failed: number }> => {
    const { normalizeTerm } = await import('../shared/wordKeys');
    const scenes = new Map<string, string>();
    const { data } = await supabase.from('word_entries').select('term_key, image_prompt').in('term_key', entries.map(e => normalizeTerm(e.word)));
    (data || []).forEach((r: { term_key: string; image_prompt: string | null }) => { if (r.image_prompt && !scenes.has(r.term_key)) scenes.set(r.term_key, r.image_prompt); });

    let done = 0, drawn = 0, failed = 0;
    const queue = [...entries];
    const worker = async () => {
        while (queue.length) {
            const e = queue.shift()!;
            try {
                const scene = scenes.get(normalizeTerm(e.word)) || defaultScene(e.word, e.translation);
                const url = await getOrGenerateImage(buildImagePrompt(scene), e.word);
                if (url.startsWith('http')) drawn++; else failed++; // data: URL = not saved to the shared base
            } catch (error) {
                failed++;
                if (isAiAccountError(error)) { queue.length = 0; throw error; }
            }
            onProgress(++done, entries.length, e.word);
        }
    };
    await Promise.all(Array.from({ length: 3 }, worker));
    return { drawn, failed };
};
