"use client";

/**
 * Page Capture (entrée de sidebar, décision de Ben 28/09) : la note en vrac à
 * gauche, l'historique des dernières captures à droite, chaque ligne ouvrant
 * la fiche du contact. `n` (partout) et ⌘K « Noter une rencontre » y mènent ;
 * `?text=` préremplit la note (« Capture sur ce contact », partage).
 * Au téléphone, /capture sert la version légère hors shell (next.config.ts).
 */
import { useCallback, useEffect, useState, type CSSProperties } from "react";
import { useSearchParams } from "next/navigation";
import { openOnKey, useEntrance } from "@/components/ui/atoms";
import { fetchCaptureHistory } from "@/lib/reseau/actions";
import type { CaptureHistoryItem } from "@/lib/reseau/capture";
import { shortDate } from "@/lib/reseau/dates";
import { todayIso } from "@/lib/reseau/labels";
import { selectContact, useNetworkState, useNetworkStore } from "@/lib/reseau/store";
import { useAppState } from "@/lib/store";
import { CaptureFlow } from "./capture-flow";
import { Avatar } from "./ui";

export function CaptureWorkspace() {
  // La lecture par l'IA de la Capture est réservée au propriétaire (api/reseau/extract).
  const { owner } = useAppState();
  const params = useSearchParams();
  const store = useNetworkStore();
  const net = useNetworkState();
  const entering = useEntrance();
  const today = todayIso();
  const seed = params.get("text") ?? "";
  const [history, setHistory] = useState<CaptureHistoryItem[] | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);

  const loadHistory = useCallback(async () => {
    const r = await fetchCaptureHistory(20).catch((err: unknown) => ({ ok: false as const, error: String(err) }));
    if (r.ok) {
      setHistory(r.items);
      setHistoryError(null);
    } else {
      setHistoryError(r.error);
    }
  }, []);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  return (
    <div className="scroll">
      <main className="inbox capw">
        <div className="inbox-head">
          <h1>Capture</h1>
          <p className="page-sum">
            {owner
              ? "Une note en vrac : l'IA propose la fiche, tu relis et tu valides."
              : "Une note en vrac devient une fiche : tu la complètes et tu la valides."}{" "}
            Depuis n&apos;importe quel écran, « n » ouvre une note.
          </p>
        </div>

        <div className="capw-grid">
          <section className="panel capw-main" aria-label="Noter une rencontre">
            <CaptureFlow
              key={seed}
              seed={seed}
              onSave={async (d) => {
                const r = await store.saveCapture(d);
                if (r.ok) void loadHistory();
                return r;
              }}
              onOpen={({ id }) => store.openContact(id)}
            />
          </section>

          <section className="block capw-side" aria-labelledby="capw-hist">
            <div className="block-head">
              <h2 id="capw-hist">Dernières captures</h2>
              {history ? <span className="block-count">{history.length}</span> : null}
            </div>
            <div className="agenda">
              {historyError ? (
                <p className="block-empty" role="alert">
                  Historique illisible — {historyError}{" "}
                  <button type="button" className="tlink-btn" onClick={() => void loadHistory()}>Réessayer</button>
                </p>
              ) : null}
              {history === null && !historyError ? <p className="block-empty" role="status">Chargement…</p> : null}
              {history && history.length === 0 ? (
                <p className="block-empty">Aucune capture encore : ta première note apparaîtra ici, avec le lien vers sa fiche.</p>
              ) : null}
              {history?.map((h, i) => {
                const c = selectContact(net, h.personId);
                const open = () => (c ? store.openContact(c.id) : undefined);
                return (
                  <div
                    key={h.id}
                    className={`ag-row ag-row-scored capw-row${entering ? " list-in" : ""}`}
                    style={entering ? ({ animationDelay: `calc(${Math.min(i, 8)} * var(--t-stagger))` } as CSSProperties) : undefined}
                    tabIndex={c ? 0 : -1}
                    onClick={open}
                    onKeyDown={openOnKey(open)}
                    aria-label={c ? `${h.label} : ${c.name} — ouvrir la fiche` : h.label}
                  >
                    {c ? <Avatar contact={c} /> : <span className="r-avatar unknown" aria-hidden="true">?</span>}
                    <div className="ag-body">
                      <div className="ag-title">{c?.name ?? "Contact supprimé"}</div>
                      <div className="ag-meta">
                        <span className="capw-kind">{h.label}</span>
                        {h.summary ? (
                          <>
                            <span className="sep">·</span>
                            <span className="r-ellip">{h.summary}</span>
                          </>
                        ) : null}
                      </div>
                    </div>
                    <span />
                    <div className="ag-when">
                      <b>{shortDate(h.happenedAt, today)}</b>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
