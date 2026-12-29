import { Flashcard } from '../types';

/**
 * Which exercise to show for a card during review.
 * One SRS schedule per card; the exercise gets harder as the card matures:
 *   new / learning  -> recognition (PT -> RU, translation hidden)
 *   interval 1-2 d  -> cloze (sentence from the card's examples with a gap)
 *   interval >= 3 d -> production (RU -> PT, type or say) alternating with cloze
 */
export type Exercise =
    /** First meeting with a new word: everything shown, nothing asked */
    | { type: 'intro' }
    /** First check of a new word in the same session: pick its translation out of a few */
    | { type: 'choice'; options: string[]; answer: number }
    | { type: 'recognition' }
    | { type: 'production' }
    | {
        type: 'cloze';
        before: string;
        answer: string;
        after: string;
        translation: string;
        /** Lemma shown as a hint when the gap holds an inflected form (fiz ← fazer) */
        lemmaHint?: string;
    };

export type AnswerVerdict = 'correct' | 'almost' | 'wrong';

const ARTICLE = /^(o|a|os|as|um|uma|uns|umas)\s+/i;
const PUNCT = /[.,!?¿¡;:"«»()…]/g;

export const stripArticle = (s: string) => s.replace(ARTICLE, '');

const normalize = (s: string) =>
    s.toLowerCase().replace(PUNCT, '').replace(/\s+/g, ' ').trim();

const removeAccents = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '');

const levenshtein = (a: string, b: string): number => {
    if (a === b) return 0;
    const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
        let diag = prev[0];
        prev[0] = i;
        for (let j = 1; j <= b.length; j++) {
            const tmp = prev[j];
            prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
            diag = tmp;
        }
    }
    return prev[b.length];
};

/**
 * Compares a typed answer with the expected Portuguese.
 * - article is optional ("casa" for "a casa")
 * - missing/wrong accents or one typo in a longer word -> "almost"
 */
/**
 * Card answers: like checkAnswer, but a slip only in accents counts as correct (`accentOnly` — show the right spelling),
 * and a phrase template with «…» accepts the frame alone or the frame with any words in the slot.
 * (The conjugation trainer keeps accents strict: falamos ≠ falámos.)
 */
export const checkCardAnswer = (input: string, expected: string): { verdict: AnswerVerdict; accentOnly: boolean; partial?: boolean } => {
    const given = normalize(input);
    if (!given) return { verdict: 'wrong', accentOnly: false };
    if (expected.includes('…')) {
        const [preRaw, postRaw = ''] = expected.split('…');
        const pre = normalize(preRaw), post = normalize(postRaw);
        const fits = (g: string, p: string, q: string) => g.startsWith(p) && g.endsWith(q) && g.length >= p.length + q.length;
        if (fits(given, pre, post) || given === normalize(expected)) return { verdict: 'correct', accentOnly: false };
        if (fits(removeAccents(given), removeAccents(pre), removeAccents(post))) return { verdict: 'correct', accentOnly: true };
        // Only part of the frame around the filler ("para dois" for «Uma mesa para …, por favor.») → almost:
        // the words are right, but the card teaches the whole template
        if (partOfFrame(given, pre, post)) return { verdict: 'almost', accentOnly: false, partial: true };
    }
    const verdict = checkAnswer(input, expected);
    if (verdict !== 'almost') return { verdict, accentOnly: false };
    const target = normalize(expected);
    const accentOnly = [given, stripArticle(given)].some(g => [target, stripArticle(target)].some(v => removeAccents(g) === removeAccents(v)));
    return accentOnly ? { verdict: 'correct', accentOnly: true } : { verdict: 'almost', accentOnly: false };
};

/** The answer = an end of the frame's first half + some filler + a start of its second half, with at least one frame word. */
const partOfFrame = (given: string, pre: string, post: string): boolean => {
    const g = removeAccents(given).split(' ');
    const p = removeAccents(pre).split(' ').filter(Boolean), q = removeAccents(post).split(' ').filter(Boolean);
    let head = 0;
    for (let k = Math.min(p.length, g.length); k > 0; k--) if (p.slice(-k).join(' ') === g.slice(0, k).join(' ')) { head = k; break; }
    let tail = 0;
    for (let k = Math.min(q.length, g.length - head); k > 0; k--) if (q.slice(0, k).join(' ') === g.slice(g.length - k).join(' ')) { tail = k; break; }
    return head + tail > 0 && g.length - head - tail > 0;
};

/** Letters opened by the cloze hint: 1 for short words, 2 for medium, 3 for long — never the whole word. */
export const openLetters = (length: number): number =>
    Math.max(0, Math.min(length <= 4 ? 1 : length <= 7 ? 2 : 3, length - 1));

