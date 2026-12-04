import { useEffect, useRef } from 'react';

/**
 * Android "back" (edge swipe / back button) for the installed app.
 *
 * Every open layer (a section other than Home, a menu, a modal) puts one marker entry into the
 * browser history. The system back gesture pops that entry and closes the top layer instead of
 * leaving the app. When a layer is closed by the UI itself, its entry is removed with history.back()
 * and the resulting popstate is ignored. Markers are interchangeable, so only their count matters.
 */

type Entry = { id: number; onBack: () => void };

const stack: Entry[] = [];
let ignore = 0;        // popstate events caused by our own history.back()
let pendingPushes = 0; // pushes waiting until our history.back() has finished
let nextId = 1;
let listening = false;

const push = () => window.history.pushState({ lusoBack: true }, '');

const flush = () => {
    while (pendingPushes > 0) { pendingPushes--; push(); }
};

const listen = () => {
    if (listening || typeof window === 'undefined') return;
    listening = true;
    window.addEventListener('popstate', () => {
        if (ignore > 0) {
            ignore--;
            if (ignore === 0) flush();
            return;
        }
        const top = stack.pop();
        top?.onBack();
    });
};

const open = (onBack: () => void): number => {
    listen();
    const id = nextId++;
    stack.push({ id, onBack });
    // history.back() is asynchronous: a push made before it lands would be eaten by it
    if (ignore > 0) pendingPushes++;
    else push();
    return id;
};

/** The layer was closed by the UI (not by the back gesture): drop its history entry. */
const close = (id: number) => {
    const i = stack.findIndex(e => e.id === id);
    if (i < 0) return; // already consumed by the back gesture
    stack.splice(i, 1);
    if (pendingPushes > 0) { pendingPushes--; return; }
    ignore++;
    window.history.back();
};

/**
 * While `key` is non-null the layer is open; the back gesture calls `onBack` (which should close it).
 * Changing `key` between non-null values keeps one entry; if the gesture was used and the layer is
 * still open afterwards (e.g. back from a story to the story list), a new entry is added.
 */
export const useBackHandler = (key: string | null | false | undefined, onBack: () => void) => {
    const onBackRef = useRef(onBack);
    onBackRef.current = onBack;
    const idRef = useRef<number | null>(null);
    const active = key !== null && key !== false && key !== undefined;

    useEffect(() => {
        if (active && idRef.current === null) {
            const id = open(() => {
                if (idRef.current === id) idRef.current = null;
                onBackRef.current();
            });
            idRef.current = id;
        } else if (!active && idRef.current !== null) {
            close(idRef.current);
            idRef.current = null;
        }
    }, [active, key]);

    // Unmount: drop the entry
    useEffect(() => () => {
        if (idRef.current !== null) { close(idRef.current); idRef.current = null; }
    }, []);
};
