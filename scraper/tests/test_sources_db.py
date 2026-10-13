"""Tests SQL — migrations 095 (registre des sources, suivi), 096 (clé d'annonce) et 097
(réconciliation des offres ajoutées à la main).

Prouvé sous le rôle `authenticated` avec les claims d'un JWT (jamais en service-role, qui
ne voit pas la RLS), à deux comptes. Le cas réel du 12/10/2026 : quatre offres Millennium
ajoutées à la main avec des adresses https://campusjobs.mlp.com/careers/job/<id>, que le
connecteur Eightfold collecte ensuite.

Ignoré sans KAIRO_TEST_DB_URL (jamais la prod) — voir tests/pg/embedded.sh. Tout se joue
dans une transaction annulée à la fin.
"""

from __future__ import annotations

import os
import uuid

import pytest

from tests.pgtenancy import (
    OWNER_ID,
    add_offer,
    as_admin,
    as_anon,
    as_owner,
    as_service,
    as_user,
    make_user,
    note,
)
from tests.url_key_cases import URL_KEY_CASES

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")

ALICE = "alice@example.com"
BOB = "bob@example.com"
# Les quatre annonces du cas réel (identifiants Eightfold de Millennium).
MLP_IDS = ["755957778850", "755957962398", "755957819719", "755957819151"]


def mlp_url(posting: str) -> str:
    return f"https://campusjobs.mlp.com/careers/job/{posting}"


@pytest.fixture
def db():
    psycopg = pytest.importorskip("psycopg")
    conn = psycopg.connect(DB_URL)
    conn.autocommit = False
    yield conn
    conn.rollback()
    conn.close()


@pytest.fixture
def cur(db):
    return db.cursor()


def refused(cur, sql: str, params: tuple = ()) -> bool:
    """Vrai si la requête échoue OU ne touche aucune ligne (RLS)."""
    cur.execute("savepoint attempt")
    try:
        cur.execute(sql, params)
        blocked = cur.rowcount == 0
    except Exception:  # noqa: BLE001 — n'importe quel refus de la base
        blocked = True
    cur.execute("rollback to savepoint attempt")
    return blocked


def catalogue_offer(cur, **cols) -> str:
    """Une offre du catalogue, écrite comme l'ingestion (service_role, sans compte)."""
    as_admin(cur)
    return add_offer(cur, **cols)


def add_board(cur, company: str = "Millennium", **cols) -> str:
    as_admin(cur)
    row = {
        "provider": "eightfold",
        "slug": f"board-{uuid.uuid4().hex[:8]}",
        "company": company,
        "params": '{"host": "campusjobs.mlp.com", "domain": "mlp.com"}',
        **cols,
    }
    cur.execute(
        f"insert into public.source_registry ({', '.join(row)}) "
        f"values ({', '.join(['%s'] * len(row))}) returning id::text",
        list(row.values()),
    )
    return cur.fetchone()[0]


def add_private(cur, user_id: str, url: str, title: str = "Stage ajouté à la main") -> tuple[str, str]:
    """Une offre ajoutée à la main PAR le compte (sous sa RLS), suivie au kanban avec une
    note et une ligne de journal. Rend (offre, candidature)."""
    as_user(cur, user_id)
    offer = str(uuid.uuid4())
    cur.execute(
        "insert into public.opportunity (id, dedupe_hash, title, company, source, url) "
        "values (%s, %s, %s, 'Millennium', 'custom:manual', %s)",
        (offer, f"h-{offer}", title, url),
    )
    cur.execute(
        "insert into public.application (opportunity_id, status, notes) "
        "values (%s, 'applied', 'relancer lundi') returning id::text",
        (offer,),
    )
    application = cur.fetchone()[0]
    cur.execute(
        "insert into public.activity (application_id, type, content) values (%s, 'note', %s)",
        (application, "Ajouté à la main dans Candidaté."),
    )
    return offer, application


def reconcile(cur, *, apply: bool, user: str | None = None) -> list[tuple]:
    as_service(cur)
    cur.execute(
        "select private_id::text, catalogue_id::text, account::text, action "
        "from public.kairo_reconcile_private_offers(%s, %s)",
        (user, apply),
    )
    return cur.fetchall()


# --------------------------------------------------------------------------- #
# 096 — clé d'annonce
# --------------------------------------------------------------------------- #
@pytest.mark.parametrize(("url", "key"), URL_KEY_CASES)
def test_the_same_posting_has_the_same_key_under_all_its_addresses(cur, url, key) -> None:
    cur.execute("select public.kairo_url_key(%s)", (url,))
    assert cur.fetchone()[0] == key


