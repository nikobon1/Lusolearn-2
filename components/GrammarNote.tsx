import React, { useMemo, useState } from 'react';
import { FormCell, FormTable, NoteBlock, parseGrammarNotes } from '../domain/grammarNotes';
import { tr } from '../lib/i18n';

/** Portuguese in quotes ('bom', «a caixa», "ficar") stands out from the explanation */
const Highlight: React.FC<{ text: string }> = ({ text }) => (
    <>
        {text.split(/(['«"“][^'»"”\n]{1,60}['»"”])/g).map((part, i) =>
            i % 2 === 1
                ? <b key={i} className="font-semibold text-amber-950 dark:text-amber-50">{part.slice(1, -1)}</b>
                : <React.Fragment key={i}>{part}</React.Fragment>)}
    </>
);

const Cell: React.FC<{ cell?: FormCell; span?: number }> = ({ cell, span }) => (
    <td colSpan={span} className="border-t border-amber-200/70 px-2 py-1.5 align-top dark:border-amber-800/40">
        {cell ? <>
            <span className="text-[15px] font-bold text-amber-950 dark:text-amber-50">{cell.form}</span>
            {cell.example && <span className="mt-0.5 block text-[11px] leading-snug text-amber-800/80 dark:text-amber-200/70">{cell.example}</span>}
        </> : <span className="text-amber-400">—</span>}
    </td>
);

const Forms: React.FC<{ table: FormTable }> = ({ table }) => {
    const c = table.cells;
    const rows = [{ n: 'sg' as const, label: tr('ед.ч.', 'sg.') }, { n: 'pl' as const, label: tr('мн.ч.', 'pl.') }];
    const th = 'px-2 pb-1 text-left text-[10px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400';
    return (
        <div className="my-2 overflow-hidden rounded-xl border border-amber-200/80 bg-white/60 dark:border-amber-800/40 dark:bg-slate-900/30">
            <table className="w-full table-fixed border-collapse text-left">
                <colgroup><col className="w-12" /><col /><col /></colgroup>
                {table.genders && (
                    <thead><tr><th className={th} /><th className={`${th} pt-1.5`}>{tr('муж. род', 'masc.')}</th><th className={`${th} pt-1.5`}>{tr('жен. род', 'fem.')}</th></tr></thead>
                )}
                <tbody>
                    {rows.map(({ n, label }) => (
                        <tr key={n}>
                            <th className="border-t border-amber-200/70 px-2 py-1.5 align-top text-[11px] font-semibold text-amber-600 dark:border-amber-800/40 dark:text-amber-400">{label}</th>
                            {table.genders
                                ? <><Cell cell={c[`m-${n}`] ?? c[`x-${n}`]} /><Cell cell={c[`f-${n}`]} /></>
                                : <Cell span={2} cell={c[`x-${n}`] ?? c[`m-${n}`] ?? c[`f-${n}`]} />}
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
};

const Block: React.FC<{ block: Exclude<NoteBlock, { kind: 'table' }> }> = ({ block }) => {
    const label = block.label && <b className="font-semibold text-amber-900 dark:text-amber-100">{block.label}{block.text ? ': ' : ''}</b>;
    if (block.kind === 'item') {
        return (
            <li className="flex gap-2">
                <span className="w-4 flex-shrink-0 text-right font-semibold text-amber-500">{block.marker}</span>
                <span className="min-w-0">{label}<Highlight text={block.text} /></span>
            </li>
        );
    }
    return <p className={block.text ? '' : 'pt-1'}>{label}<Highlight text={block.text} /></p>;
};

/** How much is shown before «Показать всё»: whole blocks up to about this many characters */
const PREVIEW_CHARS = 320;

/** Grammar note as a small table of forms and short points instead of one long paragraph */
const GrammarNote: React.FC<{ text: string }> = ({ text }) => {
    const note = useMemo(() => parseGrammarNotes(text), [text]);
    const [open, setOpen] = useState(false);

    // Preview: blocks while they fit (the table always counts as short), at least two
    let used = 0;
    const cut = note.blocks.findIndex((b, i) => {
        used += b.kind === 'table' ? 60 : (b.label?.length || 0) + b.text.length;
        return i >= 2 && used > PREVIEW_CHARS;
    });
    const shown = open || cut === -1 ? note.blocks : note.blocks.slice(0, cut);

    // Consecutive items share one list
    const groups: (NoteBlock | NoteBlock[])[] = [];
    for (const b of shown) {
        const last = groups[groups.length - 1];
        if (b.kind === 'item' && Array.isArray(last)) last.push(b);
        else groups.push(b.kind === 'item' ? [b] : b);
    }

    return (
        <div className="space-y-1.5 leading-relaxed">
            {groups.map((g, i) => Array.isArray(g)
                ? <ul key={i} className="space-y-1">{g.map((b, k) => <Block key={k} block={b as Exclude<NoteBlock, { kind: 'table' }>} />)}</ul>
                : g.kind === 'table' ? (note.table && <Forms key={i} table={note.table} />) : <Block key={i} block={g} />)}
            {cut !== -1 && (
                <button onClick={e => { e.stopPropagation(); setOpen(v => !v); }} className="pt-1 text-xs font-bold text-amber-700 underline-offset-2 hover:underline dark:text-amber-300">
                    {open ? tr('Свернуть ▴', 'Show less ▴') : tr('Показать всё ▾', 'Show all ▾')}
                </button>
            )}
        </div>
    );
};

export default GrammarNote;
