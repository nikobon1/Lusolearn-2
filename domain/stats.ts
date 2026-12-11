import { Flashcard } from '../types';
import { FrequencyEntry, entryKey, normalizeTerm } from './frequencyDictionary';
import { PracticeEntry, dayKey } from './practiceLog';
import { TEMPLATES, SITUATIONS, Situation } from './phraseTemplates';
import { TENSE_LABELS, Tense } from './conjugation';
import type { ReviewRating } from './srs';

import { tr } from '../lib/i18n';
const DAY = 86_400_000;

export interface ReviewRecord {
    cardId: string;
    rating: ReviewRating;
    wasNew: boolean;
    attempt: number;
    intervalAfter: number | null;
    at: number;
}

// ---------- Stages ----------

export type Stage = 'new' | 'learning' | 'known' | 'solid';
export const STAGE_LABELS: Record<Stage, { label: string; hint: string }> = {
    new: { label: tr('Новые', 'New'), hint: tr('ещё не изучали', 'not studied yet') },
    learning: { label: tr('Учу', 'Learning'), hint: tr('интервал меньше недели', 'interval under a week') },
    known: { label: tr('Знаю', 'Known'), hint: tr('интервал 1–3 недели', 'interval of 1–3 weeks') },
    solid: { label: tr('Закреплено', 'Mastered'), hint: tr('интервал больше 3 недель', 'interval over 3 weeks') },
};

export const stageOf = (card: Flashcard): Stage =>
    card.interval <= 0 ? 'new' : card.interval < 7 ? 'learning' : card.interval <= 21 ? 'known' : 'solid';

export const stageCounts = (cards: Flashcard[]) => {
    const counts: Record<Stage, number> = { new: 0, learning: 0, known: 0, solid: 0 };
    cards.forEach(c => { counts[stageOf(c)]++; });
    return counts;
};

// ---------- Coverage of everyday speech ----------

export interface Coverage {
    /** Share of running speech made of words you know (interval ≥ 7 days, or marked "know") */
    known: number;
    /** Including words still being learned */
    withLearning: number;
    nextMilestone: number | null;
    /** Most frequent words still missing to reach the milestone */
    wordsToMilestone: number;
}

const MILESTONES = [0.3, 0.4, 0.5, 0.6, 0.65, 0.7, 0.75, 0.8, 0.85, 0.9];

export const speechCoverage = (dictionary: FrequencyEntry[], cards: Flashcard[], markedKnown: Set<string>): Coverage => {
    const best = new Map<string, number>();
    cards.forEach(c => {
        const k = normalizeTerm(c.originalTerm);
        best.set(k, Math.max(best.get(k) ?? -1, c.interval));
    });
    let known = 0, withLearning = 0;
    const missing: FrequencyEntry[] = [];
    for (const e of dictionary) {
        if (e.p === 'phrase') continue;
        const k = entryKey(e);
        const interval = best.get(k);
        const isKnown = markedKnown.has(k) || (interval !== undefined && interval >= 7);
        if (isKnown) known += e.ipm;
        if (isKnown || (interval !== undefined && interval > 0)) withLearning += e.ipm;
        if (!isKnown) missing.push(e);
    }
    const share = Math.min(known / 1_000_000, 1);
    const nextMilestone = MILESTONES.find(m => m > share + 0.001) ?? null;
    let wordsToMilestone = 0;
    if (nextMilestone !== null) {
        let acc = known;
        for (const e of missing) { // dictionary order = most frequent first
            if (acc / 1_000_000 >= nextMilestone) break;
            acc += e.ipm;
            wordsToMilestone++;
        }
        if (acc / 1_000_000 < nextMilestone) wordsToMilestone = 0; // not reachable within the dictionary
    }
    return { known: share, withLearning: Math.min(withLearning / 1_000_000, 1), nextMilestone: wordsToMilestone ? nextMilestone : null, wordsToMilestone };
};

// ---------- Activity & streak ----------

/** Answers per day (reviews + phrases + verbs); learningHistory fills days before logs existed. */
export const activityByDay = (records: ReviewRecord[], practice: PracticeEntry[], learningHistory: Record<string, number> = {}) => {
    const days = new Map<string, number>();
    const add = (d: string, n = 1) => days.set(d, (days.get(d) || 0) + n);
    records.forEach(r => add(dayKey(r.at)));
    practice.forEach(p => { if (p.verdict !== 'override') add(dayKey(p.at)); });
    Object.entries(learningHistory).forEach(([d, n]) => { if (!days.has(d) && n > 0) days.set(d, n); });
    return days;
};

