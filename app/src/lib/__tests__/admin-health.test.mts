/**
 * Administration › Santé : tâches du jour (à l'heure, en retard, jamais vue), file de l'IA, échecs par
 * cause, marge de la base, interrupteurs, support. Valeurs écrites à la main.
 */
import { strict as assert } from "node:assert";
import { describe, it } from "node:test";

const h = await import("../admin/health");

const sp = (s: string): string => s.replace(/[\u00a0\u202f]/g, " ");
const utc = (iso: string): Date => new Date(`${iso}Z`);
// Vendredi 11 décembre 2026, 09:14 UTC (10:14 à Zurich).
const NOW = utc("2026-12-11T09:14:00");

describe("créneaux d'un horaire cron (UTC)", () => {
  it("scan « 0 6 * * * » : le dernier créneau est 06:00 ce matin, le suivant 06:00 demain", () => {
    assert.equal(h.previousSlot("0 6 * * *", NOW)?.toISOString(), "2026-12-11T06:00:00.000Z");
    assert.equal(h.nextSlot("0 6 * * *", NOW)?.toISOString(), "2026-12-12T06:00:00.000Z");
  });

  it("passes « 23 8,11,14,17,20 * * * » à 09:14 : 08:23 passée, 11:23 à venir", () => {
    assert.equal(h.previousSlot("23 8,11,14,17,20 * * *", NOW)?.toISOString(), "2026-12-11T08:23:00.000Z");
    assert.equal(h.nextSlot("23 8,11,14,17,20 * * *", NOW)?.toISOString(), "2026-12-11T11:23:00.000Z");
  });

  it("veille des modèles « 23 5 * * 1 » (lundi) : lundi 7 passé, lundi 14 à venir", () => {
    assert.equal(h.previousSlot("23 5 * * 1", NOW)?.toISOString(), "2026-12-07T05:23:00.000Z");
    assert.equal(h.nextSlot("23 5 * * 1", NOW)?.toISOString(), "2026-12-14T05:23:00.000Z");
  });
});

describe("taskState : à l'heure, en retard, jamais vue, non vérifiée", () => {
  const scan = h.TASKS.find((t) => t.key === "scan")!;

  it("scan passé à 06:02 ce matin → à l'heure", () => {
    assert.equal(h.taskState(scan, { lastRunAt: "2026-12-11T06:02:00Z", known: true, flagged: false }, NOW), "on_time");
  });

  it("dernier scan hier 06:01 : le créneau de ce matin (06:00) a plus de 90 min → en retard", () => {
    assert.equal(h.taskState(scan, { lastRunAt: "2026-12-10T06:01:00Z", known: true, flagged: false }, NOW), "late");
  });

  it("à 07:00, le scan de 06:00 peut encore démarrer (marge de 90 min) : celui d'hier suffit", () => {
    assert.equal(h.taskState(scan, { lastRunAt: "2026-12-10T06:01:00Z", known: true, flagged: false }, utc("2026-12-11T07:00:00")), "on_time");
  });

  it("aucun passage relevé, source en base → jamais vue", () => {
    assert.equal(h.taskState(scan, { lastRunAt: null, known: true, flagged: false }, NOW), "never");
  });

  it("aucune date et pas de source (sauvegarde sans mesure de la sentinelle) → non vérifiée", () => {
    const backup = h.TASKS.find((t) => t.key === "backup")!;
    assert.equal(h.taskState(backup, { lastRunAt: null, known: false, flagged: false }, NOW), "unknown");
  });

  it("sauvegarde datée par une sentinelle arrêtée depuis 2 jours (aucun relevé depuis le créneau) → non vérifiée, pas en retard", () => {
    const backup = h.TASKS.find((t) => t.key === "backup")!;
    const f = { lastRunAt: "2026-12-09T02:41:00Z", known: true, flagged: false, checkedAt: "2026-12-09T09:17:00Z" };
    assert.equal(h.taskState(backup, f, NOW), "unknown");
  });

  it("sauvegarde d'avant-hier, relevée par la sentinelle de 08:17 ce matin → en retard", () => {
    const backup = h.TASKS.find((t) => t.key === "backup")!;
    const f = { lastRunAt: "2026-12-09T02:41:00Z", known: true, flagged: false, checkedAt: "2026-12-11T08:17:00Z" };
    assert.equal(h.taskState(backup, f, NOW), "late");
  });

  it("signalée en retard par la sentinelle, même sans date → en retard", () => {
    const backup = h.TASKS.find((t) => t.key === "backup")!;
    assert.equal(h.taskState(backup, { lastRunAt: null, known: false, flagged: true }, NOW), "late");
  });
});

