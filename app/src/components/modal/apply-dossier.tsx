"use client";

/**
 * Relecture d'un dossier de candidature (« Candidater » phase 1, Greenhouse).
 * Chaque champ : valeur + source + drapeau. Les textes libres s'éditent, les
 * cases d'attestation se cochent ICI et nulle part ailleurs, les champs
 * sensibles n'affichent jamais leur valeur (profil local à l'envoi).
 * « Valider » fige le hash que l'exécuteur local revérifie avant tout envoi.
 */
import { useState } from "react";
import { toast } from "sonner";
import { APPLY_STATUS_LABELS, FLAG_LABELS, isGreenhouse, reviewFields } from "@/lib/dossier";
import { useAppState, useAppStore } from "@/lib/store";
import type { Application, DossierField, Opportunity } from "@/lib/types";

function valueText(f: DossierField): string {
  if (Array.isArray(f.value)) return f.value.join(", ");
  if (typeof f.value === "boolean") return f.value ? "cochée" : "non cochée";
  if (f.kind === "file") return f.filename ?? String(f.value);
  return String(f.value ?? "");
}

export function ApplyDossier({ opp, app }: { opp: Opportunity; app: Application | null }) {
  const store = useAppStore();
  const focus = useAppState().resumeFocus;
  const [busy, setBusy] = useState(false);
  const dossier = app?.dossier ?? null;
  const status = app?.applyStatus ?? null;

  if (!isGreenhouse(opp) && !status) return null;

  if (!status) {
    return (
      <section className="m-sec apply-sec" aria-labelledby="apply-title">
        <h3 id="apply-title">Candidature</h3>
        <p className="apply-lede">
          Annonce Greenhouse : Kairo peut préparer le dossier (profil local + banque de réponses),
          tu relis et valides ici, l&apos;exécuteur local remplit le formulaire. Rien ne part sans ta
          validation.
        </p>
        <button
          className="btn btn-ghost"
          onClick={() => {
            store.queueApply(opp.id);
            toast(`${opp.company} · dossier mis en file, préparé au prochain passage du planificateur`);
          }}
        >
          Préparer la candidature
        </button>
      </section>
    );
  }

  // « Reprendre » sur un dossier : les champs requis encore vides passent en tête.
  const fields = dossier
    ? [...reviewFields(dossier)].sort((a, b) =>
        focus === "dossier"
          ? Number(!(b.required && b.kind === "unknown" && !b.value)) - Number(!(a.required && a.kind === "unknown" && !a.value))
          : 0,
      )
    : [];
  const required = fields.filter((f) => f.required && f.kind === "unknown" && !f.value);
  const canApprove = dossier !== null && status !== "submitted" && status !== "submitting";

  return (
    <section className="m-sec apply-sec" aria-labelledby="apply-title">
      <h3 id="apply-title">
        Dossier de candidature
        <span className={`apply-status apply-${status}`}>{APPLY_STATUS_LABELS[status]}</span>
      </h3>
      {app?.applyError ? <p className="login-msg error" role="alert">{app.applyError}</p> : null}
      {!dossier ? (
        <p className="apply-lede">
          En attente du planificateur local (sur ton Mac) : il prépare le dossier à son prochain passage.
        </p>
      ) : (
        <>
          <p className="apply-lede">
            {dossier.job.title} · {dossier.job.location}
            {dossier.job.employmentType ? ` · ${dossier.job.employmentType}` : ""}
            {dossier.eligibility.verdict === "bloquant" ? " · hors cible (forcé)" : ""}
            {" · "}
            {fields.length} champ{fields.length > 1 ? "s" : ""}, {dossier.empty.length} vide{dossier.empty.length > 1 ? "s" : ""}
            {required.length ? ` dont ${required.length} requis à remplir par toi` : ""}.
          </p>
          {dossier.profileMissing.length ? (
            <p className="apply-lede">
              Profil local à compléter : {dossier.profileMissing.join(", ")}.
            </p>
          ) : null}
          <ul className="apply-fields">
            {fields.map((f) => (
              <li key={f.key} className={`apply-field apply-kind-${f.kind}${f.flag ? ` apply-flag-${f.flag}` : ""}`}>
                <div className="apply-label">
                  <b>{f.label}</b>
                  {f.required ? <span className="apply-req" aria-label="requis">*</span> : null}
                  {f.flag ? <span className="apply-flag">{FLAG_LABELS[f.flag]}</span> : null}
                </div>
                {f.kind === "free_text" ? (
                  <textarea
                    className="field-in apply-textarea"
                    value={String(f.value ?? "")}
                    rows={4}
                    onChange={(e) => store.editDossierField(opp.id, f.key, e.target.value)}
                    aria-label={f.label}
                  />
                ) : f.kind === "attestation" ? (
                  <label className="apply-check">
                    <input
                      type="checkbox"
                      checked={f.value === true}
                      onChange={(e) => store.editDossierField(opp.id, f.key, e.target.checked)}
                    />
                    <span>Je coche moi-même cette attestation</span>
                  </label>
                ) : f.kind === "sensitive" ? (
                  <div className="apply-value apply-muted">{String(f.value)}</div>
                ) : f.kind === "unknown" ? (
                  <div className="apply-value apply-muted">— vide</div>
                ) : (
                  <div className="apply-value">{valueText(f)}</div>
                )}
                <div className="apply-source">
                  {f.source}
                  {f.sources?.length ? ` · ${f.sources.join(", ")}` : ""}
                  {" · confiance "}
                  {f.confidence}
                </div>
              </li>
            ))}
          </ul>
          <div className="apply-actions">
            <button
              className="btn btn-primary"
              disabled={!canApprove || busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await store.approveDossier(opp.id);
                  toast(`${opp.company} · dossier validé, prêt à remplir (simulation d'abord)`);
                } finally {
                  setBusy(false);
                }
              }}
            >
              {status === "approved" ? "Revalider" : "Valider ce dossier"}
            </button>
            <button
              className="btn btn-ghost"
              disabled={busy}
              onClick={() => {
                store.rejectDossier(opp.id);
                toast("Dossier rejeté");
              }}
            >
              Rejeter le dossier
            </button>
          </div>
          {app?.captures?.length ? (
            <p className="apply-source">Captures : {app.captures.map((c) => c.split("/").pop()).join(", ")}</p>
          ) : null}
        </>
      )}
    </section>
  );
}
