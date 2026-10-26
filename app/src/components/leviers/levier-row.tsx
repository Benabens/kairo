"use client";

/**
 * Une rangée de la page Leviers : le titre et ce qu'il est, la prochaine échéance, l'état — et,
 * dépliés, le reste (type, sert pour, lié à, lien, note, supprimer). Chaque valeur s'édite en
 * place (`Editable`) ; la rangée ne fait rien d'autre — ni carte, ni chiffre décoratif.
 */
import { useId, useState } from "react";
import Link from "next/link";
import { Icon } from "@/components/ui/icons";
import { OfferLink } from "@/components/ui/offer-link";
import { fold, isWebLink } from "@/lib/agenda/text";
import { formatDateShort } from "@/lib/format";
import { forLabels, prepLinks, programmeLabel, type LevierChoices } from "@/lib/leviers/choices";
import { offerHref } from "@/lib/offer-route";
import {
  FOR_MAX,
  KIND_LABEL,
  LEVIER_KINDS,
  LEVIER_STATUSES,
  LINK_MAX,
  NOTE_MAX,
  STATUS_LABEL,
  TITLE_MAX,
  WHAT_MAX,
  companyList,
  deadlineTone,
  isDay,
  isOpen,
  relativeDay,
  type Levier,
  type LevierDraft,
  type LevierKind,
  type LevierStatus,
} from "@/lib/leviers/levier";
import type { Opportunity } from "@/lib/types";
import { AreaEditor, Chip, Editable, GroupEditor, SelectEditor, TextEditor, type CloseEditor } from "./editable";

const KIND_OPTIONS = LEVIER_KINDS.map((k) => (
  <option key={k} value={k}>
    {KIND_LABEL[k]}
  </option>
));
const STATUS_OPTIONS = LEVIER_STATUSES.map((s) => (
  <option key={s} value={s}>
    {STATUS_LABEL[s]}
  </option>
));

const dayLabel = (day: string) => formatDateShort(`${day}T12:00:00Z`);

