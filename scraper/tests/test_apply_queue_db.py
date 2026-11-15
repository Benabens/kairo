"""Tests SQL de la file à candidater (migration 199, décisions de Ben du 04/11/2026).

- l'Inbox ne masque jamais une offre parce que le compte a postulé dans la firme : elle la
  MARQUE (`inbox_view` › `standing`) ; seule sortie : une candidature à CETTE offre ;
- un drapeau seulement avec une règle sourcée et vérifiée (`company_apply_policy`) ;
- la firme = nom normalisé + alias EXPLICITES (catalogue `company_alias` ∪ Réseau du compte) ;
- catalogue partagé : lecture pour tous (règles vérifiées seulement), écriture par le service ;
  verrou `paywall` ; deux comptes ne se voient pas ;
- `inbox_queue` (MCP) : pagination par curseur stable, filtres.

Les critères de fin de Ben, rejoués sur une donnée locale : les offres JPMorgan restent dans
l'Inbox du propriétaire, marquées « déjà candidaté (1, 14/10, test en attente) », sans drapeau ;
une offre HRT porte le drapeau rouge avec la phrase de ses annonces.

Ignoré sans KAIRO_TEST_DB_URL (jamais la prod) — voir tests/pg/embedded.sh. Tout se joue dans
une transaction annulée à la fin.
"""

from __future__ import annotations

import json
import os

import pytest

from tests.pgtenancy import OWNER_ID, add_offer, as_admin, as_service, as_user, make_user, note

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")

HRT_QUOTE = "We do not allow multiple applications."
TODAY = "2026-11-04"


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
    cur = db.cursor()
    as_admin(cur)
    cur.execute("set local timezone = 'UTC'")
    return cur


def refused(db, do, *, why: str) -> None:
    import psycopg

    with pytest.raises(psycopg.Error, match=why), db.transaction():
        do(db.cursor())


def aliases(cur, rows: list[tuple[str, str]]) -> None:
    as_admin(cur)
    for alias, firm in rows:
        cur.execute(
            "insert into public.company_alias (match_key, alias, firm_key, firm_name)"
            " values ('', %s, '', %s)"
            " on conflict (match_key) do nothing",
            (alias, firm),
        )


def apply(
    cur, user: str, opp: str, *, step: str, applied: str | None, status: str = "applied"
) -> str:
    as_admin(cur)
    cur.execute(
        "insert into public.application (user_id, opportunity_id, status, current_step, applied_at)"
        " values (%s, %s, %s, %s, %s) returning id",
        (user, opp, status, step, applied),
    )
    return str(cur.fetchone()[0])


def view(cur, user: str, *, limit: int = 120) -> dict:
    as_user(cur, user)
    cur.execute(
        "select public.inbox_view(p_space => 'internship', p_today => %s::date,"
        " p_last_visit => '2026-01-01'::timestamptz,"
        " p_tiers => array['top','great','good','fair','weak'],"
        " p_offset => 0, p_limit => %s)",
        (TODAY, limit),
    )
    return cur.fetchone()[0]


def standing(cur, user: str, ids: list[str]) -> dict:
    as_user(cur, user)
    cur.execute("select public.inbox_standing(%s::uuid[], %s::date)", (ids, TODAY))
    return cur.fetchone()[0]


# --------------------------------------------------------------------------------------------
# Les critères de Ben
# --------------------------------------------------------------------------------------------


def test_jpmorgan_reste_dans_l_inbox_marque_sans_drapeau(cur):
    aliases(
        cur,
        [
            ("JPMorgan", "JPMorgan"),
            ("JPMorganChase", "JPMorgan"),
            ("JPMorgan Chase & Co.", "JPMorgan"),
            ("J.P. Morgan", "JPMorgan"),
        ],
    )
    as_service(cur)
    applied_to = add_offer(
        cur,
        "Software Engineer Program",
        "JPMorgan Chase & Co.",
        url="https://jpmc.fa.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_1001/job/210776172",
    )
    live = [
        add_offer(
            cur, f"Quant Research Intern {i}", name, url=f"https://www.linkedin.com/jobs/view/{i}"
        )
        for i, name in enumerate(["JPMorganChase", "J.P. Morgan", "JPMorgan", "JPMorganChase"])
    ]
    for opp in [applied_to, *live]:
        note(cur, OWNER_ID, opp, 80)
    apply(cur, OWNER_ID, applied_to, step="oa", applied="2026-10-14", status="interview")

    out = view(cur, OWNER_ID)
    rows = {r["id"] for r in out["rows"]}
    assert set(live) <= rows, "les offres JPMorgan vivantes restent dans l'Inbox"
    assert applied_to not in rows, "seule la candidature à CETTE offre la sort de l'Inbox"
    for opp in live:
        s = out["standing"][opp]
        assert s["appliedCompany"] == {
            "count": 1,
            "lastOn": "2026-10-14",
            "lastStep": "oa",
            "lastTitle": "Software Engineer Program",
        }
        assert s["flag"] is None, "sans règle sourcée, aucun drapeau"


