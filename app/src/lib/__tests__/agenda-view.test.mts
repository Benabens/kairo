import { test } from "node:test";
import assert from "node:assert/strict";
import { agendaEntries, bucketsOf, toIcs, toMarkdown, type AgendaEntry } from "../agenda/agenda.ts";
import type { Echeance } from "../agenda/echeance.ts";
import type { DeadlineItem } from "../dashboard.ts";
import { NO_APPLY, type Application, type Opportunity } from "../types.ts";

const TODAY = "2026-10-20";
const TZ = "Europe/Zurich";

const e = (id: string, over: Partial<Echeance> = {}): Echeance => ({
  id,
  kind: "interview",
  title: "Entretien Teams",
  company: "Fjord Trading",
  applicationId: null,
  timing: "at",
  precision: "time",
  dueDay: "2026-10-20",
  dueAt: "2026-10-20T11:00:00.000Z",
  durationMin: 30,
  planDay: null,
  platform: "Teams",
  language: null,
  link: null,
  note: null,
  doneAt: null,
  source: "paste",
  sourceKey: null,
  quote: null,
  createdAt: "2026-10-20T07:00:00Z",
  ...over,
});

const opp = (id: string, over: Partial<Opportunity> = {}): Opportunity =>
  ({ id, space: "stages", kind: "internship", title: `Stage ${id}`, company: `Société ${id}`, url: null, deadline: null, ...over }) as Opportunity;
const application = (o: Opportunity): Application => ({
  id: `app-${o.id}`,
  opportunityId: o.id,
  status: "saved",
  appliedAt: null,
  lastContactAt: null,
  nextAction: null,
  nextActionDate: null,
  notes: null,
  captures: [],
  currentStep: null,
  nextDueAt: null,
  ...NO_APPLY,
});

const ECHEANCES: Echeance[] = [
  e("fjord"),
  e("kestrel", { kind: "test", title: "5 épreuves en ligne", company: "Kestrel", timing: "before", dueAt: "2026-10-20T21:59:00.000Z", durationMin: null, platform: null, note: "idéalement 14h–16h30" }),
  e("bright", { kind: "test", title: "HackerRank", company: "Brightwater", timing: "before", precision: "approx", dueDay: "2026-10-22", dueAt: "2026-10-22T09:50:00.000Z", durationMin: 80, planDay: "2026-10-21", platform: "HackerRank", language: "C++", note: "fin de prolongation" }),
  e("ostrava", { kind: "test", title: "CodeSignal", company: "Ostrava Labs", timing: "before", precision: "approx", dueDay: "2026-10-30", dueAt: null, durationMin: 70, platform: "CodeSignal" }),
  e("larch", { kind: "test", title: "HackerRank", company: "Larch", timing: "before", precision: "none", dueDay: null, dueAt: null, durationMin: 60, platform: "HackerRank", note: "viser cette semaine" }),
  e("late", { kind: "relance", title: "Relancer Moraine", company: "Moraine", timing: "at", precision: "day", dueDay: "2026-10-17", dueAt: null, durationMin: null, platform: null }),
  e("gone", { title: "Entretien passé", dueDay: "2026-10-15", dueAt: "2026-10-15T08:00:00.000Z", doneAt: "2026-10-15T09:00:00Z" }),
];

const deadlineOpp = opp("dl", { company: "Quarry Partners", title: "Summer Analyst", deadline: "2026-10-23" });
const DEADLINES: DeadlineItem[] = [{ o: deadlineOpp, app: application(deadlineOpp), day: "2026-10-23", what: "candidature", days: 3 }];
const REMINDERS = [{ id: "r1", personId: "p1", title: "Relancer Léa", detail: "Léa Martin", dueDate: "2026-10-21" }];

const entries = () => agendaEntries({ echeances: ECHEANCES, deadlines: DEADLINES, reminders: REMINDERS, today: TODAY, timeZone: TZ });

