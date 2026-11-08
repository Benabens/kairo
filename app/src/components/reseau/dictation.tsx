"use client";

/**
 * Note vocale de la Capture (retour de Ben du 02/11) : dicter au lieu de taper. La reconnaissance
 * vocale du NAVIGATEUR (API Web Speech) transcrit pendant qu'on parle ; le texte s'ajoute à la note,
 * qui part ensuite par le chemin habituel (« Lire la note ») : rien ne change à la lecture, au
 * routage propriétaire / comptes publics, ni aux garde-fous (`docs/LLM-ROUTING.md`).
 * Kairo ne reçoit jamais de son et n'appelle aucun service de transcription : aucun coût, la même
 * règle pour tous les comptes. Le son est traité par le service vocal du navigateur (Google pour
 * Chrome, Apple pour Safari) : la ligne sous le bouton le dit. Navigateur sans cette API
 * (Firefox) : pas de bouton, jamais un bouton qui ne marche pas.
 */
import { useEffect, useId, useRef, useState } from "react";
import { Icon } from "@/components/ui/icons";

interface SpeechAlternative {
  transcript: string;
}
interface SpeechResult {
  isFinal: boolean;
  0: SpeechAlternative;
}
interface SpeechEvent {
  resultIndex: number;
  results: ArrayLike<SpeechResult>;
}
/** Le sous-ensemble de `SpeechRecognition` qu'on lit (absent des types DOM de TypeScript). */
interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: SpeechEvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
}
type RecognitionCtor = new () => Recognition;

function recognitionCtor(): RecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/** Ce qu'on dit d'une erreur du navigateur : quoi, et comment s'en sortir. */
const ERRORS: Record<string, string> = {
  "not-allowed": "Micro refusé : autorise-le pour Kairo dans les réglages du navigateur, puis réessaie.",
  "service-not-allowed": "La dictée est désactivée dans ce navigateur : tape ta note.",
  "audio-capture": "Aucun micro trouvé : branche-en un, ou tape ta note.",
  network: "Dictée impossible hors connexion : ton navigateur transcrit en ligne.",
  "no-speech": "Rien entendu : réessaie en parlant près du micro.",
  "language-not-supported": "Ton navigateur ne sait pas transcrire le français : tape ta note.",
};

export function DictationButton({ onText, disabled = false }: { onText: (text: string) => void; disabled?: boolean }) {
  // Lu après le premier rendu : le serveur ne sait pas ce que le navigateur sait faire.
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState("");
  const [status, setStatus] = useState("");
  const rec = useRef<Recognition | null>(null);
  const heard = useRef(0);
  const failed = useRef(false);
  const onTextRef = useRef(onText);
  onTextRef.current = onText;
  const hintId = useId();

  useEffect(() => {
    setSupported(recognitionCtor() !== null);
    return () => rec.current?.abort();
  }, []);

  if (!supported) return null;

  function start() {
    const Ctor = recognitionCtor();
    if (!Ctor) return;
    const r = new Ctor();
    r.lang = "fr-FR";
    r.continuous = true;
    r.interimResults = true;
    heard.current = 0;
    failed.current = false;
    r.onresult = (e) => {
      let live = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        const text = res[0].transcript.trim();
        if (!text) continue;
        if (res.isFinal) {
          heard.current += 1;
          onTextRef.current(text);
        } else {
          live += (live ? " " : "") + text;
        }
      }
      setInterim(live);
    };
    r.onerror = (e) => {
      if (e.error === "aborted") return;
      failed.current = true;
      setStatus(ERRORS[e.error] ?? "La dictée s'est arrêtée : réessaie.");
    };
    r.onend = () => {
      rec.current = null;
      setListening(false);
      setInterim("");
      if (!failed.current) setStatus(heard.current > 0 ? "Dictée ajoutée à la note : relis-la, puis « Lire la note »." : "");
    };
    try {
      r.start();
    } catch {
      setStatus("La dictée n'a pas pu démarrer : réessaie.");
      return;
    }
    rec.current = r;
    setListening(true);
    setStatus("Je t'écoute. Parle, puis « Arrêter ».");
  }

  function stop() {
    // `stop` (pas `abort`) : le navigateur rend d'abord ce qu'il était en train de transcrire.
    rec.current?.stop();
  }

  return (
    <div className="cap-dict">
      <button
        type="button"
        className={`btn btn-ghost cap-mic${listening ? " on" : ""}`}
        aria-describedby={hintId}
        title="Ta voix est transcrite par ton navigateur ; Kairo ne reçoit que le texte."
        disabled={disabled && !listening}
        onClick={listening ? stop : start}
        onKeyDown={(e) => {
          if (e.key === "Escape" && listening) {
            e.preventDefault();
            stop();
          }
        }}
      >
        {listening ? <span className="cap-rec" aria-hidden="true" /> : <Icon name="mic" size={15} />}
        {listening ? "Arrêter" : "Dicter"}
      </button>
      {/* La ligne existe toujours (zone annoncée, description du bouton) ; elle ne prend de place qu'en parlant. */}
      <p className={`cap-dict-line${status || interim ? " on" : ""}`} id={hintId}>
        <span className="sr-only">Ta voix est transcrite par ton navigateur ; Kairo ne reçoit que le texte. </span>
        <span role="status">{status}</span>
        {interim ? <span className="cap-interim" aria-hidden="true"> {interim}…</span> : null}
      </p>
    </div>
  );
}