def test_two_different_postings_never_share_a_key(cur) -> None:
    """Une clé trop large relierait une offre privée à la mauvaise offre du catalogue."""
    pairs = [
        ("https://example.com/careers/job/2026/a", "https://example.com/careers/job/2026/b"),
        ("https://example.com/jobs?ref=1", "https://example.com/jobs?ref=2"),
        ("https://example.com/job?id=1&src=a", "https://example.com/job?id=2&src=a"),
        (mlp_url("755957778850"), mlp_url("755957962398")),
        (mlp_url("755957778850"), "https://jobs.other.com/careers/job/755957778850"),
        (
            "https://nvidia.wd5.myworkdayjobs.com/NVIDIAExternalCareerSite/job/A/X_JR1",
            "https://nvidia.wd5.myworkdayjobs.com/NVIDIAExternalCareerSite/job/A/X_JR2",
        ),
    ]
    for one, other in pairs:
        cur.execute("select public.kairo_url_key(%s) <> public.kairo_url_key(%s)", (one, other))
        assert cur.fetchone()[0] is True, (one, other)


def catalogue_by_url(cur, urls: list[str]) -> dict[str, str]:
    as_service(cur)
    cur.execute("select url, id::text from public.kairo_catalogue_by_url(%s)", (urls,))
    return dict(cur.fetchall())


def test_ingestion_finds_a_catalogue_offer_under_another_address_form(cur) -> None:
    """105 : l'ingestion retrouve une offre par sa clé d'annonce quand ni l'empreinte ni
    l'adresse exacte ne la retrouvent (board Greenhouse → site de l'entreprise)."""
    alice = make_user(cur, ALICE)
    old_form = catalogue_offer(
        cur, source="ats:greenhouse:janestreet", url="https://job-boards.greenhouse.io/janestreet/jobs/8632723002"
    )
    add_private(cur, alice, "https://www.janestreet.com/join-jane-street/position/8632723002/")
    new_form = "https://www.janestreet.com/join-jane-street/apply/8632723002?gh_jid=8632723002"
    unknown = "https://www.janestreet.com/join-jane-street/apply/1111111111?gh_jid=1111111111"

    # L'offre du catalogue, jamais l'offre privée d'un compte ; rien pour une annonce inconnue.
    assert catalogue_by_url(cur, [new_form, unknown]) == {new_form: old_form}


def test_ingestion_lookup_prefers_the_visible_career_page_row(cur) -> None:
    key_url = "https://boards.greenhouse.io/acme/jobs/7000000002"
    copy = catalogue_offer(cur, source="linkedin", url=key_url)
    direct = catalogue_offer(cur, source="ats:greenhouse:acme", url="https://job-boards.greenhouse.io/acme/jobs/7000000002")
    hidden = catalogue_offer(cur, source="ats:greenhouse:acme", url="https://www.acme.com/jobs?gh_jid=7000000002")
    as_admin(cur)
    cur.execute("update public.opportunity set duplicate_of = %s where id = %s", (direct, hidden))
    cur.execute("update public.opportunity set scraped_at = now() + interval '1 day' where id in (%s, %s)", (copy, hidden))

    assert catalogue_by_url(cur, [key_url]) == {key_url: direct}


def test_only_the_ingestion_looks_offers_up_by_url(cur) -> None:
    alice = make_user(cur, ALICE)
    as_user(cur, alice)
    assert refused(cur, "select * from public.kairo_catalogue_by_url(array['https://a.example/x'])")
    as_anon(cur)
    assert refused(cur, "select * from public.kairo_catalogue_by_url(array['https://a.example/x'])")


def test_an_offer_without_address_has_no_key(cur) -> None:
    cur.execute("select public.kairo_url_key(null), public.kairo_url_key('  ')")
    assert cur.fetchone() == (None, None)


def test_the_addresses_the_connectors_write_are_their_own_key_family(cur) -> None:
    """Une adresse écrite par un connecteur et celle qu'un compte colle depuis le site
    donnent la même clé : c'est ce qui relie l'ajout à la main à l'offre collectée."""
    pairs = [
        (mlp_url("755957778850"), mlp_url("755957778850") + "-titre?domain=mlp.com"),
        (
            "https://www.janestreet.com/join-jane-street/apply/8632723002?gh_jid=8632723002",
            "https://www.janestreet.com/join-jane-street/position/8632723002/",
        ),
    ]
    for written, pasted in pairs:
        cur.execute("select public.kairo_url_key(%s) = public.kairo_url_key(%s)", (written, pasted))
        assert cur.fetchone()[0] is True, (written, pasted)


def test_the_key_is_computed_by_the_base_and_cannot_be_written(cur) -> None:
    offer = catalogue_offer(cur, url=mlp_url("755957778850") + "?domain=mlp.com")
    cur.execute("select url_key from public.opportunity where id = %s", (offer,))
    assert cur.fetchone()[0] == "campusjobs.mlp.com/careers/job/755957778850"
    assert refused(cur, "update public.opportunity set url_key = 'x' where id = %s", (offer,))
    # L'adresse change : la clé suit.
    cur.execute("update public.opportunity set url = %s where id = %s", (mlp_url("1"), offer))
    cur.execute("select url_key from public.opportunity where id = %s", (offer,))
    assert cur.fetchone()[0] == "campusjobs.mlp.com/careers/job/1"


