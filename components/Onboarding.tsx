import React, { useState } from 'react';
import { PlanSettings } from '../domain/dailyPlan';
import type { CefrLevel } from '../domain/reviewExercise';
import StartChooser, { StartChoice } from './StartChooser';

import { tr } from '../lib/i18n';
import LanguageSwitch from './LanguageSwitch';
interface Props {
    settings: PlanSettings;
    hasCards: boolean;
    onChangeSettings: (patch: Partial<PlanSettings>) => void;
    /** Closes the walkthrough: back to the home screen, or into the chosen way to start */
    onFinish: (goTo: 'dashboard' | StartChoice) => void;
}

const LEVELS: { id: string; label: string; hint: string; level: CefrLevel }[] = [
    { id: 'zero', label: tr('Совсем с нуля', 'Complete beginner'), hint: tr('Знаю пару слов или ничего', 'I know a couple of words or nothing'), level: 'A1' },
    { id: 'basic', label: tr('Знаю основы', 'I know the basics'), hint: 'Olá, obrigado, um café…', level: 'A1' },
    { id: 'a2', label: tr('Объясняюсь в быту', 'I get by in everyday situations'), hint: tr('Магазин, кафе, транспорт', 'Shops, cafés, transport'), level: 'A2' },
    { id: 'b1', label: tr('Говорю на простые темы', 'I can talk about simple topics'), hint: tr('Могу поддержать разговор', 'I can keep a conversation going'), level: 'B1' },
];

const PACES: { n: number; label: string; time: string }[] = [
    { n: 5, label: tr('Спокойно', 'Relaxed'), time: tr('~10 мин в день', '~10 min a day') },
    { n: 10, label: tr('Обычно', 'Regular'), time: tr('~15 мин в день', '~15 min a day') },
    { n: 20, label: tr('Интенсивно', 'Intensive'), time: tr('~25 мин в день', '~25 min a day') },
];

const Choice: React.FC<{ active: boolean; onClick: () => void; title: string; hint: string }> = ({ active, onClick, title, hint }) => (
    <button
        onClick={onClick}
        className={`w-full rounded-2xl border-2 px-4 py-3 text-left transition-colors ${active ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-900/20' : 'border-slate-200 hover:border-slate-300 dark:border-slate-600'}`}
    >
        <span className="block font-bold text-slate-800 dark:text-white">{title}</span>
        <span className="block text-xs text-slate-500 dark:text-slate-400">{hint}</span>
    </button>
);

const Point: React.FC<{ icon: string; title: string; children: React.ReactNode }> = ({ icon, title, children }) => (
    <li className="flex gap-3">
        <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl bg-slate-100 text-lg dark:bg-slate-700">{icon}</span>
        <span>
            <span className="block font-bold text-slate-800 dark:text-white">{title}</span>
            <span className="block text-sm text-slate-500 dark:text-slate-400">{children}</span>
        </span>
    </li>
);

/**
 * First-run walkthrough: what the app is, a quick personal setup (level, pace),
 * how a day works, where words come from, how to answer. Can be reopened from the menu.
 */
