import React, { useEffect, useMemo, useState } from 'react';
import { Flashcard, UserProfile } from '../types';
import { ChartIcon } from './Icons';
import { FrequencyEntry, loadFrequencyDictionary } from '../domain/frequencyDictionary';
import { PlanSettings } from '../domain/dailyPlan';
import { PracticeEntry, dayKey } from '../domain/practiceLog';
import { isPaused } from '../domain/paused';
import { formatMinutes, lastDays } from '../domain/studyTime';
import {
    ReviewRecord, PaceState, PACE_RESTORE, reducedNewPerDay, STAGE_LABELS, LEVEL_AT, WORD_MILESTONES, TimePeriod, allTimeTotals, milestoneForecast, studyTimeBars, STREAK_MILESTONES, Stage, WEEKLY_GOAL_DAYS, accuracyAdvice, activityByDay, currentWeek, hardWords, practiceScores, streakInfo,
    recallAccuracy, reviewForecast, speechCoverage, stageCounts, stageOf,
} from '../domain/stats';

import { lang, tr } from '../lib/i18n';
interface StatsWidgetProps {
    cards: Flashcard[];
    user: UserProfile;
    records: ReviewRecord[];
    practice: PracticeEntry[];
    markedKnown: Set<string>;
    settings: PlanSettings;
    onChangeSettings: (patch: Partial<PlanSettings>) => void;
    onShowCards: (title: string, cards: Flashcard[]) => void;
    onPracticeCards: (cards: Flashcard[]) => void;
    onAddWords: () => void;
    /** Study seconds per day (tracked + estimated for older days) */
    studySeconds: Record<string, number>;
    /** Card answers, all time (null while unknown) */
    totalAnswers?: number | null;
    /** Automatic pace guard: today's new words are cut */
    pace?: PaceState;
}

const formatDate = (d: Date) => d.toLocaleDateString(lang === 'en' ? 'en-GB' : 'ru-RU', { day: 'numeric', month: 'long', ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) });

const STAGE_COLORS: Record<Stage, string> = {
    new: 'bg-slate-300 dark:bg-slate-600',
    learning: 'bg-amber-400',
    known: 'bg-emerald-400',
    solid: 'bg-emerald-700 dark:bg-emerald-500',
};
const WEEKDAYS = [tr('Вс', 'Su'), tr('Пн', 'Mo'), tr('Вт', 'Tu'), tr('Ср', 'We'), tr('Чт', 'Th'), tr('Пт', 'Fr'), tr('Сб', 'Sa')];
const pct = (x: number) => `${Math.round(x * 100)}%`;
const daysWord = (n: number) => lang === 'en' ? (n === 1 ? 'day' : 'days') : (n % 10 === 1 && n % 100 !== 11 ? tr('день', 'day') : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? tr('дня', 'days') : tr('дней', 'days'));

/** "?" next to a title: tap to show what the number means and how it's counted. */
const InfoToggle: React.FC<{ open: boolean; onClick: () => void; label: string }> = ({ open, onClick, label }) => (
    <button
        onClick={onClick}
        aria-expanded={open}
        aria-label={tr(`Что это: ${label}`, `What is this: ${label}`)}
        className={`inline-flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full border text-[11px] font-bold transition-colors ${open ? 'border-emerald-500 bg-emerald-500 text-white' : 'border-slate-300 text-slate-400 hover:border-slate-400 hover:text-slate-600 dark:border-slate-600'}`}
    >
        ?
    </button>
);

const InfoText: React.FC<{ children: React.ReactNode }> = ({ children }) => (
    <div className="mb-3 space-y-1.5 rounded-xl bg-slate-50 px-3 py-2.5 text-sm leading-snug text-slate-600 animate-in fade-in duration-200 dark:bg-slate-700/50 dark:text-slate-300">
        {children}
    </div>
);

const Section: React.FC<{ title: string; children: React.ReactNode; aside?: React.ReactNode; info?: React.ReactNode }> = ({ title, children, aside, info }) => {
    const [showInfo, setShowInfo] = useState(false);
    return (
        <section className="border-t border-slate-100 pt-4 dark:border-slate-700">
            <div className="mb-2 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">{title}</h4>
                    {info && <InfoToggle open={showInfo} onClick={() => setShowInfo(v => !v)} label={title} />}
                </div>
                {aside}
            </div>
            {info && showInfo && <InfoText>{info}</InfoText>}
            {children}
        </section>
    );
};

