/**
 * Grammar notes come from the AI as one long string: lists glued into a paragraph ("…числам: - Мужской
 * род, …: 'bom' (…) - Женский род, …"), numbered points without line breaks, sentences without spaces.
 * This turns such a note into a small table of forms (gender × number) and short blocks.
 */

export type Gender = 'm' | 'f' | null;
export type GNumber = 'sg' | 'pl';
export interface FormCell { form: string; example?: string }
export interface FormTable { genders: boolean; cells: Partial<Record<`${'m' | 'f' | 'x'}-${GNumber}`, FormCell>> }
export type NoteBlock =
    | { kind: 'table' }
    | { kind: 'item'; text: string; marker: string; label?: string }
    | { kind: 'text'; text: string; label?: string };
export interface ParsedNote { table: FormTable | null; blocks: NoteBlock[] }

const TABLE = '\u0000TABLE\u0000';
/** Where a form was taken out of the text */
const GONE = '\u0001';
const Q = `['«"“‘]`, QE = `['»"”’]`;
const gender = (s: string): Gender => (/^(м|муж|masc)/i.test(s) ? 'm' : /^(ж|жен|fem)/i.test(s) ? 'f' : null);
const number = (s: string): GNumber => (/^(ед|sing)/i.test(s) ? 'sg' : 'pl');

const G = String.raw`(мужской род|женский род|м\.\s?р\.|ж\.\s?р\.|masculine|feminine)`;
const N = String.raw`(единственное число|множественное число|ед\.\s?ч\.|мн\.\s?ч\.|singular|plural)`;
const EX = String.raw`(?:\s*\(([^()]*)\))?`;
const FORM_QUOTED = `${Q}([^'»"”’]{1,40})${QE}`;
const FORM_BARE = String.raw`([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ' -]{0,30}?)`;

/** Every way the AI writes a form; each match gives gender, number, form, example */
const PATTERNS: { re: RegExp; pick: (m: RegExpExecArray) => { g: Gender; n: GNumber; form: string; ex?: string } }[] = [
    // "Мужской род, единственное число: 'bom' (o bom aluno - хороший ученик)" / "м.р. ед.ч.: bom"
    { re: new RegExp(`${G}\\s*,?\\s*${N}\\s*:\\s*(?:${FORM_QUOTED}|${FORM_BARE}(?=\\s*[(,;.]|\\s+-\\s|$))${EX}`, 'giu'),
      pick: m => ({ g: gender(m[1]), n: number(m[2]), form: m[3] || m[4], ex: m[5] }) },
    // "единственное число, мужской род: …"
    { re: new RegExp(`${N}\\s*,?\\s*${G}\\s*:\\s*(?:${FORM_QUOTED}|${FORM_BARE}(?=\\s*[(,;.]|\\s+-\\s|$))${EX}`, 'giu'),
      pick: m => ({ g: gender(m[2]), n: number(m[1]), form: m[3] || m[4], ex: m[5] }) },
    // "«outro» (м.р. ед.ч.)"
    { re: new RegExp(`${FORM_QUOTED}\\s*\\(\\s*${G}\\s*,?\\s*${N}\\s*\\)`, 'giu'),
      pick: m => ({ g: gender(m[2]), n: number(m[3]), form: m[1] }) },
    // "Единственное число: «a caixa» (коробка)" — number only
    { re: new RegExp(`(?<![а-яё] )${N}\\s*:\\s*${FORM_QUOTED}${EX}`, 'giu'),
      pick: m => ({ g: null, n: number(m[1]), form: m[2], ex: m[3] }) },
];

