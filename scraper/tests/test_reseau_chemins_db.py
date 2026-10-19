"""Tests SQL des Chemins vers une entreprise (migrations 145 à 148, brief de Ben du 20/10).

Chaque lien porte sa preuve (la base refuse un lien sans elle) ; ce qu'un contact est pour
toi n'est dit que par toi ; ton parcours et ton carnet sont à toi seul (deux comptes) ;
l'import ne touche jamais une décision de la personne et ne reconnaît un contact que par
identité stricte ; une entreprise se reconnaît par alias EXPLICITES — jamais par ressemblance.

Base de répétition (tests/pg/embedded.sh), une transaction annulée par test.
Ignoré sans KAIRO_TEST_DB_URL.
"""

from __future__ import annotations

import json
import os
import uuid

import pytest

from tests.pgtenancy import as_admin, as_anon, as_user, make_user

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")


@pytest.fixture
def db():
    psycopg = pytest.importorskip("psycopg")
    conn = psycopg.connect(DB_URL)
    conn.autocommit = False
    yield conn
    conn.rollback()
    conn.close()


@pytest.fixture
def people(db) -> tuple[str, str]:
    cur = db.cursor()
    as_admin(cur)
    return make_user(cur, "alice@example.org"), make_user(cur, "bob@example.org")


def refused(db, do, *, why: str) -> None:
    import psycopg

    with pytest.raises(psycopg.Error, match=why), db.transaction():
        do(db.cursor())


def person(cur, first: str, last: str | None = None, **cols) -> str:
    names = ["slug", "first_name", "last_name", *cols]
    values = [f"{first}-{uuid.uuid4().hex[:6]}".lower(), first, last, *cols.values()]
    cur.execute(
        f"insert into reseau.person ({', '.join(names)}) values "
        f"({', '.join(['%s'] * len(names))}) returning id",
        values,
    )
    return str(cur.fetchone()[0])


def org(cur, name: str, kind: str = "entreprise") -> str:
    cur.execute(
        "insert into reseau.organization (name, kind) values (%s, %s) returning id", (name, kind)
    )
    return str(cur.fetchone()[0])


def works(cur, person_id: str, org_id: str, relation: str = "current", **cols) -> dict:
    names = ["person_id", "org_id", "relation_kind", *cols]
    cur.execute(
        f"insert into reseau.person_organization ({', '.join(names)}) values "
        f"({', '.join(['%s'] * len(names))})"
        " returning source_kind, source_ref",
        [person_id, org_id, relation, *cols.values()],
    )
    kind, ref = cur.fetchone()
    return {"source_kind": kind, "source_ref": ref}


def carnet_import(
    cur, rows: list[dict], source: str = "linkedin", import_id: str | None = None
) -> dict:
    cur.execute(
        "select public.reseau_carnet_import(%s, %s, %s::jsonb)",
        (source, import_id or str(uuid.uuid4()), json.dumps(rows)),
    )
    return cur.fetchone()[0]


ROW = {
    "first_name": "Marc",
    "last_name": "Dupont",
    "full_name": "Marc Dupont",
    "email": None,
    "linkedin_url": "https://www.linkedin.com/in/marcdupont",
    "company": "Optiver",
    "position": "Trader",
    "connected_on": "2024-03-12",
}


# --------------------------------------------------------------------------- #
# 145 — preuves
# --------------------------------------------------------------------------- #
def test_un_lien_porte_sa_preuve_la_base_la_pose_quand_le_code_ne_la_donne_pas(db, people):
    alice, _ = people
    cur = db.cursor()
    as_user(cur, alice)
    paul, optiver = person(cur, "Paul"), org(cur, "Optiver")
    # Le code en prod n'écrit pas source_kind : une citation → note de la Capture, sinon saisie.
    assert works(cur, paul, optiver, evidence="Paul bosse chez Optiver") == {
        "source_kind": "note_capture",
        "source_ref": None,
    }
    assert works(cur, paul, org(cur, "Jane Street"), "past") == {
        "source_kind": "saisie",
        "source_ref": None,
    }


