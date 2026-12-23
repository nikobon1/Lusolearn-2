/// <reference types="vite-plugin-pwa/react" />
/// <reference types="vite-plugin-pwa/info" />

declare module '*?raw' {
    const content: string;
    export default content;
}
