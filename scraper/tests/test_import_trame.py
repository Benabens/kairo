"""Tests purs du script d'import Trame : filtre du seed de démo, ordre, SQL d'insertion."""

from __future__ import annotations

import import_trame as it


def _snapshot() -> dict[str, list[dict]]:
    # 2 personnes du seed (marc-cohen, lea-perrin), 2 vraies (maire, trader) ;
    # UBS (seed) porte Marc ET un vrai contact ; Pictet (seed) seulement du seed ;
    # « Café du coin » (réelle, hors seed) sans contact.
    return {
        "person": [
            {"id": "p-marc", "owner_id": "o", "slug": "marc-cohen"},
            {"id": "p-lea", "owner_id": "o", "slug": "lea-perrin"},
            {"id": "p-maire", "owner_id": "o", "slug": "maire-de-bougy-villars"},
            {"id": "p-trader", "owner_id": "o", "slug": "trader-croise-au-ski"},
        ],
        "organization": [
            {"id": "org-ubs", "owner_id": "o", "name": "UBS"},
            {"id": "org-pictet", "owner_id": "o", "name": "Pictet"},
            {"id": "org-cafe", "owner_id": "o", "name": "Café du coin"},
        ],
        "person_organization": [
            {"id": "po-1", "owner_id": "o", "person_id": "p-marc", "org_id": "org-ubs"},
            {"id": "po-2", "owner_id": "o", "person_id": "p-lea", "org_id": "org-pictet"},
            {"id": "po-3", "owner_id": "o", "person_id": "p-trader", "org_id": "org-ubs"},
        ],
        "fact": [
            {"id": "f-1", "owner_id": "o", "person_id": "p-marc"},
            {"id": "f-2", "owner_id": "o", "person_id": "p-maire"},
        ],
        "interaction": [
            {"id": "i-1", "owner_id": "o", "person_id": "p-lea"},
            {"id": "i-2", "owner_id": "o", "person_id": "p-trader"},
        ],
        "person_link": [
            {"id": "l-1", "owner_id": "o", "person_a": "p-marc", "person_b": "p-lea"},
            {"id": "l-2", "owner_id": "o", "person_a": "p-marc", "person_b": "p-trader"},
            {"id": "l-3", "owner_id": "o", "person_a": "p-maire", "person_b": "p-trader"},
        ],
        "reminder": [
            {"id": "r-1", "owner_id": "o", "person_id": "p-lea", "fact_id": None},
            {"id": "r-2", "owner_id": "o", "person_id": "p-maire", "fact_id": "f-1"},
            {"id": "r-3", "owner_id": "o", "person_id": "p-trader", "fact_id": None},
        ],
    }


def test_split_seed_keeps_real_rows_and_referenced_orgs() -> None:
    kept, report = it.split_seed(_snapshot())
    assert [p["slug"] for p in kept["person"]] == ["maire-de-bougy-villars", "trader-croise-au-ski"]
    # UBS : du seed mais un vrai contact y est rattaché → gardée ; Pictet : seed seul → laissée ;
    # Café du coin : hors seed, sans contact → gardée.
    assert sorted(o["name"] for o in kept["organization"]) == ["Café du coin", "UBS"]
    assert [r["id"] for r in kept["person_organization"]] == ["po-3"]
    assert [r["id"] for r in kept["fact"]] == ["f-2"]
    assert [r["id"] for r in kept["interaction"]] == ["i-2"]
    assert [r["id"] for r in kept["person_link"]] == ["l-3"]  # l-2 touche une personne du seed
    assert [r["id"] for r in kept["reminder"]] == ["r-2", "r-3"]
    # r-2 pointait un fait d'une personne du seed : référence coupée, pas de FK cassée
    assert kept["reminder"][0]["fact_id"] is None
    assert report["skipped_persons"] == ["lea-perrin", "marc-cohen"]
    assert report["skipped_organizations"] == ["Pictet"]
    assert report["skipped"]["person"] == 2 and report["skipped"]["organization"] == 1


def test_split_seed_without_seed_is_identity() -> None:
    snap = _snapshot()
    for t in snap:
        snap[t] = [r for r in snap[t] if r.get("slug") not in it.SEED_SLUGS]
    snap["person_organization"] = [
        r for r in snap["person_organization"] if r["person_id"] == "p-trader"
    ]
    kept, report = it.split_seed(snap)
    assert len(kept["person"]) == 2
    assert report["skipped_persons"] == []


def test_seed_lists_match_trame_seed_data() -> None:
    assert len(it.SEED_SLUGS) == 28
    assert len(it.SEED_ORG_NAMES) == 9
    assert "ubs" in it.SEED_ORG_NAMES and "marc-cohen" in it.SEED_SLUGS


def test_insert_sql_remaps_owner_and_casts() -> None:
    sql = it._insert_sql("person", ["id", "owner_id", "slug", "tags", "created_at"])
    assert sql.startswith(
        "insert into trame.person (id, owner_id, slug, tags, created_at) values ("
    )
    assert "(select new_owner from trame_owner_map where old_owner = %s::uuid)" in sql
    assert "%s::text[]" in sql and "%s::timestamptz" in sql


def test_import_order_respects_dependencies() -> None:
    order = it.TABLES
    assert order.index("person") < order.index("person_organization")
    assert order.index("organization") < order.index("person_organization")
    assert order.index("fact") < order.index("reminder")
    assert order.index("organization") < order.index("organization_alias")
    assert set(it.COLUMNS) == set(order)
