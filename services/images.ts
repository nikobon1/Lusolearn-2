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
