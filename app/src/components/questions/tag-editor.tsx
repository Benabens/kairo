"use client";

/**
 * Les compétences d'une question, modifiables. Une proposition des règles se GARDE ou se RETIRE
 * (elle ne revient pas) ; une compétence posée se retire ; une nouvelle s'ajoute par son nom
 * (le vocabulaire de Kairo ou un nom libre). Chaque proposition dit pourquoi elle est là.
 */
import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { setQuestionTagAction } from "@/lib/questions/actions";
import type { QuestionTag } from "@/lib/questions/model";
import { tagLabel, vocabularyKey, normalizeTag } from "@/lib/questions/tags";
import { Icon } from "@/components/ui/icons";

export function TagEditor({
  exerciseId,
  initialTags,
  initialRemoved,
  suggestions,
  disabled,
}: {
  exerciseId: string;
  initialTags: QuestionTag[];
  initialRemoved: QuestionTag[];
  /** Les noms proposés à l'ajout : le vocabulaire et les compétences déjà créées par la personne. */
  suggestions: string[];
  disabled: boolean;
}) {
  const router = useRouter();
  const listId = useId();
  const [tags, setTags] = useState(initialTags);
  const [removed, setRemoved] = useState(initialRemoved);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  async function apply(nameOrKey: string, state: "added" | "removed" | "none", next: () => void, undo: () => void) {
    setBusy(true);
    next();
    const res = await setQuestionTagAction(exerciseId, nameOrKey, state);
    setBusy(false);
    if (!res.ok) {
      undo();
      return toast.error(res.error);
    }
    router.refresh();
  }

  function keep(t: QuestionTag) {
    const before = tags;
    void apply(t.key, "added", () => setTags(tags.map((x) => (x.key === t.key ? { ...x, origin: "person" } : x))), () => setTags(before));
  }

  function remove(t: QuestionTag) {
    const [beforeTags, beforeRemoved] = [tags, removed];
    // Une proposition des règles (même gardée) se retire pour de bon ; une compétence posée à la main s'efface.
    const proposed = t.reason !== null;
    void apply(
      t.key,
      proposed ? "removed" : "none",
      () => {
        setTags(tags.filter((x) => x.key !== t.key));
        if (proposed) setRemoved([...removed, { ...t, origin: "rule" }]);
      },
      () => {
        setTags(beforeTags);
        setRemoved(beforeRemoved);
      },
    );
  }

  function restore(t: QuestionTag) {
    const [beforeTags, beforeRemoved] = [tags, removed];
    void apply(
      t.key,
      "none",
      () => {
        setRemoved(removed.filter((x) => x.key !== t.key));
        setTags([...tags, t]);
      },
      () => {
        setTags(beforeTags);
        setRemoved(beforeRemoved);
      },
    );
  }

  function add(e: FormEvent) {
    e.preventDefault();
    const typed = name.trim();
    if (!typed) return;
    const key = vocabularyKey(typed) ?? normalizeTag(typed);
    if (!key) return toast.error("Une compétence se nomme avec des lettres ou des chiffres.");
    if (tags.some((t) => t.key === key)) {
      setName("");
      return;
    }
    const was = removed.find((t) => t.key === key);
    const tag: QuestionTag = { key, label: tagLabel(key, vocabularyKey(typed) ? null : typed), origin: "person", reason: was?.reason ?? null };
    const [beforeTags, beforeRemoved] = [tags, removed];
    setName("");
    void apply(
      typed,
      "added",
      () => {
        setTags([...tags, tag]);
        setRemoved(removed.filter((t) => t.key !== key));
      },
      () => {
        setTags(beforeTags);
        setRemoved(beforeRemoved);
      },
    );
  }

  return (
    <div className="ivq-tagedit">
      {tags.length === 0 ? <p className="iv-empty-line">Aucune compétence : ajoute celle que cette question travaille.</p> : null}
      <ul className="ivq-tagrows">
        {tags.map((t) => (
          <li key={t.key} className={t.origin === "rule" ? "proposed" : undefined}>
            <span className={`ivq-tag${t.origin === "rule" ? " proposed" : ""}`}>{t.label}</span>
            <span className="why">{t.origin === "rule" ? `Proposée : ${t.reason}` : t.reason ? "Gardée" : "Posée par toi"}</span>
            <span className="ivq-tag-acts">
              {t.origin === "rule" ? (
                <button type="button" className="btn btn-subtle btn-sm" onClick={() => keep(t)} disabled={busy || disabled} aria-label={`Garder la compétence ${t.label}`}>
                  <Icon name="check" size={13} /> Garder
                </button>
              ) : null}
              <button type="button" className="btn btn-subtle btn-sm" onClick={() => remove(t)} disabled={busy || disabled} aria-label={`Retirer la compétence ${t.label}`}>
                <Icon name="x" size={13} />
              </button>
            </span>
          </li>
        ))}
      </ul>
      {removed.length ? (
        <p className="ivq-removed">
          Retirées :{" "}
          {removed.map((t, i) => (
            <span key={t.key}>
              {i > 0 ? ", " : null}
              {t.label}{" "}
              <button type="button" className="ivq-linkbtn" onClick={() => restore(t)} disabled={busy || disabled}>
                remettre
              </button>
            </span>
          ))}
        </p>
      ) : null}
      <form className="ivq-tagadd" onSubmit={add}>
        <input
          className="field-in"
          list={listId}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Une compétence"
          aria-label="Ajouter une compétence"
          maxLength={40}
          disabled={disabled}
        />
        <datalist id={listId}>
          {suggestions.map((s) => <option key={s} value={s} />)}
        </datalist>
        <button type="submit" className="btn btn-ghost btn-sm" disabled={busy || disabled || !name.trim()}>
          Ajouter
        </button>
      </form>
    </div>
  );
}
