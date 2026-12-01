"""Bout en bout — `rerank.py` à travers un VRAI PostgREST, deux comptes.

Le vrai `rerank.run`, les vrais clients de `db.get_client`, la vraie vue `my_opportunity`,
la vraie fonction `kairo_catalogue_facts_set` et le vrai déclencheur de la migration 091.
Prouve ce que les plans purs ne peuvent pas : les filtres tels que PostgREST les lit, ce que
chaque compte voit, l'idempotence en base, et qu'un essai à blanc n'écrit rien.

Mêmes variables et même base de répétition que tests/test_tenancy_rest.py (voir son
en-tête) ; sauté sans elles. Jamais la prod.
"""

from __future__ import annotations

import os
from unittest import mock

import pytest

from tests.test_tenancy_rest import ALICE_EMAIL, ALICE_ID, DB_URL, OWNER_ID, REST_URL, jwt

pytestmark = pytest.mark.skipif(
    not (REST_URL and DB_URL), reason="KAIRO_TEST_REST_URL / KAIRO_TEST_REST_DB_URL non définis"
)

AMAZON = "2027 Software Dev Engineer Intern - Germany"
STAGE = ("Stage de fin d'études - Data Scientist H/F", "Sagemcom")
TEXT = "Join the team. You will build services with Python and ship them to production."
# (titre, société, lieu, source, description, note d'avant de Ben, note d'avant d'Alice)
OFFERS = [
    (AMAZON, "Amazon", "Berlin, Berlin, Germany", "linkedin", None, 90, None),
    (AMAZON, "Amazon Web Services (AWS)", "Berlin, Berlin, Germany", "linkedin", None, 88, None),
    (AMAZON, "Amazon.com", "Berlin, BE, DE", "indeed", TEXT, 90, None),
    (AMAZON, "Amazon Web Services", "Berlin, BE, DE", "indeed", TEXT, 89, None),
    (
        "Software Engineer Intern",
        "Acme",
        "Zurich, Switzerland",
        "ats:greenhouse:acme",
        TEXT,
        85,
        80,
    ),
    ("Software Engineer Intern", "Acme Inc.", "Zürich, ZH, CH", "linkedin", None, 84, None),
    (
        "[NAVER Cloud] 월드 모델 ML 엔지니어 (체험형 인턴)",
        "네이버클라우드",
        "13, KR",
        "indeed",
        None,
        92,
        None,
    ),
    ("Software Engineering Intern", "Snap", "New York, NY, US", "indeed", TEXT, 96, None),
    (
        "Stage de fin d'études - Data Scientist H/F",
        "Sagemcom",
        "Paris, France",
        "custom:rest-test",
        "Vous préparez un diplôme de niveau Bac+5.",
        88,
        86,
    ),
    ("Data Intern", "Beta", "Hybrid", "custom:rest-test", TEXT, None, None),
]
OWNER_PROFILE = (["EU", "CH"], ["US", "CA", "GB"], ["fr", "en"], "bsc")
ALICE_PROFILE = (["EU", "CH"], [], ["fr", "en"], "bsc")


@pytest.fixture(scope="module")
def admin():
    psycopg = pytest.importorskip("psycopg")
    assert "127.0.0.1" in REST_URL or "localhost" in REST_URL, "passerelle locale seulement"
    conn = psycopg.connect(DB_URL, autocommit=True)
    cur = conn.cursor()
    cur.execute("select to_regclass('kairo_test.applied') is not null")
    assert cur.fetchone()[0], "base non créée par tests/pg/rest.sh : refus"
    cur.execute("select to_regprocedure('public.kairo_catalogue_facts_set(jsonb)') is not null")
    if not cur.fetchone()[0]:
        pytest.skip("migrations 090-092 non appliquées à cette base")

    targets = cur.execute("select to_regclass('public.company_target') is not null").fetchone()[0]

    def clean() -> None:
        cur.execute("truncate public.opportunity cascade")
        cur.execute("delete from public.profile")
        if targets:
            cur.execute("delete from public.company_target")
        cur.execute("delete from auth.users where id = %s", (ALICE_ID,))

    clean()
    cur.execute("update public.kairo_config set signup_open = true")
    cur.execute("insert into auth.users (id, email) values (%s, %s)", (ALICE_ID, ALICE_EMAIL))
    cur.execute("update public.kairo_config set signup_open = false")
    for uid, (work, visa, langs, level) in ((OWNER_ID, OWNER_PROFILE), (ALICE_ID, ALICE_PROFILE)):
        cur.execute(
            "insert into public.profile (user_id, headline, keywords, onboarded_at, "
            "work_countries, visa_countries, languages, study_level) "
            "values (%s, 'Stage en informatique', %s, now(), %s, %s, %s, %s)",
            (uid, ["software"], work, visa, langs, level),
        )
    if targets:  # Ben a mis Amazon dans SA liste, en rêve (175) ; Alice n'a rien coché.
        cur.execute(
            "insert into public.company_target (user_id, company, tier) values (%s, 'Amazon', 1)",
            (OWNER_ID,),
        )
    for n, (title, company, location, source, text, ben, alice) in enumerate(OFFERS):
        cur.execute(
            "insert into public.opportunity (space, kind, title, company, location, url, "
            "dedupe_hash, description, source, scraped_at) values ('internship', 'internship', "
            "%s, %s, %s, %s, %s, %s, %s, %s) returning id",
            (
                title,
                company,
                location,
                f"https://jobs.example/rk-{n}",
                f"rk-rest-{n}",
                text,
                source,
                f"2026-10-{n + 1:02d}T06:00:00+00:00",
            ),
        )
        offer_id = cur.fetchone()[0]
        for uid, note in ((OWNER_ID, ben), (ALICE_ID, alice)):
            if note is not None:
                cur.execute(
                    "insert into public.opportunity_user (user_id, opportunity_id, score, "
                    "score_reason, score_version) values (%s, %s, %s, %s, 'llm-v1')",
                    (uid, offer_id, note, f"note d'intérêt {note}"),
                )
    yield cur
    clean()
    conn.close()