def test_hrt_porte_le_drapeau_rouge_avec_sa_phrase(cur):
    aliases(
        cur, [("Hudson River Trading", "Hudson River Trading"), ("HRT", "Hudson River Trading")]
    )
    as_service(cur)
    text = f"About the role. {HRT_QUOTE} Please apply to the ONE role you are most interested in."
    posting = add_offer(
        cur,
        "Algorithm Developer",
        "Hudson River Trading",
        description=text,
        url="https://boards.greenhouse.io/wehrtyou/jobs/8052050",
        source="ats:greenhouse:wehrtyou",
        apply_limit=1,
        apply_limit_quote=HRT_QUOTE,
    )
    other = add_offer(
        cur,
        "Software Engineer Intern",
        "HRT",
        source="ats:greenhouse:wehrtyou",
        url="https://boards.greenhouse.io/wehrtyou/jobs/1",
    )
    for opp in (posting, other):
        note(cur, OWNER_ID, opp, 90)
    rules = [
        {
            "firm_name": "Hudson River Trading",
            "rule": "limit",
            "max_applications": 1,
            "scope": "firm",
            "source_quote": HRT_QUOTE,
            "source_url": "https://boards.greenhouse.io/wehrtyou/jobs/8052050",
            "source_kind": "posting",
            "opportunity_id": posting,
            "verified": True,
        }
    ]
    cur.execute("select public.company_apply_policy_sync_postings(%s::jsonb)", (json.dumps(rules),))
    # Avant toute candidature : la règle existe, mais rien n'est atteint — aucun drapeau.
    assert standing(cur, OWNER_ID, [other])[other]["flag"] is None
    apply(cur, OWNER_ID, posting, step="sent", applied="2026-10-20")
    flag = standing(cur, OWNER_ID, [other])[other]["flag"]
    assert flag == {
        "kind": "limit",
        "count": 1,
        "max": 1,
        "until": None,
        "months": None,
        "quote": HRT_QUOTE,
        "url": "https://boards.greenhouse.io/wehrtyou/jobs/8052050",
        "source": "posting",
    }


# --------------------------------------------------------------------------------------------
# Règles : statut, date, délai de la personne
# --------------------------------------------------------------------------------------------


def put(cur, **rule) -> None:
    as_service(cur)
    row = {
        "scope": "firm",
        "source_url": "https://example.com/faq",
        "source_kind": "careers",
        "verified": True,
        **rule,
    }
    cur.execute("select public.company_apply_policy_put(%s::jsonb)", (json.dumps([row]),))


def test_le_drapeau_suit_le_statut_et_la_date(cur):
    alice = make_user(cur, "alice@example.org")
    as_service(cur)
    a, b = add_offer(cur, "Trader", "Optiq"), add_offer(cur, "Trader", "Optiq")
    put(
        cur,
        firm_name="Optiq",
        rule="after_rejection",
        cooldown="P6M",
        scope="post",
        source_quote="You may not reapply to the same role within 6 months of a rejection.",
    )
    app = apply(cur, alice, a, step="sent", applied="2026-06-01")
    # En cours : pas de refus, pas de délai.
    assert standing(cur, alice, [b])[b]["flag"] is None
    as_admin(cur)
    cur.execute(
        "update public.application set current_step = 'rejected', status = 'rejected'"
        " where id = %s",
        (app,),
    )
    cur.execute(
        "insert into public.application_event (application_id, user_id, step, occurred_at, source)"
        " values (%s, %s, 'rejected', '2026-07-10T09:00:00Z', 'manual')",
        (app, alice),
    )
    flag = standing(cur, alice, [b])[b]["flag"]
    assert flag["kind"] == "wait" and flag["until"] == "2027-01-10"
    # Délai écoulé : plus de drapeau.
    as_user(cur, alice)
    cur.execute("select public.inbox_standing(%s::uuid[], '2027-01-10'::date)", ([b],))
    assert cur.fetchone()[0][b]["flag"] is None
    # Le délai noté par la personne prime pour elle (0 mois : aucun délai).
    cur.execute("select public.company_reapply_set('Optiq', 0, null)")
    assert standing(cur, alice, [b])[b]["flag"] is None