export function LevierRow({
  levier: l,
  choices,
  opportunities,
  today,
  hintId,
  expanded,
  highlight,
  onToggle,
  onSave,
  onRemove,
}: {
  levier: Levier;
  choices: LevierChoices;
  /** Les offres connues de la session : le nom d'un programme lié, s'il est chargé. */
  opportunities: Readonly<Record<string, Opportunity>>;
  today: string;
  hintId: string;
  expanded: boolean;
  /** Arrivée par son adresse (Aujourd'hui, Échéances, la fiche) : la rangée se signale un instant. */
  highlight: boolean;
  onToggle: () => void;
  onSave: (patch: Partial<LevierDraft>) => void;
  onRemove: () => void;
}) {
  const detailsId = useId();
  const tone = deadlineTone(l, today);
  const linked = linkedOf(l, choices, opportunities);
  const pour = forLabels(l, choices);
  const prep = prepLinks(l.forCompanies);
  // Replié : le lien Kairo en deux mots (son nom complet est dans les détails, avec « Ouvrir »).
  const meta = [KIND_LABEL[l.kind], pour.length ? `pour ${pour.join(", ")}` : null, linked ? (linked.kind === "offer" ? "fiche liée" : "entretien lié") : null].filter(
    (p): p is string => !!p,
  );

  return (
    <li className={`lv-row${expanded ? " open" : ""}${highlight ? " lv-arrived" : ""}`} id={`levier-${l.id}`}>
      <div className="lv-line">
        <button
          type="button"
          id={`lv-toggle-${l.id}`}
          className="lv-toggle"
          aria-expanded={expanded}
          aria-controls={detailsId}
          aria-label={`Détails : ${l.title}`}
          onClick={onToggle}
        >
          <Icon name="chevron" size={14} strokeWidth={2} />
        </button>

        <div className="lv-main">
          <Editable
            label="Titre"
            className="lv-title"
            describedBy={hintId}
            editor={(close) => (
              <TextEditor
                label="Titre du levier"
                initial={l.title}
                max={TITLE_MAX}
                validate={(v) => (v ? null : "Donne un titre au levier.")}
                close={close}
                onSave={(title) => onSave({ title })}
              />
            )}
          >
            {l.title}
          </Editable>
          <p className="lv-meta">
            {meta.map((p, i) => (
              <span key={i}>
                {i ? (
                  <span className="sep" aria-hidden="true">
                    ·
                  </span>
                ) : null}
                {p}
              </span>
            ))}
          </p>
        </div>

        <div className="lv-next">
          <Editable
            label="Prochaine échéance"
            className={`lv-due${tone ? ` tone-${tone}` : ""}`}
            empty={!l.nextDay && !l.nextWhat}
            describedBy={hintId}
            editor={(close) => <DeadlineEditor levier={l} close={close} onSave={onSave} />}
          >
            <DeadlineText levier={l} today={today} late={tone === "late"} />
          </Editable>
        </div>

        <div className="lv-state">
          <Editable
            label="État"
            className="lv-status-value"
            describedBy={hintId}
            editor={(close) => (
              <SelectEditor<LevierStatus> label="État du levier" value={l.status} close={close} onSave={(status) => onSave({ status })}>
                {STATUS_OPTIONS}
              </SelectEditor>
            )}
          >
            <span className={`lv-status st-${l.status}`}>
              <span className="lv-dot" aria-hidden="true" />
              {STATUS_LABEL[l.status]}
            </span>
          </Editable>
        </div>

        <div className="lv-side">
          {isWebLink(l.link) ? (
            <a className="iconbtn" href={l.link} target="_blank" rel="noreferrer" aria-label={`Ouvrir le lien : ${l.title}`} title="Ouvrir le lien">
              <Icon name="arrow" size={14} />
            </a>
          ) : null}
        </div>
      </div>

      <div id={detailsId} className="lv-details" hidden={!expanded}>
        {expanded ? (
          <>
            <dl className="lv-props">
              <div className="lv-prop">
                <dt>Type</dt>
                <dd>
                  <Editable
                    label="Type"
                    describedBy={hintId}
                    editor={(close) => (
                      <SelectEditor<LevierKind> label="Type du levier" value={l.kind} close={close} onSave={(kind) => onSave({ kind })}>
                        {KIND_OPTIONS}
                      </SelectEditor>
                    )}
                  >
                    {KIND_LABEL[l.kind]}
                  </Editable>
                </dd>
              </div>
              <div className="lv-prop">
                <dt>Sert pour</dt>
                <dd>
                  <Editable
                    label="Sert pour"
                    empty={pour.length === 0}
                    describedBy={hintId}
                    editor={(close) => <ForEditor levier={l} choices={choices} close={close} onSave={onSave} />}
                  >
                    {pour.length ? pour.join(", ") : "Aucune entreprise ni candidature"}
                  </Editable>
                </dd>
              </div>
              {prep.length ? (
                <div className="lv-prop">
                  <dt>Préparation</dt>
                  <dd className="lv-prep">
                    {prep.map((p) => (
                      <Link key={p.href} className="tlink" href={p.href}>
                        {p.name}
                      </Link>
                    ))}
                  </dd>
                </div>
              ) : null}
              <div className="lv-prop">
                <dt>Lié à</dt>
                <dd className="lv-with-open">
                  <Editable
                    label="Lié à"
                    empty={!linked}
                    describedBy={hintId}
                    editor={(close) => <LinkedEditor levier={l} choices={choices} linkedLabel={linked?.label ?? null} close={close} onSave={onSave} />}
                  >
                    {linked ? linked.label : "Rien dans Kairo"}
                  </Editable>
                  {linked ? <LinkedOpen levier={l} linked={linked} /> : null}
                </dd>
              </div>
              <div className="lv-prop">
                <dt>Lien</dt>
                <dd className="lv-with-open">
                  <Editable
                    label="Lien"
                    empty={!l.link}
                    describedBy={hintId}
                    editor={(close) => (
                      <TextEditor
                        label="Lien (adresse web)"
                        type="url"
                        initial={l.link ?? ""}
                        max={LINK_MAX}
                        placeholder="https://…"
                        validate={(v) => (!v || isWebLink(v) ? null : "Lien invalide : l'adresse commence par https://.")}
                        close={close}
                        onSave={(link) => onSave({ link: link || null })}
                      />
                    )}
                  >
                    {l.link ? hostOf(l.link) : "Aucun lien"}
                  </Editable>
                </dd>
              </div>
              <div className="lv-prop lv-prop-wide">
                <dt>Note</dt>
                <dd>
                  <Editable
                    label="Note"
                    className="lv-note"
                    empty={!l.note}
                    describedBy={hintId}
                    editor={(close) => (
                      <AreaEditor label="Note" initial={l.note ?? ""} max={NOTE_MAX} placeholder="Où tu en es, ce que tu en retires…" close={close} onSave={(note) => onSave({ note: note || null })} />
                    )}
                  >
                    {l.note ?? "Aucune note"}
                  </Editable>
                </dd>
              </div>
            </dl>
            <div className="lv-details-foot">
              <span className="lv-added">Ajouté le {formatDateShort(l.createdAt)}</span>
              <button type="button" className="btn btn-subtle btn-sm lv-delete" onClick={onRemove}>
                <Icon name="trash" size={13} />
                Supprimer
              </button>
            </div>
          </>
        ) : null}
      </div>
    </li>
  );
}

