/**
 * Administration › Argent : courbe 90 jours, chiffres de tête, mouvements sur 30 jours, sources des
 * abonnés. Valeurs attendues écrites à la main (jamais recalculées comme le code).
 */
import { strict as assert } from "node:assert";
import { describe, it } from "node:test";

const money = await import("../admin/money");
const { mrrSeries } = money;

// Vendredi 11 décembre 2026, 09:14 UTC.
const NOW = new Date(Date.UTC(2026, 11, 11, 9, 14));

describe("mrrSeries : le revenu mensuel jour par jour sur 90 jours", () => {
  it("rend 90 jours, du 13 septembre à aujourd'hui, un jour sans relevé reste vide", () => {
    const s = mrrSeries([{ day: "2026-12-09", mrr_cents: 13674 }, { day: "2026-12-10", mrr_cents: 14574 }], 14574, NOW);
    assert.equal(s.length, 90);
    assert.equal(s[0].day, "2026-09-13");
    assert.equal(s[89].day, "2026-12-11");
    assert.equal(s[0].cents, null);
    assert.equal(s[87].cents, 13674);
    assert.equal(s[88].cents, 14574);
  });

  it("aujourd'hui prend le revenu en direct (l'instantané du jour n'est écrit qu'à 08:15)", () => {
    const s = mrrSeries([{ day: "2026-12-11", mrr_cents: 100 }], 15274, NOW);
    assert.equal(s[89].cents, 15274);
  });

  it("un trou au milieu reste un trou (jamais de valeur inventée)", () => {
    const s = mrrSeries(
      [
        { day: "2026-12-01", mrr_cents: 9000 },
        { day: "2026-12-03", mrr_cents: 9900 },
      ],
      null,
      NOW,
    );
    assert.equal(s.find((p) => p.day === "2026-12-01")?.cents, 9000);
    assert.equal(s.find((p) => p.day === "2026-12-02")?.cents, null);
    assert.equal(s.find((p) => p.day === "2026-12-03")?.cents, 9900);
    // Sans revenu en direct, aujourd'hui sans relevé reste vide aussi.
    assert.equal(s[89].cents, null);
  });

  it("ignore une ligne hors fenêtre ou illisible", () => {
    const s = mrrSeries([{ day: "2026-09-12", mrr_cents: 5 }, { day: "n'importe", mrr_cents: 7 }, { day: "2026-10-01", mrr_cents: "8000" }], null, NOW);
    assert.equal(s.filter((p) => p.cents !== null).length, 1);
    assert.equal(s.find((p) => p.day === "2026-10-01")?.cents, 8000);
  });

  it("sans aucune donnée : 90 jours vides", () => {
    const s = mrrSeries([], null, NOW);
    assert.equal(s.length, 90);
    assert.ok(s.every((p) => p.cents === null));
  });
});

/** `admin_overview() -> money` plausible : 17 payants, 145,74 €, 1 départ sur 16 depuis le 1er. */
function moneyJson(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    mrr_cents: 14574,
    paying: 17,
    gifted: 3,
    gifts_ending_7d: 1,
    mrr_at_month_start_cents: 13674,
    payment_failed: 1,
    renewals_30d: 1,
    churn: { ended: 1, at_start: 16, rate: 0.0625 },
    movements: [
      { movement: "churn", accounts: 1, delta_cents: -900 },
      { movement: "new", accounts: 2, delta_cents: 1800 },
    ],
    movement_rows: [],
    revenue_lost_cents: 900,
    mrr_90d: [],
    ...over,
  };
}

const sp = (s: string): string => s.replace(/[  ]/g, " ");
const fig = (figs: ReturnType<typeof money.moneyFigures>, key: string) => {
  const f = figs.find((x) => x.key === key);
  assert.ok(f, key);
  return { ...f, value: sp(f.value), sub: sp(f.sub) };
};

