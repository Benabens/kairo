import { test } from "node:test";
import assert from "node:assert/strict";
import { readWhen, readPlanDay, todayIn } from "../agenda/when.ts";

// Le bilan de l'exemple a été écrit le mardi 20 octobre 2026 (heure d'été jusqu'au 25/10).
const TODAY = "2026-10-20";
const TZ = "Europe/Zurich";

test("un jour et une plage horaire : jour, heure, durée et l'instant dans le fuseau du compte", () => {
  const w = readWhen({ date: "Mardi 20/10", time: "13h00–13h30" }, TODAY, TZ);
  assert.deepEqual(w, {
    precision: "time",
    day: "2026-10-20",
    time: "13:00",
    at: "2026-10-20T11:00:00.000Z",
    durationMin: 30,
    issues: [],
  });
});

test("« avant minuit » : la fin du jour, à la minute près", () => {
  const w = readWhen({ date: "Mardi 20/10", time: "avant minuit" }, TODAY, TZ);
  assert.equal(w.precision, "time");
  assert.equal(w.time, "23:59");
  assert.equal(w.at, "2026-10-20T21:59:00.000Z");
});

test("« ~11h50 » : l'heure est approximative et le reste", () => {
  const w = readWhen({ date: "Jeudi 22/10", time: "~11h50", duration: "80 min" }, TODAY, TZ);
  assert.deepEqual([w.precision, w.day, w.time, w.durationMin, w.issues], ["approx", "2026-10-22", "11:50", 80, []]);
});

test("« ~ven 30/10 » sans heure : un jour approximatif, sans instant", () => {
  const w = readWhen({ date: "~ven 30/10", duration: "70 min" }, TODAY, TZ);
  assert.deepEqual([w.precision, w.day, w.time, w.at, w.durationMin], ["approx", "2026-10-30", null, null, 70]);
});

test("après le passage à l'heure d'hiver (25/10), l'instant suit le fuseau du compte", () => {
  assert.equal(readWhen({ date: "mer 18/11", time: "22h03" }, TODAY, TZ).at, "2026-11-18T21:03:00.000Z");
  assert.equal(readWhen({ date: "ven 6/11", time: "15h22" }, TODAY, TZ).at, "2026-11-06T14:22:00.000Z");
});

test("un jour de la semaine qui ne tient pas avec la date : la date est gardée, l'écart est dit", () => {
  const w = readWhen({ date: "Mardi 21/10" }, TODAY, TZ);
  assert.equal(w.day, "2026-10-21");
  assert.deepEqual(w.issues, ["le 21/10 est un mercredi, pas un mardi"]);
});

test("un jour de la semaine seul : le prochain, aujourd'hui compris", () => {
  assert.equal(readWhen({ date: "jeudi" }, TODAY, TZ).day, "2026-10-22");
  assert.equal(readWhen({ date: "mardi" }, TODAY, TZ).day, "2026-10-20");
  assert.equal(readWhen({ date: "lundi" }, TODAY, TZ).day, "2026-10-26");
});

test("demain, aujourd'hui, ce soir, un mois écrit en toutes lettres", () => {
  assert.equal(readWhen({ date: "demain" }, TODAY, TZ).day, "2026-10-21");
  assert.equal(readWhen({ date: "ce soir", time: "21h30–22h00" }, TODAY, TZ).durationMin, 30);
  assert.equal(readWhen({ date: "le 6 novembre" }, TODAY, TZ).day, "2026-11-06");
  assert.equal(readWhen({ date: "3 déc." }, TODAY, TZ).day, "2026-12-03");
});

test("l'année est celle qui met le jour le plus près d'aujourd'hui", () => {
  assert.equal(readWhen({ date: "15/01" }, TODAY, TZ).day, "2027-01-15");
  assert.equal(readWhen({ date: "02/10" }, TODAY, TZ).day, "2026-10-02");
  assert.equal(readWhen({ date: "18/11/2027" }, TODAY, TZ).day, "2027-11-18");
});

test("sans date : rien n'est deviné, et une date illisible est dite", () => {
  assert.deepEqual(readWhen({ duration: "60 min" }, TODAY, TZ), {
    precision: "none",
    day: null,
    time: null,
    at: null,
    durationMin: 60,
    issues: [],
  });
  const vague = readWhen({ date: "la semaine prochaine" }, TODAY, TZ);
  assert.deepEqual([vague.precision, vague.day, vague.issues], ["none", null, ["date non lue : « la semaine prochaine »"]]);
  const impossible = readWhen({ date: "31/02" }, TODAY, TZ);
  assert.deepEqual([impossible.day, impossible.issues], [null, ["date impossible : « 31/02 »"]]);
});

test("une heure sans jour ne devient pas une date", () => {
  const w = readWhen({ time: "14h" }, TODAY, TZ);
  assert.deepEqual([w.precision, w.day, w.at, w.issues], ["none", null, null, ["heure sans jour : le jour n'est pas dit"]]);
});

test("les durées : minutes, heures, heures et minutes", () => {
  const d = (s: string) => readWhen({ date: "demain", duration: s }, TODAY, TZ).durationMin;
  assert.equal(d("80 min"), 80);
  assert.equal(d("1h30"), 90);
  assert.equal(d("2 h"), 120);
  assert.equal(d("75 minutes"), 75);
});

test("le jour prévu (« à faire mercredi ») et aujourd'hui dans le fuseau", () => {
  assert.equal(readPlanDay("à faire mercredi", TODAY), "2026-10-21");
  assert.equal(readPlanDay("viser cette semaine", TODAY), null);
  // 23 h 30 à Lausanne le 20/10 = 21 h 30 UTC : c'est encore le 20.
  assert.equal(todayIn(TZ, new Date("2026-10-20T21:30:00Z")), "2026-10-20");
  assert.equal(todayIn(TZ, new Date("2026-10-20T22:30:00Z")), "2026-10-21");
});