def test_la_base_refuse_un_lien_sans_preuve(db, people):
    alice, _ = people
    cur = db.cursor()
    as_user(cur, alice)
    paul, optiver = person(cur, "Paul"), org(cur, "Optiver")
    refused(
        db,
        lambda c: works(c, paul, optiver, source_kind="note_capture"),
        why="person_organization_proof_check",
    )
    refused(
        db,
        lambda c: works(c, paul, optiver, source_kind="import_linkedin"),
        why="person_organization_proof_check",
    )
    refused(
        db,
        lambda c: works(c, paul, optiver, source_kind="devine"),
        why="person_organization_source_kind_check",
    )
    assert (
        works(c := db.cursor(), paul, optiver, source_kind="import_linkedin", source_ref="lot-1")[
            "source_kind"
        ]
        == "import_linkedin"
    )
    del c


def test_ce_qu_un_contact_est_pour_toi_liste_fermee_tes_mots_bornes(db, people):
    alice, _ = people
    cur = db.cursor()
    as_user(cur, alice)
    lea = person(cur, "Léa", tie_kind="famille", tie_label="sœur")
    cur.execute("select tie_kind, tie_label from reseau.person where id = %s", (lea,))
    assert cur.fetchone() == ("famille", "sœur")
    refused(db, lambda c: person(c, "X", tie_kind="religion"), why="person_tie_check")
    refused(
        db, lambda c: person(c, "Y", tie_kind="ami", tie_label="x" * 61), why="person_tie_check"
    )


def test_personnes_liees_une_paire_une_fois_jamais_soi_meme_jamais_le_contact_d_un_autre(
    db, people
):
    alice, bob = people
    cur = db.cursor()
    as_user(cur, bob)
    bob_person = person(cur, "Bob")
    as_user(cur, alice)
    lea, sab = person(cur, "Léa"), person(cur, "Sabrina")
    cur.execute(
        "insert into reseau.person_link (person_a, person_b, kind, how) values (%s, %s, 'ami', '  "
        "amies de fac ') returning how, source_kind",
        (lea, sab),
    )
    assert cur.fetchone() == ("amies de fac", "saisie")
    refused(
        db,
        lambda c: c.execute(
            "insert into reseau.person_link (person_a, person_b) values (%s, %s)", (sab, lea)
        ),
        why="person_link_pair_idx",
    )
    refused(
        db,
        lambda c: c.execute(
            "insert into reseau.person_link (person_a, person_b) values (%s, %s)", (lea, lea)
        ),
        why="person_link_shape_check",
    )
    refused(
        db,
        lambda c: c.execute(
            "insert into reseau.person_link (person_a, person_b, kind) values (%s, %s, 'cousin')",
            (lea, person(c, "Noé")),
        ),
        why="person_link_shape_check",
    )
    refused(
        db,
        lambda c: c.execute(
            "insert into reseau.person_link (person_a, person_b) values (%s, %s)", (lea, bob_person)
        ),
        why="contact inconnu",
    )


# --------------------------------------------------------------------------- #
# 146 — ton parcours
# --------------------------------------------------------------------------- #
def test_ton_parcours_est_a_toi_seul(db, people):
    alice, bob = people
    cur = db.cursor()
    as_user(cur, alice)
    epfl = org(cur, "EPFL", "école")
    cur.execute("insert into reseau.person_group (name) values ('EEIF') returning id")
    eeif = cur.fetchone()[0]
    cur.execute(
        "insert into reseau.self_tie (organization_id, relation) values (%s, 'current')", (epfl,)
    )
    cur.execute("insert into reseau.self_tie (group_id) values (%s)", (eeif,))
    cur.execute(
        "insert into reseau.self_tie (city) values ('  Strasbourg ') returning city, city_key"
    )
    assert cur.fetchone() == ("Strasbourg", "strasbourg")
    refused(
        db,
        lambda c: c.execute("insert into reseau.self_tie (city) values ('strasbourg')"),
        why="self_tie_city_idx",
    )
    refused(
        db,
        lambda c: c.execute(
            "insert into reseau.self_tie (organization_id) values (%s)", (org(c, "HEC", "école"),)
        ),
        why="self_tie_relation_check",
    )
    refused(
        db,
        lambda c: c.execute(
            "insert into reseau.self_tie (organization_id, relation, city) values (%s, 'past', "
            "'Lyon')",
            (epfl,),
        ),
        why="self_tie_one_thing",
    )

    as_user(cur, bob)
    cur.execute("select count(*) from reseau.self_tie")
    assert cur.fetchone()[0] == 0
    cur.execute("delete from reseau.self_tie")
    assert cur.rowcount == 0
    # Ni l'école ni le groupe d'Alice ne peuvent entrer dans le parcours de Bob.
    refused(
        db,
        lambda c: c.execute(
            "insert into reseau.self_tie (organization_id, relation) values (%s, 'past')", (epfl,)
        ),
        why="organisation inconnue",
    )
    refused(
        db,
        lambda c: c.execute("insert into reseau.self_tie (group_id) values (%s)", (eeif,)),
        why="groupe inconnu",
    )
    refused(
        db,
        lambda c: c.execute(
            "insert into reseau.self_tie (owner_id, city) values (%s, 'Lyon')", (alice,)
        ),
        why="row-level security",
    )


