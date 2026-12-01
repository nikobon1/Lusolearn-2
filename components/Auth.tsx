import React, { useEffect, useState } from 'react';
import { LoaderIcon, GoogleIcon } from './Icons';
import { notifyInfo, notifySuccess } from '../lib/notifications';
import { signInWithEmail, signInWithGoogle, signUpWithEmail } from '../services/repositories/authRepository';
import { env } from '../config/env';

import { tr } from '../lib/i18n';
import LanguageSwitch from './LanguageSwitch';
interface Props {
    onLoginSuccess: () => void;
    onOfflineMode: () => void;
}

export const Auth: React.FC<Props> = ({ onLoginSuccess, onOfflineMode }) => {
    const [loading, setLoading] = useState(false);
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [mode, setMode] = useState<'login' | 'signup'>('login');
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        const params = new URLSearchParams(window.location.search);
        const rawDescription = params.get('error_description');
        const rawError = params.get('error');
        const rawCode = params.get('error_code');

        if (!rawDescription && !rawError && !rawCode) return;

        const description = decodeURIComponent(rawDescription || '').replace(/\+/g, ' ').trim();
        const message = `${rawCode ? `${rawCode}: ` : ''}${description || rawError || 'OAuth sign-in failed'}`;
        const normalized = message.toLowerCase();

        let friendlyMessage = message;
        if (normalized.includes('provider is not enabled')) {
            friendlyMessage = 'Google login is not enabled in Supabase Auth Providers for the current project.';
        } else if (normalized.includes('redirect_uri_mismatch') || (normalized.includes('redirect') && normalized.includes('mismatch'))) {
            friendlyMessage = 'The current site URL is missing from Supabase Auth URL Configuration or Google OAuth redirect settings.';
        } else if (normalized.includes('access_denied')) {
            friendlyMessage = 'Google denied the sign-in request. Check the OAuth consent screen and allowed redirect URLs.';
        }

        setError(friendlyMessage);
        window.history.replaceState({}, document.title, window.location.pathname);
    }, []);

    const handleAuth = async (e: React.FormEvent) => {
        e.preventDefault();
        setLoading(true);
        setError(null);

        try {
            if (mode === 'signup') {
                const { error: signUpError } = await signUpWithEmail(email, password);
                if (signUpError) throw signUpError;
                notifySuccess(tr('Регистрация успешна. Проверьте почту и выполните вход.', 'Sign-up successful. Check your email and sign in.'));
                setMode('login');
            } else {
                const { error: signInError } = await signInWithEmail(email, password);
                if (signInError) throw signInError;
                onLoginSuccess();
            }
        } catch (err: unknown) {
            const message = err instanceof Error ? err.message : tr('Ошибка авторизации', 'Sign-in error');
            setError(message);
        } finally {
            setLoading(false);
        }
    };

    const handleGoogleLogin = async () => {
        if (window.location.hostname.includes('googleusercontent') || window.location.hostname.includes('webcontainer')) {
            notifyInfo(tr('Вход через Google не работает в Preview. Используйте \'Тестовый режим (Оффлайн)\'.', 'Google sign-in doesn\'t work in Preview. Use “Test mode (offline)”.'), 4500);
            return;
        }

        setLoading(true);
        setError(null);
        try {
            const redirectTo = new URL(window.location.pathname, window.location.origin).toString();
            const { error: oauthError } = await signInWithGoogle(redirectTo);
            if (oauthError) throw oauthError;
        } catch (err: unknown) {
            const message = err instanceof Error ? err.message : tr('Ошибка входа через Google', 'Google sign-in error');
            setError(message);
            setLoading(false);
        }
    };

    return (
        <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-900 p-4 transition-colors">
            <div className="relative bg-white dark:bg-slate-800 p-8 rounded-2xl shadow-xl w-full max-w-md border border-slate-100 dark:border-slate-700">
                <LanguageSwitch className="absolute right-4 top-4 flex items-center gap-1.5 rounded-full border border-slate-200 px-3 py-1 text-sm font-medium text-slate-500 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-600 dark:text-slate-300 dark:hover:bg-slate-700" />
                <div className="text-center mb-6">
                    <h1 className="text-3xl font-bold text-slate-800 dark:text-white serif mb-2">LusoLearn</h1>
                    <p className="text-slate-500 dark:text-slate-400">{tr('Войдите для синхронизации', 'Sign in to sync your progress')}</p>
                </div>

                <div className="mb-6 pb-6 border-b border-slate-100 dark:border-slate-700">
                    <button
                        onClick={onOfflineMode}
                        className="w-full py-3 bg-indigo-50 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300 font-bold rounded-xl border border-indigo-200 dark:border-indigo-800 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 transition-all flex justify-center items-center gap-2"
                    >
                        {tr('Тестовый режим (Оффлайн)', 'Test mode (offline)')}</button>
                    <p className="text-center text-[10px] text-slate-400 dark:text-slate-500 mt-2">
                        {tr('Используйте этот режим для просмотра в AI Studio Preview', 'Use this mode to preview in AI Studio')}</p>
                </div>

                <div className="space-y-4">
                    <button
                        onClick={handleGoogleLogin}
                        className="w-full py-3 bg-white dark:bg-slate-700 text-slate-700 dark:text-white font-bold rounded-xl border border-slate-200 dark:border-slate-600 hover:bg-slate-50 dark:hover:bg-slate-600 transition-all flex justify-center items-center gap-3 relative group"
                    >
                        <GoogleIcon className="w-5 h-5" />
                        {tr('Войти через Google', 'Sign in with Google')}</button>

                    {env.usingFallbackSupabase && (
                        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
                            {tr('Приложение использует fallback Supabase-проект `qhyvcrwucjxsgylzmsdu.supabase.co`. Если это не ваш проект, задайте `VITE_SUPABASE_URL` и `VITE_SUPABASE_ANON_KEY` локально и в окружении деплоя.', 'The app uses the fallback Supabase project `qhyvcrwucjxsgylzmsdu.supabase.co`. If this is not your project, set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` locally and in the deployment environment.')}</div>
                    )}

                    <div className="relative flex py-2 items-center">
                        <div className="flex-grow border-t border-slate-100 dark:border-slate-700"></div>
                        <span className="flex-shrink-0 mx-4 text-slate-400 text-xs uppercase">{tr('или email', 'or email')}</span>
                        <div className="flex-grow border-t border-slate-100 dark:border-slate-700"></div>
                    </div>

                    <form onSubmit={handleAuth} className="space-y-4">
                        <div>
                            <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 uppercase mb-1">Email</label>
                            <input
                                type="email"
                                required
                                value={email}
                                onChange={(e) => setEmail(e.target.value)}
                                className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-emerald-500 outline-none"
                                placeholder="hello@example.com"
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 uppercase mb-1">{tr('Пароль', 'Password')}</label>
                            <input
                                type="password"
                                required
                                value={password}
                                onChange={(e) => setPassword(e.target.value)}
                                className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-emerald-500 outline-none"
                                placeholder="••••••••"
                            />
                        </div>

                        {error && (
                            <div className="p-3 bg-rose-50 dark:bg-rose-900/30 text-rose-600 dark:text-rose-300 text-sm rounded-lg border border-rose-100 dark:border-rose-800">
                                {error}
                            </div>
                        )}

                        <button
                            type="submit"
                            disabled={loading}
                            className="w-full py-3.5 bg-emerald-600 text-white font-bold rounded-xl shadow-lg shadow-emerald-200 dark:shadow-emerald-900/30 disabled:opacity-70 flex justify-center items-center gap-2 hover:bg-emerald-700 transition-all"
                        >
                            {loading && <LoaderIcon className="w-4 h-4 animate-spin" />}
                            {mode === 'login' ? tr('Войти', 'Sign in') : tr('Создать аккаунт', 'Create account')}
                        </button>
                    </form>
                </div>

                <div className="mt-6 text-center">
                    <button
                        onClick={() => { setMode(mode === 'login' ? 'signup' : 'login'); setError(null); }}
                        className="text-sm text-slate-500 dark:text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 font-medium"
                    >
                        {mode === 'login' ? tr('Нет аккаунта? Зарегистрироваться', 'No account? Sign up') : tr('Есть аккаунт? Войти', 'Have an account? Sign in')}
                    </button>
                </div>
            </div>
        </div>
    );
};