def test_find_offer_by_url_sees_what_the_account_sees(cur) -> None:
    alice, bob = make_user(cur, ALICE), make_user(cur, BOB)
    url = mlp_url("755957778850")

    # Rien au catalogue : chacun ne retrouve que SA propre offre ajoutée à la main.
    mine, _ = add_private(cur, alice, url)
    as_user(cur, alice)
    cur.execute("select public.kairo_find_offer_by_url(%s)::text", (url + "?domain=mlp.com",))
    assert cur.fetchone()[0] == mine
    as_user(cur, bob)
    cur.execute("select public.kairo_find_offer_by_url(%s)::text", (url,))
    assert cur.fetchone()[0] is None  # jamais l'offre privée d'un autre

    # Le catalogue la porte : c'est elle que tout le monde retrouve, avant la sienne.
    catalogue = catalogue_offer(cur, source="ats:eightfold:campusjobs.mlp.com", url=url)
    for account in (alice, bob):
        as_user(cur, account)
        cur.execute("select public.kairo_find_offer_by_url(%s)::text", (url,))
        assert cur.fetchone()[0] == catalogue

    as_anon(cur)
    assert refused(cur, "select public.kairo_find_offer_by_url(%s)", (url,))


def test_find_offer_by_url_prefers_the_career_page_over_a_copy(cur) -> None:
    """Le propriétaire voit les deux : c'est l'offre de la page carrière qu'il retrouve."""
    copy = catalogue_offer(cur, source="linkedin", url="https://boards.greenhouse.io/acme/jobs/7000000001")
    direct = catalogue_offer(
        cur, source="ats:greenhouse:acme", url="https://job-boards.greenhouse.io/acme/jobs/7000000001"
    )
    as_admin(cur)
    cur.execute("update public.opportunity set scraped_at = now() + interval '1 day' where id = %s", (copy,))
    as_owner(cur)
    cur.execute(
        "select public.kairo_find_offer_by_url('https://www.acme.com/jobs?gh_jid=7000000001')::text"
    )
    assert cur.fetchone()[0] == direct


def test_find_offer_by_url_never_reveals_an_owner_only_offer(cur) -> None:
    alice = make_user(cur, ALICE)
    url = "https://www.linkedin.com/jobs/view/4312345678"
    reserved = catalogue_offer(cur, source="linkedin", url=url)
    as_user(cur, alice)
    cur.execute("select public.kairo_find_offer_by_url(%s)", (url,))
    assert cur.fetchone()[0] is None
    as_owner(cur)
    cur.execute("select public.kairo_find_offer_by_url(%s)::text", (url,))
    assert cur.fetchone()[0] == reserved


# --------------------------------------------------------------------------- #
# 097 — réconciliation des offres ajoutées à la main
# --------------------------------------------------------------------------- #
def test_the_four_millennium_offers_join_the_catalogue_without_losing_anything(cur) -> None:
    """Le cas réel : 4 offres ajoutées à la main, suivies, notées ; le connecteur Eightfold
    les collecte ; la candidature, ses notes, son journal et la note passent à l'offre du
    catalogue ; l'offre privée disparaît, sa copie reste au journal des fusions."""
    alice = make_user(cur, ALICE)
    privates = [add_private(cur, alice, mlp_url(posting)) for posting in MLP_IDS]
    as_service(cur)
    for offer, _ in privates:
        note(cur, alice, offer, 81, score_reason="lu sur le titre seul")
    catalogue = {
        posting: catalogue_offer(
            cur, title=f"2027 Quantitative Researcher Intern #{posting}", company="Millennium",
            source="ats:eightfold:campusjobs.mlp.com", url=mlp_url(posting),
            description="Le texte complet de la page carrière.",
        )
        for posting in MLP_IDS
    }

    # Essai à blanc : dit ce qui serait fait, ne change rien.
    planned = reconcile(cur, apply=False)
    assert sorted(row[3] for row in planned) == ["à relier"] * 4
    as_admin(cur)
    cur.execute("select count(*) from public.opportunity where added_by = %s", (alice,))
    assert cur.fetchone()[0] == 4

    done = reconcile(cur, apply=True)
    assert sorted(row[3] for row in done) == ["reliée"] * 4
    assert {row[1] for row in done} == set(catalogue.values())

    as_admin(cur)
    cur.execute("select count(*) from public.opportunity where added_by = %s", (alice,))
    assert cur.fetchone()[0] == 0  # plus de doublon
    for (_, application), posting in zip(privates, MLP_IDS, strict=True):
        cur.execute(
            "select opportunity_id::text, status, notes from public.application where id = %s",
            (application,),
        )
        assert cur.fetchone() == (catalogue[posting], "applied", "relancer lundi")
        cur.execute(
            "select content from public.activity where application_id = %s", (application,)
        )
        journal = [row[0] for row in cur.fetchall()]
        assert "Ajouté à la main dans Candidaté." in journal  # le journal d'avant est là
        assert len(journal) == 2
        assert any("reliée à l'annonce de la page carrière" in line for line in journal)
        cur.execute(
            "select score, score_reason from public.opportunity_user "
            "where user_id = %s and opportunity_id = %s",
            (alice, catalogue[posting]),
        )
        assert cur.fetchone() == (81, "lu sur le titre seul")
    cur.execute(
        "select count(*), bool_and(private_row ->> 'source' = 'custom:manual') "
        "from public.opportunity_merge_log where user_id = %s",
        (alice,),
    )
    assert cur.fetchone() == (4, True)

    # Le compte voit ses 4 cartes, sur les offres du catalogue, avec leur description.
    as_user(cur, alice)
    cur.execute(
        "select count(*) from public.application a join public.my_opportunity o "
        "on o.id = a.opportunity_id where o.description like 'Le texte complet%'"
    )
    assert cur.fetchone()[0] == 4

    # Rejouer ne fait plus rien.
    assert reconcile(cur, apply=True) == []


