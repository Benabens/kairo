"""Garde-fou du quota Supabase (quota_guard.py, docs/egress.md § Garde-fou) : cycle, projection,
seuils une fois par cycle, mode sobre, relevé de bout en bout sur une API factice. Sans réseau."""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from typing import Any

import httpx
import pytest

import quota_guard as qg

NOV = datetime(2026, 11, 13, tzinfo=UTC), datetime(2026, 12, 13, tzinfo=UTC)
GB = 1_000_000_000


def at(day: str, hour: int = 8) -> datetime:
    return datetime.fromisoformat(day).replace(hour=hour, minute=20, tzinfo=UTC)


def reading(key: str, usage: float, projected: float | None = None, limit: float | None = None):
    m = qg.BY_KEY[key]
    return qg.Reading(m, usage, limit or m.free, usage if projected is None else projected)


# --- Cycle ---------------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("now", "start", "end"),
    [
        ("2026-11-30", "2026-11-13", "2026-12-13"),
        ("2026-12-12", "2026-11-13", "2026-12-13"),
        ("2026-12-13", "2026-12-13", "2027-01-13"),
        ("2027-01-05", "2026-12-13", "2027-01-13"),
    ],
)
def test_le_cycle_court_du_13_au_13(now, start, end) -> None:
    got = qg.cycle_bounds(datetime.fromisoformat(now).replace(tzinfo=UTC))
    assert [d.date().isoformat() for d in got] == [start, end]


def test_le_cycle_commence_a_minuit_utc_le_13() -> None:
    assert qg.cycle_bounds(datetime(2026, 12, 13, 0, 0, tzinfo=UTC))[0].day == 13
    assert qg.cycle_bounds(datetime(2026, 12, 12, 23, 59, tzinfo=UTC))[0].month == 11


# --- Projection ----------------------------------------------------------------------------------


def series(first: str, values: list[float]) -> dict[date, float]:
    d0 = date.fromisoformat(first)
    return {d0 + timedelta(days=i): v for i, v in enumerate(values)}


def full(values: dict[date, float]) -> dict[date, float]:
    return dict.fromkeys(values, 1.0)


def test_rythme_regulier_projection_lineaire() -> None:
    start, end = NOV
    now = datetime(2026, 11, 23, 0, 0, tzinfo=UTC)  # 10 jours écoulés, 20 restants
    daily = series("2026-11-13", [1.0] * 10)
    usage, rate = qg.extrapolate(daily, full(daily), start, now)
    assert usage == pytest.approx(10.0) and rate == pytest.approx(1.0)


def test_une_montee_recente_compte_plus_que_la_moyenne_du_cycle() -> None:
    # Fin novembre : ~100 Mo/jour au début, ~700 Mo/jour les derniers jours.
    start, end = NOV
    now = datetime(2026, 11, 23, 0, 0, tzinfo=UTC)
    daily = series("2026-11-13", [0.1] * 7 + [0.7] * 3)
    usage, rate = qg.extrapolate(daily, full(daily), start, now)
    assert usage == pytest.approx(2.8) and rate == pytest.approx(0.7)


def test_ce_qui_n_a_pas_ete_lu_est_extrapole_au_rythme_lu() -> None:
    # Base en 402, rétention d'un jour : seul le dernier jour (lu à moitié) est connu.
    start, _ = NOV
    now = datetime(2026, 11, 23, 0, 0, tzinfo=UTC)
    usage, rate = qg.extrapolate({date(2026, 11, 22): 0.05}, {date(2026, 11, 22): 0.5}, start, now)
    assert rate == pytest.approx(0.1) and usage == pytest.approx(0.1 * 10)
    # Rien de lu : rien d'inventé.
    assert qg.extrapolate({}, {}, start, now) == (0.0, 0.0)


def counts(requests=0, sized=0, body=0, refused=0, raw=0, span=1.0) -> qg.DayCounts:
    return qg.DayCounts(requests, sized, body, refused, raw, span)