describe("readMoney : la clé `money` de la vue d'ensemble", () => {
  it("lit les nombres, les mouvements du mois et le revenu perdu", () => {
    const m = money.readMoney({ money: moneyJson() });
    assert.ok(m);
    assert.equal(m.mrrCents, 14574);
    assert.equal(m.paying, 17);
    assert.deepEqual(m.churn, { ended: 1, atStart: 16 });
    assert.equal(m.lostCents, 900);
    assert.equal(m.mrrAtStartCents, 13674);
    assert.equal(m.monthMoves.churn, 1);
    assert.equal(m.monthMoves.contraction, 0);
  });

  it("base sans la 245 (pas de clé `money`) : null", () => {
    assert.equal(money.readMoney({ accounts: 3 }), null);
    assert.equal(money.readMoney(null), null);
  });
});

describe("moneyFigures : les cinq chiffres de tête", () => {
  const since = { paying: 4, mrrCents: 3808 };

  it("revenu mensuel et abonnés payants, avec leur variation sur 30 jours", () => {
    const f = money.moneyFigures(money.readMoney({ money: moneyJson() })!, since);
    assert.equal(fig(f, "revenue").value, "145,74 €");
    assert.equal(fig(f, "revenue").sub, "+38,08 € sur 30 jours");
    assert.equal(fig(f, "paying").value, "17");
    assert.equal(fig(f, "paying").sub, "+4 sur 30 jours");
  });

  it("sans relevé d'il y a 30 jours, la variation attend", () => {
    const f = money.moneyFigures(money.readMoney({ money: moneyJson() })!, null);
    assert.equal(fig(f, "revenue").sub, "variation dès 30 jours de relevés");
  });

  it("par abonné : 145,74 € ÷ 17 = 8,57 € ; aucun abonné payant : —", () => {
    assert.equal(fig(money.moneyFigures(money.readMoney({ money: moneyJson() })!, since), "arpu").value, "8,57 €");
    const none = fig(money.moneyFigures(money.readMoney({ money: moneyJson({ mrr_cents: 0, paying: 0 }) })!, since), "arpu");
    assert.equal(none.value, "—");
    assert.equal(none.sub, "aucun abonné payant");
  });

  it("départs du mois : « 1 sur 16 », la part en dessous", () => {
    const d = fig(money.moneyFigures(money.readMoney({ money: moneyJson({ churn: { ended: 1, at_start: 4 } }) })!, since), "churn");
    assert.equal(d.value, "1 sur 4");
    assert.equal(d.sub, "25 % des abonnés du 1er");
  });

  it("départs du mois sans abonné payant le 1er : —", () => {
    const d = fig(money.moneyFigures(money.readMoney({ money: moneyJson({ churn: { ended: 0, at_start: 0 } }) })!, since), "churn");
    assert.equal(d.value, "—");
    assert.equal(d.sub, "aucun abonné payant le 1er");
  });

  it("revenu perdu du mois : le montant, 9,00 €, et sa part du revenu du 1er (136,74 €) = 6,6 %", () => {
    const l = fig(money.moneyFigures(money.readMoney({ money: moneyJson() })!, since), "lost");
    assert.equal(l.value, "9,00 €");
    assert.equal(l.sub, "6,6 % du revenu du 1er · 1 départ, aucune baisse");
    assert.equal(l.tone, "warn");
  });

  it("revenu perdu sans revenu le 1er : le montant, pas de part", () => {
    const l = fig(
      money.moneyFigures(
        money.readMoney({
          money: moneyJson({
            mrr_at_month_start_cents: 0,
            revenue_lost_cents: 450,
            movements: [{ movement: "contraction", accounts: 2, delta_cents: -450 }],
          }),
        })!,
        since,
      ),
      "lost",
    );
    assert.equal(l.value, "4,50 €");
    assert.equal(l.sub, "aucun départ, 2 baisses");
  });

  it("rien de perdu : « aucun », sans couleur", () => {
    const l = fig(money.moneyFigures(money.readMoney({ money: moneyJson({ revenue_lost_cents: 0, movements: [] }) })!, since), "lost");
    assert.equal(l.value, "aucun");
    assert.equal(l.sub, "ni départ ni baisse ce mois-ci");
    assert.equal(l.tone, "none");
  });
});

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const C = "33333333-3333-4333-8333-333333333333";

