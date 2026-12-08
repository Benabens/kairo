"use client";

/**
 * Leviers › Veille compétences : une fiche par post gardé (LinkedIn le plus souvent) — le résumé
 * dans tes mots, les compétences et outils QUE LE POST CITE, son auteur, son lien, sa date — et
 * les compétences les plus demandées, toutes fiches confondues. Une fiche peut être une CIBLE
 * (« ce que je viserais pour devenir <rôle> », 222) : capture, priorités, projets cochables,
 * sources. Une compétence se clique : les fiches qui la citent. Depuis Claude ou ChatGPT :
 * « ajoute ce post à ma veille » (`ajouter_veille`).
 */
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useMemo, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { formatDateShort } from "@/lib/format";
import { addPostAction, clearImageAction, deletePostAction, editPostAction, restorePostAction, type PostDraft } from "@/lib/leviers/veille-actions";
import { citedSkills, cleanSkills, skillKey, type SkillPost } from "@/lib/leviers/veille";
import { Icon } from "@/components/ui/icons";
import { LeviersTabs } from "./leviers-tabs";
import type { SkillDemand } from "@/lib/leviers/demand";
import { host, TargetCard } from "./veille-target";

const day = (d: string) => formatDateShort(`${d}T12:00:00Z`);
const ORIGIN: Record<SkillPost["origin"], string | null> = { app: null, mcp: "depuis Claude", vault: "depuis ton vault" };
const EMPTY: PostDraft = { summary: "", skills: "", author: "", url: "", postedOn: "" };

