"use client";

/**
 * « Mes compétences », passe 2 (choix de Ben dans le labo du 30/11, direction « Note ») : la liste
 * des sujets à gauche, en titres seuls (Compétences, Projets ; « récents ▾ » dans le premier titre
 * de groupe), le sujet ouvert à droite comme une page Obsidian. La liste ne montre que les sujets
 * de la personne ; les devinés et les retirés se rouvrent en bas. Chaque ligne a son ⋯ au survol :
 * retirer de la liste (229), renommer, supprimer. Clavier : j / k changent de sujet, / va à la
 * recherche. Sur un téléphone : la liste, puis le sujet en plein écran avec un retour.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { createSubjectAction, deleteSubjectAction, renameSubjectAction, setHiddenAction } from "@/lib/subjects/actions";
import {
  isShelved,
  shelfCount,
  sortSubjects,
  subjectHref,
  subjectOrder,
  visibleSubjects,
  type SubjectKind,
  type SubjectList,
  type SubjectRow,
  type SubjectSort,
  type SubjectView,
} from "@/lib/subjects/model";
import { typingIn } from "@/lib/questions/keys";
import { Icon } from "@/components/ui/icons";
import { SubjectPanel } from "./subject-panel";

const SORT_KEY = "kairo.competences.sort";
const SORT_LABELS: Record<SubjectSort, string> = {
  recent: "récents",
  alpha: "A → Z",
};

/** Ce que la personne vient de changer, en attendant la liste relue par le serveur. */
type Patch = Record<string, { hidden?: boolean; label?: string; deleted?: boolean; kept?: boolean }>;

function applyPatch(list: SubjectList, patch: Patch): SubjectList {
  const one = (rows: SubjectRow[]) =>
    rows
      .filter((r) => !patch[r.key]?.deleted)
      .map((r) => {
        const p = patch[r.key];
        if (!p) return r;
        return {
          ...r,
          label: p.label ?? r.label,
          hidden: p.hidden ?? r.hidden,
          guessed: p.kept || p.label || p.hidden !== undefined ? false : r.guessed,
        };
      });
  return { skills: one(list.skills), projects: one(list.projects) };
}

interface RowAction {
  id: string;
  label: string;
  danger?: boolean;
  run: () => void;
}

/**
 * Le ⋯ d'une ligne. Le menu est rendu dans `body`, en position fixe (la liste défile et le
 * couperait), ancré sous le bouton, au-dessus quand la place manque ; il se ferme au défilement,
 * à Échap, au clic ailleurs.
 */
