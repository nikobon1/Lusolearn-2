import { useSyncExternalStore } from 'react';
import type { Flashcard } from '../types';

/**
 * Background card creation («Создать»): runs outside any screen, so the learner can move around
 * the app while it works. Every card is saved as soon as it is ready (through the sink App registers),
 * so an interruption never loses the cards already made.
 */

export interface CreationJob {
    total: number;
    done: number;
    /** What is being done now, e.g. «Рисуем иллюстрацию... (3/46)» */
    status: string;
    created: Flashcard[];
    failed: number;
    finished: boolean;
    /** Stopped by an error (AI account problem etc.) */
    error?: unknown;
}

type Sink = (card: Flashcard) => Promise<void> | void;

let job: CreationJob | null = null;
let sink: Sink | null = null;
const listeners = new Set<() => void>();

const emit = (next: CreationJob | null) => {
    job = next;
    listeners.forEach(l => l());
};

const subscribe = (l: () => void) => {
    listeners.add(l);
    return () => listeners.delete(l);
};

/** App registers where finished cards go (adds them to the deck and saves them). */
export const setCreationSink = (fn: Sink | null) => { sink = fn; };

export const useCreationJob = () => useSyncExternalStore(subscribe, () => job, () => job);

export const isCreating = () => !!job && !job.finished;

/** Forget a finished job (after its result was shown). */
export const clearCreationJob = () => { if (job?.finished) emit(null); };

export const startCreationJob = <T,>(
    items: T[],
    build: (item: T) => Promise<Flashcard>,
    statusFor: (index: number, total: number) => string,
    shouldStop: (error: unknown) => boolean = () => true,
) => {
    if (isCreating()) return;
    emit({ total: items.length, done: 0, status: statusFor(0, items.length), created: [], failed: 0, finished: false });
    (async () => {
        for (let i = 0; i < items.length; i++) {
            emit({ ...job!, status: statusFor(i, items.length) });
            try {
                const card = await build(items[i]);
                await sink?.(card);
                emit({ ...job!, done: i + 1, created: [...job!.created, card] });
            } catch (error) {
                console.error('[Create] card failed', error);
                if (shouldStop(error)) {
                    emit({ ...job!, finished: true, error });
                    return;
                }
                emit({ ...job!, done: i + 1, failed: job!.failed + 1 });
            }
        }
        emit({ ...job!, finished: true });
    })();
};