export function VeillePage({
  initial,
  images,
  demands,
  available,
  skill,
}: {
  initial: SkillPost[];
  /** URL signée de la capture, par fiche. */
  images: Record<string, string>;
  /** Ce que demandent les Offres du rôle, par fiche cible (242). */
  demands: Record<string, SkillDemand>;
  available: boolean;
  skill: string | null;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [posts, setPosts] = useState(initial);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState<PostDraft>(EMPTY);
  const [busy, setBusy] = useState(false);
  const cited = useMemo(() => citedSkills(posts), [posts]);
  const top = cited[0]?.count ?? 0;
  const shown = skill ? posts.filter((p) => p.skills.some((s) => skillKey(s) === skill)) : posts;
  const targets = shown.filter((p) => p.role);
  const plain = shown.filter((p) => !p.role);
  const coreShown = cited.slice(0, 25).some((c) => c.core > 0);
  const skillLabel = skill ? (cited.find((c) => c.key === skill)?.label ?? skill) : null;
  const preview = cleanSkills(draft.skills.split(/[,;\n]/));

  async function add(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    const res = await addPostAction(draft);
    setBusy(false);
    if (!res.ok) return toast.error(res.error);
    setPosts((list) => [res.value, ...list]);
    setDraft(EMPTY);
    setAdding(false);
    toast("Fiche ajoutée à ta veille");
    router.refresh();
  }

  async function remove(p: SkillPost) {
    const before = posts;
    setPosts((list) => list.filter((x) => x.id !== p.id));
    const res = await deletePostAction(p.id);
    if (!res.ok) {
      setPosts(before);
      return toast.error(res.error);
    }
    toast("Fiche retirée", {
      action: {
        label: "Annuler",
        onClick: () =>
          void restorePostAction(p).then((r) => {
            if (!r.ok) return toast.error(r.error);
            setPosts((list) => [r.value, ...list.filter((x) => x.id !== r.value.id)].sort((a, b) => b.savedOn.localeCompare(a.savedOn)));
          }),
      },
    });
  }

  /** Une écriture optimiste : la fiche change tout de suite, revient si la base refuse. */
  async function change(p: SkillPost, next: SkillPost, write: () => Promise<{ ok: true; value: SkillPost } | { ok: false; error: string }>) {
    setPosts((list) => list.map((x) => (x.id === p.id ? next : x)));
    const res = await write();
    if (!res.ok) {
      setPosts((list) => list.map((x) => (x.id === p.id ? p : x)));
      toast.error(res.error);
      return false;
    }
    setPosts((list) => list.map((x) => (x.id === p.id ? res.value : x)));
    return true;
  }

  function toggleProject(p: SkillPost, index: number, done: boolean) {
    const projects = p.projects.map((x, i) => (i === index ? { ...x, done } : x));
    void change(p, { ...p, projects }, () => editPostAction(p.id, { projects }));
  }

  async function clearImage(p: SkillPost) {
    if (await change(p, { ...p, imagePath: null }, () => clearImageAction(p.id))) toast("Capture retirée de la fiche");
  }

  return (
    <div className="scroll">
      <main className="inbox lv-page vl-page">
        <LeviersTabs current="veille" />
        <div className="inbox-head lv-head">
          <div>
            <h1>Veille compétences</h1>
            <p className="page-sum">
              Les posts qui disent quoi apprendre : un rôle visé, ses compétences, les projets à faire, et ce qui revient le plus d&apos;une fiche à
              l&apos;autre. Depuis Claude ou ChatGPT, dis « ajoute ce post à ma veille » avec sa capture.
            </p>
          </div>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setAdding(true)} disabled={!available || adding}>
            <Icon name="plus" size={13} strokeWidth={2.2} />
            Ajouter une fiche
          </button>
        </div>

        {!available ? (
          <p className="ech-notice" role="status">La veille compétences n&apos;est pas encore disponible. Réessaie plus tard.</p>
        ) : null}

        {adding ? (
          <form className="dcard vl-form" onSubmit={(e) => void add(e)} aria-label="Nouvelle fiche de veille">
            <label className="field">
              <span>Résumé du post, dans tes mots</span>
              <textarea
                className="field-in"
                rows={3}
                maxLength={600}
                required
                autoFocus
                value={draft.summary}
                onChange={(e) => setDraft({ ...draft, summary: e.target.value })}
                placeholder="Ce que dit le post sur ce que les équipes cherchent"
              />
            </label>
            <label className="field">
              <span>Compétences et outils que le post cite</span>
              <input
                className="field-in"
                required
                value={draft.skills}
                onChange={(e) => setDraft({ ...draft, skills: e.target.value })}
                placeholder="Python, SQL, dbt, conception de système"
                aria-describedby="vl-skills-hint"
              />
              <small id="vl-skills-hint" className="hint">
                Sépare-les par des virgules. Seulement ce que le post nomme : rien de déduit.
                {preview.length ? ` ${preview.length} retenue${preview.length > 1 ? "s" : ""} : ${preview.join(", ")}.` : ""}
              </small>
            </label>
            <div className="vl-form-row">
              <label className="field">
                <span>Lien du post</span>
                <input className="field-in" type="url" inputMode="url" value={draft.url} onChange={(e) => setDraft({ ...draft, url: e.target.value })} placeholder="https://www.linkedin.com/posts/…" />
              </label>
              <label className="field">
                <span>Auteur</span>
                <input className="field-in" maxLength={200} value={draft.author} onChange={(e) => setDraft({ ...draft, author: e.target.value })} />
              </label>
              <label className="field">
                <span>Date du post</span>
                <input className="field-in" type="date" value={draft.postedOn} onChange={(e) => setDraft({ ...draft, postedOn: e.target.value })} />
              </label>
            </div>
            <div className="dcard-foot">
              <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
                Ajouter la fiche
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAdding(false)}>
                Annuler
              </button>
            </div>
          </form>
        ) : null}

        {available && posts.length === 0 && !adding ? (
          <section className="dcard">
            <p className="dempty">
              Aucune fiche pour l&apos;instant. Garde un post qui parle de compétences recherchées : résume-le ici avec son lien, ou dis à Claude
              (ou ChatGPT) « ajoute ce post à ma veille » avec sa capture : le rôle visé, les compétences, les projets à faire et les sources
              arrivent ici.
            </p>
          </section>
        ) : null}

        {posts.length ? (
          <div className="vl-grid">
            <section className="panel vl-top" aria-labelledby="vl-top-h">
              <div className="group-head">
                <span id="vl-top-h">Les plus demandées</span>
                <span className="n">{cited.length}</span>
              </div>
              <ol className="vl-skills">
                {cited.slice(0, 25).map((c) => {
                  const on = skill === c.key;
                  return (
                    <li key={c.key}>
                      <Link
                        href={on ? pathname : `${pathname}?competence=${encodeURIComponent(c.key)}`}
                        className={on ? "on" : undefined}
                        aria-current={on ? "true" : undefined}
                        scroll={false}
                      >
                        <span className="lbl">
                          {c.label}
                          {c.core ? (
                            <span className="vl-core" title={`Indispensable dans ${c.core} fiche${c.core > 1 ? "s" : ""}`}>
                              <span className="sr-only">, indispensable dans {c.core}</span>
                            </span>
                          ) : null}
                        </span>
                        <span className="vl-bar" aria-hidden="true">
                          <span style={{ width: `${Math.max(8, (c.count / top) * 100)}%` }} />
                        </span>
                        <span className="n">{c.count}</span>
                      </Link>
                    </li>
                  );
                })}
              </ol>
              <p className="vl-note">
                Une compétence compte une fois par fiche ; PostgreSQL et SQL comptent ensemble.
                {coreShown ? (
                  <>
                    {" "}
                    <span className="vl-core" aria-hidden="true" /> dite indispensable par au moins une fiche.
                  </>
                ) : null}
              </p>
            </section>

            <div className="vl-main">
              {skillLabel ? (
                <p className="vl-filter" role="status">
                  {shown.length} fiche{shown.length > 1 ? "s citent" : " cite"} <b>{skillLabel}</b>
                  <Link className="later" href={pathname} scroll={false}>
                    Toutes les fiches
                  </Link>
                </p>
              ) : null}
              {targets.length ? (
                <section className="vt-list" aria-label="Cibles">
                  {targets.map((p) => (
                    <TargetCard
                      key={p.id}
                      post={p}
                      image={p.imagePath ? (images[p.id] ?? null) : null}
                      demand={demands[p.id] ?? null}
                      pathname={pathname}
                      skill={skill}
                      onToggleProject={(i, done) => toggleProject(p, i, done)}
                      onClearImage={() => void clearImage(p)}
                      onRemove={() => void remove(p)}
                    />
                  ))}
                </section>
              ) : null}
              {plain.length ? (
                <section className="panel feed vl-posts" aria-labelledby="vl-posts-h">
                  <div className="group-head">
                    <span id="vl-posts-h">{targets.length ? "Posts" : "Fiches"}</span>
                    <span className="n">{plain.length}</span>
                  </div>
                  {plain.map((p) => (
                    <article key={p.id} className="feed-row vl-post">
                      <span className="f-body">
                        <span className="vl-sum">{p.summary}</span>
                        <span className="vl-chips">
                          {p.skills.map((s) => (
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
                        <span className="f-meta">
                          {p.author ? <b>{p.author}</b> : null}
                          {p.postedOn ? <span>{p.author ? " · " : ""}post du {day(p.postedOn)}</span> : null}
                          <span>
                            {p.author || p.postedOn ? " · " : ""}gardé le {day(p.savedOn)}
                          </span>
                          {ORIGIN[p.origin] ? <span> · {ORIGIN[p.origin]}</span> : null}
                        </span>
                      </span>
                      <span className="iv-right vl-acts">
                        {p.sourceUrl ? (
                          <a href={p.sourceUrl} target="_blank" rel="noopener noreferrer" className="vl-src">
                            {host(p.sourceUrl)}
                            <Icon name="external" size={12} />
                          </a>
                        ) : null}
                        <button type="button" className="btn btn-subtle btn-sm" onClick={() => void remove(p)} aria-label="Retirer cette fiche">
                          <Icon name="trash" size={13} />
                        </button>
                      </span>
                    </article>
                  ))}
                </section>
              ) : null}
            </div>
          </div>
        ) : null}
      </main>
    </div>
  );
}