def test_estimation_projection_et_pooler_de_chaque_jour_ecoule() -> None:
    start, end = NOV
    now = datetime(2026, 11, 23, 0, 0, tzinfo=UTC)  # 10 jours écoulés, 20 restants
    per_day = round(0.1 * GB / qg.UNSIZED_RESPONSE_BYTES)  # 0,1 Go/j de réponses sans taille
    days = {d: counts(per_day, raw=1_000_000) for d in series("2026-11-13", [0] * 10)}
    got = qg.estimate(days, start, end, now, env={"KAIRO_POOLER_EGRESS_MB_DAY": "50"})
    egress, projected = got["EGRESS"]
    assert egress == pytest.approx(10 * (0.1 + 0.05), rel=1e-3)
    assert projected == pytest.approx(30 * (0.1 + 0.05), rel=1e-3)
    assert got["LOG_INGESTION"][0] == pytest.approx(10 * 0.46e-3)
    # Avant 2 jours de cycle, la projection n'est qu'un bruit : réalisé seul.
    early = qg.estimate({date(2026, 11, 13): counts(per_day)}, start, end, at("2026-11-14", 6))
    assert early["EGRESS"][1] == early["EGRESS"][0]


def test_estimation_d_un_jour_calibree_sur_novembre() -> None:
    # Le 28/11 (journaux réels) : 49 495 requêtes, 45 965 à taille connue (147 365 octets de
    # corps), 3 530 sans taille ; 140,6 Mo de texte brut de journaux ; sauvegarde complète.
    day = counts(49_495, 45_965, 147_365, 0, 140_600_000)
    assert qg.edge_bytes(day) == 45_965 * 500 + 147_365 + 3_530 * 24_000
    assert qg.pooler_bytes(date(2026, 11, 28), env={}) == 160_000_000
    assert qg.log_bytes(day) == pytest.approx(0.46 * 140_600_000)
    # Base en 402 : une réponse refusée pèse comme une petite réponse, jamais comme une grosse.
    assert qg.edge_bytes(counts(23_700, 0, 0, 23_697)) == 23_697 * 500 + 3 * 24_000


def test_le_pooler_mesure_par_la_sauvegarde_sinon_date_et_la_variable_le_remplace() -> None:
    assert qg.pooler_bytes(date(2026, 11, 30), env={}) == 160_000_000  # complète chaque nuit
    assert qg.pooler_bytes(date(2026, 12, 1), env={}) == 17_000_000  # légère (PR #215)
    measured = {"2026-12-01": 21_400_000}
    assert qg.pooler_bytes(date(2026, 12, 1), env={}, measured=measured) == 21_400_000
    assert qg.pooler_bytes(date(2026, 12, 2), env={}, measured=measured) == 17_000_000
    env = {"KAIRO_POOLER_EGRESS_MB_DAY": "40"}
    assert qg.pooler_bytes(date(2026, 11, 30), env=env, measured=measured) == 40_000_000
    assert qg.pooler_bytes(date(2026, 12, 1), env=env, measured=measured) == 21_400_000


def test_la_calibration_retombe_sur_le_tableau_de_bord_de_novembre() -> None:
    # Totaux réels du 13 au 29/11 : le modèle doit redonner ≈ 5,55 Go et ≈ 2,17 Go.
    total = counts(1_673_535, 1_586_882, 4_847_636, 0, 4_719_023_840)
    egress = qg.edge_bytes(total) + 17 * 160_000_000
    assert egress / GB == pytest.approx(5.55, abs=0.05)
    assert qg.log_bytes(total) / GB == pytest.approx(2.17, abs=0.03)


def test_lectures_estime_projete_et_quotas() -> None:
    rows = qg.readings({"EGRESS": (1.0, 3.0)}, {"EGRESS": 5, "LOG_INGESTION": 1})
    assert [r.metric.key for r in rows] == ["EGRESS", "LOG_INGESTION"]
    egress, logs = rows
    assert egress.ratio == pytest.approx(0.2) and egress.projected_ratio == pytest.approx(0.6)
    assert logs.usage == 0 and logs.limit == 1