function RowMenu({ label, actions }: { label: string; actions: RowAction[] }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<CSSProperties | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const close = useCallback((focus = false) => {
    setOpen(false);
    if (focus) trigger.current?.focus();
  }, []);

  useLayoutEffect(() => {
    if (!open || !trigger.current) return;
    const r = trigger.current.getBoundingClientRect();
    const h = menu.current?.offsetHeight ?? 120;
    const right = Math.max(8, window.innerWidth - r.right);
    setPos(r.bottom + 4 + h > window.innerHeight - 8 ? { right, bottom: window.innerHeight - r.top + 4 } : { right, top: r.bottom + 4 });
    menu.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const out = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!wrap.current?.contains(t) && !menu.current?.contains(t)) close();
    };
    const away = () => close();
    document.addEventListener("mousedown", out);
    window.addEventListener("scroll", away, true);
    window.addEventListener("resize", away);
    return () => {
      document.removeEventListener("mousedown", out);
      window.removeEventListener("scroll", away, true);
      window.removeEventListener("resize", away);
    };
  }, [open, close]);

  function onKey(e: ReactKeyboardEvent<HTMLDivElement>) {
    const items = Array.from(menu.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? []);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const i = items.indexOf(document.activeElement as HTMLElement);
      items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close(true);
    } else if (e.key === "Tab") close();
  }

  return (
    <div className="sbj-rmenu" ref={wrap}>
      <button
        ref={trigger}
        type="button"
        className="sbj-ra"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Actions pour « ${label} »`}
        onClick={() => setOpen((v) => !v)}
      >
        <Icon name="more" size={15} />
      </button>
      {open
        ? createPortal(
            <div
              ref={menu}
              className="menu sbj-menu"
              role="menu"
              aria-label={label}
              style={pos ?? { visibility: "hidden" }}
              onKeyDown={onKey}
            >
              {actions.map((a, i) => (
                <button
                  key={a.id}
                  type="button"
                  role="menuitem"
                  className={`${a.danger ? "danger" : ""}${a.danger && i > 0 ? " sep" : ""}` || undefined}
                  onClick={() => {
                    close(true);
                    a.run();
                  }}
                >
                  {a.label}
                </button>
              ))}
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}

function RenameField({ row, onDone }: { row: SubjectRow; onDone: (label: string | null) => void }) {
  const [name, setName] = useState(row.label);
  const done = useRef(false);
  const finish = (v: string | null) => {
    if (done.current) return;
    done.current = true;
    onDone(v);
  };
  return (
    <input
      className="sbj-rename"
      value={name}
      maxLength={120}
      aria-label={`Nouveau nom de « ${row.label} »`}
      autoFocus
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setName(e.target.value)}
      onBlur={() => finish(name)}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          finish(name);
        } else if (e.key === "Escape") {
          e.preventDefault();
          finish(null);
        }
      }}
    />
  );
}

function Group({
  title,
  rows,
  current,
  sortCtl,
  renaming,
  actionsOf,
  onRenamed,
}: {
  title: string;
  rows: SubjectRow[];
  current: string | null;
  sortCtl: React.ReactNode;
  renaming: string | null;
  actionsOf: (r: SubjectRow) => RowAction[];
  onRenamed: (r: SubjectRow, label: string | null) => void;
}) {
  if (!rows.length) return null;
  return (
    <section className="sbj-grp" aria-label={title}>
      <h2>
        <span>{title}</span>
        {sortCtl}
      </h2>
      <ul>
        {rows.map((r) => (
          <li key={r.key} className={`sbj-row${r.key === current ? " on" : ""}${isShelved(r) ? " shelved" : ""}`}>
            {renaming === r.key ? (
              <RenameField row={r} onDone={(label) => onRenamed(r, label)} />
            ) : (
              <>
                <Link href={subjectHref(r.key)} aria-current={r.key === current ? "page" : undefined}>
                  <span className="t">{r.label}</span>
                  {r.hidden ? <span className="sbj-tag">retiré</span> : null}
                </Link>
                <RowMenu label={r.label} actions={actionsOf(r)} />
              </>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function NewSubject({ subjectsAvailable, onDone }: { subjectsAvailable: boolean; onDone: () => void }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [kind, setKind] = useState<SubjectKind>("skill");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy || !name.trim()) return;
    setBusy(true);
    const res = await createSubjectAction(name, kind);
    setBusy(false);
    if (!res.ok) return toast.error(res.error);
    if (!res.value.created) toast("Ce sujet existe déjà : le voici.");
    onDone();
    router.push(subjectHref(res.value.key));
    router.refresh();
  }

  return (
    <form className="sbj-new" onSubmit={(e) => void submit(e)}>
      <label htmlFor="sbj-new-name">Nom du sujet</label>
      <input
        id="sbj-new-name"
        className="field-in"
        value={name}
        maxLength={40}
        placeholder="Probabilités, Biosynex…"
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") onDone();
        }}
        autoFocus
      />
      <fieldset className="sbj-kinds">
        <legend className="sr-only">Sorte de sujet</legend>
        <label>
          <input type="radio" name="sbj-kind" checked={kind === "skill"} onChange={() => setKind("skill")} /> Compétence
        </label>
        <label>
          <input
            type="radio"
            name="sbj-kind"
            checked={kind === "project"}
            onChange={() => setKind("project")}
            disabled={!subjectsAvailable}
          />{" "}
          Projet
        </label>
      </fieldset>
      {!subjectsAvailable ? <p className="sbj-mute">Les projets ne sont pas encore disponibles.</p> : null}
      <div className="sbj-acts">
        <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !name.trim()}>
          Créer
        </button>
        <button type="button" className="btn btn-subtle btn-sm" onClick={onDone}>
          Annuler
        </button>
      </div>
    </form>
  );
}

/** « Supprimer « RAG » ? » : une fenêtre native (Échap la ferme, le focus y reste). */
function DeleteDialog({ row, onClose, onConfirm }: { row: SubjectRow | null; onClose: () => void; onConfirm: (r: SubjectRow) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const keep = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (row && !d.open) {
      d.showModal();
      keep.current?.focus();
    } else if (!row && d.open) d.close();
  }, [row]);
  return (
    <dialog
      ref={ref}
      className="sbj-dlg"
      aria-labelledby="sbj-dlg-t"
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
    >
      {row ? (
        <div className="sbj-dlg-in">
          <h2 id="sbj-dlg-t">Supprimer « {row.label} » ?</h2>
          <p>
            Ta note sur ce sujet est effacée, avec les lignes de Mon CV que tu y avais reliées.
            {row.questions ? " Ses questions restent dans Entraînement, avec leur compétence." : ""}
          </p>
          <div className="sbj-acts">
            <button type="button" className="btn sbj-danger btn-sm" onClick={() => onConfirm(row)}>
              Supprimer le sujet
            </button>
            <button ref={keep} type="button" className="btn btn-subtle btn-sm" onClick={onClose}>
              Garder
            </button>
          </div>
        </div>
      ) : null}
    </dialog>
  );
}

function shelfLabel({ guessed, hidden }: { guessed: number; hidden: number }): string {
  const n = guessed + hidden;
  if (!hidden) return guessed > 1 ? `${guessed} sujets devinés de tes questions` : "1 sujet deviné de tes questions";
  if (!guessed) return hidden > 1 ? `${hidden} sujets retirés` : "1 sujet retiré";
  return `${n} sujets devinés ou retirés`;
}

export function SubjectsPage({
  list,
  view,
  explicit,
  coursesAvailable,
  subjectsAvailable,
  hiddenAvailable,
  cvAvailable,
}: {
  list: SubjectList;
  view: SubjectView | null;
  /** Un sujet nommé dans l'adresse : sur un téléphone, il s'ouvre en plein écran. */
  explicit: boolean;
  coursesAvailable: boolean;
  subjectsAvailable: boolean;
  /** La 229 : sans elle, pas de « Retirer de la liste ». */
  hiddenAvailable: boolean;
  cvAvailable: boolean;
}) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [creating, setCreating] = useState(false);
  const [sort, setSort] = useState<SubjectSort>("recent");
  const [showShelved, setShowShelved] = useState(false);
  const [patch, setPatch] = useState<Patch>({});
  const [renaming, setRenaming] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<SubjectRow | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  // Le tri choisi est un confort de cet appareil.
  useEffect(() => {
    try {
      if (localStorage.getItem(SORT_KEY) === "alpha") setSort("alpha");
    } catch {}
  }, []);
  // La liste relue par le serveur fait foi : les changements en attente s'effacent.
  useEffect(() => setPatch({}), [list]);

  const all = useMemo(() => sortSubjects(applyPatch(list, patch), sort), [list, patch, sort]);
  const shown = useMemo(() => visibleSubjects(all, q, showShelved), [all, q, showShelved]);
  const shelf = useMemo(() => shelfCount(all), [all]);
  const order = useMemo(() => subjectOrder(shown), [shown]);
  const current = view?.key ?? null;
  const anySubject = all.skills.length + all.projects.length > 0;

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || typingIn(e.target)) return;
      if (e.key === "/") {
        e.preventDefault();
        searchRef.current?.focus();
        return;
      }
      if ((e.key === "j" || e.key === "k") && order.length > 1) {
        e.preventDefault();
        const at = current ? order.indexOf(current) : -1;
        const next = order[(at + (e.key === "j" ? 1 : order.length - 1) + order.length) % order.length];
        router.push(subjectHref(next), { scroll: false });
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [order, current, router]);

  function toggleSort() {
    const next: SubjectSort = sort === "recent" ? "alpha" : "recent";
    setSort(next);
    try {
      localStorage.setItem(SORT_KEY, next);
    } catch {}
  }

  const change = (key: string, p: Patch[string]) => setPatch((all) => ({ ...all, [key]: { ...all[key], ...p } }));
  const undo = (key: string) => setPatch((all) => Object.fromEntries(Object.entries(all).filter(([k]) => k !== key)));

  async function hide(r: SubjectRow, hidden: boolean) {
    change(r.key, { hidden });
    const res = await setHiddenAction(r.key, r.label, hidden);
    if (!res.ok) {
      undo(r.key);
      return toast.error(res.error);
    }
    if (hidden)
      toast(`« ${r.label} » retiré de ta liste.`, {
        action: { label: "Annuler", onClick: () => void hide(r, false) },
      });
    router.refresh();
  }

  async function keep(r: SubjectRow) {
    change(r.key, { kept: true });
    const res = await createSubjectAction(r.label, r.kind);
    if (!res.ok) {
      undo(r.key);
      return toast.error(res.error);
    }
    router.refresh();
  }

  async function rename(r: SubjectRow, label: string | null) {
    setRenaming(null);
    const name = label?.trim() ?? "";
    if (!name || name === r.label) return;
    change(r.key, { label: name });
    const res = await renameSubjectAction(r.key, name);
    if (!res.ok) {
      undo(r.key);
      return toast.error(res.error);
    }
    router.refresh();
  }

  async function remove(r: SubjectRow) {
    setDeleting(null);
    change(r.key, { deleted: true });
    const res = await deleteSubjectAction(r.key);
    if (!res.ok) {
      undo(r.key);
      return toast.error(res.error);
    }
    toast(`« ${r.label} » supprimé.`);
    if (r.key === current) router.push("/competences");
    router.refresh();
  }

  function actionsOf(r: SubjectRow): RowAction[] {
    const out: RowAction[] = [];
    if (r.hidden) {
      if (hiddenAvailable)
        out.push({
          id: "show",
          label: "Remettre dans la liste",
          run: () => void hide(r, false),
        });
    } else if (r.guessed)
      out.push({
        id: "keep",
        label: "Garder dans ma liste",
        run: () => void keep(r),
      });
    else if (hiddenAvailable)
      out.push({
        id: "hide",
        label: "Retirer de la liste",
        run: () => void hide(r, true),
      });
    if (coursesAvailable)
      out.push({
        id: "rename",
        label: "Renommer",
        run: () => setRenaming(r.key),
      });
    // Un sujet deviné n'a rien à supprimer : ni cours, ni ajouts, ni lignes liées.
    if (coursesAvailable && !r.guessed)
      out.push({
        id: "delete",
        label: "Supprimer le sujet…",
        danger: true,
        run: () => setDeleting(r),
      });
    return out;
  }

  const sortCtl = (
    <button
      type="button"
      className="sbj-sort"
      onClick={toggleSort}
      aria-label={`Trier : ${sort === "recent" ? "les plus récents d'abord" : "de A à Z"}. Changer.`}
    >
      {SORT_LABELS[sort]} <Icon name="chevron" size={11} />
    </button>
  );
  const nothing = shown.skills.length + shown.projects.length === 0;
  const shelved = shelf.guessed + shelf.hidden;

  // Le shell bloque le document : la page défile dans son propre `.scroll`, comme les autres écrans.
  return (
    <div className="scroll">
      <div className={`page sbj-page${explicit ? " is-subject" : ""}`}>
        <h1 className="sr-only">Mes compétences</h1>
        <div className="sbj-grid">
          <nav className="sbj-list" aria-label="Mes sujets">
            {anySubject ? (
              <label className="sbj-search">
                <span className="sr-only">Chercher un sujet</span>
                <Icon name="search" size={14} />
                <input
                  ref={searchRef}
                  type="search"
                  value={q}
                  placeholder="Chercher"
                  onChange={(e) => setQ(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      setQ("");
                      e.currentTarget.blur();
                    }
                  }}
                />
                <kbd aria-hidden="true">/</kbd>
              </label>
            ) : null}
            <Group
              title="Compétences"
              rows={shown.skills}
              current={current}
              sortCtl={sortCtl}
              renaming={renaming}
              actionsOf={actionsOf}
              onRenamed={(r, l) => void rename(r, l)}
            />
            <Group
              title="Projets"
              rows={shown.projects}
              current={current}
              sortCtl={shown.skills.length ? null : sortCtl}
              renaming={renaming}
              actionsOf={actionsOf}
              onRenamed={(r, l) => void rename(r, l)}
            />
            {anySubject && nothing ? (
              <p className="sbj-mute sbj-none">{q.trim() ? "Aucun sujet ne porte ce nom." : "Aucun sujet dans ta liste pour l'instant."}</p>
            ) : null}
            <div className="sbj-lfoot">
              {shelved && !q.trim() ? (
                <button type="button" className="sbj-foot" aria-expanded={showShelved} onClick={() => setShowShelved((v) => !v)}>
                  {showShelved ? (
                    "Masquer ces sujets"
                  ) : (
                    <>
                      {shelfLabel(shelf)} · <u>Afficher</u>
                    </>
                  )}
                </button>
              ) : null}
              {creating ? (
                <NewSubject subjectsAvailable={subjectsAvailable} onDone={() => setCreating(false)} />
              ) : coursesAvailable ? (
                <button type="button" className="sbj-foot sbj-new-btn" onClick={() => setCreating(true)}>
                  <Icon name="plus" size={12} /> Nouveau sujet
                </button>
              ) : null}
            </div>
          </nav>

          <main className="sbj-detail" aria-label={view ? view.label : "Sujet"}>
            <Link className="sbj-back" href="/competences">
              <Icon name="chevron" size={14} className="sbj-back-i" /> Mes compétences
            </Link>
            {view ? (
              <SubjectPanel
                key={view.key}
                view={view}
                coursesAvailable={coursesAvailable}
                subjectsAvailable={subjectsAvailable}
                cvAvailable={cvAvailable}
              />
            ) : (
              <div className="sbj-empty">
                <p>
                  <strong>Pas encore de sujet.</strong> Note un entretien : ses questions apportent leurs compétences ici. Ou crée un sujet
                  toi-même, une compétence (RAG, Probabilités) ou un projet dont tu parles en entretien.
                </p>
                {coursesAvailable ? (
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => setCreating(true)}>
                    <Icon name="plus" size={14} /> Nouveau sujet
                  </button>
                ) : null}
              </div>
            )}
          </main>
        </div>
      </div>
      <DeleteDialog row={deleting} onClose={() => setDeleting(null)} onConfirm={(r) => void remove(r)} />
    </div>
  );
}
