"use client";

/**
 * Réseau › Chemins — à droite : ton parcours (ce que tu as dit de toi : écoles, employeurs,
 * groupes, villes) et ton carnet (tes exports LinkedIn, Google, vCard).
 *
 * Le fichier d'export est lu DANS LE NAVIGATEUR (`carnet-import.ts`) : seuls le nom,
 * l'entreprise, le poste, la date de connexion, le profil LinkedIn et l'e-mail partent, par
 * lots de mille. Rien n'entre dans ton parcours sans un clic ; une ligne du profil candidat
 * se reprend, elle n'est jamais reprise d'office.
 */
import { useRef, useState } from "react";
import { toast } from "sonner";
import { CARNET_CHUNK, CARNET_MAX_BYTES, parseCarnet, type CarnetParse } from "@/lib/reseau/carnet-import";
import { formatCount } from "@/lib/format";
import { dayMonth } from "@/lib/reseau/dates";
import { addSelfTie, deleteCarnet, importCarnetChunk, removeSelfTie, type SelfSuggestion, type SelfTieInput } from "@/lib/reseau/paths-actions";
import type { CarnetSource } from "@/lib/reseau/paths";
import { useNetworkState } from "@/lib/reseau/store";
import type { OrgKind, RelationKind } from "@/lib/reseau/types";
import type { SelfTieView } from "@/lib/reseau/paths-server";
import type { SideData } from "./chemins-page";
import { Icon } from "./ui";

const CARNET_LABELS: Record<CarnetSource, string> = { linkedin: "LinkedIn", google: "Contacts Google", vcard: "Carnet vCard" };

const SELF_RELATION: Record<OrgKind, { value: RelationKind; label: string }[]> = {
  école: [
    { value: "current", label: "j'y étudie" },
    { value: "past", label: "j'y ai étudié" },
  ],
  entreprise: [
    { value: "current", label: "j'y travaille" },
    { value: "intern", label: "j'y ai fait un stage" },
    { value: "past", label: "j'y ai travaillé" },
  ],
  club: [
    { value: "current", label: "j'en suis membre" },
    { value: "past", label: "j'en ai été membre" },
  ],
  event: [{ value: "past", label: "j'y étais" }],
};

export function CheminsAside({ side, error, onChanged }: { side: SideData | null; error: string | null; onChanged: () => Promise<void> }) {
  return (
    <aside className="c-aside" aria-label="Ton parcours et ton carnet">
      <SelfPanel side={side} error={error} onChanged={onChanged} />
      <CarnetPanel side={side} onChanged={onChanged} />
    </aside>
  );
}

/* ------------------------------------------------------------------ */
/* Ton parcours                                                       */
/* ------------------------------------------------------------------ */

type AddKind = "école" | "entreprise" | "club" | "groupe" | "ville";

const ADD_LABELS: Record<AddKind, { button: string; field: string }> = {
  école: { button: "École", field: "École" },
  entreprise: { button: "Entreprise", field: "Entreprise" },
  club: { button: "Club", field: "Club ou association" },
  groupe: { button: "Groupe", field: "Groupe dont tu fais partie" },
  ville: { button: "Ville", field: "Ville où tu vis" },
};

