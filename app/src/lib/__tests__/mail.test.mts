import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  FILTER_DOMAINS,
  canApply,
  canDismiss,
  canUndo,
  confirmCodeShown,
  effectText,
  filterJournal,
  forwardAddress,
  gmailFilter,
  journalCounts,
  parseMailRow,
  parseMailRows,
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
    "Domaine inconnu pour Jane Street : vérifie que janestreet.careers est bien le sien. Une fois appliqué, Kairo le reconnaîtra.",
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
  assert.deepEqual(journalCounts(rows), { pending: 1, applied: 1, all: 3 });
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
  assert.deepEqual(mirrored, KANBAN_OF_STEP);
});

test("témoin : les étapes qu'une lecture peut poser sont les mêmes en SQL (155) et dans l'app", () => {
  const sql = readFileSync(new URL("../../../../supabase/migrations/155_mail_tracking.sql", import.meta.url), "utf8");
  const body = sql.slice(sql.indexOf("function public.mail_steps_of"), sql.indexOf("function public.mail_effect"));
  const mirrored = Object.fromEntries(
    [...body.matchAll(/when '([a-z_]+)' then array\[([^\]]*)\]/g)].map((m) => [m[1], [...m[2].matchAll(/'([a-z_]+)'/g)].map((x) => x[1])]),
  );
  assert.deepEqual(mirrored, Object.fromEntries(Object.entries(STEPS_OF).filter(([k]) => k !== "other")));
});
