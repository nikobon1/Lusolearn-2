import React, { useEffect, useRef, useState } from 'react';
import { Flashcard } from '../types';
import { AnswerVerdict, Exercise, checkCardAnswer } from '../domain/reviewExercise';
import { useSpeechRecording } from '../hooks/useSpeechRecording';
import { BrainIcon, LoaderIcon, MicIcon, VolumeIcon } from './Icons';
import VoiceMeter from './VoiceMeter';
import { sounds } from '../lib/sounds';

import { tr } from '../lib/i18n';
export interface AnswerResult {
    verdict: AnswerVerdict;
    given: string;
    expected: string;
    /** Answer was given by voice */
    spoken?: boolean;
    /** Right word, only accents differ — counted as correct, the spelling is shown */
    accentOnly?: boolean;
}

interface Props {
    card: Flashcard;
    exercise: Exercise;
    onReveal: (result?: AnswerResult) => void;
    onPlayWord: (e: React.MouseEvent) => void;
    isPlaying: boolean;
}

const CardImage: React.FC<{ card: Flashcard; compact?: boolean }> = ({ card, compact }) => {
    // A broken link (deleted file, old storage) falls back to the placeholder instead of an empty box
    const [failed, setFailed] = React.useState(false);
    return (
        <div className={`${compact ? 'h-[32%] [@media(max-height:620px)]:hidden' : 'h-[45%]'} relative overflow-hidden bg-slate-100 dark:bg-slate-900 flex-shrink-0`}>
            {card.imageUrl && !failed ? (
                <img src={card.imageUrl} alt="" onError={() => setFailed(true)} className="w-full h-full object-cover" />
            ) : (
                <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-emerald-50 to-teal-100 dark:from-emerald-900/20 dark:to-teal-900/20">
                    <BrainIcon className="w-20 h-20 text-emerald-200 dark:text-emerald-800" />
                </div>
            )}
        </div>
    );
};

const ExerciseLabel: React.FC<{ children: React.ReactNode }> = ({ children }) => (
    <p className="mb-3 text-[11px] font-bold uppercase tracking-widest text-emerald-600 dark:text-emerald-400">{children}</p>
);

/** Text input + "check" / "don't remember" (+ optional voice answer) for production and cloze. */
/** Lowercase, no punctuation, single spaces (accents kept — speech recognition writes them correctly). */
const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}\s'-]/gu, ' ').replace(/\s+/g, ' ').trim();