function SelfPanel({ side, error, onChanged }: { side: SideData | null; error: string | null; onChanged: () => Promise<void> }) {
  const net = useNetworkState();
  const [adding, setAdding] = useState<AddKind | null>(null);
  const [name, setName] = useState("");
  const [relation, setRelation] = useState<RelationKind>("current");
  const [groupId, setGroupId] = useState("");
  const [busy, setBusy] = useState(false);

  const self = side?.self ?? null;
  const taken = new Set((self ?? []).flatMap((s) => (s.tie.kind === "group" ? [s.tie.groupId] : [])));
  const freeGroups = net.groups.filter((g) => !taken.has(g.id));

  async function save(input: SelfTieInput, source: "saisie" | "profil" = "saisie") {
    setBusy(true);
    const r = await addSelfTie(input, source);
    setBusy(false);
    if (!r.ok) {
      toast.error(r.error);
      return;
    }
    setAdding(null);
    setName("");
    await onChanged();
  }

  async function remove(id: string) {
    const r = await removeSelfTie(id);
    if (r.ok) await onChanged();
    else toast.error(r.error);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!adding) return;
    if (adding === "ville") void save({ kind: "city", city: name });
    else if (adding === "groupe") {
      if (groupId) void save({ kind: "group", groupId });
    } else void save({ kind: "organization", orgName: name, orgKind: adding, relation });
  }

  function suggestion(s: SelfSuggestion) {
    if (s.kind === "city") return save({ kind: "city", city: s.name }, "profil");
    return save({ kind: "organization", orgName: s.name, orgKind: s.orgKind ?? "entreprise", relation: s.relation ?? "current" }, "profil");
  }

  return (
    <section className="panel c-sect c-side" aria-labelledby="c-self">
      <h2 id="c-self" className="c-h">Ton parcours</h2>
      <p className="c-sect-note">Ce que tu partages avec quelqu&apos;un ouvre une porte. Kairo n&apos;y met rien sans toi.</p>
      {error ? <p className="net-hint" role="alert">{error}</p> : null}
      {side === null && !error ? <p className="net-hint" role="status">Chargement…</p> : null}
      {side && self === null ? <p className="net-hint">Ton parcours n&apos;est pas encore disponible sur cette base.</p> : null}
      {self && self.length > 0 ? (
        <ul className="c-ties">
          {self.map((s) => (
            <li key={s.id} className="c-tie">
              <span className="c-tie-name">{s.label}</span>
              <span className="c-tie-kind">{tieKindLabel(s, net.organizations)}</span>
              <button type="button" className="iconbtn r-x" aria-label={`Retirer ${s.label} de ton parcours`} onClick={() => remove(s.id)}>
                <Icon name="close" size={12} />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {self && self.length === 0 ? <p className="net-hint">Rien encore : ajoute ton école, ta ville, tes groupes.</p> : null}

      {self && side && side.suggestions.length > 0 ? (
        <div className="c-suggest">
          <span className="net-hint">De ton profil candidat :</span>
          {side.suggestions.map((s) => (
            <button key={`${s.kind}-${s.name}`} type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void suggestion(s)} title={s.why}>
              <Icon name="plus" size={12} /> {s.name}
            </button>
          ))}
        </div>
      ) : null}

      {self ? (
        adding ? (
          <form className="r-form c-addtie" onSubmit={submit}>
            {adding === "groupe" ? (
              freeGroups.length === 0 ? (
                <p className="net-hint">Aucun groupe à ajouter : crée-le d&apos;abord dans Contacts (« Nouveau groupe »).</p>
              ) : (
                <label className="r-field">
                  <span>{ADD_LABELS.groupe.field}</span>
                  <select className="field-in" value={groupId} onChange={(e) => setGroupId(e.target.value)}>
                    <option value="">Choisir un groupe…</option>
                    {freeGroups.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))}
                  </select>
                </label>
              )
            ) : (
              <label className="r-field">
                <span>{ADD_LABELS[adding].field}</span>
                <input
                  className="field-in"
                  list={adding === "ville" ? undefined : "c-self-orgs"}
                  value={name}
                  maxLength={adding === "ville" ? 80 : 120}
                  autoFocus
                  onChange={(e) => setName(e.target.value)}
                />
                <datalist id="c-self-orgs">
                  {net.organizations
                    .filter((o) => (adding === "école" ? o.kind === "école" : adding === "club" ? o.kind === "club" || o.kind === "event" : o.kind === "entreprise"))
                    .map((o) => (
                      <option key={o.id} value={o.name} />
                    ))}
                </datalist>
                {adding === "ville" ? (
                  <span className="net-hint">D&apos;où tu viens ? Crée un groupe («&nbsp;Strasbourg&nbsp;») dans Contacts, puis ajoute-le ici : Kairo ne lit pas l&apos;origine d&apos;un contact.</span>
                ) : null}
              </label>
            )}
            {adding === "école" || adding === "entreprise" || adding === "club" ? (
              <label className="r-field">
                <span>Ton lien</span>
                <select className="field-in" value={relation} onChange={(e) => setRelation(e.target.value as RelationKind)}>
                  {SELF_RELATION[adding].map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            <div className="c-draft-acts">
              <button type="submit" className="btn btn-primary btn-sm" disabled={busy || (adding === "groupe" ? !groupId : !name.trim())}>
                Ajouter
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAdding(null)}>
                Annuler
              </button>
            </div>
          </form>
        ) : (
          <div className="c-addrow" role="group" aria-label="Ajouter à ton parcours">
            {(["école", "entreprise", "club", "groupe", "ville"] as AddKind[]).map((k) => (
              <button
                key={k}
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  setAdding(k);
                  setRelation("current");
                  setName("");
                  setGroupId("");
                }}
              >
                <Icon name="plus" size={12} /> {ADD_LABELS[k].button}
              </button>
            ))}
          </div>
        )
      ) : null}
    </section>
  );
}

function tieKindLabel(s: SelfTieView, orgs: { id: string; kind: OrgKind }[]): string {
  if (s.tie.kind === "city") return "Ville où tu vis";
  if (s.tie.kind === "group") return "Groupe";
  const tie = s.tie;
  const kind = orgs.find((o) => o.id === tie.organizationId)?.kind ?? "entreprise";
  return SELF_RELATION[kind].find((r) => r.value === tie.relation)?.label ?? "";
}

/* ------------------------------------------------------------------ */
/* Ton carnet                                                         */
/* ------------------------------------------------------------------ */

function CarnetPanel({ side, onChanged }: { side: SideData | null; onChanged: () => Promise<void> }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [parsed, setParsed] = useState<(CarnetParse & { fileName: string }) | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<CarnetSource | null>(null);
  const carnet = side?.carnet ?? null;

  async function onFile(file: File | undefined) {
    if (!file) return;
    if (file.size > CARNET_MAX_BYTES) {
      toast.error("Fichier trop lourd (8 Mo au plus) : est-ce bien Connections.csv ou un export de contacts ?");
      return;
    }
    const text = await file.text();
    const r = parseCarnet(file.name, text);
    if (r.error && r.rows.length === 0) toast.error(r.error);
    else setParsed({ ...r, fileName: file.name });
    if (fileRef.current) fileRef.current.value = "";
  }

  async function run() {
    if (!parsed?.source) return;
    const source = parsed.source;
    const importId = crypto.randomUUID();
    const total = Math.ceil(parsed.rows.length / CARNET_CHUNK);
    let inserted = 0;
    let updated = 0;
    let linked = 0;
    setProgress({ done: 0, total });
    for (let i = 0; i < total; i++) {
      const r = await importCarnetChunk(source, importId, parsed.rows.slice(i * CARNET_CHUNK, (i + 1) * CARNET_CHUNK)).catch((err: unknown) => ({
        ok: false as const,
        error: err instanceof Error ? err.message : String(err),
      }));
      if (!r.ok) {
        setProgress(null);
        toast.error(`Import arrêté au lot ${i + 1} sur ${total} : ${r.error} Ce qui est passé est gardé ; relance le même fichier pour finir.`);
        await onChanged();
        return;
      }
      inserted += r.inserted;
      updated += r.updated;
      linked += r.linked;
      setProgress({ done: i + 1, total });
    }
    setProgress(null);
    setParsed(null);
    const parts = [`${formatCount(inserted)} ajoutée${inserted > 1 ? "s" : ""}`];
    if (updated) parts.push(`${formatCount(updated)} mise${updated > 1 ? "s" : ""} à jour`);
    if (linked) parts.push(`${formatCount(linked)} reconnue${linked > 1 ? "s" : ""} dans ton Réseau`);
    toast.success(`${CARNET_LABELS[source]} : ${parts.join(", ")}.`);
    await onChanged();
  }

  async function remove(source: CarnetSource) {
    const r = await deleteCarnet(source);
    setConfirmDelete(null);
    if (r.ok) {
      toast.success(`${CARNET_LABELS[source]} : ${formatCount(r.deleted)} personne${r.deleted > 1 ? "s" : ""} effacée${r.deleted > 1 ? "s" : ""} de ton carnet.`);
      await onChanged();
    } else toast.error(r.error);
  }

  return (
    <section className="panel c-sect c-side" aria-labelledby="c-carnet">
      <h2 id="c-carnet" className="c-h">Ton carnet</h2>
      <p className="c-sect-note">
        Tes propres exports : Kairo n&apos;en garde que le nom, l&apos;entreprise, le poste, la date de connexion, le profil LinkedIn et l&apos;e-mail. Il ne lit
        jamais LinkedIn lui-même.
      </p>
      {side && carnet === null ? <p className="net-hint">Le carnet n&apos;est pas encore disponible sur cette base.</p> : null}
      {carnet && carnet.length > 0 ? (
        <ul className="c-ties">
          {carnet.map((c) => (
            <li key={c.source} className="c-tie c-carnet-row">
              <span className="c-tie-name">{CARNET_LABELS[c.source]}</span>
              <span className="c-tie-kind">
                {formatCount(c.entries)} personne{c.entries > 1 ? "s" : ""}
                {c.lastImport ? ` · importé le ${dayMonth(c.lastImport.slice(0, 10), false)}` : ""}
              </span>
              {confirmDelete === c.source ? (
                <span className="c-confirm">
                  <button type="button" className="btn btn-sm r-danger" onClick={() => void remove(c.source)}>
                    Effacer les {formatCount(c.entries)}
                  </button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirmDelete(null)}>
                    Garder
                  </button>
                </span>
              ) : (
                <button type="button" className="iconbtn r-x" aria-label={`Effacer le carnet ${CARNET_LABELS[c.source]}`} onClick={() => setConfirmDelete(c.source)}>
                  <Icon name="trash" size={12} />
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : null}

      {carnet !== null ? (
        parsed ? (
          <div className="r-form c-preview" role="group" aria-label="Aperçu de l'import">
            <p className="c-sentence">
              <b>{CARNET_LABELS[parsed.source!]}</b> · {formatCount(parsed.rows.length)} personne{parsed.rows.length > 1 ? "s" : ""} lue{parsed.rows.length > 1 ? "s" : ""}
              {parsed.skipped ? <span className="r-dim"> · {formatCount(parsed.skipped)} ligne{parsed.skipped > 1 ? "s" : ""} ignorée{parsed.skipped > 1 ? "s" : ""} (sans nom ou en double)</span> : null}
            </p>
            <p className="net-hint">
              {formatCount(parsed.rows.filter((r) => r.company).length)} avec une entreprise. Rien d&apos;autre que ces colonnes ne quitte ton navigateur.
            </p>
            {progress ? (
              <p className="net-hint" role="status">
                Import… lot {progress.done} sur {progress.total}
              </p>
            ) : (
              <div className="c-draft-acts">
                <button type="button" className="btn btn-primary btn-sm" onClick={() => void run()}>
                  Importer {formatCount(parsed.rows.length)} personne{parsed.rows.length > 1 ? "s" : ""}
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setParsed(null)}>
                  Annuler
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="c-addrow">
            <label className="btn btn-ghost btn-sm c-file">
              <Icon name="plus" size={12} /> Importer un export
              <input ref={fileRef} type="file" accept=".csv,.vcf,text/csv,text/vcard" className="sr-only" onChange={(e) => void onFile(e.target.files?.[0])} />
            </label>
          </div>
        )
      ) : null}

      <details className="c-help">
        <summary>Où trouver ces fichiers ?</summary>
        <p>
          <b>LinkedIn</b> : Paramètres › Confidentialité des données › Obtenir une copie de vos données › cocher « Relations » › Demander l&apos;archive. Le
          fichier Connections.csv arrive par e-mail, en général en moins d&apos;une heure.
        </p>
        <p>
          <b>Google</b> : contacts.google.com › Exporter › « Google CSV » ou « vCard ». <b>iPhone, Mac</b> : Contacts › Exporter une vCard.
        </p>
        <p>Ré-importer un fichier met ton carnet à jour sans rien perdre de ce que tu as décidé (« Ignorer », « Garder la fiche »).</p>
      </details>
    </section>
  );
}
