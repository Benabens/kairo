/** Action principale de la fiche — jamais de clic mort (bug du 01/10 : « Compléter le dossier »
 * ne faisait rien quand le seul champ à régler n'était pas modifiable dans l'app). Quatre cas :
 * champ à corriger ici, réponse qui vit sur le Mac, plus rien à régler, dossier validé.
 * Depuis la décision de Ben du 01/10, une question sensible FERMÉE (Oui / Non, liste) se
 * corrige ici comme les autres ; seule une question sensible OUVERTE reste sur le Mac. `npm test`. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

const A = await import("../actions");
const D = await import("../dossier");
const { toDossier } = await import("../data");
const { NO_APPLY } = await import("../types");

type App = import("../types").Application;
const GH = { source: "ats:greenhouse:janestreet", url: "https://job-boards.greenhouse.io/janestreet/jobs/1" };

const F = {
  name: { key: "first_name", label: "First Name", field_name: "first_name", type: "input_text", required: true, kind: "known", value: "Benjamin", source: "profile:identity.first_name", confidence: "high", flag: null },
  // Question sensible OUVERTE (texte libre) : sa réponse ne quitte pas le profil local.
  open: (answered: boolean) => ({ key: "q_open", label: "Citizenship (free text)", field_name: "q_open", type: "input_text", required: false, kind: "sensitive", value: "rempli depuis le profil local", source: "profile:(local)", confidence: "high", flag: "sensitive", answered, profile_key: "eeo.citizenship" }),
  // Question sensible FERMÉE : la réponse est dans le dossier, Ben la corrige dans la fiche.
  visa: (value: string, extra: Record<string, unknown> = {}) => ({ key: "q_visa", label: "Visitor Visa", field_name: "q_visa", type: "multi_value_single_select", required: false, kind: "sensitive", value, source: "profile:(local)", confidence: "high", flag: "sensitive", options: ["Yes", "No"], answered: value !== "", profile_key: "work_authorization.visitor_visa_required", ...extra }),
  hear: (value: string) => ({ key: "q_hear", label: "How did you hear about us?", field_name: "q_hear", type: "multi_value_single_select", required: true, kind: value ? "choice" : "unknown", value, source: "(aucune source)", confidence: "low", flag: value ? null : "a_remplir", options: ["LinkedIn", "Other"] }),
};
const dossier = (fields: unknown[]) =>
  toDossier({ version: 1, job: { provider: "greenhouse", board: "janestreet", gh_id: "1", title: "Software Engineer", company: "Jane Street", location: "London", url: null, employment_type: null, duration: null, apply_urls: [] }, eligibility: { verdict: "ok", reasons: [], forced: false }, fields, empty: [], profile_missing: [], generated_at: "2026-09-28T19:51:00+00:00", hash: "h" })!;
const app = (over: Partial<App>): App => ({
  id: "app-1", opportunityId: "opp-1", status: "saved", appliedAt: null, lastContactAt: null,
  nextAction: null, nextActionDate: null, notes: null, ...NO_APPLY, ...over,
});
const primaryOf = (a: App) => A.ficheActions(GH, a, [], { canLinkNetwork: false }).primary;

describe("action principale de la fiche : jamais de clic mort", () => {
  it("1. il reste un champ à corriger ici : « Compléter le dossier » mène au premier champ MODIFIABLE, même après un champ sensible", () => {
    const a = app({ applyStatus: "drafted", dossier: dossier([F.name, F.open(false), F.hear("")]) });
    assert.equal(primaryOf(a), "complete");
    assert.deepEqual(D.dossierTarget(D.dossierSummary(a)!), { key: "q_hear", mode: "edit" });
  });

  it("2. il ne reste qu'une réponse qui vit sur le Mac (question sensible ouverte) : le bouton dit ce qu'il fait et vise ce champ", () => {
    const a = app({ applyStatus: "approved", approvedAt: "2026-09-30T10:00:00+00:00", dossier: dossier([F.name, F.open(false), F.hear("LinkedIn")]) });
    const s = D.dossierSummary(a)!;
    assert.equal(s.state, "to_fix");
    assert.equal(s.line, "1 champ à régler avant l'envoi");
    assert.equal(primaryOf(a), "show_local");
    assert.equal(A.ACTION_LABELS.show_local, "Voir ce qui manque");
    assert.deepEqual(D.dossierTarget(s), { key: "q_open", mode: "local" });
    const open = s.issues[0];
    assert.equal(D.isLocalIssue(open), true);
    // L'explication dit où vit la réponse ; le fichier est nommé par le statut juste au-dessus.
    assert.match(D.localHelp(open.f), /reste sur ton Mac/);
    assert.match(D.issueLabel(open), /apply\/profile\.yaml/);
    assert.match(D.localHelp({ ...open.f, kind: "file" }), /apply\/profile\.yaml/);
  });

  it("2 bis. il ne reste qu'une question sensible FERMÉE sans réponse (Jane Street, Visitor Visa) : « Compléter le dossier » ouvre son éditeur", () => {
    const a = app({ applyStatus: "ready", dossier: dossier([F.name, F.visa(""), F.hear("LinkedIn")]) });
    const s = D.dossierSummary(a)!;
    assert.equal(s.line, "1 champ à régler avant l'envoi");
    assert.equal(s.canValidate, false);
    assert.equal(primaryOf(a), "complete");
    assert.deepEqual(D.dossierTarget(s), { key: "q_visa", mode: "edit" });
    assert.equal(D.isLocalIssue(s.issues[0]), false);
    assert.equal(D.issueLabel(s.issues[0]), "À répondre toi-même");
  });

  it("3. plus rien à régler : « Valider le dossier »", () => {
    const a = app({ applyStatus: "ready", dossier: dossier([F.name, F.open(true), F.visa("No"), F.hear("LinkedIn")]) });
    assert.equal(D.dossierSummary(a)!.issues.length, 0);
    assert.equal(D.dossierTarget(D.dossierSummary(a)!), null);
    assert.equal(primaryOf(a), "validate");
    assert.equal(A.ACTION_LABELS.validate, "Valider le dossier");
  });

  it("4. dossier validé : l'action dit l'étape suivante (l'essai à blanc tourne sur le Mac) et donne la commande", () => {
    const a = app({ applyStatus: "approved", approvedAt: "2026-09-30T10:00:00+00:00", dossier: dossier([F.name, F.open(true), F.visa("No"), F.hear("LinkedIn")]) });
    const s = D.dossierSummary(a)!;
    assert.equal(s.state, "validated");
    assert.match(s.line, /essai à blanc tourne sur ton Mac/);
    assert.equal(primaryOf(a), "copy_dry_run");
    assert.equal(A.ACTION_LABELS.copy_dry_run, "Copier la commande de l'essai");
    assert.match(A.dryRunCommand("app-1"), /apply_runner\.py --application app-1$/);
    assert.doesNotMatch(A.dryRunCommand("app-1"), /--send/);
  });

  it("chaque action principale possible a un libellé (aucun bouton vide)", () => {
    for (const id of ["complete", "show_local", "validate", "copy_dry_run"] as const) assert.ok(A.ACTION_LABELS[id].length > 0);
  });
});

describe("réponse sensible OUVERTE ajoutée au profil local, puis dossier re-préparé", () => {
  // Le planificateur reporte le dernier essai (`runner`) dans le dossier re-préparé. Pour un champ
  // sensible, cet essai disait « pas de réponse » : il ne doit plus faire foi une fois la réponse ajoutée.
  const raw = (answered: boolean, generatedAt: string) => ({
    version: 1, job: { provider: "greenhouse", board: "janestreet", gh_id: "1", title: "Software Engineer", company: "Jane Street", location: "London", url: null, employment_type: null, duration: null, apply_urls: [] },
    eligibility: { verdict: "ok", reasons: [], forced: false },
    fields: [F.name, F.open(answered), F.hear("LinkedIn")], empty: [], profile_missing: [], generated_at: generatedAt, hash: "h",
    runner: { at: "2026-09-28T19:53:34+00:00", ok: false, captcha: true, mode: "dry-run", problems: 1, fields: { q_open: { status: "sensitive_missing" } } },
  });
  const approved = (d: unknown) => app({ applyStatus: "approved", approvedAt: "2026-09-26T22:47:52+00:00", dossier: toDossier(d)! });

  it("essai plus ancien que la préparation + réponse désormais présente : plus rien à régler, le dossier redevient « Validé »", () => {
    const a = approved(raw(true, "2026-10-01T03:30:00+00:00"));
    const s = D.dossierSummary(a)!;
    assert.deepEqual(s.issues, []);
    assert.equal(s.state, "validated");
    assert.equal(primaryOf(a), "copy_dry_run");
  });

  it("essai plus RÉCENT que la préparation : son constat fait foi (le profil lu à l'essai n'avait pas la réponse)", () => {
    const s = D.dossierSummary(approved(raw(true, "2026-09-28T19:51:00+00:00")))!;
    assert.deepEqual(s.issues.map((v) => v.issue), ["sensitive_missing"]);
  });

  it("réponse toujours absente après re-préparation : toujours à régler", () => {
    const a = approved(raw(false, "2026-10-01T03:30:00+00:00"));
    assert.deepEqual(D.dossierSummary(a)!.issues.map((v) => v.issue), ["sensitive_missing"]);
    assert.equal(primaryOf(a), "show_local");
  });
});

describe("copilote : « Ouvrir dans le copilote » (jalon S1, Greenhouse)", () => {
  const more = (a: App | null, opp = GH, events: Parameters<typeof A.ficheActions>[2] = []) => A.ficheActions(opp, a, events, { canLinkNetwork: false }).more;

  it("proposé dans « Plus » pour une candidature Greenhouse pas encore envoyée ; l'action principale ne change pas", () => {
    const wish = app({});
    assert.equal(more(wish)[0], "open_copilot");
    const ready = app({ applyStatus: "ready", dossier: dossier([F.name, F.open(true), F.visa("No"), F.hear("LinkedIn")]) });
    assert.equal(primaryOf(ready), "validate");
    assert.equal(more(ready)[0], "open_copilot");
    assert.equal(A.ACTION_LABELS.open_copilot, "Ouvrir dans le copilote");
  });

  it("juste après : « Connecter l'extension » (le code à taper dans son panneau), là où le copilote est proposé — et seulement là", () => {
    assert.deepEqual(more(app({})).slice(0, 2), ["open_copilot", "connect_copilot"]);
    assert.equal(A.ACTION_LABELS.connect_copilot, "Connecter l'extension");
    const linkedin = { source: "linkedin", url: "https://www.linkedin.com/jobs/view/1" };
    assert.equal(more(app({}), linkedin).includes("connect_copilot"), false);
    assert.equal(more(null).includes("connect_copilot"), false);
    assert.equal(A.ficheActions(GH, app({}), [], { canLinkNetwork: false, cloud: true }).more.includes("connect_copilot"), false);
  });

  it("jamais hors Greenhouse, sans candidature, ni une fois la candidature envoyée", () => {
    const linkedin = { source: "linkedin", url: "https://www.linkedin.com/jobs/view/1" };
    assert.equal(more(app({}), linkedin).includes("open_copilot"), false);
    assert.equal(more(null).includes("open_copilot"), false);
    assert.equal(more(app({ status: "applied", applyStatus: "submitted", currentStep: "sent" })).includes("open_copilot"), false);
    // Un autre compte que le propriétaire (son cerveau n'existe pas encore) : pas proposé.
    assert.equal(A.ficheActions(GH, app({}), [], { canLinkNetwork: false, cloud: true }).more.includes("open_copilot"), false);
  });
});