// Le jsonb d'`admin_health()` (248), écrit à la main. Sentinelle passée à 09:17 UTC il y a une heure
// (08:17), son étape « crons » mesure l'âge du dernier passage de chaque service, en minutes.
const RAW = {
  sentinel: {
    started_at: "2026-12-11T08:17:00Z",
    finished_at: "2026-12-11T08:19:00Z",
    ok: false,
    failed: ["crons"],
    crons: {
      status: "fail",
      detail: "kairo-models-watch n'a pas tourné au créneau du 2026-12-07 05:23 UTC (dernier passage : 2026-11-30 05:24)",
      metrics: { kairo_backup_age_min: 337, kairo_models_watch_age_min: 15_773 },
    },
  },
  scan: { started_at: "2026-12-11T06:02:00Z", finished_at: "2026-12-11T07:10:00Z", new_count: 41, errors: 0 },
  season: { started_at: "2026-12-11T08:23:30Z", finished_at: "2026-12-11T08:31:00Z", new_count: 3, errors: 1 },
  digest_at: "2026-12-11T08:24:10Z",
};

describe("readHealth › tâches du jour", () => {
  const rows = h.readHealth(RAW, null).tasks;
  const row = (key: string) => rows.find((r) => r.key === key)!;

  it("les six tâches, dans l'ordre de la journée", () => {
    assert.deepEqual(rows.map((r) => r.label), [
      "Recherche d’offres",
      "Passes de la journée",
      "Résumé du matin",
      "Sauvegarde",
      "Veille des modèles",
      "Contrôle horaire",
    ]);
  });

  it("recherche d'offres : le scan du matin, à l'heure, prochain demain 07:00 à Zurich", () => {
    const r = h.taskRow(row("scan"), NOW);
    assert.equal(r.state, "on_time");
    assert.equal(sp(r.last), "aujourd’hui à 07:02");
    assert.equal(sp(r.next), "demain à 07:00");
  });

  it("passes de la journée : la passe de 08:23, prochaine à 12:23 (Zurich)", () => {
    const r = h.taskRow(row("season"), NOW);
    assert.equal(r.state, "on_time");
    assert.equal(sp(r.last), "aujourd’hui à 09:23");
    assert.equal(sp(r.next), "aujourd’hui à 12:23");
  });

  it("résumé du matin daté par le relevé du quota, sa dernière étape", () => {
    assert.equal(h.taskRow(row("digest"), NOW).state, "on_time");
  });

  it("sauvegarde datée par la mesure de la sentinelle : 08:17 − 337 min = 02:40 UTC (03:40 à Zurich)", () => {
    const r = h.taskRow(row("backup"), NOW);
    assert.equal(r.state, "on_time");
    assert.equal(sp(r.last), "aujourd’hui à 03:40");
  });

  it("veille des modèles nommée dans la phrase de la sentinelle → en retard", () => {
    const r = h.taskRow(row("models"), NOW);
    assert.equal(r.state, "late");
    assert.equal(sp(r.next), "lun. 14 déc. à 06:23");
  });

  it("contrôle horaire : la sentinelle elle-même, passée à 08:17 → à l'heure", () => {
    assert.equal(h.taskRow(row("sentinel"), NOW).state, "on_time");
  });

  it("base vide : toutes jamais vues, sauf sauvegarde et veille (aucune source) non vérifiées", () => {
    const empty = h.readHealth({ sentinel: null, scan: null, season: null, digest_at: null }, null).tasks;
    assert.deepEqual(
      empty.map((t) => h.taskRow(t, NOW).state),
      ["never", "never", "never", "unknown", "unknown", "never"],
    );
  });

  it("sans la 248 : le dernier scan et la sentinelle d'`admin_overview`, le reste non vérifié", () => {
    const fallback = h.readHealth(null, {
      last_scan: { started_at: "2026-12-11T06:02:00Z", finished_at: null, new_count: 1, errors: 0 },
      sentinel: { started_at: "2026-12-11T08:17:00Z", finished_at: "2026-12-11T08:19:00Z", ok: true, failed: [] },
    });
    assert.equal(fallback.complete, false);
    assert.deepEqual(
      fallback.tasks.map((t) => h.taskRow(t, NOW).state),
      ["on_time", "unknown", "unknown", "unknown", "unknown", "on_time"],
    );
  });
});