@pytest.fixture(scope="module")
def clients():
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

        yield db.get_client(), (lambda user_id: db.get_client(acting_for=user_id))


def run(clients, **kw):
    import rerank

    client, client_for = clients
    return rerank.run(
        client, [OWNER_ID, ALICE_ID], client_for=client_for, log=lambda _m: None, **kw
    )


def readings(admin, user_id: str) -> dict[tuple[str, str], dict]:
    admin.execute(
        "select o.title, o.company, ou.score, ou.score_reason, ou.base_score, ou.rank_version, "
        "ou.rank_flags, ou.score_version from public.opportunity_user ou "
        "join public.opportunity o on o.id = ou.opportunity_id where ou.user_id = %s",
        (user_id,),
    )
    keys = ("score", "reason", "base", "version", "flags", "llm_version")
    return {(r[0], r[1]): dict(zip(keys, r[2:], strict=True)) for r in admin.fetchall()}


def catalogue(admin) -> dict[tuple[str, str], dict]:
    admin.execute(
        "select o.title, o.company, o.signals, o.cluster_key, k.company "
        "from public.opportunity o left join public.opportunity k on k.id = o.duplicate_of"
    )
    return {(r[0], r[1]): {"signals": r[2], "key": r[3], "kept": r[4]} for r in admin.fetchall()}


def test_a_scheduled_run_waits_for_the_first_manual_one(admin, clients):
    import rerank

    client, _client_for = clients
    assert rerank.started(client) is False  # aucune annonce n'a encore ses faits


def test_a_dry_run_announces_the_real_run_and_writes_nothing(admin, clients):
    before = (catalogue(admin), readings(admin, OWNER_ID), readings(admin, ALICE_ID))
    planned = run(clients, dry_run=True)
    assert (catalogue(admin), readings(admin, OWNER_ID), readings(admin, ALICE_ID)) == before
    assert planned.facts == len(OFFERS)
    assert planned.duplicates_set == 4  # trois copies Amazon, une copie Acme

    done = run(clients, dry_run=False)
    assert (done.facts, done.duplicates_set, done.accounts) == (
        planned.facts,
        planned.duplicates_set,
        planned.accounts,
    )
    import rerank

    assert rerank.started(clients[0]) is True


def test_the_catalogue_knows_what_each_posting_says_and_which_copies_are_the_same(admin):
    rows = catalogue(admin)
    assert rows[(AMAZON, "Amazon.com")]["signals"]["countries"] == ["DE"]
    assert rows[("Software Engineering Intern", "Snap")]["signals"]["countries"] == ["US"]
    naver = next(v for (title, _), v in rows.items() if "NAVER" in title)
    assert (naver["signals"]["lang"], naver["signals"]["countries"]) == ("ko", ["KR"])
    stage = rows[("Stage de fin d'études - Data Scientist H/F", "Sagemcom")]["signals"]
    assert (stage["level"], stage["lang"]) == ("msc", "fr")
    # Amazon : la plus ancienne des lignes qui ont leur texte reste, les trois autres pointent
    # vers elle.
    assert rows[(AMAZON, "Amazon.com")]["kept"] is None
    for company in ("Amazon", "Amazon Web Services (AWS)", "Amazon Web Services"):
        assert rows[(AMAZON, company)]["kept"] == "Amazon.com", company
    # Acme : la page carrières reste, la copie LinkedIn pointe vers elle.
    assert rows[("Software Engineer Intern", "Acme")]["kept"] is None
    assert rows[("Software Engineer Intern", "Acme Inc.")]["kept"] == "Acme"


