"use client";

/** Le compte rendu : un petit panneau à droite de la fiche, discret (choix de Ben du 14/12). */
import { useState } from "react";
import { Fold } from "@/components/ui/fold";
import type { Summary, SummaryItem, Transcript } from "@/lib/interviews/transcript";

/** Ce que le panneau montre sans qu'on le demande. */
const SHOWN = 3;

const PARTS: [keyof Summary, string | null][] = [["points", null], ["next", "Suite"], ["open", "En suspens"]];

export function SummaryCard({ transcripts }: { transcripts: Transcript[] }) {
  const [all, setAll] = useState(false);
  const parts = PARTS.map(([key, title]) => ({ key, title, items: transcripts.flatMap((t) => t.summary[key]) })).filter((p) => p.items.length > 0);
  if (parts.length === 0) return null;
  const [head, ...rest] = parts;
  const shown = head.items.slice(0, SHOWN);
  const more = head.items.slice(SHOWN);
  return (
    <section className="dcard iv-sum" aria-labelledby="iv-sum-h" data-all={all ? "" : undefined}>
      <h2 id="iv-sum-h">Compte rendu</h2>
      <Part title={head.title} items={shown} />
      {more.length || rest.length ? (
        <>
          <Fold open={all}>
            {more.length ? <Part title={null} items={more} /> : null}
            {rest.map((p) => <Part key={p.key} title={p.title} items={p.items} />)}
          </Fold>
          <button type="button" className="btn btn-subtle btn-sm" aria-expanded={all} onClick={() => setAll(!all)}>
            {all ? "Réduire" : "Tout lire"}
          </button>
        </>
      ) : null}
    </section>
  );
}

function Part({ title, items }: { title: string | null; items: SummaryItem[] }) {
  return (
    <div className="iv-sum-part">
      {title ? <h3>{title}</h3> : null}
      <ul>{items.map((it, i) => <li key={i}>{it.text}</li>)}</ul>
    </div>
  );
}