describe("groupMovements : « Ce qui a changé » sur 30 jours", () => {
  const rows = [
    { account_id: A, email: "lea@exemple.fr", at: "2026-12-10T08:00:00Z", movement: "new", mrr_before: 0, mrr_after: 900 },
    { account_id: B, email: "noe@exemple.fr", at: "2026-12-05T08:00:00Z", movement: "new", mrr_before: 0, mrr_after: 658 },
    { account_id: B, email: "noe@exemple.fr", at: "2026-12-08T08:00:00Z", movement: "churn", mrr_before: 658, mrr_after: 0 },
    { account_id: C, email: null, at: "2026-11-20T08:00:00Z", movement: "contraction", mrr_before: 900, mrr_after: 450 },
    { account_id: C, email: null, at: "2026-11-25T08:00:00Z", movement: "contraction", mrr_before: 450, mrr_after: 225 },
    { account_id: A, email: "lea@exemple.fr", at: "2026-12-01T08:00:00Z", movement: "bizarre", mrr_before: 0, mrr_after: 1 },
  ];
  const detail = money.readMoneyDetail({ movements_30d: rows });
  assert.ok(detail);
  const g = money.groupMovements(detail.movements);

  it("cinq lignes, toujours dans le même ordre, même vides", () => {
    assert.deepEqual(
      g.groups.map((x) => x.label),
      ["Nouveaux", "Réactivations", "Départs", "Hausses", "Baisses"],
    );
    const re = g.groups[1];
    assert.equal(re.accounts, 0);
    assert.equal(re.deltaCents, 0);
    assert.deepEqual(re.items, []);
  });

  it("une ligne compte des comptes distincts et additionne le revenu mensuel", () => {
    const nw = g.groups[0];
    assert.equal(nw.accounts, 2);
    assert.equal(nw.deltaCents, 1558);
    // Le plus récent d'abord.
    assert.deepEqual(nw.items.map((i) => i.email), ["lea@exemple.fr", "noe@exemple.fr"]);
    const down = g.groups[4];
    assert.equal(down.accounts, 1);
    assert.equal(down.deltaCents, -675);
    // Deux baisses du même compte = une ligne, à la date de la dernière.
    assert.equal(down.items.length, 1);
    assert.equal(down.items[0].deltaCents, -675);
    assert.equal(down.items[0].at, "2026-11-25T08:00:00Z");
    assert.equal(down.items[0].email, null);
  });

  it("le total : comptes distincts sur 30 jours et solde net (un mouvement inconnu est ignoré)", () => {
    assert.equal(g.total.accounts, 3);
    assert.equal(g.total.deltaCents, 900 + 658 - 658 - 675);
  });

  it("aucun mouvement : cinq lignes à zéro", () => {
    const empty = money.groupMovements([]);
    assert.equal(empty.groups.length, 5);
    assert.equal(empty.total.accounts, 0);
    assert.equal(empty.total.deltaCents, 0);
  });
});

describe("readMoneyDetail : les listes de la 247", () => {
  it("base sans la 247 : null", () => {
    assert.equal(money.readMoneyDetail(null), null);
    assert.equal(money.readMoneyDetail("x"), null);
  });

  it("listes nommées, triées par échéance, offerts sans date à la fin", () => {
    const d = money.readMoneyDetail({
      renewals: [
        { user_id: A, email: "a@x.fr", current_period_end: "2026-12-28T00:00:00Z", amount_cents: 7900, share_cents: 658 },
        { user_id: B, email: "b@x.fr", current_period_end: "2026-12-14T00:00:00Z", amount_cents: 7900, share_cents: 658 },
      ],
      payment_failed: [{ user_id: C, email: "c@x.fr", status: "past_due", share_cents: 900 }],
      gifts: [
        { user_id: A, email: "a@x.fr", gift_ends_at: null, gift: false, status: "active" },
        { user_id: B, email: "b@x.fr", gift_ends_at: "2026-12-15T00:00:00Z", gift: true, status: "trialing" },
      ],
    });
    assert.ok(d);
    assert.deepEqual(d.renewals.map((r) => r.email), ["b@x.fr", "a@x.fr"]);
    assert.equal(d.renewals[0].amountCents, 7900);
    assert.equal(d.paymentFailed[0].status, "past_due");
    assert.deepEqual(d.gifts.map((x) => x.email), ["b@x.fr", "a@x.fr"]);
    assert.equal(d.gifts[0].how, "gift");
    assert.equal(d.gifts[1].how, "discount");
  });
});

