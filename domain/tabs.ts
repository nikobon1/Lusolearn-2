import { ViewState } from '../types';

/** The four bottom tabs. Every screen belongs to one of them. */
export type TabId = 'today' | 'words' | 'practice' | 'progress';

export const TAB_ROOT: Record<TabId, ViewState> = {
    today: ViewState.Dashboard,
    words: ViewState.Words,
    practice: ViewState.Practice,
    progress: ViewState.Progress,
};

const WORDS_VIEWS = [ViewState.Words, ViewState.Frequency, ViewState.Create, ViewState.Lessons];
const PRACTICE_VIEWS = [ViewState.Practice, ViewState.Phrases, ViewState.Conjugation, ViewState.Dialogues, ViewState.StoryList, ViewState.Story];

export const tabOf = (view: ViewState): TabId => {
    if (WORDS_VIEWS.includes(view)) return 'words';
    if (PRACTICE_VIEWS.includes(view)) return 'practice';
    if (view === ViewState.Progress) return 'progress';
    return 'today';
};

/** Where the Android back gesture leads: a story → the list, a section → its tab, a tab → «Сегодня». */
export const parentView = (view: ViewState): ViewState => {
    if (view === ViewState.Story) return ViewState.StoryList;
    const root = TAB_ROOT[tabOf(view)];
    return root === view ? ViewState.Dashboard : root;
};
