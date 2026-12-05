import React, { useState, useRef, useEffect, useMemo } from 'react';
import { LoaderIcon, CameraIcon, PlusIcon, SparklesIcon, BrainIcon } from './Icons';
import { extractVocabulary } from '../services/geminiService';
import { buildFlashcard } from '../services/cardFactory';
import { describeAiError } from '../services/client';
import { Flashcard, VocabularyItem, Folder } from '../types';
import { notifyError } from '../lib/notifications';

import { tr } from '../lib/i18n';
import { useFrequencyRanks } from '../hooks/useFrequencyRanks';
import { normalizeTerm } from '../shared/wordKeys';
const TRIVIA_FACTS = [
    { title: tr('Лиссабон старше Рима', 'Lisbon is older than Rome'), text: tr('Столица Португалии на 4 века старше Рима. Это одна из старейших столиц Европы.', 'Portugal\'s capital is about four centuries older than Rome — one of the oldest capitals in Europe.') },
    { title: tr('Звучание языка', 'How it sounds'), text: tr('Европейский португальский часто сравнивают со славянскими языками из-за сильной редукции гласных и шипящих звуков.', 'European Portuguese is often compared to Slavic languages because of its heavily reduced vowels and “sh” sounds.') },
    { title: tr('Азулежу', 'Azulejos'), text: tr('Знаменитая португальская плитка \'azulejo\' пришла не из Европы, а имеет арабские корни (от слова \'az-zulayj\' — полированный камень).', 'The famous Portuguese tiles, \'azulejos\', have Arabic roots: from \'az-zulayj\', “polished stone”.') },
    { title: tr('Самый длинный мост', 'The longest bridge'), text: tr('Мост Васко да Гама в Лиссабоне — самый длинный мост в Европе (17,2 км).', 'The Vasco da Gama Bridge in Lisbon is one of the longest bridges in Europe (17.2 km).') },
    { title: tr('Ту vs Восэ', 'Tu vs Você'), text: tr('В Португалии \'Tu\' используется только с близкими. С незнакомцами используют \'Você\' или вообще опускают местоимение, используя форму 3-го лица.', 'In Portugal \'tu\' is only for people you\'re close to. With strangers people use \'você\' or drop the pronoun and use the third-person form.') },
    { title: tr('Кофе', 'Coffee'), text: tr('Португальцы пьют \'bica\' (эспрессо) по 3-5 раз в день. Это важная часть социальной жизни.', 'The Portuguese drink a \'bica\' (espresso) three to five times a day — it\'s a big part of social life.') },
    { title: tr('Фаду', 'Fado'), text: tr('Португальский музыкальный жанр Фаду внесен в список культурного наследия ЮНЕСКО. Это песни о судьбе и тоске (saudade).', 'Fado, Portugal\'s musical genre, is on UNESCO\'s heritage list. Its songs are about fate and longing (saudade).') },
    { title: tr('Окончание -ão', 'The -ão ending'), text: tr('Носовое окончание \'-ão\' — кошмар для иностранцев, но оно делает язык невероятно мелодичным.', 'The nasal \'-ão\' ending is a nightmare for foreigners, but it makes the language wonderfully melodic.') },
    { title: tr('Пробка', 'Cork'), text: tr('Португалия производит около 50% всей пробки в мире. Пробковые дубы охраняются законом.', 'Portugal produces about half of the world\'s cork. Cork oaks are protected by law.') },
    { title: tr('Старейший союз', 'The oldest alliance'), text: tr('Союз между Португалией и Англией (1373 год) считается старейшим действующим дипломатическим альянсом в мире.', 'The alliance between Portugal and England (1373) is considered the oldest diplomatic alliance still in force.') },
    { title: tr('Бакаляу', 'Bacalhau'), text: tr('Говорят, у португальцев есть 365 рецептов приготовления трески (bacalhau) — по одному на каждый день года.', 'They say the Portuguese have 365 ways to cook salt cod (bacalhau) — one for every day of the year.') },
    { title: tr('Книжный магазин', 'The bookshop'), text: tr('Livraria Bertrand в Лиссабоне — старейший действующий книжный магазин в мире, открытый в 1732 году.', 'Livraria Bertrand in Lisbon, opened in 1732, is the oldest operating bookshop in the world.') },
    { title: tr('Зеленое вино', 'Green wine'), text: tr('Vinho Verde (\'зеленое вино\') существует только в Португалии. Название означает, что вино молодое, а не цвет напитка.', 'Vinho Verde (“green wine”) only exists in Portugal. The name means the wine is young, not that it\'s green.') },
    { title: tr('Западный край', 'The western edge'), text: tr('Мыс Рока (Cabo da Roca) — самая западная точка континентальной Европы.', 'Cabo da Roca is the westernmost point of mainland Europe.') },
    { title: tr('Сладости', 'Sweets'), text: tr('Большинство португальских десертов создали монахини. Они использовали яичные желтки, оставшиеся после накрахмаливания ряс белками.', 'Most Portuguese desserts were created by nuns, who used the egg yolks left over after starching habits with egg whites.') },
    { title: tr('Паштел-де-ната', 'Pastel de nata'), text: tr('Рецепт знаменитых пирожных из Белема держится в строжайшем секрете с 1837 года.', 'The recipe for the famous custard tarts from Belém has been a closely guarded secret since 1837.') },
    { title: tr('Обед — это святое', 'Lunch is sacred'), text: tr('Обед в Португалии часто длится 1.5–2 часа. Обсуждать дела во время еды не принято, время для наслаждения.', 'Lunch in Portugal often lasts 1.5–2 hours. Talking business over food isn\'t the done thing — it\'s time to enjoy.') },
    { title: tr('Имена', 'Names'), text: tr('В Португалии существует официальный список разрешенных имен. Назвать ребенка нестандартным именем очень сложно.', 'Portugal has an official list of approved first names. Giving a child an unusual name is very hard.') },
    { title: tr('Тротуар', 'The pavement'), text: tr('Calçada Portuguesa — традиционная мостовая из черно-белых камней, выложенных узорами. Красиво, но скользко в дождь!', 'Calçada portuguesa is the traditional black-and-white stone pavement laid in patterns. Beautiful, but slippery in the rain!') },
    { title: tr('Европейский vs Бразильский', 'European vs Brazilian'), text: tr('Европейский вариант более \'закрытый\' и быстрый. Бразильцы часто говорят, что не понимают португальцев без субтитров.', 'The European variety sounds more “closed” and faster. Brazilians often say they can\'t understand the Portuguese without subtitles.') },
    { title: tr('Жестикуляция', 'Gestures'), text: tr('Потирание мочки уха в Португалии означает, что еда очень вкусная.', 'Rubbing your earlobe in Portugal means the food is delicious.') },
    { title: tr('Галисийский язык', 'Galician'), text: tr('Португальский и галисийский (на севере Испании) имеют общие корни и очень похожи.', 'Portuguese and Galician (spoken in north-western Spain) share their roots and are very similar.') },
    { title: tr('Полгода лета', 'Half a year of summer'), text: tr('В регионе Алгарве солнце светит более 3000 часов в год — это один из самых солнечных регионов Европы.', 'The Algarve gets over 3,000 hours of sunshine a year — one of the sunniest regions in Europe.') },
    { title: tr('Серфинг', 'Surfing'), text: tr('В Назаре фиксируют самые большие волны в мире. Сюда едут серферы-экстремалы со всей планеты.', 'Nazaré has some of the biggest waves ever recorded. Big-wave surfers come from all over the world.') },
    { title: tr('Всегда \'Bom dia\'', 'Always \'Bom dia\''), text: tr('Приветствовать продавцов, водителей и прохожих — обязательная часть этикета.', 'Greeting shop assistants, drivers and passers-by is an essential part of etiquette.') },
    { title: tr('Кофе \'Шею\'', 'A \'cheio\' coffee'), text: tr('Если вы хотите полную чашку кофе, просите \'café cheio\', иначе вам нальют классическую половину.', 'If you want a full cup of coffee, ask for a \'café cheio\' — otherwise you\'ll get the classic half cup.') },
    { title: tr('Саудаде', 'Saudade'), text: tr('Слово \'Saudade\' непереводимо. Это смесь тоски, ностальгии, любви и ощущения утраты чего-то дорогого.', '\'Saudade\' is untranslatable: a mix of longing, nostalgia, love and the sense of having lost something dear.') },
    { title: tr('Желтый трамвай', 'The yellow tram'), text: tr('Трамвай №28 в Лиссабоне — не просто транспорт, а символ города, проходящий через самые старые районы.', 'Tram 28 in Lisbon isn\'t just transport — it\'s a symbol of the city, running through the oldest neighbourhoods.') },
    { title: tr('Фатима', 'Fátima'), text: tr('Город Фатима — одно из главных мест паломничества католиков в мире.', 'The town of Fátima is one of the world\'s major Catholic pilgrimage sites.') },
    { title: tr('Университет Коимбры', 'University of Coimbra'), text: tr('Один из старейших университетов Европы. Студенты до сих пор носят черные мантии (как в Гарри Поттере).', 'One of the oldest universities in Europe. Students still wear black capes (yes, like in Harry Potter).') },
    { title: tr('Портвейн', 'Port wine'), text: tr('Настоящий портвейн производится только в долине реки Дору на севере Португалии.', 'Real port wine is only made in the Douro valley in northern Portugal.') },
    { title: tr('Мадейра', 'Madeira'), text: tr('На Мадейре есть уникальный лес Лаурисилва, сохранившийся с третичного периода.', 'Madeira has the unique Laurisilva forest, which has survived since the Tertiary period.') },
    { title: tr('Океанариум', 'The Oceanarium'), text: tr('Лиссабонский океанариум — один из крупнейших в мире и лучший в Европе.', 'Lisbon\'s Oceanarium is one of the largest in the world and often called the best in Europe.') },
    { title: tr('Поздний ужин', 'Late dinner'), text: tr('Ужинать садятся поздно, часто после 20:00 или даже 21:00.', 'People sit down to dinner late, often after 8 or even 9 pm.') },
    { title: tr('Хлеб', 'Bread'), text: tr('Хлеб подают к каждому приему пищи. Отказаться от корзинки с хлебом в ресторане — нормально, если не хотите платить.', 'Bread is served with every meal. Turning down the bread basket in a restaurant is fine if you don\'t want to pay for it.') },
    { title: tr('Рыба', 'Fish'), text: tr('Португальцы потребляют больше всего рыбы на душу населения в ЕС.', 'The Portuguese eat more fish per person than anyone else in the EU.') },
    { title: tr('Гвоздики', 'Carnations'), text: tr('Революция 1974 года названа \'Революцией гвоздик\', так как прошла практически бескровно.', 'The 1974 revolution is called the “Carnation Revolution” because it was almost bloodless.') },
    { title: tr('Лузофония', 'Lusophony'), text: tr('Португальский — официальный язык в 9 странах на 4 континентах.', 'Portuguese is an official language in 9 countries on 4 continents.') },
    { title: tr('Шипящий S', 'The hissing S'), text: tr('В конце слога буква S читается как \'ш\'. Именно это придает речи характерное звучание.', 'At the end of a syllable, S sounds like “sh”. That\'s what gives the language its typical sound.') },
    { title: tr('Нет слова \'Стоп\'', 'No \'Stop\' sign'), text: tr('На дорожных знаках в Португалии написано \'PARE\', а не \'STOP\'.', 'Road signs in Portugal say \'PARE\', not \'STOP\'.') },
    { title: tr('Семья', 'Family'), text: tr('Воскресные обеды с большой семьей — нерушимая традиция для многих португальцев.', 'Sunday lunch with the extended family is a sacred tradition for many Portuguese.') }
];

