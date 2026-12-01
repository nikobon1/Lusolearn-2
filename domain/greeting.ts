import { tr } from '../lib/i18n';
/**
 * Home-screen greeting in European Portuguese, by time of day.
 * In Portugal "Bom dia" is used until lunch, "Boa tarde" until it gets dark, "Boa noite" after.
 */
export interface Greeting {
    pt: string;
    ru: string;
    subtitlePt: string;
    subtitleRu: string;
}

export const getGreeting = (date = new Date()): Greeting => {
    const h = date.getHours();
    if (h >= 5 && h < 12) {
        return { pt: 'Bom dia', ru: tr('Доброе утро', 'Good morning'), subtitlePt: 'Vamos começar o dia com português?', subtitleRu: tr('Начнём день с португальского?', 'Shall we start the day with Portuguese?') };
    }
    if (h >= 12 && h < 20) {
        return { pt: 'Boa tarde', ru: tr('Добрый день', 'Good afternoon'), subtitlePt: 'Que tal uns minutos de português?', subtitleRu: tr('Как насчёт пары минут португальского?', 'How about a couple of minutes of Portuguese?') };
    }
    if (h >= 20) {
        return { pt: 'Boa noite', ru: tr('Добрый вечер', 'Good evening'), subtitlePt: 'Uma revisão antes de dormir?', subtitleRu: tr('Повторим перед сном?', 'A quick review before bed?') };
    }
    return { pt: 'Boa noite', ru: tr('Доброй ночи', 'Good night'), subtitlePt: 'Ainda por aqui? Só um bocadinho de português.', subtitleRu: tr('Ещё здесь? Совсем немного португальского.', 'Still here? Just a little Portuguese.') };
};

/** First name from the Google profile, if there is one. */
export const firstName = (fullName?: string | null) => (fullName || '').trim().split(/\s+/)[0] || '';