/** Consecutive days with activity, ending today (or yesterday — today isn't over yet). */
export const currentStreak = (activity: Map<string, number>, now = Date.now()) => {
    let day = now;
    if (!activity.get(dayKey(day))) day -= DAY;
    let streak = 0;
    while (activity.get(dayKey(day))) { streak++; day -= DAY; }
    return streak;
};

// ---------- Recall accuracy ----------

export interface Accuracy { share: number; total: number }

/** First-try recall of cards seen before, over the last `days` days. */
export const recallAccuracy = (records: ReviewRecord[], days = 14, now = Date.now()): Accuracy => {
    const recent = records.filter(r => !r.wasNew && r.attempt === 0 && r.at >= now - days * DAY);
    const ok = recent.filter(r => r.rating !== 'again').length;
    return { share: recent.length ? ok / recent.length : 0, total: recent.length };
};

export type AccuracyAdvice = { tone: 'low' | 'ok' | 'high'; text: string; suggestNewPerDay?: number };

export const accuracyAdvice = (acc: Accuracy, newPerDay: number): AccuracyAdvice | null => {
    if (acc.total < 20) return null;
    if (acc.share < 0.8) {
        const fewer = Math.max(3, Math.min(newPerDay - 5, 5));
        return { tone: 'low', text: tr('Слова забываются чаще нормы — новых слов многовато. Стоит снизить темп, пока повторения не устоятся.', 'You\'re forgetting words more often than normal — a few too many new words. Worth slowing down until the reviews settle.'), suggestNewPerDay: newPerDay > 5 ? fewer : undefined };
    }
    if (acc.share > 0.95) {
        return { tone: 'high', text: tr('Почти всё вспоминаете с первого раза — можно брать больше новых слов.', 'You recall almost everything on the first try — you can take on more new words.'), suggestNewPerDay: newPerDay < 20 ? Math.min(20, newPerDay + 5) : undefined };
    }
    return { tone: 'ok', text: tr('Отличный баланс: слова закрепляются, а новые не перегружают.', 'Great balance: words are sticking and new ones aren\'t overloading you.') };
};

// ---------- Hard words ----------

export const hardWords = (records: ReviewRecord[], cards: Flashcard[], n = 5, days = 60, now = Date.now()) => {
    const lapses = new Map<string, number>();
    records.forEach(r => { if (r.rating === 'again' && r.at >= now - days * DAY) lapses.set(r.cardId, (lapses.get(r.cardId) || 0) + 1); });
    const byId = new Map(cards.map(c => [c.id, c]));
    return [...lapses.entries()]
        .filter(([id, count]) => count >= 2 && byId.has(id))
        .sort((a, b) => b[1] - a[1])
        .slice(0, n)
        .map(([id, count]) => ({ card: byId.get(id)!, lapses: count }));
};

// ---------- Forecast ----------

/** Reviews falling due on each of the next `days` days (today includes everything overdue). */
export const reviewForecast = (cards: Flashcard[], days = 7, now = Date.now()) => {
    const start = new Date(now); start.setHours(0, 0, 0, 0);
    const counts = Array(days).fill(0) as number[];
    cards.forEach(c => {
        if (c.interval <= 0) return; // new cards come via the daily new-word limit
        const idx = Math.max(0, Math.floor((c.nextReviewDate - start.getTime()) / DAY));
        if (idx < days) counts[idx]++;
    });
    return counts.map((count, i) => ({ date: new Date(start.getTime() + i * DAY), count }));
};

// ---------- Phrases & verbs ----------

export interface PracticeScore { label: string; share: number; total: number }

const scoreBy = (entries: PracticeEntry[], groupOf: (e: PracticeEntry) => string | null): Map<string, { ok: number; total: number }> => {
    const map = new Map<string, { ok: number; total: number }>();
    for (const e of entries) {
        const g = groupOf(e);
        if (!g) continue;
        const s = map.get(g) || { ok: 0, total: 0 };
        if (e.verdict === 'override') s.ok++; // "my answer was right too": the earlier wrong becomes right
        else { s.total++; if (e.verdict !== 'wrong') s.ok++; }
        map.set(g, s);
    }
    return map;
};

const templateSituation = new Map(TEMPLATES.map(t => [t.id, t.situation]));