/** Cloze hint: the first letters of each word, the rest as gaps ("viajante" → "via _ _ _ _ _").
 *  Punctuation and a template's «…» stay visible ("Ainda não sei …" → "Ai _ _ _ _   n _ _   s _ _   …"). */
export const clozeHint = (answer: string): string =>
    answer.trim().split(/\s+/).map(token => {
        const m = token.match(/^([^\p{L}]*)(.*?)([^\p{L}]*)$/u);
        const [, lead, core, trail] = m || ['', '', token, ''];
        if (!core) return token;
        const ch = [...core];
        const open = openLetters(ch.length);
        return lead + ch.slice(0, open).join('') + (open ? ' ' : '') + Array(ch.length - open).fill('_').join(' ') + trail;
    }).join('   ');

export const checkAnswer = (input: string, expected: string): AnswerVerdict => {
    const given = normalize(input);
    const target = normalize(expected);
    if (!given) return 'wrong';

    const variants = Array.from(new Set([target, stripArticle(target)]));
    const givenVariants = Array.from(new Set([given, stripArticle(given)]));

    for (const g of givenVariants) {
        if (variants.includes(g)) return 'correct';
    }
    for (const g of givenVariants) {
        for (const v of variants) {
            if (removeAccents(g) === removeAccents(v)) return 'almost';
            if (v.length >= 5 && levenshtein(removeAccents(g), removeAccents(v)) === 1) return 'almost';
        }
    }
    return 'wrong';
};

const WORD_CHARS = 'a-zA-ZÀ-ÿ';

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const VERB_SUFFIXES: Record<string, string[]> = {
    ar: ['ar', 'o', 'as', 'a', 'amos', 'ámos', 'am', 'ei', 'aste', 'ou', 'aram', 'ava', 'avas', 'ávamos', 'avam', 'arei', 'arás', 'ará', 'aremos', 'arão', 'aria', 'e', 'es', 'emos', 'em', 'ado', 'ada', 'ados', 'adas', 'ando'],
    er: ['er', 'o', 'es', 'e', 'emos', 'em', 'i', 'este', 'eu', 'eram', 'ia', 'ias', 'íamos', 'iam', 'erei', 'erá', 'eremos', 'erão', 'eria', 'a', 'as', 'amos', 'am', 'ido', 'ida', 'idos', 'idas', 'endo'],
    ir: ['ir', 'o', 'es', 'e', 'imos', 'em', 'i', 'iste', 'iu', 'iram', 'ia', 'ias', 'íamos', 'iam', 'irei', 'irá', 'iremos', 'irão', 'iria', 'a', 'as', 'amos', 'am', 'ido', 'ida', 'idos', 'idas', 'indo'],
};

/** Likely word forms of a lemma: regular verb endings or noun/adjective gender and plural. */
const candidateForms = (lemma: string): string[] => {
    const l = lemma.toLowerCase();
    const ending = l.slice(-2);
    if (l.length > 3 && VERB_SUFFIXES[ending]) {
        const stem = l.slice(0, -2);
        return VERB_SUFFIXES[ending].map(suf => stem + suf);
    }
    const forms = [l, l + 's', l + 'es'];
    if (l.endsWith('o')) forms.push(l.slice(0, -1) + 'a', l.slice(0, -1) + 'as');
    if (l.endsWith('ão')) forms.push(l.slice(0, -2) + 'ões', l.slice(0, -2) + 'ães', l.slice(0, -2) + 'ãos');
    if (l.endsWith('l')) forms.push(l.slice(0, -1) + 'is');
    if (l.endsWith('m')) forms.push(l.slice(0, -1) + 'ns');
    return forms;
};

const findWord = (sentence: string, word: string): { start: number; end: number } | null => {
    if (!word) return null;
    const re = new RegExp(`(^|[^${WORD_CHARS}])(${escapeRegExp(word)})(?=[^${WORD_CHARS}]|$)`, 'i');
    const m = re.exec(sentence);
    if (!m) return null;
    const start = m.index + m[1].length;
    return { start, end: start + m[2].length };
};

/**
 * Finds the card's term inside an example sentence: the exact term (with or
 * without article), then known forms (conjugation table of the card), then
 * regular inflections (falo ← falar, casas ← casa). Whole words only.
 */
export const findTermInSentence = (
    sentence: string,
    term: string,
    knownForms: string[] = []
): { start: number; end: number } | null => {
    const lemma = stripArticle(term.trim());
    if (!lemma) return null;

    const exact = findWord(sentence, lemma);
    if (exact) return exact;
    if (/\s/.test(lemma)) return null; // multi-word terms: exact match only

    const forms = [...knownForms, ...candidateForms(lemma)]
        .map(f => f.trim())
        .filter(f => f && !/\s/.test(f))
        .sort((a, b) => b.length - a.length);
    for (const form of forms) {
        const pos = findWord(sentence, form);
        if (pos) return pos;
    }
    return null;
};

