/** Image type from the first bytes of base64 data (newer Gemini image models return JPEG, older PNG). */
export const imageMime = (base64: string): { mime: string; ext: string } => {
    if (base64.startsWith('/9j/')) return { mime: 'image/jpeg', ext: 'jpg' };
    if (base64.startsWith('UklGR')) return { mime: 'image/webp', ext: 'webp' };
    return { mime: 'image/png', ext: 'png' };
};