def test_test_non_fait_ne_declenche_rien_test_passe_si(cur):
    alice = make_user(cur, "alice@example.org")
    as_service(cur)
    a, b = add_offer(cur, "Quant Intern", "Optiq"), add_offer(cur, "Quant Intern", "Optiq")
    put(
        cur,
        firm_name="Optiq",
        rule="after_test",
        cooldown="P8M",
        source_quote="If you completed an online assessment in the past 8 months, you can't apply.",
    )
    app = apply(cur, alice, a, step="oa", applied="2026-10-01", status="interview")
    assert standing(cur, alice, [b])[b]["flag"] is None, "test reçu, pas encore fait"
    as_admin(cur)
    cur.execute(
        "insert into public.application_event (application_id, user_id, step, occurred_at, source)"
        " values (%s, %s, 'oa_done', '2026-10-05T09:00:00Z', 'manual')",
        (app, alice),
    )
    assert standing(cur, alice, [b])[b]["flag"]["until"] == "2027-06-05"


def test_une_regle_sans_phrase_verifiee_n_existe_pas(cur, db):
    alice = make_user(cur, "alice@example.org")
    as_service(cur)
    a, b = add_offer(cur, "Analyst", "Brightline"), add_offer(cur, "Analyst", "Brightline")
    put(
        cur,
        firm_name="Brightline",
        rule="limit",
        max_applications=1,
        verified=False,
        source_quote="One application per candidate.",
    )
    apply(cur, alice, a, step="sent", applied="2026-10-01")
    assert standing(cur, alice, [b])[b]["flag"] is None
    as_user(cur, alice)
    cur.execute("select count(*) from public.company_apply_policy where firm_name = 'Brightline'")
    assert cur.fetchone()[0] == 0
    # Une règle sans phrase, ou à l'adresse non https, est refusée par la base.
    for bad in ({"source_quote": ""}, {"source_url": "http://example.com/faq"}):
        refused(
            db,
            lambda c, bad=bad: (
                as_service(c),
                c.execute(
                    "select public.company_apply_policy_put(%s::jsonb)",
                    (
                        json.dumps(
                            [
                                {
                                    "firm_name": "X",
                                    "rule": "limit",
                                    "max_applications": 1,
                                    "source_quote": "Only one.",
                                    "source_url": "https://example.com/x",
                                    "source_kind": "careers",
                                    **bad,
                                }
                            ]
                        ),
                    ),
                ),
            ),
            why="check constraint",
        )


# --------------------------------------------------------------------------------------------
# Catalogue partagé, RLS, paywall, deux comptes
# --------------------------------------------------------------------------------------------


def test_catalogue_lu_par_tous_ecrit_par_le_service(cur, db):
    alice = make_user(cur, "alice@example.org")
    aliases(cur, [("Citadel", "Citadel"), ("Citadel Securities", "Citadel")])
    put(
        cur,
        firm_name="Citadel",
        rule="limit",
        max_applications=1,
        source_quote="Only one application, please.",
    )
    as_user(cur, alice)
    cur.execute("select count(*) from public.company_alias where firm_name = 'Citadel'")
    assert cur.fetchone()[0] == 2
    refused(
        db,
        lambda c: (
            as_user(c, alice),
            c.execute(
                "insert into public.company_alias (match_key, alias, firm_key, firm_name)"
                " values ('', 'X', '', 'Y')"
            ),
        ),
        why="permission denied",
    )
    refused(
        db,
        lambda c: (
            as_user(c, alice),
            c.execute("delete from public.company_apply_policy where firm_name = 'Citadel'"),
        ),
        why="permission denied",
    )
    refused(
        db,
        lambda c: (
            as_user(c, alice),
            c.execute("select public.company_apply_policy_put('[]'::jsonb)"),
        ),
        why="permission denied",
    )
    refused(
        db,
        lambda c: (as_user(c, alice), c.execute("select * from public.company_policy_read")),
        why="permission denied",
    )


