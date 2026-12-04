import React, { useEffect, useRef, useState } from 'react';
import { MicIcon, VolumeIcon, XIcon, LoaderIcon } from './Icons';
import { playAudio, loadAudio } from '../services/geminiService';
import { useSpeechRecording } from '../hooks/useSpeechRecording';
import VoiceMeter from './VoiceMeter';
import { sounds } from '../lib/sounds';
import { tr } from '../lib/i18n';
import { useBackHandler } from '../lib/backStack';

export interface PronunciationItem {
    text: string;
    /** Translation or hint shown under the phrase */
    sub?: string;
}

interface Props {
    items: PronunciationItem[];
    start?: number;
    onClose: () => void;
    /** 'absolute' inside a card, 'fixed' over the whole screen */
    position?: 'absolute' | 'fixed';
}

/** Say a word/phrase, get it recognised and scored. Several items → «Следующая →» goes through them. */
const PronunciationModal: React.FC<Props> = ({ items, start = 0, onClose, position = 'fixed' }) => {
    const [index, setIndex] = useState(Math.min(start, Math.max(items.length - 1, 0)));
    const [listening, setListening] = useState(false);
    const speech = useSpeechRecording();
    const item = items[index];
    const text = item?.text || '';

    const resetRef = useRef(speech.reset);
    resetRef.current = speech.reset;
    useEffect(() => () => resetRef.current(), []);

    // Sound for the result
    useEffect(() => {
        if (!speech.result) return;
        if (speech.result.isCorrect) sounds.success();
        else if (speech.result.score >= 45) sounds.almost();
        else sounds.error();
    }, [speech.result]);

    const close = () => { speech.reset(); onClose(); };
    useBackHandler('pronunciation', close);
    const goTo = (i: number) => { speech.reset(); setIndex(i); };
    const listen = async () => {
        if (listening) return;
        setListening(true);
        try { await loadAudio(text); await playAudio(text, 0.75); } catch { /* audio unavailable */ } finally { setListening(false); }
    };

    if (!item) return null;
    const isLast = index >= items.length - 1;

    return (
        <div
            className={`${position} inset-0 ${position === "fixed" ? "z-[80]" : "z-50"} bg-black/40 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200`}
            onClick={(e) => { e.stopPropagation(); close(); }}
        >
            <div
                className="bg-white dark:bg-slate-800 w-full max-w-md p-6 rounded-3xl shadow-2xl animate-in zoom-in-95 duration-300 border border-slate-100 dark:border-slate-700 max-h-full overflow-y-auto"
                onClick={(e) => e.stopPropagation()}
            >
                {/* Header */}
                <div className="flex justify-between items-center mb-6">
                    <div className="flex items-center gap-2">
                        <MicIcon className="w-6 h-6 text-violet-600 dark:text-violet-400" />
                        <h3 className="text-lg font-bold text-slate-800 dark:text-white">{tr('Практика произношения', 'Pronunciation practice')}</h3>
                        {items.length > 1 && <span className="text-sm font-bold text-slate-400">{index + 1}/{items.length}</span>}
                    </div>
                    <button
                        onClick={close}
                        className="p-2 bg-slate-100 dark:bg-slate-700 rounded-full hover:bg-slate-200 dark:hover:bg-slate-600 text-slate-500 dark:text-slate-400"
                    >
                        <XIcon className="w-5 h-5" />
                    </button>
                </div>

                {/* Target Text */}
                <div className="p-4 bg-slate-50 dark:bg-slate-700/50 rounded-2xl mb-6 text-center">
                    <p className="text-xs text-slate-400 dark:text-slate-500 mb-2 uppercase tracking-wide">{tr('Произнесите:', 'Say:')}</p>
                    <p className="text-2xl font-bold text-slate-800 dark:text-white">{text}</p>
                    {item.sub && <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">{item.sub}</p>}
                </div>

                {/* Recording Controls */}
                <div className="flex flex-col items-center gap-4">
                    {!speech.result && !speech.error && (
                        <button
                            onClick={async () => {
                                if (speech.isRecording) await speech.stopAndEvaluate(text);
                                else await speech.startRecording({ autoStopText: text });
                            }}
                            disabled={speech.isProcessing}
                            className={`w-24 h-24 rounded-full flex items-center justify-center transition-all shadow-lg ${speech.isRecording
                                ? 'bg-rose-500 hover:bg-rose-600 animate-pulse'
                                : speech.isProcessing
                                    ? 'bg-slate-300 dark:bg-slate-600 cursor-wait'
                                    : 'bg-violet-600 hover:bg-violet-700'
                                }`}
                        >
                            {speech.isProcessing ? (
                                <LoaderIcon className="w-10 h-10 text-white animate-spin" />
                            ) : speech.isRecording ? (
                                <div className="w-8 h-8 bg-white rounded-md" />
                            ) : (
                                <MicIcon className="w-10 h-10 text-white" />
                            )}
                        </button>
                    )}

                    {(speech.isRecording || speech.isProcessing) && (
                        <VoiceMeter level={speech.level} voiceDetected={speech.voiceDetected} processing={speech.isProcessing} autoStop />
                    )}

                    {speech.error && (
                        <div className="w-full p-4 bg-rose-50 dark:bg-rose-900/20 rounded-2xl text-center">
                            <p className="text-rose-600 dark:text-rose-400 mb-3">{speech.error}</p>
                            <button
                                onClick={() => speech.reset()}
                                className="px-4 py-2 bg-rose-100 dark:bg-rose-800/30 text-rose-700 dark:text-rose-300 rounded-xl font-medium hover:bg-rose-200 dark:hover:bg-rose-800/50"
                            >
                                {tr('Попробовать снова', 'Try again')}</button>
                        </div>
                    )}

                    {speech.result && (
                        <div className="w-full space-y-4">
                            <div className={`p-4 rounded-2xl text-center ${speech.result.isCorrect
                                ? 'bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-100 dark:border-emerald-800/30'
                                : 'bg-amber-50 dark:bg-amber-900/20 border border-amber-100 dark:border-amber-800/30'
                                }`}>
                                <div className="text-4xl mb-2">
                                    {speech.result.score >= 90 ? '🎉' : speech.result.score >= 70 ? '👍' : speech.result.score >= 50 ? '🔄' : '🎯'}
                                </div>
                                <p className={`text-lg font-bold ${speech.result.isCorrect ? 'text-emerald-700 dark:text-emerald-300' : 'text-amber-700 dark:text-amber-300'}`}>
                                    {speech.result.feedback}
                                </p>
                                <p className="text-2xl font-bold mt-2 text-slate-800 dark:text-white">{speech.result.score}%</p>
                            </div>

                            <div className="p-3 bg-slate-100 dark:bg-slate-700 rounded-xl">
                                <p className="text-xs text-slate-400 dark:text-slate-500 mb-1">{tr('Распознано:', 'Recognised:')}</p>
                                <p className="text-slate-700 dark:text-slate-200 font-medium">"{speech.result.heard}"</p>
                            </div>

                            {speech.recordingUrl && (
                                <button
                                    onClick={() => speech.playRecording()}
                                    className="w-full py-3 flex items-center justify-center gap-2 bg-indigo-100 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300 rounded-xl font-bold hover:bg-indigo-200 dark:hover:bg-indigo-900/50 transition-colors"
                                >
                                    {tr('🎧 Послушать свою запись', '🎧 Play your recording')}</button>
                            )}

                            <div className="flex gap-2">
                                <button
                                    onClick={() => speech.reset()}
                                    className="flex-1 py-3 bg-violet-100 dark:bg-violet-900/30 text-violet-700 dark:text-violet-300 rounded-xl font-bold hover:bg-violet-200 dark:hover:bg-violet-900/50 transition-colors"
                                >
                                    {tr('Ещё раз', 'Again')}</button>
                                {items.length > 1 && (
                                    <button
                                        onClick={() => (isLast ? close() : goTo(index + 1))}
                                        className="flex-1 py-3 bg-violet-600 text-white rounded-xl font-bold hover:bg-violet-700 transition-colors"
                                    >
                                        {isLast ? tr('Готово', 'Done') : tr('Следующая →', 'Next →')}</button>
                                )}
                            </div>
                        </div>
                    )}
                </div>

                {!speech.isRecording && !speech.isProcessing && (
                    <div className="mt-4 flex gap-2">
                        <button
                            onClick={listen}
                            className="flex-1 py-3 flex items-center justify-center gap-2 bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 rounded-xl font-medium hover:bg-slate-200 dark:hover:bg-slate-600 transition-colors"
                        >
                            {listening ? <LoaderIcon className="w-5 h-5 animate-spin" /> : <VolumeIcon className="w-5 h-5" />} {tr('Послушать произношение', 'Listen to the pronunciation')}</button>
                        {items.length > 1 && !speech.result && !isLast && (
                            <button
                                onClick={() => goTo(index + 1)}
                                className="px-4 py-3 rounded-xl font-medium text-slate-500 bg-slate-100 dark:bg-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-600"
                                title={tr('Пропустить', 'Skip')}
                            >
                                →</button>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
};

export default PronunciationModal;
