import React, { useState } from 'react';
import { lang } from '../lib/i18n';
import { switchLanguage } from '../hooks/useUiLanguage';

/** «🌐 English» / «🌐 Русский»: switches the interface language (the app reloads). */
const LanguageSwitch: React.FC<{ className?: string; onDone?: () => void }> = ({ className, onDone }) => {
    const [busy, setBusy] = useState(false);
    const next = lang === 'ru' ? 'en' : 'ru';
    return (
        <button
            disabled={busy}
            onClick={async () => { setBusy(true); onDone?.(); await switchLanguage(next); }}
            className={className}
            lang={next}
            title={next === 'en' ? 'Switch the interface to English' : 'Переключить интерфейс на русский'}
        >
            <span className="flex h-5 w-5 items-center justify-center">🌐</span>
            <span>{next === 'en' ? 'English' : 'Русский'}</span>
        </button>
    );
};

export default LanguageSwitch;
