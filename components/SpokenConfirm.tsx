import React, { useEffect, useRef, useState } from 'react';
import { MicIcon } from './Icons';
import { tr } from '../lib/i18n';

interface Props {
    /** What speech recognition heard */
    heard: string;
    /** The learner agrees (possibly after fixing the text): check this text */
    onConfirm: (text: string) => void;
    /** Record again */
    onRetry: () => void;
    confirmLabel?: string;
}

/**
 * Recognition is not always right: before a spoken answer is checked, the learner sees what was heard
 * and either confirms it (fixing a misheard word if needed) or says it again.
 */
const SpokenConfirm: React.FC<Props> = ({ heard, onConfirm, onRetry, confirmLabel }) => {
    const [text, setText] = useState(heard);
    const ref = useRef<HTMLTextAreaElement>(null);
    useEffect(() => { setText(heard); }, [heard]);
    const confirm = () => { if (text.trim()) onConfirm(text.trim()); };

    return (
        <div className="w-full space-y-2 rounded-2xl border-2 border-violet-300 bg-violet-50 p-3 text-left dark:border-violet-700 dark:bg-violet-900/20" onClick={e => e.stopPropagation()}>
            <p className="text-xs font-bold uppercase tracking-widest text-violet-700 dark:text-violet-300">🎤 {tr('Распознано — так?', 'Heard — is that right?')}</p>
            <textarea ref={ref} value={text} onChange={e => setText(e.target.value)} rows={2} lang="pt-PT" spellCheck={false}
                onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); confirm(); } }}
                className="w-full resize-none rounded-xl border border-violet-200 bg-white px-3 py-2 text-lg text-slate-800 outline-none focus:border-violet-500 dark:border-violet-800 dark:bg-slate-800 dark:text-white" />
            <p className="text-xs text-slate-500 dark:text-slate-400">{tr('Если распозналось неверно — скажите заново или поправьте текст.', 'If it was misheard, say it again or fix the text.')}</p>
            <div className="grid grid-cols-2 gap-2">
                <button onClick={onRetry} className="flex items-center justify-center gap-1.5 rounded-2xl bg-white py-3 text-sm font-bold text-violet-700 shadow-sm hover:bg-violet-100 dark:bg-slate-700 dark:text-violet-300 dark:hover:bg-slate-600">
                    <MicIcon className="h-4 w-4" /> {tr('Сказать заново', 'Say it again')}</button>
                <button onClick={confirm} disabled={!text.trim()} className="rounded-2xl bg-emerald-600 py-3 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-40">
                    ✓ {confirmLabel || tr('Да, проверить', 'Yes, check')}</button>
            </div>
        </div>
    );
};

export default SpokenConfirm;