def test_the_owner_reading_is_the_interest_score_corrected_for_him(admin):
    mine = readings(admin, OWNER_ID)
    meta = mine[("Software Engineering Intern", "Snap")]
    # Rank-v7 (docs/RANKING.md § 15) : un visa à obtenir reste signalé, la note garde son intérêt.
    assert (meta["base"], meta["score"], meta["flags"]) == (96, 96, ["geo:visa"])
    assert meta["reason"].startswith("États-Unis : visa à obtenir")
    assert meta["llm_version"] == "llm-v1"  # la note d'IA n'est ni refaite ni périmée
    naver = next(v for (title, _), v in mine.items() if "NAVER" in title)
    # 92 × 0,9 (sans texte) × 0,3 (langue) : « hors zone » ne compte plus (rank-v7).
    assert (naver["base"], naver["score"]) == (92, 25)
    # Sans texte : en plus du lieu et de la langue, son niveau n'a pas pu être vérifié.
    assert naver["flags"] == ["geo:hors-zone", "niveau:à-vérifier", "langue:non-parlée"]
    stage = mine[("Stage de fin d'études - Data Scientist H/F", "Sagemcom")]
    assert (stage["base"], stage["score"], stage["flags"]) == (88, 35, ["niveau:trop-haut"])
    kept = mine[(AMAZON, "Amazon.com")]
    assert (kept["base"], kept["score"]) == (90, 94)  # stage d'une entreprise de rêve (rank-v5)
    assert kept["reason"].startswith("entreprise de rêve (Amazon)")
    assert kept["reason"].endswith("(aussi sur Indeed, LinkedIn)")
    for company, base in (
        ("Amazon", 90),
        ("Amazon Web Services (AWS)", 88),
        ("Amazon Web Services", 89),
    ):
        copy = mine[(AMAZON, company)]
        assert (copy["score"], copy["base"], copy["flags"]) == (0, base, ["doublon"]), company
        assert copy["reason"].startswith("[doublon] même annonce que")
    assert len({v["version"] for v in mine.values()}) == 1


def test_another_account_reads_only_what_it_may_see(admin):
    hers = readings(admin, ALICE_ID)
    # Elle ne voit ni LinkedIn ni Indeed : aucune lecture créée, aucune source fermée nommée.
    assert set(hers) == {
        ("Software Engineer Intern", "Acme"),
        ("Stage de fin d'études - Data Scientist H/F", "Sagemcom"),
    }
    acme = hers[("Software Engineer Intern", "Acme")]
    assert (acme["base"], acme["score"]) == (80, 80)
    assert "LinkedIn" not in acme["reason"] and "aussi sur" not in acme["reason"]
    assert hers[("Stage de fin d'études - Data Scientist H/F", "Sagemcom")]["score"] == 34
    assert (
        next(iter(hers.values()))["version"]
        != readings(admin, OWNER_ID)[("Software Engineering Intern", "Snap")]["version"]
    )


def test_running_again_writes_nothing(admin, clients):
    before = (catalogue(admin), readings(admin, OWNER_ID), readings(admin, ALICE_ID))
    again = run(clients, dry_run=False)
    assert (again.facts, again.duplicates_set, again.duplicates_cleared) == (0, 0, 0)
    assert again.accounts == {OWNER_ID: 0, ALICE_ID: 0}
    assert (catalogue(admin), readings(admin, OWNER_ID), readings(admin, ALICE_ID)) == before


def test_a_changed_posting_is_read_again(admin, clients):
    admin.execute(
        "update public.opportunity set location = 'Dublin, County Dublin, Ireland' "
        "where company = 'Snap'"
    )
    admin.execute("select signals, cluster_key from public.opportunity where company = 'Snap'")
    assert admin.fetchone() == (None, None)  # la base a remis les faits à zéro
    report = run(clients, dry_run=False)
    assert (report.facts, report.accounts[OWNER_ID]) == (1, 1)
    meta = readings(admin, OWNER_ID)[("Software Engineering Intern", "Snap")]
    assert (meta["base"], meta["score"], meta["flags"]) == (96, 96, [])
    assert meta["reason"].startswith("Irlande : sans visa")


def test_a_changed_profile_recomputes_without_any_model_call(admin, clients):
    admin.execute("update public.profile set study_level = 'msc' where user_id = %s", (ALICE_ID,))
    report = run(clients, dry_run=False, facts=False)
    assert report.accounts == {OWNER_ID: 0, ALICE_ID: 2}  # sa version change, pas celle de Ben
    stage = readings(admin, ALICE_ID)[("Stage de fin d'études - Data Scientist H/F", "Sagemcom")]
    assert (stage["base"], stage["score"], stage["llm_version"]) == (86, 86, "llm-v1")


def test_a_profile_changed_during_the_pass_is_not_left_behind(admin, clients):
    import personal
    from scoring import ranking

    _client, client_for = clients
    real_write, changed = personal.write, []

    def write_then_change_her_mind(client, writes, **kw):
        real_write(client, writes, **kw)
        # Elle revient à « master » pendant que le recalcul écrit SES lectures.
        if kw.get("user_id") == ALICE_ID and not changed:
            changed.append(True)
            admin.execute(
                "update public.profile set study_level = 'msc' where user_id = %s", (ALICE_ID,)
            )

    admin.execute("update public.profile set study_level = 'bsc' where user_id = %s", (ALICE_ID,))
    with mock.patch.object(personal, "write", side_effect=write_then_change_her_mind):
        report = run(clients, dry_run=False, facts=False)
    stage = readings(admin, ALICE_ID)[STAGE]
    assert (stage["base"], stage["score"], stage["flags"]) == (86, 86, [])  # lu en master
    assert stage["version"] == ranking.load(client_for(ALICE_ID), ALICE_ID).version
    assert report.accounts[ALICE_ID] == 4  # deux lectures, écrites en bachelor puis en master