const StatsWidget: React.FC<StatsWidgetProps> = ({
    cards: allCards, user, records, practice, markedKnown, settings, onChangeSettings, onShowCards, onPracticeCards, onAddWords, studySeconds, totalAnswers = null, pace,
}) => {
    const [open, setOpen] = useState(() => {
        // Now that statistics have their own tab, open unless the user collapsed it
        try { return localStorage.getItem('luso_stats_open') !== '0'; } catch { return true; }
    });
    const toggleOpen = () => setOpen(v => {
        try { localStorage.setItem('luso_stats_open', v ? '0' : '1'); } catch { /* ignore */ }
        return !v;
    });
    const [dictionary, setDictionary] = useState<FrequencyEntry[] | null>(null);
    const [coverageInfo, setCoverageInfo] = useState(false);
    useEffect(() => { loadFrequencyDictionary().then(setDictionary).catch(() => setDictionary([])); }, []);

    const cards = useMemo(() => allCards.filter(c => !isPaused(c)), [allCards]);
    const coverage = useMemo(() => (dictionary ? speechCoverage(dictionary, cards, markedKnown) : null), [dictionary, cards, markedKnown]);
    const activity = useMemo(() => activityByDay(records, practice, user.learningHistory), [records, practice, user.learningHistory]);
    const streakData = useMemo(() => streakInfo(activity), [activity]);
    const streak = streakData.current;
    const studied = cards.filter(c => c.interval > 0).length;
    const week = lastDays(studySeconds, 7);
    const [period, setPeriod] = useState<TimePeriod>(() => {
        try { const v = Number(localStorage.getItem('luso_time_period')); return v === 30 || v === 120 ? v : 7; } catch { return 7; }
    });
    const choosePeriod = (p: TimePeriod) => { setPeriod(p); try { localStorage.setItem('luso_time_period', String(p)); } catch { /* unavailable */ } };
    const todayMinutes = week[week.length - 1].minutes;

    // ---------- Collapsed ----------
    if (!open) {
        return (
            <div className="flex items-center gap-2 rounded-2xl border border-slate-100 bg-white px-4 py-3 shadow-sm dark:border-slate-700 dark:bg-slate-800">
                <button onClick={toggleOpen} className="flex min-w-0 flex-1 items-center gap-2 text-left">
                    <ChartIcon className="h-5 w-5 flex-shrink-0 text-emerald-600 dark:text-emerald-400" />
                    <span className="font-bold text-slate-800 dark:text-white">{tr('Статистика', 'Statistics')}</span>
                    <span className="truncate text-xs text-slate-500 dark:text-slate-400">
                        {coverage ? tr(`${pct(coverage.known)} речи`, `${pct(coverage.known)} of speech`) : ''}{streak > 0 ? ` · 🔥 ${streak}` : ''}{todayMinutes > 0 ? ` · ⏱ ${formatMinutes(todayMinutes)}` : ''}
                    </span>
                </button>
                <button
                    onClick={() => onShowCards(tr('Изученные слова', 'Words studied'), cards.filter(c => c.interval > 0))}
                    className="flex-shrink-0 rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-900/30 dark:text-emerald-300"
                >
                    {tr('Слова ·', 'Words ·')} {studied}
                </button>
                <button onClick={toggleOpen} aria-label={tr('Развернуть статистику', 'Expand statistics')} className="flex-shrink-0 px-1 text-slate-400 hover:text-slate-600">▾</button>
            </div>
        );
    }

    // ---------- Expanded ----------
    const stages = stageCounts(cards);
    const totalCards = cards.length || 1;
    const accuracy = recallAccuracy(records);
    const advice = accuracyAdvice(accuracy, settings.newPerDay);
    const hard = hardWords(records, cards);
    const forecast = reviewForecast(cards);
    const forecastMax = Math.max(1, ...forecast.map(f => f.count));
    const scores = practiceScores(practice);


    return (
        <div className="space-y-4 rounded-2xl border border-slate-100 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-800">
            <button onClick={toggleOpen} className="flex items-center gap-2 text-left">
                <ChartIcon className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
                <h3 className="font-bold text-slate-800 dark:text-white">{tr('Статистика', 'Statistics')}</h3>
                <span className="text-slate-400">▴</span>
            </button>

            {/* 1. Coverage */}
            {coverage && (
                <div>
                    <div className="flex items-center gap-2">
                        <p className="text-4xl font-bold text-emerald-600 dark:text-emerald-400">{pct(coverage.known)}</p>
                        <InfoToggle open={coverageInfo} onClick={() => setCoverageInfo(v => !v)} label={tr('доля речи', 'share of speech')} />
                    </div>
                    <p className="text-sm text-slate-600 dark:text-slate-300">{tr('обычной речи — слова, которые вы уже знаете', 'of everyday speech — words you already know')}</p>
                    {coverageInfo && (
                        <div className="mt-2"><InfoText>
                            <p>{tr('Какая часть слов в обычном разговоре — ваши. Посчитано по частотному словарю живой речи: «de», «que», «não» встречаются тысячи раз, «rinoceronte» — почти никогда, поэтому частые слова весят намного больше.', 'How much of everyday conversation is made of your words. Counted from a frequency list of real speech: “de”, “que”, “não” come up thousands of times, “rinoceronte” almost never — so frequent words weigh much more.')}</p>
                            <p><b>{tr('Зелёная часть', 'The green part')}</b> {tr('— слова, которые вы знаете: интервал повторения от недели или отмечены «Знаю» в «С нуля».', '— words you know: review interval of a week or more, or marked “Known” in “From zero”.')} <b>{tr('Жёлтая', 'Yellow')}</b> {tr('— слова, которые ещё учите.', '— words you\'re still learning.')}</p>
                            <p>{tr('Для ориентира: 100 самых частых слов дают около 60% речи, 500 — около 78%, весь словарь «С нуля» (~1650 слов) — около 86%. Поэтому быстрее всего процент растёт от первых слов, и «С нуля» идёт по частоте. Для свободного понимания нужно знать 95% слов и больше — остальное добирается из своих тем и видео.', 'For reference: the 100 most frequent words cover about 60% of speech, 500 — about 78%, the whole “From zero” list (~1,650 words) — about 86%. That\'s why the percentage grows fastest with the first words, and “From zero” goes by frequency. Comfortable understanding needs 95% or more — the rest comes from your own topics and videos.')}</p>
                        </InfoText></div>
                    )}
                    <div className="relative mt-2 h-2.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-700">
                        <div className="absolute inset-y-0 left-0 rounded-full bg-amber-300/70" style={{ width: pct(coverage.withLearning) }} />
                        <div className="absolute inset-y-0 left-0 rounded-full bg-emerald-500" style={{ width: pct(coverage.known) }} />
                    </div>
                    <p className="mt-1 text-xs text-slate-400">
                        {coverage.withLearning > coverage.known + 0.005 && <>+{pct(coverage.withLearning - coverage.known)} {tr('в процессе изучения.', 'being learned.')} </>}
                        {coverage.nextMilestone !== null && <>{tr('До', 'To')} {pct(coverage.nextMilestone)} {tr('— ещё', '— another')} {coverage.wordsToMilestone} {tr('частых слов.', 'frequent words.')} </>}
                    </p>
                    {coverage.nextMilestone !== null && (
                        <button onClick={onAddWords} className="mt-1 text-xs font-bold text-emerald-700 hover:underline dark:text-emerald-400">{tr('Добавить следующие слова →', 'Add the next words →')}</button>
                    )}
                </div>
            )}

            {/* 1b. Next milestone */}
            {(() => {
                const f = milestoneForecast(studied, records);
                if (!f) return null;
                const progress = Math.min(1, f.studied / f.next);
                const prev = [0, ...WORD_MILESTONES].filter(m => m <= f.studied).pop() || 0;
                const within = Math.min(1, Math.max(0, (f.studied - prev) / (f.next - prev)));
                const planEta = settings.newPerDay > 0 ? new Date(Date.now() + Math.ceil(f.left / settings.newPerDay) * 86_400_000) : null;
                const pace = f.perDay !== null ? Math.round(f.perDay * 10) / 10 : null;
                return (
                    <Section title={tr('Следующий рубеж', 'Next milestone')} info={<>
                        <p>{tr('Рубеж — число изученных слов (тех, что уже вошли в повторения). Каждый уровень — примерно: A1 ≈ 500 слов, A2 ≈ 1000, B1 ≈ 2000, B2 ≈ 4000. Это ориентир, а не экзамен: уровень — это ещё грамматика, слух и речь.', 'A milestone is the number of words studied (already in your reviews). Levels, roughly: A1 ≈ 500 words, A2 ≈ 1000, B1 ≈ 2000, B2 ≈ 4000. It\'s a guide, not an exam: a level is also grammar, listening and speaking.')}</p>
                        <p>{tr(`Прогноз — по вашему темпу: сколько новых слов вы начинали учить в среднем за день за последние ${f.window} дней (включая дни без занятий).`, `The forecast follows your pace: how many new words a day you started on average over the last ${f.window} days (including days off).`)}</p>
                    </>}>
                        <div className="flex items-baseline justify-between gap-2">
                            <p className="text-slate-800 dark:text-white"><b className="text-2xl">{f.next}</b> <span className="text-sm">{tr('слов', 'words')}{LEVEL_AT[f.next] ? tr(` · ≈ уровень ${LEVEL_AT[f.next]}`, ` · ≈ level ${LEVEL_AT[f.next]}`) : ''}</span></p>
                            <p className="text-sm text-slate-500 dark:text-slate-400">{tr(`ещё ${f.left}`, `${f.left} to go`)}</p>
                        </div>
                        <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-700" role="progressbar" aria-valuenow={f.studied} aria-valuemin={prev} aria-valuemax={f.next}>
                            <div className="h-full rounded-full bg-emerald-500" style={{ width: `${Math.max(2, within * 100)}%` }} />
                        </div>
                        <p className="mt-1 text-xs text-slate-400">{tr(`${f.studied} из ${f.next}`, `${f.studied} of ${f.next}`)}{progress < 1 && prev > 0 ? tr(` · рубеж ${prev} пройден ✓`, ` · ${prev} passed ✓`) : ''}</p>
                        <div className="mt-3 rounded-xl bg-emerald-50 px-3 py-2.5 text-sm text-emerald-900 dark:bg-emerald-900/20 dark:text-emerald-100">
                            {f.eta ? <>
                                <p>🎯 {tr('При вашем темпе', 'At your pace')} <span className="text-emerald-700 dark:text-emerald-300">({tr(`≈ ${pace} новых слов в день`, `≈ ${pace} new words a day`)})</span> — <b>{formatDate(f.eta)}</b></p>
                                {f.level && <p className="mt-1">{tr(`До ${f.level.words} слов (≈ ${f.level.name})`, `To ${f.level.words} words (≈ ${f.level.name})`)} — <b>{f.level.eta ? formatDate(f.level.eta) : '—'}</b></p>}
                            </> : <p>{tr('Пока мало данных для прогноза — начните учить новые слова, и здесь появится дата.', 'Not enough data for a forecast yet — start learning new words and a date will show up here.')}</p>}
                            {planEta && f.eta && Math.abs(planEta.getTime() - f.eta.getTime()) > 3 * 86_400_000 && (
                                <p className="mt-1 text-xs text-emerald-700 dark:text-emerald-300">{tr(`Если проходить весь план (${settings.newPerDay} новых в день) — ${formatDate(planEta)}.`, `Following the full plan (${settings.newPerDay} new a day) — ${formatDate(planEta)}.`)}</p>
                            )}
                        </div>
                    </Section>
                );
            })()}

            {/* 2. Stages */}
            <Section title={tr('Ваши слова', 'Your words')} info={<>
                <p>{tr('Все карточки (кроме слов на паузе) по тому, насколько прочно слово уже сидит в памяти. Стадия зависит от интервала — через сколько дней слово покажется снова.', 'All cards (except paused words) by how firmly the word is already in your memory. The stage depends on the interval — how many days until the word shows up again.')}</p>
                <p><b>{tr('Новые', 'New')}</b> {tr('— ещё не изучали.', '— not studied yet.')} <b>{tr('Учу', 'Learning')}</b> {tr('— интервал меньше недели, слово легко забыть.', '— interval under a week, the word is easy to forget.')} <b>{tr('Знаю', 'Known')}</b> {tr('— 1–3 недели.', '— 1–3 weeks.')} <b>{tr('Закреплено', 'Mastered')}</b> {tr('— больше 3 недель: такое слово, скорее всего, останется надолго.', '— over 3 weeks: such a word will most likely stay for a long time.')}</p>
                <p>{tr('Нажмите на стадию, чтобы увидеть её слова. Если ошибиться в повторении, слово вернётся в «Учу» — это нормально.', 'Tap a stage to see its words. If you get a review wrong, the word goes back to “Learning” — that\'s normal.')}</p>
            </>}>
                <div className="flex h-3 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-700">
                    {(Object.keys(STAGE_LABELS) as Stage[]).map(s => stages[s] > 0 && (
                        <div key={s} className={STAGE_COLORS[s]} style={{ width: `${(stages[s] / totalCards) * 100}%` }} />
                    ))}
                </div>
                <div className="mt-2 grid grid-cols-2 gap-1">
                    {(Object.keys(STAGE_LABELS) as Stage[]).map(s => (
                        <button key={s} onClick={() => onShowCards(STAGE_LABELS[s].label, cards.filter(c => stageOf(c) === s))} disabled={!stages[s]}
                            className="flex items-center gap-2 rounded-lg px-2 py-1 text-left text-sm hover:bg-slate-50 disabled:opacity-50 dark:hover:bg-slate-700/50" title={STAGE_LABELS[s].hint}>
                            <span className={`h-2.5 w-2.5 flex-shrink-0 rounded-full ${STAGE_COLORS[s]}`} />
                            <span className="text-slate-600 dark:text-slate-300">{STAGE_LABELS[s].label}</span>
                            <span className="ml-auto font-bold text-slate-800 dark:text-white">{stages[s]}</span>
                        </button>
                    ))}
                </div>
            </Section>

            {/* 3. Regularity — this week, streak, record, milestones */}
            {(() => {
                const weekDays = currentWeek(activity, streakData.frozen);
                const weekDone = weekDays.filter(d => d.active).length;
                const goalMet = weekDone >= WEEKLY_GOAL_DAYS;
                const next = streakData.nextMilestone;
                const prev = [...STREAK_MILESTONES].reverse().find(m => m <= streak) ?? 0;
                const progress = next ? (streak - prev) / (next - prev) : 1;
                return (
                    <Section title={tr('Регулярность', 'Consistency')} info={<>
                        <p><b>{tr('Серия', 'Streak')}</b> {tr('— сколько дней подряд вы занимались (хотя бы один ответ, фраза или реплика в диалоге). Сегодняшний день засчитается после первого занятия, до конца дня серия не сгорит.', '— how many days in a row you\'ve practised (at least one answer, phrase or dialogue line). Today counts after your first activity; the streak won\'t break before the day ends.')}</p>
                        <p><b>{tr('❄️ Заморозка:', '❄️ Freeze:')}</b> {tr('один пропущенный день в неделю не обнуляет серию — жизнь бывает. Два дня подряд без занятий серию сбрасывают.', 'one missed day a week doesn\'t reset your streak — life happens. Two days in a row without practice reset it.')}</p>
                        <p><b>{tr('Недельная цель', 'Weekly goal')}</b> — {WEEKLY_GOAL_DAYS} {tr('дней из 7. Награды открываются на сериях', 'days out of 7. Rewards unlock at streaks of')} {STREAK_MILESTONES.slice(0, 6).join(', ')}{tr('… дней. Для памяти 10 минут каждый день полезнее, чем час раз в неделю.', '… days. For memory, 10 minutes every day beats an hour once a week.')}</p>
                    </>}>
                        <div className="flex items-center gap-3">
                            <div className={`flex h-14 w-14 flex-shrink-0 items-center justify-center rounded-2xl text-3xl ${streak > 0 ? 'bg-orange-50 dark:bg-orange-900/20' : 'bg-slate-100 grayscale dark:bg-slate-700'}`}>🔥</div>
                            <div className="min-w-0 flex-1">
                                <p className="text-slate-800 dark:text-white">
                                    {streak > 0 ? <><b className="text-2xl">{streak}</b> <span className="text-sm">{daysWord(streak)} {tr('подряд', 'in a row')}</span></> : <span className="text-sm">{tr('Начните серию сегодня', 'Start a streak today')}</span>}
                                </p>
                                <p className="text-xs text-slate-500 dark:text-slate-400">
                                    {tr('Рекорд:', 'Record:')} {streakData.best} {daysWord(streakData.best)}{streakData.freezeReady ? tr(' · ❄️ заморозка готова', ' · ❄️ freeze ready') : tr(' · ❄️ заморозка использована', ' · ❄️ freeze used')}
                                </p>
                            </div>
                        </div>

                        {/* This week */}
                        <div className="mt-3 flex justify-between">
                            {weekDays.map((d, i) => (
                                <div key={i} className="flex flex-col items-center gap-1">
                                    <span className={`flex h-9 w-9 items-center justify-center rounded-full text-sm font-bold ${
                                        d.active ? 'bg-emerald-500 text-white'
                                        : d.frozen ? 'bg-sky-100 text-sky-600 dark:bg-sky-900/40 dark:text-sky-300'
                                        : d.today ? 'border-2 border-dashed border-emerald-400 text-emerald-600 dark:text-emerald-400'
                                        : d.future ? 'border border-slate-200 text-slate-300 dark:border-slate-700 dark:text-slate-600'
                                        : 'bg-slate-100 text-slate-400 dark:bg-slate-700'}`}>
                                        {d.active ? '✓' : d.frozen ? '❄' : d.today ? '?' : ''}
                                    </span>
                                    <span className={`text-[10px] ${d.today ? 'font-bold text-slate-700 dark:text-slate-200' : 'text-slate-400'}`}>{[tr('Пн', 'Mo'), tr('Вт', 'Tu'), tr('Ср', 'We'), tr('Чт', 'Th'), tr('Пт', 'Fr'), tr('Сб', 'Sa'), tr('Вс', 'Su')][i]}</span>
                                </div>
                            ))}
                        </div>
                        <p className={`mt-2 text-xs ${goalMet ? 'font-bold text-emerald-600 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'}`}>
                            {goalMet ? tr(`🎯 Недельная цель выполнена: ${weekDone} из 7 дней!`, `🎯 Weekly goal reached: ${weekDone} of 7 days!`) : tr(`Недельная цель: ${weekDone} из ${WEEKLY_GOAL_DAYS} дней`, `Weekly goal: ${weekDone} of ${WEEKLY_GOAL_DAYS} days`)}
                        </p>

                        {/* Milestones */}
                        <div className="mt-3 rounded-xl bg-slate-50 p-3 dark:bg-slate-700/40">
                            <div className="mb-1.5 flex items-center justify-between text-xs">
                                <span className="font-bold text-slate-600 dark:text-slate-300">{next ? tr(`До награды «${next} дней»`, `Next reward: “${next} days”`) : tr('Все награды получены!', 'All rewards earned!')}</span>
                                {next && <span className="text-slate-400">{lang === 'en' ? `${next - streak} ${daysWord(next - streak)} to go` : `ещё ${next - streak} ${daysWord(next - streak)}`}</span>}
                            </div>
                            <div className="h-2 overflow-hidden rounded-full bg-white dark:bg-slate-800">
                                <div className="h-full rounded-full bg-gradient-to-r from-orange-400 to-amber-400 transition-all" style={{ width: `${Math.round(progress * 100)}%` }} />
                            </div>
                            <div className="mt-2 flex flex-wrap gap-1">
                                {STREAK_MILESTONES.slice(0, 6).map(m => {
                                    const got = streakData.reached.includes(m);
                                    return (
                                        <span key={m} title={got ? tr(`Получено: серия ${m} дней`, `Earned: ${m}-day streak`) : tr(`Серия ${m} дней`, `${m}-day streak`)}
                                            className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${got ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200' : 'bg-white text-slate-300 dark:bg-slate-800 dark:text-slate-600'}`}>
                                            {got ? '🏅' : '🔒'} {m}
                                        </span>
                                    );
                                })}
                            </div>
                        </div>
                    </Section>
                );
            })()}

            {/* 3b. Study time */}
            {(() => {
                const bars = studyTimeBars(studySeconds, period);
                const total = bars.reduce((m, d) => m + d.minutes, 0);
                const spanDays = period === 120 ? bars.length * 7 : period;
                const avg = Math.round(total / spanDays);
                const daysIn = lastDays(studySeconds, spanDays);
                const activeDays = daysIn.filter(d => d.minutes > 0).length;
                const avgActive = activeDays ? Math.round(total / activeDays) : 0;
                const barAvg = period === 120 ? Math.round(total / bars.length) : avg;
                const max = Math.max(1, ...bars.map(d => d.minutes));
                const periodName = period === 7 ? tr('за 7 дней', 'last 7 days') : period === 30 ? tr('за 30 дней', 'last 30 days') : tr('за 17 недель', 'last 17 weeks');
                return (
                    <Section title={tr('Время занятий', 'Study time')} aside={
                        <div role="group" aria-label={tr('Период', 'Period')} className="flex rounded-full bg-slate-100 p-0.5 dark:bg-slate-700">
                            {([7, 30, 120] as TimePeriod[]).map(p => (
                                <button key={p} onClick={() => choosePeriod(p)} aria-pressed={period === p}
                                    className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${period === p ? 'bg-white text-slate-800 shadow-sm dark:bg-slate-600 dark:text-white' : 'text-slate-500 dark:text-slate-400'}`}>
                                    {p === 7 ? tr('7 д', '7 d') : p === 30 ? tr('30 д', '30 d') : tr('120 д', '120 d')}
                                </button>
                            ))}
                        </div>
                    } info={<>
                        <p>{tr('Сколько минут вы занимались: карточки, фразы, глаголы, диалоги, истории, «С нуля» и видеоуроки. Время идёт, только пока открыт учебный экран и вы что-то делаете — если минуту ничего не нажимать, таймер останавливается. Телефон и компьютер суммируются.', 'How many minutes you studied: cards, phrases, verbs, dialogues, stories, “From zero” and video lessons. Time only counts while a study screen is open and you\'re doing something — if you don\'t touch anything for a minute, the timer stops. Phone and computer add up.')}</p>
                        <p>{tr('7 и 30 дней — столбик на каждый день, 120 дней — на каждую неделю.', '7 and 30 days — a bar for each day; 120 days — a bar for each week.')}</p>
                        <p>{tr('Для дней до появления таймера время оценено по вашим ответам (паузы длиннее 2 минут не считаются).', 'For days before the timer existed, time is estimated from your answers (gaps longer than 2 minutes don\'t count).')}</p>
                        <p><b>{tr('В среднем', 'On average')}</b> {tr('— за все дни периода, включая пропущенные;', '— over all days of the period, including skipped ones;')} <b>{tr('в дни занятий', 'on study days')}</b> {tr('— только по дням, когда вы занимались. Для языка лучше 15 минут каждый день, чем час раз в неделю.', '— only on days you studied. For a language, 15 minutes every day is better than an hour once a week.')}</p>
                    </>}>
                        <div className="mb-2 grid grid-cols-3 gap-2 text-center">
                            <div className="rounded-xl bg-slate-50 py-2 dark:bg-slate-700/40"><p className="text-lg font-bold text-slate-800 dark:text-white">{formatMinutes(todayMinutes)}</p><p className="text-[10px] uppercase text-slate-400">{tr('сегодня', 'today')}</p></div>
                            <div className="rounded-xl bg-slate-50 py-2 dark:bg-slate-700/40"><p className="text-lg font-bold text-slate-800 dark:text-white">{formatMinutes(avg)}</p><p className="text-[10px] uppercase text-slate-400">{tr('в среднем/день', 'avg/day')}</p></div>
                            <div className="rounded-xl bg-slate-50 py-2 dark:bg-slate-700/40"><p className="text-lg font-bold text-slate-800 dark:text-white">{formatMinutes(total)}</p><p className="text-[10px] uppercase text-slate-400">{periodName}</p></div>
                        </div>
                        <div className={`relative flex h-24 items-end ${period === 30 ? 'gap-0.5' : 'gap-1.5'}`}>
                            {barAvg > 0 && (
                                <div className="pointer-events-none absolute inset-x-0 border-t border-dashed border-emerald-400/70" style={{ bottom: `${(period === 7 ? 16 : 0) + (barAvg / max) * 56}px` }}>
                                    <span className="absolute -top-2 left-0 rounded bg-white px-1 text-[10px] font-bold leading-none text-emerald-600 dark:bg-slate-800 dark:text-emerald-400">{tr('ср.', 'avg')} {period === 120 ? `${formatMinutes(barAvg)}${tr('/нед', '/wk')}` : barAvg}</span>
                                </div>
                            )}
                            {bars.map((d, i) => (
                                <div key={i} className="flex min-w-0 flex-1 flex-col items-center gap-1" title={`${d.label}: ${formatMinutes(d.minutes)}`}>
                                    {period === 7 && <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400">{d.minutes || ''}</span>}
                                    <div className={`w-full rounded-t ${d.today ? 'bg-emerald-500' : 'bg-emerald-300 dark:bg-emerald-700'}`} style={{ height: `${d.minutes ? Math.max(3, (d.minutes / max) * 56) : 0}px` }} />
                                    {period === 7 && <span className="text-[10px] text-slate-400">{d.today ? tr('Сег', 'Today') : WEEKDAYS[d.start.getDay()]}</span>}
                                </div>
                            ))}
                        </div>
                        {period !== 7 && (
                            <div className="mt-1 flex justify-between text-[10px] text-slate-400">
                                <span>{bars[0].label}</span>
                                <span>{bars[Math.floor(bars.length / 2)].label}</span>
                                <span>{period === 120 ? tr('эта неделя', 'this week') : tr('сегодня', 'today')}</span>
                            </div>
                        )}
                        {activeDays > 0 && activeDays < spanDays && <p className="mt-1 text-xs text-slate-400">{tr(`Занимались ${activeDays} ${daysWord(activeDays)} из ${spanDays}; в эти дни — в среднем`, `Studied on ${activeDays} of ${spanDays} days; on those days — average`)} {formatMinutes(avgActive)}.</p>}
                    </Section>
                );
            })()}

            {/* 3c. All time */}
            {(() => {
                const t = allTimeTotals(activity, studySeconds);
                if (!t.since) return null;
                const tile = (value: React.ReactNode, label: string) => (
                    <div className="rounded-xl bg-slate-50 py-2 dark:bg-slate-700/40"><p className="text-lg font-bold text-slate-800 dark:text-white">{value}</p><p className="text-[10px] uppercase text-slate-400">{label}</p></div>
                );
                return (
                    <Section title={tr('За всё время', 'All time')} aside={<span className="text-xs text-slate-400">{tr('с', 'since')} {formatDate(t.since)}</span>} info={<>
                        <p><b>{tr('Дней занятий', 'Study days')}</b> {tr('— дни, когда был хотя бы один ответ, фраза или реплика в диалоге.', '— days with at least one answer, phrase or dialogue line.')}</p>
                        <p><b>{tr('Время', 'Time')}</b> {tr('— сумма по таймеру; для давних дней — оценка по ответам.', '— the timer\'s total; for older days, an estimate from your answers.')}</p>
                        <p><b>{tr('Ответов', 'Answers')}</b> {tr('— сколько раз вы отвечали на карточки, включая повторные показы после ошибки.', '— how many times you answered cards, including repeats after a mistake.')}</p>
                    </>}>
                        <div className="grid grid-cols-3 gap-2 text-center">
                            {tile(t.studyDays, tr(`${daysWord(t.studyDays)} занятий`, 'study days'))}
                            {tile(formatMinutes(t.minutes), tr('всего', 'in total'))}
                            {tile(totalAnswers ?? '…', tr('ответов', 'answers'))}
                        </div>
                    </Section>
                );
            })()}

            {/* 4. Accuracy */}
            <Section title={tr('Точность вспоминания', 'Recall accuracy')} info={<>
                <p>{tr('Какую долю уже знакомых слов вы вспомнили с первой попытки за последние 2 недели («Вспомнил», «С трудом» или «Легко», а не «Не вспомнил»). Новые слова и повторные показы после ошибки не считаются.', 'The share of familiar words you recalled on the first try over the last 2 weeks (“Remembered”, “Hard” or “Easy”, not “Forgot”). New words and repeats after a mistake don\'t count.')}</p>
                <p><b>{tr('Норма — 85–90%.', 'Healthy range: 85–90%.')}</b> {tr('Ниже 80% — новых слов слишком много, повторения не успевают закрепиться: лучше снизить темп. Выше 95% — слова даются легко, можно брать больше новых.', 'Below 80% — too many new words, reviews don\'t have time to stick: better slow down. Above 95% — words come easily, you can take on more new ones.')}</p>
                <p>{tr('Оценивайте себя честно: от оценки зависит, когда слово вернётся, и точность тоже.', 'Rate yourself honestly: the rating decides when a word comes back — and the accuracy too.')}</p>
            </>} aside={<span className="text-xs text-slate-400">{tr('за 2 недели', 'over 2 weeks')}</span>}>
                {accuracy.total < 20 ? (
                    <p className="text-sm text-slate-500 dark:text-slate-400">{tr('Нужно хотя бы 20 повторений, чтобы оценить. Пока:', 'At least 20 reviews are needed to estimate. So far:')} {accuracy.total}.</p>
                ) : (
                    <>
                        <p className="text-sm text-slate-700 dark:text-slate-200">
                            {tr('С первого раза:', 'First try:')} <b className={accuracy.share < 0.8 ? 'text-rose-600' : accuracy.share > 0.95 ? 'text-sky-600' : 'text-emerald-600'}>{pct(accuracy.share)}</b>
                            <span className="text-slate-400"> {tr('· норма 85–90% ·', '· healthy 85–90% ·')} {accuracy.total} {tr('повторений', 'reviews')}</span>
                        </p>
                        {pace?.reduced ? (
                            <div className="mt-2 rounded-xl bg-sky-50 px-3 py-2 text-sm text-sky-800 dark:bg-sky-900/20 dark:text-sky-200">
                                {reducedNewPerDay(settings.newPerDay) < settings.newPerDay
                                    ? tr(`📉 Слова забываются чаще нормы — приложение само снизило новые слова: ${reducedNewPerDay(settings.newPerDay)} в день вместо ${settings.newPerDay}. Темп вернётся сам, когда с первого раза будет вспоминаться от ${Math.round(PACE_RESTORE * 100)}%. Главное сейчас — повторять каждый день.`, `📉 Words are slipping more often than normal — the app has cut new words to ${reducedNewPerDay(settings.newPerDay)} a day instead of ${settings.newPerDay}. The pace comes back on its own once first-try recall reaches ${Math.round(PACE_RESTORE * 100)}%. What matters now is reviewing every day.`)
                                    : tr('📉 Слова забываются чаще нормы. Новых слов и так немного — главное сейчас повторять каждый день и честно отмечать «Не вспомнил».', '📉 Words are slipping more often than normal. You already take few new words — what matters now is reviewing every day and honestly marking “Forgot”.')}
                            </div>
                        ) : advice && (
                            <div className={`mt-2 rounded-xl px-3 py-2 text-sm ${advice.tone === 'low' ? 'bg-rose-50 text-rose-800 dark:bg-rose-900/20 dark:text-rose-200' : advice.tone === 'high' ? 'bg-sky-50 text-sky-800 dark:bg-sky-900/20 dark:text-sky-200' : 'bg-emerald-50 text-emerald-800 dark:bg-emerald-900/20 dark:text-emerald-200'}`}>
                                {advice.tone === 'low' ? tr('Слова забываются чаще нормы. Если так останется, с завтрашнего дня приложение само на время снизит число новых слов.', 'Words are slipping more often than normal. If it stays this way, from tomorrow the app will cut new words for a while on its own.') : advice.text}
                                {advice.tone !== 'low' && advice.suggestNewPerDay !== undefined && advice.suggestNewPerDay !== settings.newPerDay && (
                                    <button onClick={() => onChangeSettings({ newPerDay: advice.suggestNewPerDay })} className="mt-1 block font-bold underline">
                                        {tr('Сделать', 'Set')} {advice.suggestNewPerDay} {tr('новых в день (сейчас', 'new per day (now')} {settings.newPerDay})
                                    </button>
                                )}
                            </div>
                        )}
                    </>
                )}
            </Section>

            {/* 5. Forecast */}
            <Section title={tr('Повторения на неделю', 'Reviews this week')} info={<>
                <p>{tr('Сколько уже изученных слов придёт на повторение в каждый из ближайших 7 дней. «Сег» включает всё, что накопилось раньше. Новые слова сюда не входят — они добавляются по дневному лимиту.', 'How many studied words come up for review on each of the next 7 days. “Today” includes everything that\'s piled up before. New words aren\'t included — they\'re added by the daily limit.')}</p>
                <p><b>{tr('Красный столбик', 'A red bar')}</b> {tr('— день, когда повторений больше вашего лимита. Лишнее перенесётся на следующие дни, а новые слова при большом завале встанут на паузу. Если таких дней много — уменьшите число новых слов или поднимите лимит повторений (⚙️ в «Занятии на сегодня»).', '— a day with more reviews than your limit. The extra moves to the following days, and with a big backlog new words get paused. If there are many such days, reduce new words or raise the review limit (⚙️ in “Today\'s session”).')}</p>
            </>} aside={<span className="text-xs text-slate-400">{tr('лимит', 'limit')} {settings.reviewsPerDay}{tr('/день', '/day')}</span>}>
                <div className="flex h-20 items-end gap-1.5">
                    {forecast.map((f, i) => (
                        <div key={i} className="flex flex-1 flex-col items-center gap-1">
                            <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400">{f.count || ''}</span>
                            <div className={`w-full rounded-t ${f.count > settings.reviewsPerDay ? 'bg-rose-400' : 'bg-indigo-400'}`} style={{ height: `${Math.max(f.count ? 4 : 0, (f.count / forecastMax) * 48)}px` }} />
                            <span className="text-[10px] text-slate-400">{i === 0 ? tr('Сег', 'Today') : WEEKDAYS[f.date.getDay()]}</span>
                        </div>
                    ))}
                </div>
                {forecast.some(f => f.count > settings.reviewsPerDay) && (
                    <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">{tr('Красные дни — больше дневного лимита: лишнее перенесётся, новые слова могут встать на паузу.', 'Red days are over the daily limit: the extra moves on, and new words may get paused.')}</p>
                )}
            </Section>

            {/* 6. Hard words */}
            <Section title={tr('Трудные слова', 'Hard words')} info={<>
                <p>{tr('Слова, которые вы чаще всего забывали за последние 2 месяца (нажимали «Не вспомнил» хотя бы дважды).', 'Words you forgot most often over the last 2 months (pressed “Forgot” at least twice).')}</p>
                <p><b>{tr('«Потренировать»', '“Practise”')}</b> {tr('— прогнать их сейчас вне плана: расписание повторений не меняется. Если слово упорно не запоминается, помогает свой пример: добавьте его через «Создать» вместе с фразой из жизни, или поставьте слово на паузу, если оно вам пока не нужно.', '— go through them now outside the plan: your review schedule doesn\'t change. If a word just won\'t stick, your own example helps: add it via “Create” with a phrase from your life, or pause the word if you don\'t need it yet.')}</p>
            </>} aside={hard.length > 0 ? (
                <button onClick={() => onPracticeCards(hard.map(h => h.card))} className="text-xs font-bold text-emerald-700 hover:underline dark:text-emerald-400">{tr('Потренировать →', 'Practise →')}</button>
            ) : undefined}>
                {hard.length === 0 ? (
                    <p className="text-sm text-slate-500 dark:text-slate-400">{tr('Пока нет слов, которые вы забывали больше одного раза. 👍', 'No words you\'ve forgotten more than once yet. 👍')}</p>
                ) : (
                    <ul className="space-y-1">
                        {hard.map(h => (
                            <li key={h.card.id} className="flex items-center justify-between gap-2 text-sm">
                                <span className="min-w-0 truncate"><b className="text-slate-800 dark:text-white">{h.card.originalTerm}</b> <span className="text-slate-500">— {h.card.translation}</span></span>
                                <span className="flex-shrink-0 text-xs text-rose-500">{tr('забыто', 'forgotten')} {h.lapses}×</span>
                            </li>
                        ))}
                    </ul>
                )}
            </Section>

            {/* 7. Phrases & verbs */}
            {(scores.phrases.length > 0 || scores.verbs.length > 0) && (
                <Section title={tr('Фразы и глаголы', 'Phrases and verbs')} info={<>
                    <p>{tr('Доля правильных ответов за 30 дней во «Фразах-шаблонах» (💬 по ситуациям) и в «Тренажёре спряжений» (🔤 по временам). Показаны темы, где было хотя бы 3 ответа; сверху — самые слабые.', 'Share of correct answers over 30 days in “Phrases” (💬 by situation) and “Verbs” (🔤 by tense). Shown are topics with at least 3 answers; the weakest on top.')}</p>
                    <p>{tr('Красный — меньше 60%: стоит повторить правило или шаблоны этой ситуации. Жёлтый — 60–85%, зелёный — уверенно.', 'Red — under 60%: worth reviewing the rule or the templates for that situation. Yellow — 60–85%, green — confident.')}</p>
                </>} aside={<span className="text-xs text-slate-400">{tr('за 30 дней', 'over 30 days')}</span>}>
                    <div className="space-y-1.5">
                        {[...scores.phrases.map(s => ({ ...s, icon: '💬' })), ...scores.verbs.map(s => ({ ...s, icon: '🔤' }))].map(s => (
                            <div key={s.icon + s.label} className="flex items-center gap-2 text-sm">
                                <span>{s.icon}</span>
                                <span className="w-36 flex-shrink-0 truncate text-slate-600 dark:text-slate-300">{s.label}</span>
                                <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-700">
                                    <div className={`h-full rounded-full ${s.share < 0.6 ? 'bg-rose-400' : s.share < 0.85 ? 'bg-amber-400' : 'bg-emerald-500'}`} style={{ width: pct(s.share) }} />
                                </div>
                                <span className="w-10 text-right text-xs font-bold text-slate-500">{pct(s.share)}</span>
                            </div>
                        ))}
                    </div>
                </Section>
            )}
        </div>
    );
};

export default StatsWidget;
