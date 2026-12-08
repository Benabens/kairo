"use client";

/**
 * Une cible de compétences (222) : « ce que je viserais pour devenir <rôle> » — la capture du post
 * en vignette (cliquable, agrandie dans une fenêtre), les compétences rangées par priorité, les
 * projets à faire (cochables), les sources, les notes. Les compétences se cliquent : les fiches
 * qui les citent. Avec la 242 : la Prochaine compétence et ce que demandent les offres du rôle
 * (`veille-demand.tsx`), avant la feuille de route de la fiche.
 */
import Link from "next/link";
import { useRef, useState } from "react";
import { formatDateShort } from "@/lib/format";
import { PRIORITY_LABELS, priorityOf, projectProgress, skillKey, SKILL_PRIORITIES, type SkillPost, type SkillPriority } from "@/lib/leviers/veille";
import type { SkillDemand } from "@/lib/leviers/demand";
import { Check } from "@/components/ui/check";
import { Icon } from "@/components/ui/icons";
import { DemandBlocks } from "./veille-demand";

const day = (d: string) => formatDateShort(`${d}T12:00:00Z`);
const ORIGIN: Record<SkillPost["origin"], string | null> = { app: null, mcp: "ajoutée depuis un assistant", vault: "depuis ton vault" };

export function host(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** Les compétences d'une fiche par priorité ; celles sans priorité ferment la marche. */
function byPriority(p: SkillPost): { level: SkillPriority | null; skills: string[] }[] {
  const groups = new Map<SkillPriority | null, string[]>();
  for (const s of p.skills) {
    const level = priorityOf(p, s);
    groups.set(level, [...(groups.get(level) ?? []), s]);
  }
  return [...SKILL_PRIORITIES, null].filter((l) => groups.has(l)).map((level) => ({ level, skills: groups.get(level) ?? [] }));
}

export function TargetCard({
  post,
  image,
  demand,
  pathname,
  skill,
  onToggleProject,
  onClearImage,
  onRemove,
}: {
  post: SkillPost;
  image: string | null;
  /** Ce que demandent les Offres du rôle (242) ; absent = bloc masqué. */
  demand: SkillDemand | null;
  pathname: string;
  skill: string | null;
  onToggleProject: (index: number, done: boolean) => void;
  onClearImage: () => void;
  onRemove: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [broken, setBroken] = useState(false);
  const progress = projectProgress(post);
  const groups = byPriority(post);
  const prioritized = groups.some((g) => g.level);
  const shown = image && !broken ? image : null;
  const sources = [
    ...(post.sourceUrl ? [{ url: post.sourceUrl, title: "Le post", author: post.author }] : []),
    ...post.sources.filter((s) => s.url !== post.sourceUrl),
  ];
  const headingId = `vt-${post.id}`;

  return (
    <article className="vt-card" aria-labelledby={headingId}>
      <div className={`vt-top${shown ? "" : " no-shot"}`}>
        {shown ? (
          <button type="button" className="vt-shot" onClick={() => dialog.current?.showModal()} aria-label={`Agrandir la capture du post : ${post.role}`}>
            {/* eslint-disable-next-line @next/next/no-img-element -- URL signée courte du bucket privé, pas d'optimisation Next */}
            <img src={shown} alt="" loading="lazy" decoding="async" onError={() => setBroken(true)} />
          </button>
        ) : null}
        <div className="vt-head">
          <span className="vt-eyebrow">Cible</span>
          <h2 id={headingId} className="vt-role">
            {post.role}
          </h2>
          <p className="vt-sum">{post.summary}</p>
          <p className="vt-meta">
            {post.author ? <b>{post.author}</b> : null}
            {post.postedOn ? <span>{post.author ? " · " : ""}post du {day(post.postedOn)}</span> : null}
            <span>
              {post.author || post.postedOn ? " · " : ""}gardée le {day(post.savedOn)}
            </span>
            {ORIGIN[post.origin] ? <span> · {ORIGIN[post.origin]}</span> : null}
          </p>
        </div>
      </div>

      {demand ? <DemandBlocks demand={demand} /> : null}

      <section className="vt-part" aria-label="Compétences">
        <h3>{demand ? "Compétences de ta fiche" : "Compétences"}</h3>
        <div className="vt-levels">
          {groups.map((g) => (
            <div key={g.level ?? "none"} className={`vt-level${g.level ? ` is-${g.level}` : ""}`}>
              {prioritized ? <span className="vt-level-k">{g.level ? PRIORITY_LABELS[g.level] : "Citées"}</span> : null}
              <span className="vl-chips">
                {g.skills.map((s) => (
                  <Link
                    key={s}
                    href={`${pathname}?competence=${encodeURIComponent(skillKey(s))}`}
                    className={`vl-chip${skill === skillKey(s) ? " on" : ""}`}
                    scroll={false}
                  >
                    {s}
                  </Link>
                ))}
              </span>
            </div>
          ))}
        </div>
      </section>

      {post.projects.length ? (
        <section className="vt-part" aria-label="Projets à faire">
          <h3>
            Projets à faire{" "}
            <span className="vt-count">
              {progress.done} / {progress.total}
            </span>
          </h3>
          <ul className="vt-projects">
            {post.projects.map((p, i) => (
              <li key={p.title} className={p.done ? "is-done" : undefined}>
                <Check checked={p.done} label={p.title} onChange={(on) => onToggleProject(i, on)} />
                <span className="vt-project">
                  <span className="vt-project-t">{p.title}</span>
                  {p.detail ? <span className="vt-project-d">{p.detail}</span> : null}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {post.notes ? (
        <section className="vt-part" aria-label="Notes">
          <h3>Notes</h3>
          <p className="vt-notes">{post.notes}</p>
        </section>
      ) : null}

      <footer className="vt-foot">
        {sources.length ? (
          <ul className="vt-sources" aria-label="Sources">
            {sources.map((s) => (
              <li key={s.url}>
                <a href={s.url} target="_blank" rel="noopener noreferrer" className="vl-src">
                  {s.title ?? host(s.url)}
                  <Icon name="external" size={12} />
                </a>
                {s.author && s.title !== "Le post" ? <span className="vt-src-by"> · {s.author}</span> : null}
              </li>
            ))}
          </ul>
        ) : (
          <span className="vt-src-by">Sans source</span>
        )}
        <span className="vt-acts">
          {post.imagePath ? (
            <button type="button" className="btn btn-subtle btn-sm" onClick={onClearImage}>
              Retirer la capture
            </button>
          ) : null}
          <button type="button" className="btn btn-subtle btn-sm" onClick={onRemove} aria-label={`Retirer la fiche ${post.role}`}>
            <Icon name="trash" size={13} />
          </button>
        </span>
      </footer>

      {shown ? (
        <dialog
          ref={dialog}
          className="iv-lightbox vt-lightbox"
          aria-label={`Capture du post : ${post.role}`}
          onClick={(e) => {
            if (e.target === e.currentTarget) dialog.current?.close();
          }}
        >
          <div className="iv-lightbox-head">
            <span>{post.role}</span>
            <span className="spacer" />
            {post.sourceUrl ? (
              <a className="btn btn-ghost btn-sm" href={post.sourceUrl} target="_blank" rel="noopener noreferrer">
                Ouvrir le post <Icon name="external" size={12} />
              </a>
            ) : null}
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => dialog.current?.close()} autoFocus>
              Fermer
            </button>
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element -- URL signée courte du bucket privé */}
          <img className="iv-lightbox-img" src={shown} alt={`Capture du post : ${post.summary}`} />
        </dialog>
      ) : null}
    </article>
  );
}
