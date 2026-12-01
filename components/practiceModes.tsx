import React from 'react';
import { ViewState } from '../types';
import type { RouteStep, RouteStepId } from '../domain/todayRoute';
import { BookIcon, ChatIcon, GridIcon, MicIcon } from './Icons';

import { tr } from '../lib/i18n';
/** Practice modes beyond the daily review — one list for the sidebar, the mobile menu and the home tiles. */
export interface PracticeMode {
    id: 'dialogue' | 'phrases' | 'conjugation' | 'story';
    /** Short name used everywhere: «Говорить», «Фразы»… */
    label: string;
    subtitle: string;
    details: string;
    view: ViewState;
    /** Views that count as this mode being open (for highlighting) */
    views: ViewState[];
    /** Matching step of «Занятие на сегодня», if any */
    routeStep?: RouteStepId;
    icon: React.FC<{ className?: string }>;
    /** Tile colours */
    tone: string;
}

export const PRACTICE_MODES: PracticeMode[] = [
    {
        id: 'dialogue', label: tr('Говорить', 'Speak'), subtitle: tr('Диалоги с ИИ в бытовых сценах', 'Dialogues with the AI in everyday scenes'),
        details: tr('ИИ играет продавца на рынке, фармацевта, соседку Ana, сотрудника Finanças… В каждой сцене есть цели («заказать кофе», «спросить цену»). Отвечайте голосом или текстом — под каждой вашей фразой появится поправка, если что-то можно сказать правильнее. Застряли — «Подсказка». В конце исправленные фразы можно добавить в карточки.', 'The AI plays a market seller, a pharmacist, your neighbour Ana, an official at Finanças… Every scene has goals (“order a coffee”, “ask the price”). Answer by voice or text — a correction appears under each line if something could be said better. Stuck — tap “Hint”. At the end you can add the corrected phrases to your cards.'),
        view: ViewState.Dialogues, views: [ViewState.Dialogues], icon: MicIcon,
        tone: 'bg-violet-50 text-violet-800 border-violet-100 dark:bg-violet-900/20 dark:text-violet-200 dark:border-violet-800/30',
    },
    {
        id: 'phrases', label: tr('Фразы', 'Phrases'), subtitle: tr('Шаблоны для бытовых ситуаций', 'Templates for everyday situations'),
        details: tr('Шаблоны вроде «Queria …, se faz favor» или «Onde fica …?» по ситуациям: кафе, магазин, транспорт, врач, документы, общение — и ваши собственные ситуации. Сначала смотрите шаблон с примерами, потом тренируетесь: видите фразу по-русски и собираете её по-португальски.', 'Templates like “Queria …, se faz favor” or “Onde fica …?” by situation: café, shop, transport, doctor, paperwork, small talk — plus your own situations. First look at the template with examples, then practise: you see the phrase in English and build it in Portuguese.'),
        view: ViewState.Phrases, views: [ViewState.Phrases], routeStep: 'phrases', icon: ChatIcon,
        tone: 'bg-emerald-50 text-emerald-800 border-emerald-100 dark:bg-emerald-900/20 dark:text-emerald-300 dark:border-emerald-800/30',
    },
    {
        id: 'conjugation', label: tr('Глаголы', 'Verbs'), subtitle: tr('Спряжения: теория и практика', 'Conjugation: theory and practice'),
        details: tr('Вкладка «Теория» — окончания по группам (-ar, -er, -ir), времена и неправильные глаголы с объяснениями. Вкладка «Практика» — видите глагол, лицо и время, вписываете форму (например, ir · nós · presente → vamos). Ответ проверяется сразу, при ошибке показывается правило.', 'The “Theory” tab — endings by group (-ar, -er, -ir), tenses and irregular verbs with explanations. The “Practice” tab — you see a verb, a person and a tense and type the form (e.g. ir · nós · presente → vamos). Answers are checked straight away; when you get it wrong, the rule is shown.'),
        view: ViewState.Conjugation, views: [ViewState.Conjugation], routeStep: 'conjugation', icon: GridIcon,
        tone: 'bg-indigo-50 text-indigo-700 border-indigo-100 dark:bg-indigo-900/20 dark:text-indigo-300 dark:border-indigo-800/30',
    },
    {
        id: 'story', label: tr('Читать', 'Read'), subtitle: tr('Истории из ваших слов', 'Stories made from your words'),
        details: tr('Короткая серия сериала «Vida em Lisboa» (вы, соседка Ana, кафе, рынок…). В текст попадают слова, которые вы сейчас закрепляете, остальное написано знакомыми словами. Нажмите на слово — перевод и «в карточки»; 🔊 у предложения — озвучка. В конце 3 вопроса на понимание и ответ вслух.', 'A short episode of the series “Vida em Lisboa” (you, your neighbour Ana, the café, the market…). The text uses the words you\'re consolidating now; the rest is written with words you know. Tap a word — translation and “to cards”; 🔊 next to a sentence — audio. At the end, 3 comprehension questions and a spoken answer.'),
        view: ViewState.StoryList, views: [ViewState.StoryList, ViewState.Story], routeStep: 'story', icon: BookIcon,
        tone: 'bg-amber-50 text-amber-800 border-amber-100 dark:bg-amber-900/20 dark:text-amber-200 dark:border-amber-800/30',
    },
];

/** «done» — today's step for this mode is finished; «planned» — it is in today's route and still open. */
export const modeStatus = (steps: RouteStep[] | undefined, mode: PracticeMode): 'done' | 'planned' | null => {
    if (!mode.routeStep || !steps) return null;
    const step = steps.find(s => s.id === mode.routeStep);
    if (!step || step.skipped) return null;
    return step.done ? 'done' : 'planned';
};

export const ModeStatusBadge: React.FC<{ status: 'done' | 'planned' | null; compact?: boolean }> = ({ status, compact }) => {
    if (!status) return null;
    if (status === 'done') return <span className="whitespace-nowrap rounded-full bg-emerald-100 px-1.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300" title={tr('Сегодня уже сделано по плану', 'Already done today as planned')}>✓</span>;
    return <span className="whitespace-nowrap rounded-full bg-amber-100 px-1.5 text-[10px] font-bold text-amber-700 dark:bg-amber-900/40 dark:text-amber-300" title={tr('Есть в плане на сегодня', 'In today\'s plan')}>{compact ? '•' : tr('в плане', 'planned')}</span>;
};