interface Props {
    onCardsCreated: (cards: Flashcard[]) => void;
    onCancel: () => void;
    folders: Folder[];
    onCreateFolder?: (folder: Folder) => void;
    /** Existing cards and words marked as known — skipped when picking words */
    cards?: Flashcard[];
    knownKeys?: Set<string>;
}

const MAX_WORDS = 50;

const Creator: React.FC<Props> = ({ onCardsCreated, onCancel, folders, onCreateFolder, cards = [], knownKeys }) => {
    const ranks = useFrequencyRanks();
    const [skippedKnown, setSkippedKnown] = useState(0);
    const [step, setStep] = useState<'input' | 'selection' | 'generating'>('input');
    const [mode, setMode] = useState<'text' | 'image'>('text');
    const [textInput, setTextInput] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    const [loadingStatus, setLoadingStatus] = useState('');
    const [selectedImage, setSelectedImage] = useState<string | null>(null);
    const [wordCount, setWordCount] = useState(5);

    // Organization
    const [selectedFolderId, setSelectedFolderId] = useState<string>('default');
    const [tagsInput, setTagsInput] = useState('');
    const [suggestedNewFolder, setSuggestedNewFolder] = useState<{ id: string; name: string } | null>(null);

    const [extractedItems, setExtractedItems] = useState<VocabularyItem[]>([]);
    const [selectedItems, setSelectedItems] = useState<Set<number>>(new Set());
    const fileInputRef = useRef<HTMLInputElement>(null);
    const isMounted = useRef(true);

    // Gamification state - Start with a random fact
    const [currentFactIndex, setCurrentFactIndex] = useState(() => Math.floor(Math.random() * TRIVIA_FACTS.length));

    // Deduplicate folders by name to prevent repeated options in dropdown
    const uniqueFolders = useMemo(() => {
        const seen = new Set<string>();
        return folders.filter(f => {
            const isDuplicate = seen.has(f.name);
            seen.add(f.name);
            return !isDuplicate;
        });
    }, [folders]);

    useEffect(() => {
        isMounted.current = true;
        return () => { isMounted.current = false; };
    }, []);

    // Rotate trivia facts
    useEffect(() => {
        let interval: any;
        if (step === 'generating') {
            interval = setInterval(() => {
                setCurrentFactIndex(prev => (prev + 1) % TRIVIA_FACTS.length);
            }, 6000); // 6 seconds per fact
        }
        return () => clearInterval(interval);
    }, [step]);

    const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (file) {
            const reader = new FileReader();
            reader.onloadend = () => {
                setSelectedImage(reader.result as string);
            };
            reader.readAsDataURL(file);
        }
    };

    const handleAnalyze = async () => {
        if (mode === 'text' && !textInput.trim()) return;
        if (mode === 'image' && !selectedImage) return;

        setIsLoading(true);
        setLoadingStatus(tr(`Анализируем и ищем топ ${wordCount} слов...`, `Analysing and picking the top ${wordCount} words...`));
        try {
            let result;
            // Words the learner already has: cards + «знаю» from the frequency path
            const haveKeys = new Set<string>([...cards.map(c => normalizeTerm(c.originalTerm)), ...(knownKeys ?? [])]);
            // Ask for a few extra: some may still turn out to be known and get filtered out below
            const ask = Math.min(MAX_WORDS + 10, wordCount + Math.max(3, Math.ceil(wordCount * 0.3)));

            if (mode === 'image' && selectedImage) {
                const base64Data = selectedImage.split(',')[1];
                const mimeType = selectedImage.split(';')[0].split(':')[1];
                result = await extractVocabulary({ imageBase64: base64Data, mimeType }, 'image', ask);
            } else {
                // Tell the AI which known words occur in the text (exact word forms)
                const tokens = new Set(textInput.toLowerCase().split(/[^a-zà-ÿ-]+/i).filter(Boolean));
                const avoid = [...haveKeys].filter(k => k.split(' ').every(w => tokens.has(w)));
                result = await extractVocabulary(textInput, 'text', ask, avoid);
            }

            // Filter invalid, already known and repeated items; most frequent first; trim to the asked number
            const seenKeys = new Set<string>();
            const valid = (result.items || []).filter(item => item && item.word && item.translation);
            const fresh = valid.filter(item => {
                const key = normalizeTerm(item.word);
                if (haveKeys.has(key) || seenKeys.has(key)) return false;
                seenKeys.add(key);
                return true;
            });
            const rankOf = (item: VocabularyItem) => ranks?.get(normalizeTerm(item.word)) ?? Infinity;
            const items = fresh
                .map((item, i) => ({ item, i }))
                .sort((a, b) => (rankOf(a.item) - rankOf(b.item)) || a.i - b.i)
                .map(x => x.item)
                .slice(0, wordCount);
            setSkippedKnown(valid.filter(item => haveKeys.has(normalizeTerm(item.word))).length);
            const suggestedFolder = result.suggestedFolder;

            if (isMounted.current) {
                setExtractedItems(items);
                const initialSet = new Set<number>();
                items.forEach((_, i) => initialSet.add(i));
                setSelectedItems(initialSet);

                // Auto-select or suggest folder based on AI
                if (suggestedFolder) {
                    // Find existing folder with similar name
                    const existingFolder = folders.find(f =>
                        f.name.toLowerCase() === suggestedFolder.toLowerCase()
                    );
                    if (existingFolder) {
                        setSelectedFolderId(existingFolder.id);
                    } else {
                        // Create new folder with suggested name
                        const newFolderId = `folder-${Date.now()}`;
                        setSuggestedNewFolder({ id: newFolderId, name: suggestedFolder });
                        setSelectedFolderId(newFolderId);
                    }
                }

                setStep('selection');
            }
        } catch (error) {
            console.error("Analysis error:", error);
            notifyError(describeAiError(error, tr('Не удалось проанализировать. Попробуйте ещё раз.', 'Couldn\'t analyse it. Please try again.')), 8000);
        } finally {
            if (isMounted.current) setIsLoading(false);
        }
    };

    const toggleSelection = (index: number) => {
        const newSet = new Set(selectedItems);
        if (newSet.has(index)) newSet.delete(index);
        else newSet.add(index);
        setSelectedItems(newSet);
    };

    const handleGenerateCards = async () => {
        if (selectedItems.size === 0) return;

        setStep('generating');
        setIsLoading(true);

        // Create new folder if suggested by AI
        let finalFolderId = selectedFolderId;
        if (suggestedNewFolder && onCreateFolder) {
            const newFolder: Folder = {
                id: suggestedNewFolder.id,
                name: suggestedNewFolder.name,
                createdAt: Date.now()
            };
            onCreateFolder(newFolder);
            finalFolderId = suggestedNewFolder.id;
        }

        const newCards: Flashcard[] = [];
        const indices = Array.from(selectedItems);
        const tags = tagsInput.split(',').map(t => t.trim()).filter(Boolean);

        try {
            for (let i = 0; i < indices.length; i++) {
                if (!isMounted.current) break;

                const index = indices[i];
                const item = extractedItems[index];

                // Dynamic status update
                const actions = [tr('Рисуем иллюстрацию...', 'Drawing the picture...'), tr('Сочиняем примеры...', 'Writing examples...'), tr('Подбираем грамматику...', 'Adding grammar notes...'), tr('Записываем озвучку...', 'Recording audio...')];
                setLoadingStatus(`${actions[i % actions.length]} (${i + 1}/${indices.length})`);

                const card = await buildFlashcard(item.word, item.translation, { folderIds: [finalFolderId], tags });
                newCards.push(card);
            }

            if (isMounted.current) {
                onCardsCreated(newCards);
            }
        } catch (error) {
            console.error(error);
            notifyError(describeAiError(error, tr('Ошибка при генерации. Часть карточек могла быть не сохранена.', 'Something went wrong while generating. Some cards may not have been saved.')), 8000);
            if (newCards.length > 0 && isMounted.current) {
                onCardsCreated(newCards);
            } else if (isMounted.current) {
                setStep('selection');
            }
        } finally {
            if (isMounted.current) setIsLoading(false);
        }
    };

    // Progress percentage
    const progressPercent = selectedItems.size > 0
        ? Math.min(100, Math.round((TRIVIA_FACTS.length / selectedItems.size) * 100)) // Fake progress for demo, in reality we'd track i
        : 0;

    return (
        <div className="flex flex-col h-full bg-white dark:bg-slate-800 transition-colors">
            <div className="p-4 border-b border-slate-100 dark:border-slate-700 flex justify-between items-center bg-white dark:bg-slate-800 sticky top-0 z-10">
                <h2 className="text-lg font-bold text-slate-800 dark:text-white">{tr('Новые карточки', 'New cards')}</h2>
                {step !== 'generating' && (
                    <button onClick={onCancel} className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200">{tr('Отмена', 'Cancel')}</button>
                )}
            </div>

            <div className="flex-1 p-6 overflow-y-auto">

                {/* STEP 1: INPUT */}
                {step === 'input' && (
                    <>
                        <div className="flex gap-2 mb-6 p-1 bg-slate-100 dark:bg-slate-700 rounded-lg">
                            <button
                                onClick={() => setMode('text')}
                                className={`flex-1 py-2 rounded-md text-sm font-medium transition-all ${mode === 'text' ? 'bg-white dark:bg-slate-600 shadow-sm text-emerald-600 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'}`}
                            >
                                {tr('Текст', 'Text')}</button>
                            <button
                                onClick={() => setMode('image')}
                                className={`flex-1 py-2 rounded-md text-sm font-medium transition-all ${mode === 'image' ? 'bg-white dark:bg-slate-600 shadow-sm text-emerald-600 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'}`}
                            >
                                {tr('Фото', 'Photo')}</button>
                        </div>

                        <div className="mb-6 space-y-4 border p-4 rounded-xl border-slate-100 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-700/30">
                            <div>
                                <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 uppercase mb-1">{tr('Сколько слов найти?', 'How many words to find?')}</label>
                                <div className="flex items-center gap-3">
                                    <input
                                        type="range"
                                        min="1"
                                        max={MAX_WORDS}
                                        value={wordCount}
                                        onChange={(e) => setWordCount(parseInt(e.target.value))}
                                        className="flex-1 accent-emerald-600"
                                    />
                                    <span className="font-bold text-slate-800 dark:text-white w-8 text-center">{wordCount}</span>
                                </div>
                            </div>

                            <div>
                                <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 uppercase mb-1">{tr('Папка', 'Folder')}</label>
                                <select
                                    value={selectedFolderId}
                                    onChange={(e) => setSelectedFolderId(e.target.value)}
                                    className="w-full p-2 rounded border border-slate-200 dark:border-slate-600 text-sm bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-emerald-500 outline-none"
                                >
                                    <option value="default">{tr('Без категории', 'Uncategorised')}</option>
                                    {uniqueFolders.map(f => (
                                        <option key={f.id} value={f.id}>{f.name}</option>
                                    ))}
                                </select>
                            </div>

                            <div>
                                <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 uppercase mb-1">{tr('Теги (через запятую)', 'Tags (comma-separated)')}</label>
                                <input
                                    type="text"
                                    value={tagsInput}
                                    onChange={(e) => setTagsInput(e.target.value)}
                                    placeholder={tr('еда, глаголы, путешествия', 'food, verbs, travel')}
                                    className="w-full p-2 rounded border border-slate-200 dark:border-slate-600 text-sm bg-white dark:bg-slate-800 text-slate-900 dark:text-white placeholder-slate-400 focus:ring-2 focus:ring-emerald-500 outline-none"
                                />
                            </div>
                        </div>

                        {mode === 'text' ? (
                            <div className="space-y-4">
                                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300">{tr('Текст для анализа', 'Text to analyse')}</label>
                                <textarea
                                    value={textInput}
                                    onChange={(e) => setTextInput(e.target.value)}
                                    placeholder={tr('Вставьте текст, фразу или даже одно слово — ИИ найдет перевод и создаст контекст для изучения...', 'Paste a text, a phrase or even one word — the AI will find the translation and build context for learning...')}
                                    className="w-full h-32 p-4 border border-slate-200 dark:border-slate-600 rounded-xl focus:ring-2 focus:ring-emerald-500 outline-none resize-none text-sm bg-white dark:bg-slate-800 text-slate-900 dark:text-white placeholder-slate-400"
                                />
                            </div>
                        ) : (
                            <div className="space-y-4">
                                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300">{tr('Загрузить фото', 'Upload a photo')}</label>
                                <div
                                    onClick={() => fileInputRef.current?.click()}
                                    className="border-2 border-dashed border-slate-300 dark:border-slate-600 rounded-xl h-48 flex flex-col items-center justify-center cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors relative overflow-hidden bg-white dark:bg-slate-800"
                                >
                                    {selectedImage ? (
                                        <img src={selectedImage} alt="Preview" className="w-full h-full object-contain" />
                                    ) : (
                                        <>
                                            <CameraIcon className="w-12 h-12 text-slate-300 dark:text-slate-500 mb-2" />
                                            <p className="text-slate-500 dark:text-slate-400 text-sm">{tr('Нажмите для загрузки', 'Tap to upload')}</p>
                                        </>
                                    )}
                                    <input ref={fileInputRef} type="file" accept="image/*" className="hidden" onChange={handleImageUpload} />
                                </div>
                            </div>
                        )}

                        <div className="mt-6">
                            <button
                                onClick={handleAnalyze}
                                disabled={isLoading || (mode === 'text' && !textInput) || (mode === 'image' && !selectedImage)}
                                className="w-full py-3.5 bg-emerald-600 text-white font-bold rounded-xl shadow-lg shadow-emerald-200 dark:shadow-emerald-900/30 disabled:opacity-50 flex items-center justify-center gap-2 hover:bg-emerald-700"
                            >
                                {isLoading ? <LoaderIcon className="animate-spin w-5 h-5" /> : tr('Анализировать', 'Analyse')}
                            </button>
                            {isLoading && <p className="text-center text-xs text-slate-500 mt-2">{loadingStatus}</p>}
                        </div>
                    </>
                )}

                {/* STEP 2: SELECTION */}
                {step === 'selection' && (
                    <div>
                        <h3 className="font-bold text-slate-800 dark:text-white mb-1">{tr('Найдено слов:', 'Words found:')} {extractedItems.length}</h3>
                        <p className="mb-4 text-xs text-slate-400">
                            {tr('Самые частотные — сверху. ', 'Most common words first. ')}
                            {skippedKnown > 0 && tr(`Пропущено слов, которые у вас уже есть: ${skippedKnown}.`, `Skipped words you already have: ${skippedKnown}.`)}</p>
                        {extractedItems.length === 0 && (
                            <p className="mb-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-800 dark:bg-amber-900/20 dark:text-amber-300">{tr('Новых слов не нашлось — похоже, все полезные слова из этого текста у вас уже есть.', 'No new words found — looks like you already have all the useful words from this text.')}</p>
                        )}

                        {/* AI Suggested Folder */}
                        <div className="mb-4 p-3 rounded-lg bg-violet-50 dark:bg-violet-900/20 border border-violet-200 dark:border-violet-800">
                            <p className="text-sm text-violet-700 dark:text-violet-300">
                                <span className="font-medium">{tr('📁 Папка:', '📁 Folder:')}</span>{' '}
                                <strong>
                                    {suggestedNewFolder
                                        ? suggestedNewFolder.name + tr(' (создастся автоматически)', ' (will be created automatically)')
                                        : (selectedFolderId === 'default' ? tr('Без категории', 'Uncategorised') : folders.find(f => f.id === selectedFolderId)?.name)
                                    }
                                </strong>
                            </p>
                        </div>
                        <div className="space-y-2">
                            {extractedItems.map((item, idx) => (
                                <div
                                    key={idx}
                                    onClick={() => toggleSelection(idx)}
                                    className={`p-3 rounded-lg border cursor-pointer flex items-start gap-3 transition-all ${selectedItems.has(idx) ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-900/30' : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700'}`}
                                >
                                    <div className={`w-5 h-5 rounded border flex items-center justify-center mt-0.5 ${selectedItems.has(idx) ? 'bg-emerald-500 border-emerald-500 text-white' : 'border-slate-300 dark:border-slate-500'}`}>
                                        {selectedItems.has(idx) && <PlusIcon className="w-3 h-3 rotate-45" />}
                                    </div>
                                    <div className="min-w-0 flex-1">
                                        <p className="font-bold text-slate-800 dark:text-white">{item.word} <span className="font-normal text-slate-500 dark:text-slate-400">- {item.translation}</span></p>
                                        <p className="text-xs text-slate-400 dark:text-slate-500 mt-1">{item.context}</p>
                                    </div>
                                    {(() => {
                                        const r = ranks?.get(normalizeTerm(item.word));
                                        return r
                                            ? <span title={tr('Место в частотном словаре', 'Rank in the frequency list')} className={`flex-shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-bold ${r <= 500 ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300' : 'bg-slate-100 text-slate-500 dark:bg-slate-700 dark:text-slate-300'}`}>№{r}</span>
                                            : <span title={tr('Нет в топ-1650 частотных слов', 'Not in the top 1650 words')} className="flex-shrink-0 rounded-md bg-slate-50 px-1.5 py-0.5 text-[11px] text-slate-400 dark:bg-slate-700/50">{tr('редкое', 'rare')}</span>;
                                    })()}
                                </div>
                            ))}
                        </div>
                        <div className="mt-6 sticky bottom-0 bg-white dark:bg-slate-800 pt-4">
                            <button
                                onClick={handleGenerateCards}
                                disabled={selectedItems.size === 0}
                                className="w-full py-3.5 bg-emerald-600 text-white font-bold rounded-xl shadow-lg shadow-emerald-200 dark:shadow-emerald-900/30 disabled:opacity-50 hover:bg-emerald-700"
                            >
                                {tr('Создать карточки (', 'Create cards (')}{selectedItems.size})
                            </button>
                        </div>
                    </div>
                )}

                {/* STEP 3: GENERATING WITH GAMIFICATION */}
                {step === 'generating' && (
                    <div className="h-full flex flex-col items-center justify-center relative">

                        {/* Visual Animation */}
                        <div className="relative mb-10 w-32 h-32">
                            <div className="absolute inset-0 border-4 border-slate-100 dark:border-slate-700 rounded-full"></div>
                            <div className="absolute inset-0 border-4 border-emerald-500 rounded-full border-t-transparent animate-spin"></div>
                            <div className="absolute inset-0 flex items-center justify-center">
                                <SparklesIcon className="w-10 h-10 text-emerald-600 dark:text-emerald-400 animate-pulse" />
                            </div>
                        </div>

                        {/* Status Text */}
                        <h3 className="text-xl font-bold text-slate-800 dark:text-white mb-2">{loadingStatus}</h3>
                        <p className="text-slate-400 dark:text-slate-500 text-sm mb-8">{tr('ИИ создает контент для вас...', 'The AI is creating content for you...')}</p>

                        {/* Trivia Card */}
                        <div className="w-full max-w-sm bg-indigo-50 dark:bg-indigo-900/20 border border-indigo-100 dark:border-indigo-800 rounded-2xl p-6 relative overflow-hidden animate-in fade-in slide-in-from-bottom duration-700">
                            <div className="absolute top-0 right-0 p-4 opacity-10">
                                <BrainIcon className="w-24 h-24 text-indigo-900 dark:text-indigo-100" />
                            </div>

                            <div className="relative z-10">
                                <div className="flex items-center gap-2 mb-3 text-indigo-700 dark:text-indigo-300">
                                    <span className="bg-indigo-200 dark:bg-indigo-800 text-indigo-800 dark:text-indigo-200 text-[10px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wider">{tr('Факт дня', 'Fact of the day')}</span>
                                </div>
                                <h4 className="font-bold text-slate-800 dark:text-white mb-2 text-lg">
                                    {TRIVIA_FACTS[currentFactIndex].title}
                                </h4>
                                <p className="text-slate-600 dark:text-slate-300 text-sm leading-relaxed">
                                    {TRIVIA_FACTS[currentFactIndex].text}
                                </p>
                            </div>

                            {/* Progress dots for facts */}
                            <div className="flex gap-1 mt-4 justify-center">
                                {TRIVIA_FACTS.map((_, i) => (
                                    // Only show 5 dots centered around current
                                    (i >= currentFactIndex - 2 && i <= currentFactIndex + 2) ? (
                                        <div
                                            key={i}
                                            className={`w-1.5 h-1.5 rounded-full transition-colors ${i === currentFactIndex ? 'bg-indigo-500 dark:bg-indigo-400' : 'bg-indigo-200 dark:bg-indigo-800'}`}
                                        />
                                    ) : null
                                ))}
                            </div>
                        </div>
                    </div>
                )}

            </div>
        </div>
    );
};

export default Creator;
