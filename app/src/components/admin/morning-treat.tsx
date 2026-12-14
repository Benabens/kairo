"use client";

import Link from "next/link";
import { useRef, useState, useTransition } from "react";
import { replayJobAction } from "@/app/admin/actions";
import type { TreatItem } from "@/lib/admin/morning";
import { ADMIN_HREF } from "@/lib/admin/nav";
import { AdminState } from "./block-state";

/** Le temps de lire « Remis en file. » avant que la ligne quitte la file. */
const DONE_PAUSE_MS = 900;
/** = --t-med : la sortie de la ligne (admin.css › .adm-treat-row.is-leaving). */
const LEAVE_MS = 190;

function ReplayAction({ jobId, onDone }: { jobId: string; onDone: () => void }) {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  if (result?.ok) {
    return (
      <span className="adm-done" role="status">
        {result.message}
      </span>
    );
  }
  return (
    <span className="adm-replay">
      <button
        type="button"
        className="btn btn-ghost btn-sm"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await replayJobAction(jobId);
            setResult(r);
            if (r.ok) window.setTimeout(onDone, DONE_PAUSE_MS);
          })
        }
      >
        {pending ? "Remise en file…" : "Rejouer"}
      </button>
      {result ? (
        <span className="adm-error" role="alert">
          {result.message}
        </span>
      ) : null}
    </span>
  );
}

/**
 * « À traiter » : une ligne par sujet, son geste à droite. Un travail rejoué quitte la file (190 ms,
 * sans glissement si le mouvement est réduit) ; vide, la file le dit, avec l'heure du relevé. `unread` : une
 * des listes qui nomment les comptes ou les travaux n'a pas pu être lue ; la file ne dit alors jamais
 * « Rien à traiter », elle dit ce qu'elle n'a pas pu lire.
 */
export function MorningTreat({ items, readAt, readTime, unread = null }: { items: TreatItem[]; readAt: string; readTime: string; unread?: string | null }) {
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const [leaving, setLeaving] = useState<ReadonlySet<string>>(new Set());
  const heading = useRef<HTMLHeadingElement>(null);
  const visible = items.filter((i) => !gone.has(i.key));

  const leave = (key: string) => {
    setLeaving((s) => new Set(s).add(key));
    window.setTimeout(() => {
      setGone((s) => new Set(s).add(key));
      // Le bouton pressé disparaît avec sa ligne : le focus revient au titre de la file, pas à <body>.
      heading.current?.focus();
    }, LEAVE_MS);
  };

  return (
    <section className="adm-am-sect" aria-labelledby="adm-treat-h">
      <div className="adm-am-head">
        <h2 id="adm-treat-h" ref={heading} tabIndex={-1}>
          À traiter
        </h2>
        {visible.length ? <span className="adm-count-n">{visible.length}</span> : null}
      </div>
      {visible.length === 0 ? (
        unread ? null : (
          <AdminState kind="empty">
            Rien à traiter. Relevé à <time dateTime={readAt}>{readTime}</time>.
          </AdminState>
        )
      ) : (
        <ul className="adm-treat">
          {visible.map((item) => (
            <li key={item.key} className={`adm-treat-row${leaving.has(item.key) ? " is-leaving" : ""}`}>
              <span className={`adm-treat-topic is-${item.tone}`}>{item.topic}</span>
              <div className="adm-treat-text">
                <p className="adm-treat-title">{item.title}</p>
                <p className="adm-treat-detail">{item.detail}</p>
              </div>
              <div className="adm-treat-do">
                {item.action.kind === "replay" ? (
                  <ReplayAction jobId={item.action.jobId} onDone={() => leave(item.key)} />
                ) : (
                  <Link href={item.action.href} className="btn btn-ghost btn-sm">
                    {item.action.label}
                  </Link>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {unread ? <AdminState kind="failed">{unread}</AdminState> : null}
      <p className="adm-support">
        <span className="adm-support-k">Support</span>
        <span>Les messages du formulaire « Un souci, une idée ? » arrivent dans ta boîte Gmail.</span>
        <Link href={ADMIN_HREF.support}>Ouvrir Support</Link>
      </p>
    </section>
  );
}
