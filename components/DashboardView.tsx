
import React, { useEffect, useMemo, useState } from 'react';
import DuplicatesBanner from './DuplicatesBanner';
import DailyPlanWidget from './DailyPlanWidget';
import type { RouteStep } from '../domain/todayRoute';
import StartChooser, { StartChoice } from './StartChooser';
import type { PaceState, ReviewRecord } from '../domain/stats';
import type { PracticeEntry } from '../domain/practiceLog';
import { useFrequencyProgress } from '../hooks/useFrequencyProgress';
import { PlanSettings, PlanSummary, sortNewCards } from '../domain/dailyPlan';
import { HARD_AFTER, missCounts } from '../domain/memoryAid';
import { buildSmartQueue } from '../domain/smartReview';
import { isDue, isNewCard } from '../domain/dailyPlan';
import { useFrequencyRanks } from '../hooks/useFrequencyRanks';
import { normalizeTerm } from '../shared/wordKeys';
import { Session } from '@supabase/supabase-js';
import { Flashcard, UserProfile, Folder, ViewState } from '../types';
import { suggestSmartSorting, SmartSortSuggestion } from '../services/geminiService';
import { simpleHash } from '../lib/hash';
import { notifyError, notifyInfo, notifySuccess } from '../lib/notifications';
import { PRACTICE_MODES, ModeStatusBadge, modeStatus } from './practiceModes';
import { activeCards } from '../domain/paused';
import { createFolderRecord, deleteFolderRecord } from '../services/repositories/foldersRepository';
import { isPaused } from '../domain/paused';
import { firstName, getGreeting } from '../domain/greeting';
import { deleteFlashcardsByIds, updateFlashcardFolders } from '../services/repositories/flashcardsRepository';
import StatsWidget from './StatsWidget';
import {
    FolderIcon, EditIcon, SunIcon, MoonIcon,
    LoaderIcon, SparklesIcon, ClockIcon,
    SortAlphaIcon, ChartIcon, BookIcon, BrainIcon, GridIcon,
    PlusIcon, SearchIcon, ShuffleIcon, XIcon, MicIcon
} from './Icons';

import { tr } from '../lib/i18n';
import { useBackHandler } from '../lib/backStack';
import AppSettings from './AppSettings';
interface DashboardProps {
    session: Session | null;
    user: UserProfile;
    cards: Flashcard[];
    setCards: React.Dispatch<React.SetStateAction<Flashcard[]>>;
    folders: Folder[];
    setFolders: React.Dispatch<React.SetStateAction<Folder[]>>;
    setView: (view: ViewState) => void;
    onStartStudy: (mode: 'srs' | 'frequency', filters: Set<string>) => void;
    onShowStudyConfig: () => void;
    onOpenList: (config: { title: string; filter: 'learned' | 'learning'; cardIds?: string[]; tab?: 'paused' }) => void;
    onStudySingleCard: (id: string) => void;
    planSummary: PlanSummary;
    planSettings: PlanSettings;
    onChangePlanSettings: (patch: Partial<PlanSettings>) => void;
    onStartPlan: () => void;
    routeSteps: RouteStep[];
    onRouteStep: (step: RouteStep) => void;
    /** «Заниматься»: walk through all of today's steps */
    onStartFlow: () => void;
    onStartChoice: (choice: StartChoice) => void;
    reviewRecords: ReviewRecord[];
    /** Card answers, all time (statistics) */
    totalAnswers?: number | null;
    /** Automatic pace guard (new words cut while recall is low) */
    pace?: PaceState;
    practiceEntries: PracticeEntry[];
    onShowCards: (title: string, cards: Flashcard[]) => void;
    onPracticeCards: (cards: Flashcard[]) => void;
    /** Real study (intro → quiz → schedule) of a chosen set */
    onStudyCards: (cards: Flashcard[]) => void;
    /** «Умное повторение» of the shown list: the app picks what to review */
    onSmartReview?: (cards: Flashcard[]) => void;
    studySeconds: Record<string, number>;
    theme: 'light' | 'dark';
    toggleTheme: () => void;
    /** Which tab this screen is: «Сегодня», «Слова» or «Прогресс» */
    section: 'today' | 'words' | 'progress';
    onShowHelp: () => void;
    onLogout: () => void;
}

const RECENT_DAYS = 7;
/** Added in the last week (chip «Недавние») */
const isRecent = (card: Flashcard) => card.createdAt >= Date.now() - RECENT_DAYS * 864e5;

type StudyModeId = 'practice' | 'conjugation' | 'phrases' | 'dialogue' | 'story';


