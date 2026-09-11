import type { CSSProperties } from "react";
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

/** Pastille de score, teintée au palier (couleur = information). null = pas encore scoré. */
export function ScoreBadge({ score }: { score: number | null }) {
  return (
    <span className="score" style={{ "--sc": scoreColorVar(score) } as CSSProperties}>
      {score ?? "—"}
    </span>
  );
}
