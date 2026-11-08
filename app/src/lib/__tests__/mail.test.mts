import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  FILTER_DOMAINS,
  MAX_TRIES,
  WHYS,
  addableInBulk,
  canAdd,
  canApply,
  canConfirmTitle,
  canDismiss,
  canUndo,
  confirmCodeShown,
  effectText,
  fateBadge,
  filterJournal,
  forwardAddress,
  gmailFilter,
  foundLine,
  isFound,
  journalCounts,
  needsTitle,
  parseFoundMarks,
  parseMailRow,
  parseMailRows,
  retryText,
  sourceLine,
  stepChoices,
  whyText,
  type MailRow,
} from "../mail.ts";
import { STEPS_OF } from "../mail.ts";
import { KANBAN_OF_STEP } from "../timeline.ts";

const RAW = {
  id: "11111111-1111-4111-8111-111111111111",
  channel: "gmail",
  received_at: "2026-10-20T08:00:00+00:00",
  sender_domain: "janestreet.com",
  subject: "Your application",
  reading: "rejection",
  quote: "we have decided not to move forward with your application",
  application_id: "22222222-2222-4222-8222-222222222222",
  candidates: ["22222222-2222-4222-8222-222222222222"],
  step: "rejected",
  step_day: null,
  step_at: null,
  due_day: null,
  due_at: null,
  duration_min: null,
  platform: null,
  link: null,
  fate: "applied",
  decided_by: "kairo",
  why: null,
  event_id: "33333333-3333-4333-8333-333333333333",
  in_process: false,
  process_id: null,
};

const row = (over: Record<string, unknown> = {}): MailRow => parseMailRow({ ...RAW, ...over })!;

test("une ligne de la base devient une ligne du journal ; une ligne hors contrat est écartée", () => {
  const r = row();
  assert.equal(r.reading, "rejection");
  assert.equal(r.fate, "applied");
  assert.deepEqual(r.candidates, [RAW.application_id]);
  assert.equal(parseMailRow({ ...RAW, reading: "spam" }), null);
  assert.equal(parseMailRow({ ...RAW, fate: "?" }), null);
  assert.equal(parseMailRow(null), null);
  assert.equal(parseMailRows([RAW, { nope: 1 }]).length, 1);
});

test("un lien qui n'est pas https n'est jamais rendu", () => {
  assert.equal(row({ link: "javascript:alert(1)" }).link, null);
  assert.equal(row({ link: "http://x.example/t" }).link, null);
  assert.equal(row({ link: "https://www.hackerrank.com/t/1" }).link, "https://www.hackerrank.com/t/1");
});

test("ce que l'e-mail a changé, en clair", () => {
  assert.equal(effectText(row()), "Candidature passée en Refusé");
  assert.equal(
    effectText(row({ reading: "assessment", step: "oa", due_day: "2026-10-25", duration_min: 70, platform: "HackerRank" })),
    "Test en ligne HackerRank · 70 min · à rendre avant le 25 oct.",
  );
  assert.equal(
    effectText(row({ reading: "interview", step: "tech_interview", step_day: "2026-10-22", step_at: "2026-10-22T12:30:00+00:00" })),
    "Entretien technique le 22 oct. à 14:30",
  );
  assert.equal(effectText(row({ reading: "interview", step: "replied" })), "Invitation à un entretien · type à préciser");
  assert.equal(effectText(row({ reading: "ack", step: "sent", quote: null })), "Candidature marquée envoyée");
  assert.equal(effectText(row({ reading: "other", step: null, quote: null, fate: "noted" })), "Rien à faire");
  // « En process » : proposé avec l'effet, puis dit quand c'est l'e-mail qui l'a posé.
  const oa = { reading: "assessment", step: "oa", in_process: true };
  assert.equal(effectText(row({ ...oa, fate: "pending" })), "Test en ligne · et en process");
  assert.equal(effectText(row({ ...oa, process_id: "44444444-4444-4444-8444-444444444444" })), "Test en ligne · en process posé");
  assert.equal(effectText(row({ ...oa })), "Test en ligne");
});

