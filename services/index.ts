// Re-export all services for backward compatibility
// Components can import from './services/geminiService' or './services' 

export { generateContent, callWithRetry } from './client';
export { loadAudio, playAudio, preloadAudio, preloadCachedAudio, getOrGenerateAudio, generateAudio } from './audio';
export { generateImage, getOrGenerateImage, regenerateMissingImages } from './images';
export { extractVocabulary, generateCardDetails, enrichCardPatterns } from './vocabulary';
export { generateStoryFromWords } from './stories';
export { suggestSmartSorting, type SmartSortSuggestion } from './smartSort';