def test_sans_abonnement_rien_ne_se_lit(cur):
    bob = make_user(cur, "bob@example.org")
    put(
        cur,
        firm_name="Citadel",
        rule="limit",
        max_applications=1,
        source_quote="Only one application, please.",
    )
    as_admin(cur)
    cur.execute("update public.kairo_config set paywall = true where true")
    as_user(cur, bob)
    cur.execute("select count(*) from public.company_apply_policy")
    assert cur.fetchone()[0] == 0
    cur.execute("select count(*) from public.company_alias")
    assert cur.fetchone()[0] == 0


def test_deux_comptes_chacun_ses_candidatures_et_son_reseau(cur):
    alice, bob = make_user(cur, "alice@example.org"), make_user(cur, "bob@example.org")
    as_service(cur)
    a, b = add_offer(cur, "Intern", "Orion Trading"), add_offer(cur, "Intern", "Orion Markets")
    apply(cur, alice, a, step="sent", applied="2026-10-01")
    # Le Réseau d'Alice réunit les deux noms ; pas celui de Bob.
    as_user(cur, alice)
    cur.execute("insert into reseau.organization (name) values ('Orion Trading') returning id")
    org = cur.fetchone()[0]
    cur.execute(
        "insert into reseau.organization_alias (organization_id, alias)"
        " values (%s, 'Orion Markets')",
        (org,),
    )
    assert standing(cur, alice, [b])[b]["appliedCompany"]["count"] == 1
    assert standing(cur, bob, [b])[b]["appliedCompany"] is None
    apply(cur, bob, b, step="sent", applied="2026-10-02")
    assert standing(cur, bob, [a])[a]["appliedCompany"] is None, (
        "Orion Trading ≠ Orion Markets sans alias"
    )


def test_les_groupes_d_alias_reunissent_catalogue_et_reseau(cur):
    alice = make_user(cur, "alice@example.org")
    aliases(cur, [("ByteDance", "ByteDance"), ("TikTok", "ByteDance")])
    as_user(cur, alice)
    cur.execute("insert into reseau.organization (name) values ('TikTok') returning id")
    org = cur.fetchone()[0]
    cur.execute(
        "insert into reseau.organization_alias (organization_id, alias) values (%s, 'TikTok Shop')",
        (org,),
    )
    cur.execute("select keys from public.company_alias_groups() where 'tiktok' = any(keys)")
    assert cur.fetchone()[0] == ["bytedance", "tiktok", "tiktok shop"]


# --------------------------------------------------------------------------------------------
# inbox_queue (MCP) : curseur stable, filtres
# --------------------------------------------------------------------------------------------


def queue(cur, user: str, **args) -> dict:
    as_user(cur, user)
    names = ", ".join(f"{k} => %({k})s" for k in args)
    cur.execute(
        f"select public.inbox_queue(p_today => '{TODAY}'::date{', ' if names else ''}{names})", args
    )
    return cur.fetchone()[0]


def test_inbox_queue_pagine_par_curseur_sans_trou_ni_doublon(cur):
    alice = make_user(cur, "alice@example.org")
    as_service(cur)
    ids = []
    for i in range(23):
        opp = add_offer(
            cur, f"Intern {i}", f"Firm {i % 5}", scraped_at=f"2026-10-{1 + i % 9:02d}T08:00:00Z"
        )
        note(
            cur,
            alice,
            opp,
            50 + (i % 4) * 10,
            score_reason="[heuristique] repli" if i % 6 == 0 else "lu",
        )
        ids.append(opp)
    tracked = ids[0]
    apply(cur, alice, tracked, step="wishlist", applied=None, status="saved")
    full = queue(cur, alice, p_limit=200)
    assert full["next_cursor"] is None
    order = [r["id"] for r in full["rows"]]
    assert tracked not in order and len(order) == 22
    seen, cursor = [], None
    for _ in range(10):
        page = queue(cur, alice, p_limit=4, p_cursor=cursor)
        seen += [r["id"] for r in page["rows"]]
        cursor = page["next_cursor"]
        if cursor is None:
            break
    assert seen == order
    # Une offre notée entre deux pages ne fait ni sauter ni répéter une ligne déjà passée.
    first = queue(cur, alice, p_limit=4)
    as_service(cur)
    late = add_offer(cur, "Late Intern", "Firm 9")
    note(cur, alice, late, 99)
    rest = queue(cur, alice, p_limit=200, p_cursor=first["next_cursor"])
    assert [r["id"] for r in rest["rows"]] == order[4:]