def test_fenetres_coupees_a_minuit_et_parts_lues_cumulees() -> None:
    got = qg.windows(at("2026-11-29", 8), at("2026-11-30", 8))
    assert [(a.isoformat(), b.isoformat()) for a, b in got] == [
        ("2026-11-29T08:20:00+00:00", "2026-11-30T00:00:00+00:00"),
        ("2026-11-30T00:00:00+00:00", "2026-11-30T08:20:00+00:00"),
    ]
    assert counts(1, span=0.75).then(counts(2, span=0.5)) == counts(3, span=1.0)
    # L'état d'avant le 05/12 (5 nombres) vaut un jour entier lu.
    assert qg.DayCounts.load([1, 2, 3, 4, 5]) == counts(1, 2, 3, 4, 5)
    assert qg.DayCounts.load(counts(1, span=0.5).store()) == counts(1, span=0.5)


def test_quotas_du_plan_gratuit_variables_sinon_echec() -> None:
    assert qg.quota_limits("free", env={}) == {"EGRESS": 5.0, "LOG_INGESTION": 1.0}
    env = {"KAIRO_QUOTA_EGRESS_GB": "250", "KAIRO_QUOTA_LOGS_GB": "2"}
    assert qg.quota_limits("pro", env=env) == {"EGRESS": 250.0, "LOG_INGESTION": 2.0}
    with pytest.raises(qg.GuardError, match="KAIRO_QUOTA_EGRESS_GB"):
        qg.quota_limits("pro", env={})


# --- Décision ------------------------------------------------------------------------------------


def test_cinquante_une_seule_fois_par_cycle_puis_quatre_vingts() -> None:
    first = qg.decide([reading("EGRESS", 2.6)], {}, "2026-11-13")
    assert [(r.metric.key, t) for r, t in first.alerts] == [("EGRESS", 50)]
    assert not first.sober
    again = qg.decide([reading("EGRESS", 3.4)], first.state, "2026-11-13")
    assert again.alerts == []
    eighty = qg.decide([reading("EGRESS", 3.5, projected=4.1)], again.state, "2026-11-13")
    assert [t for _, t in eighty.alerts] == [80] and eighty.sober
    assert eighty.state["alerted"] == {"EGRESS": [50, 80]}


def test_les_deux_seuils_d_un_coup_si_le_premier_releve_est_deja_haut() -> None:
    d = qg.decide([reading("EGRESS", 1.0, projected=7.0)], {}, "2026-11-13")
    assert [t for _, t in d.alerts] == [50, 80] and d.sober


def test_un_seuil_par_mesure_chaque_mesure_a_le_sien() -> None:
    first = qg.decide([reading("EGRESS", 3.1)], {}, "2026-11-13")
    both = qg.decide(
        [reading("EGRESS", 3.2), reading("LOG_INGESTION", 0.55)], first.state, "2026-11-13"
    )
    assert [(r.metric.key, t) for r, t in both.alerts] == [("LOG_INGESTION", 50)]


def test_nouveau_cycle_tout_repart_et_le_mode_sobre_s_eteint() -> None:
    hot = qg.decide([reading("EGRESS", 4.5)], {}, "2026-11-13")
    assert hot.sober
    calm = qg.decide([reading("EGRESS", 0.2)], hot.state, "2026-12-13", sober_was=True)
    assert not calm.sober and calm.alerts == [] and calm.state["alerted"] == {}
    back = qg.decide([reading("EGRESS", 3.2)], calm.state, "2026-12-13")
    assert [t for _, t in back.alerts] == [50]


def test_le_mode_sobre_ne_clignote_pas_dans_un_cycle() -> None:
    hot = qg.decide([reading("EGRESS", 2.0, projected=4.5)], {}, "2026-11-13")
    # La projection redescend (le mode sobre agit) : il reste allumé jusqu'au cycle suivant.
    cooler = qg.decide(
        [reading("EGRESS", 2.1, projected=3.0)], hot.state, "2026-11-13", sober_was=True
    )
    assert cooler.sober
    # Éteint à la main en base (Ben) : le relevé ne le rallume que si le seuil est encore passé.
    manual = qg.decide(
        [reading("EGRESS", 2.1, projected=3.0)], hot.state, "2026-11-13", sober_was=False
    )
    assert not manual.sober