test("pourquoi c'est à vérifier, avec ce qu'il faut regarder", () => {
  const ctx = { company: "Jane Street", statusLabel: "Offre" };
  assert.equal(whyText(row({ why: "ambiguous" }), ctx), "Plusieurs candidatures possibles chez Jane Street : choisis laquelle.");
  assert.equal(whyText(row({ why: "sender" }), ctx), "Expéditeur non prouvé : vérifie que l'e-mail vient bien de janestreet.com.");
  assert.equal(whyText(row({ why: "not_live" }), ctx), "La candidature est déjà en Offre : Kairo ne la change pas seul.");
  assert.equal(whyText(row({ why: "offer" }), ctx), "Une offre se confirme toi-même.");
  assert.equal(
    whyText(row({ why: "domain", sender_domain: "janestreet.careers" }), ctx),
    "Domaine inconnu pour Jane Street : vérifie que janestreet.careers est bien le sien. Une fois appliqué, Kairo le reconnaîtra, pour les suivants comme pour ceux en attente.",
  );
  assert.equal(whyText(row({ why: "reading", quote: null }), ctx), "Lecture incertaine : Kairo n'a pas retrouvé de phrase qui le dise.");
  assert.equal(whyText(row({ why: null }), ctx), null);
});

test("ce qu'on peut faire d'une ligne", () => {
  assert.equal(canUndo(row()), true);
  assert.equal(canApply(row()), false);
  const pending = row({ fate: "pending", why: "sender" });
  assert.equal(canApply(pending) && canDismiss(pending) && !canUndo(pending), true);
  assert.equal(canApply(row({ fate: "dismissed" })), true);
  assert.equal(canApply(row({ fate: "noted", reading: "other", quote: null })), false);
  assert.deepEqual(stepChoices("interview"), ["replied", "phone_screen", "tech_interview", "final_round"]);
  assert.deepEqual(stepChoices("rejection"), ["rejected"]);
});

test("le journal se lit par onglet : à vérifier, appliqués, tout", () => {
  const rows = [row(), row({ id: "a", fate: "pending", why: "sender" }), row({ id: "b", fate: "noted", reading: "other", quote: null })];
  assert.deepEqual(journalCounts(rows), { pending: 1, retrying: 0, found: 0, applied: 1, all: 3 });
  assert.deepEqual(filterJournal(rows, "pending").map((r) => r.fate), ["pending"]);
  assert.equal(filterJournal(rows, "all").length, 3);
});

test("l'état de la boîte, en une ligne", () => {
  const now = "2026-10-20T10:12:00Z";
  assert.equal(sourceLine(null, now), null);
  assert.equal(sourceLine({ channel: "gmail", seenAt: "2026-10-20T10:00:00Z", cursorAt: null, error: null }, now), "Dernière lecture il y a 12 min");
  assert.equal(
    sourceLine({ channel: "gmail", seenAt: "2026-10-20T08:12:00Z", cursorAt: null, error: "Boîte Gmail à reconnecter depuis le Mac" }, now),
    "Dernière lecture il y a 2 h · Boîte Gmail à reconnecter depuis le Mac",
  );
});