# --------------------------------------------------------------------------- #
# 147 — le carnet
# --------------------------------------------------------------------------- #
def test_import_ecrit_le_lot_et_le_reimport_ne_touche_pas_tes_decisions(db, people):
    alice, _ = people
    cur = db.cursor()
    as_user(cur, alice)
    assert carnet_import(
        cur,
        [
            ROW,
            {
                **ROW,
                "full_name": "Léa Martin",
                "first_name": "Léa",
                "last_name": "Martin",
                "linkedin_url": None,
                "company": "QRT",
            },
        ],
    ) == {
        "inserted": 2,
        "updated": 0,
        "linked": 0,
    }
    cur.execute(
        "update reseau.carnet_entry set dismissed = true, dismissed_company_keys = '{x}' where "
        "full_name = 'Marc Dupont'"
    )
    # LinkedIn dit maintenant que Marc est chez QRT : la ligne se met à jour, « Ignorer » reste.
    assert carnet_import(
        cur, [{**ROW, "company": "Qube Research & Technologies", "position": None}]
    ) == {"inserted": 0, "updated": 1, "linked": 0}
    cur.execute(
        "select company, company_key, position, dismissed, dismissed_company_keys, "
        "connected_on::text from reseau.carnet_entry where full_name = 'Marc Dupont'"
    )
    assert cur.fetchone() == (
        "Qube Research & Technologies",
        "qube research technologies",
        None,
        True,
        ["x"],
        "2024-03-12",
    )


def test_deux_lignes_du_meme_lot_qui_designent_la_meme_personne_n_en_font_qu_une(db, people):
    alice, _ = people
    cur = db.cursor()
    as_user(cur, alice)
    a = {**ROW, "linkedin_url": None, "full_name": "Léa Martin", "company": "QRT"}
    b = {**a, "full_name": "Lea  MARTIN"}
    assert carnet_import(cur, [a, b])["inserted"] == 1


def test_le_carnet_est_a_toi_seul_et_ferme_sans_session(db, people):
    alice, bob = people
    cur = db.cursor()
    as_user(cur, alice)
    carnet_import(cur, [ROW])
    as_user(cur, bob)
    cur.execute("select count(*) from reseau.carnet_entry")
    assert cur.fetchone()[0] == 0
    cur.execute("select * from public.reseau_carnet_summary()")
    assert cur.fetchall() == []
    cur.execute("select count(*) from public.reseau_carnet_at(array['optiver'])")
    assert cur.fetchone()[0] == 0
    cur.execute("update reseau.carnet_entry set dismissed = true")
    assert cur.rowcount == 0
    as_anon(cur)
    refused(db, lambda c: carnet_import(c, [ROW]), why="permission denied")
    refused(db, lambda c: c.execute("select * from reseau.carnet_entry"), why="permission denied")


def test_la_base_refuse_un_profil_qui_n_est_pas_linkedin_et_un_lot_trop_gros(db, people):
    alice, _ = people
    cur = db.cursor()
    as_user(cur, alice)
    refused(
        db,
        lambda c: carnet_import(c, [{**ROW, "linkedin_url": "javascript:alert(1)"}]),
        why="carnet_entry_shape_check",
    )
    refused(db, lambda c: carnet_import(c, [ROW] * 2001), why="2 000 lignes")
    refused(db, lambda c: carnet_import(c, [ROW], source="facebook"), why="source inconnue")


