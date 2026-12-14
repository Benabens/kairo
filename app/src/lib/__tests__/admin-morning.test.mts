/**
 * Administration › Ce matin : la phrase-relevé, la file « À traiter » et les quatre chiffres, calculés
 * depuis le jsonb d'`admin_overview()` (migration 245). Valeurs attendues écrites à la main.
 */
import { strict as assert } from "node:assert";
import { describe, it } from "node:test";

const morning = await import("../admin/morning");
const { readOverview, morningSummary } = morning;
/** Le texte brut, espaces insécables (Intl) ramenées à l'espace simple. */
const plainText = (parts: Parameters<typeof morning.plainText>[0]): string => morning.plainText(parts).replace(/[\u202f\u00a0]/g, " ");

// Vendredi 11 décembre 2026, 09:14 UTC.
const NOW = new Date(Date.UTC(2026, 11, 11, 9, 14));
const CTX = { capUsd: 50, now: NOW };

/** Un jsonb d'`admin_overview()` plausible : 41 comptes, 17 payants, rien de rouge. */
function overview(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    accounts: 41,
    accounts_this_month: 6,
    onboarded: 30,
    subscribed: 18,
    blocked: 0,
    ai_cost_month_usd: 18,
    jobs_failed_14d: 0,
    jobs_stuck: 0,
    month_start: "2026-12-01T00:00:00+00:00",
    morning: {
      yesterday: { day: "2026-12-10", accounts: 39, paying: 16, mrr_cents: 13674 },
      month_ago: { day: "2026-11-11", accounts: 31, paying: 13, mrr_cents: 10766 },
      since_yesterday: { paying: 1, mrr_cents: 900 },
      since_month_ago: { paying: 4, mrr_cents: 3808 },
    },
    money: {
      mrr_cents: 14574,
      paying: 17,
      gifted: 2,
      gifts_ending_7d: 0,
      payment_failed: 0,
      renewals_30d: 1,
      churn: { ended: 0, at_start: 13, rate: 0 },
    },
    ai: { spent_month_usd: 18, last_7_days_usd: 7, projection: { projected_usd: 38, days_left: 20, alert: false } },
    health: {
      jobs_failed_by_kind: {},
      last_scan: { started_at: "2026-12-11T05:00:00+00:00", finished_at: "2026-12-11T05:20:00+00:00", new_count: 120, errors: 0 },
      sentinel: { started_at: "2026-12-11T06:00:00+00:00", finished_at: "2026-12-11T06:02:00+00:00", ok: true, failed: [] },
      quota: { sober_mode: false },
    },
    signups: { totals: { signups: 10, onboarded: 7, activated: 4 } },
    ...over,
  };
}