describe("readHealth › plus de trois tâches en retard : les mesures d'abord", () => {
  // La sentinelle de 04:17 voit quatre crons en retard ; sa phrase est coupée à 300 caractères
  // (`notify.ts`), la quatrième n'y est plus. Puis elle s'arrête : à 05:00 le lendemain, aucun relevé depuis.
  const late = (svc: string, due: string, last: string) => `${svc} n'a pas tourné au créneau du ${due} UTC (dernier passage : ${last})`;
  const full = [
    late("kairo-scan", "2026-12-10 06:00", "2026-12-09 06:01"),
    late("kairo-season", "2026-12-10 20:23", "2026-12-09 20:24"),
    late("kairo-digest", "2026-12-10 08:15", "2026-12-09 08:16"),
    late("kairo-backup", "2026-12-11 02:40", "2026-12-09 02:41"),
  ].join(" ; ");
  const raw = {
    sentinel: {
      started_at: "2026-12-11T04:17:00Z",
      crons: {
        status: "fail",
        detail: full.slice(0, 300),
        // sauvegarde : 2026-12-09 02:41 → 04:17 le 11 = 2 976 min ; veille : lundi 7 à 05:24 → 5 693 min.
        metrics: { kairo_backup_age_min: 2_976, kairo_models_watch_age_min: 5_693 },
      },
    },
    scan: { started_at: "2026-12-09T06:01:00Z" },
    season: { started_at: "2026-12-09T20:24:00Z" },
    digest_at: "2026-12-09T08:16:00Z",
  };
  const later = utc("2026-12-12T05:00:00");
  const hl = h.readHealth(raw, null);
  const state = (key: string) => h.taskRow(hl.tasks.find((t) => t.key === key)!, later).state;

  it("la phrase est coupée : la sauvegarde n'y est plus nommée", () => {
    assert.equal(full.length > 300, true);
    assert.equal(raw.sentinel.crons.detail.includes("kairo-backup"), false);
  });

  it("sauvegarde : sa mesure dit « en retard » au relevé, rien n'est passé depuis → en retard (pas « non vérifiée »)", () => {
    assert.equal(state("backup"), "late");
  });

  it("veille des modèles : sa mesure dit « à l'heure » au relevé (lundi 05:24) → à l'heure", () => {
    assert.equal(state("models"), "on_time");
  });

  it("les trois tâches datées en base restent en retard", () => {
    assert.deepEqual([state("scan"), state("season"), state("digest")], ["late", "late", "late"]);
  });

  it("la page sait que la phrase de la sentinelle est coupée", () => {
    assert.equal(hl.sentinelCut, true);
    assert.equal(h.readHealth(RAW, null).sentinelCut, false);
  });
});

