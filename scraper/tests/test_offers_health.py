"""Passe de nuit des offres mortes (`offers_health.py`) — règles pures, puis la passe sur un
faux catalogue (tests/fakes.py) et des réponses enregistrées (aucun réseau).

Deux règles :
- board (sources directes) : une annonce ABSENTE de la liste entière de son board au scan
  est expirée ; liste partielle (connecteur) ou vide d'un coup : vérifiée une par une ;
  une annonce expirée pour absence qui revient dans la liste est rouverte ;
- tête (offres en tête de l'Inbox de chaque compte et file « À envoyer ») : chaque annonce
  est interrogée (`liveness.check_offer`) ; une reprise LinkedIn / Indeed n'est jamais lue :
  sa copie directe, sinon son âge, en décident.
"""

from __future__ import annotations

from datetime import date

from offers_health import aggregator_verdict, board_plan, run_boards, run_head
from sources.ats import Listing
from tests.boards_fixtures import replay
from tests.fakes import FakeDb
from tests.test_liveness import LINEAR, PINELY, fixture, route

SCAN = date(2026, 10, 17)


def offer(oid: str, url: str, *, expired: str | None = None) -> dict:
    return {
        "id": oid,
        "url": url,
        "expired_at": "2026-10-10T06:00:00+00:00" if expired else None,
        "expired_reason": expired,
    }


GH = "https://job-boards.greenhouse.io/flowtraders/jobs/"


def test_absente_d_une_liste_complete_elle_est_expiree():
    listing = Listing(True, (GH + "1", GH + "2"))
    plan = board_plan(
        "ats:greenhouse:flowtraders",
        listing,
        [offer("a", GH + "1"), offer("b", GH + "8260920")],
        scanned=SCAN,
    )
    assert [item["id"] for item in plan.expire] == ["b"]
    assert plan.expire[0]["reason"] == "absent_from_board"
    assert "17/10" in plan.expire[0]["evidence"]
    assert plan.verify == [] and plan.reopen == []


def test_la_meme_annonce_sous_une_autre_adresse_n_est_pas_absente():
    """Greenhouse a changé d'hôte (boards → job-boards) : l'identifiant d'annonce fait foi."""
    listing = Listing(True, (GH + "4975740101",))
    old = offer("a", "https://boards.greenhouse.io/flowtraders/jobs/4975740101")
    assert board_plan("ats:greenhouse:flowtraders", listing, [old], scanned=SCAN).expire == []


def test_une_liste_partielle_ou_videe_d_un_coup_se_verifie_une_par_une():
    rows = [offer(x, GH + x) for x in ("1", "2", "3")]
    partial = board_plan("ats:workday:x/Site", Listing(False, (GH + "1",)), rows, scanned=SCAN)
    assert (partial.expire, [r["id"] for r in partial.verify]) == ([], ["2", "3"])
    emptied = board_plan("ats:greenhouse:flowtraders", Listing(True, ()), rows, scanned=SCAN)
    assert (emptied.expire, len(emptied.verify)) == ([], 3)
    # Une liste vide pour un board qui n'avait presque rien : elle dit vrai.
    small = board_plan("ats:greenhouse:flowtraders", Listing(True, ()), rows[:2], scanned=SCAN)
    assert len(small.expire) == 2


def test_revenue_dans_la_liste_elle_est_rouverte():
    listing = Listing(True, (GH + "1", GH + "2"))
    rows = [
        offer("a", GH + "1", expired="absent_from_board"),
        # Retirée pour une autre raison : la liste ne la rouvre pas.
        offer("b", GH + "2", expired="api_gone"),
    ]
    plan = board_plan("ats:greenhouse:flowtraders", listing, rows, scanned=SCAN)
    assert plan.reopen == ["a"]
    assert plan.expire == [] and plan.verify == []


def head_row(**cols) -> dict:
    return {
        "id": "x",
        "url": "https://www.linkedin.com/jobs/view/1",
        "source": "linkedin",
        "posted_at": None,
        "scraped_at": "2026-07-23T06:10:00+00:00",
        "duplicate_of": None,
        **cols,
    }


def test_une_reprise_d_agregateur_suit_sa_copie_directe():
    row = head_row()
    gone = {"id": "d", "source": "ats:greenhouse:imc", "expired_at": "2026-10-16T06:00:00+00:00"}
    open_ = {"id": "d", "source": "ats:greenhouse:imc", "expired_at": None}
    assert aggregator_verdict(row, [gone], today=SCAN).reason == "copy_of_expired"
    assert aggregator_verdict(row, [open_], today=SCAN).state == "open"