describe("morningSummary : la phrase du matin", () => {
  it("rien de rouge : ce qui a bougé depuis hier, puis « tout tourne »", () => {
    const s = morningSummary(readOverview(overview()), CTX);
    assert.equal(s.alert, null);
    assert.equal(plainText(s.parts), "Depuis hier : 2 inscrits, 1 abonné payant de plus (+9,00 € par mois). Tout tourne.");
  });

  it("le rouge passe en premier, dans une phrase à part", () => {
    const o = overview({ jobs_failed_14d: 2, money: { ...(overview().money as object), payment_failed: 1 } });
    const s = morningSummary(readOverview(o), CTX);
    assert.equal(s.alert, "Un paiement a été refusé et 2 travaux d’IA sont en échec.");
    // Quelque chose est rouge : la phrase ne dit plus « tout tourne ».
    assert.equal(plainText(s.parts), "Depuis hier : 2 inscrits, 1 abonné payant de plus (+9,00 € par mois).");
  });

  it("trois alertes : virgule puis « et », sentinelle et plafond compris", () => {
    const o = overview({
      jobs_stuck: 1,
      health: { ...(overview().health as object), sentinel: { ok: false, failed: ["connexion"] } },
      ai: { spent_month_usd: 30, last_7_days_usd: 14, projection: null },
    });
    const s = morningSummary(readOverview(o), CTX);
    // 30 $ + 2 $/jour × 20 jours = 70 $ ≥ 50 $ : la projection dépasse le plafond.
    assert.equal(s.alert, "Un travail d’IA est bloqué, la sentinelle a vu une panne et l’IA dépassera son plafond à ce rythme.");
  });

  it("une baisse et aucun inscrit", () => {
    const o = overview({
      accounts: 39,
      morning: { ...(overview().morning as object), since_yesterday: { paying: -2, mrr_cents: -1558 } },
    });
    assert.equal(
      plainText(morningSummary(readOverview(o), CTX).parts),
      "Depuis hier : aucun inscrit, 2 abonnés payants de moins (−15,58 € par mois). Tout tourne.",
    );
  });

  it("aucun mouvement d'abonnés", () => {
    const o = overview({ morning: { ...(overview().morning as object), since_yesterday: { paying: 0, mrr_cents: 0 } } });
    assert.equal(
      plainText(morningSummary(readOverview(o), CTX).parts),
      "Depuis hier : 2 inscrits, aucun changement d’abonnement. Tout tourne.",
    );
  });

  it("pas d'instantané d'hier : la phrase le dit, sans inventer de variation", () => {
    const o = overview({ morning: { yesterday: null, month_ago: null, since_yesterday: null, since_month_ago: null } });
    assert.equal(
      plainText(morningSummary(readOverview(o), CTX).parts),
      "Pas encore de relevé d’hier : les variations arrivent avec le prochain résumé du matin. Tout tourne.",
    );
  });

  it("zéro compte, base neuve (aucune clé de la 245) : une phrase calme, aucune alerte", () => {
    const s = morningSummary(readOverview({ accounts: 0, jobs_failed_14d: 0, jobs_stuck: 0, ai_cost_month_usd: 0 }), CTX);
    assert.equal(s.alert, null);
    assert.equal(plainText(s.parts), "Aucun compte pour l’instant : le relevé commence avec le premier inscrit.");
  });

  it("jsonb absent ou illisible : même phrase qu'une base vide, jamais d'exception", () => {
    assert.equal(plainText(morningSummary(readOverview(null), CTX).parts), "Aucun compte pour l’instant : le relevé commence avec le premier inscrit.");
  });
});

const { toTreat } = morning;
type Acc = Parameters<typeof toTreat>[1]["accounts"][number];
type Job = Parameters<typeof toTreat>[1]["jobs"][number];

function acc(over: Partial<Acc> = {}): Acc {
  return { user_id: "u-1", email: "noe@exemple.fr", is_owner: false, status: "active", current_period_end: null, trial_end: null, ...over };
}
function job(over: Partial<Job> = {}): Job {
  return {
    id: "j-1",
    user_id: "u-2",
    email: "ines@exemple.fr",
    kind: "rescore",
    status: "failed",
    attempts: 3,
    created_at: "2026-12-11T03:00:00Z",
    started_at: "2026-12-11T03:10:00Z",
    finished_at: "2026-12-11T04:14:00Z",
    run_after: null,
    stuck: false,
    ...over,
  };
}
/** Le jsonb « calme » avec quelques chiffres changés. */
function withMoney(money: Record<string, unknown>, over: Record<string, unknown> = {}) {
  return readOverview(overview({ money: { ...(overview().money as object), ...money }, ...over }));
}
const flat = (s: string): string => s.replace(/[  ]/g, " ");

