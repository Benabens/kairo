"use client";

/**
 * Ajouter ou modifier un entretien — en ligne, dans un panneau (pas de modale). Le serveur relit
 * tout (`interviews/input.ts`). Rattaché à une candidature : son étape datée entre dans la
 * timeline et la carte passe en Entretien (`store.noteInterview`). En attente de résultat chez
 * une entreprise où le compte n'est pas encore « en process » : l'interrupteur le propose,
 * allumé, visible — jamais en silence.
 */
import { useMemo, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { localToday, processOf } from "@/lib/company-process";
import { APPLICATION_STATUS_LABELS } from "@/lib/constants";
import { createInterviewAction, updateInterviewAction } from "@/lib/interviews/actions";
import { DEFAULT_KIND, INTERVIEW_KINDS, KIND_LABELS, OUTCOMES, OUTCOME_LABELS, type Interview } from "@/lib/interviews/model";
import { testDoneSummary } from "@/lib/interviews/outcome";
import { orgNameKey } from "@/lib/reseau/capture";
import { linkRoundAction } from "@/lib/prep/actions";
import { resolveCompany, roundKey } from "@/lib/prep/catalog";
import { useAppState, useAppStore } from "@/lib/store";
import { STEP_LABELS } from "@/lib/timeline";
import { Switch } from "@/components/ui/switch";

type Fields = Record<"company" | "role" | "title" | "kind" | "heldOn" | "platform" | "language" | "durationMinutes" | "outcome" | "notes", string>;

function initial(i: Interview | null): Fields {
  return {
    company: i?.company ?? "",
    role: i?.role ?? "",
    title: i?.title ?? "",
    kind: i?.kind ?? DEFAULT_KIND,
    heldOn: i?.heldOn ?? localToday(),
    platform: i?.platform ?? "",
    language: i?.language ?? "",
    durationMinutes: i?.durationMinutes ? String(i.durationMinutes) : "",
    outcome: i?.outcome ?? "pending",
    notes: i?.notes ?? "",
  };
}

interface LinkOption {
  applicationId: string;
  opportunityId: string;
  label: string;
  sameCompany: boolean;
}

export function InterviewForm({
  interview,
  initialRound = null,
  onDone,
  onCancel,
}: {
  interview: Interview | null;
  /** Le tour du catalogue de préparation déjà rattaché (« entreprise:tour »). */
  initialRound?: string | null;
  onDone: (saved: Interview, round: string | null) => void;
  onCancel: () => void;
}) {
  const state = useAppState();
  const store = useAppStore();
  const [f, setF] = useState<Fields>(() => initial(interview));
  const [applicationId, setApplicationId] = useState<string>(interview?.applicationId ?? "");
  const [markProcess, setMarkProcess] = useState(true);
  const [round, setRound] = useState<string>(initialRound ?? "");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof Fields) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));

  const companyKey = orgNameKey(f.company);
  const options = useMemo<LinkOption[]>(() => {
    return Object.values(state.applications)
      .filter((a) => a.status !== "ignored")
      .flatMap((a) => {
        const opp = state.opportunities[a.opportunityId];
        if (!opp) return [];
        const applicationIdNow = store.applicationIdFor(a.opportunityId) ?? a.id;
        return [{
          applicationId: applicationIdNow,
          opportunityId: a.opportunityId,
          label: `${opp.company} — ${opp.title} (${APPLICATION_STATUS_LABELS[a.status]})`,
          sameCompany: companyKey !== "" && orgNameKey(opp.company) === companyKey,
        }];
      })
      .sort((a, b) => Number(b.sameCompany) - Number(a.sameCompany) || a.label.localeCompare(b.label, "fr"));
  }, [state.applications, state.opportunities, store, companyKey]);

  /** Une candidature choisie remplit l'entreprise et le poste encore vides (jamais ce qui est tapé). */
  function pickApplication(id: string) {
    setApplicationId(id);
    const app = id ? store.applicationById(id) : null;
    const opp = app ? state.opportunities[app.opportunityId] : null;
    if (opp) setF((x) => ({ ...x, company: x.company.trim() ? x.company : opp.company, role: x.role.trim() ? x.role : opp.title }));
  }

  // Les tours de la fiche de préparation de cette entreprise, quand le catalogue la connaît.
  const prepEntry = resolveCompany(f.company);
  const prepRounds = prepEntry?.sheet?.rounds.filter((r) => !r.final) ?? [];
  const roundStillValid = prepEntry ? round.startsWith(`${prepEntry.key}:`) : false;

  const inProcess = f.company.trim() ? processOf(f.company, state.companyProcesses) : null;
  const offerProcess = !interview && f.outcome === "pending" && f.company.trim() !== "" && !inProcess;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setFailure(null);
    const link = applicationId || null;
    const res = interview ? await updateInterviewAction(interview.id, f, link) : await createInterviewAction(f, link);
    setBusy(false);
    if (!res.ok) {
      setErrors(res.errors ?? {});
      if (!res.errors) setFailure(res.error);
      return;
    }
    setErrors({});
    const saved = res.value;
    // Nouvellement rattaché : l'étape entre dans la timeline de la candidature.
    if (link && link !== interview?.applicationId) {
      const opt = options.find((o) => o.applicationId === link);
      const step = opt ? store.noteInterview(opt.opportunityId, saved) : null;
      if (step) toast.success(`Rattaché à ta candidature : l'étape « ${STEP_LABELS[step]} » s'ajoute à son parcours.`);
    }
    // Un test en ligne passé (rattaché maintenant, ou dont la date / le résultat change) : « à passer » se clôt.
    if (link && (link !== interview?.applicationId || saved.outcome !== interview?.outcome || saved.heldOn !== interview?.heldOn)) {
      const done = store.noteTestOutcome(link, saved);
      if (done) toast.success(testDoneSummary(done));
    }
    // Le tour de préparation : écrit à part (migration 143), jamais bloquant pour l'entretien.
    const nextRound = roundStillValid && round ? round : null;
    if (nextRound !== (initialRound ?? null)) {
      const linked = await linkRoundAction(saved.id, nextRound);
      if (!linked.ok) toast.error(linked.error);
    }
    if (offerProcess && markProcess) {
      const problem = await store.saveCompanyProcess(saved.company, saved.heldOn, null);
      if (problem) toast.error(problem);
    }
    onDone(saved, nextRound);
  }

  const err = (k: string) => (errors[k] ? <span className="err" id={`iv-err-${k}`}>{errors[k]}</span> : null);
  const invalid = (k: string) => (errors[k] ? { "aria-invalid": true as const, "aria-describedby": `iv-err-${k}` } : {});

  return (
    <form className="iv-form" onSubmit={submit} noValidate>
      <h2>{interview ? "Modifier l'entretien" : "Ajouter un entretien"}</h2>
      <div className="iv-grid">
        <label className="iv-field">
          <span>Entreprise</span>
          <input className="field-in" value={f.company} onChange={set("company")} placeholder="Nom de l'entreprise" autoFocus={!interview} autoComplete="organization" maxLength={200} {...invalid("company")} />
          {err("company")}
        </label>
        <label className="iv-field">
          <span>Poste <i>facultatif</i></span>
          <input className="field-in" value={f.role} onChange={set("role")} placeholder="Intitulé du poste" maxLength={200} />
        </label>
        <label className="iv-field">
          <span>Type</span>
          <select className="field-in iv-select" value={f.kind} onChange={set("kind")}>
            {INTERVIEW_KINDS.map((k) => <option key={k} value={k}>{KIND_LABELS[k]}</option>)}
          </select>
        </label>
        <label className="iv-field">
          <span>Date</span>
          <input className="field-in" type="date" value={f.heldOn} onChange={set("heldOn")} required {...invalid("heldOn")} />
          {err("heldOn")}
        </label>
        <label className="iv-field">
          <span>Plateforme <i>facultatif</i></span>
          <input className="field-in" value={f.platform} onChange={set("platform")} placeholder="HackerRank, CodeSignal…" maxLength={120} />
        </label>
        <label className="iv-field">
          <span>Langage <i>facultatif</i></span>
          <input className="field-in" value={f.language} onChange={set("language")} placeholder="Python" maxLength={60} />
        </label>
        <label className="iv-field">
          <span>Durée en minutes <i>facultatif</i></span>
          <input className="field-in" inputMode="numeric" value={f.durationMinutes} onChange={set("durationMinutes")} placeholder="90" {...invalid("durationMinutes")} />
          {err("durationMinutes")}
        </label>
        <label className="iv-field">
          <span>Résultat</span>
          <select className="field-in iv-select" value={f.outcome} onChange={set("outcome")}>
            {OUTCOMES.map((o) => <option key={o} value={o}>{OUTCOME_LABELS[o]}</option>)}
          </select>
        </label>
        <label className="iv-field">
          <span>Intitulé du test <i>facultatif</i></span>
          <input className="field-in" value={f.title} onChange={set("title")} placeholder="Tel qu'affiché par la plateforme" maxLength={200} />
        </label>
        <label className="iv-field">
          <span>Candidature <i>facultatif</i></span>
          <select className="field-in iv-select" value={applicationId} onChange={(e) => pickApplication(e.target.value)}>
            <option value="">Aucune</option>
            {options.map((o) => <option key={o.applicationId} value={o.applicationId}>{o.label}</option>)}
          </select>
          {applicationId && applicationId !== interview?.applicationId ? (
            <span className="hint">L&apos;étape s&apos;ajoute à son parcours ; la carte passe en Entretien si elle n&apos;est pas plus loin.</span>
          ) : null}
        </label>
        {prepRounds.length ? (
          <label className="iv-field">
            <span>Tour (préparation) <i>facultatif</i></span>
            <select className="field-in iv-select" value={roundStillValid ? round : ""} onChange={(e) => setRound(e.target.value)}>
              <option value="">Aucun</option>
              {prepRounds.map((r, n) => (
                <option key={r.slug} value={roundKey(prepEntry!.key, r)}>Tour {n + 1} · {r.title}</option>
              ))}
            </select>
            <span className="hint">Ce tour passe en « Vérifié » pour toi, avec tes exercices.</span>
          </label>
        ) : null}
        <label className="iv-field wide">
          <span>Notes <i>facultatif</i></span>
          <textarea className="field-in" value={f.notes} onChange={set("notes")} rows={3} maxLength={20000} placeholder="Déroulé, conditions, ce qui t'a surpris" />
        </label>
        {offerProcess ? (
          <div className="iv-switch-row wide">
            <Switch
              checked={markProcess}
              onChange={(e) => setMarkProcess(e.target.checked)}
              label={`Me noter en process chez ${f.company.trim()}`}
              hint="Kairo te demandera confirmation avant de préparer une autre candidature chez eux."
            />
          </div>
        ) : null}
      </div>
      {failure ? <p className="iv-form-error" role="alert">{failure}</p> : null}
      <div className="iv-form-actions">
        <button type="button" className="btn btn-ghost" onClick={onCancel} disabled={busy}>Annuler</button>
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? "Enregistrement…" : interview ? "Enregistrer" : "Ajouter l'entretien"}
        </button>
      </div>
    </form>
  );
}
