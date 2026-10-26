/** Logique d'affichage du panneau. Les textes attendus sont ceux de la spec (§ 9.1, § 9.5). */
import assert from "node:assert/strict";
import { describe, it, test } from "node:test";
import type { PanelField, RunView } from "@kairo/lib/copilot";
import { SITE_CHECK, SITE_SCOPE, choiceWrites, confirmSiteLine, counterLine, documentLine, fieldNote, formatPairingCode, grouped, inPageOrder, noticeOf, optionalLine, pairingCodeReady, taskTime, unhandledLine, sentReport, siteName, statusLine, retainKept, retainOffer, summaryLine, toggled, typo, unreviewed, youOffers } from "./view.ts";

function field(key: string, state: PanelField["state"], over: Partial<PanelField> = {}): PanelField {
  return {
    key, surveyKey: key, label: key, type: "input_text", kind: "known", cls: "plain", widget: "text", required: true, step: 0,
    state, value: state === "you" ? "" : "x", options: [], source: "profile:x", sourceLabel: "profil", note: null,
    reviewedAt: null, write: state === "you" ? null : "ok", writeReason: null, editable: true, local: false, ...over,
  };
}

const FIELDS = [
  field("School", "check"),
  field("Why Pinterest?", "check"),
  field("Start", "check", { reviewedAt: "2026-10-07T10:00:00Z" }),
  field("Hear", "you"),
  field("First", "sure"),
  field("Last", "sure"),
  // Incertain que la marque n'a pas pu accompagner : proposé ici, PAS dans la page.
  field("Major", "check", { write: "skipped", writeReason: "no_mark" }),
  // Question du dossier absente de cette page : hors des groupes.
  field("Elsewhere", "sure", { surveyKey: null, write: null }),
];

test("trois groupes, dans l'ordre : à toi, à vérifier, sûrs — sans ce qui n'est pas sur la page", () => {
  const g = grouped(FIELDS);
  assert.deepEqual(g.you.map((f) => f.key), ["Hear"]);
  assert.deepEqual(g.check.map((f) => f.key), ["School", "Why Pinterest?", "Start", "Major"]);
  assert.deepEqual(g.sure.map((f) => f.key), ["First", "Last"]);
  assert.deepEqual(g.absent.map((f) => f.key), ["Elsewhere"]);
  assert.equal(summaryLine(g), "1 à toi · 4 à vérifier · 2 sûrs");
});

test("le compteur ne compte que les incertains ÉCRITS dans la page et pas encore relus", () => {
  assert.deepEqual(unreviewed(FIELDS).map((f) => f.key), ["School", "Why Pinterest?"]);
  assert.equal(counterLine(2), "2 champs à vérifier, pas encore relus");
  assert.equal(counterLine(1), "1 champ à vérifier, pas encore relu");
  assert.equal(counterLine(0), "Tout est relu");
});

test("après un envoi avec des champs non relus : dit lesquels, sans reproche", () => {
  assert.equal(
    sentReport(FIELDS),
    "Envoyée. 2 champs à vérifier sont partis sans relecture : School, Why Pinterest? — rien n'a été retenu pour eux.",
  );
  assert.equal(sentReport(FIELDS.filter((f) => f.key !== "Why Pinterest?")), "Envoyée. 1 champ à vérifier est parti sans relecture : School — rien n'a été retenu pour lui.");
  assert.equal(sentReport([field("First", "sure")]), "Envoyée — carte passée en Candidaté.");
});

