"use client";

/**
 * L'aperçu du CV, page A4 : la même mise en page que le PDF (`lib/cv/pdf.ts`, règles communes dans
 * `lib/cv/entry.ts`) — Times, nom centré, rubriques en capitales soulignées, organisation en gras,
 * dates ou lien à droite, ligne de technologies en italique, puces —, toujours en page blanche à
 * texte noir comme le PDF, dans les deux thèmes (jetons `--paper-*` ; seul le chrome autour suit le
 * thème, décision de Ben du 26/10). Les tailles suivent la largeur de la page (unités de
 * conteneur), avec un plancher de lecture.
 *
 * Chaque ligne se choisit (clic, ou ↑ / ↓ puis Entrée : un seul arrêt de tabulation pour tout le
 * CV) ; une ligne que vise une Objection porte un repère dans la marge (nombre, couleur de la plus
 * grave, coche quand tout est décidé). Ce qui a changé par une décision est surligné.
 *
 * « Mon CV » (`/cv`) montre la même page, sans en-tête (il n'est jamais enregistré) et avec ses propres
 * repères (`lineMark` : à relire, prête…) à la place des objections ; ni survol, ni éclair, ni changements.
 */
import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Icon } from "@/components/ui/icons";
import { sectionsOf, type AdaptedLine, type BaseLine, type Header, type LineMark } from "@/lib/cv/adapt";
import { entryLines, entryParts } from "@/lib/cv/entry";
import { SEVERITY_LABEL } from "./card";

/** Un repère fourni par la page : son ton dans la marge (aucun = rien de dessiné), son icône, et ce
 *  qu'en lit un lecteur d'écran après le texte de la ligne. */
export interface PaperMark {
  tone: string | null;
  icon?: ReactNode;
  label: string;
}

/** L'id d'une ligne de la page, pour y ramener le focus ou la faire venir à l'écran. */
export const paperLineId = (id: string): string => `pp-${id}`;

interface PaperProps {
  lines: BaseLine[];
  /** L'en-tête du PDF ; sans lui (« Mon CV »), la page commence à la première rubrique. */
  header?: Header;
  marks?: Map<string, LineMark>;
  /** Remplace les repères d'objections (« Mon CV »). */
  lineMark?: (id: string) => PaperMark | null;
  /** La ligne surlignée (survol ou clic sur une objection) et la ligne choisie (inspecteur). */
  hot?: string | null;
  selected: string | null;
  flash?: string | null;
  showChanges?: boolean;
  onSelect: (id: string) => void;
}

const CHANGE: Record<NonNullable<AdaptedLine["change"]>, string> = { rewrite: "reformulée", clarify: "précisée", move: "déplacée" };

function markLabel(m: LineMark | undefined): string {
  if (!m) return "";
  const what = `${m.count} objection${m.count > 1 ? "s" : ""}${m.worst ? `, la plus grave : ${SEVERITY_LABEL[m.worst].toLowerCase()}` : ""}`;
  return `${what}${m.conflict ? ", conflit entre juges" : ""}${m.open === 0 ? ", tout est décidé" : `, ${m.open} à décider`}`;
}

