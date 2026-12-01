"""Bout en bout — le scraper, deux comptes, à travers un VRAI PostgREST.

Les tests SQL prouvent la base ; les faux clients prouvent la logique. Ici ce sont les
vrais modules (`db`, `personal`, `rescore`, `requirements`, `apply_plan`…) avec
le vrai client Supabase, contre la base de répétition servie par PostgREST : filtres,
vue `my_opportunity`, en-tête `x-kairo-user`, plafond de 1 000 lignes par réponse.
Les alertes e-mail ont leur fichier : tests/test_alerts_rest.py.

    cd scraper && ./tests/pg/embedded.sh up && ./tests/pg/rest.sh up     # affiche les deux variables
    KAIRO_TEST_REST_URL=http://127.0.0.1:54380 \\
    KAIRO_TEST_REST_DB_URL=postgresql://postgres@127.0.0.1:54329/kairo_rest uv run pytest tests/test_tenancy_rest.py -q

Sauté sans ces deux variables. Jamais la prod : le test n'accepte qu'une passerelle locale
et la base `kairo_rest` que rest.sh crée pour lui (il la vide en partant) — une base à part,
pour ne jamais se mêler aux tests SQL de la base principale.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
from datetime import UTC, date, datetime, timedelta
from unittest import mock

import pytest

REST_URL = os.environ.get("KAIRO_TEST_REST_URL")
DB_URL = os.environ.get("KAIRO_TEST_REST_DB_URL")
pytestmark = pytest.mark.skipif(
    not (REST_URL and DB_URL), reason="KAIRO_TEST_REST_URL / KAIRO_TEST_REST_DB_URL non définis"
)

SECRET = os.environ.get(
    "KAIRO_TEST_JWT_SECRET", "kairo-local-test-secret-not-a-real-key-0123456789"
)
OWNER_ID = "18142fb3-2c50-439b-b672-07f75ea2f332"
ALICE_ID = "a11ce000-0000-4000-8000-00000000a11c"
ALICE_EMAIL = "alice-rest@example.com"


def _b64(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


def jwt(claims: dict) -> str:
    head, body = _b64(b'{"alg":"HS256","typ":"JWT"}'), _b64(json.dumps(claims).encode())
    sig = hmac.new(SECRET.encode(), f"{head}.{body}".encode(), hashlib.sha256).digest()
    return f"{head}.{body}.{_b64(sig)}"


@pytest.fixture(scope="module")
def admin():
    """Connexion directe à la base de répétition : pose et retire les données du module."""
    psycopg = pytest.importorskip("psycopg")
    assert "127.0.0.1" in REST_URL or "localhost" in REST_URL, "passerelle locale seulement"
    conn = psycopg.connect(DB_URL, autocommit=True)
    cur = conn.cursor()
    cur.execute("select to_regclass('kairo_test.applied') is not null")
    assert cur.fetchone()[0], "base non créée par tests/pg/rest.sh : refus"

    def clean() -> None:
        cur.execute("truncate public.opportunity cascade")
        cur.execute("delete from public.profile")
        cur.execute("delete from public.scrape_run")
        cur.execute("delete from auth.users where id = %s", (ALICE_ID,))

    clean()
    cur.execute("update public.kairo_config set signup_open = true")
    cur.execute("insert into auth.users (id, email) values (%s, %s)", (ALICE_ID, ALICE_EMAIL))
    cur.execute("update public.kairo_config set signup_open = false")
    yield cur
    clean()
    conn.close()


@pytest.fixture(scope="module")
def clients(admin):
    """Les clients tels que les fabrique `db.get_client` : service_role, agissant pour un compte."""
    # Comme le scan quotidien de la CI : AUCUNE adresse de propriétaire dans l'environnement.
    # Le propriétaire est celui que dit la base.
    env = {
        "SUPABASE_URL": REST_URL,
        "SUPABASE_SERVICE_ROLE_KEY": jwt({"role": "service_role"}),
        "ALLOWED_EMAIL": "",
        "OWNER_EMAIL": "",
        "KAIRO_OWNER_EMAIL": "",
        "KAIRO_USER_EMAIL": "",
    }
    with mock.patch.dict(os.environ, env):
        import db

        ben = db.get_client()
        with mock.patch.dict(os.environ, {"KAIRO_USER_EMAIL": ALICE_EMAIL}):
            alice = db.get_client()
        with mock.patch.dict(os.environ, {"KAIRO_USER_EMAIL": "inconnue@example.com"}):
            nobody = db.get_client()
        yield {"ben": ben, "alice": alice, "nobody": nobody}


def offer(title: str, **over) -> dict:
    from dedupe import content_hash

    return {
        "dedupe_hash": content_hash(title, "Acme", "Paris"), "space": "internship",
        "kind": "internship", "title": title, "company": "Acme", "location": "Paris",
        "remote": False, "url": f"https://jobs.example/{title.replace(' ', '-')}",
        "description": f"Description de {title}. Master's degree required.", "salary_min": None,
        "salary_max": None, "currency": None, "source": "custom:rest-test", "posted_at": None,
        "deadline": None, "starts_at": None, "ends_at": None,
        "score": 80, "score_reason": "bon profil", "score_version": "v1",
        "rule_action": "keep", "rule_flags": [],
        **over,
    }  # fmt: skip


def reading(admin, user_id: str, title: str) -> tuple | None:
    admin.execute(
        "select ou.score, ou.score_reason, ou.rule_action from public.opportunity_user ou "
        "join public.opportunity o on o.id = ou.opportunity_id "
        "where ou.user_id = %s and o.title = %s",
        (user_id, title),
    )
    return admin.fetchone()


def offer_id(admin, title: str) -> str:
    admin.execute("select id::text from public.opportunity where title = %s", (title,))
    return admin.fetchone()[0]


def test_the_clients_act_for_the_right_accounts(clients):
    assert (clients["ben"].kairo_user_id, clients["ben"].kairo_is_owner) == (OWNER_ID, True)
    assert (clients["alice"].kairo_user_id, clients["alice"].kairo_is_owner) == (ALICE_ID, False)


def test_a_named_account_that_does_not_exist_never_falls_back_to_the_owner(clients, admin):
    import db
    import personal

    nobody = clients["nobody"]
    assert (nobody.kairo_user_id, nobody.kairo_is_owner) == (None, False)
    with pytest.raises(personal.NoAccount):
        db.upsert_opportunities(nobody, [offer("Jamais écrite")])
    admin.execute("select count(*) from public.opportunity where title = 'Jamais écrite'")
    assert admin.fetchone()[0] == 0


def test_ingestion_writes_the_catalogue_once_and_each_account_its_reading(clients, admin):
    import db

    assert db.upsert_profile(clients["ben"], {"headline": "Stage quant"}).startswith("créé")
    assert db.upsert_profile(clients["ben"], {"headline": "autre"}).startswith("déjà")
    rows = [
        offer("Quant Intern", score=92, score_reason="quant"),
        offer(
            "Senior Trader", score=0, score_reason="[écarté par règles] senior", rule_action="drop"
        ),
        offer("Data Intern", score=None, score_reason=None, score_version=None),
    ]
    report = db.upsert_opportunities(clients["ben"], rows)
    assert (report.inserted, report.updated, report.unchanged, report.errors) == (3, 0, 0, [])
    assert reading(admin, OWNER_ID, "Quant Intern") == (92, "quant", "keep")
    assert reading(admin, OWNER_ID, "Data Intern") == (None, None, "keep")
    report = db.upsert_opportunities(clients["ben"], rows)
    assert (report.inserted, report.updated, report.unchanged) == (0, 0, 3)

    # Alice note le MÊME catalogue autrement : rien n'est dupliqué, rien de Ben ne bouge.
    hers = [offer("Quant Intern", score=41, score_reason="hors profil")]
    by_hash, _ = db.fetch_scored_opportunities(
        clients["alice"], [(hers[0]["dedupe_hash"], hers[0]["url"])], {"v1"}
    )
    assert by_hash == {}  # la note de Ben n'est pas « réutilisable » pour elle
    report = db.upsert_opportunities(clients["alice"], hers)
    assert (report.inserted, report.updated) == (0, 1)
    assert reading(admin, ALICE_ID, "Quant Intern") == (41, "hors profil", "keep")
    assert reading(admin, OWNER_ID, "Quant Intern") == (92, "quant", "keep")
    admin.execute("select count(*) from public.opportunity")
    assert admin.fetchone()[0] == 3
    by_hash, _ = db.fetch_scored_opportunities(
        clients["ben"], [(hers[0]["dedupe_hash"], hers[0]["url"])], {"v1"}
    )
    assert by_hash[hers[0]["dedupe_hash"]]["score"] == 92

    # Même annonce, titre reformulé (autre hash, même URL) : la même offre, mise à jour.
    renamed = offer("Quantitative Intern", url=rows[0]["url"], score=93, score_reason="quant")
    report = db.upsert_opportunities(clients["ben"], [renamed])
    assert (report.inserted, report.updated, report.errors) == (0, 1, [])
    assert reading(admin, OWNER_ID, "Quantitative Intern") == (93, "quant", "keep")
    assert reading(admin, ALICE_ID, "Quantitative Intern") == (41, "hors profil", "keep")


def test_each_account_rescoring_sees_its_own_backlog_and_its_own_private_offers(clients, admin):
    import rescore
    from scoring import llm
    from scoring.version import SPACES

    for owner, title in ((OWNER_ID, "Ajout manuel de Ben"), (ALICE_ID, "Ajout manuel d'Alice")):
        admin.execute(
            "insert into public.opportunity (dedupe_hash, title, company, source, added_by, description) "
            "values (%s, %s, 'Privée', 'custom:manual', %s, 'x')",
            (f"manual:{owner}:{title}", title, owner),
        )
    versions = dict.fromkeys(SPACES, "v2")
    unscored, stale = rescore.fetch_candidates(clients["ben"], versions, 50, 50, False)
    # Sans note pour Ben : l'offre non notée et SON ajout manuel (jamais celui d'Alice,
    # jamais l'offre écartée par ses règles).
    assert {r["title"] for r in unscored} == {"Data Intern", "Ajout manuel de Ben"}
    assert {r["title"] for r in stale} == {
        "Quantitative Intern"
    }  # notée en v1, version courante v2
    assert rescore.count_stale(clients["ben"], versions) == 1
    assert rescore.count_unscored(clients["ben"]) == 2
    unscored, stale = rescore.fetch_candidates(clients["alice"], versions, 50, 50, False)
    assert {r["title"] for r in unscored} == {
        "Senior Trader",
        "Data Intern",
        "Ajout manuel d'Alice",
    }
    assert {r["title"] for r in stale} == {"Quantitative Intern"}

    row = next(
        r
        for r in rescore.fetch_candidates(clients["alice"], versions, 50, 50, False)[0]
        if r["title"] == "Data Intern"
    )
    # Le classement de chaque compte, lu dans SON profil (aucun champ déclaré ici : la note
    # d'intérêt est écrite telle quelle).
    from scoring import ranking

    alice_rank = ranking.load(clients["alice"], ALICE_ID)
    rescore.make_writer(clients["alice"], "v2", alice_rank)(
        row, llm.Scored(55, "moyen pour elle", "job")
    )
    assert reading(admin, ALICE_ID, "Data Intern") == (55, "moyen pour elle", None)
    admin.execute("select kind, space from public.opportunity where title = 'Data Intern'")
    assert admin.fetchone() == (
        "internship",
        "internship",
    )  # sa notation ne corrige pas le catalogue
    rescore.make_writer(clients["ben"], "v2", ranking.load(clients["ben"], OWNER_ID))(
        row, llm.Scored(71, "correct", "job")
    )
    assert reading(admin, OWNER_ID, "Data Intern") == (71, "correct", "keep")
    admin.execute("select kind, space from public.opportunity where title = 'Data Intern'")
    assert admin.fetchone() == ("job", "job")  # celle du propriétaire, si
    assert reading(admin, ALICE_ID, "Data Intern") == (55, "moyen pour elle", None)


def test_requirements_are_shared_and_eligibility_is_personal(clients, admin):
    import fit
    import requirements

    today = date.today()
    found = requirements.fetch_candidates(
        clients["ben"], days=None, kinds=(), limit=50, today=today
    )
    assert "Quantitative Intern" in {r["title"] for r in found}
    assert "Senior Trader" not in {r["title"] for r in found}  # écartée par SES règles
    assert requirements.count_candidates(clients["ben"], days=None, kinds=(), today=today) == len(
        found
    )
    row = next(r for r in found if r["title"] == "Quantitative Intern")
    extracted = {"study_level": {"min": "msc", "quote": "Master's degree required"}}
    verdict = fit.assess(extracted, {"identity": {"study_level": "bsc"}}, today)
    requirements.make_writer(clients["ben"], log_path=None)(row, extracted, verdict, [])
    admin.execute(
        "select o.requirements, ou.fit_verdict, ou.fit_checked_at is not null from public.opportunity o "
        "join public.opportunity_user ou on ou.opportunity_id = o.id and ou.user_id = %s where o.id = %s",
        (OWNER_ID, row["id"]),
    )
    stored, fit_verdict, checked = admin.fetchone()
    assert stored == extracted and fit_verdict == verdict.verdict and checked
    # Alice lit les MÊMES exigences (fait de l'annonce) ; son éligibilité n'est pas celle de Ben.
    mine = (
        clients["alice"]
        .table("my_opportunity")
        .select("requirements,fit_verdict")
        .eq("id", row["id"])
        .execute()
        .data
    )
    assert mine == [{"requirements": extracted, "fit_verdict": None}]
    done, _ = requirements.refit(
        clients["alice"], {"identity": {"study_level": "phd"}}, today, log=lambda _m: None
    )
    assert done == 1
    mine = (
        clients["alice"]
        .table("my_opportunity")
        .select("fit_verdict")
        .eq("id", row["id"])
        .execute()
        .data
    )
    assert (
        mine[0]["fit_verdict"]
        == fit.assess(extracted, {"identity": {"study_level": "phd"}}, today).verdict
    )
    assert reading(admin, OWNER_ID, "Quantitative Intern") == (93, "quant", "keep")


def test_every_other_script_query_runs_and_stays_inside_its_account(clients, admin):
    import deadlines_llm
    import llm_enqueue
    import requirements_report
    import reset_dropped_scores
    import score_diff

    ben, alice = clients["ben"], clients["alice"]
    titles = lambda rows: {r["title"] for r in rows}  # noqa: E731
    assert "Ajout manuel d'Alice" not in titles(deadlines_llm.fetch_candidates(ben, 50))
    assert "Senior Trader" not in titles(deadlines_llm.fetch_candidates(ben, 50))
    assert deadlines_llm.count_candidates(ben) == len(deadlines_llm.fetch_candidates(ben, 50))
    assert llm_enqueue.count_unscored(ben) == 1  # son ajout manuel
    assert llm_enqueue.count_unscored(alice) == 2  # « Senior Trader » et son ajout manuel
    assert {r["title"] for r in requirements_report.fetch_analysed(ben)} == {"Quantitative Intern"}
    assert len(score_diff.fetch_scores(ben)) == 3  # hors offre écartée par ses règles
    assert reset_dropped_scores.fetch_scored_drops(ben) == []
    admin.execute(
        "update public.opportunity_user set score = 12 where rule_action = 'drop' and user_id = %s",
        (OWNER_ID,),
    )
    assert titles(reset_dropped_scores.fetch_scored_drops(ben)) == {"Senior Trader"}
    assert reset_dropped_scores.fetch_scored_drops(alice) == []


def test_the_planner_only_reads_the_applications_of_its_account(clients, admin):
    import apply_plan

    opp = offer_id(admin, "Quantitative Intern")
    for user_id, fingerprint in ((OWNER_ID, "old-ben"), (ALICE_ID, "old-alice")):
        admin.execute(
            "insert into public.application (user_id, opportunity_id, status, apply_status, dossier) "
            "values (%s, %s, 'saved', 'drafted', %s)",
            (user_id, opp, json.dumps({"profile_fingerprint": fingerprint, "fields": []})),
        )
    stale = apply_plan.stale_applications(clients["ben"], "new")
    assert [a["dossier"]["profile_fingerprint"] for a in stale] == ["old-ben"]
    stale = apply_plan.stale_applications(clients["alice"], "new")
    assert [a["dossier"]["profile_fingerprint"] for a in stale] == ["old-alice"]


def test_maintenance_spares_what_any_account_tracks_and_every_private_offer(clients, admin):
    import db

    past = (datetime.now(UTC) - timedelta(days=30)).date().isoformat()
    for title, added_by in (
        ("Hackathon fini", None),
        ("Hackathon suivi par Alice", None),
        ("Hackathon privé", ALICE_ID),
    ):
        admin.execute(
            "insert into public.opportunity (dedupe_hash, title, company, kind, space, source, ends_at, added_by) "
            "values (%s, %s, 'Org', 'hackathon', 'program', 'custom:rest-test', %s, %s) returning id",
            (f"h-{title}", title, past, added_by),
        )
        if "suivi" in title:
            admin.execute(
                "insert into public.application (user_id, opportunity_id, status) values (%s, %s, 'saved')",
                (ALICE_ID, admin.fetchone()[0]),
            )
    cutoff = (datetime.now(UTC) - timedelta(days=7)).date().isoformat()
    assert {r["title"] for r in db.fetch_expired_events(clients["ben"], cutoff)} == {
        "Hackathon fini"
    }
    assert db.tracked_opportunity_ids(clients["ben"]) >= {
        offer_id(admin, "Hackathon suivi par Alice")
    }
    # Quasi-doublons : seul le catalogue est comparé (les offres privées n'y entrent jamais).
    admin.execute(
        "insert into public.opportunity (dedupe_hash, title, company, location, source, added_by) "
        "values ('manual:dup', 'Quantitative Intern', 'Acme', 'Paris', 'custom:manual', %s)",
        (ALICE_ID,),
    )
    assert db.collapse_fuzzy_duplicates(clients["ben"], dry_run=True).merged == 0


def test_a_reply_is_capped_at_1000_rows_and_the_tracked_set_is_paginated(clients, admin):
    import db

    admin.execute(
        "insert into public.opportunity (dedupe_hash, title, company, source) "
        "select 'bulk-' || g, 'Bulk ' || g, 'Bulk', 'custom:rest-test' from generate_series(1, 1100) g"
    )
    admin.execute(
        "insert into public.application (user_id, opportunity_id, status) "
        "select %s, id, 'saved' from public.opportunity where company = 'Bulk'",
        (ALICE_ID,),
    )
    assert len(clients["ben"].table("application").select("opportunity_id").execute().data) == 1000
    assert len(db.tracked_opportunity_ids(clients["ben"])) >= 1100


def test_the_text_is_compared_by_its_fingerprint_and_never_lost(clients, admin):
    import db

    admin.execute("select to_regprocedure('public.description_md5(public.opportunity)')")
    if admin.fetchone()[0] is None:
        pytest.skip("migration 233 non appliquée à cette base")
    text = "Stage en finance quantitative — Zürich, équipe « marchés » 📈\nAucun prérequis."
    first = offer("Fingerprint Intern", description=text)
    assert db.upsert_opportunities(clients["ben"], [first]).inserted == 1
    # Même texte (accents, guillemets, emoji : md5 des octets UTF-8 des deux côtés) : rien.
    report = db.upsert_opportunities(
        clients["ben"], [offer("Fingerprint Intern", description=text)]
    )
    assert (report.updated, report.unchanged) == (0, 1)
    # Un autre fait change, le texte non : la ligne est écrite, le texte reste en base.
    report = db.upsert_opportunities(
        clients["ben"], [offer("Fingerprint Intern", description=text, deadline="2026-12-24")]
    )
    assert report.updated == 1
    admin.execute(
        "select description, deadline::text from public.opportunity where title = %s",
        ("Fingerprint Intern",),
    )
    assert admin.fetchone() == (text, "2026-12-24")
    # Le texte change : il est écrit.
    report = db.upsert_opportunities(
        clients["ben"],
        [offer("Fingerprint Intern", description=text + " Mis à jour.", deadline="2026-12-24")],
    )
    assert report.updated == 1
    admin.execute(
        "select description from public.opportunity where title = %s", ("Fingerprint Intern",)
    )
    assert admin.fetchone()[0] == text + " Mis à jour."