def test_the_job_of_one_account_recomputes_it_by_its_id_and_nothing_else(admin, clients, capsys):
    import rerank

    before = readings(admin, OWNER_ID)
    admin.execute("update public.profile set languages = '{en}' where user_id = %s", (ALICE_ID,))
    with mock.patch("sys.argv", ["rerank.py", "--user-id", ALICE_ID, "--skip-facts"]):
        rerank.main()
    stage = readings(admin, ALICE_ID)[STAGE]
    assert any(flag.startswith("langue:") for flag in stage["flags"])  # annonce en français
    assert stage["score"] < stage["base"]
    assert readings(admin, OWNER_ID) == before
    assert "sur 1 compte(s)" in capsys.readouterr().out

    admin.execute("update public.profile set languages = '{fr,en}' where user_id = %s", (ALICE_ID,))
    with mock.patch("sys.argv", ["rerank.py", "--user-id", ALICE_ID, "--skip-facts"]):
        rerank.main()
    assert readings(admin, ALICE_ID)[STAGE]["flags"] == []


def test_what_an_account_asks_from_the_app_is_done_by_the_worker_without_any_ai(admin, clients):
    """La chaîne entière : l'app enregistre le profil et enfile (RPC, session du compte), le
    worker toujours allumé prend le job et lance le vrai `rerank.py` en sous-processus."""
    from supabase import create_client

    import llm_worker
    from scoring import routing

    client, _client_for = clients
    session = {"role": "authenticated", "aud": "authenticated", "sub": ALICE_ID}
    hers = create_client(REST_URL, jwt({"role": "anon"}))
    hers.postgrest.auth(jwt({**session, "email": ALICE_EMAIL}))
    admin.execute("delete from public.llm_job")
    admin.execute("update public.profile set study_level = 'bsc' where user_id = %s", (ALICE_ID,))
    asked = hers.rpc("llm_job_enqueue", {"p_kind": "rerank", "p_payload": {}}).execute().data
    assert (asked["backend"], asked["status"]) == ("none", "queued")

    # Aucune clé d'IA, plafond de dépense à zéro : rien de payant n'est possible, il tourne.
    with mock.patch.dict(os.environ, {"KAIRO_SPEND_CAP_USD": "0", "ANTHROPIC_API_KEY": ""}):
        picked = llm_worker.pick_jobs(client, routing.SDK, 20)
        assert [job["id"] for job in picked] == [asked["id"]]
        assert llm_worker.run_job(client, picked[0], routing.SDK, log=lambda _m: None) == "done"
    stage = readings(admin, ALICE_ID)[STAGE]
    assert (stage["base"], stage["score"], stage["flags"]) == (86, 34, ["niveau:trop-haut"])
    done = hers.table("llm_job").select("status,last_error").eq("id", asked["id"]).execute().data
    assert done == [{"status": "done", "last_error": None}]  # ce que Réglages relit

    # Elle change encore son profil PENDANT que le recalcul suivant tourne : la RPC ne crée pas
    # de second job, elle marque celui-ci « à refaire » ; le worker ne le dit pas terminé, il
    # le remet en file, et la passe suivante lit le dernier profil.
    asked = hers.rpc("llm_job_enqueue", {"p_kind": "rerank", "p_payload": {}}).execute().data
    real_run = llm_worker.subprocess.run

    def run_while_she_changes_her_mind(cmd, **kw):
        result = real_run(cmd, **kw)
        admin.execute(
            "update public.profile set study_level = 'msc' where user_id = %s", (ALICE_ID,)
        )
        again = hers.rpc("llm_job_enqueue", {"p_kind": "rerank", "p_payload": {}}).execute().data
        assert (again["id"], again["payload"].get("again")) == (asked["id"], True)
        return result

    (job,) = llm_worker.pick_jobs(client, routing.SDK, 20)
    with mock.patch.object(
        llm_worker.subprocess, "run", side_effect=run_while_she_changes_her_mind
    ):
        assert llm_worker.run_job(client, job, routing.SDK, log=lambda _m: None) == "waiting"
    state = hers.table("llm_job").select("status,payload").eq("id", asked["id"]).execute().data
    assert state == [{"status": "queued", "payload": {}}]
    (job,) = llm_worker.pick_jobs(client, routing.SDK, 20)
    assert llm_worker.run_job(client, job, routing.SDK, log=lambda _m: None) == "done"
    stage = readings(admin, ALICE_ID)[STAGE]
    assert (stage["base"], stage["score"], stage["flags"]) == (86, 86, [])  # lu en master
    admin.execute("delete from public.llm_job")