def test_sans_etat_le_plus_haut_seuil_franchi_est_redit_chaque_jour() -> None:
    # Sans état (232 absente, base en 402), aucune « veille » fiable : le seuil le plus haut de
    # chaque mesure part chaque matin, jamais rien de raté (relecture du 01/12).
    today = [reading("EGRESS", 4.2), reading("LOG_INGESTION", 0.55)]
    d = qg.decide(today, None, "2026-11-13")
    assert [(r.metric.key, t) for r, t in d.alerts] == [("EGRESS", 80), ("LOG_INGESTION", 50)]
    assert qg.decide(today, None, "2026-11-13").alerts == d.alerts


# --- Relevé de bout en bout (API et base factices) ---------------------------------------------


class FakeTable:
    def __init__(self, db: FakeDb) -> None:
        self.db, self.patch = db, None

    def select(self, *_):
        return self

    def limit(self, _):
        return self

    def update(self, patch):
        self.patch = patch
        return self

    def eq(self, col, value):
        assert (col, value) == ("id", True)  # pg-safeupdate : jamais d'UPDATE sans WHERE
        return self

    def execute(self):
        if self.db.down:
            raise RuntimeError("402")
        if self.patch is not None:
            self.db.row.update(self.patch)
        return type("R", (), {"data": [dict(self.db.row)]})()


class FakeDb:
    def __init__(self, down: bool = False) -> None:
        self.down = down
        self.row = {"quota_guard": {}, "sober_mode": False, "sober_since": None}

    def table(self, name):
        assert name == "kairo_config"
        return FakeTable(self)


class FakeLogs:
    """API de gestion factice : une organisation, un projet, et des journaux de `egress_gb` Go
    estimés par jour (réponses sans taille seulement : 24 000 octets chacune, pooler à 0)."""

    def __init__(
        self, egress_gb: float, *, status: int = 200, plan: str = "free", logs: Any = None
    ) -> None:
        self.egress_gb, self.status, self.plan, self.logs = egress_gb, status, plan, logs
        self.queries: list[tuple[str, str]] = []
        self.sleeps: list[float] = []

    def handler(self, req: httpx.Request) -> httpx.Response:
        assert req.headers["Authorization"] == "Bearer sbp_test"
        path = req.url.path
        if self.status != 200:
            return httpx.Response(self.status)
        if path == "/v1/projects/ealoldcwufvzytyhonpi":
            return httpx.Response(200, json={"organization_slug": "org-slug"})
        if path == "/v1/organizations/org-slug":
            return httpx.Response(200, json={"id": "org-slug", "plan": self.plan})
        if path == "/v1/organizations/org-slug/projects":
            return httpx.Response(200, json={"projects": [{"ref": "ealoldcwufvzytyhonpi"}]})
        if path == "/v1/projects/ealoldcwufvzytyhonpi/analytics/endpoints/logs":
            q = req.url.params
            assert "from logs" in q["sql"]
            self.queries.append((q["iso_timestamp_start"], q["iso_timestamp_end"]))
            if self.logs is not None:
                return self.logs
            s = datetime.fromisoformat(q["iso_timestamp_start"].replace("Z", "+00:00"))
            e = datetime.fromisoformat(q["iso_timestamp_end"].replace("Z", "+00:00"))
            assert timedelta(0) < e - s <= timedelta(days=1)  # 24 h au plus par requête
            span = (e - s).total_seconds() / 86_400
            n = round(self.egress_gb * GB / qg.UNSIZED_RESPONSE_BYTES * span)
            zero = {"sized": 0, "body": 0, "refused": 0}
            rows = [  # une ligne par (route, rôle, client), comme la requête groupée
                {
                    "route": "rest:llm_job",
                    "role": "service_role",
                    "client": "kairo-llm-worker",
                    "requests": n - n // 4,
                    "raw": 600,
                    **zero,
                },
                {
                    "route": "rpc:inbox_view",
                    "role": "authenticated",
                    "client": "supabase-ssr",
                    "requests": n // 4,
                    "raw": 300,
                    **zero,
                },
                {
                    "route": "postgres_logs",
                    "role": "",
                    "client": "",
                    "requests": 0,
                    "raw": 100,
                    **zero,
                },
            ]
            return httpx.Response(200, json={"result": rows})
        return httpx.Response(404)

    def api(self) -> qg.Api:
        http = httpx.Client(
            base_url=qg.API,
            transport=httpx.MockTransport(self.handler),
            headers={"Authorization": "Bearer sbp_test"},
        )
        return qg.Api("sbp_test", http=http, sleep=self.sleeps.append)


