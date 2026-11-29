import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { supabase } from '../services/supabase';
import { isMissingSchemaError } from '../services/repositories/reviewLogRepository';
import type { PhraseTemplate, SituationInfo } from '../domain/phraseTemplates';

export interface CustomSituation extends SituationInfo {
    /** What the learner typed */
    request: string;
    createdAt: number;
}

interface CustomPhrases {
    situations: CustomSituation[];
    /** Templates of the learner's own situations and extra ones added to built-in situations */
    templates: PhraseTemplate[];
    updatedAt?: number;
}

const EMPTY: CustomPhrases = { situations: [], templates: [] };
const storageKey = (userId?: string) => `luso_custom_phrases_${userId || 'guest'}`;
const isOnline = (userId?: string) => !!userId && userId !== 'offline';

const valid = (v: unknown): CustomPhrases => {
    const o = (v || {}) as Partial<CustomPhrases>;
    return {
        situations: Array.isArray(o.situations) ? o.situations : [],
        templates: Array.isArray(o.templates) ? o.templates : [],
        updatedAt: typeof o.updatedAt === 'number' ? o.updatedAt : undefined,
    };
};

const readLocal = (userId?: string): CustomPhrases => {
    try { const raw = localStorage.getItem(storageKey(userId)); return raw ? valid(JSON.parse(raw)) : EMPTY; } catch { return EMPTY; }
};

const stores = new Map<string, { state: CustomPhrases; listeners: Set<() => void>; synced: boolean; serverAvailable: boolean | null; saveTimer?: number }>();
const getStore = (userId?: string) => {
    const key = userId || 'guest';
    let store = stores.get(key);
    if (!store) { store = { state: readLocal(userId), listeners: new Set(), synced: false, serverAvailable: null }; stores.set(key, store); }
    return store;
};

const saveToServer = (userId: string) => {
    const store = getStore(userId);
    if (!isOnline(userId) || store.serverAvailable === false) return;
    window.clearTimeout(store.saveTimer);
    store.saveTimer = window.setTimeout(async () => {
        const { error } = await supabase.from('profiles').update({ custom_phrases: store.state }).eq('id', userId);
        if (error) {
            if (isMissingSchemaError(error)) {
                store.serverAvailable = false;
                console.warn('[Phrases] profiles.custom_phrases is missing — run supabase/migrations/20261203_custom_phrases.sql. Keeping templates on this device.');
            } else console.error('[Phrases] Failed to save custom templates', error);
        }
    }, 500);
};

const setState = (userId: string | undefined, update: (prev: CustomPhrases) => CustomPhrases) => {
    const store = getStore(userId);
    store.state = { ...update(store.state), updatedAt: Date.now() };
    try { localStorage.setItem(storageKey(userId), JSON.stringify(store.state)); } catch { /* storage unavailable */ }
    store.listeners.forEach(l => l());
    if (userId) saveToServer(userId);
};

const syncFromServer = async (userId: string) => {
    const store = getStore(userId);
    if (!isOnline(userId) || store.serverAvailable === false) return;
    const { data, error } = await supabase.from('profiles').select('custom_phrases').eq('id', userId).maybeSingle();
    if (error) {
        if (isMissingSchemaError(error)) store.serverAvailable = false;
        else console.error('[Phrases] Failed to load custom templates', error);
        return;
    }
    store.serverAvailable = true;
    const remote = data?.custom_phrases ? valid(data.custom_phrases) : null;
    const local = store.state;
    if (!remote) { if (local.situations.length || local.templates.length) saveToServer(userId); return; }
    if ((local.updatedAt || 0) > (remote.updatedAt || 0)) { saveToServer(userId); return; }
    store.state = remote;
    try { localStorage.setItem(storageKey(userId), JSON.stringify(remote)); } catch { /* storage unavailable */ }
    store.listeners.forEach(l => l());
};

/** The learner's own phrase situations and extra templates (synced via profiles.custom_phrases). */
export const useCustomPhrases = (userId?: string) => {
    const store = getStore(userId);
    const state = useSyncExternalStore(
        useCallback(listener => { store.listeners.add(listener); return () => { store.listeners.delete(listener); }; }, [store]),
        () => store.state,
    );

    useEffect(() => {
        if (!isOnline(userId) || !userId) return;
        if (!store.synced) { store.synced = true; syncFromServer(userId); }
        const onVisible = () => { if (document.visibilityState === 'visible') syncFromServer(userId); };
        document.addEventListener('visibilitychange', onVisible);
        return () => document.removeEventListener('visibilitychange', onVisible);
    }, [userId, store]);

    const addSituation = useCallback((situation: CustomSituation, templates: PhraseTemplate[]) => {
        setState(userId, prev => ({ ...prev, situations: [...prev.situations, situation], templates: [...prev.templates, ...templates] }));
    }, [userId]);

    const addTemplates = useCallback((templates: PhraseTemplate[]) => {
        setState(userId, prev => ({ ...prev, templates: [...prev.templates, ...templates] }));
    }, [userId]);

    const removeTemplate = useCallback((id: string) => {
        setState(userId, prev => ({ ...prev, templates: prev.templates.filter(t => t.id !== id) }));
    }, [userId]);

    const removeSituation = useCallback((id: string) => {
        setState(userId, prev => ({ ...prev, situations: prev.situations.filter(s => s.id !== id), templates: prev.templates.filter(t => t.situation !== id) }));
    }, [userId]);

    return { situations: state.situations, templates: state.templates, addSituation, addTemplates, removeTemplate, removeSituation };
};