def test_a_hidden_copy_is_never_sent_to_the_model(admin, clients):
    import rescore

    client, _client_for = clients
    versions = dict.fromkeys(("internship", "job", "program"), "autre-version")
    unscored, stale = rescore.fetch_candidates(client, versions, 50, 50, False)
    titles = {(r["title"], r["company"]) for r in unscored + stale}
    assert (AMAZON, "Amazon.com") in titles
    assert not titles & {
        (AMAZON, "Amazon"),
        (AMAZON, "Amazon Web Services"),
        ("Software Engineer Intern", "Acme Inc."),
    }
    assert rescore.count_stale(client, versions) == len(stale)


def test_the_daily_scan_does_not_bring_a_hidden_copy_back(admin, clients):
    """Le scan du jour revoit la copie LinkedIn d'Amazon, cachée par le recalcul. Sa note
    d'intérêt est reprise de la mémoire de scoring : elle doit RESTER cachée, sans attendre le
    recalcul suivant (sinon elle réapparaît chaque matin et peut partir en alerte)."""
    import db
    import ingest
    import score
    from scoring import ranking

    client, _client_for = clients
    row = {
        "title": AMAZON,
        "company": "Amazon",
        "location": "Berlin, Berlin, Germany",
        "url": "https://jobs.example/rk-0",
        "kind": "internship",
        "source": "linkedin",
        "rule_action": "keep",
        "rule_flags": "",
    }
    by_hash, by_url = db.fetch_scored_opportunities(client, [score._identity(row)], {"llm-v1"})
    reused, to_score, _flags = score.reuse_existing_scores([(row, [])], by_hash, by_url)
    assert to_score == []
    assert (reused[0]["score"], reused[0]["reason"]) == (90, "note d'intérêt 90")  # pas 0

    payload = ingest.to_payload(reused[0])
    ingest.rank_readings([payload], ranking.load(client, OWNER_ID))
    # Le scan, seul, la croirait visible : 90, annonce sans texte, entreprise de rêve (rank-v5).
    assert payload["score"] == 91
    report = db.upsert_opportunities(client, [payload])
    assert report.errors == []
    copy = readings(admin, OWNER_ID)[(AMAZON, "Amazon")]
    assert (copy["score"], copy["base"], copy["flags"]) == (0, 90, ["doublon"])
    assert copy["reason"].startswith("[doublon]")


def test_eligibility_reads_the_top_of_the_ranking_first(admin, clients):
    import requirements

    client, _client_for = clients
    rows, head = requirements.fetch_top(client, kinds=("internship",), top=3)
    # Les mieux notées qui ont leur texte, toute échéance — jamais une copie, jamais LinkedIn
    # sans description.
    assert head == 3
    assert [(r["company"], r["score"]) for r in rows] == [
        ("Snap", 96),
        ("Amazon.com", 94),  # entreprise de rêve du compte (rank-v5)
        ("Acme", 85),
    ]
    admin.execute(
        "update public.opportunity set requirements_checked_at = now() where company = 'Snap'"
    )
    rows, head = requirements.fetch_top(client, kinds=("internship",), top=3)
    assert (head, [r["company"] for r in rows]) == (3, ["Amazon.com", "Acme"])  # déjà analysée
    admin.execute(
        "update public.opportunity set requirements_checked_at = null where company = 'Snap'"
    )


def test_a_copy_on_the_account_kanban_keeps_its_score(admin, clients):
    admin.execute(
        "insert into public.application (user_id, opportunity_id) "
        "select %s, id from public.opportunity where company = 'Acme Inc.'",
        (OWNER_ID,),
    )
    report = run(clients, dry_run=False, facts=False)
    assert report.accounts[OWNER_ID] == 2  # la carte reprend sa note, la ligne gardée son libellé
    mine = readings(admin, OWNER_ID)
    card = mine[("Software Engineer Intern", "Acme Inc.")]
    # Sa note à elle (84), corrigée comme toute annonce sans texte : jamais 0, jamais « doublon ».
    assert (card["base"], card["score"], card["flags"]) == (84, 76, ["niveau:à-vérifier"])
    assert "aussi sur" not in mine[("Software Engineer Intern", "Acme")]["reason"]
    # Le catalogue, lui, ne sait rien du kanban d'un compte : la ligne y reste une copie.
    assert catalogue(admin)[("Software Engineer Intern", "Acme Inc.")]["kept"] == "Acme"


def test_the_job_of_an_account_reads_again_what_the_catalogue_marks_stale(admin, clients, capsys):
    """Le job `rerank` du worker (`--stale-facts`) : une annonce dont le texte a changé depuis
    le dernier passage est relue AVANT le classement du compte ; sinon sa lecture attendrait
    le scan du lendemain. Rien à relire : rien de lu."""
    import rerank

    job = ["rerank.py", "--user-id", ALICE_ID, "--stale-facts"]
    with mock.patch("sys.argv", job):
        rerank.main()
    assert "0 annonce(s) lue(s)" in capsys.readouterr().out

    admin.execute(
        "update public.opportunity set location = 'New York, NY, US' where company = 'Sagemcom'"
    )
    with mock.patch("sys.argv", job):
        rerank.main()
    assert "1 annonce(s) lue(s)" in capsys.readouterr().out
    stage = readings(admin, ALICE_ID)[STAGE]
    # Relue : le nouveau lieu est signalé ; depuis le rank-v7, « hors zone » ne baisse plus la note.
    assert "geo:hors-zone" in stage["flags"] and stage["score"] == stage["base"]

    admin.execute(
        "update public.opportunity set location = 'Paris, France' where company = 'Sagemcom'"
    )
    with mock.patch("sys.argv", job):
        rerank.main()
    assert readings(admin, ALICE_ID)[STAGE]["flags"] == []