/** Forms from the AI-generated conjugation table (handles irregulars: fiz, fez, feito…). */
const conjugationForms = (card: Flashcard): string[] => {
    const tenses = card.conjugation?.isVerb ? card.conjugation.tenses : undefined;
    if (!tenses) return [];
    return Object.values(tenses).flatMap(forms => Object.values(forms || {}) as string[]);
};

export type CefrLevel = 'A1' | 'A2' | 'B1' | 'B2';
export const CEFR_LEVELS: CefrLevel[] = ['A1', 'A2', 'B1', 'B2'];
const levelRank = (level?: string) => {
    const i = CEFR_LEVELS.indexOf(level as CefrLevel);
    return i === -1 ? 0 : i;
};

const wordCount = (s: string) => s.trim().split(/\s+/).length;

/**
 * Gap-fill variants for this card, only from examples at or below the learner's level,
 * simplest first (lowest level, then shortest sentence).
 * Lines from videos (natural speech) are used from A2 up, and only if short.
 */
export const buildClozeOptions = (card: Flashcard, maxLevel: CefrLevel = 'A1'): Extract<Exercise, { type: 'cloze' }>[] => {
    const lemma = stripArticle(card.originalTerm.trim());
    const options: (Extract<Exercise, { type: 'cloze' }> & { _rank: number; _len: number })[] = [];
    const forms = conjugationForms(card);
    const maxRank = levelRank(maxLevel);
    for (const ex of card.examples || []) {
        if (!ex?.sentence) continue;
        if (ex.source) {
            if (maxRank < 1 || wordCount(ex.sentence) > 12) continue;
        } else if (levelRank(ex.level) > maxRank) {
            continue;
        }
        const pos = findTermInSentence(ex.sentence, card.originalTerm, forms);
        if (!pos) continue;
        const answer = ex.sentence.slice(pos.start, pos.end);
        options.push({
            type: 'cloze',
            before: ex.sentence.slice(0, pos.start),
            answer,
            after: ex.sentence.slice(pos.end),
            translation: ex.translation,
            lemmaHint: answer.toLowerCase() !== lemma.toLowerCase() ? lemma : undefined,
            _rank: ex.source ? maxRank : levelRank(ex.level),
            _len: ex.sentence.length,
        });
    }
    return options
        .sort((a, b) => a._rank - b._rank || a._len - b._len)
        .map(({ _rank, _len, ...opt }) => opt);
};

const hash = (s: string) => {
    let h = 0;
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
    return Math.abs(h);
};

/**
 * Picks the exercise. Deterministic for a card on a given day/attempt,
 * but rotates between days so the same card is practised in different ways.
 */
export const chooseExercise = (card: Flashcard, attempt = 0, now = Date.now(), maxLevel: CefrLevel = 'A1'): Exercise => {
    // New cards and cards re-shown after a mistake in this session: plain recognition first
    if (card.interval <= 0 || attempt > 0) return { type: 'recognition' };

    const day = Math.floor(now / 86_400_000);
    const seed = hash(card.id) + day + attempt;
    const clozes = buildClozeOptions(card, maxLevel);
    // Rotate only among the simplest sentences (the lowest available level, up to two shortest)
    const easiest = clozes.slice(0, Math.min(2, clozes.length));

    if (card.interval < 3) {
        return easiest.length ? easiest[seed % easiest.length] : { type: 'recognition' };
    }

    // Mature card: alternate production and cloze
    if (easiest.length && seed % 2 === 1) return easiest[seed % easiest.length];
    return { type: 'production' };
};


const sameMeaning = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * «What does o mercado mean?» — the card's translation plus up to 3 translations of other cards.
 * Null when the deck has no other words to choose from.
 */
export const buildChoice = (card: Flashcard, pool: Flashcard[], random: () => number = Math.random): Exercise | null => {
    const seen = new Set<string>([card.translation.trim().toLowerCase()]);
    const candidates: string[] = [];
    for (const c of [...pool].sort(() => random() - 0.5)) {
        const t = (c.translation || '').trim();
        if (!t || c.id === card.id || c.originalTerm === card.originalTerm || seen.has(t.toLowerCase()) || sameMeaning(t, card.translation)) continue;
        seen.add(t.toLowerCase());
        candidates.push(t);
        if (candidates.length === 3) break;
    }
    if (candidates.length === 0) return null;
    const options = [...candidates, card.translation.trim()].sort(() => random() - 0.5);
    return { type: 'choice', options, answer: options.indexOf(card.translation.trim()) };
};