export const practiceScores = (entries: PracticeEntry[], days = 30, now = Date.now()) => {
    const recent = entries.filter(e => e.at >= now - days * DAY);
    const toList = (map: Map<string, { ok: number; total: number }>, label: (k: string) => string): PracticeScore[] =>
        [...map.entries()].filter(([, s]) => s.total >= 3)
            .map(([k, s]) => ({ label: label(k), share: Math.min(1, s.ok / s.total), total: s.total }))
            .sort((a, b) => a.share - b.share);
    const phrases = scoreBy(recent.filter(e => e.kind === 'phrase'), e => templateSituation.get(e.key.split('|')[0]) ?? null);
    const verbs = scoreBy(recent.filter(e => e.kind === 'conjugation'), e => e.key.split('|')[1] || null);
    return {
        phrases: toList(phrases, k => SITUATIONS.find(s => s.id === (k as Situation))?.label || k),
        verbs: toList(verbs, k => TENSE_LABELS[k as Tense]?.pt || k),
    };
};

// ---------- Streak with a weekly freeze (gamification) ----------

export const STREAK_MILESTONES = [3, 7, 14, 30, 60, 100, 200, 365];
export const WEEKLY_GOAL_DAYS = 5;

export interface StreakInfo {
    current: number;
    best: number;
    /** Missed days saved by the weekly freeze (YYYY-MM-DD) */
    frozen: Set<string>;
    /** A freeze is available right now (none used in the last 7 days) */
    freezeReady: boolean;
    nextMilestone: number | null;
    /** Highest milestone reached by the best streak */
    reached: number[];
}

/**
 * Days in a row with study. One missed day per 7 days is "frozen" and doesn't break the streak
 * (a single day only — two missed days in a row end it). Today without study yet doesn't break it either.
 */
export const streakInfo = (activity: Map<string, number>, now = Date.now()): StreakInfo => {
    const active = (t: number) => (activity.get(dayKey(t)) || 0) > 0;
    const days = [...activity.entries()].filter(([, n]) => n > 0).map(([d]) => d).sort();

    // Walk forward through history to find every run (for the record) — freezes included
    const frozenAll = new Set<string>();
    let best = 0;
    if (days.length) {
        const start = new Date(days[0] + 'T12:00:00').getTime();
        let run = 0, lastFreeze = -Infinity;
        for (let t = start, i = 0; t <= now; t += DAY, i++) {
            if (active(t)) { run++; best = Math.max(best, run); continue; }
            const isToday = dayKey(t) === dayKey(now);
            if (isToday) break;
            const nextActive = active(t + DAY) || dayKey(t + DAY) === dayKey(now);
            if (run > 0 && i - lastFreeze >= 7 && nextActive && active(t - DAY)) {
                frozenAll.add(dayKey(t));
                lastFreeze = i;
                continue; // the run goes on, the frozen day itself doesn't add to it
            }
            run = 0;
        }
    }

    // Current streak: back from today (or yesterday), stepping over frozen days
    let current = 0;
    let t = now;
    if (!active(t)) t -= DAY;
    while (active(t) || frozenAll.has(dayKey(t))) {
        if (active(t)) current++;
        t -= DAY;
    }
    best = Math.max(best, current);
    const usedRecently = [...frozenAll].some(d => d > dayKey(now - 7 * DAY));
    return {
        current,
        best,
        frozen: frozenAll,
        freezeReady: !usedRecently,
        nextMilestone: STREAK_MILESTONES.find(m => m > current) ?? null,
        reached: STREAK_MILESTONES.filter(m => m <= best),
    };
};

/** This week (Monday..Sunday) for the day strip. */
export const currentWeek = (activity: Map<string, number>, frozen: Set<string>, now = Date.now()) => {
    const today = new Date(now); today.setHours(12, 0, 0, 0);
    const monday = today.getTime() - ((today.getDay() + 6) % 7) * DAY;
    return Array.from({ length: 7 }, (_, i) => {
        const t = monday + i * DAY;
        const key = dayKey(t);
        return {
            date: new Date(t),
            active: (activity.get(key) || 0) > 0,
            frozen: frozen.has(key),
            today: key === dayKey(now),
            future: t > today.getTime() + 1000,
        };
    });
};

// ---------- Next milestone forecast ----------

/** Vocabulary milestones. Rough word counts for a level — a common rule of thumb, not an exam. */
export const WORD_MILESTONES = [50, 100, 250, 500, 750, 1000, 1500, 2000, 3000, 4000, 5000, 7500, 10000];
export const LEVEL_AT: Record<number, string> = { 500: 'A1', 1000: 'A2', 2000: 'B1', 4000: 'B2' };