def fit_of(admin, user_id: str, company: str) -> tuple | None:
    admin.execute(
        "select ou.fit_verdict, ou.fit_checked_at is not null from public.opportunity_user ou "
        "join public.opportunity o on o.id = ou.opportunity_id "
        "where ou.user_id = %s and o.company = %s",
        (user_id, company),
    )
    return admin.fetchone()


def test_eligibility_is_judged_with_the_profile_of_the_account_not_the_owner_file(admin, clients):
    """Éligibilité d'un autre compte (docs/RANKING.md § 8) : son profil vient de ce qu'il a
    déclaré dans l'app ; une annonce déjà lue (les exigences sont un fait du catalogue) lui
    donne un verdict sans rien payer ; ce qui reste à lire tient dans le budget du worker."""
    import fit
    import requirements

    client, client_for = clients
    hers = client_for(ALICE_ID)
    me = requirements.profile_for(hers)
    assert me["declared_in_app"] is True
    assert (me["identity"]["study_level"], me["work_rights"]) == ("msc", ["EU", "CH"])
    assert me["spoken_codes"] == ["fr", "en"]
    assert requirements.profile_for(client) == fit.load_me()  # le propriétaire : son fichier

    # Sagemcom a déjà été lue (par la passe du propriétaire) : master demandé.
    admin.execute(
        "update public.opportunity set requirements = %s, requirements_checked_at = now() "
        "where company = 'Sagemcom'",
        ('{"study_level": {"min": "msc", "quote": "niveau Bac+5"}}',),
    )
    assert fit_of(admin, ALICE_ID, "Sagemcom") == (None, False)
    owner_before = fit_of(admin, OWNER_ID, "Sagemcom")
    assert requirements.judge_head(hers, me, kinds=(), top=10) == 1
    assert fit_of(admin, ALICE_ID, "Sagemcom") == ("ok", True)  # elle est en master
    assert fit_of(admin, OWNER_ID, "Sagemcom") == owner_before  # le verdict de Ben : le sien
    assert requirements.judge_head(hers, me, kinds=(), top=10) == 0  # déjà jugée, rien à écrire
    # Son profil change : le verdict d'une annonce déjà jugée suit, toujours sans appel.
    bachelor = fit.me_from_profile({"study_level": "bsc", "work_countries": ["EU", "CH"]})
    assert requirements.judge_head(hers, bachelor, kinds=(), top=10) == 1
    assert fit_of(admin, ALICE_ID, "Sagemcom") == ("a_risque", True)
    assert requirements.judge_head(hers, me, kinds=(), top=10) == 1
    assert fit_of(admin, ALICE_ID, "Sagemcom") == ("ok", True)

    # Une offre qu'elle a ajoutée à la main, très bien notée, avec son texte : son texte est le
    # sien, il ne part ni vers un modèle ni dans le journal du worker (docs/TENANCY.md § 9).
    admin.execute(
        "insert into public.opportunity (space, kind, title, company, location, url, "
        "dedupe_hash, description, source, added_by) values ('internship', 'internship', "
        "'Stage chez un ami', 'Atelier privé', 'Paris, France', 'https://exemple.test/prive', "
        "'rk-rest-prive', 'Ce que mon ami m''a dit du poste.', 'manual', %s) returning id",
        (ALICE_ID,),
    )
    private_id = admin.fetchone()[0]
    admin.execute(
        "insert into public.opportunity_user (user_id, opportunity_id, score, base_score) "
        "values (%s, %s, 99, 99)",
        (ALICE_ID, private_id),
    )

    # Ce qui reste à lire dans SA tête de classement, borné par le budget du worker.
    rows, head = requirements.fetch_top(hers, kinds=(), top=10)
    assert head == 2 and [r["company"] for r in rows] == ["Acme"]  # Sagemcom est lue
    admin.execute("delete from public.opportunity where id = %s", (private_id,))
    assert requirements.fetch_top(hers, kinds=(), top=10, limit=0)[0] == rows
    admin.execute(
        "update public.opportunity set requirements_checked_at = null where company = 'Sagemcom'"
    )
    rows, head = requirements.fetch_top(hers, kinds=(), top=10, limit=1)
    assert (head, len(rows)) == (2, 1)

    admin.execute(
        "update public.opportunity set requirements = null, requirements_checked_at = null "
        "where company = 'Sagemcom'"
    )
    run(clients, dry_run=False)  # l'annonce a changé : ses faits et les lectures suivent


