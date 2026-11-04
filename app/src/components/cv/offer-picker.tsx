"use client";

/**
 * « Adapter à une offre », depuis Mon CV (refonte du 02/11) : choisir une offre de sa Wishlist, de
 * son Pipeline, ou la chercher dans le catalogue (la recherche de ⌘K), puis ouvrir sa page
 * d'adaptation (`/cv/offre/<offre>`). Une fenêtre native (`<dialog>`) : Échap la ferme, le focus
 * revient au bouton ; ↑ ↓ choisissent, Entrée ouvre.
 */
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Icon } from "@/components/ui/icons";
import { APPLICATION_STATUS_LABELS } from "@/lib/constants";
import { searchOpportunities } from "@/lib/data-actions";
import { useAppState } from "@/lib/store";
import type { Opportunity } from "@/lib/types";

interface Choice {
  id: string;
  title: string;
  company: string;
  note: string;
  group: "wishlist" | "pipeline" | "search";
}

const GROUP_LABEL: Record<Choice["group"], string> = { wishlist: "Wishlist", pipeline: "Pipeline", search: "Dans le catalogue" };
const ENDED = new Set(["ignored", "rejected", "ghosted"]);
const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function OfferPicker({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const state = useAppState();
  const dialog = useRef<HTMLDialogElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<Opportunity[]>([]);
  const [searching, setSearching] = useState(false);
  const [active, setActive] = useState(0);

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) {
      setQuery("");
      setFound([]);
      setActive(0);
      d.showModal();
      // La fenêtre native met le focus sur son premier élément (« Fermer ») : la recherche d'abord.
      search.current?.focus();
    } else if (!open && d.open) d.close();
  }, [open]);

  // Les candidatures suivies : la Wishlist, puis celles en cours (les closes ne s'adaptent plus).
  const tracked = useMemo<Choice[]>(() => {
    const out: Choice[] = [];
    for (const app of Object.values(state.applications)) {
      if (ENDED.has(app.status)) continue;
      const o = state.opportunities[app.opportunityId];
      if (!o) continue;
      out.push({ id: o.id, title: o.title, company: o.company, note: APPLICATION_STATUS_LABELS[app.status], group: app.status === "saved" ? "wishlist" : "pipeline" });
    }
    return out.sort((a, b) => (a.group === b.group ? a.company.localeCompare(b.company, "fr") : a.group === "wishlist" ? -1 : 1));
  }, [state.applications, state.opportunities]);

  // Au-delà de deux lettres, le catalogue entier (la recherche de ⌘K), en plus des candidatures.
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setFound([]);
      return;
    }
    let live = true;
    setSearching(true);
    const t = window.setTimeout(() => {
      void searchOpportunities(q)
        .then((r) => live && setFound(r.rows.slice(0, 20)))
        .catch(() => live && setFound([]))
        .finally(() => live && setSearching(false));
    }, 220);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [query]);

  const choices = useMemo<Choice[]>(() => {
    const q = fold(query.trim());
    const mine = q ? tracked.filter((c) => fold(`${c.title} ${c.company}`).includes(q)) : tracked;
    const seen = new Set(mine.map((c) => c.id));
    const more = found.filter((o) => !seen.has(o.id)).map<Choice>((o) => ({ id: o.id, title: o.title, company: o.company, note: o.location ?? "", group: "search" }));
    return [...mine, ...more];
  }, [tracked, found, query]);

  useEffect(() => setActive((i) => Math.min(i, Math.max(0, choices.length - 1))), [choices.length]);

  const go = (c: Choice | undefined) => {
    if (!c) return;
    onClose();
    router.push(`/cv/offre/${c.id}`);
  };

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => Math.min(choices.length - 1, i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(0, i - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      go(choices[active]);
    }
  };

  useEffect(() => {
    document.getElementById(`op-pick-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  return (
    <dialog ref={dialog} className="op-pick" aria-labelledby="op-pick-title" onClose={onClose} onClick={(e) => e.target === dialog.current && onClose()}>
      <div className="op-pick-in">
        <div className="op-pick-head">
          <h2 id="op-pick-title">Adapter ton CV à une offre</h2>
          <button type="button" className="iconbtn" onClick={onClose} aria-label="Fermer">
            <Icon name="x" size={15} />
          </button>
        </div>
        <label className="op-pick-search">
          <Icon name="search" size={15} />
          <span className="sr-only">Chercher une offre</span>
          <input
            ref={search}
            type="search"
            placeholder="Entreprise ou intitulé"
            value={query}
            onChange={(e) => setQuery(e.currentTarget.value)}
            onKeyDown={onKey}
            role="combobox"
            aria-expanded={choices.length > 0}
            aria-controls="op-pick-list"
            aria-activedescendant={choices.length ? `op-pick-${active}` : undefined}
            aria-autocomplete="list"
          />
        </label>
        <div className="op-pick-list" id="op-pick-list" role="listbox" aria-label="Offres">
          {choices.length === 0 ? (
            <p className="op-pick-empty">
              {searching
                ? "Recherche dans le catalogue…"
                : query.trim().length >= 2
                  ? "Aucune offre ne correspond. Essaie le nom de l'entreprise."
                  : "Ta Wishlist et ton Pipeline sont vides. Cherche une offre dans le catalogue : tape au moins deux lettres."}
            </p>
          ) : (
            choices.map((c, i) => (
              <div key={c.id} className="op-pick-row-wrap">
                {i === 0 || choices[i - 1].group !== c.group ? <p className="op-pick-group" aria-hidden="true">{GROUP_LABEL[c.group]}</p> : null}
                <div id={`op-pick-${i}`} role="option" aria-selected={i === active} className="op-pick-row" onMouseEnter={() => setActive(i)} onClick={() => go(c)}>
                  <span className="op-pick-title">{c.title}</span>
                  <span className="op-pick-meta">
                    {c.company}
                    {c.note ? <span> · {c.note}</span> : null}
                    <span className="sr-only">, {GROUP_LABEL[c.group]}</span>
                  </span>
                </div>
              </div>
            ))
          )}
        </div>
        <p className="op-pick-foot" aria-hidden="true">
          <kbd>↑</kbd> <kbd>↓</kbd> pour choisir · <kbd>Entrée</kbd> pour ouvrir · <kbd>Échap</kbd> pour fermer
        </p>
      </div>
    </dialog>
  );
}
