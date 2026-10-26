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

describe("copilote : « Candidater avec le copilote », pour tous les comptes (décision de Ben du 12/10)", () => {
  const of = (a: App | null, opp = GH, cloud = false) => A.ficheActions(opp, a, [], { canLinkNetwork: false, cloud });
  const linkedin = { source: "linkedin", url: "https://www.linkedin.com/jobs/view/1" };

  it("un bouton à part sur toute offre que le copilote sait remplir, tant que rien n'est envoyé ; l'action principale ne change pas", () => {
    assert.equal(of(app({})).copilot, true);
    const ready = app({ applyStatus: "ready", dossier: dossier([F.name, F.open(true), F.visa("No"), F.hear("LinkedIn")]) });
    assert.equal(primaryOf(ready), "validate");
    assert.equal(of(ready).copilot, true);
    assert.equal(A.ACTION_LABELS.open_copilot, "Candidater avec le copilote");
    // Un bouton, pas une ligne de menu en double.
    assert.equal(of(app({})).more.includes("open_copilot"), false);
  });

  it("dès la fiche d'une offre pas encore suivie : la candidature se crée au clic", () => {
    const fresh = of(null);
    assert.deepEqual([fresh.copilot, fresh.primary, fresh.secondary], [true, "wishlist", "ignore"]);
  });

  it("pour tout compte, pas seulement le propriétaire — son cerveau tourne dans le cloud", () => {
    assert.equal(of(app({}), GH, true).copilot, true);
    assert.equal(of(null, GH, true).copilot, true);
  });

  it("« Connecter l'extension » (le code à taper dans son panneau) : dans « Plus », là où le copilote est proposé — et seulement là", () => {
    assert.equal(of(app({})).more[0], "connect_copilot");
    assert.equal(of(null).more.includes("connect_copilot"), true);
    assert.equal(of(app({}), GH, true).more.includes("connect_copilot"), true);
    assert.equal(A.ACTION_LABELS.connect_copilot, "Connecter l'extension");
    assert.equal(of(app({}), linkedin).more.includes("connect_copilot"), true);
  });

  it("Lever aussi (chantier 2), et toute annonce qui a une adresse web : le copilote y va en mode générique", () => {
    const lever = { source: "ats:lever:palantir", url: "https://jobs.lever.co/palantir/e27af7ab-41fc-40c9-b31d-02c6cb1c505c" };
    assert.deepEqual([of(app({}), lever).copilot, of(null, lever, true).copilot], [true, true]);
    // « Préparer » (le dossier du cloud) reste une affaire Greenhouse : il lit l'API de Greenhouse.
    assert.equal(of(null, lever).more.includes("prepare"), false);
    // Plateforme reconnue sans adaptateur (Ashby), agrégateur (LinkedIn), portail maison : le bouton est là.
    for (const url of ["https://jobs.ashbyhq.com/cohere/8c035d3d-081d-4c8a-914a-72f4efaad254", "https://www.linkedin.com/jobs/view/1", "https://careers.example.org/apply/42"]) {
      const offer = { source: "x", url };
      assert.deepEqual([of(app({}), offer).copilot, of(null, offer, true).copilot, of(app({}), offer).more[0]], [true, true, "connect_copilot"], url);
    }
  });

  it("jamais sans adresse web sûre, ni une fois la candidature envoyée ou close", () => {
    for (const url of ["", "http://careers.example.org/apply/42", "mailto:jobs@example.org", "javascript:alert(1)"]) {
      assert.equal(of(app({}), { source: "manual", url }).copilot, false, url);
      assert.equal(of(null, { source: "manual", url }).more.includes("connect_copilot"), false, url);
    }
    const sent = of(app({ status: "applied", applyStatus: "submitted", currentStep: "sent" }));
    assert.deepEqual([sent.copilot, sent.more.includes("connect_copilot")], [false, false]);
    assert.equal(of(app({ status: "rejected" })).copilot, false);
  });
});

describe("« Trouver un contact » (Réseau › Chemins, 20/10)", () => {
  const of = (a: App | null) => A.ficheActions(GH, a, [], { canLinkNetwork: false });
  it("une candidature en entretien : visible à côté de l'action principale", () => {
    assert.equal(of(app({ status: "interview" })).secondary, "find_contact");
    assert.equal(of(app({ status: "interview" })).more.includes("find_contact"), false);
    assert.equal(A.ACTION_LABELS.find_contact, "Trouver un contact");
  });
  it("toute autre fiche : dans « Plus », jamais deux fois", () => {
    for (const a of [null, app({}), app({ status: "applied" }), app({ status: "rejected" })]) {
      const acts = of(a);
      assert.equal(acts.more.filter((id) => id === "find_contact").length, 1, a?.status ?? "sans candidature");
      assert.notEqual(acts.secondary, "find_contact");
    }
  });
});