def test_the_scheduled_run_covers_every_account_not_only_the_owner(admin, clients, capsys):
    """Ce que lance le scan quotidien (GitHub Actions, hors du Mac) : `--all --scheduled`.
    Un profil modifié en base sans passer par l'app (aucun job enfilé) est rattrapé là."""
    import rerank

    client, _client_for = clients
    assert set(rerank.accounts_to_rerank(client)) == {OWNER_ID, ALICE_ID}
    admin.execute("update public.profile set study_level = 'bsc' where user_id = %s", (ALICE_ID,))
    with mock.patch("sys.argv", ["rerank.py", "--all", "--scheduled"]):
        rerank.main()
    assert "sur 2 compte(s)" in capsys.readouterr().out
    assert readings(admin, ALICE_ID)[STAGE]["flags"] == ["niveau:trop-haut"]
    assert "niveau:trop-haut" in readings(admin, OWNER_ID)[STAGE]["flags"]  # lui aussi bachelor


# --------------------------------------------------------------------------- #
# Passe 3 incrémentale (migration 233) : elle doit écrire exactement ce que la passe complète
# écrirait. Preuve : après chaque changement, la passe incrémentale réelle, puis un essai à
# blanc COMPLET (sans empreinte) ne trouve plus rien à écrire, pour aucun compte.
# --------------------------------------------------------------------------- #
def dirty_of(clients, user_id: str) -> list[tuple[str, str | None]] | None:
    import rerank
    from scoring import ranking

    client = clients[1](user_id)
    ranker = ranking.load(client, user_id)
    version = f"{ranker.version}:{ranker.inputs}:{rerank.code_fingerprint()}"
    return rerank.fetch_dirty(client, version)


def full_plan(clients) -> dict:
    report = run(clients, dry_run=True)  # essai à blanc : toujours la passe complète
    return {
        "facts": report.facts,
        "duplicates": (report.duplicates_set, report.duplicates_cleared),
        "accounts": report.accounts,
    }


NOTHING_LEFT = {"facts": 0, "duplicates": (0, 0), "accounts": {OWNER_ID: 0, ALICE_ID: 0}}


def offer_id(admin, company: str) -> str:
    admin.execute("select id from public.opportunity where company = %s", (company,))
    return admin.fetchone()[0]


def test_incremental_needs_nothing_once_everything_is_read(admin, clients):
    if dirty_of(clients, OWNER_ID) is None:
        pytest.skip("migration 233 non appliquée à cette base")
    run(clients, dry_run=False)
    assert dirty_of(clients, OWNER_ID) == []
    assert dirty_of(clients, ALICE_ID) == []
    assert full_plan(clients) == NOTHING_LEFT


def test_a_changed_kept_row_is_read_again_with_its_whole_group(admin, clients):
    if dirty_of(clients, OWNER_ID) is None:
        pytest.skip("migration 233 non appliquée à cette base")
    kept = str(offer_id(admin, "Amazon.com"))
    # Une note d'IA refaite sur la ligne gardée (le worker remet la lecture « à recalculer ») :
    # ses copies en dépendent, la ligne et ses trois copies sont relues, rien d'autre.
    admin.execute(
        "update public.opportunity_user set score = 70, score_reason = 'note 70', "
        "base_score = null, base_reason = null, rank_version = null "
        "where user_id = %s and opportunity_id = %s",
        (OWNER_ID, kept),
    )
    admin.execute(
        "select id::text from public.opportunity where id = %s or duplicate_of = %s", (kept, kept)
    )
    group = {r[0] for r in admin.fetchall()}
    found = dirty_of(clients, OWNER_ID)
    assert len(group) == 4  # la ligne gardée et ses trois copies
    assert {oid for oid, seen in found if seen is not None} == group
    assert {oid for oid, _seen in found} == group
    assert dirty_of(clients, ALICE_ID) == []  # elle ne voit pas cette annonce
    run(clients, dry_run=False, facts=False)
    assert readings(admin, OWNER_ID)[(AMAZON, "Amazon.com")]["base"] == 70
    assert full_plan(clients) == NOTHING_LEFT


