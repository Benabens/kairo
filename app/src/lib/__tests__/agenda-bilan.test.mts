import { test } from "node:test";
import assert from "node:assert/strict";
import { readBilan, type AppRef, type BilanContext } from "../agenda/bilan.ts";
import type { Echeance } from "../agenda/echeance.ts";

/*
 * Le bilan de l'exemple de Ben (20/10/2026), avec des entreprises fictives. La « lecture » est ce
 * que le worker rend : des citations, jamais une date calculée.
 */
const TEXT = `Fait
- test Pymetrics Nordlys

Mardi 20/10 :
- 13h00–13h30 entretien Teams Fjord Trading
- avant minuit 5 épreuves en ligne Kestrel, idéalement 14h–16h30
- 21h30–22h00 entretien Halden Capital

Jeudi 22/10 :
- ~11h50 HackerRank 80 min en C++ Brightwater, fin de prolongation, à faire mercredi

Plus tard :
- ~ven 30/10 CodeSignal 70 min Ostrava Labs
- mer 18/11 22h03 CodeSignal 70 min Tidewater, résultats au fil de l'eau, faire tôt
- sans date limite : HackerRank 60 min Larch, viser cette semaine

En attente de réponse : Quarry Partners, Moraine
Refus : Selkie Markets, Vantage AM`;

const item = (over: Record<string, unknown>) => ({
  status: "a_venir",
  kind: null,
  title: null,
  company: null,
  quote: "",
  date: null,
  time: null,
  duration: null,
  plan: null,
  advice: null,
  platform: null,
  language: null,
  link: null,
  ...over,
});

const READING = {
  items: [
    item({ status: "fait", kind: "test", title: "test Pymetrics", company: "Nordlys", quote: "test Pymetrics Nordlys", platform: "Pymetrics" }),
    item({ kind: "interview", title: "entretien Teams", company: "Fjord Trading", quote: "13h00–13h30 entretien Teams Fjord Trading", date: "Mardi 20/10", time: "13h00–13h30", platform: "Teams" }),
    item({ kind: "test", title: "5 épreuves en ligne", company: "Kestrel", quote: "avant minuit 5 épreuves en ligne Kestrel", date: "Mardi 20/10", time: "avant minuit", advice: "idéalement 14h–16h30" }),
    item({ kind: "interview", title: "entretien", company: "Halden Capital", quote: "21h30–22h00 entretien Halden Capital", date: "Mardi 20/10", time: "21h30–22h00" }),
    item({ kind: "test", title: "HackerRank", company: "Brightwater", quote: "~11h50 HackerRank 80 min en C++ Brightwater", date: "Jeudi 22/10", time: "~11h50", duration: "80 min", plan: "à faire mercredi", advice: "fin de prolongation", platform: "HackerRank", language: "C++" }),
    item({ kind: "test", title: "CodeSignal", company: "Ostrava Labs", quote: "~ven 30/10 CodeSignal 70 min Ostrava Labs", date: "~ven 30/10", duration: "70 min", platform: "CodeSignal" }),
    item({ kind: "test", title: "CodeSignal", company: "Tidewater", quote: "mer 18/11 22h03 CodeSignal 70 min Tidewater", date: "mer 18/11", time: "22h03", duration: "70 min", advice: "résultats au fil de l'eau, faire tôt", platform: "CodeSignal" }),
    item({ kind: "test", title: "HackerRank", company: "Larch", quote: "HackerRank 60 min Larch", duration: "60 min", advice: "viser cette semaine", platform: "HackerRank" }),
    item({ status: "en_attente", company: "Quarry Partners", quote: "Quarry Partners" }),
    item({ status: "en_attente", company: "Moraine", quote: "Moraine" }),
    item({ status: "refus", company: "Selkie Markets", quote: "Selkie Markets" }),
    item({ status: "refus", company: "Vantage AM", quote: "Vantage AM" }),
  ],
};

const app = (company: string, status: AppRef["status"] = "applied", n = 1): AppRef => ({
  applicationId: `app-${company}-${n}`,
  opportunityId: `opp-${company}-${n}`,
  company,
  title: `Stage ${n}`,
  status,
});

const echeance = (over: Partial<Echeance>): Echeance => ({
  id: "e1",
  kind: "test",
  title: "test Pymetrics",
  company: "Nordlys",
  applicationId: null,
  timing: "before",
  precision: "none",
  dueDay: null,
  dueAt: null,
  durationMin: null,
  planDay: null,
  platform: "Pymetrics",
  language: null,
  link: null,
  note: null,
  doneAt: null,
  source: "manual",
  sourceKey: null,
  quote: null,
  createdAt: "2026-10-18T10:00:00Z",
  ...over,
});

