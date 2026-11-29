import { imageMime } from "../lib/imageMime";
import { generateContent, callWithRetry } from "./client";
import { findGlobalImage, saveGlobalImage, uploadBase64File } from "./supabase";
import { supabase } from "./supabase";
import { MODELS } from '../shared/models';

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

/** Cards whose picture is missing or doesn't load. Checks several at a time. */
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
            const ok = !!card.imageUrl && await imageLoads(card.imageUrl);
            if (!ok) result.push(card);
            onProgress?.(++checked, cards.length);
        }
    };
    await Promise.all(Array.from({ length: 6 }, worker));
    return result;
};

// Regenerate images for the given cards (missing or broken); the shared picture base is used first, generation only if needed
export const regenerateMissingImages = async (
    cards: Array<{ id: string; originalTerm: string; translation: string; imageUrl?: string }>,
    onProgress: (current: number, total: number, word: string) => void,
    onCardUpdated: (cardId: string, imageUrl: string) => void
): Promise<number> => {
    const cardsWithoutImages = cards;
    let regenerated = 0;

    for (let i = 0; i < cardsWithoutImages.length; i++) {
        const card = cardsWithoutImages[i];
        onProgress(i + 1, cardsWithoutImages.length, card.originalTerm);

        try {
            const prompt = `A photorealistic educational flashcard image for "${card.originalTerm}" (${card.translation}). Show one concrete real-world scene or object with a single clear main subject, realistic textures, natural proportions, and natural lighting. If the word is abstract, show an everyday human situation that clearly demonstrates it. No abstract art, no symbolism, no surreal elements, no flat vector style, no watercolor style, no text, no letters, no logos.`;
            let imageUrl = await getOrGenerateImage(prompt, card.originalTerm);
            // The shared picture for this word may itself be broken — then make a fresh one for this card
            if (!(await imageLoads(imageUrl))) {
                const base64 = await generateImage(prompt);
                const { mime, ext } = imageMime(base64);
                imageUrl = (await uploadBase64File('global-images', `repair/${card.id}_${Date.now()}.${ext}`, base64, mime)) || `data:${mime};base64,${base64}`;
            }

            // Update in database
            await supabase
                .from('flashcards')
                .update({ image_url: imageUrl })
                .eq('id', card.id);

            onCardUpdated(card.id, imageUrl);
            regenerated++;

            // Small delay to avoid rate limiting
            await new Promise(resolve => setTimeout(resolve, 500));
        } catch (error) {
            console.error(`Failed to regenerate image for ${card.originalTerm}:`, error);
        }
    }

    return regenerated;
};
