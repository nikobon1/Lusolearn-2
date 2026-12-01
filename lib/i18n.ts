/**
 * Interface language. Fixed for the lifetime of the page: switching saves the choice and reloads,
 * so every label (including ones computed when a module loads) is in the same language.
 * Usage: tr('Русский текст', 'English text').
 */
export type Lang = 'ru' | 'en';

const KEY = 'luso_lang';

interface Stored { lang: Lang; explicit: boolean }

const readStored = (): Stored | null => {
    try {
        const raw = localStorage.getItem(KEY);
        if (!raw) return null;
        const v = JSON.parse(raw) as Stored;
        return v.lang === 'ru' || v.lang === 'en' ? v : null;
    } catch { return null; }
};

/** Russian for Russian, Ukrainian, Belarusian and Kazakh browser languages; English otherwise. */
const detect = (): Lang => {
    try {
        const langs = navigator.languages?.length ? navigator.languages : [navigator.language];
        return langs.some(l => /^(ru|uk|be|kk)\b/i.test(l)) ? 'ru' : 'en';
    } catch { return 'ru'; }
};

/** Someone who used the app before languages existed (cards, settings or a sign-in on this device) keeps Russian. */
const isExistingUser = () => {
    try {
        for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i) || '';
            if (k.startsWith('luso_') || k.startsWith('sb-') || k === 'theme') return true;
        }
    } catch { /* storage unavailable */ }
    return false;
};

const stored = typeof window !== 'undefined' ? readStored() : null;
export const lang: Lang = stored?.lang ?? (typeof window === 'undefined' ? 'ru' : isExistingUser() ? 'ru' : detect());
/** The learner picked the language themselves (not auto-detected) */
export const langChosen = !!stored?.explicit;
export const locale = lang === 'en' ? 'en-GB' : 'ru-RU';

if (typeof document !== 'undefined') document.documentElement.lang = lang;

export const tr = (ru: string, en: string): string => (lang === 'en' ? en : ru);

/** Saves the language and reloads the app in it. */
export const setLang = (next: Lang, explicit = true) => {
    try { localStorage.setItem(KEY, JSON.stringify({ lang: next, explicit })); } catch { /* storage unavailable */ }
    if (next !== lang) window.location.reload();
};

/** Language the AI writes translations and explanations in (prompts are in English). */
export const AI_LANG: 'Russian' | 'English' = lang === 'en' ? 'English' : 'Russian';