def fake_api(egress_gb: float, **kw) -> qg.Api:
    return FakeLogs(egress_gb, **kw).api()


@pytest.fixture(autouse=True)
def _env(monkeypatch):
    monkeypatch.setenv("SUPABASE_URL", "https://ealoldcwufvzytyhonpi.supabase.co")
    monkeypatch.setenv("KAIRO_POOLER_EGRESS_MB_DAY", "0")
    for name in ("SUPABASE_PROJECT_REF", "SUPABASE_ORG_SLUG", *qg.LIMIT_ENV.values()):
        monkeypatch.delenv(name, raising=False)


def test_releve_complet_une_alerte_un_drapeau_puis_seulement_ce_qui_n_a_pas_ete_lu() -> None:
    db, sent = FakeDb(), []
    logs = FakeLogs(0.18)  # 0,18 Go/j : 3,1 Go au 30/11 (62 %), 5,4 Go projetés (108 %)
    now = at("2026-11-30")
    assert qg.run(logs.api(), db, notify=lambda *m: sent.append(m), now=now) == 0
    # Un jour de journaux au plus (rétention, 24 h par requête), coupé à minuit ; le reste du
    # cycle est extrapolé au rythme lu, jamais relu.
    assert logs.queries == [
        ("2026-11-29T08:25:00Z", "2026-11-30T00:00:00Z"),
        ("2026-11-30T00:00:00Z", "2026-11-30T08:15:00Z"),
    ]
    assert len(sent) == 1
    subject, text, html = sent[0]
    assert subject == "Quota Supabase (estimé) : 80 % (egress)"
    assert "ESTIMÉS" in text and "Projection fin de cycle" in text and "org-slug/usage" in html
    assert "rest:llm_job · service_role · kairo-llm-worker" in text  # la source la plus lourde
    assert db.row["sober_mode"] is True and db.row["sober_since"]
    state = db.row["quota_guard"]
    assert state["alerted"] == {"EGRESS": [50, 80]}
    assert sorted(state["days"]) == ["2026-11-29", "2026-11-30"]
    assert state["read_until"] == "2026-11-30T08:15:00+00:00"
    # Le lendemain, même cycle : seulement ce qui n'a pas été lu, ni e-mail ni changement.
    logs = FakeLogs(0.18)
    assert qg.run(logs.api(), db, notify=lambda *m: sent.append(m), now=now + timedelta(1)) == 0
    # (les 10 minutes de marge sous la rétention d'un jour sont extrapolées, pas relues)
    assert logs.queries == [
        ("2026-11-30T08:25:00Z", "2026-12-01T00:00:00Z"),
        ("2026-12-01T00:00:00Z", "2026-12-01T08:15:00Z"),
    ]
    assert len(sent) == 1 and db.row["sober_mode"] is True
    days = db.row["quota_guard"]["days"]
    assert days["2026-11-30"][-1] == 86_400 - 600  # lu en deux fois, chaque minute une seule fois


def test_deux_releves_le_meme_jour_ne_relisent_rien() -> None:
    db = FakeDb()
    qg.run(fake_api(0.01), db, notify=lambda *_: None, now=at("2026-11-30"))
    first = db.row["quota_guard"]["last"]["EGRESS"]["ratio"]
    logs = FakeLogs(0.01)
    qg.run(logs.api(), db, notify=lambda *_: None, now=at("2026-11-30") + timedelta(hours=2))
    assert logs.queries == [("2026-11-30T08:15:00Z", "2026-11-30T10:15:00Z")]
    # Pas de double compte : le rythme reste le même, l'estimé avance de deux heures.
    assert db.row["quota_guard"]["last"]["EGRESS"]["ratio"] == pytest.approx(
        first + 0.01 * 2 / 24 / 5, abs=1e-4
    )


