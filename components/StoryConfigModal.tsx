import React, { useState, useMemo } from 'react';
import { Folder } from '../types';
import { BookIcon, XIcon, PlusIcon } from './Icons';

import { tr } from '../lib/i18n';
export interface StoryConfig {
    count: number;
    source: 'consolidate' | 'folder' | 'recent';
    folderId?: string;
    recentDays?: number;
    /** Next episode of the ongoing series instead of a standalone story */
    series: boolean;
}

interface StoryConfigModalProps {
    folders: Folder[];
    currentFolderId: string;
    totalCards: number;
    onClose: () => void;
    onGoToCreate: () => void;
    onStart: (config: StoryConfig) => void;
}

const StoryConfigModal: React.FC<StoryConfigModalProps> = ({ folders, currentFolderId, totalCards, onClose, onGoToCreate, onStart }) => {
    const [count, setCount] = useState(5);
    const [source, setSource] = useState<StoryConfig['source']>('consolidate');
    const [series, setSeries] = useState(true);
    const [selectedFolder, setSelectedFolder] = useState(currentFolderId === 'all' ? 'all' : currentFolderId);
    const [recentDays, setRecentDays] = useState<number>(7);


    const uniqueFolders = useMemo(() => {
        const seen = new Set<string>();
        const result: Folder[] = [];
        const sortedInput = [...folders].sort((a, b) => a.name.localeCompare(b.name));
        for (const f of sortedInput) {
            const lowerName = f.name.toLowerCase();
            if (!seen.has(lowerName)) {
                seen.add(lowerName);
                result.push(f);
            }
        }
        return result;
    }, [folders]);

    if (totalCards < 3) {
        return (
            <div className="absolute inset-0 z-[70] bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
                <div className="bg-white dark:bg-slate-800 rounded-2xl w-full max-w-sm p-8 shadow-2xl animate-in fade-in zoom-in duration-200 text-center">
                    <div className="w-16 h-16 bg-amber-100 dark:bg-amber-900/30 rounded-full flex items-center justify-center mx-auto mb-4 text-amber-600 dark:text-amber-400">
                        <BookIcon className="w-8 h-8" />
                    </div>
                    <h3 className="text-xl font-bold text-slate-800 dark:text-white mb-2">{tr('Начните с малого', 'Start small')}</h3>
                    <p className="text-slate-500 dark:text-slate-400 text-sm mb-6 leading-relaxed">
                        {tr('Чтобы ИИ мог сочинить историю, нам нужно хотя бы 3 слова. В вашем словаре пока пустовато. Добавим первые слова?', 'For the AI to write a story, we need at least 3 words. Your dictionary is still quite empty. Shall we add your first words?')}</p>
                    <div className="space-y-3">
                        <button 
                            onClick={() => { onClose(); onGoToCreate(); }}
                            className="w-full py-3.5 bg-emerald-600 text-white font-bold rounded-xl shadow-lg hover:bg-emerald-700 transition-all"
                        >
                            <PlusIcon className="w-5 h-5 inline-block mr-2" />
                            {tr('Добавить слова', 'Add words')}</button>
                        <button onClick={onClose} className="w-full py-3 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 text-sm font-bold">
                            {tr('Позже', 'Later')}</button>
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div className="absolute inset-0 z-[70] bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-white dark:bg-slate-800 rounded-2xl w-full max-w-sm p-6 shadow-2xl animate-in fade-in zoom-in duration-200">
                <div className="flex justify-between items-center mb-6">
                    <h3 className="text-lg font-bold text-slate-800 dark:text-white flex items-center gap-2"><BookIcon className="w-5 h-5 text-amber-600" /> {tr('Параметры истории', 'Story settings')}</h3>
                    <button onClick={onClose} className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-300"><XIcon className="w-5 h-5" /></button>
                </div>

                <div className="mb-6">
                    <label className="block text-xs font-bold text-slate-400 uppercase mb-2">{tr('Откуда брать слова?', 'Where to take words from?')}</label>
                    <div className="flex bg-slate-100 dark:bg-slate-700 p-1 rounded-lg mb-4">
                        <button onClick={() => setSource('consolidate')} className={`flex-1 py-2 text-xs font-bold rounded-md transition-all ${source === 'consolidate' ? 'bg-white dark:bg-slate-600 text-emerald-600 dark:text-emerald-400 shadow' : 'text-slate-500 dark:text-slate-400'}`}>{tr('Закрепить', 'Consolidate')}</button>
                        <button onClick={() => setSource('folder')} className={`flex-1 py-2 text-xs font-bold rounded-md transition-all ${source === 'folder' ? 'bg-white dark:bg-slate-600 text-blue-600 dark:text-blue-400 shadow' : 'text-slate-500 dark:text-slate-400'}`}>{tr('Папка', 'Folder')}</button>
                        <button onClick={() => setSource('recent')} className={`flex-1 py-2 text-xs font-bold rounded-md transition-all ${source === 'recent' ? 'bg-white dark:bg-slate-600 text-amber-600 dark:text-amber-400 shadow' : 'text-slate-500 dark:text-slate-400'}`}>{tr('Недавние', 'Recent')}</button>
                    </div>

                    {source === 'folder' && (
                        <select 
                            value={selectedFolder} 
                            onChange={(e) => setSelectedFolder(e.target.value)}
                            className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-600 text-sm bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-emerald-500 outline-none"
                        >
                            <option value="all">{tr('Все папки', 'All folders')}</option>
                            <option value="default">{tr('Без категории', 'Uncategorised')}</option>
                            {uniqueFolders.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
                        </select>
                    )}

                    {source === 'consolidate' && (
                        <p className="rounded-xl bg-emerald-50 p-3 text-xs text-emerald-800 dark:bg-emerald-900/20 dark:text-emerald-200">
                            {tr('Слова, которые сейчас закрепляются: трудные, недавно выученные и сегодняшние новые. Встретить их в тексте — лучший способ запомнить.', 'Words you\'re consolidating now: hard ones, recently learned and today\'s new words. Meeting them in a text is the best way to remember them.')}</p>
                    )}

                    {source === 'recent' && (
                        <div className="p-3 bg-amber-50 dark:bg-amber-900/20 border border-amber-100 dark:border-amber-800/30 rounded-xl">
                            <p className="text-xs font-bold text-amber-800 dark:text-amber-200 mb-2 uppercase">{tr('За какой период?', 'Over what period?')}</p>
                            <div className="flex gap-2">
                                <button 
                                    onClick={() => setRecentDays(1)}
                                    className={`flex-1 py-2 text-xs font-bold rounded-lg transition-all border ${recentDays === 1 ? 'bg-amber-500 text-white border-amber-500 shadow-md' : 'bg-white dark:bg-slate-700 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-600 hover:border-amber-300'}`}
                                >
                                    {tr('24 часа', '24 hours')}</button>
                                <button 
                                    onClick={() => setRecentDays(7)}
                                    className={`flex-1 py-2 text-xs font-bold rounded-lg transition-all border ${recentDays === 7 ? 'bg-amber-500 text-white border-amber-500 shadow-md' : 'bg-white dark:bg-slate-700 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-600 hover:border-amber-300'}`}
                                >
                                    {tr('7 дней', '7 days')}</button>
                            </div>
                        </div>
                    )}
                </div>

                <div className="mb-8">
                    <div className="flex justify-between items-center mb-2">
                        <label className="text-xs font-bold text-slate-400 uppercase">{tr('Количество слов', 'Number of words')}</label>
                        <span className="text-sm font-bold text-slate-800 dark:text-white bg-slate-100 dark:bg-slate-700 px-2 py-0.5 rounded">{count}</span>
                    </div>
                    <input 
                        type="range" min="2" max="8" step="1" 
                        value={count} 
                        onChange={(e) => setCount(parseInt(e.target.value))}
                        className="w-full accent-emerald-600 h-2 bg-slate-100 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer" 
                    />
                    <div className="flex justify-between text-[10px] text-slate-400 mt-1">
                        <span>{tr('2 (Просто)', '2 (Easy)')}</span>
                        <span>{tr('8 (Сложно)', '8 (Hard)')}</span>
                    </div>
                </div>

                <label className="mb-6 flex cursor-pointer items-start gap-3 rounded-xl border border-amber-100 bg-amber-50/60 p-3 dark:border-amber-800/30 dark:bg-amber-900/10">
                    <input type="checkbox" checked={series} onChange={e => setSeries(e.target.checked)} className="mt-0.5 h-4 w-4 accent-amber-600" />
                    <span>
                        <span className="block text-sm font-bold text-slate-800 dark:text-white">{tr('Сериал «Vida em Lisboa»', 'Series “Vida em Lisboa”')}</span>
                        <span className="block text-xs text-slate-500 dark:text-slate-400">{tr('Следующая серия с теми же героями — знакомые места и слова повторяются сами.', 'The next episode with the same characters — familiar places and words repeat by themselves.')}</span>
                    </span>
                </label>

                <button 
                    onClick={() => onStart({ count, source, folderId: selectedFolder, recentDays, series })}
                    className="w-full py-3.5 bg-emerald-600 text-white font-bold rounded-xl shadow-lg shadow-emerald-200 dark:shadow-emerald-900/30 hover:bg-emerald-700 transition-all"
                >
                    {tr('Создать историю', 'Create a story')}</button>
            </div>
        </div>
    );
};

export default StoryConfigModal;