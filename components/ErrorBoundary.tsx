import React from 'react';
import { tr } from '../lib/i18n';

/**
 * Last line of defence: an error while drawing a screen used to leave a blank page
 * with no way out but closing the app. Now there's a message and a way home.
 */
export default class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { error: Error | null }> {
    declare props: Readonly<{ children: React.ReactNode }>;
    state = { error: null as Error | null };

    static getDerivedStateFromError(error: Error) { return { error }; }

    componentDidCatch(error: Error, info: React.ErrorInfo) { console.error('[app crash]', error, info.componentStack); }

    private goHome = () => {
        try { sessionStorage.removeItem('luso_view'); } catch { /* storage unavailable */ }
        window.location.replace('/');
    };

    render() {
        if (!this.state.error) return this.props.children;
        return (
            <div className="flex min-h-[100dvh] flex-col items-center justify-center gap-4 bg-slate-50 p-8 text-center dark:bg-slate-900">
                <div className="text-4xl">😕</div>
                <h1 className="text-xl font-bold text-slate-800 dark:text-white">{tr('Что-то пошло не так', 'Something went wrong')}</h1>
                <p className="max-w-xs text-sm text-slate-500 dark:text-slate-400">{tr('Экран не смог открыться. Ваш прогресс сохранён.', 'This screen couldn\'t open. Your progress is saved.')}</p>
                <button onClick={this.goHome} className="rounded-xl bg-emerald-600 px-6 py-3 font-bold text-white hover:bg-emerald-700">
                    {tr('На главную', 'Home')}
                </button>
            </div>
        );
    }
}
