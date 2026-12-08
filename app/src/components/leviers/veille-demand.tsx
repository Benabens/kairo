"use client";

/**
 * Compétences demandées (242), dans une fiche cible : la Prochaine compétence avec son pourquoi
 * chiffré, puis ce que demandent les Offres du rôle (compétence · nombre d'offres · acquise ou
 * non). Une ligne se déplie sur ses offres, lues au clic (`demandOffersAction`), chacune liée à sa
 * fiche dans Kairo. Vocabulaire : `CONTEXT.md` › Leviers.
 */
import Link from "next/link";
import { useId, useState } from "react";
import { formatDateShort } from "@/lib/format";
import { KIND_LABELS } from "@/lib/constants";
import { offersLabel, roleRule, whyNext, type DemandOffers, type DemandSkill, type HeldFrom, type SkillDemand } from "@/lib/leviers/demand";
import { demandOffersAction } from "@/lib/leviers/veille-actions";
import { PRIORITY_LABELS } from "@/lib/leviers/veille";
import { Icon } from "@/components/ui/icons";
import type { Kind } from "@/lib/types";

/** Lignes montrées avant « Afficher les N ». */
const FIRST_ROWS = 10;
const HELD: Record<HeldFrom, string> = { competences: "dans tes compétences", cv: "dans ton CV" };

type Load = { state: "loading" } | { state: "error"; error: string } | ({ state: "done" } & DemandOffers);

/** Les offres d'une compétence (ou du rôle), lues une fois puis gardées le temps de la visite. */
function useOffers(role: string) {
  const [loads, setLoads] = useState<Record<string, Load>>({});
  function load(skill: string | null) {
    const k = skill ?? "";
    const cur = loads[k];
    if (cur && cur.state !== "error") return;
    setLoads((m) => ({ ...m, [k]: { state: "loading" } }));
    void demandOffersAction(role, skill).then((r) =>
      setLoads((m) => ({ ...m, [k]: r.ok ? { state: "done", ...r.value } : { state: "error", error: r.error } })),
    );
  }
  return { get: (skill: string | null) => loads[skill ?? ""], load };
}

