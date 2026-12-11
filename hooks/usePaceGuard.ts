import { useEffect, useMemo, useState } from 'react';
import { ReviewRecord, PaceState, decidePace, recallAccuracy } from '../domain/stats';
import { dayKey } from '../domain/practiceLog';

const key = (userId?: string) => `luso_pace_${userId || 'guest'}`;
interface Stored extends PaceState { date: string }

const read = (userId?: string): Stored | null => {
    try { return JSON.parse(localStorage.getItem(key(userId)) || 'null'); } catch { return null; }
};

/**
 * Automatic pace guard: when words are forgotten more often than normal (first-try recall
 * under 80% over two weeks), today's new words are cut. Decided once a day — the plan doesn't
 * change mid-session — and only on the full history (`ready`), so a half-loaded log can't trigger it.
 */
export const usePaceGuard = (records: ReviewRecord[], ready: boolean, userId?: string): PaceState => {
    const today = dayKey(Date.now());
    const [stored, setStored] = useState<Stored | null>(() => read(userId));
    useEffect(() => { setStored(read(userId)); }, [userId]);

    useEffect(() => {
        if (!ready || stored?.date === today) return;
        const decision = decidePace(recallAccuracy(records), !!stored?.reduced);
        const next: Stored = { ...decision, date: today };
        try { localStorage.setItem(key(userId), JSON.stringify(next)); } catch { /* unavailable */ }
        setStored(next);
    }, [ready, records, stored, today, userId]);

    // Until today's decision is made, yesterday's holds
    return useMemo(() => ({ reduced: !!stored?.reduced, share: stored?.share ?? null }), [stored]);
};