function hostOf(link: string): string {
  try {
    const u = new URL(link);
    return `${u.host}${u.pathname === "/" ? "" : u.pathname}`;
  } catch {
    return link;
  }
}

/** La prochaine échéance en clair : « 12 nov. · dans 4 j · Rendre le round 2 ». */
function DeadlineText({ levier: l, today, late }: { levier: Levier; today: string; late: boolean }) {
  if (!l.nextDay && !l.nextWhat) return <>{isOpen(l) ? "Ajouter une échéance" : "Aucune échéance"}</>;
  return (
    <span className="lv-due-in">
      {l.nextDay ? (
        <span className="lv-due-day">
          <time dateTime={l.nextDay}>{dayLabel(l.nextDay)}</time>
          {isOpen(l) ? <span className="lv-due-rel">{late ? `en retard, ${relativeDay(l.nextDay, today)}` : relativeDay(l.nextDay, today)}</span> : null}
        </span>
      ) : (
        <span className="lv-due-day">Sans date</span>
      )}
      {l.nextWhat ? <span className="lv-due-what">{l.nextWhat}</span> : null}
    </span>
  );
}

function DeadlineEditor({ levier: l, close, onSave }: { levier: Levier; close: CloseEditor; onSave: (patch: Partial<LevierDraft>) => void }) {
  const [day, setDay] = useState(l.nextDay ?? "");
  const [what, setWhat] = useState(l.nextWhat ?? "");
  return (
    <GroupEditor
      label="Prochaine échéance"
      className="lv-due-edit"
      close={close}
      commit={() => {
        const nextDay = isDay(day) ? day : null;
        const nextWhat = what.trim() || null;
        if (nextDay !== l.nextDay || nextWhat !== l.nextWhat) onSave({ nextDay, nextWhat });
        return true;
      }}
    >
      <input className="field-in lv-in" type="date" autoFocus aria-label="Date de l'échéance" value={day} onChange={(e) => setDay(e.target.value)} />
      <input className="field-in lv-in" aria-label="Ce qu'il y a à faire ce jour-là" placeholder="Quoi ? ex. fin du round 2" maxLength={WHAT_MAX} value={what} onChange={(e) => setWhat(e.target.value)} />
      {l.nextDay || l.nextWhat ? (
        <button
          type="button"
          className="btn btn-subtle btn-sm"
          onClick={() => {
            setDay("");
            setWhat("");
          }}
        >
          Vider
        </button>
      ) : null}
    </GroupEditor>
  );
}

function ForEditor({ levier: l, choices, close, onSave }: { levier: Levier; choices: LevierChoices; close: CloseEditor; onSave: (patch: Partial<LevierDraft>) => void }) {
  const [companies, setCompanies] = useState(l.forCompanies);
  const [apps, setApps] = useState(l.forApplications);
  const [draft, setDraft] = useState("");
  const listId = useId();
  const appLabels = new Map(choices.applications.map((c) => [c.id, c.label]));
  const known = apps.filter((id) => appLabels.has(id));
  const free = choices.applications.filter((c) => !apps.includes(c.id));
  const taken = new Set(companies.map(fold));

  function addCompany() {
    if (!draft.trim()) return;
    setCompanies((cur) => companyList([...cur, draft]));
    setDraft("");
  }

  return (
    <GroupEditor
      label="Sert pour"
      className="lv-for-edit"
      close={close}
      commit={() => {
        const nextCompanies = companyList(draft.trim() ? [...companies, draft] : companies);
        const same = nextCompanies.join("\n") === l.forCompanies.join("\n") && apps.join("\n") === l.forApplications.join("\n");
        if (!same) onSave({ forCompanies: nextCompanies, forApplications: apps });
        return true;
      }}
    >
      {companies.length || known.length ? (
        <div className="lv-chips">
          {companies.map((c) => (
            <Chip key={`c-${c}`} label={c} onRemove={() => setCompanies((cur) => cur.filter((x) => x !== c))} />
          ))}
          {known.map((id) => (
            <Chip key={`a-${id}`} label={appLabels.get(id)!} onRemove={() => setApps((cur) => cur.filter((x) => x !== id))} />
          ))}
        </div>
      ) : null}
      <div className="lv-for-add">
        <input
          className="field-in lv-in"
          autoFocus
          aria-label="Ajouter une entreprise"
          placeholder="Entreprise, puis Entrée"
          list={listId}
          data-enter="add"
          value={draft}
          disabled={companies.length >= FOR_MAX}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              addCompany();
            }
          }}
        />
        <datalist id={listId}>
          {choices.companies
            .filter((c) => !taken.has(fold(c)))
            .map((c) => (
              <option key={c} value={c} />
            ))}
        </datalist>
        {free.length ? (
          <select
            className="field-in lv-in"
            aria-label="Ajouter une candidature"
            value=""
            disabled={apps.length >= FOR_MAX}
            onChange={(e) => {
              const id = e.target.value;
              if (id) setApps((cur) => [...cur, id]);
            }}
          >
            <option value="">Ajouter une candidature…</option>
            {free.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        ) : null}
      </div>
    </GroupEditor>
  );
}

