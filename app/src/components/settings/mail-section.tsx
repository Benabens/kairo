"use client";

/**
 * Réglages › Courrier : « Connecter Gmail » (migration 177), le même bouton que dans Courrier.
 * L'état de la boîte est lu à l'ouverture (jamais le jeton).
 */
import Link from "next/link";
import { useEffect, useState } from "react";
import { GmailConnect } from "@/components/mail/gmail-connect";
import { fetchGmailState } from "@/lib/mail-actions";
import type { GmailState } from "@/lib/mail-gmail";
import { useTakePreload } from "./preload";

export function MailSection() {
  const [state, setState] = useState<GmailState | null>(null);
  const takePreload = useTakePreload("gmail");
  useEffect(() => {
    let live = true;
    (takePreload() ?? fetchGmailState()).then(
      (s) => live && setState(s),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [takePreload]);
  return (
    <section className="set-sect" id="courrier">
      <h2>Courrier</h2>
      <p className="set-intro">
        Kairo suit les réponses des employeurs et retrouve les candidatures que tu n&apos;as pas saisies. Tout se passe dans{" "}
        <Link className="tlink" href="/courrier">
          Courrier
        </Link>
        .
      </p>
      {state ? <GmailConnect state={state} /> : <p className="dim">Chargement…</p>}
    </section>
  );
}
