import React, { Suspense, lazy, useEffect, useMemo, useState, useRef } from 'react';
import { Session } from '@supabase/supabase-js';
import { Auth } from './components/Auth';
import Layout from './components/Layout';
import NotificationCenter from './components/NotificationCenter';
import DashboardView from './components/DashboardView';
import { useAppData } from './hooks/useAppData';
import { useTheme } from './hooks/useTheme';
import { useStudyState } from './hooks/useStudyState';
import { useDailyPlan } from './hooks/useDailyPlan';
import { planRemaining } from './domain/dailyPlan';
import { notifyError, notifyInfo, notifySuccess } from './lib/notifications';
import { activeCards, withPaused } from './domain/paused';
import { usePracticeLog } from './hooks/usePracticeLog';
import { useReviewHistory } from './hooks/useReviewHistory';
import { usePaceGuard } from './hooks/usePaceGuard';
import { useStudyTime } from './hooks/useStudyTime';
import { combineStudyTime, estimateFromAnswers } from './domain/studyTime';
import { CONJUGATIONS_PER_DAY, PHRASES_PER_DAY, RouteStep, buildTodayRoute } from './domain/todayRoute';
import { answeredOn, dayKey } from './domain/practiceLog';
import type { Situation } from './domain/phraseTemplates';
import { BatchFocus, Topic, loadFrequencyDictionary, normalizeTerm } from './domain/frequencyDictionary';
import type { StartChoice } from './components/StartChooser';
import type { StoryConfig } from './components/StoryConfigModal';
import { GlossEntry, pickConsolidationWords, storyReadToday } from './domain/gradedStory';
import { hardWords } from './domain/stats';
import { missCounts as countMisses } from './domain/memoryAid';
import { buildSmartQueue } from './domain/smartReview';
import { buildFlashcard } from './services/cardFactory';
import { useFrequencyProgress } from './hooks/useFrequencyProgress';
import { updateFlashcardTags } from './services/repositories/flashcardsRepository';
import { useStoryState } from './hooks/useStoryState';
import { LoaderIcon } from './components/Icons';
import { Flashcard, Folder, ViewState } from './types';
import { getCurrentSession, signOutUser, subscribeAuthState } from './services/repositories/authRepository';
import { createFolderRecord } from './services/repositories/foldersRepository';
import { FREQUENCY_FOLDER_NAME } from './domain/frequencyDictionary';

import { tr } from './lib/i18n';
import { useUiLanguage } from './hooks/useUiLanguage';
import { useBackHandler } from './lib/backStack';
import { parentView } from './domain/tabs';
import PracticeHub from './components/PracticeHub';
import FlowGate, { flowNext } from './components/FlowGate';
import { useExampleBackfill } from './hooks/useExampleBackfill';
import { describeAiError } from './services/client';
import { clearCreationJob, setCreationSink, useCreationJob } from './lib/creationJob';
const StudyContainer = lazy(() => import('./components/StudyContainer'));
const Creator = lazy(() => import('./components/Creator'));
const StoryView = lazy(() => import('./components/StoryView'));
const FrequencyPathView = lazy(() => import('./components/FrequencyPathView'));
const LessonsView = lazy(() => import('./components/LessonsView'));
const ConjugationTrainer = lazy(() => import('./components/ConjugationTrainer'));
const PhrasesView = lazy(() => import('./components/PhrasesView'));
const Onboarding = lazy(() => import('./components/Onboarding'));
const PlacementTest = lazy(() => import('./components/PlacementTest'));
const GradedStoryView = lazy(() => import('./components/GradedStoryView'));
const DialoguesView = lazy(() => import('./components/DialoguesView'));
const WordListModal = lazy(() => import('./components/WordListModal'));
const PracticeConfigModal = lazy(() => import('./components/PracticeConfigModal'));
const StoryConfigModal = lazy(() => import('./components/StoryConfigModal'));

const ScreenFallback = ({ className = 'h-full flex items-center justify-center p-4' }: { className?: string }) => (
    <div className={className}>
        <LoaderIcon className="h-8 w-8 animate-spin text-emerald-600" />
    </div>
);