describe("taskState : la mesure de la sentinelle passe avant son nom dans la phrase", () => {
  const backup = h.TASKS.find((t) => t.key === "backup")!;
  it("mesurée à l'heure au relevé, nommée quand même (phrase d'un autre passage) → à l'heure", () => {
    const f = { lastRunAt: "2026-12-11T02:41:00Z", known: true, flagged: true, checkedAt: "2026-12-11T08:17:00Z", lateAtCheck: false };
    assert.equal(h.taskState(backup, f, NOW), "on_time");
  });
  it("mesurée en retard au relevé, sans passage depuis → en retard même si le créneau suivant n'est pas relevé", () => {
    const f = { lastRunAt: "2026-12-09T02:41:00Z", known: true, flagged: false, checkedAt: "2026-12-10T04:17:00Z", lateAtCheck: true };
    assert.equal(h.taskState(backup, f, NOW), "late");
  });
});

describe("readHealth › travaux en attente", () => {
  it("7 en file dont le plus ancien depuis 3 h, 1 bloqué → à regarder", () => {
    const q = h.readHealth({ queue: { waiting: 7, oldest_waiting_at: "2026-12-11T06:14:00Z", running: 2, stuck: 1 } }, null).queue!;
    assert.deepEqual({ waiting: q.waiting, running: q.running, stuck: q.stuck, tone: q.tone }, { waiting: 7, running: 2, stuck: 1, tone: "warn" });
    assert.equal(q.oldestAt, "2026-12-11T06:14:00Z");
  });

  it("file vide → rien à signaler", () => {
    const q = h.readHealth({ queue: { waiting: 0, oldest_waiting_at: null, running: 0, stuck: 0 } }, null).queue!;
    assert.equal(q.tone, "ok");
    assert.equal(q.oldestAt, null);
  });

  it("une file qui attend depuis plus d'une heure, même sans bloqué → à regarder", () => {
    const q = h.readHealth({ queue: { waiting: 2, oldest_waiting_at: "2026-12-11T07:59:00Z", running: 0, stuck: 0 } }, null).queue!;
    assert.equal(h.queueTone(q, NOW), "warn");
    assert.equal(h.queueTone({ ...q, oldestAt: "2026-12-11T08:30:00Z" }, NOW), "ok");
  });

  it("sans la 248 : la file n'est pas lisible", () => {
    assert.equal(h.readHealth(null, {}).queue, null);
  });
});

describe("readHealth › échecs par cause (14 jours)", () => {
  const failed = h.readHealth(
    {
      failed: [
        { kind: "unknown", count: 6, ids: ["u1", "u2"] },
        { kind: "network", count: 3, ids: ["n1", "n2", "n3"] },
        { kind: "quota", count: 5, ids: ["q1"] },
      ],
    },
    null,
  ).failed;

  it("la cause la plus fréquente d'abord, « Autre erreur » toujours en dernier, en mots", () => {
    assert.deepEqual(failed.rows.map((r) => [r.label, r.count]), [["Quota du fournisseur", 5], ["Réseau", 3], ["Autre erreur", 6]]);
    assert.equal(failed.total, 14);
  });

  it("chaque cause garde les travaux à rejouer", () => {
    assert.deepEqual(failed.rows.find((r) => r.kind === "network")!.ids, ["n1", "n2", "n3"]);
  });

  it("sans la 248 : les nombres d'`admin_overview`, sans travaux à rejouer par cause", () => {
    const f = h.readHealth(null, { jobs_failed_by_kind: { cap: 2, network: 1 } }).failed;
    assert.deepEqual(f.rows.map((r) => [r.label, r.count, r.ids.length]), [["Plafond atteint", 2, 0], ["Réseau", 1, 0]]);
  });

  it("aucun échec → liste vide, total 0", () => {
    assert.deepEqual(h.readHealth({ failed: [] }, null).failed, { rows: [], total: 0 });
  });
});