def test_a_pasted_address_with_title_and_parameters_is_reconciled_too(cur) -> None:
    alice = make_user(cur, ALICE)
    pasted = mlp_url("755957778850") + "-2027-quantitative-researcher-intern-paris?domain=mlp.com"
    _, application = add_private(cur, alice, pasted)
    catalogue = catalogue_offer(cur, source="ats:eightfold:campusjobs.mlp.com", url=mlp_url("755957778850"))

    assert [row[3] for row in reconcile(cur, apply=True)] == ["reliée"]
    as_admin(cur)
    cur.execute("select opportunity_id::text from public.application where id = %s", (application,))
    assert cur.fetchone()[0] == catalogue


def test_each_account_keeps_its_own_application(cur) -> None:
    """Deux comptes ont ajouté la même annonce : chacun retrouve SA candidature sur l'offre
    du catalogue ; `p_user` ne touche que le compte nommé."""
    alice, bob = make_user(cur, ALICE), make_user(cur, BOB)
    url = mlp_url("755957778850")
    _, alice_app = add_private(cur, alice, url)
    bob_offer, bob_app = add_private(cur, bob, url)
    catalogue = catalogue_offer(cur, source="ats:eightfold:campusjobs.mlp.com", url=url)

    assert [row[2] for row in reconcile(cur, apply=True, user=alice)] == [alice]
    as_admin(cur)
    cur.execute("select opportunity_id::text from public.application where id = %s", (bob_app,))
    assert cur.fetchone()[0] == bob_offer  # Bob n'a pas été touché

    reconcile(cur, apply=True)
    as_admin(cur)
    cur.execute(
        "select id::text, user_id::text from public.application where opportunity_id = %s",
        (catalogue,),
    )
    assert sorted(cur.fetchall()) == sorted([(alice_app, alice), (bob_app, bob)])


def test_a_reading_made_on_the_full_text_wins(cur) -> None:
    alice = make_user(cur, ALICE)
    url = mlp_url("755957778850")
    private, _ = add_private(cur, alice, url)
    catalogue = catalogue_offer(cur, source="ats:eightfold:campusjobs.mlp.com", url=url)
    as_service(cur)
    note(cur, alice, private, 40, score_reason="titre seul")
    note(cur, alice, catalogue, 88, score_reason="texte complet")

    reconcile(cur, apply=True)
    as_admin(cur)
    cur.execute(
        "select opportunity_id::text, score from public.opportunity_user where user_id = %s", (alice,)
    )
    assert cur.fetchall() == [(catalogue, 88)]


def test_an_offer_already_tracked_in_the_catalogue_is_left_alone(cur) -> None:
    """Deux candidatures (une sur chaque offre) ne se fusionnent pas toutes seules."""
    alice = make_user(cur, ALICE)
    url = mlp_url("755957778850")
    private, application = add_private(cur, alice, url)
    catalogue = catalogue_offer(cur, source="ats:eightfold:campusjobs.mlp.com", url=url)
    as_user(cur, alice)
    cur.execute(
        "insert into public.application (opportunity_id, status) values (%s, 'saved')", (catalogue,)
    )

    rows = reconcile(cur, apply=True)
    assert [row[3] for row in rows] == ["laissée : le compte suit déjà les deux offres"]
    as_admin(cur)
    cur.execute("select opportunity_id::text from public.application where id = %s", (application,))
    assert cur.fetchone()[0] == private


def test_an_offer_the_account_cannot_see_is_never_linked(cur) -> None:
    """Reprise LinkedIn (réservée au propriétaire) : l'offre privée d'un autre compte reste
    privée ; celle du propriétaire, qui voit la reprise, est reliée."""
    alice = make_user(cur, ALICE)
    url = "https://www.linkedin.com/jobs/view/4312345678"
    add_private(cur, alice, url)
    add_private(cur, OWNER_ID, "https://fr.linkedin.com/jobs/view/4312345678")
    catalogue_offer(cur, source="linkedin", url=url)

    rows = reconcile(cur, apply=True)
    assert [(row[2], row[3]) for row in rows] == [(OWNER_ID, "reliée")]