test("l'adresse de suivi, le code de Gmail et le filtre à créer", () => {
  assert.equal(forwardAddress("0123456789abcdef0123456789abcdef", "suivi.kairocareer.app"), "0123456789abcdef0123456789abcdef@suivi.kairocareer.app");
  assert.equal(forwardAddress("x", "suivi.kairocareer.app"), null);
  assert.equal(confirmCodeShown("2026-10-19T12:00:00Z", "2026-10-20T10:00:00Z"), true);
  assert.equal(confirmCodeShown("2026-10-15T12:00:00Z", "2026-10-20T10:00:00Z"), false);
  assert.match(gmailFilter(), /^from:\(greenhouse\.io OR /);
});

test("témoin : les domaines du filtre sont des plateformes que le worker reconnaît", () => {
  const py = readFileSync(new URL("../../../../scraper/mail/platforms.py", import.meta.url), "utf8");
  for (const d of FILTER_DOMAINS) assert.ok(py.includes(`"${d}"`), `${d} absent de scraper/mail/platforms.py`);
});

test("témoin : la colonne du Pipeline d'une étape est la même en SQL (155) et dans l'app", () => {
  const sql = readFileSync(new URL("../../../../supabase/migrations/155_mail_tracking.sql", import.meta.url), "utf8");
  const body = sql.slice(sql.indexOf("function public.mail_kanban_of"), sql.indexOf("function public.mail_steps_of"));
  const mirrored = Object.fromEntries([...body.matchAll(/when '([a-z_]+)' then '([a-z_]+)'/g)].map((m) => [m[1], m[2]]));
  // « Test en ligne passé » (`interviews/outcome.ts`) n'est posée que par l'app, jamais par un e-mail :
  // `mail_undo` qui retombe sur elle ne recalcule rien (`mail_kanban_of` → null) et la carte garde sa
  // colonne — celle de cette étape, Entretien. Aucune migration pour elle.
  const { oa_done, ...fromMail } = KANBAN_OF_STEP;
  assert.equal(oa_done, "interview");
  assert.deepEqual(mirrored, fromMail);
});

test("témoin : les étapes qu'une lecture peut poser sont les mêmes en SQL (155) et dans l'app", () => {
  const sql = readFileSync(new URL("../../../../supabase/migrations/155_mail_tracking.sql", import.meta.url), "utf8");
  const body = sql.slice(sql.indexOf("function public.mail_steps_of"), sql.indexOf("function public.mail_effect"));
  const mirrored = Object.fromEntries(
    [...body.matchAll(/when '([a-z_]+)' then array\[([^\]]*)\]/g)].map((m) => [m[1], [...m[2].matchAll(/'([a-z_]+)'/g)].map((x) => x[1])]),
  );
  assert.deepEqual(mirrored, Object.fromEntries(Object.entries(STEPS_OF).filter(([k]) => k !== "other")));
});

/* ------------------------------------------------------------------ */
/* Candidatures trouvées dans les e-mails (176)                        */
/* ------------------------------------------------------------------ */

const FOUND = {
  application_id: null,
  candidates: [],
  event_id: null,
  sender_domain: "greenhouse-mail.io",
  reading: "ack",
  step: "sent",
  quote: "We have received your application",
  fate: "pending",
  decided_by: null,
  why: "domain",
  found_company: "Nordlys Capital",
  found_title: "Quant Research Intern",
  created_application: null,
};
const found = (over: Record<string, unknown> = {}): MailRow => row({ ...FOUND, ...over });

test("une candidature trouvée se lit avec son employeur et son intitulé cités", () => {
  const r = found();
  assert.equal(isFound(r), true);
  assert.equal(r.foundCompany, "Nordlys Capital");
  assert.equal(r.foundTitle, "Quant Research Intern");
  assert.equal(isFound(row()), false);
  // Une ligne d'avant la 176 (sans ces colonnes) reste lisible.
  assert.equal(row({ found_company: undefined }).foundCompany, null);
});

test("ce que la candidature trouvée devient, en clair", () => {
  const created = { fate: "applied", decided_by: "kairo", why: null, application_id: "22222222-2222-4222-8222-222222222222", created_application: "22222222-2222-4222-8222-222222222222" };
  assert.equal(effectText(found(created)), "Ajoutée au Pipeline en Candidaté");
  assert.equal(effectText(found({ reading: "rejection", step: "rejected" })), "À ajouter en Refusé");
  assert.equal(
    effectText(found({ reading: "interview", step: "phone_screen", in_process: true })),
    "À ajouter · Appel de présélection · date à fixer · et en process",
  );
  assert.equal(effectText(found({ reading: "offer", step: "offer", why: "offer" })), "À ajouter · Offre reçue");
  assert.equal(effectText(found({ fate: "dismissed" })), "Pas ajoutée en Candidaté");
});

