"use client";

/**
 * La dictée de la Discussion (refonte du 02/11) : la reconnaissance vocale DU NAVIGATEUR (Web Speech
 * API), quand elle existe. Kairo ne reçoit jamais l'audio : seulement le texte, que la personne relit
 * dans le champ avant de l'envoyer.
 *
 * Où va la voix, dit avant le premier usage :
 *   - le navigateur sait reconnaître SUR l'appareil (`SpeechRecognition.available({ processLocally })`,
 *     Chrome récent, la langue installée) : rien ne quitte l'appareil ;
 *   - sinon, la reconnaissance du navigateur passe par son service en ligne (Google pour Chrome, Apple
 *     pour Safari) : la personne le lit et choisit « Dicter quand même » (retenu sur cet appareil) ;
 *   - pas d'API du tout (Firefox) : pas de bouton, le champ texte reste.
 */
import { useCallback, useEffect, useRef, useState } from "react";

interface RecognitionResult {
  isFinal: boolean;
  0: { transcript: string };
}
interface RecognitionEvent {
  resultIndex: number;
  results: ArrayLike<RecognitionResult>;
}
interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  processLocally?: boolean;
  onresult: ((e: RecognitionEvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type RecognitionCtor = (new () => Recognition) & {
  available?: (o: { langs: string[]; processLocally: boolean }) => Promise<string>;
};

const CONSENT_KEY = "kairo:dictee-en-ligne";

function ctor(): RecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function readConsent(): boolean {
  try {
    return window.localStorage.getItem(CONSENT_KEY) === "oui";
  } catch {
    return false;
  }
}

export type DictationWhere = "local" | "online" | null;

const ERRORS: Record<string, string> = {
  "not-allowed": "Le micro est refusé à Kairo : autorise-le dans les réglages du navigateur, ou écris ta réponse.",
  "service-not-allowed": "La dictée est bloquée par le navigateur : écris ta réponse.",
  "no-speech": "Je n'ai rien entendu. Réessaie, plus près du micro.",
  "audio-capture": "Aucun micro trouvé : écris ta réponse.",
  network: "La dictée n'a pas pu joindre le service vocal du navigateur : écris ta réponse.",
  "language-not-supported": "La dictée en français n'est pas disponible dans ce navigateur : écris ta réponse.",
};

export function useDictation(onFinal: (text: string) => void, lang = "fr-FR") {
  const [supported, setSupported] = useState(false);
  const [where, setWhere] = useState<DictationWhere>(null);
  const [consented, setConsented] = useState(false);
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState("");
  const [error, setError] = useState<string | null>(null);
  const rec = useRef<Recognition | null>(null);
  const final = useRef(onFinal);
  final.current = onFinal;

  useEffect(() => {
    const C = ctor();
    setSupported(Boolean(C));
    setConsented(readConsent());
    if (!C) return;
    let live = true;
    // Reconnaissance sur l'appareil : seulement si le navigateur dit qu'elle est prête pour cette langue.
    const check = C.available ? C.available({ langs: [lang], processLocally: true }).catch(() => "unavailable") : Promise.resolve("unavailable");
    void check.then((state) => live && setWhere(state === "available" ? "local" : "online"));
    return () => {
      live = false;
      rec.current?.abort();
    };
  }, [lang]);

  /** « Dicter quand même » : la personne a lu que sa voix passe par le service du navigateur. */
  const consent = useCallback(() => {
    try {
      window.localStorage.setItem(CONSENT_KEY, "oui");
    } catch {
      /* stockage fermé : l'accord vaut pour cette page */
    }
    setConsented(true);
  }, []);

  const stop = useCallback(() => {
    rec.current?.stop();
  }, []);

  /** `agreed` : la personne vient d'accepter, dans ce même clic (l'état n'a pas encore suivi). */
  const start = useCallback((agreed = false) => {
    const C = ctor();
    if (!C || listening) return;
    if (where !== "local" && !consented && !agreed) return;
    setError(null);
    const r = new C();
    r.lang = lang;
    r.continuous = true;
    r.interimResults = true;
    if (where === "local") r.processLocally = true;
    r.onresult = (e) => {
      let partial = "";
      for (let i = e.resultIndex; i < e.results.length; i += 1) {
        const res = e.results[i];
        if (res.isFinal) final.current(res[0].transcript.trim());
        else partial += res[0].transcript;
      }
      setInterim(partial);
    };
    r.onerror = (e) => {
      if (e.error !== "aborted") setError(ERRORS[e.error] ?? "La dictée s'est arrêtée : écris ta réponse, ou réessaie.");
    };
    r.onend = () => {
      setListening(false);
      setInterim("");
      rec.current = null;
    };
    rec.current = r;
    try {
      r.start();
      setListening(true);
    } catch {
      setError("La dictée n'a pas pu démarrer : écris ta réponse, ou réessaie.");
    }
  }, [lang, listening, where, consented]);

  return { supported, where, consented, consent, listening, interim, error, start, stop };
}