describe("readHealth › marge de la base", () => {
  const quota = {
    sober_mode: false,
    at: "2026-12-11T08:24:00Z",
    cycle: "2026-11-13",
    last: { EGRESS: { ratio: 0.38, projected: 0.71 }, LOG_INGESTION: { ratio: 0.12, projected: 0.13 } },
  };

  it("38 % du quota utilisé (la pire mesure), projeté à 71 % : à surveiller", () => {
    const m = h.baseMargin(h.readHealth({ quota }, null).quota, NOW)!;
    assert.equal(sp(m.headline), "38 % du quota utilisé");
    assert.equal(sp(m.used), "38 %");
    assert.deepEqual(
      m.rows.map((r) => [r.label, sp(r.used), sp(r.projected), r.tone]),
      [
        ["Données envoyées", "38 %", "71 % en fin de cycle", "warn"],
        ["Journaux", "12 %", "13 % en fin de cycle", "ok"],
      ],
    );
  });

  it("cycle du 13 novembre au 13 décembre : 28 jours sur 30 écoulés, fin le 13 déc.", () => {
    const m = h.baseMargin(h.readHealth({ quota }, null).quota, NOW)!;
    assert.equal(Math.round(m.cycleElapsed * 100), 95);
    assert.equal(sp(m.cycleEnds), "13 déc.");
  });

  it("à 80 % (seuil du mode sobre) → alerte, mode sobre dit", () => {
    const m = h.baseMargin(
      h.readHealth({ quota: { ...quota, sober_mode: true, last: { EGRESS: { ratio: 0.82, projected: 0.97 } } } }, null).quota,
      NOW,
    )!;
    assert.equal(m.rows[0].tone, "fail");
    assert.equal(m.sober, true);
  });

  it("aucun relevé encore → null", () => {
    assert.equal(h.baseMargin(h.readHealth({ quota: { sober_mode: false, at: null, cycle: null, last: null } }, null).quota, NOW), null);
  });
});

describe("readHealth › interrupteurs", () => {
  it("les quatre, dans l'ordre, sans les inscriptions ; un absent est allumé", () => {
    const s = h.readHealth(
      {
        switches: [
          { name: "signups", enabled: true, reason: null, updated_at: null },
          { name: "ai_scoring", enabled: false, reason: "dépense anormale", updated_at: "2026-12-10T21:00:00Z" },
          { name: "scan", enabled: true, reason: null, updated_at: "2026-12-01T10:00:00Z" },
        ],
      },
      null,
    ).switches!;
    assert.deepEqual(
      s.map((x) => [x.name, x.label, x.enabled, x.reason]),
      [
        ["scan", "Recherche d’offres", true, null],
        ["ai_scoring", "Notation par l’IA", false, "dépense anormale"],
        ["gmail_sync", "Courrier", true, null],
        ["mcp_write", "Écritures de Claude", true, null],
      ],
    );
  });

  it("aperçu de la bascule : ce qui va se passer, dit avant d'agir", () => {
    assert.equal(
      h.switchPreview("ai_scoring", false),
      "Couper la notation par l’IA : plus aucun travail d’IA ne part, ceux en file attendent. Effet en une minute au plus.",
    );
    assert.equal(h.switchPreview("ai_scoring", true), "Rallumer la notation par l’IA : les travaux en file repartent. Effet en une minute au plus.");
  });

  it("sans la 248 : non lisibles", () => {
    assert.equal(h.readHealth(null, {}).switches, null);
  });
});

describe("readHealth › support", () => {
  const s = h.readHealth(
    {
      deletions: [
        { account_id: "d1", email: "lea@example.org", actor: "self", started_at: "2026-12-11T09:05:00Z" },
        { account_id: "d2", email: null, actor: "owner", started_at: "2026-12-10T17:00:00Z" },
      ],
      blocked: [
        { user_id: "b1", email: "spam@example.org", reason: null, blocked_at: "2026-12-01T10:00:00Z" },
        { user_id: "b2", email: "abus@example.org", reason: "partage de compte", blocked_at: "2026-12-09T10:00:00Z" },
      ],
    },
    null,
  ).support!;

  it("suppression commencée il y a 9 min → en cours ; d'hier, jamais finie → arrêtée", () => {
    assert.deepEqual(
      h.deletionRows(s.deletions, NOW).map((d) => [d.state, d.email]),
      [
        ["En cours", "lea@example.org"],
        ["Arrêtée", null],
      ],
    );
  });

  it("comptes suspendus, le plus récent d'abord, la raison ou « sans raison notée »", () => {
    assert.deepEqual(
      s.blocked.map((b) => [b.email, b.reason]),
      [
        ["abus@example.org", "partage de compte"],
        ["spam@example.org", "sans raison notée"],
      ],
    );
  });

  it("rien en cours → listes vides ; sans la 248 → null", () => {
    assert.deepEqual(h.readHealth({ deletions: [], blocked: [] }, null).support, { deletions: [], blocked: [] });
    assert.equal(h.readHealth(null, {}).support, null);
  });
});

