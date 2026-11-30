"""Garde-fou du quota Supabase (quota_guard.py, docs/egress.md § Garde-fou) : cycle, projection,
seuils une fois par cycle, mode sobre, relevé de bout en bout sur une API factice. Sans réseau."""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta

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


def test_rythme_regulier_projection_lineaire() -> None:
    start, end = NOV
    now = datetime(2026, 11, 23, 0, 0, tzinfo=UTC)  # 10 jours écoulés, 20 restants
    factor = qg.projection_factor(series("2026-11-13", [1.0] * 10), start, end, now)
    assert factor == pytest.approx(3.0)


def test_une_montee_recente_compte_plus_que_la_moyenne_du_cycle() -> None:
    # Fin novembre : ~100 Mo/jour au début, ~700 Mo/jour les derniers jours.
    start, end = NOV
    now = datetime(2026, 11, 23, 0, 0, tzinfo=UTC)
    daily = series("2026-11-13", [0.1] * 7 + [0.7] * 3)
    realized = sum(daily.values())  # 2,8
    factor = qg.projection_factor(daily, start, end, now)
    assert realized * factor == pytest.approx(2.8 + 0.7 * 20)


def test_avant_deux_jours_de_cycle_le_realise_seul() -> None:
    start, end = NOV
    assert qg.projection_factor({date(2026, 11, 13): 5.0}, start, end, at("2026-11-14", 6)) == 1.0


def test_sans_serie_extrapolation_lineaire_du_realise() -> None:
    start, end = NOV
    now = datetime(2026, 11, 23, 0, 0, tzinfo=UTC)
    assert qg.projection_factor({}, start, end, now) == pytest.approx(3.0)


def test_lectures_quota_de_l_api_niveau_non_projete_mesures_inconnues_ignorees() -> None:
    start, end = NOV
    now = datetime(2026, 11, 23, 0, 0, tzinfo=UTC)
    usages = [
        {"metric": "EGRESS", "usage": 1.0, "pricing_free_units": 5},
        {"metric": "DATABASE_SIZE", "usage": 0.3, "pricing_free_units": 0.5},
        {"metric": "LOG_INGESTION", "usage": 0.5, "pricing_free_units": 0},  # repli : 1 Go
        {"metric": "FUNCTION_INVOCATIONS", "usage": 9e9, "pricing_free_units": 1},
        {"metric": "MONTHLY_ACTIVE_USERS", "usage": 10, "unlimited": True},
    ]
    rows = qg.readings(usages, {}, start, end, now)
    assert [r.metric.key for r in rows] == ["EGRESS", "LOG_INGESTION", "DATABASE_SIZE"]
    egress, logs, db = rows
    assert egress.ratio == pytest.approx(0.2) and egress.projected_ratio == pytest.approx(0.6)
    assert logs.limit == 1 and logs.projected_ratio == pytest.approx(1.5)
    assert db.projected == db.usage


# --- Décision ------------------------------------------------------------------------------------


def test_soixante_une_seule_fois_par_cycle_puis_quatre_vingts() -> None:
    first = qg.decide([reading("EGRESS", 3.1)], {}, "2026-11-13")
    assert [(r.metric.key, t) for r, t in first.alerts] == [("EGRESS", 60)]
    assert not first.sober
    again = qg.decide([reading("EGRESS", 3.4)], first.state, "2026-11-13")
    assert again.alerts == []
    eighty = qg.decide([reading("EGRESS", 3.5, projected=4.1)], again.state, "2026-11-13")
    assert [t for _, t in eighty.alerts] == [80] and eighty.sober
    assert eighty.state["alerted"] == {"EGRESS": [60, 80]}


def test_les_deux_seuils_d_un_coup_si_le_premier_releve_est_deja_haut() -> None:
    d = qg.decide([reading("EGRESS", 1.0, projected=7.0)], {}, "2026-11-13")
    assert [t for _, t in d.alerts] == [60, 80] and d.sober