def test_a_hidden_copy_leads_to_the_row_kept_by_the_duplicate_key(cur) -> None:
    """Les deux clés cohabitent : `url_key` reconnaît l'annonce, `duplicate_of` (091, la clé
    de doublons du classement) mène à la ligne gardée. Un compte qui a collé l'adresse
    LinkedIn retrouve sa candidature sur l'offre de la page carrière."""
    alice = make_user(cur, ALICE)
    linkedin = "https://www.linkedin.com/jobs/view/4312345678"
    _, alice_app = add_private(cur, alice, linkedin)
    _, owner_app = add_private(cur, OWNER_ID, "https://fr.linkedin.com/jobs/view/4312345678")
    direct = catalogue_offer(cur, source="ats:eightfold:campusjobs.mlp.com", url=mlp_url("755957778850"))
    copy = catalogue_offer(cur, source="linkedin", url=linkedin)
    as_admin(cur)
    cur.execute("update public.opportunity set duplicate_of = %s where id = %s", (direct, copy))

    rows = reconcile(cur, apply=True)
    assert sorted((row[2], row[1], row[3]) for row in rows) == sorted(
        [(alice, direct, "reliée"), (OWNER_ID, direct, "reliée")]
    )
    as_admin(cur)
    cur.execute(
        "select opportunity_id::text from public.application where id in (%s, %s)",
        (alice_app, owner_app),
    )
    assert {row[0] for row in cur.fetchall()} == {direct}

    # Et l'ajout à la main du propriétaire retrouve la ligne gardée, pas la copie cachée.
    as_owner(cur)
    cur.execute("select public.kairo_find_offer_by_url(%s)::text", (linkedin,))
    assert cur.fetchone()[0] == direct


def test_only_the_service_role_reconciles(cur) -> None:
    alice = make_user(cur, ALICE)
    as_user(cur, alice)
    assert refused(cur, "select * from public.kairo_reconcile_private_offers(null, true)")
    assert refused(cur, "select * from public.opportunity_merge_log")
    as_anon(cur)
    assert refused(cur, "select * from public.kairo_reconcile_private_offers(null, false)")


# --------------------------------------------------------------------------- #
# 095 — registre, entreprises suivies, demandes d'ajout
# --------------------------------------------------------------------------- #
def test_any_account_reads_the_registry_and_none_writes_it(cur) -> None:
    alice = make_user(cur, ALICE)
    board = add_board(cur)
    as_user(cur, alice)
    cur.execute("select company, provider, status from public.source_registry where id = %s", (board,))
    assert cur.fetchone() == ("Millennium", "eightfold", "active")
    # Le détail technique et l'erreur brute d'un scan ne sortent pas.
    assert refused(cur, "select params from public.source_registry")
    assert refused(cur, "select last_error from public.source_registry")
    assert refused(cur, "select careers_url from public.source_registry")  # l'adresse collée par un autre
    assert refused(
        cur,
        "insert into public.source_registry (provider, slug, company) values ('workday', 'x/y', 'X')",
    )
    assert refused(cur, "update public.source_registry set status = 'paused' where id = %s", (board,))
    assert refused(cur, "delete from public.source_registry where id = %s", (board,))
    as_anon(cur)
    assert refused(cur, "select company from public.source_registry")


def test_a_board_is_registered_once(cur) -> None:
    add_board(cur, slug="campusjobs.mlp.com")
    assert refused(
        cur,
        "insert into public.source_registry (provider, slug, company) "
        "values ('eightfold', 'campusjobs.mlp.com', 'Doublon')",
    )


def test_an_account_follows_companies_for_itself_only(cur) -> None:
    alice, bob = make_user(cur, ALICE), make_user(cur, BOB)
    board = add_board(cur)
    as_user(cur, alice)
    cur.execute("insert into public.company_follow (registry_id) values (%s)", (board,))
    cur.execute("select user_id::text from public.company_follow")
    assert cur.fetchall() == [(alice,)]

    as_user(cur, bob)
    cur.execute("select count(*) from public.company_follow")
    assert cur.fetchone()[0] == 0  # Bob ne voit pas ce qu'Alice suit
    assert refused(
        cur, "insert into public.company_follow (user_id, registry_id) values (%s, %s)", (alice, board)
    )
    assert refused(cur, "delete from public.company_follow where user_id = %s", (alice,))

    as_user(cur, alice)
    cur.execute("delete from public.company_follow where registry_id = %s", (board,))
    assert cur.rowcount == 1


def test_an_account_files_a_request_and_cannot_decide_it(cur) -> None:
    alice, bob = make_user(cur, ALICE), make_user(cur, BOB)
    as_user(cur, alice)
    cur.execute(
        "insert into public.source_request (url) values (%s) returning id::text, status, user_id::text",
        ("https://campusjobs.mlp.com/careers",),
    )
    request, status, user_id = cur.fetchone()
    assert (status, user_id) == ("pending", alice)

    # Ni verdict écrit d'avance, ni adresse hors https, ni demande au nom d'un autre.
    assert refused(
        cur,
        "insert into public.source_request (url, status) values ('https://a.example/jobs', 'accepted')",
    )
    assert refused(cur, "insert into public.source_request (url) values ('http://a.example/jobs')")
    assert refused(cur, "insert into public.source_request (url) values ('file:///etc/passwd')")
    assert refused(
        cur,
        "insert into public.source_request (url, user_id) values ('https://a.example/jobs', %s)",
        (bob,),
    )
    assert refused(cur, "update public.source_request set status = 'accepted' where id = %s", (request,))
    # Ni date choisie : la file est traitée par ancienneté, une demande antidatée passerait devant.
    assert refused(
        cur,
        "insert into public.source_request (url, created_at) values ('https://a.example/jobs', '2020-01-01')",
    )

    as_user(cur, bob)
    cur.execute("select count(*) from public.source_request")
    assert cur.fetchone()[0] == 0  # les demandes d'Alice ne se lisent pas


