/**
 * "How do you say it in Portuguese?" with a synonym: the card asks for «achar» (считать, думать;
 * находить), the learner writes «pensar» (думать). That's not a mistake — it's another right word.
 * A synonym is a known Portuguese word (the learner's cards or the frequency dictionary) whose
 * translation shares a meaning with the card's.
 */

export interface WordMeaning { term: string; translation: string }

const ARTICLE = /^(o|a|os|as|um|uma|uns|umas)\s+/i;
const plainPt = (s: string) =>
    s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[.,!?¿¡;:"«»()…]/g, '').replace(/\s+/g, ' ').trim().replace(ARTICLE, '');

/** "считать, думать; находить (что-л.)" → ["считать", "думать", "находить"] */
export const meanings = (ru: string): string[] =>
    ru.toLowerCase().replace(/ё/g, 'е')
        .replace(/\([^)]*\)/g, ' ')
        .replace(/(^|\s)(что|кого|кому|чему|чем|ком|чего)-(л|либо)\.?/g, ' ')
        .split(/[,;/]/)
        .map(m => m.replace(/[^\p{L}\s-]/gu, ' ').replace(/\s+/g, ' ').trim())
        .filter(m => m.length > 1);

/** Two translations share a meaning: an equal meaning ("думать" = "думать") */
export const shareMeaning = (a: string, b: string): string | null => {
    const mb = new Set(meanings(b));
    return meanings(a).find(m => mb.has(m)) ?? null;
};

export interface SynonymHit { term: string; translation: string; meaning: string }

/** The answer is another word with the same meaning (null: it isn't, or it's the expected word itself). */
export const findSynonym = (given: string, card: WordMeaning, pool: WordMeaning[]): SynonymHit | null => {
    const g = plainPt(given);
    if (!g || g === plainPt(card.term)) return null;
    for (const item of pool) {
        if (plainPt(item.term) !== g || plainPt(item.term) === plainPt(card.term)) continue;
        const meaning = shareMeaning(item.translation, card.translation);
        if (meaning) return { term: item.term, translation: item.translation, meaning };
    }
    return null;
};

/** Hint for a second try: "achar" → "a _ _ _ _", "o tamanho" → "o t _ _ _ _ _ _", "ir ter com" → "i _   t _ _   c _ _", "sentar-se" → "s _ _ _ _ _-se" */
export const letterHint = (term: string): string => {
    const m = term.match(ARTICLE);
    const article = m ? m[0] : '';
    const [body, reflexive] = term.slice(article.length).split(/(?=-(?:se|me|te|nos)$)/);
    const words = body.split(/\s+/).map(w => w[0] + ' _'.repeat(Math.max(0, [...w].length - 1)));
    return article + words.join('   ') + (reflexive || '');
};