interface Linked {
  kind: "offer" | "interview";
  id: string;
  label: string;
  /** L'offre est dans la session : sa fiche s'ouvre par-dessus ; sinon, sa page. */
  loaded: boolean;
}

function linkedOf(l: Levier, choices: LevierChoices, opportunities: Readonly<Record<string, Opportunity>>): Linked | null {
  if (l.opportunityId) {
    const o = opportunities[l.opportunityId];
    return { kind: "offer", id: l.opportunityId, label: o ? programmeLabel(o) : "la fiche de l'offre", loaded: !!o };
  }
  if (l.interviewId) {
    const i = choices.interviews.find((c) => c.id === l.interviewId);
    return { kind: "interview", id: l.interviewId, label: i ? `l'entretien ${i.label}` : "un entretien", loaded: true };
  }
  return null;
}

function LinkedOpen({ levier: l, linked }: { levier: Levier; linked: Linked }) {
  if (linked.kind === "interview") {
    return (
      <Link className="btn btn-subtle btn-sm" href={`/entretiens/${linked.id}`} aria-label={`Ouvrir l'entretien lié à ${l.title}`}>
        Ouvrir
      </Link>
    );
  }
  if (linked.loaded) {
    return (
      <OfferLink bare id={linked.id} className="btn btn-subtle btn-sm" label={`Ouvrir la fiche liée à ${l.title}`}>
        Ouvrir
      </OfferLink>
    );
  }
  return (
    <Link className="btn btn-subtle btn-sm" href={offerHref(linked.id)} aria-label={`Ouvrir la fiche liée à ${l.title}`}>
      Ouvrir
    </Link>
  );
}

function LinkedEditor({
  levier: l,
  choices,
  linkedLabel,
  close,
  onSave,
}: {
  levier: Levier;
  choices: LevierChoices;
  linkedLabel: string | null;
  close: CloseEditor;
  onSave: (patch: Partial<LevierDraft>) => void;
}) {
  // Une seule liste pour deux colonnes : « o:<offre> », « i:<entretien> », ou rien.
  const current = l.opportunityId ? `o:${l.opportunityId}` : l.interviewId ? `i:${l.interviewId}` : "";
  const programmes = choices.programmes.filter((c) => c.id !== l.opportunityId);
  return (
    <SelectEditor<string>
      label="Lier à un programme ou un entretien"
      value={current}
      close={close}
      onSave={(v) => onSave({ opportunityId: v.startsWith("o:") ? v.slice(2) : null, interviewId: v.startsWith("i:") ? v.slice(2) : null })}
    >
      <option value="">Rien</option>
      {l.opportunityId ? <option value={current}>{linkedLabel ?? "La fiche liée"}</option> : null}
      {programmes.length ? (
        <optgroup label="Programmes suivis">
          {programmes.map((c) => (
            <option key={c.id} value={`o:${c.id}`}>
              {c.label}
            </option>
          ))}
        </optgroup>
      ) : null}
      {choices.interviews.length ? (
        <optgroup label="Entretiens">
          {choices.interviews.map((c) => (
            <option key={c.id} value={`i:${c.id}`}>
              {c.label}
            </option>
          ))}
        </optgroup>
      ) : null}
    </SelectEditor>
  );
}