export default function App() {
    const [session, setSession] = useState<Session | null>(null);
    const [offlineMode, setOfflineMode] = useState(false);
    // Remember the open screen: if the phone unloads the tab in the background,
    // reopening it returns to the same section instead of the home screen
    // Home-screen shortcuts open the app with ?view=study|create
    const [launchView] = useState(() => {
        try {
            const v = new URLSearchParams(window.location.search).get('view');
            if (v) window.history.replaceState(null, '', window.location.pathname);
            return v;
        } catch { return null; }
    });
    const [view, setView] = useState<ViewState>(() => {
        if (launchView === 'create') return ViewState.Create;
        try {
            const saved = sessionStorage.getItem('luso_view') as ViewState | null;
            const restorable = [ViewState.Dashboard, ViewState.Words, ViewState.Practice, ViewState.Progress, ViewState.Frequency, ViewState.Lessons, ViewState.Conjugation, ViewState.Phrases, ViewState.Dialogues, ViewState.StoryList, ViewState.Create];
            return saved && restorable.includes(saved) ? saved : ViewState.Dashboard;
        } catch {
            return ViewState.Dashboard;
        }
    });
    useEffect(() => {
        try { sessionStorage.setItem('luso_view', view); } catch { /* storage unavailable */ }
    }, [view]);
    // Android back gesture: a section → its tab (Phrases → «Практика», Create → «Слова»), a tab → «Сегодня»
    useBackHandler(view === ViewState.Dashboard ? null : view, () => { setFlow(false); setView(v => parentView(v)); });

    const {
        user, cards, setCards, folders, setFolders, savedStories, setSavedStories,
        loading, loadedFor, fetchData, updateQuestProgress, recordReviewProgress, addCards, saveStoryToDb, saveGradedStory
    } = useAppData(session, offlineMode);

    const { theme, toggleTheme } = useTheme();

    const {
        studyQueue, setStudyQueue, showStudyConfig, setShowStudyConfig, listModalConfig, setListModalConfig,
        handleStartStudy: startFilteredStudy, handleStudySingleCard: studySingleCardRaw
    } = useStudyState(cards, setView);
    useBackHandler(listModalConfig ? 'list' : null, () => setListModalConfig(null));
    useBackHandler(showStudyConfig ? 'practice-config' : null, () => setShowStudyConfig(false));

    // Paused cards (rare words set aside) never enter the plan or practice
    const studyableCards = useMemo(() => activeCards(cards), [cards]);
    const reviewHistory = useReviewHistory(session?.user.id);
    const onlineUser = !!session?.user.id && session.user.id !== 'offline';
    /** Words forgotten more often than normal → today's new words are cut automatically */
    // Misses per word: one missed again past the limit gets a «Разбор» right after the miss
    const missCounts = useMemo(() => countMisses(reviewHistory.records), [reviewHistory.records]);
    const pace = usePaceGuard(reviewHistory.records, !onlineUser || reviewHistory.fromServer, session?.user.id);
    const plan = useDailyPlan(studyableCards, session?.user.id, pace.reduced);
    const practiceLog = usePracticeLog(session?.user.id);
    const trackedTime = useStudyTime(session?.user.id, view);
    useUiLanguage(session?.user.id);
    const studySeconds = useMemo(() => combineStudyTime(
        trackedTime,
        estimateFromAnswers([...reviewHistory.records.map(r => r.at), ...practiceLog.entries.filter(e => e.verdict !== 'override').map(e => e.at)]),
    ), [trackedTime, reviewHistory.records, practiceLog.entries]);

    // «Занятие на сегодня»
    const [topicByTerm, setTopicByTerm] = useState<Map<string, Topic>>(new Map());
    useEffect(() => {
        loadFrequencyDictionary()
            .then(dict => setTopicByTerm(new Map(dict.filter(e => e.t).map(e => [normalizeTerm(e.w), e.t as Topic]))))
            .catch(() => { /* phrases fall back to the least practised situation */ });
    }, []);
    const routeSteps = useMemo(() => {
        // Words learned or added today decide the phrase situation (e.g. «Кафе» after food words)
        const todayNew = new Set(plan.todayNewIds);
        const startOfDay = new Date().setHours(0, 0, 0, 0);
        const todayTopics = cards
            .filter(c => todayNew.has(c.id) || c.createdAt >= startOfDay)
            .map(c => topicByTerm.get(normalizeTerm(c.originalTerm)))
            .filter((t): t is Topic => !!t);
        const hasVerbs = studyableCards.some(c => c.conjugation?.isVerb || c.tags?.includes('глагол'));
        const learningWords = studyableCards.filter(c => c.interval > 0 && c.interval < 7).length;
        const storyToday = storyReadToday(session?.user.id) || savedStories.some(st => st.data && st.createdAt >= startOfDay);
        const nextEpisode = savedStories.filter(st => st.data?.series).reduce((m, st) => Math.max(m, st.data!.series!.episode), 0) + 1;
        return buildTodayRoute({
            summary: plan.summary, settings: plan.settings, entries: practiceLog.entries, todayTopics, hasVerbs,
            story: learningWords >= 5 || storyToday ? { done: storyToday, episode: nextEpisode } : undefined,
        });
    }, [plan.summary, plan.settings, plan.todayNewIds, practiceLog.entries, cards, studyableCards, topicByTerm, savedStories, session?.user.id]);

    // First-run walkthrough: new users (no cards, not seen it on any device); reopened from the menu
    const [showOnboarding, setShowOnboarding] = useState(false);
    const [onboardingChecked, setOnboardingChecked] = useState(false);
    // Decide only after this account's cards have actually been loaded (not in the gap before fetching starts)
    const accountKey = session ? session.user.id : offlineMode ? 'offline' : null;
    // Cards made with only 2 examples get the missing A2/B2 ones in the background
    useExampleBackfill(cards, setCards, session?.user.id, !loading && !!accountKey && loadedFor === accountKey);

    useEffect(() => {
        if (loading || onboardingChecked || !accountKey || loadedFor !== accountKey) return;
        setOnboardingChecked(true);
        if (!plan.settings.onboarded && cards.length === 0) setShowOnboarding(true);
    }, [loading, onboardingChecked, accountKey, loadedFor, plan.settings.onboarded, cards.length]);
    // «С чего начнём?»: four ways in for a new learner
    const [frequencyFocus, setFrequencyFocus] = useState<{ focus: BatchFocus; key: number } | null>(null);
    const [showPlacement, setShowPlacement] = useState(false);
    const startWith = (choice: StartChoice) => {
        if (choice.kind === 'basics') { setFrequencyFocus({ focus: 'all', key: Date.now() }); setView(ViewState.Frequency); }
        else if (choice.kind === 'situation') { setFrequencyFocus({ focus: choice.topic, key: Date.now() }); setView(ViewState.Frequency); }
        else if (choice.kind === 'placement') setShowPlacement(true);
        else if (choice.kind === 'create') setView(ViewState.Create);
        else setView(ViewState.Lessons);
    };
    const finishOnboarding = (goTo: 'dashboard' | StartChoice) => {
        setShowOnboarding(false);
        if (!plan.settings.onboarded) plan.setSettings({ onboarded: true });
        if (goTo === 'dashboard') setView(ViewState.Dashboard);
        else startWith(goTo);
    };

    /** A short drill launched from the route; cleared when the learner goes elsewhere. */
    const [quick, setQuick] = useState<{ view: ViewState; situation?: Situation; count: number; key: number } | null>(null);
    useEffect(() => {
        if (quick && view !== quick.view) setQuick(null);
    }, [view, quick]);
    // Remount the study screen for every new session
    const [studySessionKey, setStudySessionKey] = useState(0);

    // Free practice: any set of cards, nothing is saved
    const [practiceMode, setPracticeMode] = useState(false);
    // A card tapped in the list opens as a card (word and picture, tap to flip), not as an exercise
    const [singleCardView, setSingleCardView] = useState(false);

    // Focused session (a chosen set, e.g. words of one video lesson): it doesn't continue into today's plan
    const [focusedSession, setFocusedSession] = useState(false);

    // «Умное повторение» of a word list: ids of the list, so the next portion is picked from it too
    const [smartScope, setSmartScope] = useState<Set<string> | null>(null);

    const openStudy = (queue: Flashcard[], practice = false, focused = false, smart: Set<string> | null = null) => {
        setSmartScope(smart);
        setPracticeMode(practice);
        setFocusedSession(focused);
        setSingleCardView(false);
        setStudyQueue(queue);
        setStudySessionKey(k => k + 1);
        setView(ViewState.Study);
    };

    // Shortcut "Учить": start today's plan as soon as the cards are loaded
    const launchedStudy = useRef(false);
    useEffect(() => {
        if (launchView !== 'study' || launchedStudy.current || loading || !accountKey || loadedFor !== accountKey) return;
        launchedStudy.current = true;
        startPlanSession();
    });

    // "Учить": today's plan (reviews + new words); when it's done, an extra portion of due reviews
    const startPlanSession = () => {
        const queue = plan.getQueue();
        if (queue.length > 0) return openStudy(queue);
        const extra = plan.getExtraQueue();
        if (extra.length > 0) {
            notifyInfo(tr('План на сегодня выполнен. Берём дополнительную порцию повторений.', 'Today\'s plan is done. Here\'s an extra batch of reviews.'));
            return openStudy(extra);
        }
        notifyInfo(plan.summary.newAvailable === 0
            ? tr('Сейчас нечего повторять. Добавьте новые слова в «С нуля» или «Создать».', 'Nothing to review right now. Add new words in “From zero” or “Create”.')
            : tr('На сегодня всё! Новые слова появятся завтра (или увеличьте лимит на главной).', 'That\'s all for today! New words will show up tomorrow (or raise the limit on the home screen).'));
    };

    const handleStartStudy = (mode: 'srs' | 'frequency', filters: Set<string>) => {
        if (mode === 'srs') return startPlanSession();
        setSingleCardView(false);
        startFilteredStudy(mode, filters);
        setPracticeMode(false);
        setStudySessionKey(k => k + 1);
    };

    const handleStudySingleCard = (id: string) => {
        studySingleCardRaw(id);
        setSingleCardView(true);
        setPracticeMode(false);
        setStudySessionKey(k => k + 1);
    };

    const {
        viewingStory, setViewingStory, showStoryConfig, setShowStoryConfig, storyGenIndex,
    } = useStoryState(cards, setView, saveStoryToDb);
    useBackHandler(showStoryConfig ? 'story-config' : null, () => setShowStoryConfig(false));

    // Graded stories: words to consolidate, mostly known vocabulary, series memory
    const frequencyProgress = useFrequencyProgress(session?.user.id);
    const [storyRequest, setStoryRequest] = useState<{ words: Flashcard[]; series: boolean; key: number } | null>(null);
    const startGradedStory = (config: StoryConfig) => {
        let words: Flashcard[];
        if (config.source === 'consolidate') {
            const hardIds = hardWords(reviewHistory.records, studyableCards, 10).map(h => h.card.id);
            words = pickConsolidationWords(studyableCards, config.count, hardIds);
        } else {
            let pool = studyableCards;
            if (config.source === 'folder' && config.folderId && config.folderId !== 'all') {
                pool = config.folderId === 'default' ? pool.filter(c => c.folderIds.length === 0) : pool.filter(c => c.folderIds.includes(config.folderId!));
            } else if (config.source === 'recent') {
                const cutoff = Date.now() - (config.recentDays || 7) * 86_400_000;
                pool = pool.filter(c => c.createdAt >= cutoff);
            }
            words = [...pool].sort(() => Math.random() - 0.5).slice(0, config.count);
        }
        if (words.length < 2) {
            notifyInfo(tr('Мало подходящих слов для истории — выберите другой источник или добавьте слова.', 'Not enough suitable words for a story — pick another source or add more words.'));
            return;
        }
        setStoryRequest({ words, series: config.series, key: Date.now() });
        setViewingStory(null);
        setShowStoryConfig(false);
        setView(ViewState.Story);
    };
    const quickStory = () => startGradedStory({ count: 5, source: 'consolidate', series: true });
    const addStoryCard = async (gloss: GlossEntry, sentence: { pt: string; ru: string }, title: string) => {
        const folderId = await ensureFolder(tr('Из историй', 'From stories'));
        const card = await buildFlashcard(gloss.lemma, gloss.ru, {
            folderIds: [folderId],
            tags: ['история'],
            allowFallback: true,
            extraExample: { level: plan.settings.level, sentence: sentence.pt, translation: sentence.ru, source: { title: tr(`История «${title}»`, `Story “${title}”`) } },
        });
        await addCards([card]);
    };

    useEffect(() => {
        // Supabase emits auth events on every return to the tab (token refresh, SIGNED_IN).
        // Keep the same session object while the user is the same, otherwise everything that
        // depends on it (data loading!) re-runs and the app looks like it reloads.
        const keepIfSameUser = (next: Session | null) =>
            setSession(prev => (prev && next && prev.user.id === next.user.id ? prev : next));
        getCurrentSession().then(keepIfSameUser);
        const subscription = subscribeAuthState(keepIfSameUser);
        return () => subscription.unsubscribe();
    }, []);

    const handleOfflineMode = () => {
        setSession({
            access_token: 'mock', refresh_token: 'mock', expires_in: 3600, token_type: 'bearer',
            user: { id: 'offline', aud: 'authenticated', role: 'authenticated', email: 'offline@demo.com', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() }
        });
        setOfflineMode(true);
    };

    const handleLogout = () => {
        if (session) signOutUser();
        else setOfflineMode(false);
    };

    // Cards just made in «Создать»: offer to study them right away
    const [justCreated, setJustCreated] = useState<Flashcard[]>([]);
    // Background creation: each finished card is added and saved right away
    const creation = useCreationJob();
    const addCardsRef = useRef(addCards);
    addCardsRef.current = addCards;
    useEffect(() => {
        setCreationSink(card => addCardsRef.current([card]));
        return () => setCreationSink(null);
    }, []);
    useEffect(() => {
        if (!creation?.finished) return;
        if (creation.error) notifyError(describeAiError(creation.error, tr('Ошибка при генерации. Готовые карточки сохранены.', 'Something went wrong while generating. The finished cards are saved.')), 8000);
        if (creation.created.length > 0) setJustCreated(creation.created);
        clearCreationJob();
        setView(v => (v === ViewState.Create ? ViewState.Words : v));
    }, [creation]);
    // Leaving the page while cards are being made would stop it
    useEffect(() => {
        if (!creation || creation.finished) return;
        const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
        window.addEventListener('beforeunload', warn);
        return () => window.removeEventListener('beforeunload', warn);
    }, [!creation || creation.finished]);
    const studyJustCreated = () => {
        const ids = new Set(justCreated.map(c => c.id));
        const fresh = cards.filter(c => ids.has(c.id));
        setJustCreated([]);
        handleStudyCards(fresh.length ? fresh : justCreated);
    };

    const isRealSession = !!session && session.user.email !== 'offline@demo.com';

    // Finds a folder by name or creates it (and saves it for signed-in users)
    const ensureFolder = async (name: string): Promise<string> => {
        const existing = folders.find(f => f.name.toLowerCase() === name.toLowerCase());
        if (existing) return existing.id;
        const folder: Folder = { id: self.crypto.randomUUID(), name, createdAt: Date.now() };
        setFolders(prev => [...prev, folder]);
        if (isRealSession && session) {
            const { error } = await createFolderRecord(folder.id, session.user.id, folder.name);
            if (error) console.error('Failed to save folder', error);
        }
        return folder.id;
    };

    // Folder for cards created from the frequency dictionary (created on first use)
    const ensureFrequencyFolder = () => ensureFolder(FREQUENCY_FOLDER_NAME);

    const smartQueue = (scope: Set<string>, exclude?: Set<string>) =>
        buildSmartQueue(studyableCards.filter(c => scope.has(c.id)), {
            misses: missCounts, ranks: plan.ranks, newOrder: plan.settings.newOrder, newLimit: plan.summary.newLeft, exclude,
        });

    const handleSmartReview = (list: Flashcard[]) => {
        const scope = new Set(list.map(c => c.id));
        const queue = smartQueue(scope);
        if (queue.length === 0) {
            notifyInfo(tr('Сейчас всё в этом списке помнится прочно — повторять рано. Загляните позже.', 'Everything in this list is solid right now — too early to review. Come back later.'));
            return;
        }
        openStudy(queue, false, true, scope);
    };

    const handleStudyCards = (toStudy: Flashcard[]) => {
        toStudy = activeCards(toStudy);
        if (toStudy.length === 0) return;
        openStudy(toStudy, false, true);
    };

    const remainingToday = (kind: 'phrase' | 'conjugation', perDay: number) =>
        Math.max(1, perDay - answeredOn(practiceLog.entries, kind, dayKey(Date.now())).length);

    const handleRouteStep = (step: RouteStep) => {
        if (step.id === 'reviews' || step.id === 'new') return startPlanSession();
        if (step.id === 'addWords') return setView(ViewState.Frequency);
        if (step.id === 'story') return quickStory();
        if (step.id === 'phrases') {
            setQuick({ view: ViewState.Phrases, situation: step.situation, count: step.done ? PHRASES_PER_DAY : remainingToday('phrase', PHRASES_PER_DAY), key: Date.now() });
            return setView(ViewState.Phrases);
        }
        if (step.id === 'conjugation') {
            setQuick({ view: ViewState.Conjugation, count: step.done ? CONJUGATIONS_PER_DAY : remainingToday('conjugation', CONJUGATIONS_PER_DAY), key: Date.now() });
            return setView(ViewState.Conjugation);
        }
    };
    // «Заниматься»: one button walks through all of today's steps; between steps — a short «дальше» screen
    const [flow, setFlow] = useState(false);
    const [flowGate, setFlowGate] = useState(false);
    const [flowStep, setFlowStep] = useState<RouteStep['id'] | null>(null);
    useBackHandler(flowGate ? 'flow-gate' : null, () => { setFlowGate(false); setFlow(false); });
    const startFlow = () => {
        const next = flowNext(routeSteps);
        if (!next) return;
        setFlow(true);
        setFlowStep(next.id);
        handleRouteStep(next);
    };
    /** A step of the route has ended: in the flow show what's next, otherwise back to «Сегодня» */
    const stepEnded = () => {
        setQuick(null);
        setView(ViewState.Dashboard);
        if (flow) setFlowGate(true);
    };
    const flowContinue = (step: RouteStep) => { setFlowGate(false); setFlowStep(step.id); handleRouteStep(step); };
    const flowFinish = () => { setFlowGate(false); setFlow(false); };
    /** Leaving through the tabs or a single step ends the flow */
    const navigate = (v: ViewState) => { setFlow(false); setFlowGate(false); setView(v); };
    const backToRoute = stepEnded;

    /** Put cards on pause (or return them). Progress is kept; only the tag changes. */
    const handleSetPaused = async (ids: string[], paused: boolean) => {
        const idSet = new Set(ids);
        const updated = cards.filter(c => idSet.has(c.id)).map(c => withPaused(c, paused));
        const byId = new Map(updated.map(c => [c.id, c]));
        setCards(prev => prev.map(c => byId.get(c.id) || c));
        if (session && session.user.email !== 'offline@demo.com') {
            const results = await Promise.all(updated.map(c => updateFlashcardTags(c.id, c.tags || [])));
            if (results.some(r => r.error)) {
                notifyError(tr('Не все изменения сохранились. Попробуйте ещё раз.', 'Not all changes were saved. Please try again.'));
                return;
            }
        }
        notifySuccess(paused ? tr(`На паузе: ${updated.length}. Эти слова не будут попадаться в повторениях. Вернуть — «Слова» → ⏸.`, `Paused: ${updated.length}. These words won't come up in reviews. To bring back: Words → ⏸.`) : tr(`Возвращено в повторения: ${updated.length}`, `Back in reviews: ${updated.length}`));
    };

    const dueCount = planRemaining(plan.summary);

    if (loading) return (
        <>
            <NotificationCenter />
            <div className="h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-900"><LoaderIcon className="animate-spin w-8 h-8 text-emerald-600" /></div>
        </>
    );
    if (!session && !offlineMode) return (
        <>
            <NotificationCenter />
            <Auth onLoginSuccess={() => fetchData()} onOfflineMode={handleOfflineMode} />
        </>
    );

    return (
        <>
            <NotificationCenter />
            <Layout
                view={view}
                setView={navigate}
                user={user}
                dueCount={dueCount}
            >
                {creation && !creation.finished && view !== ViewState.Create && (
                    <button onClick={() => setView(ViewState.Create)} className="fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+6.5rem)] z-40 mx-auto flex max-w-md items-center gap-3 rounded-2xl border border-emerald-200 bg-white px-4 py-3 text-left shadow-xl dark:border-emerald-800 dark:bg-slate-800 md:bottom-6 md:left-auto md:right-6 md:mx-0 md:w-80">
                        <span className="h-5 w-5 flex-shrink-0 animate-spin rounded-full border-2 border-emerald-500 border-t-transparent" />
                        <span className="min-w-0 flex-1">
                            <span className="block text-sm font-bold text-slate-800 dark:text-white">{tr('Создаём карточки', 'Creating cards')} {creation.done}/{creation.total}</span>
                            <span className="block h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-700"><span className="block h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${(creation.done / Math.max(creation.total, 1)) * 100}%` }} /></span>
                        </span>
                    </button>
                )}
                {view !== ViewState.Study && view !== ViewState.Create && justCreated.length > 0 && (
                    <div className="fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+6.5rem)] z-40 mx-auto max-w-md rounded-2xl border border-emerald-200 bg-white p-4 shadow-2xl dark:border-emerald-800 dark:bg-slate-800 md:bottom-6 md:left-auto md:right-6 md:mx-0">
                        <div className="flex items-start gap-3">
                            <span className="text-2xl">✅</span>
                            <div className="min-w-0 flex-1">
                                <p className="font-bold text-slate-800 dark:text-white">{tr(`Добавлено карточек: ${justCreated.length}`, `Cards added: ${justCreated.length}`)}</p>
                                <p className="truncate text-sm text-slate-500 dark:text-slate-400">{justCreated.map(c => c.originalTerm).join(', ')}</p>
                            </div>
                            <button onClick={() => setJustCreated([])} className="p-1 text-slate-400 hover:text-slate-600" aria-label={tr('Закрыть', 'Close')}>✕</button>
                        </div>
                        <div className="mt-3 grid grid-cols-2 gap-2">
                            <button onClick={() => setJustCreated([])} className="rounded-xl bg-slate-100 py-2.5 text-sm font-bold text-slate-600 hover:bg-slate-200 dark:bg-slate-700 dark:text-slate-300">{tr('Позже', 'Later')}</button>
                            <button onClick={studyJustCreated} className="rounded-xl bg-emerald-600 py-2.5 text-sm font-bold text-white hover:bg-emerald-700">{tr('Учить сейчас', 'Study now')}</button>
                        </div>
                        <p className="mt-2 text-center text-[11px] text-slate-400">{tr('«Позже» — слова первыми войдут в новые слова плана на сегодня', '“Later” — these words come first among the plan\'s new words')}</p>
                    </div>
                )}
                {view === ViewState.Practice && (
                    <PracticeHub routeSteps={routeSteps} setView={setView} onFreePractice={() => setShowStudyConfig(true)} />
                )}
                {view === ViewState.Dashboard && flowGate && (
                    <FlowGate steps={routeSteps} lastStep={flowStep} onNext={flowContinue} onFinish={flowFinish} />
                )}
                {((view === ViewState.Dashboard && !flowGate) || view === ViewState.Words || view === ViewState.Progress) && (
                <DashboardView
                    section={view === ViewState.Words ? 'words' : view === ViewState.Progress ? 'progress' : 'today'}
                    onShowHelp={() => setShowOnboarding(true)} onLogout={handleLogout}
                    session={session} user={user} cards={cards} setCards={setCards} folders={folders} setFolders={setFolders}
                    setView={setView} onStartStudy={handleStartStudy} onShowStudyConfig={() => setShowStudyConfig(true)}
                    onOpenList={setListModalConfig} onStudySingleCard={handleStudySingleCard} theme={theme} toggleTheme={toggleTheme}
                    planSummary={plan.summary} planSettings={plan.settings} onChangePlanSettings={plan.setSettings} onStartPlan={startPlanSession}
                    routeSteps={routeSteps} onRouteStep={(step) => { setFlow(false); handleRouteStep(step); }} onStartFlow={startFlow} onStartChoice={startWith}
                    reviewRecords={reviewHistory.records} totalAnswers={reviewHistory.totalAnswers} pace={pace} practiceEntries={practiceLog.entries}
                    onShowCards={(title, list) => setListModalConfig({ title, filter: 'learned', cardIds: list.map(c => c.id) })}
                    onPracticeCards={(list) => { if (list.length) openStudy(list, true); }}
                    onStudyCards={handleStudyCards}
                    onSmartReview={handleSmartReview}
                    studySeconds={studySeconds}
                />
            )}

            {view === ViewState.Study && studyQueue.length > 0 && (
                <div className="h-full flex items-center justify-center p-4 bg-slate-100/50 dark:bg-slate-900">
                    <Suspense fallback={<ScreenFallback className="h-full flex items-center justify-center p-4" />}>
                        <StudyContainer
                            key={studySessionKey}
                            cards={studyQueue}
                            onComplete={stepEnded}
                            nextLabel={flow ? tr('Дальше по занятию', 'Continue today\'s session') : undefined}
                            onUpdateCard={(updated) => setCards(prev => prev.map(c => c.id === updated.id ? updated : c))}
                            onProgress={recordReviewProgress}
                            onReviewed={(event) => { plan.recordReview(event); reviewHistory.add(event); }}
                            getMoreCards={focusedSession ? undefined : plan.getQueue}
                            getExtraCards={smartScope ? (exclude) => smartQueue(smartScope, exclude) : focusedSession ? undefined : plan.getExtraQueue}
                            extraLabel={smartScope ? tr('Ещё порция умного повторения', 'Another smart review batch') : undefined}
                            level={plan.settings.level}
                            practice={practiceMode}
                            showCardFirst={singleCardView}
                            distractorPool={cards}
                            userId={session?.user.id}
                            onSetPaused={handleSetPaused}
                            missCounts={missCounts}
                        />
                    </Suspense>
                </div>
            )}

            {view === ViewState.Create && (
                <div className="h-full overflow-y-auto bg-slate-50 dark:bg-slate-900 p-0 md:p-8 flex items-center justify-center">
                    <div className="w-full h-full md:h-[85vh] md:max-w-4xl bg-white dark:bg-slate-800 md:rounded-2xl md:shadow-2xl md:border border-slate-200 dark:border-slate-700 overflow-hidden flex flex-col">
                        <Suspense fallback={<ScreenFallback className="h-full flex items-center justify-center p-4" />}>
                            <Creator
                                onCancel={() => setView(ViewState.Words)}
                                folders={folders}
                                onCreateFolder={(newFolder) => setFolders(prev => [...prev, newFolder])}
                                cards={cards}
                                knownKeys={frequencyProgress.knownKeys}
                            />
                        </Suspense>
                    </div>
                </div>
            )}

            {view === ViewState.Frequency && (
                <Suspense fallback={<ScreenFallback />}>
                    <FrequencyPathView
                        key={frequencyFocus?.key ?? 'path'}
                        initialFocus={frequencyFocus?.focus}
                        cards={cards}
                        userId={session?.user.id}
                        onCardsCreated={addCards}
                        ensureFolder={ensureFrequencyFolder}
                        onStudyCards={handleStudyCards}
                        onStartPlan={startPlanSession}
                    />
                </Suspense>
            )}

            {view === ViewState.Lessons && (
                <Suspense fallback={<ScreenFallback />}>
                    <LessonsView
                        cards={cards}
                        userId={session?.user.id}
                        onCardsCreated={addCards}
                        ensureFolder={ensureFolder}
                        onStudyCards={handleStudyCards}
                    />
                </Suspense>
            )}

            {view === ViewState.Conjugation && (
                <Suspense fallback={<ScreenFallback />}>
                    <ConjugationTrainer key={quick?.view === ViewState.Conjugation ? quick.key : 'free'} cards={studyableCards} practice={practiceLog}
                        quickStart={quick?.view === ViewState.Conjugation ? { count: quick.count } : null} onQuickDone={backToRoute} />
                </Suspense>
            )}

            {view === ViewState.Phrases && (
                <Suspense fallback={<ScreenFallback />}>
                    <PhrasesView key={quick?.view === ViewState.Phrases ? quick.key : 'free'} cards={cards} userId={session?.user.id} level={plan.settings.level} onCardsCreated={addCards} ensureFolder={ensureFolder}
                        practice={practiceLog} quickStart={quick?.view === ViewState.Phrases && quick.situation ? { situation: quick.situation, count: quick.count } : null} onQuickDone={backToRoute} />
                </Suspense>
            )}

            {view === ViewState.Dialogues && (
                <Suspense fallback={<ScreenFallback />}>
                    <DialoguesView
                        level={plan.settings.level}
                        onAddPhrase={async (pt, ru) => {
                            const folderId = await ensureFolder(tr('Из диалогов', 'From dialogues'));
                            const card = await buildFlashcard(pt, ru, { folderIds: [folderId], tags: ['диалог'], allowFallback: true });
                            await addCards([card]);
                        }}
                    />
                </Suspense>
            )}

            {view === ViewState.StoryList && (
                <div className="flex-1 overflow-y-auto p-4 md:p-8">
                    <div className="max-w-4xl mx-auto">
                        <div className="flex justify-between items-center mb-8">
                            <h2 className="text-3xl font-bold text-slate-800 dark:text-white serif">{tr('Истории', 'Stories')}</h2>
                            <div className="flex gap-2">
                                <button onClick={() => setView(ViewState.Practice)} className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-700 font-bold">{tr('Назад', 'Back')}</button>
                                <button onClick={() => setShowStoryConfig(true)} className="px-6 py-3 bg-amber-600 text-white rounded-xl font-bold shadow-lg">{tr('Новая', 'New')}</button>
                            </div>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                            {savedStories.map(story => (
                                <div key={story.id} className="bg-white dark:bg-slate-800 p-6 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm hover:shadow-md transition-all">
                                    {story.data && (
                                        <div className="mb-2">
                                            {story.data.series && <p className="text-[11px] font-bold uppercase tracking-widest text-amber-700 dark:text-amber-400">{story.data.series.name} {tr('· серия', '· episode')} {story.data.series.episode}</p>}
                                            <h3 className="font-serif text-xl font-bold text-slate-800 dark:text-white">{story.data.title}</h3>
                                        </div>
                                    )}
                                    <p className="font-serif text-lg text-slate-800 dark:text-slate-200 line-clamp-3 mb-4">{story.contentPt}</p>
                                    <div className="flex justify-between items-center pt-4 border-t border-slate-50 dark:border-slate-700">
                                        <span className="text-xs text-slate-400">{new Date(story.createdAt).toLocaleDateString()}</span>
                                        <button onClick={() => { setViewingStory(story); setView(ViewState.Story); }} className="px-4 py-2 bg-slate-900 dark:bg-emerald-600 text-white text-xs font-bold rounded-lg">{tr('Открыть', 'Open')}</button>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
            )}

            {view === ViewState.Story && (
                <Suspense fallback={<ScreenFallback className="h-full flex items-center justify-center p-4" />}>
                    {viewingStory && !viewingStory.data ? (
                        <StoryView
                            key={storyGenIndex}
                            initialStory={viewingStory}
                            onBack={() => { setViewingStory(null); setView(ViewState.StoryList); }}
                            onNext={() => { setViewingStory(null); setShowStoryConfig(true); }}
                        />
                    ) : (viewingStory?.data || storyRequest) ? (
                        <GradedStoryView
                            key={viewingStory ? viewingStory.id : storyRequest!.key}
                            request={viewingStory ? undefined : { words: storyRequest!.words, series: storyRequest!.series }}
                            saved={viewingStory?.data}
                            cards={studyableCards}
                            markedKnown={frequencyProgress.knownKeys}
                            level={plan.settings.level}
                            userId={session?.user.id}
                            onBack={() => { setViewingStory(null); if (flow && !viewingStory) stepEnded(); else setView(ViewState.StoryList); }}
                            onNext={() => {
                                const series = viewingStory ? !!viewingStory.data?.series : !!storyRequest?.series;
                                if (series) quickStory(); else { setViewingStory(null); setShowStoryConfig(true); }
                            }}
                            onSave={saveGradedStory}
                            onAddCard={addStoryCard}
                        />
                    ) : null}
                </Suspense>
            )}

            {/* MODALS */}
            {showPlacement && (
                <Suspense fallback={null}>
                    <PlacementTest
                        userId={session?.user.id}
                        onClose={() => setShowPlacement(false)}
                        onDone={() => { setShowPlacement(false); setFrequencyFocus({ focus: 'all', key: Date.now() }); setView(ViewState.Frequency); }}
                    />
                </Suspense>
            )}
            {showOnboarding && (
                <Suspense fallback={null}>
                    <Onboarding settings={plan.settings} hasCards={cards.length > 0} onChangeSettings={plan.setSettings} onFinish={finishOnboarding} />
                </Suspense>
            )}
            {listModalConfig && (
                <div className="absolute inset-0 z-[60] bg-black/50 backdrop-blur-sm">
                    <Suspense fallback={<ScreenFallback className="h-full flex items-center justify-center" />}>
                        <WordListModal title={listModalConfig?.title || ''} cards={listModalConfig.cardIds ? cards.filter(c => listModalConfig.cardIds!.includes(c.id)) : listModalConfig.filter === 'learned' ? cards.filter(c => c.interval > 0) : cards.filter(c => c.interval === 0)} onClose={() => setListModalConfig(null)} onCardClick={handleStudySingleCard} onSetPaused={handleSetPaused} initialTab={listModalConfig.tab} />
                    </Suspense>
                </div>
            )}

            {showStudyConfig && (
                <Suspense fallback={<ScreenFallback className="fixed inset-0 z-[60] flex items-center justify-center" />}>
                    <PracticeConfigModal
                        cards={studyableCards}
                        folders={folders}
                        onClose={() => setShowStudyConfig(false)}
                        onStart={(selected) => { setShowStudyConfig(false); openStudy(selected, true); }}
                    />
                </Suspense>
            )}

            {showStoryConfig && (
                <Suspense fallback={<ScreenFallback className="fixed inset-0 z-[60] flex items-center justify-center" />}>
                    <StoryConfigModal
                        folders={folders}
                        currentFolderId={'all'}
                        totalCards={cards.length}
                        onClose={() => setShowStoryConfig(false)}
                        onGoToCreate={() => setView(ViewState.Create)}
                        onStart={startGradedStory}
                    />
                </Suspense>
            )}
            </Layout>
        </>
    );
}