test("pourquoi un champ n'est pas dans la page, en clair et sans jargon", () => {
  assert.equal(fieldNote(field("a", "check", { write: "skipped", writeReason: "no_mark" })), "Proposé ici, pas écrit dans la page.");
  assert.equal(fieldNote(field("a", "sure", { write: "skipped", writeReason: "occupied" })), "La page contient déjà une autre valeur : vérifie-la.");
  assert.match(fieldNote(field("a", "sure", { write: "failed", writeReason: "no_file", type: "input_file" })) ?? "", /^Ce document n'est ni dans ton profil Kairo ni sur cet appareil/);
  assert.equal(fieldNote(field("a", "you", { note: "Case de consentement — à toi de la cocher dans la page." })), "Case de consentement — à toi de la cocher dans la page.");
  assert.equal(fieldNote(field("a", "sure")), null);
  for (const reason of ["no_option", "ambiguous", "verify_failed", "not_found", "hidden", "no_driver", "error"] as const) {
    const note = fieldNote(field("a", "you", { write: "failed", writeReason: reason }));
    assert.ok(note && !/pilote|widget|driver|exception|null/i.test(note), reason);
  }
});

test("ordre de la page : les mêmes champs, dans l'ordre du relevé", () => {
  const fields = [field("c", "sure", { rank: 2 }), field("a", "you", { rank: 0 }), field("ailleurs", "sure", { surveyKey: null }), field("b", "check", { rank: 1 })];
  assert.deepEqual(inPageOrder(fields).map((f) => f.key), ["a", "b", "c"]);
});

test("le code d'appairage se met en forme pendant la saisie : majuscules, tiret au milieu, huit caractères", () => {
  assert.equal(formatPairingCode("k7q"), "K7Q");
  assert.equal(formatPairingCode("k7qf"), "K7QF");
  assert.equal(formatPairingCode("k7qf2"), "K7QF-2");
  assert.equal(formatPairingCode("k7qf2m0w"), "K7QF-2M0W");
  assert.equal(formatPairingCode(" k7qf - 2m0w "), "K7QF-2M0W");
  assert.equal(formatPairingCode("k7$q!f"), "K7QF");
  // Rien au-delà de huit caractères, et la mise en forme ne change pas ce qui est déjà en forme.
  assert.equal(formatPairingCode("K7QF-2M0W-EXTRA"), "K7QF-2M0W");
  assert.equal(formatPairingCode(formatPairingCode("k7qf2m0w")), "K7QF-2M0W");
});

test("le bouton « Connecter » n'attend qu'un code complet et lisible", () => {
  assert.equal(pairingCodeReady("K7QF-2M0W"), true);
  assert.equal(pairingCodeReady("k7qf 2m0w"), true);
  assert.equal(pairingCodeReady("K7QF-2M0"), false);
  assert.equal(pairingCodeReady(""), false);
  // U n'existe pas dans un code : inutile de déranger Kairo.
  assert.equal(pairingCodeReady("K7QF-2M0U"), false);
});

test("un facultatif laissé vide n'est pas « à toi » : un groupe à part, hors du résumé", () => {
  const fields = [
    field("Hear", "you"),
    field("If other", "you", { required: false, optional: true }),
    field("Second office", "you", { required: false, optional: true }),
    field("First", "sure"),
  ];
  const g = grouped(fields);
  assert.deepEqual([g.you.map((f) => f.key), g.optional.map((f) => f.key)], [["Hear"], ["If other", "Second office"]]);
  assert.equal(summaryLine(g), "1 à toi · 0 à vérifier · 1 sûr");
  assert.equal(optionalLine(2), "2 facultatifs laissés vides");
  assert.equal(optionalLine(1), "1 facultatif laissé vide");
});

test("une solution d'un clic : la réponse, puis ce qui va avec — chacune dans la forme de son champ", () => {
  const fields = [
    field("GPA", "check", { type: "multi_value_single_select", options: ["3.51 - 3.75", "4.26 - 4.50"], value: "4.26 - 4.50" }),
    field("Scale", "check", { type: "multi_value_single_select", options: ["0.0 - 4.0", "0.0 - 5.0"], value: "0.0 - 5.0" }),
    field("Teams", "check", { type: "multi_value_multi_select", options: ["Web", "Backend"], value: ["Web"] }),
  ];
  const linked = { label: "Convertir sur 0.0 - 4.0", value: "3.51 - 3.75", also: { Scale: "0.0 - 4.0" } };
  assert.deepEqual(choiceWrites(fields, fields[0], linked), [["GPA", "3.51 - 3.75"], ["Scale", "0.0 - 4.0"]]);
  // Un choix multiple reçoit une liste ; un champ lié inconnu de la page n'est pas écrit.
  assert.deepEqual(choiceWrites(fields, fields[2], { label: "Backend", value: "Backend", also: { Ailleurs: "x" } }), [["Teams", ["Backend"]]]);
});

test("un texte montré ne coupe ni après « ni avant » : ; ? !", () => {
  assert.equal(typo("ce formulaire propose aussi « N/A » : vérifie"), "ce formulaire propose aussi «\u00a0N/A\u00a0»\u00a0: vérifie");
  assert.equal(typo("Convertir sur 0.0 - 4.0 : 3.6, tranche « 3.51 - 3.75 »"), "Convertir sur 0.0 - 4.0\u00a0: 3.6, tranche «\u00a03.51 - 3.75\u00a0»");
  assert.equal(typo("sans guillemets"), "sans guillemets");
});

describe("ce que le cerveau a à dire (copilote pour tous)", () => {
  const view = (over: Partial<RunView>): RunView =>
    ({ run: { state: "review", blockedReason: null } as RunView["run"], version: "v", brain: "idle", fields: [], ...over });

  it("rien à dire : aucune ligne", () => {
    assert.equal(noticeOf(view({})), null);
    assert.equal(noticeOf(view({ notice: null })), null);
  });

  it("profil candidat vide : dit pourquoi rien n'est écrit, et où le remplir", () => {
    assert.deepEqual(noticeOf(view({ notice: "no_profile" })), {
      text: "Ton profil candidat est vide : Kairo n'a rien à écrire. Remplis-le, puis recharge cette page.",
      link: { label: "Remplir mon profil candidat", path: "/reglages#ap-title" },
    });
  });

  it("quota du plan : ce qui a été fait, ce qui reste à la personne, où changer d'abonnement", () => {
    const quota = noticeOf(view({ notice: "quota" }));
    assert.match(quota!.text, /ce mois-ci/);
    assert.match(quota!.text, /le reste est à toi/);
    assert.deepEqual(quota!.link, { label: "Voir mon abonnement", path: "/reglages#sub-title" });
  });

  it("IA en pause ou indisponible : jamais une impasse, le formulaire est rempli par les règles", () => {
    for (const notice of ["spend_cap", "global_cap", "unavailable"] as const) {
      const said = noticeOf(view({ notice }))!;
      assert.match(said.text, /le reste est à toi/, notice);
      assert.equal(said.link, undefined);
    }
  });

  it("préparation qui n'aboutit pas : quoi faire, sans un mot de l'implémentation", () => {
    for (const notice of ["unsupported", "form_mismatch", "failed"] as const) {
      const said = noticeOf(view({ notice }))!;
      assert.doesNotMatch(said.text, /worker|tâche|backend|sdk|modèle/i, notice);
      assert.ok(said.text.length <= 140, notice);
    }
  });

  it("le cerveau tarde : « ton Mac » seulement quand c'est bien lui qui sert la tâche", () => {
    const waiting = view({ run: { state: "resolving", blockedReason: null } as RunView["run"], brain: "waiting" });
    assert.match(statusLine({ ...waiting, brainOnMac: true })!, /Ton Mac ne répond pas/);
    const cloud = statusLine(waiting)!;
    assert.doesNotMatch(cloud, /Mac/);
    assert.match(cloud, /Tes réponses arriveront ici/);
    assert.equal(statusLine({ ...waiting, brain: "pending" }), "Kairo prépare tes réponses…");
  });

  it("compte servi par le Mac : « ton remplissage attend ton Mac », puis ce qui se passe s'il ne répond pas", () => {
    const run = { state: "resolving", blockedReason: null } as RunView["run"];
    // La tâche est en file pour le Mac, pas encore prise.
    assert.equal(statusLine(view({ run, brain: "pending", brainOnMac: true })), "Ton remplissage attend ton Mac…");
    // Vingt secondes sans lui : ce qui attend, et ce que Kairo fait sans lui.
    const late = statusLine(view({ run, brain: "waiting", brainOnMac: true }))!;
    assert.match(late, /^Ton Mac ne répond pas/);
    assert.match(late, /règles seules/);
    assert.match(late, /profil candidat/);
    assert.doesNotMatch(late, /worker|tâche|backend|claude|launch/i);
  });

  it("le Mac n'a pas répondu : rempli sans IA, et le geste pour la retrouver", () => {
    const said = noticeOf(view({ notice: "mac_unreachable" }))!;
    assert.match(said.text, /^Ton Mac n'a pas répondu/);
    assert.match(said.text, /règles seules, sans IA/);
    // Le geste : recharger la page quand le Mac est allumé (éprouvé côté worker).
    assert.match(said.text, /recharge cette page/);
    assert.doesNotMatch(said.text, /worker|tâche|backend|claude|launch/i);
    assert.ok(said.text.length <= 160, String(said.text.length));
  });
});

describe("mode générique : la carte « Remplir cette page ? »", () => {
  it("nomme le site tel qu'on le lit dans la barre d'adresse, et la candidature", () => {
    assert.equal(confirmSiteLine("https://careers.example.org", "Acme · Software Engineering Intern"), "Kairo ne connaît pas ce site : careers.example.org. Ta candidature : Acme · Software Engineering Intern.");
    assert.equal(confirmSiteLine("https://careers.example.org:8443", null), "Kairo ne connaît pas ce site : careers.example.org:8443.");
    assert.equal(siteName("pas une adresse"), "pas une adresse");
  });

  it("dit ce qui sera rempli, ce qui ne le sera pas, et ce que la personne doit vérifier", () => {
    assert.match(SITE_SCOPE, /identité, tes coordonnées, tes études, ton CV et tes liens/);
    assert.match(SITE_SCOPE, /Le reste est à toi/);
    assert.match(SITE_CHECK, /formulaire de l'employeur/);
  });
});

describe("file « À envoyer » : les mots du panneau", () => {
  it("dit le rang et le total, puis nomme la suivante comme son en-tête la nommera", async () => {
    const { queueLine, queueNextLine } = await import("./view.ts");
    assert.equal(queueLine({ position: 2, total: 5 }), "File · 2 sur 5");
    assert.equal(queueNextLine({ title: "Data Intern", company: "Acme" }), "Ensuite : Acme · Data Intern");
    assert.equal(queueNextLine({ title: "Data Intern", company: null }), "Ensuite : Data Intern");
    // Une offre sans titre ni société : la suite existe quand même, et le dit.
    assert.equal(queueNextLine({ title: null, company: null }), "Ensuite : une autre candidature");
  });

  it("avant l'envoi le geste est « passer » et dit ce que devient la candidature ; après, c'est la suite", async () => {
    const { queueAction } = await import("./view.ts");
    assert.deepEqual(queueAction(false), { label: "Passer celle-ci", hint: "Elle reste à faire dans ta Wishlist.", primary: false });
    assert.deepEqual(queueAction(true), { label: "Ouvrir la suivante", hint: null, primary: true });
  });
});

describe("choix multiple : cocher ou décocher une option", () => {
  const OPTIONS = ["Prefer not to say", "Man", "Non-binary", "Woman"];

  it("cocher ajoute l'option, dans l'ordre de la liste ; décocher la retire", () => {
    assert.deepEqual(toggled(OPTIONS, ["Woman"], "Man", true), ["Man", "Woman"]);
    assert.deepEqual(toggled(OPTIONS, ["Man", "Woman"], "Man", false), ["Woman"]);
    assert.deepEqual(toggled(OPTIONS, [], "Non-binary", true), ["Non-binary"]);
  });

  it("« ne pas répondre » et une vraie réponse ne vont pas ensemble : la dernière cochée l'emporte (constat du 13/10)", () => {
    assert.deepEqual(toggled(OPTIONS, ["Prefer not to say"], "Man", true), ["Man"]);
    assert.deepEqual(toggled(OPTIONS, ["Man", "Woman"], "Prefer not to say", true), ["Prefer not to say"]);
    // Les façons de ne pas répondre, d'un formulaire à l'autre.
    for (const decline of ["I don't wish to answer", "Decline to self-identify", "I do not want to answer", "Prefer not to say", "Choose not to disclose"]) {
      assert.deepEqual(toggled([decline, "Yes", "No"], [decline], "No", true), ["No"], decline);
    }
  });

  it("une liste sans « ne pas répondre » reste un choix multiple ordinaire", () => {
    assert.deepEqual(toggled(["French", "English", "German"], ["French"], "English", true), ["French", "English"]);
  });
});

describe("« Retenir pour mes prochaines candidatures » (décision du 13/10)", () => {
  it("ses propres réponses restent sous ses yeux, hors des champs sûrs repliés — à retenir, ou déjà retenues", () => {
    const fields = [
      field("First", "sure"),
      field("Office", "sure", { retain: "offer", source: "user" }),
      field("Month", "sure", { retain: "kept", source: "user" }),
      field("Hear", "you"),
    ];
    const g = grouped(fields);
    // (Retenue, elle ne disparaît pas dans un groupe replié : son clic a un effet qu'elle voit.)
    assert.deepEqual(g.answered.map((f) => f.key), ["Office", "Month"]);
    assert.deepEqual(g.sure.map((f) => f.key), ["First"]);
    // Le résumé compte toujours les trois comme sûrs.
    assert.equal(summaryLine(g), "1 à toi · 0 à vérifier · 3 sûrs");
  });

  it("les mots de la ligne : pour toutes ses candidatures, ou pour cet employeur seulement", () => {
    assert.equal(retainOffer(), "Retenir pour mes prochaines candidatures");
    assert.equal(retainOffer("Pinterest"), "Retenir pour mes prochaines candidatures chez Pinterest");
    assert.equal(retainKept(), "Retenue pour tes prochaines candidatures.");
    assert.equal(retainKept("Pinterest"), "Retenue pour tes prochaines candidatures chez Pinterest.");
  });
});

test("documents : le panneau dit ce qui sera joint, et quoi faire quand rien ne l'est (série du 13/10, point 16)", () => {
  // Un fichier choisi sur cet appareil passe devant celui du profil.
  assert.deepEqual(documentLine("cv", { device: "ada-cv.pdf", profile: true }, true), { text: "CV : ada-cv.pdf · choisi sur cet appareil", source: "device" });
  assert.deepEqual(documentLine("transcript", { device: null, profile: true }, true), { text: "Relevé de notes : celui de ton profil Kairo", source: "profile" });
  assert.deepEqual(documentLine("cv", { device: null, profile: false }, true), {
    text: "CV : aucun. Dépose-le dans Kairo › Réglages › Copilote, puis recharge la page du formulaire.", source: "none",
  });
  // Kairo injoignable : on ne dit pas « aucun », on ne sait pas.
  assert.deepEqual(documentLine("transcript", { device: null, profile: false }, false), {
    text: "Relevé de notes : Kairo est injoignable, impossible de lire ton profil pour l'instant.", source: "unknown",
  });
  assert.equal(documentLine("cv", { device: "ada-cv.pdf", profile: false }, false).source, "device");
});

test("un document absent : la note du champ dit où le déposer", () => {
  assert.equal(
    fieldNote(field("resume", "sure", { kind: "file", type: "input_file", write: "failed", writeReason: "no_file" })),
    "Ce document n'est ni dans ton profil Kairo ni sur cet appareil : dépose-le dans Kairo › Réglages › Copilote, ou joins-le dans la page.",
  );
});

describe("un exercice demandé par l'employeur (point 40 du test réel)", () => {
  it("sa durée telle que la page l'annonce, lisible d'un coup d'œil ; rien si elle n'en dit rien", () => {
    assert.equal(taskTime({ minutes: 2 }), "≈ 2 min");
    assert.equal(taskTime({ minutes: 45 }), "≈ 45 min");
    assert.equal(taskTime({ minutes: 60 }), "≈ 1 h");
    assert.equal(taskTime({ minutes: 90 }), "≈ 1 h 30");
    assert.equal(taskTime({ minutes: null }), null);
  });
});

describe("plus jamais « Ouverture du formulaire… » à vie (point 31 du test réel)", () => {
  const view = (run: Partial<RunView["run"]>): RunView =>
    ({ run: { state: "opening", blockedReason: null, provider: null, createdAt: "2026-10-07T10:00:00.000Z", ...run } as RunView["run"], version: "v", brain: "idle", fields: [] });
  const at = (seconds: number): number => seconds * 1000;

  it("Workday : pas encore pris en charge, et la connexion est à elle — dit tout de suite", () => {
    assert.equal(
      statusLine(view({ state: "blocked", blockedReason: "unsupported", provider: "workday" }), at(1)),
      "Workday n'est pas encore pris en charge par le copilote. Ce site demande un compte par entreprise : connecte-toi toi-même dans cet onglet (je ne le fais jamais), puis remplis le formulaire dans la page. Une fois envoyée, passe la candidature en « postulé » dans Kairo.",
    );
    assert.equal(
      statusLine(view({ state: "blocked", blockedReason: "unsupported" }), at(1)),
      "Ce site n'est pas encore géré par le copilote. Remplis le formulaire dans la page ; une fois envoyée, passe la candidature en « postulé » dans Kairo.",
    );
    // Un onglet Workday que rien ne rattache (ouvert par le « Postuler » d'un agrégateur) : même phrase.
    assert.equal(unhandledLine("workday"), statusLine(view({ state: "blocked", blockedReason: "unsupported", provider: "workday" }), at(1)));
  });

  it("un formulaire qui ne s'est pas présenté après une minute d'attente VUE par le panneau : la phrase dit quoi faire", () => {
    // Créé il y a dix jours (lot ouvert tard) : l'attente se compte depuis que le panneau la voit.
    assert.equal(statusLine(view({})), "Ouverture du formulaire…");
    assert.equal(statusLine(view({}), at(30)), "Ouverture du formulaire…");
    assert.equal(
      statusLine(view({}), at(61)),
      "Le formulaire ne s'est pas présenté au copilote. S'il demande une connexion, connecte-toi toi-même ; sinon recharge la page ou clique l'icône Kairo sur son onglet.",
    );
  });
});

test("un champ « à toi » faute de réponse : ce qui se règle d'un clic, et où compléter son profil (brief du 26/10)", () => {
  const na = { label: "Répondre « N/A »", value: "N/A" };
  const add = { label: "Ajouter une publication", path: "/reglages#recherche" };
  const pubs = field("Publications", "you", { type: "textarea", choices: [na], add });
  assert.deepEqual(youOffers(pubs, false), { choices: [na], add });
  // Figé (envoi en cours), non éditable, ou pas « à toi » : rien.
  assert.deepEqual(youOffers(pubs, true), { choices: [], add: null });
  assert.deepEqual(youOffers({ ...pubs, editable: false }, false), { choices: [], add });
  assert.deepEqual(youOffers({ ...pubs, state: "check", value: "N/A" }, false), { choices: [], add: null });
  assert.deepEqual(youOffers(field("Hear", "you"), false), { choices: [], add: null });
});
