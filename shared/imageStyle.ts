/**
 * One picture style for every card: a flat icon-like illustration ("style A").
 * Simple, unambiguous pictures are remembered best (line drawings beat photos for delayed retention),
 * and the word itself must never appear on the picture — it would give the answer away.
 */
export const IMAGE_STYLE_ID = 'flat';

const STYLE = 'Flat vector illustration in a clean modern icon style: bold simple shapes, clean dark outlines of even thickness, a limited soft color palette, no gradients, no shadows, plain white background, the subject centered with generous margins.';
const RULES = ' Show ONE clear main subject or action that is instantly recognisable at a small size; for an abstract word, show a simple everyday situation that makes the meaning obvious. Ignore any photography or art-style words in the scene description. No text, no letters, no numbers, no signs, no logos, no watermark.';

/** Full image prompt: the house style plus the scene for this word. */
export const buildImagePrompt = (scene: string) => `${STYLE} Scene: ${scene.trim().replace(/\.$/, '')}.${RULES}`;

/** Fallback scene when a card has no stored visual prompt. */
export const defaultScene = (word: string, translation: string) =>
    `${translation} (what the Portuguese word ${word} means), shown as one simple everyday object or action`;

/** A phrase-template card («Posso …?») has no single object to draw: picture its first example as a situation. */
export const templateScene = (card: { originalTerm: string; translation: string; examples?: { sentence: string; translation?: string }[] }) => {
    const ex = card.examples?.find(e => e.sentence);
    return ex
        ? `an everyday situation where someone says "${ex.sentence}" (${ex.translation || card.translation}): the people and objects of that moment`
        : `an everyday situation for the phrase "${card.originalTerm}" (${card.translation}): the people and objects of that moment`;
};

/** Phrase-template cards: added from «Фразы» with the «шаблон» tag, or a term with a «…» slot */
export const isTemplateCard = (card: { originalTerm: string; tags?: string[] }) =>
    !!card.tags?.includes('шаблон') || card.originalTerm.includes('…');

/** Pictures made in the current style are stored under this folder of the global-images bucket. */
export const STYLE_FOLDER = `${IMAGE_STYLE_ID}/`;
export const isCurrentStyle = (url?: string) => !!url && url.includes(`/global-images/${STYLE_FOLDER}`);

/** Key in the shared picture cache: separate from old-style entries so they are never reused. */
export const cacheKey = (word: string) => `${IMAGE_STYLE_ID}|${word.trim().toLowerCase()}`;
