import { useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
    prompt: () => Promise<void>;
    userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

// Chrome fires this once per page load, possibly before React mounts — catch it early
let deferred: BeforeInstallPromptEvent | null = null;
const listeners = new Set<() => void>();
if (typeof window !== 'undefined') {
    window.addEventListener('beforeinstallprompt', (e) => {
        e.preventDefault();
        deferred = e as BeforeInstallPromptEvent;
        listeners.forEach(l => l());
    });
    window.addEventListener('appinstalled', () => {
        deferred = null;
        listeners.forEach(l => l());
    });
}

export const isStandalone = () =>
    typeof window !== 'undefined' &&
    (window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true);

const isIos = () => typeof navigator !== 'undefined' && /iphone|ipad|ipod/i.test(navigator.userAgent);

/** "Install app": the native prompt on Android/desktop Chrome, instructions on iPhone. */
export const useInstallPrompt = () => {
    const [, force] = useState(0);
    useEffect(() => {
        const l = () => force(n => n + 1);
        listeners.add(l);
        return () => { listeners.delete(l); };
    }, []);

    const standalone = isStandalone();
    const canPrompt = !standalone && deferred !== null;
    const iosHint = !standalone && !canPrompt && isIos();

    const install = async (): Promise<boolean> => {
        if (!deferred) return false;
        const ev = deferred;
        deferred = null;
        await ev.prompt();
        const { outcome } = await ev.userChoice;
        listeners.forEach(l => l());
        return outcome === 'accepted';
    };

    return { canPrompt, iosHint, install };
};