def test_un_seuil_par_mesure_chaque_mesure_a_le_sien() -> None:
    first = qg.decide([reading("EGRESS", 3.1)], {}, "2026-11-13")
    both = qg.decide(
        [reading("EGRESS", 3.2), reading("LOG_INGESTION", 0.65)], first.state, "2026-11-13"
    )
    assert [(r.metric.key, t) for r, t in both.alerts] == [("LOG_INGESTION", 60)]


def test_nouveau_cycle_tout_repart_et_le_mode_sobre_s_eteint() -> None:
    hot = qg.decide([reading("EGRESS", 4.5)], {}, "2026-11-13")
    assert hot.sober
    calm = qg.decide([reading("EGRESS", 0.2)], hot.state, "2026-12-13", sober_was=True)
    assert not calm.sober and calm.alerts == [] and calm.state["alerted"] == {}
    back = qg.decide([reading("EGRESS", 3.2)], calm.state, "2026-12-13")
    assert [t for _, t in back.alerts] == [60]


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


def test_une_base_pleine_previent_sans_allumer_le_mode_sobre() -> None:
    d = qg.decide([reading("DATABASE_SIZE", 0.45)], {}, "2026-11-13")
    assert [t for _, t in d.alerts] == [60, 80] and not d.sober


def test_sans_etat_le_plus_haut_seuil_franchi_est_redit_chaque_jour() -> None:
    # Sans état (232 absente, base en 402), aucune « veille » fiable : le seuil le plus haut de
    # chaque mesure part chaque matin, jamais rien de raté (relecture du 01/12).
    today = [reading("EGRESS", 4.2), reading("LOG_INGESTION", 0.9), reading("DATABASE_SIZE", 0.1)]
    d = qg.decide(today, None, "2026-11-13")
    assert [(r.metric.key, t) for r, t in d.alerts] == [("EGRESS", 80), ("LOG_INGESTION", 80)]
    assert qg.decide(today, None, "2026-11-13").alerts == d.alerts
    d = qg.decide([reading("DATABASE_SIZE", 0.45)], None, "2026-11-13")
    assert [t for _, t in d.alerts] == [80]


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


def fake_api(egress_gb: float, *, status: int = 200, days: int = 17, last_gb: float | None = None):
    """API factice : `days` jours d'egress réguliers depuis le 13/11, ou un dernier jour de
    `last_gb` Go et le reste réparti sur les jours d'avant."""

    def handler(req: httpx.Request) -> httpx.Response:
        assert req.headers["Authorization"] == "Bearer sbp_test"
        path = req.url.path
        if status != 200:
            return httpx.Response(status)
        if path == "/v1/projects/ealoldcwufvzytyhonpi":
            return httpx.Response(200, json={"organization_slug": "org-slug"})
        if path.endswith("/billing/subscription"):
            return httpx.Response(
                200,
                json={
                    "current_period_start": int(NOV[0].timestamp()),
                    "current_period_end": int(NOV[1].timestamp()),
                },
            )
        if path.endswith("/usage/daily"):
            values = [egress_gb / days] * days
            if last_gb is not None:
                values = [(egress_gb - last_gb) / (days - 1)] * (days - 1) + [last_gb]
            return httpx.Response(
                200,
                json={
                    "usages": [
                        {
                            "date": (NOV[0] + timedelta(days=i)).date().isoformat(),
                            "metric": "EGRESS",
                            "usage_original": v * GB,
                        }
                        for i, v in enumerate(values)
                    ]
                },
            )
        if path.endswith("/usage"):
            return httpx.Response(
                200,
                json={
                    "usages": [
                        {"metric": "EGRESS", "usage": egress_gb, "pricing_free_units": 5},
                        {"metric": "LOG_INGESTION", "usage": 0.1, "pricing_free_units": 1},
                    ]
                },
            )
        return httpx.Response(404)

    http = httpx.Client(
        base_url=qg.API,
        transport=httpx.MockTransport(handler),
        headers={"Authorization": "Bearer sbp_test"},
    )
    return qg.Api("sbp_test", http=http)


