import { useEffect, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { companyHue, companyInitials } from "@/lib/logo";
import { scoreColorVar } from "@/lib/constants";

/** Tuile logo = initiales sur fond teinté dérivé du nom (zéro image). */
export function Tile({
  company,
  size,
  className,
}: {
  company: string;
  size?: 24 | 38;
  className?: string;
}) {
  const sizeClass = size === 24 ? "tile-24" : size === 38 ? "tile-38" : "";
  return (
    <span
      className={`tile ${sizeClass} ${className ?? ""}`.trim()}
      style={{ "--th": companyHue(company) } as CSSProperties}
      aria-hidden
    >
      {companyInitials(company)}
    </span>
  );
}

/**
 * Pastille de score, teintée au palier (couleur = information). null = pas
 * encore scoré. `provisional` : score de REPLI (heuristique titre + société,
 * LLM indisponible au scan) — bord pointillé et tilde, pour ne jamais le
 * confondre avec une vraie évaluation.
 */
export function ScoreBadge({
  score,
  provisional = false,
}: {
  score: number | null;
  provisional?: boolean;
}) {
  const prov = provisional && score !== null;
  return (
    <span
      className={`score${prov ? " provisional" : ""}`}
      style={{ "--sc": scoreColorVar(score) } as CSSProperties}
      title={
        prov
          ? "Score provisoire : repli heuristique (titre et entreprise), pas encore évalué par l'IA"
          : undefined
      }
    >
      {score ?? <><span aria-hidden="true">—</span><span className="sr-only">pas encore noté</span></>}
      {prov ? <><i aria-hidden="true">~</i><span className="sr-only"> provisoire</span></> : null}
    </span>
  );
}

/**
 * Titre d'une ligne = VRAI lien vers l'annonce d'origine (⌘-clic, clic
 * milieu, « ouvrir dans un nouvel onglet » marchent comme sur n'importe quel
 * lien). Le clic s'arrête ici : la ligne qui l'entoure, elle, ouvre la fiche.
 * Sans URL (ajout manuel) : texte simple, la ligne reste cliquable.
 */
export function TitleLink({ url, children }: { url: string; children: ReactNode }) {
  if (!url) return <>{children}</>;
  return (
    <a
      className="tlink"
      href={url}
      target="_blank"
      rel="noreferrer"
      title="Ouvrir l'annonce d'origine"
      onClick={(e) => e.stopPropagation()}
    >
      {children}
      <span className="sr-only"> (annonce, nouvel onglet)</span>
    </a>
  );
}

/**
 * Fenêtre d'entrée d'une liste : vrai pendant les premières `ms` millisecondes
 * après le montage du composant, faux ensuite. Les lignes ne reçoivent la
 * classe `list-in` (fade + 4 px, stagger) que dans cette fenêtre : changer
 * d'espace, filtrer ou « Afficher plus » ne ré-anime plus toute la liste.
 * Vrai au rendu serveur → aucun mismatch d'hydratation.
 */
export function useEntrance(ms = 700): boolean {
  const [entering, setEntering] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => setEntering(false), ms);
    return () => clearTimeout(t);
  }, [ms]);
  return entering;
}

/**
 * Clavier d'une ligne cliquable : Entrée / Espace SUR LA LIGNE ouvre la
 * fiche ; sur le lien du titre (ou un bouton) qu'elle contient, c'est
 * l'élément focalisé qui joue — on ne lui vole pas la touche.
 */
export function openOnKey(open: () => void) {
  return (e: KeyboardEvent<HTMLElement>) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      open();
    }
  };
}