/** Line breaks the AI left out: numbered points, glued dash lists, sentences without a space */
const restoreBreaks = (text: string) =>
    text.replace(/\r/g, '')
        .replace(/^[ \t]*[*•][ \t]+/gm, '- ')                                   // markdown bullets
        .replace(/([:.!?)»"'])[ \t]*[-–•][ \t]+(?=[А-ЯЁA-Z«"'“0-9])/g, '$1\n- ')  // "…: - Item - Item"
        .replace(/([^\n\d])[ \t]*(?<!\d)(\d{1,2})\.[ \t]+(?=[А-ЯЁA-Z«"'“])/g, '$1\n$2. ') // "…:1. Item).2. Item"
        .replace(/([а-яёa-z)»"'.!?:])(?=[А-ЯЁ][а-яё]+[ \t]?[а-яё]*:)/g, '$1\n')   // "рода.Единственное число:"
        .replace(/([а-яё)»"'][.!?])(?=[А-ЯЁ«"“])/g, '$1\n')                     // "рода.Основные", "кассу.«Abrir"
        .replace(/([.!?)»])[ \t]+(?=[А-ЯЁ][а-яё]+(?:[ \t][а-яё]+){0,4}:(?:\s|$))/g, '$1\n') // "…(Удачи!) Сравнительная степень:"
        .replace(/([а-яё]:)(?=[«"'“])/g, '$1 ');

const LABEL = /^([А-ЯЁA-Z][^:«"'“\n]{1,38}):\s+(?=\S)/;

export const parseGrammarNotes = (raw: string): ParsedNote => {
    let text = restoreBreaks(raw.trim());

    // Forms → table; the first one leaves a placeholder where the table goes
    const cells: FormTable['cells'] = {};
    let found = 0;
    let anyGender = false;
    for (const { re, pick } of PATTERNS) {
        text = text.replace(re, (...args) => {
            const m = args.slice(0, -2) as unknown as RegExpExecArray;
            const { g, n, form, ex } = pick(m);
            const key = `${g ?? 'x'}-${n}` as const;
            const f = form?.trim() || '';
            // "артикль «o» (мужской род, единственное число)" is about the article, not a form of the word
            if (!f || /^(o|a|os|as|um|uma|uns|umas)$/i.test(f) || cells[key]) return m[0];
            cells[key] = { form: f.replace(/^\p{Lu}(?=\p{Ll}|\s\p{Ll})/u, c => c.toLowerCase()), example: ex?.trim() || undefined };
            if (g) anyGender = true;
            return found++ === 0 ? TABLE : GONE;
        });
    }
    const table: FormTable | null = found >= 2 ? { genders: anyGender, cells } : null;
    if (!table) text = text.replace(TABLE, () => {
        const only = Object.values(cells)[0];
        return only ? `${only.form}${only.example ? ` (${only.example})` : ''}` : '';
    });

    // Leftovers of the removed list: empty "- " items, dangling separators
    const lines = text.split('\n')
        // a list item whose form went into the table: what's left after it is ordinary text
        .map(l => l.replace(new RegExp(`^\\s*[-–•]\\s*(?=[${GONE}\\u0000])`), ''))
        .map(l => l.replace(new RegExp(GONE, 'g'), ' ').replace(/\s*(?:[-–,;]\s*)+$/, '').replace(/[ \t]{2,}/g, ' ').trim())
        .filter(l => l && !/^[-–,;.:\s]+$/.test(l));

    const blocks: NoteBlock[] = [];
    for (const line of lines) {
        const parts = line.split(TABLE);
        parts.forEach((part, i) => {
            if (i > 0) blocks.push({ kind: 'table' });
            const t = part.replace(/^\s*(?:[,;.]\s*)+/, '').trim();
            if (!t || /^[-–,;.:\s]+$/.test(t)) return;
            const item = t.match(/^(?:[-–•]|(\d{1,2})\.)\s+(.*)$/s);
            const body = item ? item[2] : t;
            // "Выражения:" alone on a line — a heading
            if (!item && /^[^:]{2,60}:$/.test(body)) { blocks.push({ kind: 'text', text: '', label: body.slice(0, -1) }); return; }
            const lm = body.match(LABEL);
            const label = lm ? lm[1] : undefined;
            const rest = lm ? body.slice(lm[0].length) : body;
            if (item) blocks.push({ kind: 'item', marker: item[1] ? `${item[1]}.` : '•', text: rest, label });
            else blocks.push({ kind: 'text', text: rest, label });
        });
    }
    if (table && !blocks.some(b => b.kind === 'table')) blocks.unshift({ kind: 'table' });
    return { table, blocks };
};