describe("toTreat : la file « À traiter »", () => {
  it("rien à traiter : file vide (zéro compte compris)", () => {
    assert.deepEqual(toTreat(readOverview(overview()), { accounts: [acc()], jobs: [] }, CTX), []);
    assert.deepEqual(toTreat(readOverview(null), { accounts: [], jobs: [] }, CTX), []);
  });

  it("un paiement refusé, un travail en échec, un offert qui finit : le rouge d'abord, un geste par ligne", () => {
    const m = withMoney({ payment_failed: 1, gifts_ending_7d: 1 }, { jobs_failed_14d: 1 });
    const items = toTreat(
      m,
      {
        accounts: [
          acc({ user_id: "u-1", email: "noe@exemple.fr", status: "past_due" }),
          acc({ user_id: "u-3", email: "clemence@exemple.fr", status: "trialing", current_period_end: "2026-12-15T10:00:00Z" }),
        ],
        jobs: [job()],
      },
      CTX,
    );
    assert.deepEqual(
      items.map((i) => ({ ...i, detail: flat(i.detail) })),
      [
        {
          key: "pay:u-1",
          tone: "fail",
          topic: "Paiement",
          title: "Paiement refusé : noe@exemple.fr",
          detail: "Prélèvement refusé, Stripe le relance.",
          action: { kind: "link", href: "/admin/comptes/u-1", label: "Ouvrir la fiche" },
        },
        {
          key: "job:j-1",
          tone: "fail",
          topic: "IA",
          title: "En échec : notation des offres (ines@exemple.fr)",
          detail: "3 essais, il y a 5 h.",
          action: { kind: "replay", jobId: "j-1" },
        },
        {
          key: "gift:u-3",
          tone: "warn",
          topic: "Offert",
          title: "Offert qui se termine : clemence@exemple.fr",
          detail: "Les mois offerts s’arrêtent le 15 décembre.",
          action: { kind: "link", href: "/admin/comptes/u-3", label: "Ouvrir la fiche" },
        },
      ],
    );
  });

  it("au plus trois travaux nommés, le reste en une ligne vers l'onglet IA", () => {
    const jobs = ["a", "b", "c", "d", "e"].map((id) => job({ id }));
    const items = toTreat(readOverview(overview({ jobs_failed_14d: 5 })), { accounts: [], jobs }, CTX);
    assert.deepEqual(items.map((i) => i.key), ["job:a", "job:b", "job:c", "jobs:rest"]);
    const rest = items[3];
    assert.equal(rest.title, "2 autres travaux d’IA à reprendre");
    assert.deepEqual(rest.action, { kind: "link", href: "/admin/ia", label: "Voir les travaux" });
  });

  it("un travail bloqué : orange, rejouable", () => {
    const stuck = job({ id: "s", status: "running", stuck: true, finished_at: null, started_at: "2026-12-11T07:14:00Z", attempts: 1 });
    const [item] = toTreat(readOverview(overview({ jobs_stuck: 1 })), { accounts: [], jobs: [stuck] }, CTX);
    assert.equal(item.tone, "warn");
    assert.equal(item.title, "Bloqué : notation des offres (ines@exemple.fr)");
    assert.equal(item.detail, "Lancé il y a 2 h, toujours en cours.");
    assert.deepEqual(item.action, { kind: "replay", jobId: "s" });
  });

  it("la base compte plus que la liste ne nomme : une ligne « autres » vers les Comptes", () => {
    const m = withMoney({ payment_failed: 3, gifts_ending_7d: 1 });
    const items = toTreat(m, { accounts: [acc({ status: "unpaid" })], jobs: [] }, CTX);
    assert.deepEqual(
      items.map((i) => [i.key, i.title, flat(i.detail)]),
      [
        ["pay:u-1", "Paiement refusé : noe@exemple.fr", "Prélèvement refusé, Stripe ne relance plus."],
        ["pay:rest", "2 autres paiements refusés", "Les comptes concernés sont dans l’onglet Comptes."],
        // Offert par une remise de 100 % : la liste des comptes ne le voit pas, la base le compte.
        ["gift:rest", "1 offert finit sous 7 jours", "Les comptes concernés sont dans l’onglet Comptes."],
      ],
    );
  });

  it("ni le propriétaire, ni un essai qui finit dans 8 jours ou qui est déjà fini", () => {
    const items = toTreat(
      readOverview(overview()),
      {
        accounts: [
          acc({ is_owner: true, status: "past_due" }),
          acc({ user_id: "u-8", status: "trialing", current_period_end: "2026-12-19T10:00:00Z" }),
          acc({ user_id: "u-9", status: "trialing", current_period_end: "2026-12-10T10:00:00Z" }),
        ],
        jobs: [],
      },
      CTX,
    );
    assert.deepEqual(items, []);
  });

  it("santé : sentinelle rouge, dépense d'IA, scan en retard, mode sobre", () => {
    const o = overview({
      ai: { spent_month_usd: 42, last_7_days_usd: 7 },
      health: {
        jobs_failed_by_kind: {},
        last_scan: { started_at: "2026-12-09T05:00:00Z" },
        sentinel: { ok: false, failed: ["connexion", "inbox"], finished_at: "2026-12-11T06:14:00Z" },
        quota: { sober_mode: true },
      },
    });
    const items = toTreat(readOverview(o), { accounts: [], jobs: [] }, CTX);
    assert.deepEqual(
      items.map((i) => [i.tone, flat(i.title), flat(i.detail), i.action.kind === "link" ? i.action.href : ""]),
      [
        ["fail", "La sentinelle a vu une panne", "2 étapes en échec, il y a 3 h.", "/admin/sante"],
        // 42 $ ≥ 80 % de 50 $ ; 42 + 1 × 20 = 62 $ en fin de mois. En euros : 37 €, 45 €, 55 €.
        ["warn", "Dépense d’IA : 37 € sur 45 €", "À ce rythme, 55 € en fin de mois.", "/admin/ia"],
        ["warn", "Dernier scan des offres il y a 2 j", "Il passe chaque jour : le service de collecte est à vérifier.", "/admin/sante"],
        ["warn", "Mode sobre allumé", "La base approche de son quota du mois : Kairo lit moins souvent.", "/admin/sante"],
      ],
    );
  });
});