def test_a_request_awaiting_manual_review_stays_readable_and_frees_its_slot(cur) -> None:
    alice = make_user(cur, ALICE)
    as_user(cur, alice)
    cur.execute(
        "insert into public.source_request (url) values ('https://careers.example.com/jobs') returning id::text"
    )
    request = cur.fetchone()[0]
    assert refused(cur, "update public.source_request set status = 'review' where id = %s", (request,))
    as_service(cur)
    cur.execute(
        "update public.source_request set status = 'review', reason = 'à vérifier à la main' where id = %s",
        (request,),
    )
    as_user(cur, alice)
    cur.execute("select status, reason from public.source_request where id = %s", (request,))
    assert cur.fetchone() == ("review", "à vérifier à la main")


def test_ten_pending_requests_at_most_per_account(cur) -> None:
    alice, bob = make_user(cur, ALICE), make_user(cur, BOB)
    as_user(cur, alice)
    for index in range(10):
        cur.execute(
            "insert into public.source_request (url) values (%s)", (f"https://a.example/jobs/{index}",)
        )
    assert refused(cur, "insert into public.source_request (url) values ('https://a.example/jobs/11')")
    as_user(cur, bob)  # le plafond est par compte
    cur.execute("insert into public.source_request (url) values ('https://b.example/jobs')")
    assert cur.rowcount == 1

    # Une demande en vérification à la main occupe toujours sa place ; refusée, elle la libère.
    as_service(cur)
    cur.execute(
        "update public.source_request set status = 'review' where user_id = %s and url like %s",
        (alice, "%/0"),
    )
    as_user(cur, alice)
    assert refused(cur, "insert into public.source_request (url) values ('https://a.example/jobs/12')")
    as_service(cur)
    cur.execute(
        "update public.source_request set status = 'rejected', reason = 'plateforme non reconnue' "
        "where user_id = %s and url like %s",
        (alice, "%/0"),
    )
    as_user(cur, alice)
    cur.execute("insert into public.source_request (url) values ('https://a.example/jobs/12')")
    assert cur.rowcount == 1


def test_deleting_an_account_removes_its_follows_and_requests(cur) -> None:
    alice = make_user(cur, ALICE)
    board = add_board(cur)
    as_user(cur, alice)
    cur.execute("insert into public.company_follow (registry_id) values (%s)", (board,))
    cur.execute("insert into public.source_request (url) values ('https://a.example/jobs')")
    as_admin(cur)
    cur.execute("delete from auth.users where id = %s", (alice,))
    cur.execute(
        "select (select count(*) from public.company_follow), "
        "(select count(*) from public.source_request), "
        "(select count(*) from public.source_registry where id = %s)",
        (board,),
    )
    assert cur.fetchone() == (0, 0, 1)  # le registre, partagé, reste


def test_a_request_may_carry_the_company_name_the_account_gives(cur) -> None:
    alice = make_user(cur, ALICE)
    as_user(cur, alice)
    cur.execute(
        "insert into public.source_request (url, company) values (%s, 'Citadel') returning company",
        ("https://www.citadel.com/careers/",),
    )
    assert cur.fetchone()[0] == "Citadel"
    assert refused(
        cur,
        "insert into public.source_request (url, company) values ('https://a.example/x', %s)",
        ("x" * 121,),
    )


def test_requests_are_rate_limited_per_account(cur) -> None:
    """La cadence de la route (migration 071) connaît l'action `source_request`."""
    alice = make_user(cur, ALICE)
    as_user(cur, alice)
    cur.execute("select allowed from public.rate_limit_hit('source_request')")
    assert cur.fetchone()[0] is True


# --------------------------------------------------------------------------- #
# Catalogue public (070) : les sources des nouveaux connecteurs sont ouvertes
# --------------------------------------------------------------------------- #
@pytest.mark.parametrize(
    "source",
    [
        "ats:eightfold:campusjobs.mlp.com",
        "ats:eightfold:apply.careers.microsoft.com",
        "ats:workday:nvidia/NVIDIAExternalCareerSite",
        "ats:oracle:jpmc/CX_1001",
        "ats:janestreet:open-roles",
        # Étape B
        "ats:jibe:careers.sig.com",
        "ats:avature:careers.twosigma.com",
        "ats:talnet:morganstanley.tal.net/1",
        "ats:amazon:amazon.jobs",
        "ats:deshaw:deshaw.com",
        "ats:gresearch:gresearch.com",
        "ats:socgen:careers.societegenerale.com",
        "ats:google:google.com/careers",
        "ats:apple:jobs.apple.com",
    ],
)
def test_offers_from_the_new_connectors_are_visible_to_every_account(cur, source) -> None:
    alice = make_user(cur, ALICE)
    offer = catalogue_offer(cur, source=source, url=f"https://example.com/{uuid.uuid4()}")
    as_admin(cur)
    cur.execute("select owner_only from public.opportunity where id = %s", (offer,))
    assert cur.fetchone()[0] is False
    as_user(cur, alice)
    cur.execute("select count(*) from public.my_opportunity where id = %s", (offer,))
    assert cur.fetchone()[0] == 1