def test_inbox_queue_filtre_par_firme_alias_compris_et_peut_ecarter_les_firmes_candidatees(cur):
    alice = make_user(cur, "alice@example.org")
    aliases(cur, [("JPMorgan", "JPMorgan"), ("JPMorganChase", "JPMorgan")])
    as_service(cur)
    jpm = add_offer(cur, "Quant Intern", "JPMorganChase")
    done = add_offer(cur, "SEP", "JPMorgan")
    other = add_offer(cur, "Intern", "Nimbus")
    for opp in (jpm, done, other):
        note(cur, alice, opp, 70)
    apply(cur, alice, done, step="oa", applied="2026-10-14", status="interview")
    by_firm = queue(cur, alice, p_company="JPMorgan")
    assert [r["id"] for r in by_firm["rows"]] == [jpm]
    assert by_firm["rows"][0]["standing"]["appliedCompany"]["count"] == 1
    assert {r["id"] for r in queue(cur, alice)["rows"]} == {jpm, other}
    assert {r["id"] for r in queue(cur, alice, p_include_applied=False)["rows"]} == {other}


def test_adresse_directe_jamais_l_agregateur_quand_la_copie_est_connue(cur):
    # Les reprises LinkedIn sont réservées au propriétaire (catalogue public, 070) : son compte.
    as_service(cur)
    direct = add_offer(
        cur,
        "SWE Intern",
        "Acme",
        url="https://acme.wd5.myworkdayjobs.com/x/job/1",
        source="ats:workday:acme",
    )
    copy = add_offer(
        cur,
        "SWE Intern",
        "Acme",
        url="https://www.linkedin.com/jobs/view/1",
        source="linkedin",
        duplicate_of=direct,
    )
    alone = add_offer(
        cur, "Analyst", "Acme", url="https://www.linkedin.com/jobs/view/2", source="linkedin"
    )
    out = standing(cur, OWNER_ID, [copy, alone, direct])
    assert out[copy]["apply"] == {
        "url": "https://acme.wd5.myworkdayjobs.com/x/job/1",
        "via": "catalogue",
        "platform": "workday",
        "accountRequired": True,
    }
    assert out[alone]["apply"] == {
        "url": None,
        "via": None,
        "platform": None,
        "accountRequired": False,
    }
    assert out[direct]["apply"]["via"] == "direct"


def test_une_candidature_sort_toutes_les_copies_du_meme_groupe(cur):
    as_service(cur)
    root = add_offer(
        cur,
        "Software Engineering Internship - San Francisco",
        "Samsara",
        url="https://www.samsara.com/company/careers/1",
    )
    copies = [
        add_offer(
            cur,
            f"Software Engineering Internship - {city}",
            "Samsara",
            url=f"https://www.indeed.com/viewjob?jk={i}",
            source="indeed",
            duplicate_of=root,
        )
        for i, city in enumerate(("San Francisco", "New York", "Jersey City"), 1)
    ]
    for opp in [root, *copies]:
        note(cur, OWNER_ID, opp, 92)
    apply(cur, OWNER_ID, copies[0], step="sent", applied="2026-11-04")
    ids = {row["id"] for row in view(cur, OWNER_ID)["rows"]}
    assert not ids.intersection({root, *copies})


def test_regle_declaree_par_la_personne_est_immediate_et_isolee(cur):
    other = make_user(cur, "declared-rule-other@example.test")
    as_service(cur)
    offer = add_offer(
        cur, "ML Engineer Intern", "IMC", url="https://job-boards.greenhouse.io/imc/jobs/1"
    )
    as_user(cur, OWNER_ID)
    cur.execute(
        "select public.company_apply_rule_set"
        "('IMC', 'limite_atteinte', null, 'Deux refus : je m’arrête')"
    )
    mine = standing(cur, OWNER_ID, [offer])[offer]["flag"]
    assert (
        mine["kind"] == "limit"
        and mine["source"] == "person"
        and mine["quote"] == "Deux refus : je m’arrête"
    )
    assert standing(cur, other, [offer])[offer]["flag"] is None


def test_apple_demande_un_compte_et_le_formulaire_peut_signaler_une_video(cur):
    as_service(cur)
    offer = add_offer(
        cur,
        "Services Engineering Intern",
        "Apple",
        url="https://jobs.apple.com/en-us/details/200123456/services-engineering",
    )
    cur.execute(
        "update public.opportunity set form_flags = array['video_required'] where id = %s", (offer,)
    )
    got = standing(cur, OWNER_ID, [offer])[offer]
    assert got["apply"]["platform"] == "apple" and got["apply"]["accountRequired"] is True
    assert got["badges"]["videoRequired"] is True
