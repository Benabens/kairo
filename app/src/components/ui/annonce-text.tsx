"use client";

/**
 * Le texte d'une annonce, rendu en éléments React à partir des blocs de `lib/annonce-text.ts` :
 * aucun HTML de l'employeur n'est inséré (pas de `dangerouslySetInnerHTML`), un lien ne sort que
 * vers le web ou un e-mail, toujours dans un nouvel onglet.
 */
import { useMemo, type ReactNode } from "react";
import { annonceBlocks, type Inline } from "@/lib/annonce-text";

function renderInline(inline: Inline, key: number): ReactNode {
  let node: ReactNode = inline.text;
  if (inline.em) node = <em>{node}</em>;
  if (inline.strong) node = <strong>{node}</strong>;
  if (inline.href) {
    node = (
      <a href={inline.href} target="_blank" rel="noopener noreferrer nofollow">
        {node}
        <span className="sr-only"> (nouvel onglet)</span>
      </a>
    );
  }
  return <span key={key}>{node}</span>;
}

/** Intertitres de l'annonce en `h4` : sous la section « Description » (`h3`), dans la fenêtre comme sur la page. */
export function AnnonceText({ text }: { text: string }) {
  const blocks = useMemo(() => annonceBlocks(text), [text]);
  if (blocks.length === 0) return <p className="block-empty">Pas de description dans l&apos;annonce.</p>;
  return (
    <div className="annonce">
      {blocks.map((b, i) => {
        if (b.kind === "heading") return <h4 key={i} className="an-h">{b.inlines.map(renderInline)}</h4>;
        if (b.kind === "paragraph") return <p key={i}>{b.inlines.map(renderInline)}</p>;
        const List = b.ordered ? "ol" : "ul";
        return (
          <List key={i}>
            {b.items.map((item, j) => (
              <li key={j}>{item.map(renderInline)}</li>
            ))}
          </List>
        );
      })}
    </div>
  );
}
