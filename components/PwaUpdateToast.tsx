import React from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';

import { tr } from '../lib/i18n';
/** Registers the service worker and offers to reload when a new version is deployed. */
const PwaUpdateToast: React.FC = () => {
    const { needRefresh: [needRefresh, setNeedRefresh], updateServiceWorker } = useRegisterSW({
        onRegisteredSW(_url, registration) {
            if (!registration) return;
            // Look for a new version whenever the learner comes back to the app (and hourly while it stays open),
            // at most once a minute
            let last = 0;
            const check = () => {
                if (Date.now() - last < 60_000) return;
                last = Date.now();
                registration.update().catch(() => undefined);
            };
            document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
            window.addEventListener('focus', check);
            window.addEventListener('online', check);
            setInterval(check, 60 * 60 * 1000);
        },
    });

    if (!needRefresh) return null;
    return (
        <div className="fixed inset-x-3 top-[calc(env(safe-area-inset-top)+0.75rem)] z-[100] mx-auto flex max-w-md items-center gap-3 rounded-2xl border border-emerald-200 bg-white p-3 shadow-xl dark:border-emerald-800 dark:bg-slate-800">
            <span className="text-2xl">✨</span>
            <p className="flex-1 text-sm font-medium text-slate-700 dark:text-slate-200">{tr('Вышла новая версия LusoLearn', 'A new version of LusoLearn is available')}</p>
            <button onClick={() => setNeedRefresh(false)} className="rounded-xl px-3 py-2 text-sm font-semibold text-slate-500 dark:text-slate-400">{tr('Позже', 'Later')}</button>
            <button onClick={() => updateServiceWorker(true)} className="rounded-xl bg-emerald-600 px-3 py-2 text-sm font-bold text-white">{tr('Обновить', 'Update')}</button>
        </div>
    );
};

export default PwaUpdateToast;
