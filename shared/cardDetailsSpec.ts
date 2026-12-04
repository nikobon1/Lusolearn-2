import { MODELS, thinkingFor } from './models.js';
/**
 * Request spec for generating a study card's details with Gemini.
 * Shared by the browser (services/vocabulary.ts) and the /api/word server function,
 * so cards are generated the same way everywhere.
 */

export const CARD_DETAILS_MODEL = MODELS.text;

export const buildCardDetailsRequest = (word: string, meaning?: string, explanationLang: 'Russian' | 'English' = 'Russian') => {
    const verbFormsSchema = {
        type: 'object',
        properties: {
            eu: { type: 'string' },
            tu: { type: 'string' },
            ele: { type: 'string' },
            nos: { type: 'string' },
            eles: { type: 'string' }
        },
        required: ["eu", "tu", "ele", "nos", "eles"]
    };

    const detailSchema = {
        type: 'object',
        properties: {
            definition: { type: 'string' },
            grammarNotes: { type: 'string' },
            visualPrompt: { type: 'string' },
            frequency: {
                type: 'string',
                enum: ["Top 500", "Top 1000", "Top 3000", "Top 5000", "10000+"]
            },
            conjugation: {
                type: 'object',
                properties: {
                    isVerb: { type: 'boolean' },
                    tenses: {
                        type: 'object',
                        properties: {
                            presente: verbFormsSchema,
                            perfeito: verbFormsSchema,
                            imperfeito: verbFormsSchema,
                            futuro: verbFormsSchema
                        }
                    }
                },
                required: ["isVerb"]
            },
            examples: {
                type: 'array',
                minItems: 2,
                maxItems: 2,
                items: {
                    type: 'object',
                    properties: {
                        level: { type: 'string', enum: ["A1", "A2", "B1", "B2"] },
                        sentence: { type: 'string' },
                        translation: { type: 'string' },
                        patterns: {
                            type: 'array',
                            items: {
                                type: 'object',
                                properties: {
                                    target: { type: 'string' },
                                    explanation: { type: 'string' }
                                },
                                required: ["target", "explanation"]
                            }
                        }
                    },
                    required: ["level", "sentence", "translation"]
                }
            }
        },
        required: ["definition", "grammarNotes", "examples", "visualPrompt", "conjugation"]
    };

    const systemInstruction = `
    Create a study card for: "${word}".
    Target: European Portuguese.
    Output Language for explanations: ${explanationLang}.

    Requirements:
    1. Definition in simple PT.
    2. Exactly 2 examples: one simple A1 sentence (level "A1") and one richer, natural B1 sentence (level "B1"). Both use the word in the same meaning.
    3. Visual prompt: in English, one short sentence describing WHAT to draw for this word: one concrete object or one simple action with a clear main subject.
       Describe only the content, not the art style (the style is added separately).
       Example for "o pão": "a loaf of bread on a cutting board"; for "sentar-se": "a man in the middle of sitting down on a chair".
    3a. For abstract words, describe a simple everyday situation that makes the meaning obvious.
    3b. Never ask for text, letters or signs in the picture.
    4. Grammar notes in ${explanationLang}.
    5. Frequency rank estimate.
    6. Conjugation if verb (Present, Perf, Imperf, Future).
      `;

    return {
        model: CARD_DETAILS_MODEL,
        contents: {
            parts: [{
                text: meaning
                    ? `Generate details for "${word}" in the meaning «${meaning}» (${explanationLang}). All examples and the definition must use this meaning.`
                    : `Generate details for "${word}"`,
            }],
        },
        config: {
            systemInstruction,
            responseMimeType: 'application/json',
            responseSchema: detailSchema,
            ...thinkingFor(CARD_DETAILS_MODEL),
        },
    };
};