def test_releves_manques_le_trou_est_extrapole_sans_relire() -> None:
    db = FakeDb()
    qg.run(fake_api(0.01), db, notify=lambda *_: None, now=at("2026-11-25"))
    logs = FakeLogs(0.01)
    qg.run(logs.api(), db, notify=lambda *_: None, now=at("2026-11-30"))
    assert logs.queries[0][0] == "2026-11-29T08:25:00Z"  # le 25 → 29 n'est plus lisible
    elapsed = 17 + (8 * 60 + 20) / 1440
    assert db.row["quota_guard"]["last"]["EGRESS"]["ratio"] == pytest.approx(
        0.01 * elapsed / 5, abs=1e-3
    )


def test_les_sources_se_cumulent_sur_le_cycle_et_le_rapport_ne_lit_que_l_etat(capsys) -> None:
    db = FakeDb()
    qg.run(fake_api(0.01), db, notify=lambda *_: None, now=at("2026-11-29"))
    qg.run(fake_api(0.01), db, notify=lambda *_: None, now=at("2026-11-30"))
    routes = db.row["quota_guard"]["routes"]
    assert set(routes) == {
        "rest:llm_job · service_role · kairo-llm-worker",
        "rpc:inbox_view · authenticated · supabase-ssr",
        "postgres_logs · - · -",
    }
    assert routes["postgres_logs · - · -"][4] == 100 * 4  # 2 morceaux de fenêtre × 2 relevés
    capsys.readouterr()
    assert qg.report(db, now=at("2026-11-30")) == 0
    out = capsys.readouterr().out
    assert "rest:llm_job · service_role · kairo-llm-worker" in out and "lu " in out


def test_au_dela_de_quarante_sources_le_reste_est_cumule() -> None:
    routes = {f"rest:t{i} · anon · x": [i + 1, 0, 0, 0, 0] for i in range(50)}
    top = qg.top_routes(routes)
    assert len(top) == qg.TOP_ROUTES + 1 and top["autres"][0] == sum(range(1, 11))
    assert "rest:t49 · anon · x" in top and "rest:t0 · anon · x" not in top


def test_nouveau_cycle_les_jours_en_memoire_ne_servent_plus() -> None:
    db = FakeDb()
    qg.run(fake_api(0.01), db, notify=lambda *_: None, now=at("2026-12-12"))
    db.row["quota_guard"]["pooler"] = {"2026-12-12": 1, "2026-12-13": 21_000_000}
    logs = FakeLogs(0.01)
    qg.run(logs.api(), db, notify=lambda *_: None, now=at("2026-12-14"))
    assert logs.queries == [
        ("2026-12-13T08:25:00Z", "2026-12-14T00:00:00Z"),
        ("2026-12-14T00:00:00Z", "2026-12-14T08:15:00Z"),
    ]
    state = db.row["quota_guard"]
    assert sorted(state["days"]) == ["2026-12-13", "2026-12-14"]
    # La nuit du 12 (cycle d'avant) ne compte plus ; celle du 13, notée avant le relevé qui
    # change de cycle, est gardée.
    assert state["pooler"] == {"2026-12-13": 21_000_000}


def test_le_pooler_ecrit_par_la_sauvegarde_est_garde_et_compte() -> None:
    db = FakeDb()
    qg.run(fake_api(0.0), db, notify=lambda *_: None, now=at("2026-11-30"))
    before = db.row["quota_guard"]["last"]["EGRESS"]["ratio"]
    db.row["quota_guard"]["pooler"] = {"2026-11-30": 500_000_000}  # nightly.sh, la nuit du 30
    qg.run(fake_api(0.0), db, notify=lambda *_: None, now=at("2026-11-30") + timedelta(hours=1))
    state = db.row["quota_guard"]
    assert state["pooler"] == {"2026-11-30": 500_000_000}
    assert state["last"]["EGRESS"]["ratio"] > before


