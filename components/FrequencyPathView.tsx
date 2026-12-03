import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Flashcard } from '../types';
import {
    BatchFocus, EntryStatus, FrequencyEntry, FREQUENCY_TAG, POS_LABELS, PartOfSpeech, TOPICS, TOPIC_LABELS, Topic,
    buildCardKeySet, entryKey, getCoverageLevels, getEntryStatus, getNextBatch,
    loadFrequencyDictionary, rankToFrequency,
} from '../domain/frequencyDictionary';
import { useFrequencyProgress } from '../hooks/useFrequencyProgress';
import { speechCoverage } from '../domain/stats';
import { buildFlashcard } from '../services/cardFactory';
import { findWordsWithoutPictures, pregenerateImages } from '../services/images';
import { describeAiError } from '../services/client';
import { notifyError, notifySuccess } from '../lib/notifications';
import { CheckCircleIcon, LoaderIcon, PlusIcon, SearchIcon, SparklesIcon, TargetIcon, XIcon } from './Icons';

import { tr } from '../lib/i18n';
interface Props {
    cards: Flashcard[];
    userId?: string;
    onCardsCreated: (cards: Flashcard[]) => Promise<void>;
    ensureFolder: () => Promise<string>;
    onStudyCards: (cards: Flashcard[]) => void;
    /** Opened from «С чего начнём?» with a topic */
    initialFocus?: BatchFocus;
    /** Starts today's plan (reviews + new words) */
    onStartPlan?: () => void;
}

type Tab = 'today' | 'dictionary';
type StatusFilter = 'all' | EntryStatus;
type PosFilter = 'all' | 'verb' | 'noun' | 'adj' | 'other';

const GOAL_OPTIONS = [5, 10, 15, 20];
const PAGE_SIZE = 60;

const FOCUS_OPTIONS: { id: BatchFocus; label: string }[] = [
    { id: 'all', label: tr('Все слова', 'All words') },
    { id: 'everyday', label: tr('Только быт', 'Everyday only') },
    { id: 'content', label: tr('Без служебных', 'No function words') },
    { id: 'verbs', label: tr('Только глаголы', 'Verbs only') },
];

const isToday = (ts: number) => new Date(ts).toDateString() === new Date().toDateString();

const PosBadge = ({ entry }: { entry: FrequencyEntry }) => (
    <span className="inline-flex items-center gap-1">
        <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-slate-500 dark:bg-slate-700 dark:text-slate-300">
            {POS_LABELS[entry.p]}
        </span>
        {entry.t && (
            <span className="rounded-md bg-sky-100 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-sky-700 dark:bg-sky-900/40 dark:text-sky-300">
                {TOPIC_LABELS[entry.t]}
            </span>
        )}
        {entry.irr && (
            <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-700 dark:bg-amber-900/40 dark:text-amber-300">
                {tr('неправ.', 'irreg.')}</span>
        )}
    </span>
);

const EntryRow: React.FC<{ entry: FrequencyEntry; actions: React.ReactNode }> = ({ entry, actions }) => (
    <li className="flex items-center gap-3 px-4 py-3">
        <span className="w-10 flex-shrink-0 text-right font-mono text-xs text-slate-400">#{entry.r}</span>
        <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
                <span className="font-serif text-lg font-bold text-slate-800 dark:text-white">{entry.w}</span>
                <PosBadge entry={entry} />
            </div>
            <p className="line-clamp-2 text-sm text-slate-500 dark:text-slate-400">{entry.ru}</p>
        </div>
        <div className="flex-shrink-0">{actions}</div>
    </li>
);

const matchesPos = (p: PartOfSpeech, filter: PosFilter) => {
    if (filter === 'all') return true;
    if (filter === 'other') return !['verb', 'noun', 'adj'].includes(p);
    return p === filter;
};