export function Paper({ lines, header, marks, lineMark, hot = null, selected, flash = null, showChanges = false, onSelect }: PaperProps) {
  const root = useRef<HTMLDivElement>(null);
  const home = header ? "header" : (lines[0]?.id ?? "header");
  const [focusId, setFocusId] = useState<string>(home);
  // La ligne qui avait le focus a été retirée : l'en-tête (ou la première ligne) reprend l'arrêt de tabulation du CV.
  const stop = (header && focusId === "header") || lines.some((l) => l.id === focusId) ? focusId : home;

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const items = [...(root.current?.querySelectorAll<HTMLElement>("[data-pline]") ?? [])];
    const at = items.findIndex((el) => el === document.activeElement);
    if (at < 0) return;
    let next = -1;
    if (e.key === "ArrowDown") next = Math.min(items.length - 1, at + 1);
    else if (e.key === "ArrowUp") next = Math.max(0, at - 1);
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = items.length - 1;
    else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onSelect(items[at].dataset.pline!);
      return;
    } else return;
    e.preventDefault();
    setFocusId(items[next].dataset.pline!);
    items[next].focus();
  };

  /** Une ligne du CV : un élément qu'on choisit, avec son repère dans la marge. */
  const lineProps = (id: string, change: AdaptedLine["change"]) => {
    return {
      id: paperLineId(id),
      "data-pline": id,
      "data-hot": hot === id || undefined,
      "data-selected": selected === id || undefined,
      "data-flash": flash === id || undefined,
      "data-changed": (showChanges && change) || undefined,
      role: "button" as const,
      tabIndex: stop === id ? 0 : -1,
      "aria-pressed": selected === id,
      onClick: () => {
        setFocusId(id);
        onSelect(id);
      },
      onFocus: () => setFocusId(id),
    };
  };

  const mark = (id: string) => {
    if (lineMark) {
      const own = lineMark(id);
      return own?.tone ? (
        <span className="pp-mark" data-tone={own.tone} aria-hidden="true">
          {own.icon}
        </span>
      ) : null;
    }
    const m = marks?.get(id);
    if (!m) return null;
    return (
      <span className="pp-mark" data-worst={m.worst ?? "none"} data-done={m.open === 0 || undefined} data-conflict={m.conflict || undefined} aria-hidden="true">
        {m.open === 0 ? <Icon name="check" size={11} strokeWidth={2.2} /> : m.count}
      </span>
    );
  };
  /** Pour un lecteur d'écran, après le texte de la ligne : ce qui a changé, ce que le jury en dit. */
  const said = (id: string, change: AdaptedLine["change"]) => {
    const m = marks?.get(id);
    const own = lineMark ? (lineMark(id)?.label ?? "") : m ? markLabel(m) : "";
    const parts = [showChanges && change ? CHANGE[change] : "", own].filter(Boolean);
    return parts.length ? <span className="sr-only">{` (${parts.join(". ")})`}</span> : null;
  };

  const name = header?.name.trim() ?? "";
  const contacts = (header?.contacts ?? []).map((c) => c.trim()).filter(Boolean);
  return (
    <div className="pp-wrap">
      <div className="pp" ref={root} onKeyDown={onKey} role="group" aria-label="Aperçu du CV, page A4. Flèches haut et bas pour passer d'une ligne à l'autre, Entrée pour la choisir.">
        {header ? (
          <div
            className="pp-head"
            data-pline="header"
            data-selected={selected === "header" || undefined}
            data-empty={!name || undefined}
            role="button"
            tabIndex={stop === "header" ? 0 : -1}
            aria-pressed={selected === "header"}
            onClick={() => {
              setFocusId("header");
              onSelect("header");
            }}
            onFocus={() => setFocusId("header")}
          >
            <span className="sr-only">En-tête du PDF : </span>
            <p className="pp-name">{name || "Ton nom"}</p>
            <p className="pp-contacts">{contacts.length ? contacts.join(" · ") : name ? "" : "Tes coordonnées : clique ici pour les écrire"}</p>
          </div>
        ) : null}
        {sectionsOf(lines).map((section, si) => (
          <section key={`${section.title ?? ""}-${si}`} className="pp-section">
            {section.title ? <h3 className="pp-sec">{section.title}</h3> : null}
            {section.blocks.map((block) => {
              const head = block.head as AdaptedLine;
              const { first, second } = entryLines(head.text);
              const parts = entryParts(first);
              return (
                <div key={head.id} className="pp-block">
                  {head.kind === "skills" ? (
                    <div className="pp-line pp-skills" {...lineProps(head.id, head.change)}>
                      {mark(head.id)}
                      <span className="pp-text">
                        <b>{parts.bold}</b>
                        {parts.rest}
                        {parts.right ? ` · ${parts.right}` : ""}
                      </span>
                      {said(head.id, head.change)}
                    </div>
                  ) : (
                    <div className="pp-line pp-entry" {...lineProps(head.id, head.change)}>
                      {mark(head.id)}
                      <span className="pp-text">
                        <span className="pp-left">
                          <b>{parts.bold}</b>
                          {parts.rest}
                        </span>
                        {parts.right ? <span className="pp-right">{parts.right}</span> : null}
                      </span>
                      {second ? <span className="pp-ital">{second}</span> : null}
                      {said(head.id, head.change)}
                    </div>
                  )}
                  {block.bullets.length ? (
                    <div className="pp-bullets">
                      {block.bullets.map((b) => (
                        <div key={b.id} className="pp-line pp-bullet" {...lineProps(b.id, (b as AdaptedLine).change)}>
                          {mark(b.id)}
                          <span className="pp-text">{b.text.replace(/\s*\n\s*/g, " ")}</span>
                          {said(b.id, (b as AdaptedLine).change)}
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </section>
        ))}
      </div>
    </div>
  );
}