def test_tout_va_bien_aucun_e_mail() -> None:
    db, sent = FakeDb(), []
    assert qg.run(fake_api(0.01), db, notify=lambda *m: sent.append(m), now=at("2026-11-30")) == 0
    assert sent == [] and db.row["sober_mode"] is False
    elapsed = 17 + (8 * 60 + 20) / 1440
    assert db.row["quota_guard"]["last"]["EGRESS"]["ratio"] == pytest.approx(
        0.01 * elapsed / 5, abs=1e-3
    )


def test_dry_run_n_ecrit_ni_n_envoie_rien() -> None:
    db, sent = FakeDb(), []
    qg.run(fake_api(0.3), db, notify=lambda *m: sent.append(m), now=at("2026-11-30"), dry=True)
    assert sent == [] and db.row["quota_guard"] == {}


def test_base_en_402_les_dernieres_24_h_lues_et_le_seuil_redit_chaque_matin() -> None:
    sent: list = []
    for day in ("2026-11-30", "2026-12-01"):
        logs = FakeLogs(0.33)
        qg.run(logs.api(), FakeDb(down=True), notify=lambda *m: sent.append(m), now=at(day))
        assert len(logs.queries) == 2  # avant le 05/12 : tout le cycle, 18 puis 19 requêtes
    # Sans état : redit chaque jour (le plus haut seuil seulement), jamais raté.
    assert [m[0] for m in sent] == ["Quota Supabase (estimé) : 80 % (egress)"] * 2
    assert "KAIRO_SOBER_MODE=1" in sent[0][1]


def test_e_mail_rate_le_seuil_n_est_pas_note_prevenu() -> None:
    db = FakeDb()
    assert qg.run(fake_api(0.3), db, notify=lambda *m: False, now=at("2026-11-30")) == 1
    assert db.row["quota_guard"] == {}  # rien d'écrit : il repartira au prochain relevé
    sent: list = []
    assert qg.run(fake_api(0.3), db, notify=lambda *m: sent.append(m), now=at("2026-12-01")) == 0
    assert len(sent) == 1


def test_jeton_refuse_releve_en_echec_sans_citer_le_jeton() -> None:
    with pytest.raises(qg.GuardError) as err:
        qg.run(fake_api(1, status=401), FakeDb(), notify=lambda *_: None, now=at("2026-11-30"))
    assert "SUPABASE_ACCESS_TOKEN" in str(err.value) and "sbp_test" not in str(err.value)


def test_journaux_illisibles_releve_en_echec_jamais_devine() -> None:
    bad = httpx.Response(200, json={"error": 'Table "edge_logs" does not exist.'})
    with pytest.raises(qg.GuardError, match="illisibles"):
        qg.run(fake_api(1, logs=bad), FakeDb(), notify=lambda *_: None, now=at("2026-11-30"))


def test_autre_plan_sans_quota_pose_releve_en_echec() -> None:
    with pytest.raises(qg.GuardError, match="KAIRO_QUOTA_EGRESS_GB"):
        qg.run(fake_api(1, plan="pro"), FakeDb(), notify=lambda *_: None, now=at("2026-11-30"))


def test_limite_de_debit_attendre_la_fenetre_annoncee() -> None:
    replies = iter(
        [
            httpx.Response(429, headers={"x-ratelimit-reset": "12"}),
            httpx.Response(
                200,
                json={"ok": 1},
                headers={"x-ratelimit-remaining": "0", "x-ratelimit-reset": "30"},
            ),
        ]
    )
    sleeps: list[float] = []
    http = httpx.Client(base_url=qg.API, transport=httpx.MockTransport(lambda _: next(replies)))
    assert qg.Api("sbp_test", http=http, sleep=sleeps.append).get("/x") == {"ok": 1}
    assert sleeps == [13.0, 31.0]


def test_sans_jeton_le_releve_se_tait_et_sort_vert(monkeypatch, capsys) -> None:
    monkeypatch.delenv("SUPABASE_ACCESS_TOKEN", raising=False)
    assert qg.main([]) == 0
    assert "désactivé" in capsys.readouterr().out
