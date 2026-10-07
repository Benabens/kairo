/** Valeurs posées au build (build.mjs) : jamais lues ailleurs que dans le service worker et le panneau. */
declare const __KAIRO_API_BASE__: string;
declare const __KAIRO_VERSION__: string;

/** Seul hôte de Kairo auquel l'extension parle (spec § 10). */
export const API_BASE: string = __KAIRO_API_BASE__;
export const VERSION: string = __KAIRO_VERSION__;