def test_a_linkedin_copy_stays_owner_only_next_to_the_direct_offer(cur) -> None:
    """La reprise LinkedIn d'une annonce collectée en direct reste réservée au propriétaire."""
    alice = make_user(cur, ALICE)
    direct = catalogue_offer(cur, source="ats:eightfold:campusjobs.mlp.com", url=mlp_url("1"))
    copy = catalogue_offer(cur, source="linkedin", url="https://www.linkedin.com/jobs/view/1")
    as_user(cur, alice)
    cur.execute("select id::text from public.my_opportunity where id in (%s, %s)", (direct, copy))
    assert cur.fetchall() == [(direct,)]


# --------------------------------------------------------------------------- #
# 106 — source réservée au propriétaire (drapeau par source du registre)
# --------------------------------------------------------------------------- #
def reserved_board(cur, **cols) -> tuple[str, str]:
    """Un board du registre réservé au propriétaire ; rend (id, source de ses offres)."""
    slug = f"reserved-{uuid.uuid4().hex[:8]}.example.com"
    board = add_board(cur, company="Banque Réservée", provider="socgen", slug=slug,
                      params="{}", owner_only=True, **cols)
    return board, f"ats:socgen:{slug}"


def visible_to(cur, user_id: str, offer: str) -> bool:
    as_user(cur, user_id)
    cur.execute("select count(*) from public.my_opportunity where id = %s", (offer,))
    return cur.fetchone()[0] == 1


def test_offers_of_a_reserved_source_are_never_shown_to_another_account(cur) -> None:
    """Une page carrière dont les conditions interdisent la reprise : collectée pour le
    propriétaire seul. Sa source reste `ats:*` ; c'est le registre qui la dit réservée."""
    alice = make_user(cur, ALICE)
    _, source = reserved_board(cur)
    reserved = catalogue_offer(cur, source=source, url=f"https://example.com/{uuid.uuid4()}")
    open_one = catalogue_offer(cur, source="ats:greenhouse:acme",
                               url=f"https://example.com/{uuid.uuid4()}")

    assert not visible_to(cur, alice, reserved)
    assert visible_to(cur, alice, open_one)  # les autres pages carrières restent ouvertes
    as_owner(cur)
    cur.execute("select count(*) from public.my_opportunity where id = %s", (reserved,))
    assert cur.fetchone()[0] == 1


def test_no_write_can_open_an_offer_of_a_reserved_source(cur) -> None:
    """Même en service_role, même en écrivant le drapeau à faux : la base le repose."""
    alice = make_user(cur, ALICE)
    _, source = reserved_board(cur)
    offer = catalogue_offer(cur, source=source, url=f"https://example.com/{uuid.uuid4()}")

    as_service(cur)
    cur.execute("update public.opportunity set owner_only = false where id = %s", (offer,))
    cur.execute(
        "update public.opportunity set title = 'Stage (retouché)', owner_only = false where id = %s",
        (offer,),
    )
    as_admin(cur)
    cur.execute("select owner_only from public.opportunity where id = %s", (offer,))
    assert cur.fetchone()[0] is True
    assert not visible_to(cur, alice, offer)


def test_reserving_a_source_closes_the_offers_it_already_has(cur) -> None:
    """La décision peut venir après la collecte : les offres déjà là se ferment aussitôt."""
    alice = make_user(cur, ALICE)
    slug = f"late-{uuid.uuid4().hex[:8]}.example.com"
    board = add_board(cur, company="Décidée Plus Tard", provider="gresearch", slug=slug, params="{}")
    offer = catalogue_offer(cur, source=f"ats:gresearch:{slug}",
                            url=f"https://example.com/{uuid.uuid4()}")
    assert visible_to(cur, alice, offer)

    as_service(cur)
    cur.execute("update public.source_registry set owner_only = true where id = %s", (board,))
    assert not visible_to(cur, alice, offer)