const Onboarding: React.FC<Props> = ({ settings, hasCards, onChangeSettings, onFinish }) => {
    const [step, setStep] = useState(0);
    const [levelId, setLevelId] = useState<string>(() => LEVELS.find(l => l.level === settings.level)?.id || 'zero');

    const steps: { title: string; body: React.ReactNode }[] = [
        {
            title: 'Olá! 👋',
            body: (
                <div className="space-y-3 text-slate-600 dark:text-slate-300">
                    <p className="text-lg">{tr('LusoLearn помогает выучить', 'LusoLearn helps you learn')} <b>{tr('европейский португальский', 'European Portuguese')}</b> {tr('для жизни: магазин, кафе, врач, документы, разговоры с соседями.', 'for real life: shops, cafés, the doctor, paperwork, chatting with neighbours.')}</p>
                    <p>{tr('Главная идея —', 'The main idea is')} <b>{tr('интервальные повторения', 'spaced repetition')}</b>{tr(': приложение показывает слово как раз тогда, когда вы начинаете его забывать. Так слова уходят в долгую память, а занятие занимает 10–20 минут в день.', ': the app shows you a word right when you start to forget it. That\'s how words move into long-term memory — and a session takes just 10–20 minutes a day.')}</p>
                    <p className="text-sm text-slate-400">{tr('Займёт минуту: настроим темп и покажем, где что.', 'It takes a minute: we\'ll set your pace and show you around.')}</p>
                </div>
            ),
        },
        {
            title: tr('Ваш уровень', 'Your level'),
            body: (
                <div className="space-y-2">
                    <p className="mb-3 text-sm text-slate-500 dark:text-slate-400">{tr('От этого зависят примеры в упражнениях. Поменять можно в любой момент (⚙️ в «Занятии на сегодня»).', 'This decides the examples in exercises. You can change it any time (⚙️ in “Today\'s session”).')}</p>
                    {LEVELS.map(l => (
                        <Choice key={l.id} active={levelId === l.id} title={l.label} hint={l.hint}
                            onClick={() => { setLevelId(l.id); onChangeSettings({ level: l.level }); }} />
                    ))}
                </div>
            ),
        },
        {
            title: tr('Сколько новых слов в день?', 'How many new words a day?'),
            body: (
                <div className="space-y-2">
                    <p className="mb-3 text-sm text-slate-500 dark:text-slate-400">{tr('Каждое новое слово потом вернётся на повторение ещё 5–8 раз за несколько недель. Лучше меньше, но каждый день.', 'Each new word will come back for review 5–8 more times over a few weeks. Better fewer, but every day.')}</p>
                    {PACES.map(p => (
                        <Choice key={p.n} active={settings.newPerDay === p.n} title={tr(`${p.label} · ${p.n} слов`, `${p.label} · ${p.n} words`)} hint={p.time}
                            onClick={() => onChangeSettings({ newPerDay: p.n })} />
                    ))}
                </div>
            ),
        },
        {
            title: tr('Как устроен день', 'How a day works'),
            body: (
                <div className="space-y-4">
                    <p className="text-slate-600 dark:text-slate-300">{tr('На главной —', 'On the home screen —')} <b>{tr('«Занятие на сегодня»', '“Today\'s session”')}</b>{tr('. Просто нажимайте большую зелёную кнопку: она сама ведёт по шагам.', '. Just keep pressing the big green button — it walks you through the steps.')}</p>
                    <ul className="space-y-3">
                        <Point icon="🔁" title={tr('Повторить слова', 'Review words')}>{tr('Те, что пора вспомнить сегодня — самое важное.', 'The ones due today — the most important part.')}</Point>
                        <Point icon="✨" title={tr('Новые слова', 'New words')}>{tr('Небольшая порция по вашему темпу.', 'A small batch at your pace.')}</Point>
                        <Point icon="💬" title={tr('Сказать фразами', 'Say it in phrases')}>{tr('5 готовых фраз для жизни: «Queria um café, se faz favor».', '5 ready-made phrases for real life: “Queria um café, se faz favor”.')}</Point>
                        <Point icon="🔤" title={tr('Глаголы', 'Verbs')}>{tr('5 форм глаголов — через день.', '5 verb forms — every other day.')}</Point>
                        <Point icon="📖" title={tr('История (по желанию)', 'A story (optional)')}>{tr('Короткий рассказ из ваших слов — сериал «Vida em Lisboa» про жизнь в Лиссабоне с соседкой Ana. Слова, которые вы сейчас учите, встречаются в живом тексте — так они запоминаются крепче.', 'A short story made from your words — the series “Vida em Lisboa” about life in Lisbon with your neighbour Ana. The words you\'re learning appear in real text, which makes them stick better.')}</Point>
                    </ul>
                </div>
            ),
        },
        {
            title: tr('Откуда берутся слова', 'Where the words come from'),
            body: (
                <ul className="space-y-3">
                    <li className="text-sm text-slate-600 dark:text-slate-300">{tr('Вкладка «Слова» → кнопка «＋ Добавить»:', 'The “Words” tab → the “＋ Add” button:')}</li>
                    <Point icon="🎯" title={tr('«С нуля»', '“From zero”')}>{tr('Самые частые слова португальского, по порядку и с уклоном в быт. Начните отсюда: первая 1000 слов покрывает большую часть обычной речи.', 'The most frequent Portuguese words, in order, with an everyday focus. Start here: the first 1,000 words cover most everyday speech.')}</Point>
                    <Point icon="➕" title={tr('«Создать»', '“Create”')}>{tr('Свои слова: услышали в магазине — добавили. Перевод, примеры и картинку приложение сделает само.', 'Your own words: heard something in a shop — add it. The app makes the translation, examples and picture for you.')}</Point>
                    <Point icon="🎬" title={tr('Видеоуроки', 'Video lessons')}>{tr('Вставьте расшифровку видео — получите слова из него с примерами из фильма.', 'Paste a video transcript — get its words with examples from the video.')}</Point>
                    <Point icon="⏸️" title={tr('Пауза', 'Pause')}>{tr('Ненужные слова можно убрать из повторений: «Выучено» → «Выбрать» → «На паузу».', 'You can take words you don\'t need out of reviews: “Learned” → “Select” → “Pause”.')}</Point>
                </ul>
            ),
        },
        {
            title: tr('Истории', 'Stories'),
            body: (
                <div className="space-y-4">
                    <p className="text-slate-600 dark:text-slate-300">{tr('Чтение — второй способ закреплять слова. Каждая история — серия сериала', 'Reading is the second way to lock words in. Each story is an episode of the series')} <b>«Vida em Lisboa»</b>{tr(': вы недавно переехали в Лиссабон, рядом соседка Ana, кафе Sr. Manuel, рынок, трамвай 28.', ': you\'ve just moved to Lisbon, your neighbour is Ana, there\'s Sr. Manuel\'s café, the market, tram 28.')}</p>
                    <ul className="space-y-3">
                        <Point icon="🎯" title={tr('Из ваших слов', 'Made from your words')}>{tr('В текст попадают слова, которые сейчас закрепляются, а остальное написано словами, которые вы уже знаете. Сверху видно: «Вы знаете 92% слов». Сложно — кнопка «проще».', 'The text uses the words you\'re consolidating now, and the rest is written with words you already know. At the top you\'ll see “You know 92% of the words”. Too hard — tap “easier”.')}</Point>
                        <Point icon="👆" title={tr('Нажмите на слово', 'Tap a word')}>{tr('Покажется перевод, а незнакомое слово можно сразу добавить в карточки — с примером из истории. 🔊 у предложения — послушать и увидеть перевод.', 'You\'ll see its translation, and you can add an unknown word to your cards straight away — with an example from the story. 🔊 next to a sentence plays it and shows the translation.')}</Point>
                        <Point icon="❓" title={tr('Проверьте себя', 'Check yourself')}>{tr('После текста — 3 вопроса и один ответ вслух: приложение подскажет, как сказать правильнее.', 'After the text — 3 questions and one spoken answer: the app suggests how to say it better.')}</Point>
                    </ul>
                    <p className="text-sm text-slate-400">{tr('Найти: шаг «Прочитать историю» в «Занятии на сегодня» или меню → «Истории».', 'Find it: the “Read a story” step in “Today\'s session”, or menu → “Read”.')}</p>
                </div>
            ),
        },
        {
            title: tr('Как отвечать', 'How to answer'),
            body: (
                <div className="space-y-4">
                    <ul className="space-y-3">
                        <Point icon="🃏" title={tr('Карточка', 'Card')}>{tr('Вспомните ответ, нажмите на карточку — она перевернётся. На обороте перевод, примеры и место слова в частотном словаре (#115).', 'Recall the answer and tap the card — it flips over. On the back: the translation, examples and the word\'s rank in the frequency list (#115).')}</Point>
                        <Point icon="🎤" title={tr('Печатать или говорить', 'Type or speak')}>{tr('В заданиях можно напечатать ответ или сказать вслух. Говорите, сделайте паузу — приложение проверит само.', 'In exercises you can type the answer or say it aloud. Speak, pause — the app checks it by itself.')}</Point>
                        <Point icon="🗣️" title={tr('Диалоги', 'Dialogues')}>{tr('Поговорите с ИИ в бытовой сцене: кафе, аптека, рынок, Finanças. Каждая ваша фраза получит мягкую поправку. Меню → «Диалоги».', 'Talk with the AI in an everyday scene: a café, a pharmacy, the market, Finanças. Every line you say gets a gentle correction. Menu → “Speak”.')}</Point>
                        <Point icon="✅" title={tr('Честная оценка', 'Honest rating')}>{tr('«Не вспомнил», «С трудом», «Вспомнил» или «Легко». От неё зависит, когда слово вернётся. Ошибаться — нормально: так и запоминается.', '“Forgot”, “Hard”, “Remembered” or “Easy”. It decides when the word comes back. Making mistakes is fine — that\'s how you remember.')}</Point>
                    </ul>
                </div>
            ),
        },
        hasCards
            ? {
                title: tr('Всё готово!', 'All set!'),
                body: (
                    <div className="space-y-3 text-slate-600 dark:text-slate-300">
                        <p>{tr('Ваши карточки на месте. Нажмите', 'Your cards are ready. Press')} <b>{tr('«Начать»', '“Start”')}</b> {tr('в «Занятии на сегодня» — и вперёд.', 'in “Today\'s session” — and off you go.')}</p>
                        <p className="text-sm text-slate-400">{tr('Это объяснение можно открыть снова: меню → «Как это работает».', 'You can open this guide again: menu → “How it works”.')}</p>
                    </div>
                ),
            }
            : {
                title: tr('С чего начнём?', 'Where shall we start?'),
                body: (
                    <div className="space-y-3">
                        <p className="text-sm text-slate-500 dark:text-slate-400">{tr('Выберите, что вам ближе. Остальное останется доступно в меню.', 'Choose what suits you. Everything else stays available in the menu.')}</p>
                        <StartChooser onPick={choice => onFinish(choice)} />
                    </div>
                ),
            },
    ];

    const last = step === steps.length - 1;
    const current = steps[step];

    return (
        <div className="fixed inset-0 z-[80] flex items-end justify-center bg-slate-950/50 backdrop-blur-sm sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label={tr('Как устроено приложение', 'How the app works')}>
            <div className="flex max-h-[92vh] w-full max-w-lg flex-col rounded-t-3xl bg-white shadow-2xl dark:bg-slate-800 sm:rounded-3xl">
                <div className="flex items-center gap-2 px-6 pt-5">
                    {steps.map((_, i) => (
                        <span key={i} className={`h-1.5 flex-1 rounded-full transition-colors ${i <= step ? 'bg-emerald-500' : 'bg-slate-200 dark:bg-slate-700'}`} />
                    ))}
                    <button onClick={() => onFinish('dashboard')} className="ml-2 text-sm font-medium text-slate-400 hover:text-slate-600">{tr('Пропустить', 'Skip')}</button>
                </div>
                <div key={step} className="flex-1 overflow-y-auto px-6 pb-4 pt-5 animate-in fade-in slide-in-from-right-4 duration-300">
                    <div className="mb-4 flex items-start justify-between gap-3">
                        <h2 className="font-serif text-2xl font-bold text-slate-800 dark:text-white">{current.title}</h2>
                        {step === 0 && <LanguageSwitch className="flex flex-shrink-0 items-center gap-1.5 rounded-full border border-slate-200 px-3 py-1 text-sm font-medium text-slate-500 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-600 dark:text-slate-300 dark:hover:bg-slate-700" />}
                    </div>
                    {current.body}
                </div>
                <div className="flex gap-2 border-t border-slate-100 p-4 dark:border-slate-700">
                    {step > 0 && (
                        <button onClick={() => setStep(s => s - 1)} className="rounded-2xl bg-slate-100 px-5 py-3 font-bold text-slate-600 hover:bg-slate-200 dark:bg-slate-700 dark:text-slate-300">{tr('Назад', 'Back')}</button>
                    )}
                    {last && !hasCards ? (
                        <button onClick={() => onFinish('dashboard')} className="flex-1 rounded-2xl py-3 font-bold text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-700">
                            {tr('Решу позже', 'I\'ll decide later')}</button>
                    ) : (
                        <button
                            onClick={() => (last ? onFinish('dashboard') : setStep(s => s + 1))}
                            className="flex-1 rounded-2xl bg-emerald-600 py-3 font-bold text-white shadow-lg hover:bg-emerald-700"
                        >
                            {last ? tr('К занятию', 'To my session') : step === 0 ? tr('Поехали', 'Let\'s go') : tr('Дальше', 'Next')}
                        </button>
                    )}
                </div>
            </div>
        </div>
    );
};

export default Onboarding;