const DashboardView: React.FC<DashboardProps> = ({
    session, user, cards, setCards, folders, setFolders,
    setView, onStartStudy, onShowStudyConfig, onOpenList, onStudySingleCard,
    planSummary, planSettings, onChangePlanSettings, onStartPlan, routeSteps, onRouteStep, onStartFlow, onStartChoice, reviewRecords, totalAnswers, pace, practiceEntries, onShowCards, onPracticeCards, onStudyCards, onSmartReview, studySeconds,
    theme, toggleTheme, section, onShowHelp, onLogout
}) => {
    const [showAdd, setShowAdd] = useState(false);
    useBackHandler(showAdd ? 'add-words' : null, () => setShowAdd(false));
    const goAdd = (v: ViewState) => { setShowAdd(false); setView(v); };
    // Local State for Dashboard UI
    const [activeFolderId, setActiveFolderId] = useState<string>('all');
    const [showNewFolderInput, setShowNewFolderInput] = useState(false);
    const [newFolderName, setNewFolderName] = useState('');
    const [searchQuery, setSearchQuery] = useState('');
    const [statusFilter, setStatusFilter] = useState<'all' | 'recent' | 'due' | 'new' | 'learned' | 'hard'>('all');
    const [openModeInfo, setOpenModeInfo] = useState<string | null>(null);
    const frequencyProgress = useFrequencyProgress(session?.user.id);
    // Greeting follows the time of day (re-checked every minute while the app is open)
    const [greeting, setGreeting] = useState(() => getGreeting());
    useEffect(() => {
        const timer = setInterval(() => setGreeting(getGreeting()), 60_000);
        return () => clearInterval(timer);
    }, []);
    const name = session && session.user.email !== 'offline@demo.com'
        ? firstName(session.user.user_metadata?.full_name || session.user.user_metadata?.name)
        : '';
    type CardSort = 'newest' | 'oldest' | 'alpha' | 'due' | 'frequency' | 'forgotten';
    const [cardSortMode, setCardSortMode] = useState<CardSort>(() => {
        try { return (localStorage.getItem('luso_words_sort') as CardSort) || 'newest'; } catch { return 'newest'; }
    });
    useEffect(() => { try { localStorage.setItem('luso_words_sort', cardSortMode); } catch { /* ignore */ } }, [cardSortMode]);
    const ranks = useFrequencyRanks();
    /** Place in the frequency list (1 = most common); words outside it — Infinity */
    const rankOf = (c: Flashcard) => ranks?.get(normalizeTerm(c.originalTerm)) ?? Infinity;
    const [isShuffled, setIsShuffled] = useState(false);
    const [shuffleSeed, setShuffleSeed] = useState(0);
    const [visibleCount, setVisibleCount] = useState(Number.MAX_SAFE_INTEGER);
    const [folderSortMode, setFolderSortMode] = useState<'date' | 'alpha'>('date');
    const [isEditingFolders, setIsEditingFolders] = useState(false);
    const [folderToDelete, setFolderToDelete] = useState<string | null>(null);

    // Smart Sort UI State
    const [showSortModal, setShowSortModal] = useState(false);
    const [isSorting, setIsSorting] = useState(false);
    const [sortSuggestions, setSortSuggestions] = useState<SmartSortSuggestion[]>([]);
    const [selectedSortItems, setSelectedSortItems] = useState<Set<string>>(new Set());
    const [isProactiveSort, setIsProactiveSort] = useState(false);


    // Derived State
    // A folder may exist twice under the same name (created from two places) — treat them as one.
    // Cards pointing only at folders that no longer exist count as "Без категории".
    const scopedCards = useMemo(() => {
        const query = searchQuery.trim().toLowerCase();
        const knownIds = new Set(folders.map(f => f.id));
        const activeName = folders.find(f => f.id === activeFolderId)?.name.trim().toLowerCase();
        const activeIds = new Set(activeName ? folders.filter(f => f.name.trim().toLowerCase() === activeName).map(f => f.id) : [activeFolderId]);
        let filtered = cards.filter(c => {
            if (activeFolderId === 'all') return true;
            if (activeFolderId === 'default') return c.folderIds.length === 0 || c.folderIds.includes('default') || c.folderIds.every(id => !knownIds.has(id));
            return c.folderIds.some(id => activeIds.has(id));
        });

        if (query) {
            filtered = filtered.filter(card => {
                const searchableText = [
                    card.originalTerm,
                    card.translation,
                    card.definition,
                    ...(card.tags || []),
                    ...(card.examples || []).map(example => example.sentence),
                ]
                    .filter(Boolean)
                    .join(' ')
                    .toLowerCase();

                return searchableText.includes(query);
            });
        }
        return filtered;
    }, [cards, folders, activeFolderId, searchQuery]);

    // How many times each word was forgotten: «Не вспомнил» on first showing, or FSRS lapses — whichever is more
    const misses = useMemo(() => missCounts(reviewRecords), [reviewRecords]);
    const forgotOf = (card: Flashcard) => Math.max(misses.get(card.id) || 0, card.fsrs?.lapses ?? 0);

    const filteredCards = useMemo(() => {
        let filtered = scopedCards;
        if (statusFilter === 'hard') filtered = filtered.filter(card => forgotOf(card) >= HARD_AFTER);
        if (statusFilter === 'recent') {
            filtered = filtered.filter(isRecent);
        } else if (statusFilter === 'due') {
            filtered = filtered.filter(card => card.interval > 0 && card.nextReviewDate <= Date.now());
        } else if (statusFilter === 'new') {
            filtered = filtered.filter(card => card.interval === 0);
        } else if (statusFilter === 'learned') {
            filtered = filtered.filter(card => card.interval > 0);
        }

        const sorted = [...filtered];
        if (isShuffled) {
            sorted.sort((a, b) => simpleHash(a.id + shuffleSeed) - simpleHash(b.id + shuffleSeed));
            return sorted;
        }

        if (cardSortMode === 'oldest') {
            sorted.sort((a, b) => a.createdAt - b.createdAt);
        } else if (cardSortMode === 'alpha') {
            sorted.sort((a, b) => a.originalTerm.localeCompare(b.originalTerm, 'pt'));
        } else if (cardSortMode === 'due') {
            sorted.sort((a, b) => a.nextReviewDate - b.nextReviewDate);
        } else if (cardSortMode === 'forgotten') {
            sorted.sort((a, b) => (forgotOf(b) - forgotOf(a)) || (a.nextReviewDate - b.nextReviewDate));
        } else if (cardSortMode === 'frequency') {
            sorted.sort((a, b) => (rankOf(a) - rankOf(b)) || (b.createdAt - a.createdAt));
        } else {
            sorted.sort((a, b) => b.createdAt - a.createdAt);
        }

        return sorted;
    }, [scopedCards, statusFilter, cardSortMode, isShuffled, shuffleSeed, ranks, misses]);

    useEffect(() => {
        setVisibleCount(Number.MAX_SAFE_INTEGER);
    }, [activeFolderId, searchQuery, statusFilter, cardSortMode, isShuffled]);

    const sortedFolders = useMemo(() => {
        const others = [...folders];
        if (folderSortMode === 'alpha') others.sort((a, b) => a.name.localeCompare(b.name));
        else others.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        return others;
    }, [folders, folderSortMode]);

    const pausedCards = useMemo(() => cards.filter(isPaused), [cards]);
    const dueCount = cards.filter(c => !isPaused(c) && c.nextReviewDate <= Date.now()).length;
    // Counts for the status chips — within the selected folder and search
    const dueReviewCount = scopedCards.filter(c => !isPaused(c) && c.interval > 0 && c.nextReviewDate <= Date.now()).length;
    const newCardsCount = scopedCards.filter(c => c.interval === 0).length;
    const recentCount = scopedCards.filter(isRecent).length;
    const hardCount = scopedCards.filter(c => forgotOf(c) >= HARD_AFTER).length;
    const learnedCardsCount = scopedCards.filter(c => c.interval > 0).length;
    const visibleCards = filteredCards.slice(0, visibleCount);
    const hasMoreCards = visibleCount < filteredCards.length;
    const practiceableCount = useMemo(() => activeCards(filteredCards).length, [filteredCards]);
    // New words of the current folder / filter, oldest first — «Учить новые» studies them for real
    // «Недавние»: the latest added first; otherwise the plan's order (by frequency by default)
    const newInScope = useMemo(() => {
        const fresh = activeCards(filteredCards).filter(c => c.interval === 0);
        return statusFilter === 'recent' ? [...fresh].sort((a, b) => b.createdAt - a.createdAt) : sortNewCards(fresh, planSettings.newOrder, ranks);
    }, [filteredCards, planSettings.newOrder, ranks, statusFilter]);
    // Due reviews of this list (real reviews — they belong to the schedule anyway)
    const dueInScope = useMemo(() => activeCards(filteredCards).filter(c => c.interval > 0 && c.nextReviewDate <= Date.now()).sort((a, b) => a.nextReviewDate - b.nextReviewDate), [filteredCards]);
    /** «Учить эти слова»: reviews that are due first, then the new words (intro → quiz → schedule) */
    const studyQueue = useMemo(() => [...dueInScope, ...newInScope], [dueInScope, newInScope]);
    // «Умное повторение»: what the next portion would hold, by kind
    const smart = useMemo(() => {
        const q = buildSmartQueue(activeCards(filteredCards), { misses, ranks, newOrder: planSettings.newOrder, newLimit: planSummary.newLeft });
        const now = Date.now();
        const fresh = q.filter(isNewCard).length;
        const due = q.filter(c => !isNewCard(c) && isDue(c, now)).length;
        return { size: q.length, due, soon: q.length - fresh - due, fresh };
    }, [filteredCards, misses, ranks, planSettings.newOrder, planSummary.newLeft]);

    // Folder Handlers
    const handleCreateFolder = async () => {
        if (!newFolderName.trim()) return;
        if (folders.some(f => f.name.toLowerCase() === newFolderName.trim().toLowerCase())) return;

        const newFolder = { id: self.crypto.randomUUID(), name: newFolderName.trim(), createdAt: Date.now() };
        setFolders(prev => [...prev, newFolder]);
        setNewFolderName('');
        setShowNewFolderInput(false);

        if (session && session.user.email !== 'offline@demo.com') {
            await createFolderRecord(newFolder.id, session.user.id, newFolder.name);
        }
    };

    const handleDeleteFolder = (folderId: string) => setFolderToDelete(folderId);

    const confirmDeleteFolder = async (deleteContent: boolean) => {
        if (!folderToDelete) return;
        const folderId = folderToDelete;
        setFolderToDelete(null);

        setFolders(prev => prev.filter(f => f.id !== folderId));
        if (activeFolderId === folderId) setActiveFolderId('all');

        if (deleteContent) {
            const cardsInFolder = cards.filter(c => c.folderIds.includes(folderId));
            const idsToDelete = new Set(cardsInFolder.map(c => c.id));
            setCards(prev => prev.filter(c => !idsToDelete.has(c.id)));
            if (session && session.user.email !== 'offline@demo.com') {
                await deleteFolderRecord(folderId);
                await deleteFlashcardsByIds(Array.from(idsToDelete));
            }
        } else {
            setCards(prev => prev.map(c => {
                if (c.folderIds.includes(folderId)) {
                    return { ...c, folderIds: c.folderIds.filter(id => id !== folderId) };
                }
                return c;
            }));
            if (session && session.user.email !== 'offline@demo.com') {
                await deleteFolderRecord(folderId);
                const changedCards = cards.filter(c => c.folderIds.includes(folderId));
                for (const c of changedCards) {
                    const newIds = c.folderIds.filter(id => id !== folderId);
                    await updateFlashcardFolders(c.id, newIds);
                }
            }
        }
    };

    // Smart Sort Handlers
    const runSmartSort = async (cardsToSort: Flashcard[]) => {
        setIsSorting(true);
        try {
            const suggestions = await suggestSmartSorting(cardsToSort, folders);
            if (suggestions.length > 0) {
                setSortSuggestions(suggestions);
                const allIds = new Set<string>();
                suggestions.forEach(s => s.cardIds.forEach(id => allIds.add(id)));
                setSelectedSortItems(allIds);
                setShowSortModal(true);
            } else if (!isProactiveSort) {
                notifyInfo(tr('ИИ не нашел очевидных категорий.', 'The AI didn\'t find obvious categories.'));
            }
        } catch (e) {
            console.error(e);
            if (!isProactiveSort) notifyError(tr('Ошибка при сортировке.', 'Sorting failed.'));
        } finally {
            setIsSorting(false);
        }
    };

    const confirmAutoSort = async () => {
        let newCards = [...cards];
        let newFolders = [...folders];
        const updates = [];

        try {
            for (const sugg of sortSuggestions) {
                let targetId = sugg.targetFolderId;
                const validCardIds = sugg.cardIds.filter(id => selectedSortItems.has(id));
                if (validCardIds.length === 0) continue;

                if (sugg.action === 'create' || targetId === 'NEW_FOLDER') {
                    const existing = newFolders.find(f => f.name.toLowerCase() === sugg.suggestedFolderName?.toLowerCase());
                    if (existing) {
                        targetId = existing.id;
                    } else {
                        const newId = self.crypto.randomUUID();
                        const name = sugg.suggestedFolderName || tr('Новая папка', 'New folder');
                        const folderObj = { id: newId, name, createdAt: Date.now() };
                        newFolders = [...newFolders, folderObj];
                        if (session && session.user.email !== 'offline@demo.com') {
                            await createFolderRecord(newId, session.user.id, name);
                        }
                        targetId = newId;
                    }
                }

                for (const cardId of validCardIds) {
                    const cardIndex = newCards.findIndex(c => c.id === cardId);
                    if (cardIndex >= 0) {
                        const card = { ...newCards[cardIndex] };
                        const oldFolders = card.folderIds.filter(fid => fid !== 'default');
                        if (!oldFolders.includes(targetId)) oldFolders.push(targetId);
                        card.folderIds = oldFolders;
                        newCards[cardIndex] = card;

                        if (session && session.user.email !== 'offline@demo.com') {
                            updates.push(updateFlashcardFolders(cardId, oldFolders));
                        }
                    }
                }
            }

            if (updates.length > 0) await Promise.all(updates);

            setCards(newCards);
            setFolders(newFolders);
            setShowSortModal(false);
            setSortSuggestions([]);
            setSelectedSortItems(new Set());
            setIsProactiveSort(false);
        } catch (err) {
            console.error("Auto sort failed", err);
            notifyError(tr('Ошибка при сохранении сортировки.', 'Couldn\'t save the sorting.'));
        }
    };

    const handleAutoSort = () => {
        setIsProactiveSort(false);
        const candidates = cards.filter(c => c.folderIds.includes('default') || c.folderIds.length === 0);
        if (candidates.length === 0) { notifyInfo(tr('Все карточки уже отсортированы.', 'All cards are already sorted.')); return; }
        runSmartSort(candidates);
    };

    const toggleSortSelection = (id: string) => {
        const newSet = new Set(selectedSortItems);
        if (newSet.has(id)) newSet.delete(id);
        else newSet.add(id);
        setSelectedSortItems(newSet);
    };

    return (
        <div className="flex-1 overflow-y-auto p-4 md:p-8 scrollbar-thin">
            <div className="max-w-7xl mx-auto">
                {section === 'today' && (
                <div className="mx-auto max-w-2xl">
                <header className="mb-6 flex items-end justify-between">
                    <div>
                        <h1 className="text-3xl font-bold text-slate-800 dark:text-white serif mb-1" title={greeting.ru}>
                            {greeting.pt}{name ? `, ${name}` : ''}!
                        </h1>
                        <p className="text-slate-600 dark:text-slate-300">{greeting.subtitlePt}</p>
                        <p className="text-xs text-slate-400 dark:text-slate-500">{greeting.ru}{name ? `, ${name}` : ''}! {greeting.subtitleRu}</p>
                    </div>
                </header>

                <div className="space-y-6">
                        <DuplicatesBanner cards={cards} setCards={setCards} session={session} />
                        {cards.length === 0 && (
                            <div className="rounded-2xl border border-slate-100 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-800">
                                <h3 className="mb-1 font-bold text-slate-800 dark:text-white">{tr('С чего начнём?', 'Where shall we start?')}</h3>
                                <p className="mb-3 text-sm text-slate-500 dark:text-slate-400">{tr('У вас пока нет карточек. Выберите, как начать:', 'You don\'t have any cards yet. Choose how to begin:')}</p>
                                <StartChooser onPick={onStartChoice} />
                            </div>
                        )}
                        <DailyPlanWidget summary={planSummary} settings={planSettings} onChangeSettings={onChangePlanSettings} onStart={onStartPlan}
                            steps={routeSteps} onStep={onRouteStep} pace={pace} onStartFlow={onStartFlow} onMorePhrases={() => { const p = routeSteps.find(s => s.id === 'phrases'); if (p) onRouteStep(p); }} />
                </div>
                </div>
                )}

                {section === 'progress' && (
                <div className="mx-auto max-w-2xl space-y-6">
                    <h1 className="serif text-3xl font-bold text-slate-800 dark:text-white">{tr('Прогресс', 'Progress')}</h1>
                        <StatsWidget cards={cards} user={user} records={reviewRecords} practice={practiceEntries} markedKnown={frequencyProgress.knownKeys}
                            settings={planSettings} onChangeSettings={onChangePlanSettings} onShowCards={onShowCards} onPracticeCards={onPracticeCards}
                            onAddWords={() => setView(ViewState.Frequency)} studySeconds={studySeconds} totalAnswers={totalAnswers} pace={pace} />

                    <AppSettings theme={theme} toggleTheme={toggleTheme} onShowHelp={onShowHelp} onLogout={onLogout} />
                </div>
                )}

                {section === 'words' && (<>
                <header className="mb-4 flex items-center justify-between gap-3">
                    <h1 className="serif text-3xl font-bold text-slate-800 dark:text-white">{tr('Слова', 'Words')}</h1>
                    <div className="flex items-center gap-2">
                    {pausedCards.length > 0 && (
                        <button onClick={() => onOpenList({ title: tr('Слова на паузе', 'Paused words'), filter: 'learning', cardIds: pausedCards.map(c => c.id), tab: 'paused' })}
                            title={tr('Слова, которые вы решили не учить. Их можно вернуть.', 'Words you chose not to learn. You can bring them back.')}
                            className="flex h-11 items-center rounded-full bg-slate-100 px-3 text-sm font-semibold text-slate-600 hover:bg-slate-200 dark:bg-slate-700 dark:text-slate-300">
                            ⏸ {pausedCards.length}
                        </button>
                    )}
                    <button onClick={() => setShowAdd(true)} className="flex h-11 flex-shrink-0 items-center gap-1.5 rounded-full bg-slate-900 px-4 text-sm font-bold text-white hover:bg-slate-700 dark:bg-emerald-600 dark:hover:bg-emerald-700">
                        <PlusIcon className="h-4 w-4" /> {tr('Добавить', 'Add')}
                    </button>
                    </div>
                </header>
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                    <div className="lg:col-span-4 space-y-6">
                        {/* Folders Widget */}
                        <div className="bg-white dark:bg-slate-800 rounded-2xl p-5 shadow-sm border border-slate-100 dark:border-slate-700">
                            <div className="flex justify-between items-center mb-4">
                                <h3 className="font-bold text-slate-800 dark:text-white flex items-center gap-2"><FolderIcon className="w-5 h-5 text-emerald-600 dark:text-emerald-400" /> {tr('Папки', 'Folders')}</h3>
                                <div className="flex gap-2">
                                    <button onClick={() => setFolderSortMode(prev => prev === 'date' ? 'alpha' : 'date')} className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-700 flex items-center justify-center hover:bg-slate-200 dark:hover:bg-slate-600">
                                        {folderSortMode === 'date' ? <ClockIcon className="w-4 h-4" /> : <SortAlphaIcon className="w-4 h-4" />}
                                    </button>
                                    <button onClick={() => setIsEditingFolders(!isEditingFolders)} className={`w-8 h-8 rounded-full flex items-center justify-center ${isEditingFolders ? 'bg-emerald-500 text-white' : 'bg-slate-100 hover:bg-slate-200 dark:bg-slate-700'}`}>
                                        <EditIcon className="w-4 h-4" />
                                    </button>
                                    <button onClick={() => setShowNewFolderInput(!showNewFolderInput)} className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-700 flex items-center justify-center hover:bg-slate-200"><PlusIcon className="w-4 h-4" /></button>
                                </div>
                            </div>
                            {showNewFolderInput && (
                                <div className="flex gap-2 mb-4">
                                    <input value={newFolderName} onChange={e => setNewFolderName(e.target.value)} placeholder={tr('Имя...', 'Name...')} className="flex-1 p-2 rounded-lg border border-slate-200 dark:border-slate-600 text-sm bg-white dark:bg-slate-700" />
                                    <button onClick={handleCreateFolder} className="px-3 bg-emerald-600 text-white rounded-lg text-sm font-bold">OK</button>
                                </div>
                            )}
                            <div className="flex flex-wrap gap-2">
                                <button onClick={() => setActiveFolderId('all')} className={`px-3 py-1.5 rounded-lg text-sm font-bold transition-all ${activeFolderId === 'all' ? 'bg-emerald-600 text-white' : 'bg-slate-50 dark:bg-slate-700 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-600'}`}>{tr('Все', 'All')}</button>
                                <button onClick={() => setActiveFolderId('default')} className={`px-3 py-1.5 rounded-lg text-sm font-bold transition-all ${activeFolderId === 'default' ? 'bg-emerald-600 text-white' : 'bg-amber-50 dark:bg-amber-900/20 text-amber-600 dark:text-amber-400 border border-amber-200'}`}>{tr('Без категории', 'Uncategorised')}</button>
                                {sortedFolders.map(f => (
                                    <div key={f.id} className="relative group">
                                        <button onClick={() => setActiveFolderId(f.id)} className={`px-3 py-1.5 rounded-lg text-sm font-bold transition-all max-w-full truncate ${activeFolderId === f.id ? 'bg-emerald-600 text-white' : 'bg-slate-50 dark:bg-slate-700 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-600'}`}>{f.name}</button>
                                        {isEditingFolders && (
                                            <button onClick={(e) => { e.stopPropagation(); handleDeleteFolder(f.id); }} className="absolute -top-1.5 -right-1.5 w-5 h-5 bg-rose-500 text-white rounded-full flex items-center justify-center"><XIcon className="w-3 h-3" /></button>
                                        )}
                                    </div>
                                ))}
                            </div>
                        </div>
                    </div>

                    {/* Right Column: Cards Grid */}
                    <div className="lg:col-span-8">
                        <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-slate-100 dark:border-slate-700 flex flex-col h-[calc(100vh-140px)] md:h-auto md:min-h-[600px]">
                            <div className="p-5 border-b border-slate-100 dark:border-slate-700 flex flex-wrap justify-between items-center gap-3 sticky top-0 bg-white dark:bg-slate-800 rounded-t-2xl z-10">
                                <h3 className="font-bold text-slate-800 dark:text-white flex items-center gap-2 whitespace-nowrap">
                                    <span>{tr('Мои слова (', 'My words (')}{filteredCards.length})</span>
                                    {activeFolderId !== 'all' && <span className="text-xs text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-900/20 px-2 py-1 rounded">{activeFolderId === 'default' ? tr('Без категории', 'Uncategorised') : folders.find(f => f.id === activeFolderId)?.name}</span>}
                                </h3>
                                <div className="flex flex-wrap gap-2">
                                    <button
                                        onClick={() => { setShuffleSeed(Date.now()); setIsShuffled(prev => !prev); }}
                                        className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors ${isShuffled ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300' : 'bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600'}`}
                                        title={tr('Перемешать карточки', 'Shuffle cards')}
                                    >
                                        <ShuffleIcon className="w-4 h-4" />
                                    </button>
                                    {activeFolderId === 'default' && (
                                        <button onClick={handleAutoSort} disabled={isSorting} className="flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-bold transition-colors bg-indigo-50 dark:bg-indigo-900/20 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 border border-indigo-200">
                                            {isSorting ? <LoaderIcon className="w-3 h-3 animate-spin" /> : <SparklesIcon className="w-3 h-3" />} {tr('Сорт.', 'Sort')}</button>
                                    )}
                                </div>
                            </div>

                            {onSmartReview && practiceableCount > 0 && (
                                <div className="px-5 pt-4">
                                    <button onClick={() => onSmartReview(activeCards(filteredCards))} disabled={smart.size === 0}
                                        className="flex min-h-[3.25rem] w-full items-center justify-center gap-2 rounded-2xl bg-violet-600 px-4 text-base font-bold text-white shadow-sm hover:bg-violet-700 disabled:opacity-50">
                                        🧠 {tr('Умное повторение', 'Smart review')}{smart.size > 0 ? ` · ${smart.size}` : ''}
                                    </button>
                                    <p className="mt-1.5 text-center text-xs text-slate-500 dark:text-slate-400">
                                        {smart.size === 0
                                            ? tr('Всё в этом списке помнится прочно — повторять пока рано', 'Everything here is solid — too early to review')
                                            : [smart.due > 0 && tr(`пора повторить ${smart.due}`, `${smart.due} due`), smart.soon > 0 && tr(`скоро забудутся ${smart.soon}`, `${smart.soon} fading`), smart.fresh > 0 && tr(`новых ${smart.fresh}`, `${smart.fresh} new`)].filter(Boolean).join(' · ') + tr(' — приложение само выбирает, что важнее', ' — the app picks what matters most')}
                                    </p>
                                </div>
                            )}
                            {(studyQueue.length > 0 || practiceableCount > 0) && (
                                <div className="px-5 pt-4">
                                    <button onClick={() => (studyQueue.length > 0 ? onStudyCards(studyQueue) : onPracticeCards(activeCards(filteredCards)))}
                                        className={`flex w-full items-center justify-center gap-2 rounded-2xl px-4 font-bold ${onSmartReview ? 'min-h-[2.75rem] border border-emerald-200 bg-emerald-50 text-sm text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-900/20 dark:text-emerald-300' : 'min-h-[3.25rem] bg-emerald-600 text-base text-white shadow-sm hover:bg-emerald-700'}`}>
                                        <span aria-hidden="true">▶</span> {tr('Учить эти слова ·', 'Study these words ·')} {studyQueue.length > 0 ? studyQueue.length : practiceableCount}
                                    </button>
                                    <p className="mt-1.5 text-center text-xs text-slate-500 dark:text-slate-400">
                                        {studyQueue.length > 0
                                            ? [newInScope.length > 0 && tr(`новых ${newInScope.length} — знакомство и проверка`, `${newInScope.length} new — intro and a quick check`), dueInScope.length > 0 && tr(`к повторению ${dueInScope.length}`, `${dueInScope.length} due for review`)].filter(Boolean).join(' · ')
                                            : tr('Все уже выучены и не к повторению — свободная тренировка, расписание не меняется', 'All learned and not due — free practice, the schedule doesn\'t change')}
                                    </p>
                                    {studyQueue.length > 0 && practiceableCount > studyQueue.length && (
                                        <button onClick={() => onPracticeCards(activeCards(filteredCards))} className="mx-auto mt-1 block rounded-lg px-2 py-1 text-xs font-semibold text-emerald-700 hover:underline dark:text-emerald-400">
                                            {tr('или просто прогнать все', 'or just run through all')} {practiceableCount} {tr('без расписания', 'without the schedule')}
                                        </button>
                                    )}
                                </div>
                            )}

                            <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-700 space-y-3">
                                <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
                                    <label className="relative flex-1">
                                        <SearchIcon className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                                        <input
                                            value={searchQuery}
                                            onChange={e => setSearchQuery(e.target.value)}
                                            placeholder={tr('Поиск по слову, переводу, тегу или примеру', 'Search by word, translation, tag or example')}
                                            className="w-full rounded-xl border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 py-2.5 pl-10 pr-3 text-sm text-slate-700 dark:text-slate-100 outline-none transition focus:border-emerald-400 focus:ring-2 focus:ring-emerald-100 dark:focus:border-emerald-500 dark:focus:ring-emerald-900/40"
                                        />
                                    </label>

                                    <select
                                        value={cardSortMode}
                                        onChange={e => { setCardSortMode(e.target.value as CardSort); setIsShuffled(false); }}
                                        className="rounded-xl border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 px-3 py-2.5 text-sm font-medium text-slate-700 dark:text-slate-100 outline-none transition focus:border-emerald-400 focus:ring-2 focus:ring-emerald-100 dark:focus:border-emerald-500 dark:focus:ring-emerald-900/40"
                                    >
                                        <option value="newest">{tr('Сначала новые', 'Newest first')}</option>
                                        <option value="oldest">{tr('Сначала старые', 'Oldest first')}</option>
                                        <option value="alpha">{tr('По алфавиту', 'Alphabetical')}</option>
                                        <option value="due">{tr('По дате повтора', 'By review date')}</option>
                                        <option value="frequency">{tr('По частоте (самые нужные)', 'By frequency (most useful)')}</option>
                                        <option value="forgotten">{tr('Чаще всего забываю', 'Most often forgotten')}</option>
                                    </select>
                                </div>

                                <div className="flex flex-wrap gap-2">
                                    <button onClick={() => setStatusFilter('all')} className={`px-3 py-1.5 rounded-full text-xs font-bold transition-colors ${statusFilter === 'all' ? 'bg-emerald-600 text-white' : 'border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-500 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-500 hover:text-slate-700 dark:hover:text-white'}`}>{tr('Все (', 'All (')}{scopedCards.length})</button>
                                    <button onClick={() => setStatusFilter('recent')} title={tr('Добавлены за последние 7 дней', 'Added in the last 7 days')} className={`px-3 py-1.5 rounded-full text-xs font-bold transition-colors ${statusFilter === 'recent' ? 'bg-emerald-600 text-white' : 'border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-500 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-500 hover:text-slate-700 dark:hover:text-white'}`}>{tr('Недавние (', 'Recent (')}{recentCount})</button>
                                    <button onClick={() => setStatusFilter('due')} className={`px-3 py-1.5 rounded-full text-xs font-bold transition-colors ${statusFilter === 'due' ? 'bg-emerald-600 text-white' : 'border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-500 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-500 hover:text-slate-700 dark:hover:text-white'}`}>{tr('К повторению (', 'Due (')}{dueReviewCount})</button>
                                    <button onClick={() => setStatusFilter('new')} className={`px-3 py-1.5 rounded-full text-xs font-bold transition-colors ${statusFilter === 'new' ? 'bg-emerald-600 text-white' : 'border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-500 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-500 hover:text-slate-700 dark:hover:text-white'}`}>{tr('Новые (', 'New (')}{newCardsCount})</button>
                                    <button onClick={() => setStatusFilter('learned')} className={`px-3 py-1.5 rounded-full text-xs font-bold transition-colors ${statusFilter === 'learned' ? 'bg-emerald-600 text-white' : 'border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-500 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-500 hover:text-slate-700 dark:hover:text-white'}`}>{tr('Выученные (', 'Learned (')}{learnedCardsCount})</button>
                                    <button onClick={() => setStatusFilter('hard')} title={tr(`Слова, которые вы забыли ${HARD_AFTER} и больше раз`, `Words you forgot ${HARD_AFTER} or more times`)} className={`px-3 py-1.5 rounded-full text-xs font-bold transition-colors ${statusFilter === 'hard' ? 'bg-rose-600 text-white' : 'border border-rose-200 dark:border-rose-900 bg-white dark:bg-slate-700 text-rose-600 dark:text-rose-300 hover:border-rose-300'}`}>🧠 {tr('Трудные (', 'Hard (')}{hardCount})</button>
                                </div>

                                <div className="flex items-center justify-between text-xs text-slate-400 dark:text-slate-500">
                                    <span>{tr('Показано', 'Showing')} {Math.min(visibleCount, filteredCards.length)} {tr('из', 'of')} {filteredCards.length}</span>
                                    {isShuffled && <span>{tr('Случайный порядок', 'Random order')}</span>}
                                </div>
                            </div>

                            <div className="p-4 overflow-y-auto flex-1">
                                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                                    {visibleCards.map(card => (
                                        <div key={card.id} onClick={() => onStudySingleCard(card.id)} className="flex flex-col p-3 bg-white dark:bg-slate-800 rounded-xl border border-slate-100 dark:border-slate-700 shadow-sm hover:shadow-md hover:border-emerald-200 dark:hover:border-emerald-800 transition-all relative cursor-pointer group">
                                            <div className="flex items-start gap-3 mb-2">
                                                <div className="w-10 h-10 rounded-lg bg-slate-100 dark:bg-slate-700 flex-shrink-0 overflow-hidden">
                                                    {card.imageUrl ? <img src={card.imageUrl} className="w-full h-full object-cover" alt="" /> : <div className="w-full h-full flex items-center justify-center text-xs font-bold text-slate-400">{card.originalTerm?.slice(0, 2)}</div>}
                                                </div>
                                                <div className="flex-1 min-w-0">
                                                    <p className="font-semibold text-slate-800 dark:text-white truncate text-sm mb-0.5">{card.originalTerm}</p>
                                                    <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-1">{card.translation}</p>
                                                </div>
                                            </div>
                                            <div className="mt-auto pt-2 border-t border-slate-50 dark:border-slate-700 flex gap-1">
                                                {cardSortMode === 'frequency' && (rankOf(card) < Infinity
                                                    ? <span title={tr('Место в частотном словаре', 'Rank in the frequency list')} className={`text-[9px] px-1.5 py-0.5 rounded font-bold ${rankOf(card) <= 500 ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300' : 'bg-slate-100 text-slate-500 dark:bg-slate-700 dark:text-slate-300'}`}>№{rankOf(card)}</span>
                                                    : <span title={tr('Нет в топ-1650 частотных слов', 'Not in the top 1650 words')} className="text-[9px] px-1.5 py-0.5 rounded bg-slate-50 text-slate-400 dark:bg-slate-700/50">{tr('редкое', 'rare')}</span>)}
                                                {(cardSortMode === 'forgotten' || statusFilter === 'hard') && forgotOf(card) > 0 && (
                                                    <span title={tr('Сколько раз забыто', 'Times forgotten')} className={`text-[9px] px-1.5 py-0.5 rounded font-bold ${forgotOf(card) >= HARD_AFTER ? 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300' : 'bg-slate-100 text-slate-500 dark:bg-slate-700 dark:text-slate-300'}`}>✗{forgotOf(card)}</span>
                                                )}
                                                <span className={`text-[9px] px-1.5 py-0.5 rounded border ${card.interval > 0 ? 'bg-emerald-50 text-emerald-600 border-emerald-100' : 'bg-amber-50 text-amber-600 border-amber-100'}`}>{card.interval > 0 ? tr(`${card.interval}д`, `${card.interval}d`) : 'New'}</span>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                                {filteredCards.length === 0 && (
                                    scopedCards.length > 0 ? (
                                        <div className="text-center py-10 text-slate-400">
                                            <p>{tr('Нет слов с этим фильтром.', 'No words match this filter.')}</p>
                                            <button onClick={() => setStatusFilter('all')} className="mt-3 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-700">{tr('Показать все ·', 'Show all ·')} {scopedCards.length}</button>
                                        </div>
                                    ) : (
                                        <div className="text-center py-10 text-slate-400">{searchQuery.trim() ? tr('Ничего не найдено.', 'Nothing found.') : tr('В этой папке пусто.', 'This folder is empty.')}</div>
                                    )
                                )}
                            </div>
                        </div>
                    </div>
                </div>
                </>)}
            </div>

            {showAdd && (
                <div className="fixed inset-0 z-[60] flex items-end justify-center bg-slate-950/45 backdrop-blur-sm sm:items-center" onClick={() => setShowAdd(false)}>
                    <div role="dialog" aria-label={tr('Добавить слова', 'Add words')} className="w-full max-w-md rounded-t-[28px] bg-white p-4 pb-[calc(env(safe-area-inset-bottom)+1.25rem)] shadow-2xl dark:bg-slate-800 sm:rounded-[28px]" onClick={e => e.stopPropagation()}>
                        <div className="mb-1 flex items-center justify-between px-1">
                            <h2 className="text-xl font-bold text-slate-800 dark:text-white">{tr('Добавить слова', 'Add words')}</h2>
                            <button onClick={() => setShowAdd(false)} aria-label={tr('Закрыть', 'Close')} className="flex h-11 w-11 items-center justify-center rounded-full bg-slate-100 text-slate-500 dark:bg-slate-700 dark:text-slate-300"><XIcon className="h-5 w-5" /></button>
                        </div>
                        <p className="mb-3 px-1 text-sm text-slate-500 dark:text-slate-400">{tr('Откуда взять новые слова?', 'Where should new words come from?')}</p>
                        <div className="space-y-2">
                            {([
                                { view: ViewState.Frequency, icon: '📊', title: tr('Самые частотные слова', 'The most common words'), sub: tr('Следующие по списку частотности · рекомендуем', 'Next on the frequency list · recommended'), main: true },
                                { view: ViewState.Create, icon: '📝', title: tr('Из текста или фото', 'From a text or photo'), sub: tr('Вставьте абзац или сфотографируйте страницу', 'Paste a paragraph or photograph a page') },
                                { view: ViewState.Lessons, icon: '▶️', title: tr('Из видео на YouTube', 'From a YouTube video'), sub: tr('Слова и фразы из субтитров ролика', 'Words and phrases from the video\'s subtitles') },
                            ] as const).map(item => (
                                <button key={item.view} onClick={() => goAdd(item.view)}
                                    className={`flex w-full items-center gap-3 rounded-2xl p-4 text-left transition-colors ${'main' in item ? 'border-2 border-emerald-500 bg-emerald-50 dark:bg-emerald-900/20' : 'border border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:hover:bg-slate-700'}`}>
                                    <span className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl bg-white text-xl shadow-sm dark:bg-slate-700">{item.icon}</span>
                                    <span className="min-w-0 flex-1">
                                        <span className="block font-bold text-slate-800 dark:text-white">{item.title}</span>
                                        <span className="block text-sm text-slate-500 dark:text-slate-400">{item.sub}</span>
                                    </span>
                                </button>
                            ))}
                        </div>
                        <p className="mt-3 text-center text-xs text-slate-400">{tr('Слова, которые у вас уже есть, не предлагаются. Карточки создаются в фоне.', 'Words you already have aren\'t suggested. Cards are created in the background.')}</p>
                    </div>
                </div>
            )}

            {showSortModal && (
                <div className="absolute inset-0 z-[70] bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-white dark:bg-slate-800 rounded-2xl w-full max-w-md p-6 shadow-2xl animate-in fade-in zoom-in duration-200 flex flex-col max-h-[80vh]">
                        <div className="flex justify-between items-center mb-4 flex-shrink-0">
                            <h3 className="text-lg font-bold text-slate-800 dark:text-white flex items-center gap-2"><SparklesIcon className="w-5 h-5 text-indigo-600 dark:text-indigo-400" /> {tr('Умная сортировка', 'Smart sorting')}</h3>
                            <button onClick={() => setShowSortModal(false)} className="text-slate-400"><XIcon className="w-5 h-5" /></button>
                        </div>
                        <div className="flex-1 overflow-y-auto space-y-4 pr-2">
                            {sortSuggestions.map((group, idx) => {
                                const isNewFolder = group.action === 'create';
                                const folderName = isNewFolder ? (group.suggestedFolderName || tr('Новая папка', 'New folder')) : (folders.find(f => f.id === group.targetFolderId)?.name || 'Unknown');
                                const groupCards = cards.filter(c => group.cardIds.includes(c.id));
                                if (groupCards.length === 0) return null;
                                return (
                                    <div key={idx}>
                                        <div className={`flex items-center gap-2 mb-2 font-bold px-3 py-1.5 rounded-lg w-fit ${isNewFolder ? 'bg-emerald-100 text-emerald-700' : 'bg-indigo-50 text-indigo-700'}`}>{isNewFolder ? <PlusIcon className="w-4 h-4" /> : <FolderIcon className="w-4 h-4" />}{folderName}</div>
                                        <div className="space-y-1 pl-2 border-l-2 border-slate-200">
                                            {groupCards.map(card => (
                                                <div key={card.id} onClick={() => toggleSortSelection(card.id)} className="flex items-center gap-3 p-2 hover:bg-slate-50 rounded cursor-pointer">
                                                    <div className={`w-5 h-5 rounded border flex items-center justify-center transition-colors ${selectedSortItems.has(card.id) ? 'bg-emerald-500 border-emerald-500 text-white' : 'border-slate-300'}`}>{selectedSortItems.has(card.id) && <PlusIcon className="w-3 h-3 rotate-45" />}</div>
                                                    <span className="text-slate-800 dark:text-slate-200 font-medium">{card.originalTerm}</span>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                        <div className="mt-6 pt-4 border-t border-slate-100 flex gap-3 flex-shrink-0">
                            <button onClick={() => setShowSortModal(false)} className="flex-1 py-3 text-slate-500 font-bold">{tr('Отмена', 'Cancel')}</button>
                            <button onClick={confirmAutoSort} className="flex-1 py-3 bg-emerald-600 text-white font-bold rounded-xl">{tr('Применить', 'Apply')}</button>
                        </div>
                    </div>
                </div>
            )}

            {folderToDelete && (
                <div className="absolute inset-0 z-[80] bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-white dark:bg-slate-800 rounded-2xl w-full max-w-sm p-6 shadow-2xl">
                        <h3 className="text-lg font-bold text-rose-600 mb-4">{tr('Удалить папку?', 'Delete the folder?')}</h3>
                        <p className="text-sm text-slate-500 mb-6">{tr('Что сделать со словами внутри?', 'What should happen to the words inside?')}</p>
                        <div className="space-y-3">
                            <button onClick={() => confirmDeleteFolder(true)} className="w-full py-3 bg-rose-600 text-white font-bold rounded-xl">{tr('Удалить всё', 'Delete everything')}</button>
                            <button onClick={() => confirmDeleteFolder(false)} className="w-full py-3 bg-white border-2 border-slate-200 font-bold rounded-xl">{tr('Оставить слова', 'Keep the words')}</button>
                            <button onClick={() => setFolderToDelete(null)} className="w-full py-2 text-sm text-slate-400 font-medium">{tr('Отмена', 'Cancel')}</button>
                        </div>
                    </div>
                </div>
            )}

        </div>
    );
};

export default DashboardView;