function OfferList({ id, load, onRetry }: { id: string; load: Load | undefined; onRetry: () => void }) {
  if (!load || load.state === "loading")
    return (
      <div id={id} className="vd-offers is-loading" aria-busy="true">
        <span className="sk" />
        <span className="sk short" />
        <span className="sk" />
      </div>
    );
  if (load.state === "error")
    return (
      <div id={id} className="vd-offers" role="alert">
        <p className="vd-offers-note">
          {load.error}{" "}
          <button type="button" className="vd-link" onClick={onRetry}>
            Réessayer
          </button>
        </p>
      </div>
    );
  if (!load.offers.length)
    return (
      <div id={id} className="vd-offers">
        <p className="vd-offers-note">Plus aucune de ces offres n&apos;est ouverte. Recharge la page pour des chiffres à jour.</p>
      </div>
    );
  return (
    <div id={id} className="vd-offers">
      {load.total > load.offers.length ? (
        <p className="vd-offers-note">
          Les {load.offers.length} plus récentes sur {load.total}
        </p>
      ) : null}
      <ul>
        {load.offers.map((o) => (
          <li key={o.id}>
            <Link href={`/offres/${o.id}`} className="vd-offer">
              <span className="vd-offer-t">{o.title}</span>
              <span className="vd-offer-m">
                {[o.company, o.location, o.kind ? (KIND_LABELS[o.kind as Kind] ?? null) : null, o.postedOn ? formatDateShort(`${o.postedOn}T12:00:00Z`) : null]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

function SkillRow({
  s,
  most,
  held,
  open,
  onToggle,
  panel,
}: {
  s: DemandSkill;
  /** Le plus grand nombre d'offres de la liste (pleine barre). */
  most: number;
  held: HeldFrom | undefined;
  open: boolean;
  onToggle: () => void;
  panel: (id: string) => React.ReactNode;
}) {
  const id = useId();
  return (
    <li className={s.held ? "is-held" : undefined}>
      <button type="button" className="vd-row" aria-expanded={open} aria-controls={id} onClick={onToggle}>
        <span className="vd-lbl">
          <span className={s.priority === "core" ? "vl-core" : "vd-dot"} title={s.priority === "core" ? `${PRIORITY_LABELS.core} dans ta fiche` : undefined} aria-hidden="true" />
          <span className="vd-lbl-t">{s.label}</span>
          {s.priority ? <span className="sr-only">, {PRIORITY_LABELS[s.priority].toLowerCase()} dans ta fiche</span> : null}
        </span>
        <span className="vd-bar" aria-hidden="true">
          <span style={{ width: `${Math.max(4, Math.round((s.offers / Math.max(1, most)) * 100))}%` }} />
        </span>
        <span className="vd-n">
          {s.offers}
          <span className="sr-only"> offre{s.offers > 1 ? "s" : ""}</span>
        </span>
        <span className="vd-held" title={held ? `Acquise : ${HELD[held]}` : undefined}>
          {s.held ? (
            <>
              <Icon name="check" size={12} />
              <span className="vd-held-t">acquise</span>
            </>
          ) : null}
        </span>
        <Icon name="chevron" size={12} className="vd-chev" />
      </button>
      {open ? panel(id) : null}
    </li>
  );
}

export function DemandBlocks({ demand }: { demand: SkillDemand }) {
  const offers = useOffers(demand.role);
  const [open, setOpen] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const nextPanel = useId();
  const rule = roleRule(demand.words);
  const why = whyNext(demand);
  const next = demand.next;
  const most = demand.skills[0]?.offers ?? 0;
  const rows = all ? demand.skills : demand.skills.slice(0, FIRST_ROWS);
  const heldNames = Object.keys(demand.held).length;

  function toggle(key: string, skill: string | null) {
    if (open === key) return setOpen(null);
    setOpen(key);
    offers.load(skill);
  }

  if (!rule)
    return (
      <section className="vt-part" aria-label="Ce que demandent les offres">
        <h3>Ce que demandent les offres</h3>
        <p className="vd-rule">
          Le rôle « {demand.role} » n&apos;a aucun mot assez précis pour trouver des offres (les années et les niveaux comme « stage » ou « junior » ne
          comptent pas). Donne à la fiche un rôle comme « AI Engineer ».
        </p>
      </section>
    );

  return (
    <>
      {next ? (
        <section className="vt-part vd-next" aria-label="Prochaine compétence">
          <h3>Prochaine compétence</h3>
          <p className="vd-next-v">
            <span className="vd-next-l">{next.label}</span>
          </p>
          {why ? <p className="vd-why">{why}</p> : null}
          {next.basis === "offers" && next.offers > 0 ? (
            <>
              <button type="button" className="vd-link" aria-expanded={open === "next"} aria-controls={nextPanel} onClick={() => toggle("next", next.key)}>
                {open === "next" ? "Masquer les offres" : `Voir ${next.offers > 1 ? `les ${next.offers} offres` : "l'offre"}`}
              </button>
              {open === "next" ? <OfferList id={nextPanel} load={offers.get(next.key)} onRetry={() => offers.load(next.key)} /> : null}
            </>
          ) : null}
        </section>
      ) : null}

      <section className="vt-part vd" aria-label="Ce que demandent les offres">
        <h3>
          Ce que demandent les offres <span className="vt-count">{offersLabel(demand.offers)}</span>
        </h3>
        <p className="vd-rule">
          {rule}. Chaque compétence compte une fois par offre
          {heldNames ? ", et « acquise » veut dire qu'elle est dans tes compétences ou ton CV" : ""}.
        </p>
        {demand.offers === 0 ? (
          <p className="vd-empty">Aucune offre ouverte ne correspond pour l&apos;instant. Le scan quotidien en ajoute : reviens dans quelques jours.</p>
        ) : !demand.skills.length ? (
          <p className="vd-empty">Ces offres ne citent aucune compétence que Kairo sait reconnaître.</p>
        ) : (
          <>
            {!next ? <p className="vd-empty">Tu as déjà toutes les compétences que demandent ces offres.</p> : null}
            <ul className="vd-list">
              {rows.map((s) => (
                <SkillRow
                  key={s.key}
                  s={s}
                  most={most}
                  held={demand.held[s.key]}
                  open={open === s.key}
                  onToggle={() => toggle(s.key, s.key)}
                  panel={(id) => <OfferList id={id} load={offers.get(s.key)} onRetry={() => offers.load(s.key)} />}
                />
              ))}
            </ul>
            {demand.skills.length > FIRST_ROWS ? (
              <button type="button" className="vd-link" onClick={() => setAll((v) => !v)} aria-expanded={all}>
                {all ? "Moins de compétences" : `Afficher les ${demand.skills.length}`}
              </button>
            ) : null}
          </>
        )}
      </section>
    </>
  );
}