describe("switchPreview : chaque interrupteur dans une phrase juste", () => {
  it("courrier et écritures de Claude", () => {
    assert.equal(h.switchPreview("gmail_sync", false), "Couper la lecture du courrier : la lecture de Gmail et les nouvelles connexions s’arrêtent. Effet en une minute au plus.");
    assert.equal(h.switchPreview("mcp_write", false), "Couper les écritures de Claude : Claude lit encore Kairo mais n’y écrit plus rien. Effet en une minute au plus.");
  });
});

describe("healthReading : la phrase de tête", () => {
  // Toutes les tâches passées à leur dernier créneau (09:14 UTC le vendredi 11/12).
  const onTime: Record<string, string> = {
    scan: "2026-12-11T06:00:20Z",
    season: "2026-12-11T08:23:10Z",
    digest: "2026-12-11T08:15:30Z",
    backup: "2026-12-11T02:40:05Z",
    models: "2026-12-07T05:23:00Z",
    sentinel: "2026-12-11T08:17:00Z",
  };
  const base = (over: Partial<Record<string, unknown>> = {}) => ({
    complete: true,
    tasks: h.TASKS.map((t) => ({ key: t.key, label: t.label, cron: t.cron, lastRunAt: onTime[t.key], known: true, flagged: false })),
    queue: { waiting: 0, oldestAt: null, running: 0, stuck: 0, tone: "ok" as const },
    failed: { rows: [], total: 0 },
    quota: { sober: false, at: null, cycle: "2026-11-13", last: [] },
    switches: h.SWITCHES.map((s) => ({ name: s.name, label: s.label, enabled: true, reason: null, updatedAt: null })),
    support: { deletions: [], blocked: [] },
    ...over,
  });

  it("rien à signaler → « Tout tourne », ton calme", () => {
    assert.deepEqual(h.healthReading(base(), NOW), { tone: "ok", text: "Tout tourne : les six tâches sont passées à l’heure, rien n’attend." });
  });

  it("une tâche en retard, deux travaux bloqués, un interrupteur coupé → la liste, ton rouge", () => {
    const tasks = base().tasks.map((t) => (t.key === "backup" ? { ...t, lastRunAt: "2026-12-10T02:40:00Z" } : t));
    const switches = base().switches.map((s) => (s.name === "ai_scoring" ? { ...s, enabled: false } : s));
    const r = h.healthReading(base({ tasks, switches, queue: { waiting: 3, oldestAt: "2026-12-11T09:00:00Z", running: 0, stuck: 2, tone: "warn" } }), NOW);
    assert.deepEqual(r, { tone: "fail", text: "À regarder : Sauvegarde en retard, 2 travaux bloqués, Notation par l’IA coupée." });
  });

  it("une tâche jamais passée : la phrase s'accorde avec tous les noms de tâche", () => {
    const tasks = base().tasks.map((t) => (t.key === "digest" ? { ...t, lastRunAt: null } : t));
    assert.deepEqual(h.healthReading(base({ tasks }), NOW), { tone: "warn", text: "À regarder : Résumé du matin sans passage relevé." });
  });

  it("des échecs et le mode sobre seuls → ton orange", () => {
    const r = h.healthReading(
      base({ failed: { rows: [{ kind: "network", label: "Réseau", count: 4, ids: [] }], total: 4 }, quota: { sober: true, at: null, cycle: null, last: [] } }),
      NOW,
    );
    assert.deepEqual(r, { tone: "warn", text: "À regarder : 4 échecs sur 14 jours, mode sobre allumé." });
  });

  it("des tâches sans relevé (base sans la 248) : dit qu'elles ne sont pas vérifiées", () => {
    const tasks = base().tasks.map((t) => (t.key === "backup" || t.key === "models" ? { ...t, lastRunAt: null, known: false } : t));
    assert.deepEqual(h.healthReading(base({ tasks }), NOW), {
      tone: "ok",
      text: "Rien à signaler sur ce qui est relevé ; 2 tâches ne sont pas vérifiées ici.",
    });
  });
});

