import { useEffect } from 'react';
import { supabase } from '../services/supabase';
import { isMissingSchemaError } from '../services/repositories/reviewLogRepository';
import { Lang, lang, langChosen, setLang } from '../lib/i18n';

/** Saves the interface language to the signed-in profile (profiles.ui_language), then switches. */
export const switchLanguage = async (next: Lang) => {
    try {
        const { data: { session } } = await supabase.auth.getSession();
        const id = session?.user?.id;
        if (id && session?.user?.email !== 'offline@demo.com') {
            await supabase.from('profiles').update({ ui_language: next }).eq('id', id);
        }
    } catch { /* offline or column missing: the device keeps the choice */ }
    setLang(next, true);
};

/**
 * Keeps the interface language the same on all devices: a language chosen on another device wins
 * over this device's automatic guess; this device's own choice is uploaded.
 */
export const useUiLanguage = (userId?: string) => {
    useEffect(() => {
        if (!userId || userId === 'offline') return;
        let cancelled = false;
        supabase.from('profiles').select('ui_language').eq('id', userId).maybeSingle().then(({ data, error }) => {
            if (cancelled || error) { if (error && !isMissingSchemaError(error)) console.warn('[i18n] Failed to load language', error); return; }
            const remote = data?.ui_language as Lang | null | undefined;
            if (remote && remote !== lang && !langChosen) { setLang(remote, true); return; }
            if (remote !== lang && (langChosen || !remote)) {
                supabase.from('profiles').update({ ui_language: lang }).eq('id', userId).then(() => undefined);
            }
        });
        return () => { cancelled = true; };
    }, [userId]);
};
