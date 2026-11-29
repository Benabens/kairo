"use client";

/**
 * « Ton profil » (lib/profile-checklist.ts) : en tête d'Aujourd'hui après l'accueil, jusqu'à ce
 * que la personne la masque ou que tout soit renseigné. Discrète : une ligne par réponse, celles
 * qui manquent mènent à Réglages. Ni jauge ni félicitations. Jamais pour le propriétaire.
 */
import { useEffect, useId, useState, type ReactNode } from "react";
import Link from "next/link";
import { Icon } from "@/components/ui/icons";
import { CHECKLIST_KEY, CHECKLIST_PARAM, checklistItems, checklistSummary } from "@/lib/profile-checklist";
import { useAppState } from "@/lib/store";
import { read } from "@/lib/read";

type Remote = { cv: boolean | null; gmail: boolean | null; claude: boolean | null };

function readKey(): string | null {
  try {
    return window.localStorage.getItem(CHECKLIST_KEY);
  } catch {
    return null;
  }
}
function writeKey(value: string) {
  try {
    window.localStorage.setItem(CHECKLIST_KEY, value);
  } catch {
    // Stockage fermé (navigation privée) : la liste vit le temps de la page.
  }
}

/** Une page de l'app : `<Link>`. La page MCP de la landing : un vrai lien externe, dans un onglet — jamais un `<Link>`
 * préchargé, dont la requête RSC suivrait la redirection vers kairocareer.app et heurterait la CSP (sentinelle du 27/11). */
function ItemLink({ href, children }: { href: string; children: ReactNode }) {
  return /^https?:/.test(href) ? (
    <a className="tp-item" href={href} target="_blank" rel="noopener">
      {children}
    </a>
  ) : (
    <Link className="tp-item" href={href}>
      {children}
    </Link>
  );
}

export function ProfileChecklist() {
  const state = useAppState();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [remote, setRemote] = useState<Remote | null>(null);

  // Ouverte par la fin de l'accueil (`/?bienvenue=1`), puis gardée dans ce navigateur.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.has(CHECKLIST_PARAM)) {
      writeKey("open");
      url.searchParams.delete(CHECKLIST_PARAM);
      window.history.replaceState(window.history.state, "", url);
      setOpen(true);
    } else {
      setOpen(readKey() === "open");
    }
  }, []);

  useEffect(() => {
    if (!open || state.owner) return;
    let live = true;
    void Promise.all([read("documents"), read("mail-attention"), read("connected-apps")]).then(([docs, mail, apps]) => {
      if (!live) return;
      setRemote({
        cv: docs.ok ? docs.documents.cv : null,
        gmail: mail.gmail.available && mail.gmail.configured ? !!mail.gmail.box : null,
        claude: apps.ok ? apps.apps.length > 0 : null,
      });
    });
    return () => {
      live = false;
    };
  }, [open, state.owner]);

  if (!open || state.owner || !remote) return null;
  const items = checklistItems({ profile: state.profile, targets: state.companyTargets.length, ...remote });
  if (items.every((i) => i.done)) return null;

  const hide = () => {
    writeKey("hidden");
    setOpen(false);
  };

  return (
    <section className="dcard today-profile" aria-labelledby={id}>
      <div className="dcard-head">
        <Icon name="users" size={15} className="dcard-ico" />
        <h2 id={id}>Ton profil</h2>
        <span className="dcard-hint tp-sum">{checklistSummary(items)}</span>
        <button type="button" className="tp-hide" onClick={hide}>
          Masquer
        </button>
      </div>
      <p className="tp-lede">Ce que tu as passé à l&apos;accueil se complète dans Réglages, quand tu veux. Plus c&apos;est précis, plus les notes le sont.</p>
      <ul className="tp-list">
        {items.map((item) => (
          <li key={item.key} data-done={item.done || undefined}>
            {item.done ? (
              <span className="tp-item">
                <Icon name="check" size={14} strokeWidth={2.2} className="tp-mark" />
                {item.label}
                <span className="sr-only"> : renseigné</span>
              </span>
            ) : (
              <ItemLink href={item.href}>
                <span className="tp-dot" aria-hidden="true" />
                {item.label}
                <span className="tp-go">
                  {item.key === "gmail" || item.key === "claude" ? "Connecter" : "Compléter"}
                  <Icon name="arrow" size={12} strokeWidth={2} />
                </span>
              </ItemLink>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
