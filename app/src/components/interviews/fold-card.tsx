"use client";

/** Un bloc de la fiche qui s'ouvre et se referme par son en-tête entier (chevron, icône, titre). */
import { useId, type ReactNode } from "react";
import { Fold } from "@/components/ui/fold";
import { Icon } from "@/components/ui/icons";

export function FoldCard({
  title,
  icon,
  count,
  hint,
  open,
  onToggle,
  actions,
  children,
}: {
  title: string;
  icon: Parameters<typeof Icon>[0]["name"];
  count?: number;
  hint?: string | null;
  open: boolean;
  onToggle: () => void;
  /** Les gestes du bloc, à droite de son titre (montrés ouvert). */
  actions?: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section className="dcard ivb" data-open={open ? "" : undefined} aria-labelledby={`${id}-h`}>
      <div className="dcard-head">
        <h2 id={`${id}-h`}>
          <button type="button" className="ivb-toggle" aria-expanded={open} aria-controls={`${id}-b`} onClick={onToggle}>
            <Icon name="chevron" size={16} className="ivb-chev" />
            <Icon name={icon} size={16} className="dcard-ico" />
            {title}
            {count !== undefined ? <span className="dcount">{count}</span> : null}
            {hint ? <span className="dcard-hint">{hint}</span> : null}
          </button>
        </h2>
        {open && actions ? <div className="ivb-acts">{actions}</div> : null}
      </div>
      <div id={`${id}-b`}>
        <Fold open={open}>{children}</Fold>
      </div>
    </section>
  );
}