const CTX: BilanContext = {
  today: "2026-10-20",
  timeZone: "Europe/Zurich",
  applications: [app("Fjord Trading"), app("Quarry Partners", "saved"), app("Moraine"), app("Selkie Markets SA")],
  aliasGroups: [["selkie markets", "selkie markets sa"]],
  echeances: [echeance({})],
};

const byCompany = (company: string) => readBilan(TEXT, READING, CTX).lines.find((l) => l.company === company)!;

test("un entretien à venir d'une candidature suivie : l'échéance est proposée, rattachée, cochée", () => {
  const l = byCompany("Fjord Trading");
  assert.equal(l.checked, true);
  assert.equal(l.applicationId, "app-Fjord Trading-1");
  assert.equal(l.action.type, "create");
  if (l.action.type !== "create") return;
  const d = l.action.draft;
  assert.deepEqual(
    [d.kind, d.timing, d.precision, d.dueDay, d.dueAt, d.durationMin, d.platform, d.source, d.quote],
    ["interview", "at", "time", "2026-10-20", "2026-10-20T11:00:00.000Z", 30, "Teams", "paste", "13h00–13h30 entretien Teams Fjord Trading"],
  );
});

test("un test à rendre : avant l'heure dite, jour prévu et contrainte gardés", () => {
  const l = byCompany("Brightwater");
  assert.equal(l.action.type, "create");
  if (l.action.type !== "create") return;
  const d = l.action.draft;
  assert.deepEqual(
    [d.timing, d.precision, d.dueDay, d.planDay, d.durationMin, d.language, d.note],
    ["before", "approx", "2026-10-22", "2026-10-21", 80, "C++", "fin de prolongation"],
  );
  // Sans candidature dans Kairo : l'échéance porte le nom de l'entreprise, sans rattachement.
  assert.equal(d.applicationId, null);
  assert.equal(d.company, "Brightwater");
});

test("« avant minuit » et « idéalement 14h–16h30 » : la date limite est la fin du jour, le créneau une note", () => {
  const l = byCompany("Kestrel");
  if (l.action.type !== "create") return assert.fail(l.action.type);
  assert.deepEqual([l.action.draft.dueAt, l.action.draft.note], ["2026-10-20T21:59:00.000Z", "idéalement 14h–16h30"]);
});

test("sans date limite : l'échéance est sans date, rien n'est deviné", () => {
  const l = byCompany("Larch");
  if (l.action.type !== "create") return assert.fail(l.action.type);
  assert.deepEqual([l.action.draft.precision, l.action.draft.dueDay, l.action.draft.note], ["none", null, "viser cette semaine"]);
  assert.equal(l.checked, true);
});

test("« Fait » coche l'échéance ouverte qui lui correspond", () => {
  const l = byCompany("Nordlys");
  assert.deepEqual([l.status, l.action.type, l.checked], ["fait", "done", true]);
});

test("« En attente de réponse » : une candidature au Wishlist passe à Envoyée, une déjà envoyée ne bouge pas", () => {
  const quarry = byCompany("Quarry Partners");
  assert.deepEqual([quarry.action, quarry.checked], [{ type: "step", step: "sent" }, true]);
  const moraine = byCompany("Moraine");
  assert.equal(moraine.action.type, "none");
  assert.equal(moraine.checked, false);
});

test("« Refus » : la candidature trouvée par un alias explicite passe à Refus ; sans candidature, une proposition", () => {
  const selkie = byCompany("Selkie Markets");
  assert.equal(selkie.applicationId, "app-Selkie Markets SA-1");
  assert.deepEqual([selkie.action, selkie.checked], [{ type: "step", step: "rejected" }, true]);
  const vantage = byCompany("Vantage AM");
  assert.deepEqual([vantage.action, vantage.checked], [{ type: "add", status: "rejected" }, false]);
});

test("rattachée, l'échéance prend le nom de l'entreprise tel que la candidature l'écrit", () => {
  const text = "demain 9h30 call recruteur fjord trading (zoom)";
  const reading = { items: [item({ kind: "interview", company: "fjord trading", quote: "call recruteur fjord trading", date: "demain", time: "9h30" })] };
  const [l] = readBilan(text, reading, CTX).lines;
  if (l.action.type !== "create") return assert.fail(l.action.type);
  assert.deepEqual([l.company, l.action.draft.company, l.applicationId], ["fjord trading", "Fjord Trading", "app-Fjord Trading-1"]);
});