test("une seule liste : échéances, dates limites du catalogue et rappels du Réseau, dans l'ordre du temps", () => {
  const list = entries().filter((x) => !x.done);
  assert.deepEqual(
    list.map((x) => x.id),
    ["e-late", "e-fjord", "e-kestrel", "e-bright", "rm-r1", "dl-dl", "e-ostrava", "e-larch"],
  );
});

test("une échéance à rendre avec un jour prévu se range au jour prévu", () => {
  const bright = entries().find((x) => x.id === "e-bright")!;
  assert.deepEqual([bright.day, bright.dueDay], ["2026-10-21", "2026-10-22"]);
});

test("les seaux : en retard, aujourd'hui, demain, cette semaine, plus tard, sans date ; le fait n'y est pas", () => {
  const b = bucketsOf(entries(), TODAY);
  const ids = (k: string) => b.find((x) => x.key === k)?.entries.map((x: AgendaEntry) => x.id) ?? [];
  assert.deepEqual(ids("retard"), ["e-late"]);
  assert.deepEqual(ids("aujourdhui"), ["e-fjord", "e-kestrel"]);
  assert.deepEqual(ids("demain"), ["e-bright", "rm-r1"]);
  assert.deepEqual(ids("semaine"), ["dl-dl"]);
  assert.deepEqual(ids("plus_tard"), ["e-ostrava"]);
  assert.deepEqual(ids("sans_date"), ["e-larch"]);
  assert.equal(b.some((x) => x.entries.some((y: AgendaEntry) => y.id === "e-gone")), false);
});

test("la liste à puces pour un agent IA : par jour, heure, quoi, durée, contrainte, lien", () => {
  const md = toMarkdown(entries(), TODAY, TZ);
  assert.equal(
    md,
    [
      "# Échéances au mardi 20 octobre 2026 (heure de Europe/Zurich)",
      "",
      "## En retard",
      "- samedi 17 octobre · Relance : Relancer Moraine — Moraine",
      "",
      "## Mardi 20 octobre (aujourd'hui)",
      "- 13:00–13:30 · Entretien : Entretien Teams — Fjord Trading · 30 min · Teams",
      "- avant 23:59 · Test en ligne : 5 épreuves en ligne — Kestrel · idéalement 14h–16h30",
      "",
      "## Mercredi 21 octobre (demain)",
      "- à faire ce jour · Test en ligne : HackerRank — Brightwater · 80 min · HackerRank · C++ · date limite jeudi 22 octobre vers 11:50 (approximatif) · fin de prolongation",
      "- Relance : Relancer Léa — Léa Martin",
      "",
      "## Vendredi 23 octobre",
      "- Date limite : Summer Analyst — Quarry Partners",
      "",
      "## Vendredi 30 octobre",
      "- vers ce jour (approximatif) · Test en ligne : CodeSignal — Ostrava Labs · 70 min · CodeSignal",
      "",
      "## Sans date",
      "- Test en ligne : HackerRank — Larch · 60 min · HackerRank · viser cette semaine",
      "",
    ].join("\n"),
  );
});

test("l'export .ics : un événement par échéance datée, à l'heure du compte, rien sans date", () => {
  const ics = toIcs(entries(), "20261020T080000Z");
  assert.match(ics, /^BEGIN:VCALENDAR\r\nVERSION:2\.0\r\nPRODID:-\/\/Kairo\/\/Echeances\/\/FR\r\n/);
  assert.match(ics, /END:VCALENDAR\r\n$/);
  const events = ics.split("BEGIN:VEVENT").slice(1);
  // Larch (sans date) et l'échéance faite n'y sont pas ; le rappel du Réseau non plus (il vit dans le Réseau).
  assert.equal(events.length, 6);
  const fjord = events.find((x) => x.includes("UID:e-fjord@kairocareer.app"))!;
  assert.match(fjord, /DTSTART:20261020T110000Z\r\nDTEND:20261020T113000Z\r\n/);
  assert.match(fjord, /SUMMARY:Entretien Teams — Fjord Trading\r\n/);
  const ostrava = events.find((x) => x.includes("UID:e-ostrava@kairocareer.app"))!;
  assert.match(ostrava, /DTSTART;VALUE=DATE:20261030\r\nDTEND;VALUE=DATE:20261031\r\n/);
  assert.match(ostrava, /SUMMARY:À rendre : CodeSignal — Ostrava Labs \(date approximative\)\r\n/);
  const kestrel = events.find((x) => x.includes("UID:e-kestrel@kairocareer.app"))!;
  assert.match(kestrel, /DESCRIPTION:idéalement 14h–16h30\r\n/);
});