def test_reopening_a_reserved_source_leaves_its_text_behind(cur) -> None:
    """Rouvrir est un acte explicite. Les offres redeviennent visibles, mais ce qui a été lu
    pendant la réserve — texte, exigences, faits dérivés et leurs citations — ne les suit pas."""
    alice = make_user(cur, ALICE)
    board, source = reserved_board(cur)
    offer = catalogue_offer(cur, source=source, description="Le texte lu pendant la réserve.",
                            url=f"https://example.com/{uuid.uuid4()}")
    as_admin(cur)
    cur.execute(
        "update public.opportunity set signals = %s::jsonb, requirements = %s::jsonb where id = %s",
        ('{"quote": "lu pendant la réserve"}', '{"items": []}', offer),
    )

    as_service(cur)
    cur.execute("update public.source_registry set owner_only = false where id = %s", (board,))

    assert visible_to(cur, alice, offer)
    as_admin(cur)
    cur.execute(
        "select description, requirements, signals from public.opportunity where id = %s", (offer,)
    )
    assert cur.fetchone() == (None, None, None)


def test_a_reserved_source_is_not_listed_to_other_accounts(cur) -> None:
    """Le registre est lu par tous les comptes (« Entreprises suivies ») : une source
    réservée n'y paraît que pour le propriétaire."""
    alice = make_user(cur, ALICE)
    board, _ = reserved_board(cur)
    open_board = add_board(cur, company="Ouverte")

    as_user(cur, alice)
    cur.execute("select id::text from public.source_registry where id in (%s, %s)", (board, open_board))
    assert [row[0] for row in cur.fetchall()] == [open_board]
    as_owner(cur)
    cur.execute("select count(*) from public.source_registry where id = %s", (board,))
    assert cur.fetchone()[0] == 1


def test_an_account_cannot_reserve_or_open_a_source(cur) -> None:
    alice = make_user(cur, ALICE)
    board, _ = reserved_board(cur)
    open_board = add_board(cur, company="Ouverte")
    as_user(cur, alice)
    assert refused(cur, "update public.source_registry set owner_only = false where id = %s", (board,))
    assert refused(cur, "update public.source_registry set owner_only = true where id = %s", (open_board,))


def test_the_ingestion_can_ask_whether_a_source_is_closed(cur) -> None:
    """Le garde-fou de l'ingestion : elle n'écrit les offres d'une source réservée que si
    la base la dit fermée."""
    _, source = reserved_board(cur)
    as_service(cur)
    cur.execute("select public.kairo_source_is_public(%s), public.kairo_source_is_public(%s), "
                "public.kairo_source_is_public(%s)", (source, "ats:greenhouse:acme", "linkedin"))
    assert cur.fetchone() == (False, True, False)


def test_touching_an_open_registry_line_never_reopens_an_offer_closed_by_hand(cur) -> None:
    """Une offre d'une source ouverte peut être fermée à la main (070). La synchronisation du
    registre réécrit ses lignes — `owner_only` compris, à faux — sans que rien n'ait changé :
    l'offre doit rester fermée, et garder son texte."""
    alice = make_user(cur, ALICE)
    slug = f"acme-{uuid.uuid4().hex[:8]}"
    board = add_board(cur, company="Acme", provider="greenhouse", slug=slug, params="{}")
    offer = catalogue_offer(cur, source=f"ats:greenhouse:{slug}", description="Le texte.",
                            url=f"https://example.com/{uuid.uuid4()}")
    as_admin(cur)
    cur.execute("update public.opportunity set owner_only = true where id = %s", (offer,))

    as_service(cur)
    cur.execute(
        "update public.source_registry set owner_only = false, careers_url = 'https://acme.example' "
        "where id = %s",
        (board,),
    )
    add_board(cur, company="Autre", provider="greenhouse", slug=f"autre-{uuid.uuid4().hex[:8]}",
              params="{}")

    as_admin(cur)
    cur.execute("select owner_only, description from public.opportunity where id = %s", (offer,))
    assert cur.fetchone() == (True, "Le texte.")
    assert not visible_to(cur, alice, offer)


def test_a_reserved_registry_line_cannot_be_deleted(cur) -> None:
    """Supprimer la ligne ferait disparaître la réserve : ses offres redeviendraient des pages
    carrières ouvertes. Il faut d'abord la rouvrir, explicitement."""
    board, source = reserved_board(cur)
    offer = catalogue_offer(cur, source=source, url=f"https://example.com/{uuid.uuid4()}")
    as_service(cur)
    assert refused(cur, "delete from public.source_registry where id = %s", (board,))
    as_admin(cur)
    cur.execute("select owner_only from public.opportunity where id = %s", (offer,))
    assert cur.fetchone()[0] is True


def test_a_reserved_registry_line_cannot_be_renamed(cur) -> None:
    """La réserve tient à la clé de la source (`ats:<fournisseur>:<board>`). Changer cette clé
    laisserait derrière elle des offres qui ne sont plus couvertes : refusé tant que la ligne
    est réservée."""
    board, source = reserved_board(cur)
    offer = catalogue_offer(cur, source=source, url=f"https://example.com/{uuid.uuid4()}")
    as_service(cur)
    assert refused(cur, "update public.source_registry set slug = 'ailleurs.example.com' where id = %s", (board,))
    assert refused(cur, "update public.source_registry set provider = 'gresearch' where id = %s", (board,))
    as_admin(cur)
    cur.execute("select owner_only from public.opportunity where id = %s", (offer,))
    assert cur.fetchone()[0] is True