test("rattachement : jamais par ressemblance, sans alias explicite pas de candidature", () => {
  const ctx = { ...CTX, aliasGroups: [] };
  const selkie = readBilan(TEXT, READING, ctx).lines.find((l) => l.company === "Selkie Markets")!;
  assert.equal(selkie.applicationId, null);
  assert.equal(selkie.action.type, "add");
});

test("une citation introuvable dans le texte : l'élément est écarté, et compté", () => {
  const reading = { items: [...READING.items, item({ kind: "interview", company: "Fjord Trading", quote: "entretien final jeudi 15h", date: "jeudi", time: "15h" })] };
  const r = readBilan(TEXT, reading, CTX);
  assert.equal(r.lines.length, READING.items.length);
  assert.equal(r.dropped, 1);
});

test("un champ cité qui n'est pas dans le texte est vidé, pas inventé", () => {
  const reading = { items: [item({ kind: "test", company: "Optiver", platform: "Codility", quote: "HackerRank 60 min Larch", duration: "60 min" })] };
  const [l] = readBilan(TEXT, reading, CTX).lines;
  if (l.action.type !== "create") return assert.fail(l.action.type);
  assert.deepEqual([l.company, l.action.draft.platform], [null, null]);
});

test("un écart de jour de la semaine : la ligne est à vérifier, pas cochée", () => {
  const text = "Mardi 21/10 : entretien Teams Fjord Trading";
  const reading = { items: [item({ kind: "interview", company: "Fjord Trading", quote: "entretien Teams Fjord Trading", date: "Mardi 21/10" })] };
  const [l] = readBilan(text, reading, CTX).lines;
  assert.equal(l.checked, false);
  assert.deepEqual(l.issues, ["le 21/10 est un mercredi, pas un mardi"]);
});

test("recoller le même bilan : ce qui est déjà là n'est pas réécrit, ce qui a bougé est mis à jour", () => {
  const same = echeance({ id: "e2", kind: "interview", title: "entretien Teams", company: "Fjord Trading", timing: "at", precision: "time", dueDay: "2026-10-20", dueAt: "2026-10-20T11:00:00.000Z", durationMin: 30, platform: "Teams" });
  const moved = echeance({ id: "e3", kind: "test", title: "CodeSignal", company: "Ostrava Labs", precision: "day", dueDay: "2026-10-29", platform: "CodeSignal" });
  const r = readBilan(TEXT, READING, { ...CTX, echeances: [same, moved] });
  const fjord = r.lines.find((l) => l.company === "Fjord Trading")!;
  assert.deepEqual([fjord.action.type, fjord.checked], ["none", false]);
  const ostrava = r.lines.find((l) => l.company === "Ostrava Labs")!;
  assert.equal(ostrava.action.type, "update");
  if (ostrava.action.type === "update") assert.deepEqual([ostrava.action.id, ostrava.action.draft.dueDay], ["e3", "2026-10-30"]);
});

test("deux candidatures vivantes dans la même entreprise : on ne choisit pas à la place de la personne", () => {
  const ctx = { ...CTX, applications: [app("Fjord Trading", "applied", 1), app("Fjord Trading", "interview", 2)] };
  const l = readBilan(TEXT, READING, ctx).lines.find((x) => x.company === "Fjord Trading")!;
  assert.equal(l.applicationId, null);
  assert.equal(l.candidates.length, 2);
  assert.deepEqual(l.issues, ["2 candidatures chez Fjord Trading : choisis laquelle"]);
});

test("une lecture illisible ne casse rien", () => {
  assert.deepEqual(readBilan(TEXT, "pas du json", CTX), { lines: [], dropped: 0 });
  assert.deepEqual(readBilan(TEXT, { items: [{ status: "inconnu", quote: 3 }] }, CTX), { lines: [], dropped: 1 });
});

test("un jour prévu qui tombe après la date limite n'est pas gardé : il est signalé", () => {
  // Collé le jeudi 22/10 : « mercredi » est alors le 28/10, après la date limite du 22.
  const ctx = { ...CTX, today: "2026-10-22" };
  const l = readBilan(TEXT, READING, ctx).lines.find((x) => x.company === "Brightwater")!;
  if (l.action.type !== "create") return assert.fail(l.action.type);
  assert.equal(l.action.draft.planDay, null);
  assert.deepEqual(l.issues, ["jour prévu (« à faire mercredi ») après la date limite"]);
  assert.equal(l.checked, false);
});
