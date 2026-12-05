import { logger } from "../lib/logger";

import { tr } from '../lib/i18n';
export interface GeminiGenerateRequest {
    model: string;
    contents: unknown;
    config?: unknown;
}

export interface GeminiGenerateResponse {
    text?: string | null;
    inlineData?: { mimeType?: string; data: string } | null;
}

export const generateContent = async (request: GeminiGenerateRequest): Promise<GeminiGenerateResponse> => {
    const response = await fetch('/api/gemini', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
    });

    const payload = await response.json().catch(() => null);
    if (!response.ok) {
        const message = payload?.error || `Gemini proxy error (${response.status})`;
        const error = new Error(message) as Error & { status?: number; code?: number };
        error.status = response.status;
        throw error;
    }

    return payload as GeminiGenerateResponse;
};

export async function callWithRetry<T>(fn: () => Promise<T>, retries = 3, delay = 2000): Promise<T> {
    try {
        return await fn();
    } catch (error: unknown) {
        const err = error as { status?: number; code?: number; message?: string };
        const isRateLimit = err?.status === 429 ||
            err?.code === 429 ||
            (err?.message && (
                err.message.includes('429') ||
                err.message.includes('quota') ||
                err.message.includes('exhausted')
            ));

        // A spend cap or a daily limit won't lift in a few seconds — don't retry
        if (retries > 0 && isRateLimit && !isSpendCapError(error) && !isDailyQuotaError(error)) {
            logger.warn(`Rate limit hit (429). Retrying in ${delay}ms... (${retries} left)`);
            await new Promise(resolve => setTimeout(resolve, delay));
            return callWithRetry(fn, retries - 1, delay * 2);
        }
        throw error;
    }
}


/** A per-day request limit of a model is used up (resets the next day) */
export const isDailyQuotaError = (error: unknown): boolean => {
    const msg = ((error as { message?: string })?.message || '').toLowerCase();
    return msg.includes('per_day') || msg.includes('perday') || msg.includes('per day');
};

/** The project's monthly spend cap (set in AI Studio → Spend) is reached — not the credit balance. */
export const isSpendCapError = (error: unknown): boolean => {
    const msg = ((error as { message?: string })?.message || '').toLowerCase();
    return msg.includes('spending cap') || msg.includes('spend cap') || msg.includes('spend-cap');
};

/** True when the AI service is unavailable for account reasons (billing, credits, key) — retrying won't help. */
export const isAiAccountError = (error: unknown): boolean => {
    const err = error as { status?: number; message?: string };
    const msg = (err?.message || '').toLowerCase();
    return err?.status === 401 || err?.status === 402 || err?.status === 403 ||
        msg.includes('prepayment credits') || msg.includes('billing') || msg.includes('api key not valid') ||
        msg.includes('permission_denied') || isSpendCapError(error);
};

/** Human-readable Russian explanation of an AI request failure. */
export const describeAiError = (error: unknown, fallback = tr('Не удалось выполнить запрос к ИИ. Попробуйте ещё раз.', 'The AI request failed. Please try again.')): string => {
    const err = error as { status?: number; message?: string };
    const msg = (err?.message || '').toLowerCase();
    if (isSpendCapError(error)) {
        return tr('Достигнут месячный лимит расходов на Gemini, который задан в настройках проекта (это не баланс). Поднимите лимит в AI Studio: ai.studio/spend.', 'The monthly Gemini spending cap set in the project settings has been reached (this is not the balance). Raise the cap in AI Studio: ai.studio/spend.');
    }
    if (err?.status === 402 || msg.includes('prepayment credits')) {
        return tr('Закончился предоплаченный баланс Gemini. Пополните его в AI Studio (ai.studio/projects → Billing).', 'The prepaid Gemini balance has run out. Top it up in AI Studio (ai.studio/projects → Billing).');
    }
    if (msg.includes('billing') || msg.includes('outstanding balance')) {
        return tr('Google заблокировал Gemini из-за проблемы с оплатой. Проверьте биллинг в AI Studio / Google Cloud.', 'Google blocked Gemini because of a billing problem. Check billing in AI Studio / Google Cloud.');
    }
    if (err?.status === 401 || err?.status === 403 || msg.includes('api key not valid') || msg.includes('missing gemini_api_key')) {
        return tr('Нет доступа к Gemini: проверьте ключ GEMINI_API_KEY в настройках Vercel.', 'No access to Gemini: check the GEMINI_API_KEY in the Vercel settings.');
    }
    if (err?.status === 429 || msg.includes('quota') || msg.includes('exhausted')) {
        return tr('Превышен лимит запросов к Gemini. Подождите минуту и попробуйте снова.', 'Too many requests to Gemini. Wait a minute and try again.');
    }
    if (err?.status === 503 || msg.includes('overloaded') || msg.includes('unavailable')) {
        return tr('Gemini сейчас перегружен. Попробуйте чуть позже.', 'Gemini is overloaded right now. Please try a bit later.');
    }
    return fallback;
};