def test_sans_copie_directe_l_age_decide():
    """QRT « 2026 - Internship, Quantitative Developer », reprise LinkedIn publiée le 10/07,
    vue pour la première fois le 23/07 : sa date la plus récente a 86 jours au 17/10 —
    présumée retirée."""
    old = head_row(posted_at="2026-07-10")
    verdict = aggregator_verdict(old, [], today=SCAN)
    assert (verdict.state, verdict.reason) == ("expired", "aggregator_age")
    assert "86 jours" in verdict.evidence and "LinkedIn" in verdict.evidence
    recent = head_row(posted_at="2026-09-20", source="indeed",
                      url="https://www.indeed.com/viewjob?jk=1")
    assert aggregator_verdict(recent, [], today=SCAN).state == "open"
    # Republiée : la date de l'annonce (plus récente que la première vue) fait foi.
    reposted = head_row(posted_at="2026-10-06", scraped_at="2026-07-23T06:10:00+00:00")
    assert aggregator_verdict(reposted, [], today=SCAN).state == "open"


# --------------------------------------------------------------------------- #
# Les passes, sur un faux catalogue et des réponses enregistrées
# --------------------------------------------------------------------------- #


def recording_db(store: dict | None = None, head: list[dict] | None = None) -> FakeDb:
    db = FakeDb(store or {})
    db.calls = {"expire": [], "checked": [], "reopen": []}

    def expire(params):
        db.calls["expire"].extend(params["p_items"])
        return len(params["p_items"])

    def keep(name):
        def handler(params):
            db.calls[name].extend(params["p_ids"])
            return len(params["p_ids"])
        return handler

    db.rpcs = {
        "kairo_offer_health_head": lambda _p: head or [],
        "kairo_offer_expire": expire,
        "kairo_offer_checked": keep("checked"),
        "kairo_offer_reopen": keep("reopen"),
    }
    return db


def test_la_passe_de_tete_ferme_pinely_et_la_vieille_reprise_qrt_sans_lire_linkedin():
    head = [
        {"id": "pinely", "url": PINELY, "source": "ats:ashby:pinely", "company": "Pinely",
         "title": "C++ Developer (Internship)", "posted_at": None,
         "scraped_at": "2026-10-13T06:00:00+00:00", "duplicate_of": None},
        {"id": "qrt", "url": "https://www.linkedin.com/jobs/view/42", "source": "linkedin",
         "company": "Qube Research & Technologies",
         "title": "2026 - Internship, Quantitative Developer", "posted_at": "2026-07-10",
         "scraped_at": "2026-07-23T06:00:00+00:00", "duplicate_of": None},
        {"id": "linear", "url": LINEAR, "source": "ats:ashby:linear", "company": "Linear",
         "title": "Senior / Staff Fullstack Engineer", "posted_at": None,
         "scraped_at": "2026-10-13T06:00:00+00:00", "duplicate_of": None},
    ]
    db = recording_db(head=head)
    http, seen = replay(
        route(PINELY, 200, body=fixture("ashby_job_empty.html")),
        route(LINEAR, 200, body=fixture("ashby_job_live.html")),
    )
    report = run_head(db, http, {}, today=SCAN)
    assert [(i["id"], i["reason"]) for i in db.calls["expire"]] == [
        ("pinely", "not_found_page"), ("qrt", "aggregator_age"),
    ]
    assert db.calls["checked"] == ["linear"]
    assert (report["expired"], report["open"]) == (2, 1)
    assert all(r.url.host == "jobs.ashbyhq.com" for r in seen)


def test_la_passe_des_boards_expire_les_absentes_et_rouvre_les_revenues():
    source = "ats:greenhouse:flowtraders"
    store = {"opportunity": [
        {"id": "kept", "url": GH + "8047166", "source": source, "added_by": None,
         "expired_at": None, "expired_reason": None},
        {"id": "gone", "url": GH + "8260920", "source": source, "added_by": None,
         "expired_at": None, "expired_reason": None},
        {"id": "back", "url": GH + "8102618", "source": source, "added_by": None,
         "expired_at": "2026-10-10T06:00:00+00:00", "expired_reason": "absent_from_board"},
    ]}
    db = recording_db(store)
    doc = {"scanned_at": "2026-10-17T06:00:00",
           "boards": {source: {"complete": True, "urls": [GH + "8047166", GH + "8102618"]}}}
    http, seen = replay()
    report = run_boards(db, http, doc, {})
    assert [i["id"] for i in db.calls["expire"]] == ["gone"]
    assert db.calls["reopen"] == ["back"]
    assert report["rouvertes"] == 1
    assert seen == []  # une liste complète suffit : aucune requête


def test_le_journal_ne_nomme_jamais_une_offre_ajoutee_par_un_compte(capsys):
    """Le bilan de la passe part dans le résumé public de la CI : une offre privée n'y est
    désignée que par son identifiant."""
    head = [{"id": "5e1f0000-0000-4000-8000-000000000001", "url": PINELY, "source": "manual",
             "company": "Startup secrète", "title": "Stage confidentiel", "posted_at": None,
             "scraped_at": "2026-10-13T06:00:00+00:00", "duplicate_of": None,
             "added_by": "a11ce000-0000-4000-8000-0000000a11ce"}]
    db = recording_db(head=head)
    http, _ = replay(route(PINELY, 200, body=fixture("ashby_job_empty.html")))
    run_head(db, http, {}, today=SCAN)
    out = capsys.readouterr().out
    assert "offre privée 5e1f0000" in out
    assert "Startup secrète" not in out and "Stage confidentiel" not in out