describe("foldJobs : le détail des travaux au téléphone", () => {
  const failed = (id: string) => ({ id, status: "failed", stuck: false });
  const stuck = (id: string) => ({ id, status: "running", stuck: true });
  const ids = (l: { id: string }[]) => l.map((j) => j.id).join("");

  it("onze travaux : les trois premiers, puis le pli dit ce qu'il cache, échecs et blocages comptés", () => {
    const r = h.foldJobs([failed("a"), failed("b"), stuck("c"), ..."defghi".split("").map(failed), stuck("j"), failed("k")]);
    assert.equal(ids(r.first), "abc");
    assert.equal(ids(r.rest), "defghijk");
    assert.equal(r.label, "Voir les 8 autres : 7 en échec, 1 bloqué");
  });

  it("que des échecs derrière le pli : le nombre n'est pas répété", () => {
    assert.equal(h.foldJobs("abcde".split("").map(failed)).label, "Voir les 2 autres, tous en échec");
  });

  it("plusieurs échecs et blocages mêlés : les deux comptés, au pluriel", () => {
    assert.equal(h.foldJobs([..."abcd".split("").map(failed), stuck("e"), stuck("f")]).label, "Voir les 3 autres : 1 en échec, 2 bloqués");
  });

  it("que des blocages derrière le pli", () => {
    assert.equal(h.foldJobs("abcde".split("").map(stuck)).label, "Voir les 2 autres, tous bloqués");
  });

  it("un pli pour un seul travail ne gagne rien : quatre travaux restent tous visibles", () => {
    const r = h.foldJobs("abcd".split("").map(failed));
    assert.equal(ids(r.first), "abcd");
    assert.deepEqual(r.rest, []);
    assert.equal(r.label, null);
  });
});

describe("deletionStopped : la seule règle de « suppression arrêtée »", () => {
  const at = (iso: string) => ({ accountId: "u", email: null, actor: "self" as const, startedAt: iso });
  const T = new Date("2026-12-13T10:00:00Z");
  it("dans la fenêtre de 15 minutes : en cours", () => {
    assert.equal(h.deletionStopped(at("2026-12-13T09:56:00Z"), T), false);
    assert.equal(h.deletionStopped(at("2026-12-13T09:45:00Z"), T), false);
  });
  it("au-delà : arrêtée", () => {
    assert.equal(h.deletionStopped(at("2026-12-13T09:44:59Z"), T), true);
    assert.equal(h.deletionStopped(at("2026-12-11T10:00:00Z"), T), true);
  });
  it("les lignes portent la règle, et le mot qui va avec", () => {
    assert.deepEqual(
      h.deletionRows([at("2026-12-13T09:56:00Z"), at("2026-12-11T10:00:00Z")], T).map((d) => [d.stopped, d.state]),
      [[false, "En cours"], [true, "Arrêtée"]],
    );
  });
});

describe("healthReading : une suppression arrêtée se signale ici, et se traite dans Support", () => {
  it("la phrase la compte et dit où aller", () => {
    const hl = h.readHealth(
      { deletions: [{ account_id: "a", email: null, actor: "self", started_at: "2026-12-10T10:00:00Z" }], blocked: [] },
      null,
    );
    const r = h.healthReading(hl, new Date("2026-12-13T10:00:00Z"));
    assert.equal(r.tone, "fail");
    assert.match(r.text, /1 suppression arrêtée \(voir Support\)/);
  });
});