export interface MilestoneForecast {
    studied: number;
    next: number;
    left: number;
    /** New words a day at the current pace (null: too little history to tell) */
    perDay: number | null;
    /** Days the pace was measured over */
    window: number;
    /** Expected date of reaching `next` at this pace */
    eta: Date | null;
    /** The next level milestone (A1…B2), when it's further than `next` */
    level?: { words: number; name: string; eta: Date | null };
}

/**
 * When the next milestone will be reached if things go on as they do: pace = new words started
 * over the last 30 days (fewer if the history is shorter, but at least a week).
 */
export const milestoneForecast = (studied: number, records: ReviewRecord[], now = Date.now()): MilestoneForecast | null => {
    const next = WORD_MILESTONES.find(m => m > studied);
    if (!next) return null;
    const first = records.length ? Math.min(...records.map(r => r.at)) : now;
    const window = Math.max(7, Math.min(30, Math.ceil((now - first) / DAY)));
    const started = new Set(records.filter(r => r.wasNew && r.at >= now - window * DAY).map(r => r.cardId)).size;
    const perDay = records.length ? started / window : null;
    const etaFor = (words: number) => (perDay && perDay >= 0.1 ? new Date(now + Math.ceil((words - studied) / perDay) * DAY) : null);
    const levelWords = WORD_MILESTONES.find(m => m >= next && LEVEL_AT[m]);
    return {
        studied, next, left: next - studied, perDay, window, eta: etaFor(next),
        level: levelWords && levelWords !== next ? { words: levelWords, name: LEVEL_AT[levelWords], eta: etaFor(levelWords) } : undefined,
    };
};

// ---------- Study time over a period ----------

export type TimePeriod = 7 | 30 | 120;

export interface TimeBar { start: Date; minutes: number; label: string; today: boolean }

/** Bars for the study-time chart: a bar per day for 7 and 30 days, per week for 120 days. */
export const studyTimeBars = (seconds: Record<string, number>, period: TimePeriod, now = Date.now()): TimeBar[] => {
    const day = (i: number) => new Date(now - i * DAY);
    const minutesOn = (d: Date) => (seconds[dayKey(d.getTime())] || 0) / 60;
    const short = (d: Date) => `${d.getDate()}.${String(d.getMonth() + 1).padStart(2, '0')}`;
    if (period !== 120) {
        return Array.from({ length: period }, (_, k) => {
            const d = day(period - 1 - k);
            return { start: d, minutes: Math.round(minutesOn(d)), label: short(d), today: k === period - 1 };
        });
    }
    // 120 days → 17 full weeks ending today
    const weeks = Math.floor(120 / 7);
    return Array.from({ length: weeks }, (_, w) => {
        const endAgo = (weeks - 1 - w) * 7;
        let sum = 0;
        for (let i = endAgo; i < endAgo + 7; i++) sum += minutesOn(day(i));
        const start = day(endAgo + 6);
        return { start, minutes: Math.round(sum), label: short(start), today: w === weeks - 1 };
    });
};

// ---------- All-time totals ----------

/** Days with any study, total study time (minutes) and the first day we know of. */
export const allTimeTotals = (activity: Map<string, number>, seconds: Record<string, number>) => {
    const days = [...activity.keys()].filter(d => (activity.get(d) || 0) > 0);
    const timeDays = Object.keys(seconds).filter(d => seconds[d] > 0);
    const firstKey = [...days, ...timeDays].sort()[0];
    const minutes = Math.round(Object.values(seconds).reduce((s, v) => s + (v > 0 ? v : 0), 0) / 60);
    return { studyDays: days.length, minutes, since: firstKey ? new Date(`${firstKey}T12:00:00`) : null };
};

// ---------- Automatic pace guard ----------

/** Below this first-try recall new words are cut; they come back once recall reaches PACE_RESTORE */
export const PACE_REDUCE = 0.8;
export const PACE_RESTORE = 0.85;

export interface PaceState {
    /** New words are reduced today */
    reduced: boolean;
    /** Recall share the decision was based on (null: not enough answers) */
    share: number | null;
}

/** Today's decision. Hysteresis: once reduced, it stays so until recall reaches PACE_RESTORE. */
export const decidePace = (acc: Accuracy, wasReduced: boolean): PaceState => {
    if (acc.total < 20) return { reduced: false, share: null };
    return { reduced: wasReduced ? acc.share < PACE_RESTORE : acc.share < PACE_REDUCE, share: acc.share };
};

/** New words a day while the pace is reduced: half, at least 3 (a lower setting is kept as is). */
export const reducedNewPerDay = (newPerDay: number) => (newPerDay <= 3 ? newPerDay : Math.max(3, Math.round(newPerDay / 2)));