describe("payingSources : d'où viennent les abonnés payants", () => {
  it("groupe par source lisible, la plus fréquente d'abord ; sans source = direct ou inconnue", () => {
    const s = money.payingSources([
      { source: "linkedin", medium: "social", ref: null, shareCents: 900 },
      { source: null, medium: null, ref: null, shareCents: 658 },
      { source: "linkedin", medium: "social", ref: null, shareCents: 900 },
      { source: "x", medium: null, ref: "lea", shareCents: 900 },
    ]);
    assert.deepEqual(
      s.map((r) => [r.label, r.accounts, r.mrrCents]),
      [
        ["linkedin · social", 2, 1800],
        ["lien lea", 1, 900],
        ["Direct ou inconnue", 1, 658],
      ],
    );
  });

  it("aucun abonné : liste vide", () => {
    assert.deepEqual(money.payingSources([]), []);
  });
});

describe("chartTicks : l'axe du revenu, en euros ronds depuis zéro", () => {
  it("145,74 € → 0, 50, 100, 150 €", () => {
    assert.deepEqual(money.chartTicks(14574), [0, 5000, 10000, 15000]);
  });
  it("9 € → 0, 5, 10 €", () => {
    assert.deepEqual(money.chartTicks(900), [0, 500, 1000]);
  });
  it("tout à zéro → 0, 10 €", () => {
    assert.deepEqual(money.chartTicks(0), [0, 1000]);
  });
  it("1 234 € → par 500 €", () => {
    assert.deepEqual(money.chartTicks(123400), [0, 50000, 100000, 150000]);
  });
});

describe("seriesRuns : une ligne par suite de jours relevés", () => {
  const p = (cents: number | null, i: number) => ({ day: `d${i}`, cents });
  it("un trou coupe la ligne ; un point isolé reste un tronçon", () => {
    const pts = [null, 5, 6, null, 7, null, null, 8, 9].map(p);
    assert.deepEqual(money.seriesRuns(pts), [
      [1, 2],
      [4, 4],
      [7, 8],
    ]);
  });
  it("aucun relevé : aucun tronçon", () => {
    assert.deepEqual(money.seriesRuns([null, null].map(p)), []);
  });
});

describe("curveNote : une courbe qui n'a rien à tracer le dit", () => {
  const p = (cents: number | null, i: number) => ({ day: `d${i}`, cents });
  it("deux jours relevés qui se suivent : une courbe, aucune phrase", () => {
    assert.equal(money.curveNote([null, 0, 0].map(p)), null);
  });
  it("aucun relevé : la phrase dit qu'il n'y en a pas, sans chiffre inventé", () => {
    assert.equal(money.curveNote([null, null, null].map(p)), "Aucun relevé sur ces 3 jours.");
  });
  it("aujourd'hui seul, ou des jours isolés : un relevé n'est pas une courbe", () => {
    const line = "Pas encore de courbe. Elle se trace dès deux jours de relevés qui se suivent.";
    assert.equal(money.curveNote([null, null, 900].map(p)), line);
    assert.equal(money.curveNote([5, null, 900].map(p)), line);
  });
});

describe("paymentsByMonth : « Détail des paiements », encaissé et remboursé par mois", () => {
  const at = (y: number, m: number, d: number) => Math.floor(Date.UTC(y, m, d, 12) / 1000);
  it("le mois le plus récent d'abord ; le remboursement compte au mois où il a eu lieu", () => {
    const r = money.paymentsByMonth(
      [
        { at: at(2026, 10, 3), cents: 900 },
        { at: at(2026, 10, 20), cents: 7900 },
        { at: at(2026, 11, 1), cents: 900 },
      ],
      [{ at: at(2026, 11, 2), cents: 900 }],
    );
    assert.deepEqual(
      r.months.map((m) => [m.month, m.paidCents, m.payments, m.refundedCents]),
      [
        ["2026-12", 900, 1, 900],
        ["2026-11", 8800, 2, 0],
      ],
    );
    assert.deepEqual(r.total, { paidCents: 9700, payments: 3, refundedCents: 900 });
  });
  it("aucun paiement : aucun mois, total à zéro", () => {
    assert.deepEqual(money.paymentsByMonth([], []), { months: [], total: { paidCents: 0, payments: 0, refundedCents: 0 } });
  });
});
