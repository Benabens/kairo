"use client";

/**
 * Leviers › Veille compétences : une fiche par post gardé (LinkedIn le plus souvent) — le résumé
 * dans tes mots, les compétences et outils QUE LE POST CITE, son auteur, son lien, sa date — et
 * les compétences les plus citées, toutes fiches confondues. Une compétence se clique : les
 * fiches qui la citent. Depuis Claude : « ajoute ce post à ma veille » (`ajouter_veille`).
 */
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useMemo, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { formatDateShort } from "@/lib/format";
import { addPostAction, deletePostAction, restorePostAction, type PostDraft } from "@/lib/leviers/veille-actions";
import { citedSkills, cleanSkills, skillKey, type SkillPost } from "@/lib/leviers/veille";
import { Icon } from "@/components/ui/icons";
import { LeviersTabs } from "./leviers-tabs";

const day = (d: string) => formatDateShort(`${d}T12:00:00Z`);
const ORIGIN: Record<SkillPost["origin"], string | null> = { app: null, mcp: "depuis Claude", vault: "depuis ton vault" };
const EMPTY: PostDraft = { summary: "", skills: "", author: "", url: "", postedOn: "" };

function host(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

export function VeillePage({ initial, available, skill }: { initial: SkillPost[]; available: boolean; skill: string | null }) {
  const router = useRouter();
  const pathname = usePathname();
  const [posts, setPosts] = useState(initial);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState<PostDraft>(EMPTY);
  const [busy, setBusy] = useState(false);
  const cited = useMemo(() => citedSkills(posts), [posts]);
  const top = cited[0]?.count ?? 0;
  const shown = skill ? posts.filter((p) => p.skills.some((s) => skillKey(s) === skill)) : posts;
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

  return (
    <div className="scroll">
      <main className="inbox lv-page vl-page">
        <LeviersTabs current="veille" />
        <div className="inbox-head lv-head">
          <div>
            <h1>Veille compétences</h1>
            <p className="page-sum">
              Ce que les posts que tu gardes disent des compétences recherchées : une fiche par post, et les compétences qui reviennent le plus.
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
              « ajoute ce post à ma veille compétences » en collant son texte.
            </p>
          </section>
        ) : null}

        {posts.length ? (
          <div className="vl-grid">
            <section className="panel vl-top" aria-labelledby="vl-top-h">
              <div className="group-head">
                <span id="vl-top-h">Les plus citées</span>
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
                        <span className="lbl">{c.label}</span>
                        <span className="vl-bar" aria-hidden="true">
                          <span style={{ width: `${Math.max(8, (c.count / top) * 100)}%` }} />
                        </span>
                        <span className="n">{c.count}</span>
                      </Link>
                    </li>
                  );
                })}
              </ol>
              <p className="vl-note">Une compétence compte une fois par fiche ; PostgreSQL et SQL comptent ensemble.</p>
            </section>

            <section className="panel feed vl-posts" aria-labelledby="vl-posts-h">
              <div className="group-head">
                <span id="vl-posts-h">{skillLabel ? `Fiches qui citent ${skillLabel}` : "Fiches"}</span>
                <span className="n">{shown.length}</span>
                {skill ? (
                  <Link className="later" href={pathname} scroll={false}>
                    Toutes les fiches
                  </Link>
                ) : null}
              </div>
              {shown.map((p) => (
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
          </div>
        ) : null}
      </main>
    </div>
  );
}