@pytest.fixture(autouse=True)
def _env(monkeypatch):
    monkeypatch.setenv("SUPABASE_URL", "https://ealoldcwufvzytyhonpi.supabase.co")
    monkeypatch.delenv("SUPABASE_PROJECT_REF", raising=False)
    monkeypatch.delenv("SUPABASE_ORG_SLUG", raising=False)


def test_releve_complet_une_alerte_un_drapeau_puis_plus_rien() -> None:
    db, sent = FakeDb(), []
    now = at("2026-11-30")
    assert qg.run(fake_api(3.2), db, notify=lambda *m: sent.append(m), now=now) == 0
    assert len(sent) == 1
    subject, text, html = sent[0]
    assert subject == "Quota Supabase : 80 % (egress)"
    assert "Projection fin de cycle" in text and "org-slug/usage" in html
    assert db.row["sober_mode"] is True and db.row["sober_since"]
    assert db.row["quota_guard"]["alerted"] == {"EGRESS": [60, 80]}
    # Le lendemain, même cycle : ni e-mail ni changement du drapeau.
    assert qg.run(fake_api(3.4), db, notify=lambda *m: sent.append(m), now=now + timedelta(1)) == 0
    assert len(sent) == 1 and db.row["sober_mode"] is True


def test_tout_va_bien_aucun_e_mail() -> None:
    db, sent = FakeDb(), []
    assert qg.run(fake_api(0.5), db, notify=lambda *m: sent.append(m), now=at("2026-11-30")) == 0
    assert sent == [] and db.row["sober_mode"] is False
    assert db.row["quota_guard"]["last"]["EGRESS"]["ratio"] == pytest.approx(0.1)


def test_dry_run_n_ecrit_ni_n_envoie_rien() -> None:
    db, sent = FakeDb(), []
    qg.run(fake_api(4.9), db, notify=lambda *m: sent.append(m), now=at("2026-11-30"), dry=True)
    assert sent == [] and db.row["quota_guard"] == {}


def test_base_en_402_le_seuil_depasse_repart_chaque_matin() -> None:
    sent: list = []
    for day in ("2026-11-30", "2026-12-01"):
        qg.run(fake_api(5.55), FakeDb(down=True), notify=lambda *m: sent.append(m), now=at(day))
    # Sans état : redit chaque jour (le plus haut seuil seulement), jamais raté.
    assert [m[0] for m in sent] == ["Quota Supabase : 80 % (egress)"] * 2


def test_e_mail_rate_le_seuil_n_est_pas_note_prevenu() -> None:
    db = FakeDb()
    assert qg.run(fake_api(4.5), db, notify=lambda *m: False, now=at("2026-11-30")) == 1
    assert db.row["quota_guard"] == {}  # rien d'écrit : il repartira au prochain relevé
    sent: list = []
    assert qg.run(fake_api(4.5), db, notify=lambda *m: sent.append(m), now=at("2026-12-01")) == 0
    assert len(sent) == 1


def test_base_en_402_seuil_franchi_aujourd_hui_l_alerte_dit_de_poser_la_variable() -> None:
    sent: list = []
    # 1 Go en 16 jours, puis 2 Go la veille du relevé : la veille, 20 % et 37 % projetés.
    qg.run(
        fake_api(3.0, last_gb=2.0),
        FakeDb(down=True),
        notify=lambda *m: sent.append(m),
        now=at("2026-11-30"),
    )
    assert len(sent) == 1 and sent[0][0] == "Quota Supabase : 80 % (egress)"
    assert "KAIRO_SOBER_MODE=1" in sent[0][1]


def test_jeton_refuse_releve_en_echec_sans_citer_le_jeton() -> None:
    with pytest.raises(qg.GuardError) as err:
        qg.run(fake_api(1, status=401), FakeDb(), notify=lambda *_: None, now=at("2026-11-30"))
    assert "SUPABASE_ACCESS_TOKEN" in str(err.value) and "sbp_test" not in str(err.value)


def test_sans_jeton_le_releve_se_tait_et_sort_vert(monkeypatch, capsys) -> None:
    monkeypatch.delenv("SUPABASE_ACCESS_TOKEN", raising=False)
    assert qg.main([]) == 0
    assert "désactivé" in capsys.readouterr().out