def test_identite_stricte_profil_e_mail_ou_nom_et_entreprise_par_alias_un_seul_candidat(db, people):
    alice, _ = people
    cur = db.cursor()
    as_user(cur, alice)
    qrt = org(cur, "QRT")
    cur.execute(
        "insert into reseau.organization_alias (organization_id, alias) values (%s, 'Qube "
        "Research & Technologies')",
        (qrt,),
    )
    by_url = person(cur, "Marc", "Dupont", linkedin_url="linkedin.com/in/MarcDupont/")
    by_mail = person(cur, "Zoé", "K.", email="  ZOE@example.com ")
    sabrina = person(cur, "Sabrina", "Mamoun")
    works(cur, sabrina, qrt)
    # Deux « Jean Cohen » chez QRT : ambigu, aucun n'est reconnu.
    for _ in range(2):
        works(cur, person(cur, "Jean", "Cohen"), qrt)
    # Un homonyme sans l'entreprise n'est pas reconnu.
    person(cur, "Noé", "Lévy")
    out = carnet_import(
        cur,
        [
            ROW,
            {**ROW, "linkedin_url": None, "full_name": "Zoé Kahn", "email": "zoe@example.com"},
            {
                **ROW,
                "linkedin_url": None,
                "full_name": "Sabrina Mamoun",
                "company": "Qube Research & Technologies",
            },
            {**ROW, "linkedin_url": None, "full_name": "Jean Cohen", "company": "QRT"},
            {**ROW, "linkedin_url": None, "full_name": "Noé Lévy", "company": "Optiver"},
        ],
    )
    assert out["linked"] == 3
    cur.execute("select full_name, person_id::text from reseau.carnet_entry order by full_name")
    got = dict(cur.fetchall())
    assert got == {
        "Jean Cohen": None,
        "Marc Dupont": by_url,
        "Noé Lévy": None,
        "Sabrina Mamoun": sabrina,
        "Zoé Kahn": by_mail,
    }


def test_un_lien_deja_pose_n_est_jamais_remplace(db, people):
    alice, _ = people
    cur = db.cursor()
    as_user(cur, alice)
    marc = person(cur, "Marc", "Dupont", linkedin_url="https://www.linkedin.com/in/marcdupont")
    other = person(cur, "Marc", "D.")
    carnet_import(cur, [ROW])
    cur.execute("update reseau.carnet_entry set person_id = %s", (other,))
    carnet_import(cur, [ROW])
    cur.execute("select person_id::text from reseau.carnet_entry")
    assert cur.fetchone()[0] == other != marc


def test_la_recherche_lit_les_personnes_des_entreprises_cibles_et_les_contacts_reconnus(db, people):
    alice, _ = people
    cur = db.cursor()
    as_user(cur, alice)
    paul = person(cur, "Paul", "Martin", email="paul@example.com")
    carnet_import(
        cur,
        [
            ROW,
            {**ROW, "linkedin_url": None, "full_name": "Ana Ruiz", "company": "Jane Street"},
            {
                **ROW,
                "linkedin_url": None,
                "full_name": "Paul Martin",
                "email": "paul@example.com",
                "company": "Citadel",
            },
            {**ROW, "linkedin_url": None, "full_name": "Ignorée", "company": "Optiver"},
        ],
    )
    cur.execute("update reseau.carnet_entry set dismissed = true where full_name = 'Ignorée'")
    cur.execute(
        "select full_name, person_id::text from public.reseau_carnet_at(array['optiver']) order "
        "by full_name"
    )
    assert cur.fetchall() == [("Marc Dupont", None), ("Paul Martin", paul)]


def test_supprimer_un_contact_garde_la_ligne_du_carnet_sans_lien(db, people):
    alice, _ = people
    cur = db.cursor()
    as_user(cur, alice)
    marc = person(cur, "Marc", "Dupont", linkedin_url="https://www.linkedin.com/in/marcdupont")
    carnet_import(cur, [ROW])
    cur.execute("delete from reseau.person where id = %s", (marc,))
    cur.execute("select person_id from reseau.carnet_entry")
    assert cur.fetchone()[0] is None