const AnswerBox: React.FC<{
    expected: string;
    onReveal: (result?: AnswerResult) => void;
    allowVoice?: boolean;
}> = ({ expected, onReveal, allowVoice }) => {
    const [value, setValue] = useState('');
    const inputRef = useRef<HTMLInputElement>(null);
    const speech = useSpeechRecording();

    useEffect(() => { inputRef.current?.focus({ preventScroll: true }); }, []);

    // Keep the input visible above the on-screen keyboard (iOS overlays it; Android resizes the page)
    const keepVisible = () => {
        window.setTimeout(() => inputRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 300);
    };
    useEffect(() => {
        const vv = window.visualViewport;
        if (!vv) return;
        const onResize = () => { if (document.activeElement === inputRef.current) keepVisible(); };
        vv.addEventListener('resize', onResize);
        return () => vv.removeEventListener('resize', onResize);
    }, []);

    useEffect(() => {
        if (!speech.result) return;
        const score = speech.result.score;
        // Cloze: the learner may say just the word or the whole sentence — the word must be in it
        const said = ` ${plain(speech.result.heard)} `;
        const containsAnswer = (plain(expected).length > 0 && said.includes(` ${plain(expected)} `))
            || (expected.includes('…') && checkCardAnswer(speech.result.heard, expected).verdict === 'correct');
        const verdict: AnswerVerdict = containsAnswer || score >= 85 ? 'correct' : score >= 60 ? 'almost' : 'wrong';
        if (verdict === 'correct') sounds.success(); else if (verdict === 'almost') sounds.almost(); else sounds.error();
        onReveal({ verdict, given: speech.result.heard, expected, spoken: true });
    }, [speech.result]);

    const submit = () => {
        if (!value.trim()) return;
        const { verdict, accentOnly } = checkCardAnswer(value, expected);
        onReveal({ verdict, accentOnly, given: value.trim(), expected });
    };

    const toggleVoice = async () => {
        if (speech.isRecording) await speech.stopAndEvaluate(expected);
        else await speech.startRecording({ autoStopText: expected });
    };

    return (
        <div className="w-full max-w-sm space-y-3" onClick={e => e.stopPropagation()}>
            <div className="flex gap-2">
                <input
                    ref={inputRef}
                    value={value}
                    onChange={e => setValue(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter') submit(); }}
                    onFocus={keepVisible}
                    enterKeyHint="done"
                    placeholder={tr('Ваш ответ по-португальски', 'Your answer in Portuguese')}
                    autoComplete="off"
                    autoCapitalize="off"
                    autoCorrect="off"
                    spellCheck={false}
                    lang="pt-PT"
                    className="min-w-0 flex-1 rounded-2xl border-2 border-slate-200 bg-white px-4 py-3 text-lg text-slate-800 outline-none focus:border-emerald-500 dark:border-slate-600 dark:bg-slate-700 dark:text-white"
                />
                {allowVoice && (
                    <button
                        onClick={toggleVoice}
                        disabled={speech.isProcessing}
                        title={speech.isRecording ? tr('Остановить запись', 'Stop recording') : tr('Ответить голосом', 'Answer by voice')}
                        className={`flex h-[52px] w-[52px] flex-shrink-0 items-center justify-center rounded-2xl text-white transition-colors ${speech.isRecording ? 'bg-rose-500 animate-pulse' : speech.isProcessing ? 'bg-slate-300 dark:bg-slate-600' : 'bg-violet-600 hover:bg-violet-700'}`}
                    >
                        {speech.isProcessing ? <LoaderIcon className="h-5 w-5 animate-spin" /> : speech.isRecording ? <span className="h-4 w-4 rounded-sm bg-white" /> : <MicIcon className="h-5 w-5" />}
                    </button>
                )}
            </div>
            {(speech.isRecording || speech.isProcessing) && <VoiceMeter level={speech.level} voiceDetected={speech.voiceDetected} processing={speech.isProcessing} autoStop />}
            {allowVoice && !speech.isRecording && !speech.isProcessing && !speech.error && (
                <p className="text-center text-xs text-slate-400">{tr('Можно напечатать или сказать вслух 🎤', 'You can type or say it aloud 🎤')}</p>
            )}
            {speech.error && <p className="text-center text-sm text-rose-600 dark:text-rose-400">{speech.error}</p>}
            <div className="grid grid-cols-2 gap-2">
                <button onClick={() => onReveal()} className="rounded-2xl bg-slate-100 py-3 font-bold text-slate-600 hover:bg-slate-200 dark:bg-slate-700 dark:text-slate-300 dark:hover:bg-slate-600">
                    {tr('Не помню', 'Don\'t remember')}</button>
                <button onClick={submit} disabled={!value.trim()} className="rounded-2xl bg-emerald-600 py-3 font-bold text-white hover:bg-emerald-700 disabled:opacity-40">
                    {tr('Проверить', 'Check')}</button>
            </div>
        </div>
    );
};

/** First check of a new word: which translation is right? One tap answers. */
const ChoiceFront: React.FC<{ card: Flashcard; exercise: Extract<Exercise, { type: 'choice' }>; onReveal: (r?: AnswerResult) => void; onPlayWord: (e: React.MouseEvent) => void; isPlaying: boolean }> = ({ card, exercise, onReveal, onPlayWord, isPlaying }) => {
    const [picked, setPicked] = useState<number | null>(null);
    const pick = (i: number) => {
        if (picked !== null) return;
        setPicked(i);
        const ok = i === exercise.answer;
        if (ok) sounds.success(); else sounds.error();
        window.setTimeout(() => onReveal({ verdict: ok ? 'correct' : 'wrong', given: exercise.options[i], expected: exercise.options[exercise.answer] }), ok ? 450 : 900);
    };
    return (
        <div className="absolute inset-0 flex flex-col bg-white dark:bg-slate-800">
            <CardImage card={card} compact />
            <div className="flex flex-1 flex-col items-center justify-start overflow-y-auto p-6 text-center md:justify-center">
                <ExerciseLabel>{tr('Что значит это слово?', 'What does this word mean?')}</ExerciseLabel>
                <div className="mb-6 flex items-center gap-3">
                    <h2 className="text-3xl font-bold text-slate-800 dark:text-white">{card.originalTerm}</h2>
                    <button onClick={e => onPlayWord(e)} disabled={isPlaying} title={tr('Послушать', 'Listen')}
                        className="rounded-full border border-slate-200 p-2 text-slate-500 hover:border-emerald-200 hover:text-emerald-600 dark:border-slate-600 dark:text-slate-300">
                        {isPlaying ? <LoaderIcon className="h-5 w-5 animate-spin" /> : <VolumeIcon className="h-5 w-5" />}
                    </button>
                </div>
                <div className="grid w-full max-w-sm gap-2">
                    {exercise.options.map((o, i) => {
                        const state = picked === null ? '' : i === exercise.answer ? 'border-emerald-400 bg-emerald-50 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-200' : i === picked ? 'border-rose-400 bg-rose-50 text-rose-700 dark:bg-rose-900/30 dark:text-rose-200' : 'opacity-50';
                        return (
                            <button key={i} onClick={() => pick(i)} disabled={picked !== null}
                                className={`rounded-2xl border-2 border-slate-200 px-4 py-3 text-left font-semibold text-slate-700 transition-colors hover:border-emerald-300 dark:border-slate-600 dark:text-slate-200 ${state}`}>
                                {o}
                            </button>
                        );
                    })}
                </div>
            </div>
        </div>
    );
};

const ReviewFront: React.FC<Props> = ({ card, exercise, onReveal, onPlayWord, isPlaying }) => {
    if (exercise.type === 'production') {
        return (
            <div className="absolute inset-0 flex flex-col bg-white dark:bg-slate-800">
                <CardImage card={card} compact />
                <div className="flex flex-1 flex-col items-center justify-start overflow-y-auto p-6 text-center [@media(max-height:620px)]:pt-16 md:justify-center">
                    <ExerciseLabel>{tr('Как это по-португальски?', 'How do you say it in Portuguese?')}</ExerciseLabel>
                    <h2 className="mb-6 text-3xl font-bold text-slate-800 dark:text-white">{card.translation}</h2>
                    <AnswerBox expected={card.originalTerm} onReveal={onReveal} allowVoice />
                </div>
            </div>
        );
    }

    if (exercise.type === 'cloze') {
        return (
            <div className="absolute inset-0 flex flex-col overflow-y-auto bg-white px-6 pb-6 pt-16 dark:bg-slate-800">
                {/* Phones: content right under the top bar, so the input stays above the keyboard */}
                <div className="flex flex-1 flex-col items-center justify-start pt-2 text-center md:justify-center md:pt-0">
                    <ExerciseLabel>{tr('Вставьте пропущенное слово', 'Fill in the missing word')}</ExerciseLabel>
                    <p className="mb-3 font-serif text-2xl leading-relaxed text-slate-800 dark:text-slate-100">
                        {exercise.before}
                        <span className="mx-1 inline-block min-w-[4.5rem] border-b-2 border-emerald-500 align-baseline text-emerald-600">&nbsp;</span>
                        {exercise.after}
                    </p>
                    <p className="mb-4 text-sm text-slate-500 dark:text-slate-400">{exercise.translation}</p>
                    <p className="mb-6 rounded-xl bg-amber-50 px-3 py-1.5 text-sm text-amber-800 dark:bg-amber-900/20 dark:text-amber-300">
                        {tr('Подсказка:', 'Hint:')} {card.translation}{exercise.lemmaHint ? <> · <span className="font-semibold">{exercise.lemmaHint}</span> {tr('(нужна форма)', '(the right form is needed)')}</> : null}
                    </p>
                    <AnswerBox expected={exercise.answer} onReveal={onReveal} allowVoice />
                </div>
            </div>
        );
    }

    if (exercise.type === 'choice') {
        return <ChoiceFront card={card} exercise={exercise} onReveal={onReveal} onPlayWord={onPlayWord} isPlaying={isPlaying} />;
    }

    // Recognition: Portuguese word, translation hidden
    return (
        <div className="absolute inset-0 flex cursor-pointer flex-col bg-white dark:bg-slate-800" onClick={() => onReveal()}>
            <CardImage card={card} />
            <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
                <ExerciseLabel>{tr('Вспомните перевод', 'Recall the translation')}</ExerciseLabel>
                <div className="mb-2 flex items-center gap-3">
                    <h2 className="text-4xl font-bold text-slate-800 dark:text-white">{card.originalTerm}</h2>
                    <button
                        onClick={e => { e.stopPropagation(); onPlayWord(e); }}
                        disabled={isPlaying}
                        className="rounded-full border border-slate-200 p-2 text-slate-500 hover:border-emerald-200 hover:text-emerald-600 dark:border-slate-600 dark:text-slate-300"
                        title={tr('Послушать', 'Listen')}
                    >
                        {isPlaying ? <LoaderIcon className="h-5 w-5 animate-spin" /> : <VolumeIcon className="h-5 w-5" />}
                    </button>
                </div>
                <p className="mt-6 text-xs uppercase tracking-widest text-slate-400 dark:text-slate-500">{tr('Нажмите, чтобы проверить', 'Tap to check')}</p>
            </div>
        </div>
    );
};

export default ReviewFront;