@pytest.mark.parametrize(
    "change",
    [
        # Catalogue : un titre change (faits relus, clé de doublon changée, groupe réélu).
        "update public.opportunity set title = title || ' (2027)' where company = 'Amazon.com'",
        "update public.opportunity set title = replace(title, ' (2027)', '') "
        "where company = 'Amazon.com'",
        # Une copie notée à nouveau par l'IA (lecture remise « à recalculer »).
        "update public.opportunity_user set score = 61, score_reason = 'note 61', "
        "base_score = null, base_reason = null, rank_version = null "
        f"where user_id = '{OWNER_ID}' and opportunity_id = "
        "(select id from public.opportunity where company = 'Amazon Web Services')",
        # Le kanban : une copie suivie, puis plus suivie.
        "insert into public.application (user_id, opportunity_id) select "
        f"'{OWNER_ID}', id from public.opportunity where company = 'Amazon'",
        f"delete from public.application where user_id = '{OWNER_ID}' and opportunity_id = "
        "(select id from public.opportunity where company = 'Amazon')",
        # Une nouvelle copie d'une annonce déjà là (LinkedIn) : élue copie, puis cachée.
        "insert into public.opportunity (space, kind, title, company, location, url, "
        "dedupe_hash, source, scraped_at) values ('internship', 'internship', "
        "'Software Engineering Intern', 'Snap Inc.', 'Dublin, County Dublin, Ireland', "
        "'https://jobs.example/rk-snap-copy', 'rk-rest-snap-copy', 'linkedin', "
        "'2026-11-30T06:00:00+00:00')",
        # Visibilité : l'annonce de la page carrières Acme réservée au propriétaire, puis rouverte.
        "update public.opportunity set owner_only = true where company = 'Acme'",
        "update public.opportunity set owner_only = false where company = 'Acme'",
        # Le profil d'un compte : sa version change, tout est relu pour lui.
        f"update public.profile set languages = '{{en}}' where user_id = '{OWNER_ID}'",
        f"update public.profile set languages = '{{fr,en}}' where user_id = '{OWNER_ID}'",
    ],
)
def test_after_any_change_incremental_leaves_nothing_for_a_full_pass(admin, clients, change):
    if dirty_of(clients, OWNER_ID) is None:
        pytest.skip("migration 233 non appliquée à cette base")
    admin.execute(change)
    run(clients, dry_run=False)
    assert full_plan(clients) == NOTHING_LEFT
    # Ce que la passe vient d'écrire a changé de contexte : relu une fois, rien n'y change,
    # empreinte posée — puis plus rien à relire.
    again = run(clients, dry_run=False)
    assert again.accounts == {OWNER_ID: 0, ALICE_ID: 0}
    assert dirty_of(clients, OWNER_ID) == [] and dirty_of(clients, ALICE_ID) == []


def test_the_duplicate_election_is_skipped_when_nothing_it_reads_moved(admin, clients):
    import rerank

    client = clients[0]
    if rerank._rpc_or_none(client, "kairo_cluster_digest", {"p_code": "x"}) is None:
        pytest.skip("migration 233 non appliquée à cette base")
    run(clients, dry_run=False)
    with mock.patch.object(rerank, "plan_duplicates", side_effect=AssertionError("relu")):
        assert rerank.refresh_duplicates(client, dry_run=False) == (0, 0)
    # Une annonce perd son texte : ce que lit l'élection a bougé, elle est refaite.
    admin.execute("update public.opportunity set description = null where company = 'Snap'")
    with mock.patch.object(rerank, "plan_duplicates", wraps=rerank.plan_duplicates) as plan:
        rerank.refresh_duplicates(client, dry_run=False)
    assert plan.call_count == 1
    admin.execute("update public.opportunity set description = %s where company = 'Snap'", (TEXT,))
    run(clients, dry_run=False)
    assert full_plan(clients) == NOTHING_LEFT


class _Broken:
    """Un client dont les raccourcis de la 233 tombent en panne (délai dépassé)."""

    def __init__(self, client) -> None:
        self._client = client

    def rpc(self, name: str, params: dict):
        if name in {"kairo_rank_dirty", "kairo_cluster_digest", "kairo_rank_seal"}:
            raise RuntimeError("57014: canceling statement due to statement timeout")
        return self._client.rpc(name, params)

    def __getattr__(self, name: str):
        return getattr(self._client, name)


def test_a_shortcut_that_fails_gives_the_full_pass_not_a_failed_one(admin, clients, capsys):
    import rerank

    if dirty_of(clients, OWNER_ID) is None:
        pytest.skip("migration 233 non appliquée à cette base")
    admin.execute(
        "update public.opportunity set title = title || ' (2027)' where company = 'Amazon.com'"
    )
    client, client_for = clients
    rerank.run(
        _Broken(client),
        [OWNER_ID, ALICE_ID],
        client_for=lambda user_id: _Broken(client_for(user_id)),
        log=lambda _m: None,
        dry_run=False,
    )
    assert "passe complète" in capsys.readouterr().out
    assert full_plan(clients) == NOTHING_LEFT


def test_a_raw_profile_change_under_the_same_version_is_read_again(admin, clients):
    """« EEA » et « EU » donnent la même version (profil normalisé), mais l'éligibilité lit
    parfois le brut : l'empreinte des entrées brutes fait tout relire pour ce compte."""
    from scoring import ranking

    if dirty_of(clients, OWNER_ID) is None:
        pytest.skip("migration 233 non appliquée à cette base")
    run(clients, dry_run=False)
    run(clients, dry_run=False)
    assert dirty_of(clients, OWNER_ID) == []
    client = clients[1](OWNER_ID)
    before = ranking.load(client, OWNER_ID)
    admin.execute(
        "update public.profile set work_countries = array_replace(work_countries, 'EU', 'EEA') "
        "where user_id = %s",
        (OWNER_ID,),
    )
    after = ranking.load(client, OWNER_ID)
    assert after.version == before.version and after.inputs != before.inputs
    assert dirty_of(clients, OWNER_ID)  # tout le compte, pas rien
    assert dirty_of(clients, ALICE_ID) == []
    run(clients, dry_run=False)
    assert full_plan(clients) == NOTHING_LEFT
