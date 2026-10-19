/** Une ligne de méta « Test en ligne · Plateforme · Python · 90 min » : les séparateurs sont décoratifs. */
import type { ReactNode } from "react";

export function MetaItems({ items }: { items: ReactNode[] }) {
  return (
    <>
      {items.map((item, n) => (
        <span key={n}>
          {n > 0 ? <span className="sep" aria-hidden="true">· </span> : null}
          {item}
        </span>
      ))}
    </>
  );
}