const { morningFigures } = morning;

describe("morningFigures : les quatre chiffres", () => {
  const show = (f: ReturnType<typeof morningFigures>) => f.map((x) => [x.key, flat(x.of ? `${x.value} ${x.of}` : x.value), flat(x.sub), x.tone]);

  it("revenu mensuel, abonnés payants, inscrits sur 30 jours, IA du mois face au plafond", () => {
    assert.deepEqual(show(morningFigures(readOverview(overview()), CTX)), [
      ["revenue", "145,74 €", "+38,08 € sur 30 jours", "none"],
      ["paying", "17", "+4 sur 30 jours", "none"],
      ["signups", "10", "dont 7 ont fini l’accueil", "none"],
      // 18 $ = 16 € ; plafond 50 $ = 45 € ; 18 + 1 × 20 = 38 $ = 34 €.
      ["ai", "16 € sur 45 €", "34 € en fin de mois, à ce rythme", "none"],
    ]);
  });

  it("baisse, stable, plafond dépassé", () => {
    const o = overview({
      morning: { ...(overview().morning as object), since_month_ago: { paying: 0, mrr_cents: -900 } },
      ai: { spent_month_usd: 51, last_7_days_usd: 0 },
    });
    const f = show(morningFigures(readOverview(o), CTX));
    assert.deepEqual(f[0], ["revenue", "145,74 €", "−9,00 € sur 30 jours", "none"]);
    assert.deepEqual(f[1], ["paying", "17", "stable sur 30 jours", "none"]);
    assert.deepEqual(f[3], ["ai", "46 € sur 45 €", "46 € en fin de mois, à ce rythme", "fail"]);
  });

  it("des inscrits dont aucun n'a fini l'accueil : « aucun », pas « dont 0 »", () => {
    const o = overview({ signups: { totals: { signups: 5, onboarded: 0 } } });
    assert.deepEqual(show(morningFigures(readOverview(o), CTX))[2], ["signups", "5", "aucun n’a encore fini l’accueil", "none"]);
  });

  it("base vide ou sans la 245 : des tirets et une phrase, jamais un faux zéro", () => {
    assert.deepEqual(show(morningFigures(readOverview({ accounts: 0, ai_cost_month_usd: 0 }), CTX)), [
      ["revenue", "—", "pas encore calculé par la base", "none"],
      ["paying", "—", "pas encore calculé par la base", "none"],
      ["signups", "—", "pas encore calculé par la base", "none"],
      ["ai", "0 € sur 45 €", "0 € en fin de mois, à ce rythme", "none"],
    ]);
  });

  it("pas de relevé il y a 30 jours, aucun inscrit", () => {
    const o = overview({
      morning: { ...(overview().morning as object), since_month_ago: null },
      signups: { totals: { signups: 0, onboarded: 0 } },
    });
    const f = show(morningFigures(readOverview(o), CTX));
    assert.deepEqual(f[0], ["revenue", "145,74 €", "variation dès 30 jours de relevés", "none"]);
    assert.deepEqual(f[2], ["signups", "0", "aucun sur les 30 derniers jours", "none"]);
  });
});

describe("readOverview : les comptes suspendus", () => {
  it("lit la clé `blocked` de la vue d'ensemble", () => {
    assert.equal(readOverview(overview({ blocked: 2 })).blocked, 2);
  });
  it("clé absente : zéro, jamais une exception", () => {
    assert.equal(readOverview({}).blocked, 0);
  });
});
