"use client";

/**
 * « Réponse » d'un exercice : la Réponse de référence. Masquée tant qu'on ne la demande pas ; le
 * premier clic la fait écrire si elle n'existe pas encore (le worker s'en charge, jamais la page).
 */
import { useEffect, useState } from "react";
import { CourseMarkdown } from "@/components/courses/course-markdown";
import { Icon } from "@/components/ui/icons";
import { referenceNotice, type Reference } from "@/lib/interviews/transcript";

/** Au-delà, on dit que ça dure : l'ordinateur ou le service qui écrit est peut-être occupé. */
const SLOW_MS = 25_000;

export function ReferenceAnswer({ reference, onAsk }: { reference: Reference | undefined; onAsk: (again: boolean) => void }) {
  const writing = !reference || reference.status === "queued";
  const notice = reference ? referenceNotice(reference) : null;
  return (
    <div className="iv-ref" aria-live="polite" aria-busy={writing}>
      {reference?.body ? (
        <div key={reference.requestedAt} className="iv-ref-body">
          <CourseMarkdown source={reference.body} />
        </div>
      ) : writing ? (
        <Writing key={reference?.requestedAt ?? "asking"} />
      ) : null}
      {notice ? <p className="iv-ref-note">{notice.text}</p> : null}
      {reference?.body && writing ? <p className="iv-ref-note">Une nouvelle version s&apos;écrit.</p> : null}
      {reference && !writing && (!notice || notice.retry) ? (
        <button type="button" className="btn btn-subtle btn-sm iv-ref-again" onClick={() => onAsk(Boolean(reference.body))}>
          <Icon name="refresh" size={14} /> {reference.body && !notice ? "Écrire une autre version" : "Réessayer"}
        </button>
      ) : null}
    </div>
  );
}

function Writing() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => setSlow(true), SLOW_MS);
    return () => window.clearTimeout(t);
  }, []);
  return (
    <>
      <p className="iv-ref-note">
        {slow ? "C'est plus long que d'habitude. Tu peux quitter la page : la réponse t'attendra ici." : "Kairo écrit la réponse."}
      </p>
      <div className="iv-ref-lines" aria-hidden="true">
        <span className="sk" /><span className="sk" /><span className="sk" />
      </div>
    </>
  );
}