test("pourquoi une candidature trouvée attend la personne", () => {
  const ctx = { company: null, statusLabel: null };
  assert.equal(
    whyText(found(), ctx),
    "Employeur non prouvé : rien ne montre que greenhouse-mail.io écrit pour Nordlys Capital. Vérifie avant d'ajouter.",
  );
  assert.equal(whyText(found({ why: "no_title", found_title: null }), ctx), "L'e-mail n'écrit pas l'intitulé du poste : écris-le pour l'ajouter.");
  assert.equal(whyText(found({ why: "sender" }), ctx), "Expéditeur non prouvé : vérifie que l'e-mail vient bien de greenhouse-mail.io.");
  assert.equal(
    whyText(found({ why: "other_post", candidates: ["a"] }), ctx),
    "Un autre poste chez Nordlys Capital ? Rattache l'e-mail à ta candidature s'il en parle, sinon ajoute-le comme nouvelle candidature.",
  );
  assert.match(whyText(found({ why: "limit" }), ctx) ?? "", /limite d'offres ajoutées à la main/);
});

test("une candidature trouvée s'ajoute (avec son intitulé), jamais ne s'applique ; ajoutée, elle s'annule", () => {
  const r = found();
  assert.equal(canAdd(r) && !canApply(r) && canDismiss(r) && !canUndo(r), true);
  assert.equal(needsTitle(r), false);
  assert.equal(needsTitle(found({ found_title: null, why: "no_title" })), true);
  const added = found({ fate: "applied", application_id: "22222222-2222-4222-8222-222222222222", created_application: "22222222-2222-4222-8222-222222222222" });
  assert.equal(canAdd(added) || canApply(added), false);
  assert.equal(canUndo(added), true);
  // Rattachée à plusieurs candidatures possibles : la personne choisit, comme un message ambigu.
  const ambiguous = found({ why: "ambiguous", candidates: ["a", "b"] });
  assert.equal(canAdd(ambiguous), false);
  assert.equal(canApply(ambiguous), true);
  // Un autre poste chez un employeur déjà suivi : la rattacher OU l'ajouter, au choix ; jamais en lot.
  const other = found({ why: "other_post", candidates: ["a"] });
  assert.equal(canAdd(other) && canApply(other), true);
  assert.equal(addableInBulk(other), false);
  // Rattachée par la personne à la carte existante : l'effet de la 155, pas « ajoutée ».
  assert.equal(effectText(found({ fate: "applied", why: null, application_id: "a", candidates: ["a"] })), "Candidature marquée envoyée");
  // Annulée, elle se rajoute.
  assert.equal(canAdd(found({ fate: "undone" })), true);
});

test("« Tout ajouter » : celles qui ont leur intitulé, jamais une offre (même règle que mail_found_add_all)", () => {
  assert.equal(addableInBulk(found()), true);
  assert.equal(addableInBulk(found({ found_title: null, why: "no_title" })), false);
  assert.equal(addableInBulk(found({ reading: "offer", step: "offer", why: "offer" })), false);
  assert.equal(addableInBulk(found({ fate: "dismissed" })), false);
  const sql = readFileSync(new URL("../../../../supabase/migrations/176_mail_discovery.sql", import.meta.url), "utf8");
  const body = sql.slice(sql.indexOf("function public.mail_found_add_all"), sql.indexOf("function public.mail_found_undo"));
  for (const clause of ["m.fate = 'pending'", "m.found_title is not null", "m.reading <> 'offer'", "cardinality(m.candidates) = 0"]) {
    assert.ok(body.includes(clause), `${clause} absent de mail_found_add_all`);
  }
});

test("le compte des candidatures trouvées, et l'onglet « Trouvées »", () => {
  const added = found({ id: "x1", fate: "applied", application_id: "a", created_application: "a" });
  const rows = [row(), added, found({ id: "x2" }), found({ id: "x3", found_title: null, why: "no_title" })];
  assert.equal(foundLine(rows), "3 candidatures trouvées dans tes e-mails, dont 2 pas encore dans ton Pipeline.");
  assert.equal(foundLine([added]), "1 candidature trouvée dans tes e-mails, toutes dans ton Pipeline.");
  assert.equal(foundLine([row()]), null);
  assert.equal(filterJournal(rows, "found").length, 3);
  assert.equal(journalCounts(rows).found, 3);
});

test("la marque d'une candidature trouvée, par candidature", () => {
  const marks = parseFoundMarks([
    { id: "m1", created_application: "a1", received_at: "2026-07-14T09:30:00Z", sender_domain: "greenhouse-mail.io" },
    { id: "m2", created_application: null, received_at: "2026-07-15T09:30:00Z" },
    { nope: true },
  ]);
  assert.deepEqual(marks, { a1: { mailId: "m1", receivedAt: "2026-07-14T09:30:00Z", senderDomain: "greenhouse-mail.io" } });
  assert.deepEqual(parseFoundMarks(null), {});
});

test("témoin : les raisons d'attendre la personne sont celles que la base admet (207)", () => {
  const sql = readFileSync(new URL("../../../../supabase/migrations/207_mail_ack_routing.sql", import.meta.url), "utf8");
  const check = sql.slice(sql.indexOf("add constraint mail_message_why_check"));
  const listed = [...check.slice(0, check.indexOf(";")).matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
  assert.deepEqual([...listed].sort(), [...WHYS].sort());
});


/* Réessai (200, décision 3 de Ben du 04/11 : « plus aucun pending silencieux ») */

test("un e-mail que Kairo réessaie encore est à part ; il attend la personne une fois les essais finis", () => {
  const retrying = row({ id: "r", fate: "pending", why: "domain", tries: 1, next_try_at: "2026-10-20T14:00:00+00:00" });
  const tired = row({ id: "t", fate: "pending", why: "domain", tries: MAX_TRIES, next_try_at: null });
  const before200 = row({ id: "o", fate: "pending", why: "domain" });
  const rows = [row(), retrying, tired, before200];
  assert.deepEqual(journalCounts(rows), { pending: 2, retrying: 1, found: 0, applied: 1, all: 4 });
  assert.deepEqual(filterJournal(rows, "retrying").map((r) => r.id), ["r"]);
  assert.deepEqual(filterJournal(rows, "pending").map((r) => r.id), ["t", "o"]);
  const now = "2026-10-20T08:00:00+00:00";
  assert.equal(retryText(retrying, now), "Kairo réessaie seul : essai 2 sur 5, dans 6 h. Tu peux trancher avant.");
  assert.equal(retryText(tired, now), "Kairo a réessayé 5 fois sans trancher : à toi de voir.");
  assert.equal(retryText(before200, now), null);
  assert.equal(retryText(row(), now), null);
  assert.equal(fateBadge(retrying), "Réessai");
  assert.equal(fateBadge(tired), "À vérifier");
  // On peut trancher sans attendre la fin des essais.
  assert.equal(canApply(retrying) && canDismiss(retrying), true);
});

test("une candidature créée sans intitulé écrit se dit « à confirmer » et se confirme", () => {
  const made = found({ fate: "applied", why: null, application_id: "a", created_application: "a", found_title: "EMEA SEP 2027", title_guess: true, reading: "assessment", step: "oa" });
  assert.equal(effectText(made), "Ajoutée au Pipeline · Test en ligne · intitulé à confirmer");
  assert.equal(canConfirmTitle(made), true);
  assert.equal(canConfirmTitle(found({ fate: "applied", created_application: "a", title_guess: false })), false);
  assert.equal(canConfirmTitle(found({ fate: "pending", title_guess: true })), false);
});