const FrequencyPathView: React.FC<Props> = ({ cards, userId, onCardsCreated, ensureFolder, onStudyCards, initialFocus, onStartPlan }) => {
    const [dictionary, setDictionary] = useState<FrequencyEntry[] | null>(null);
    const [loadError, setLoadError] = useState(false);
    const [tab, setTab] = useState<Tab>('today');
    const [focus, setFocus] = useState<BatchFocus>(initialFocus ?? 'all');
    // Settings are tucked away; opened when the learner came with a topic or changes them
    const [showSettings, setShowSettings] = useState(!!initialFocus && initialFocus !== 'all');

    const [generating, setGenerating] = useState<{ current: number; total: number; word: string } | null>(null);
    // Pictures drawn in advance for the next words
    const [pregen, setPregen] = useState<{ stage: 'checking' } | { stage: 'confirm'; words: FrequencyEntry[] } | { stage: 'drawing'; done: number; total: number } | { stage: 'done'; text: string } | null>(null);
    const [justCreated, setJustCreated] = useState<Flashcard[]>([]);
    const isMounted = useRef(true);

    const [search, setSearch] = useState('');
    const [posFilter, setPosFilter] = useState<PosFilter>('all');
    const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
    const [topicFilter, setTopicFilter] = useState<'all' | Topic>('all');
    const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

    const { knownKeys, dailyGoal, markKnown, unmarkKnown, setDailyGoal } = useFrequencyProgress(userId);

    useEffect(() => {
        isMounted.current = true;
        loadFrequencyDictionary()
            .then(d => { if (isMounted.current) setDictionary(d); })
            .catch(() => { if (isMounted.current) setLoadError(true); });
        return () => { isMounted.current = false; };
    }, []);

    const cardKeys = useMemo(() => buildCardKeySet(cards), [cards]);

    const addedToday = useMemo(
        () => cards.filter(c => c.tags?.includes(FREQUENCY_TAG) && isToday(c.createdAt)).length,
        [cards]
    );
    const remainingToday = Math.max(dailyGoal - addedToday, 0);
    const goalReached = remainingToday === 0;

    const batch = useMemo(() => {
        if (!dictionary) return [];
        return getNextBatch(dictionary, cardKeys, knownKeys, goalReached ? dailyGoal : remainingToday, focus);
    }, [dictionary, cardKeys, knownKeys, remainingToday, goalReached, dailyGoal, focus]);

    const PREGEN_COUNT = 100;
    const checkPregen = async () => {
        if (!dictionary) return;
        setPregen({ stage: 'checking' });
        try {
            const next = getNextBatch(dictionary, cardKeys, knownKeys, PREGEN_COUNT, focus);
            const missing = new Set(await findWordsWithoutPictures(next.map(e => e.w)));
            const words = next.filter(e => missing.has(e.w));
            setPregen(words.length ? { stage: 'confirm', words } : { stage: 'done', text: tr(`У следующих ${next.length} слов картинки уже есть.`, `The next ${next.length} words already have pictures.`) });
        } catch {
            setPregen({ stage: 'done', text: tr('Не удалось проверить картинки. Попробуйте ещё раз.', 'Couldn\'t check the pictures. Please try again.') });
        }
    };
    const runPregen = async (words: FrequencyEntry[]) => {
        setPregen({ stage: 'drawing', done: 0, total: words.length });
        try {
            const r = await pregenerateImages(words.map(e => ({ word: e.w, translation: e.ru })), (done, total) => setPregen({ stage: 'drawing', done, total }));
            setPregen({ stage: 'done', text: r.failed ? tr(`Готово: ${r.drawn} картинок, не получилось: ${r.failed} — запустите ещё раз.`, `Done: ${r.drawn} pictures, failed: ${r.failed} — run it again.`) : tr(`Готово: нарисовано ${r.drawn} картинок. Эти слова получат картинку сразу при добавлении.`, `Done: ${r.drawn} pictures drawn. These words will get a picture instantly when you add them.`) });
        } catch (error) {
            setPregen({ stage: 'done', text: describeAiError(error, tr('Рисование прервалось. Готовые картинки сохранены — запустите ещё раз.', 'Drawing stopped. Finished pictures are saved — run it again.')) });
        }
    };

    const coverage = useMemo(
        () => dictionary ? getCoverageLevels(dictionary, cardKeys, knownKeys) : [],
        [dictionary, cardKeys, knownKeys]
    );
    // Same measure as in Statistics: known = interval ≥ 7 days or marked «Знаю»
    const speech = useMemo(
        () => dictionary ? speechCoverage(dictionary, cards, knownKeys) : { known: 0, withLearning: 0, nextMilestone: null, wordsToMilestone: 0 },
        [dictionary, cards, knownKeys]
    );

    const filteredDictionary = useMemo(() => {
        if (!dictionary) return [];
        const q = search.trim().toLowerCase();
        return dictionary.filter(e => {
            if (!matchesPos(e.p, posFilter)) return false;
            if (topicFilter !== 'all' && e.t !== topicFilter) return false;
            if (statusFilter !== 'all' && getEntryStatus(entryKey(e), cardKeys, knownKeys) !== statusFilter) return false;
            if (q && !e.w.toLowerCase().includes(q) && !e.ru.toLowerCase().includes(q)) return false;
            return true;
        });
    }, [dictionary, search, posFilter, topicFilter, statusFilter, cardKeys, knownKeys]);

    useEffect(() => { setVisibleCount(PAGE_SIZE); }, [search, posFilter, topicFilter, statusFilter]);

    const createCards = async (entries: FrequencyEntry[]) => {
        if (entries.length === 0 || generating) return;
        setJustCreated([]);
        setGenerating({ current: 0, total: entries.length, word: entries[0].w });

        const created: Flashcard[] = [];
        try {
            const folderId = await ensureFolder();
            for (let i = 0; i < entries.length; i++) {
                if (!isMounted.current) break;
                const entry = entries[i];
                setGenerating({ current: i + 1, total: entries.length, word: entry.w });
                const card = await buildFlashcard(entry.w, entry.ru, {
                    folderIds: [folderId],
                    tags: [FREQUENCY_TAG, ...(entry.p === 'verb' ? ['глагол'] : [])],
                    frequency: rankToFrequency(entry.r),
                    allowFallback: true,
                });
                created.push(card);
            }
        } catch (error) {
            console.error('Frequency card generation failed', error);
            notifyError(describeAiError(error, tr('Не удалось создать часть карточек. Попробуйте ещё раз.', 'Some cards couldn\'t be created. Please try again.')), 8000);
        }

        if (created.length > 0) {
            await onCardsCreated(created);
            notifySuccess(tr(`Добавлено карточек: ${created.length}`, `Cards added: ${created.length}`));
        }
        if (isMounted.current) {
            setJustCreated(created);
            setGenerating(null);
        }
    };

    if (loadError) {
        return (
            <div className="flex h-full items-center justify-center p-6 text-center text-slate-500">
                {tr('Не удалось загрузить частотный словарь. Обновите страницу.', 'Couldn\'t load the frequency dictionary. Refresh the page.')}</div>
        );
    }

    if (!dictionary) {
        return (
            <div className="flex h-full items-center justify-center">
                <LoaderIcon className="h-8 w-8 animate-spin text-emerald-600" />
            </div>
        );
    }

    const renderEntryActions = (entry: FrequencyEntry) => {
        const key = entryKey(entry);
        const status = getEntryStatus(key, cardKeys, knownKeys);
        if (status === 'inCards') {
            return <span className="flex items-center gap-1 text-xs font-bold text-emerald-600 dark:text-emerald-400"><CheckCircleIcon className="h-4 w-4" /> {tr('В карточках', 'In cards')}</span>;
        }
        if (status === 'known') {
            return (
                <button onClick={() => unmarkKnown(key)} className="rounded-lg px-2 py-1 text-xs font-bold text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-700" title={tr('Вернуть в новые', 'Move back to new')}>
                    {tr('Знаю ↺', 'Known ↺')}</button>
            );
        }
        return (
            <div className="flex items-center gap-1">
                <button onClick={() => markKnown(key)} disabled={!!generating} className="rounded-lg px-2 py-1 text-xs font-bold text-slate-500 hover:bg-slate-100 disabled:opacity-40 dark:text-slate-400 dark:hover:bg-slate-700">
                    {tr('Знаю', 'Known')}</button>
                <button onClick={() => createCards([entry])} disabled={!!generating} className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100 disabled:opacity-40 dark:bg-emerald-900/30 dark:text-emerald-400" title={tr('Создать карточку', 'Create a card')}>
                    <PlusIcon className="h-4 w-4" />
                </button>
            </div>
        );
    };

    return (
        <div className="flex-1 overflow-y-auto p-4 md:p-8">
            <div className="mx-auto max-w-3xl space-y-6">
                <header>
                    <h2 className="serif text-3xl font-bold text-slate-800 dark:text-white">{tr('С нуля', 'From zero')}</h2>
                    <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                        {tr('Самые частые слова европейского португальского — по порядку. Основа — частоты живой речи (португальские субтитры), с поправкой на быт: слова из кафе, магазина, транспорта и у врача подняты выше, «киношная» лексика опущена.', 'The most frequent words of European Portuguese, in order. Based on real spoken language (Portuguese subtitles), adjusted for everyday life: words for cafés, shops, transport and the doctor are moved up, “movie” vocabulary is left out.')}</p>
                </header>

                {/* Progress */}
                <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-800">
                    <div className="mb-4 flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
                        <h3 className="font-bold text-slate-800 dark:text-white">{tr('Ваш прогресс', 'Your progress')}</h3>
                        <p className="text-sm text-slate-500 sm:text-right dark:text-slate-400">
                            {tr('вы знаете', 'you know')} <span className="text-lg font-bold text-emerald-600 dark:text-emerald-400">≈{Math.round(speech.known * 100)}%</span> {tr('слов обычной речи', 'of the words in everyday speech')}{speech.withLearning > speech.known + 0.005 && <span className="block text-xs text-slate-400">+{Math.round((speech.withLearning - speech.known) * 100)}{tr('% — слова, которые вы сейчас учите', '% — words you\'re learning now')}</span>}
                        </p>
                    </div>
                    <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                        {coverage.map(level => (
                            <div key={level.label}>
                                <div className="mb-1 flex justify-between text-xs font-bold">
                                    <span className="text-slate-600 dark:text-slate-300">{level.label}</span>
                                    <span className="text-slate-400">{level.learned}/{level.total}</span>
                                </div>
                                <div className="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-700">
                                    <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${(level.learned / Math.max(level.total, 1)) * 100}%` }} />
                                </div>
                            </div>
                        ))}
                    </div>
                </section>

                {/* Tabs */}
                <div className="flex gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
                    {([['today', tr('Порция на сегодня', 'Today\'s batch')], ['dictionary', tr('Весь словарь', 'Whole dictionary')]] as [Tab, string][]).map(([id, label]) => (
                        <button key={id} onClick={() => setTab(id)} className={`flex-1 rounded-lg py-2 text-sm font-bold transition-colors ${tab === id ? 'bg-white text-emerald-700 shadow-sm dark:bg-slate-700 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'}`}>
                            {label}
                        </button>
                    ))}
                </div>

                {generating && (
                    <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-5 dark:border-emerald-800 dark:bg-emerald-900/20">
                        <div className="mb-2 flex items-center gap-3">
                            <LoaderIcon className="h-5 w-5 animate-spin text-emerald-600" />
                            <p className="font-bold text-emerald-800 dark:text-emerald-300">
                                {tr('Создаём карточку', 'Creating the card')} {generating.current} {tr('из', 'of')} {generating.total}: <span className="font-serif">{generating.word}</span>
                            </p>
                        </div>
                        <p className="mb-3 text-xs text-emerald-700/80 dark:text-emerald-400/80">{tr('Примеры, грамматика, спряжения и картинка — около 10–20 секунд на слово.', 'Examples, grammar, conjugations and a picture — about 10–20 seconds per word.')}</p>
                        <div className="h-2 overflow-hidden rounded-full bg-emerald-100 dark:bg-emerald-900/40">
                            <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${((generating.current - 1) / generating.total) * 100}%` }} />
                        </div>
                    </div>
                )}

                {!generating && justCreated.length > 0 && (
                    <div className="flex flex-col gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-5 sm:flex-row sm:items-center sm:justify-between dark:border-emerald-800 dark:bg-emerald-900/20">
                        <div className="flex items-center gap-3">
                            <CheckCircleIcon className="h-6 w-6 text-emerald-600" />
                            <p className="font-bold text-emerald-800 dark:text-emerald-300">{tr('Готово! Новых карточек:', 'Done! New cards:')} {justCreated.length}</p>
                        </div>
                        <div className="flex gap-2">
                            <button onClick={() => setJustCreated([])} className="rounded-xl px-4 py-2 text-sm font-bold text-slate-500 hover:bg-white/60 dark:text-slate-400">{tr('Позже', 'Later')}</button>
                            <button onClick={() => onStudyCards(justCreated)} className="rounded-xl bg-emerald-600 px-5 py-2 text-sm font-bold text-white shadow hover:bg-emerald-700">{tr('Учить сейчас', 'Study now')}</button>
                        </div>
                    </div>
                )}

                {tab === 'today' && (() => {
                    const focusLabel = FOCUS_OPTIONS.find(o => o.id === focus)?.label || TOPIC_LABELS[focus as Topic] || tr('Все слова', 'All words');
                    const plural = (n: number) => (n === 1 ? tr('слово', 'word') : n < 5 ? tr('слова', 'words') : tr('слов', 'words'));
                    return (
                    <section className="space-y-4">
                        {/* Main card: the next most useful words + one button */}
                        <div className="rounded-3xl border border-emerald-200 bg-white p-5 shadow-sm dark:border-emerald-900/60 dark:bg-slate-800">
                            <div className="mb-1 flex flex-wrap items-start justify-between gap-2">
                                <h3 className="text-xl font-bold text-slate-800 dark:text-white">
                                    {batch.length > 0 ? tr(`Следующие ${batch.length} ${plural(batch.length)} для вас`, `Next ${batch.length} ${plural(batch.length)} for you`) : tr('Новых слов не осталось', 'No new words left')}
                                </h3>
                                <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-500 dark:bg-slate-700 dark:text-slate-300">
                                    {tr('сегодня добавлено', 'added today')} {addedToday} {tr('из', 'of')} {dailyGoal}
                                </span>
                            </div>
                            <p className="mb-4 text-sm text-slate-500 dark:text-slate-400">
                                {focus === 'all'
                                    ? tr('Самые частые слова живой речи, которых ещё нет в ваших карточках. Чем выше слово в списке, тем чаще оно встречается — и тем полезнее.', 'The most frequent words of real speech that aren\'t in your cards yet. The higher a word is on the list, the more often it\'s used — and the more useful it is.')
                                    : <>{tr('Подборка:', 'Selection:')} <b>{focusLabel}</b> {tr('— самые частые слова этой подборки, которых ещё нет в ваших карточках.', '— the most frequent words of this selection that aren\'t in your cards yet.')}</>}
                            </p>

                            {goalReached && batch.length > 0 && (
                                <div className="mb-3 space-y-2 rounded-xl bg-amber-50 px-4 py-3 text-sm font-medium text-amber-800 dark:bg-amber-900/20 dark:text-amber-300">
                                    <p>{tr('🎉 Цель на сегодня выполнена. Можно повторить карточки — или взять ещё порцию.', '🎉 Today\'s goal is done. You can review your cards — or take another batch.')}</p>
                                    {onStartPlan && (
                                        <button onClick={onStartPlan} className="w-full rounded-lg bg-amber-600 py-2.5 text-sm font-bold text-white hover:bg-amber-700">
                                            {tr('Повторить карточки →', 'Review cards →')}
                                        </button>
                                    )}
                                </div>
                            )}

                            {batch.length === 0 ? (
                                <p className="rounded-2xl border border-dashed border-slate-300 p-6 text-center text-slate-500 dark:border-slate-600">
                                    {tr('В этой подборке все слова уже в карточках или отмечены «Знаю». Выберите другую подборку ниже.', 'Every word in this selection is already in your cards or marked “Known”. Pick another selection below.')}</p>
                            ) : (
                                <>
                                    <ol className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-100 dark:divide-slate-700 dark:border-slate-700">
                                        {batch.map(entry => (
                                            <EntryRow
                                                key={entry.r}
                                                entry={entry}
                                                actions={
                                                    <button onClick={() => markKnown(entryKey(entry))} disabled={!!generating} className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-bold text-slate-400 hover:bg-slate-100 hover:text-slate-600 disabled:opacity-40 dark:hover:bg-slate-700" title={tr('Я уже знаю это слово — убрать из порции', 'I already know this word — remove it from the batch')}>
                                                        <XIcon className="h-3.5 w-3.5" /> {tr('Знаю', 'Known')}</button>
                                                }
                                            />
                                        ))}
                                    </ol>
                                    <p className="mt-2 text-xs text-slate-400">{tr('Знакомое слово уберите кнопкой «Знаю» — на его место встанет следующее.', 'Remove words you know with “Known” — the next word takes its place.')}</p>
                                    {/* Stays visible while scrolling the list (above the phone's bottom bar) */}
                                    <div className="sticky bottom-2 z-10 mt-4">
                                        <button
                                            onClick={() => createCards(batch)}
                                            disabled={!!generating}
                                            className="flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 py-4 text-lg font-bold text-white shadow-xl shadow-emerald-900/20 transition-all hover:bg-emerald-700 disabled:opacity-50"
                                        >
                                            <SparklesIcon className="h-5 w-5" />
                                            {tr('Добавить', 'Add')} {batch.length} {plural(batch.length)} {tr('в карточки', 'to cards')}</button>
                                    </div>
                                    <p className="mt-2 text-center text-xs text-slate-400">{tr('ИИ сделает для каждого слова примеры, озвучку и картинку. Потом — «Учить сейчас».', 'The AI makes examples, audio and a picture for each word. Then — “Study now”.')}</p>
                                </>
                            )}
                        </div>

                        {/* Settings, tucked away */}
                        <div className="rounded-2xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800">
                            <button onClick={() => setShowSettings(v => !v)} className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left">
                                <span className="flex items-center gap-2 text-sm font-bold text-slate-700 dark:text-slate-200">
                                    <TargetIcon className="h-4 w-4 text-amber-500" /> {tr('Настроить подборку', 'Customise the selection')}</span>
                                <span className="text-xs text-slate-400">{focusLabel} · {dailyGoal} {tr('в день', 'a day')} {showSettings ? '▴' : '▾'}</span>
                            </button>
                            {showSettings && (
                                <div className="space-y-3 border-t border-slate-100 px-4 pb-4 pt-3 dark:border-slate-700">
                                    <div>
                                        <p className="mb-1 text-xs font-bold text-slate-400">{tr('Сколько новых слов в день', 'New words per day')}</p>
                                        <div className="flex gap-1">
                                            {GOAL_OPTIONS.map(n => (
                                                <button key={n} onClick={() => setDailyGoal(n)} className={`h-8 w-10 rounded-lg text-sm font-bold ${dailyGoal === n ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-700 dark:text-slate-300'}`}>
                                                    {n}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                    <div>
                                        <p className="mb-1 text-xs font-bold text-slate-400">{tr('Какие слова брать', 'Which words to take')}</p>
                                        <div className="flex flex-wrap gap-1">
                                            {FOCUS_OPTIONS.map(opt => (
                                                <button key={opt.id} onClick={() => setFocus(opt.id)} className={`rounded-full px-3 py-1 text-xs font-bold ${focus === opt.id ? 'bg-slate-800 text-white dark:bg-emerald-600' : 'bg-slate-100 text-slate-500 hover:bg-slate-200 dark:bg-slate-700 dark:text-slate-300'}`}>
                                                    {opt.label}{opt.id === 'all' ? tr(' (рекомендуем)', ' (recommended)') : ''}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                    <div>
                                        <p className="mb-1 text-xs font-bold text-slate-400">{tr('Или тема — если нужно срочно для конкретной ситуации', 'Or a topic — if you need it urgently for a specific situation')}</p>
                                        <div className="flex flex-wrap gap-1">
                                            {TOPICS.map(topic => (
                                                <button key={topic} onClick={() => setFocus(focus === topic ? 'all' : topic)} className={`rounded-full px-3 py-1 text-xs font-bold ${focus === topic ? 'bg-sky-600 text-white' : 'bg-sky-50 text-sky-700 hover:bg-sky-100 dark:bg-sky-900/20 dark:text-sky-300'}`}>
                                                    {TOPIC_LABELS[topic]}
                                                </button>
                                            ))}
                                        </div>
                                    <div className="rounded-xl bg-purple-50 p-3 dark:bg-purple-900/20">
                                        <p className="text-xs font-bold text-purple-800 dark:text-purple-200">{tr('🖼️ Картинки заранее', '🖼️ Pictures in advance')}</p>
                                        <p className="mb-2 text-xs text-purple-700/80 dark:text-purple-300/80">{tr('Нарисовать картинки для следующих', 'Draw pictures for the next')} {PREGEN_COUNT} {tr('слов этой подборки — тогда новые карточки будут создаваться быстрее и сразу с картинкой.', 'words of this selection — new cards will then be created faster, with a picture right away.')}</p>
                                        {!pregen && <button onClick={checkPregen} className="rounded-lg bg-purple-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-purple-700">{tr('Проверить, сколько нужно', 'Check how many are needed')}</button>}
                                        {pregen?.stage === 'checking' && <p className="flex items-center gap-2 text-xs text-purple-700 dark:text-purple-300"><LoaderIcon className="h-3 w-3 animate-spin" /> {tr('Проверяю общую базу…', 'Checking the shared library…')}</p>}
                                        {pregen?.stage === 'confirm' && (
                                            <div className="space-y-2">
                                                <p className="text-xs text-purple-800 dark:text-purple-200">{tr('Нужно нарисовать', 'To draw:')} <b>{pregen.words.length}</b> {tr('(остальные уже есть): ≈ $', '(the rest already exist): ≈ $')}{(pregen.words.length * 0.034).toFixed(2).replace('.', ',')}, ~{Math.max(1, Math.round(pregen.words.length * 4 / 3 / 60))} {tr('мин. Не закрывайте приложение.', 'min. Keep the app open.')}</p>
                                                <p className="line-clamp-2 text-[11px] text-purple-700/70 dark:text-purple-300/70">{pregen.words.slice(0, 12).map(e => e.w).join(', ')}{pregen.words.length > 12 ? '…' : ''}</p>
                                                <div className="flex gap-2">
                                                    <button onClick={() => runPregen(pregen.words)} className="rounded-lg bg-purple-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-purple-700">{tr('Нарисовать', 'Draw')}</button>
                                                    <button onClick={() => setPregen(null)} className="rounded-lg px-3 py-1.5 text-xs font-bold text-purple-700 dark:text-purple-300">{tr('Отмена', 'Cancel')}</button>
                                                </div>
                                            </div>
                                        )}
                                        {pregen?.stage === 'drawing' && (
                                            <div className="space-y-1">
                                                <p className="flex items-center gap-2 text-xs text-purple-800 dark:text-purple-200"><LoaderIcon className="h-3 w-3 animate-spin" /> {tr('Рисую:', 'Drawing:')} {pregen.done} {tr('из', 'of')} {pregen.total}</p>
                                                <div className="h-1.5 overflow-hidden rounded-full bg-purple-200 dark:bg-purple-900"><div className="h-full bg-purple-600 transition-all" style={{ width: `${(pregen.done / pregen.total) * 100}%` }} /></div>
                                            </div>
                                        )}
                                        {pregen?.stage === 'done' && (
                                            <div className="flex flex-wrap items-center gap-2">
                                                <p className="text-xs text-purple-800 dark:text-purple-200">{pregen.text}</p>
                                                <button onClick={() => setPregen(null)} className="text-xs font-bold text-purple-700 underline dark:text-purple-300">OK</button>
                                            </div>
                                        )}
                                    </div>
                                    </div>
                                </div>
                            )}
                        </div>
                    </section>
                    );
                })()}

                {tab === 'dictionary' && (
                    <section className="space-y-3">
                        <div className="relative">
                            <SearchIcon className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                            <input
                                value={search}
                                onChange={e => setSearch(e.target.value)}
                                placeholder={tr('Поиск по-португальски или по-русски', 'Search in Portuguese or English')}
                                className="w-full rounded-xl border border-slate-200 bg-white py-3 pl-10 pr-4 text-sm outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                            />
                        </div>
                        <div className="flex flex-wrap gap-2">
                            <select value={posFilter} onChange={e => setPosFilter(e.target.value as PosFilter)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white">
                                <option value="all">{tr('Все части речи', 'All parts of speech')}</option>
                                <option value="verb">{tr('Глаголы', 'Verbs')}</option>
                                <option value="noun">{tr('Существительные', 'Nouns')}</option>
                                <option value="adj">{tr('Прилагательные', 'Adjectives')}</option>
                                <option value="other">{tr('Остальное', 'Other')}</option>
                            </select>
                            <select value={topicFilter} onChange={e => setTopicFilter(e.target.value as 'all' | Topic)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white">
                                <option value="all">{tr('Все темы', 'All topics')}</option>
                                {TOPICS.map(topic => <option key={topic} value={topic}>{TOPIC_LABELS[topic]}</option>)}
                            </select>
                            <select value={statusFilter} onChange={e => setStatusFilter(e.target.value as StatusFilter)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white">
                                <option value="all">{tr('Любой статус', 'Any status')}</option>
                                <option value="new">{tr('Новые', 'New')}</option>
                                <option value="inCards">{tr('В карточках', 'In cards')}</option>
                                <option value="known">{tr('Отмечены «знаю»', 'Marked “known”')}</option>
                            </select>
                            <span className="ml-auto self-center text-xs text-slate-400">{filteredDictionary.length} {tr('слов', 'words')}</span>
                        </div>
                        <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:divide-slate-700 dark:border-slate-700 dark:bg-slate-800">
                            {filteredDictionary.slice(0, visibleCount).map(entry => (
                                <EntryRow key={entry.r} entry={entry} actions={renderEntryActions(entry)} />
                            ))}
                            {filteredDictionary.length === 0 && (
                                <li className="p-8 text-center text-sm text-slate-500">{tr('Ничего не найдено', 'Nothing found')}</li>
                            )}
                        </ul>
                        {visibleCount < filteredDictionary.length && (
                            <button onClick={() => setVisibleCount(c => c + PAGE_SIZE)} className="w-full rounded-xl bg-slate-100 py-3 text-sm font-bold text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300">
                                {tr('Показать ещё', 'Show more')}</button>
                        )}
                    </section>
                )}

                <p className="pb-4 text-center text-[11px] text-slate-400">
                    {tr('Частоты: корпус субтитров OpenSubtitles (FrequencyWords, H. Dave) с поправками под быт. Отметки «Знаю» сохраняются в вашем профиле.', 'Frequencies: OpenSubtitles corpus (FrequencyWords, H. Dave), adjusted for everyday life. “Known” marks are saved in your profile.')}</p>
            </div>
        </div>
    );
};

export default FrequencyPathView;