def test_ignorer_vaut_pour_la_meme_personne_dans_une_autre_source(db, people):
    alice, _ = people
    cur = db.cursor()
    as_user(cur, alice)
    carnet_import(cur, [{**ROW, "email": "marc@example.com"}])
    carnet_import(
        cur, [{**ROW, "linkedin_url": None, "email": "marc@example.com"}], source="google"
    )
    cur.execute("update reseau.carnet_entry set dismissed = true where source = 'linkedin'")
    cur.execute("select count(*) from public.reseau_carnet_at(array['optiver'])")
    assert cur.fetchone()[0] == 0


def test_garder_la_fiche_vaut_pour_toutes_les_lignes_du_contact_et_s_accumule(db, people):
    alice, _ = people
    cur = db.cursor()
    as_user(cur, alice)
    paul = person(cur, "Paul", "Martin", email="paul@example.com")
    carnet_import(
        cur,
        [
            {
                **ROW,
                "linkedin_url": None,
                "full_name": "Paul Martin",
                "email": "paul@example.com",
                "company": "QRT",
            }
        ],
    )
    carnet_import(
        cur,
        [
            {
                **ROW,
                "linkedin_url": None,
                "full_name": "Paul Martin",
                "email": "paul@example.com",
                "company": "QRT",
            }
        ],
        source="google",
    )
    cur.execute("select id from reseau.carnet_entry where source = 'linkedin'")
    entry = cur.fetchone()[0]
    cur.execute("select public.reseau_carnet_keep_fiche(%s)", (entry,))
    cur.execute("update reseau.carnet_entry set company = 'Citadel' where source = 'linkedin'")
    cur.execute("select public.reseau_carnet_keep_fiche(%s)", (entry,))
    cur.execute(
        "select source, dismissed_company_keys from reseau.carnet_entry where person_id = %s "
        "order by source",
        (paul,),
    )
    assert cur.fetchall() == [("google", ["citadel", "qrt"]), ("linkedin", ["citadel", "qrt"])]


def test_garder_la_fiche_d_un_autre_compte_ne_touche_rien(db, people):
    alice, bob = people
    cur = db.cursor()
    as_user(cur, alice)
    carnet_import(cur, [ROW])
    cur.execute("select id from reseau.carnet_entry")
    entry = cur.fetchone()[0]
    as_user(cur, bob)
    cur.execute("select public.reseau_carnet_keep_fiche(%s)", (entry,))
    as_user(cur, alice)
    cur.execute("select dismissed_company_keys from reseau.carnet_entry")
    assert cur.fetchone()[0] == []


# --------------------------------------------------------------------------- #
# 148 — clés d'une entreprise
# --------------------------------------------------------------------------- #
def test_les_cles_d_une_entreprise_passent_par_les_alias_explicites_seulement(db, people):
    alice, bob = people
    cur = db.cursor()
    as_user(cur, alice)
    cur.execute("select * from public.reseau_company_keys('Qube Research & Technologies')")
    assert cur.fetchall() == [("qube research technologies", None, None)]
    qrt = org(cur, "QRT")
    cur.execute("select * from public.reseau_company_keys('Qube Research & Technologies')")
    assert cur.fetchall() == [
        ("qube research technologies", None, None)
    ]  # pas d'alias : rien de rapproché
    cur.execute("select public.reseau_link_company('Qube Research & Technologies', %s)", (qrt,))
    cur.execute(
        "select match_key, organization_id::text, organization_name from "
        "public.reseau_company_keys('Qube Research & Technologies')"
    )
    assert cur.fetchall() == [("qrt", qrt, "QRT"), ("qube research technologies", qrt, "QRT")]
    cur.execute("select count(*) from public.reseau_company_keys('Qube Research')")
    assert cur.fetchone()[0] == 1  # un autre nom, une autre clé : jamais « ressemblant »
    as_user(cur, bob)
    cur.execute(
        "select match_key, organization_id from public.reseau_company_keys('Qube Research & "
        "Technologies')"
    )
    assert cur.fetchall() == [("qube research technologies", None)]
    as_anon(cur)
    refused(
        db,
        lambda c: c.execute("select * from public.reseau_company_keys('QRT')"),
        why="permission denied",
    )