test("le texte d'un .ics échappe ce qu'il faut et replie les lignes longues", () => {
  const long = e("x", { title: "Entretien; final, avec\nretour", note: "a".repeat(120) });
  const ics = toIcs(agendaEntries({ echeances: [long], deadlines: [], reminders: [], today: TODAY, timeZone: TZ }), "20261020T080000Z");
  assert.match(ics, /SUMMARY:Entretien\\; final\\, avec\\nretour — Fjord Trading/);
  for (const l of ics.split("\r\n")) assert.ok(new TextEncoder().encode(l).length <= 75, l);
});

test("Aujourd'hui lit la même source : les échéances proches (retard compris) et l'agenda des jours qui viennent", async () => {
  const { dueSoon, todayAgenda } = await import("../agenda/agenda.ts");
  const soon = dueSoon(entries(), TODAY, 12);
  assert.deepEqual(soon.map((x) => x.id), ["e-late", "e-fjord", "e-kestrel", "e-bright", "rm-r1", "dl-dl", "e-ostrava"]);
  const agenda = todayAgenda(entries(), TODAY, 12);
  assert.deepEqual(
    agenda.map((x) => [x.id, x.day, x.kind, x.time, x.open.type]),
    [
      ["e-fjord", "2026-10-20", "interview", "13:00", "echeance"],
      ["e-kestrel", "2026-10-20", "test", "23:59", "echeance"],
      ["e-bright", "2026-10-21", "test", null, "echeance"],
      ["rm-r1", "2026-10-21", "reminder", null, "contact"],
      ["dl-dl", "2026-10-23", "deadline", null, "offer"],
      ["e-ostrava", "2026-10-30", "test", null, "echeance"],
    ],
  );
});

test("« cette semaine » s'arrête au dimanche ; la semaine suivante est « plus tard »", async () => {
  const { bucketOf } = await import("../agenda/agenda.ts");
  const at = (day: string) => ({ ...entries()[0], day });
  // Vendredi 23/10 : demain = samedi, dimanche 25 = cette semaine, lundi 26 = plus tard.
  assert.equal(bucketOf(at("2026-10-24"), "2026-10-23"), "demain");
  assert.equal(bucketOf(at("2026-10-25"), "2026-10-23"), "semaine");
  assert.equal(bucketOf(at("2026-10-26"), "2026-10-23"), "plus_tard");
  // Dimanche : rien n'est « cette semaine » après demain.
  assert.equal(bucketOf(at("2026-10-27"), "2026-10-25"), "plus_tard");
});

test("le moment court d'une ligne : heure, « avant », « ~ », « à faire »", async () => {
  const { shortWhen } = await import("../agenda/agenda.ts");
  const byId = (id: string) => entries().find((x) => x.id === id)!;
  assert.equal(shortWhen(byId("e-fjord")), "13:00");
  assert.equal(shortWhen(byId("e-kestrel")), "avant 23:59");
  assert.equal(shortWhen(byId("e-bright")), "à faire");
  assert.equal(shortWhen(byId("e-ostrava")), "~");
  assert.equal(shortWhen(byId("dl-dl")), null);
});
