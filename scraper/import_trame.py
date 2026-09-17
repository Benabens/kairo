"""Pont Kairo ↔ Trame — export des données Trame, import dans le projet Kairo (schéma `trame`).

    uv run python import_trame.py export --trame-env <trame>/app/.env.local
        → output/trame-export-<date>.json (sauvegarde brute, UUID et timestamps
          conservés) + inventaire.

    uv run python import_trame.py import --snapshot output/trame-export-….json \
        --db-url postgresql://… --owner-email abensur.benjamin@gmail.com [--skip-seed] [--dry-run]
        → une seule transaction ; remappage de owner_id via une table temporaire explicite ;
          ordre des dépendances ; vérification des comptes après chaque groupe ;
          rollback au moindre écart (ou toujours avec --dry-run).

Règles (docs/PONT-TRAME.md, brief du 18/09) :
- jamais de fuzzy matching : les alias canoniques (nom de l'organisation) sont créés par le
  trigger de la migration 013, les autres se posent à l'usage depuis Kairo ;
- rien n'est supprimé ni modifié dans le projet Trame source (lecture seule) ;
- le script REFUSE d'importer si le schéma `trame` contient déjà des lignes pour le
  propriétaire cible (pas de fusion silencieuse, pas de suppression) ;
- --skip-seed : laisse derrière le seed de démo (trame/app/scripts/seed.ts + seed-data.ts),
  reconnu par le slug des personnes (SEED_SLUGS) ; une organisation du seed n'est gardée
  que si un vrai contact y est rattaché.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from collections import Counter
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent
OUTPUT_DIR = ROOT / "output"

# Ordre d'import = ordre des dépendances (person et organization d'abord).
TABLES: list[str] = [
    "person",
    "organization",
    "person_organization",
    "fact",
    "interaction",
    "person_link",
    "reminder",
    "organization_alias",
]

# Colonnes importées, avec leur type SQL (cast explicite : les valeurs arrivent en JSON).
# `search_tsv` et `match_key` sont recalculés par les triggers de la migration 013.
COLUMNS: dict[str, dict[str, str]] = {
    "person": {
        "id": "uuid",
        "owner_id": "uuid",
        "slug": "text",
        "first_name": "text",
        "last_name": "text",
        "descriptor": "text",
        "phone": "text",
        "email": "text",
        "linkedin_url": "text",
        "photo_url": "text",
        "birthday": "date",
        "birthday_has_year": "boolean",
        "met_at": "text",
        "met_on": "date",
        "met_context": "text",
        "met_intro_by": "text",
        "location": "text",
        "title": "text",
        "summary": "text",
        "tags": "text[]",
        "last_contact_at": "date",
        "follow_up_every_months": "int",
        "avatar_cluster": "text",
        "created_at": "timestamptz",
        "updated_at": "timestamptz",
    },
    "organization": {
        "id": "uuid",
        "owner_id": "uuid",
        "name": "text",
        "kind": "trame.org_kind",
        "monogram": "text",
        "created_at": "timestamptz",
    },
    "person_organization": {
        "id": "uuid",
        "owner_id": "uuid",
        "person_id": "uuid",
        "org_id": "uuid",
        "role": "text",
        "start_date": "date",
        "end_date": "date",
        "is_primary": "boolean",
        "created_at": "timestamptz",
    },
    "fact": {
        "id": "uuid",
        "owner_id": "uuid",
        "person_id": "uuid",
        "kind": "trame.fact_kind",
        "content": "text",
        "resurface_on": "date",
        "created_at": "timestamptz",
    },
    "interaction": {
        "id": "uuid",
        "owner_id": "uuid",
        "person_id": "uuid",
        "kind": "trame.interaction_kind",
        "title": "text",
        "content": "text",
        "happened_at": "date",
        "created_at": "timestamptz",
    },
    "person_link": {
        "id": "uuid",
        "owner_id": "uuid",
        "person_a": "uuid",
        "person_b": "uuid",
        "how": "text",
        "created_at": "timestamptz",
    },
    "reminder": {
        "id": "uuid",
        "owner_id": "uuid",
        "person_id": "uuid",
        "kind": "trame.reminder_kind",
        "due_date": "date",
        "fact_id": "uuid",
        "suggested_angle": "text",
        "status": "trame.reminder_status",
        "created_at": "timestamptz",
    },
    "organization_alias": {
        "id": "uuid",
        "organization_id": "uuid",
        "owner_id": "uuid",
        "alias": "text",
        "created_at": "timestamptz",
    },
}
IGNORED_COLUMNS = {"search_tsv", "match_key"}

# Seed de démo (trame/app/src/lib/seed-data.ts, inséré par trame/app/scripts/seed.ts) :
# les personnes portent ces slugs, les organisations ces noms.
SEED_SLUGS: frozenset[str] = frozenset(
    {
        "adrien-roux",
        "antoine-favre",
        "camille-monnier",
        "chloe-girard",
        "david-uhlmann",
        "dr-perrin",
        "elena-rossi",
        "elise-chappuis",
        "hugo-baumann",
        "ines-meyer",
        "ines-rochat",
        "julien-berger",
        "karim-benhalima",
        "lea-fontanet",
        "lea-perrin",
        "marc-chappuis",
        "marc-cohen",
        "mathieu-rochat",
        "maxime-rey",
        "nina-schmid",
        "noemie-perret",
        "raphael-blanc",
        "salome-dubois",
        "sarah-blum",
        "sarah-kaufmann",
        "sofia-meier",
        "thomas-weber",
        "victor-lamont",
    }
)
SEED_ORG_NAMES: frozenset[str] = frozenset(
    {
        "ubs",
        "epfl",
        "club finance",
        "forum epfl",
        "pictet",
        "hec lausanne",
        "lombard odier",
        "julius baer",
        "antler",
    }
)


class ImportError_(RuntimeError):
    """Écart détecté pendant l'import : la transaction est annulée."""


# ----------------------------------------------------------------------------- export


def load_env(path: Path) -> dict[str, str]:
    env: dict[str, str] = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        m = re.match(r"^([A-Za-z_][A-Za-z0-9_]*)=(.*)$", line.strip())
        if m:
            env[m.group(1)] = m.group(2).strip().strip('"').strip("'")
    return env


def project_ref(url: str) -> str:
    return url.split("//", 1)[-1].split(".", 1)[0]


def fetch_all(client: Any, table: str, page: int = 1000) -> list[dict]:
    rows: list[dict] = []
    offset = 0
    while True:
        res = client.table(table).select("*").order("id").range(offset, offset + page - 1).execute()
        chunk = list(res.data or [])
        rows.extend(chunk)
        if len(chunk) < page:
            return rows
        offset += page


def inventory(tables: dict[str, list[dict]]) -> list[str]:
    """Lignes du compte-rendu : comptes, propriétaires, fenêtre de création, seed vs réel."""
    lines: list[str] = []
    for t in TABLES:
        rows = tables.get(t)
        if rows is None:
            lines.append(f"  {t:21} —   (table absente de la source)")
            continue
        owners = Counter(str(r.get("owner_id")) for r in rows)
        created = sorted(str(r.get("created_at") or "")[:10] for r in rows if r.get("created_at"))
        window = f"{created[0]} → {created[-1]}" if created else "—"
        lines.append(f"  {t:21} {len(rows):4}   propriétaires={len(owners)}   créées {window}")
    persons = tables.get("person", [])
    seed = [p for p in persons if p.get("slug") in SEED_SLUGS]
    real = [p for p in persons if p.get("slug") not in SEED_SLUGS]
    lines.append(f"  personnes du seed de démo : {len(seed)}  ·  vrais contacts : {len(real)}")
    for p in real:
        lines.append(f"    · {p.get('slug')}  ({str(p.get('created_at') or '')[:10]})")
    return lines


def cmd_export(args: argparse.Namespace) -> None:
    from supabase import create_client

    env = load_env(Path(args.trame_env))
    url, key = env.get("NEXT_PUBLIC_SUPABASE_URL"), env.get("SUPABASE_SERVICE_ROLE_KEY")
    if not url or not key:
        raise SystemExit(
            "NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY manquantes dans le .env Trame."
        )
    client = create_client(url, key)
    tables: dict[str, list[dict]] = {}
    unknown: dict[str, set[str]] = {}
    for t in TABLES:
        try:
            rows = fetch_all(client, t)
        except Exception as exc:  # noqa: BLE001 — table absente (ex. organization_alias) : signalée
            print(f"  ⚠ {t} : lecture impossible ({str(exc)[:80]}) — ignorée")
            continue
        extra = {c for r in rows for c in r} - set(COLUMNS[t]) - IGNORED_COLUMNS
        if extra:
            unknown[t] = extra
        tables[t] = [{k: v for k, v in r.items() if k not in IGNORED_COLUMNS} for r in rows]
    snapshot = {
        "exported_at": datetime.now(UTC).isoformat(timespec="seconds"),
        "source_project": project_ref(url),
        "seed_owner_id": env.get("SEED_OWNER_ID"),
        "tables": tables,
    }
    out = (
        Path(args.out)
        if args.out
        else OUTPUT_DIR / f"trame-export-{datetime.now():%Y%m%d-%H%M%S}.json"
    )
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(
        json.dumps(snapshot, ensure_ascii=False, indent=1, default=str), encoding="utf-8"
    )
    print(f"▸ Trame {project_ref(url)} exporté → {out}")
    print(f"  SEED_OWNER_ID du .env Trame : {env.get('SEED_OWNER_ID') or '—'}")
    print("\n".join(inventory(tables)))
    for t, cols in unknown.items():
        print(f"  ⚠ {t} : colonnes inconnues de l'import, NON copiées : {', '.join(sorted(cols))}")


# ----------------------------------------------------------------------------- seed


def split_seed(tables: dict[str, list[dict]]) -> tuple[dict[str, list[dict]], dict[str, Any]]:
    """Sépare le seed de démo (par slug) des vraies données. Pur, testé."""
    persons = tables.get("person", [])
    seed_pids = {p["id"] for p in persons if p.get("slug") in SEED_SLUGS}
    kept: dict[str, list[dict]] = {}
    kept["person"] = [p for p in persons if p["id"] not in seed_pids]
    kept["person_organization"] = [
        r for r in tables.get("person_organization", []) if r["person_id"] not in seed_pids
    ]
    referenced = {r["org_id"] for r in kept["person_organization"]}
    orgs = tables.get("organization", [])
    kept["organization"] = [
        o
        for o in orgs
        if o["id"] in referenced or str(o.get("name", "")).strip().lower() not in SEED_ORG_NAMES
    ]
    kept_org_ids = {o["id"] for o in kept["organization"]}
    kept["person_organization"] = [
        r for r in kept["person_organization"] if r["org_id"] in kept_org_ids
    ]
    kept["fact"] = [r for r in tables.get("fact", []) if r["person_id"] not in seed_pids]
    kept_fact_ids = {f["id"] for f in kept["fact"]}
    kept["interaction"] = [
        r for r in tables.get("interaction", []) if r["person_id"] not in seed_pids
    ]
    kept["person_link"] = [
        r
        for r in tables.get("person_link", [])
        if r["person_a"] not in seed_pids and r["person_b"] not in seed_pids
    ]
    kept["reminder"] = [
        {**r, "fact_id": r.get("fact_id") if r.get("fact_id") in kept_fact_ids else None}
        for r in tables.get("reminder", [])
        if r["person_id"] not in seed_pids
    ]
    kept["organization_alias"] = [
        r for r in tables.get("organization_alias", []) if r["organization_id"] in kept_org_ids
    ]
    report = {
        "skipped_persons": sorted(p["slug"] for p in persons if p["id"] in seed_pids),
        "skipped_organizations": sorted(o["name"] for o in orgs if o["id"] not in kept_org_ids),
        "skipped": {t: len(tables.get(t, [])) - len(kept.get(t, [])) for t in TABLES},
    }
    return kept, report


# ----------------------------------------------------------------------------- import


def _insert_sql(table: str, present: list[str]) -> str:
    cols = ", ".join(present)
    vals = []
    for c in present:
        if c == "owner_id":
            vals.append("(select new_owner from trame_owner_map where old_owner = %s::uuid)")
        else:
            vals.append(f"%s::{COLUMNS[table][c]}")
    return f"insert into trame.{table} ({cols}) values ({', '.join(vals)})"


def _count(cur: Any, table: str, owner: str) -> int:
    cur.execute(f"select count(*) from trame.{table} where owner_id = %s::uuid", (owner,))
    return int(cur.fetchone()[0])


def _foreign(cur: Any, table: str, owner: str) -> int:
    cur.execute(f"select count(*) from trame.{table} where owner_id <> %s::uuid", (owner,))
    return int(cur.fetchone()[0])


def cmd_import(args: argparse.Namespace) -> None:
    import psycopg

    snapshot = json.loads(Path(args.snapshot).read_text(encoding="utf-8"))
    tables: dict[str, list[dict]] = snapshot["tables"]
    print(
        f"▸ snapshot {args.snapshot} (Trame {snapshot.get('source_project')}, "
        f"exporté {snapshot.get('exported_at')})"
    )
    print("\n".join(inventory(tables)))

    if args.skip_seed:
        tables, rep = split_seed(tables)
        print(
            f"▸ --skip-seed : {len(rep['skipped_persons'])} personnes du seed laissées derrière "
            f"({', '.join(rep['skipped_persons']) or '—'})"
        )
        print(
            f"  organisations laissées derrière : {', '.join(rep['skipped_organizations']) or '—'}"
        )
        print(
            "  lignes ignorées : " + ", ".join(f"{t} {n}" for t, n in rep["skipped"].items() if n)
        )

    old_owners = sorted(
        {str(r["owner_id"]) for rows in tables.values() for r in rows if r.get("owner_id")}
    )
    if not old_owners:
        raise SystemExit("snapshot vide : rien à importer.")

    with psycopg.connect(args.db_url) as conn:
        try:
            with conn.transaction():
                cur = conn.cursor()
                # 1) Propriétaire cible : l'utilisateur Auth Kairo, jamais copié depuis Trame.
                if args.owner_id:
                    cur.execute(
                        "select id, email from auth.users where id = %s::uuid", (args.owner_id,)
                    )
                else:
                    cur.execute(
                        "select id, email from auth.users where lower(email) = lower(%s)",
                        (args.owner_email,),
                    )
                users = cur.fetchall()
                if len(users) != 1:
                    raise ImportError_(
                        f"{len(users)} utilisateur(s) Auth pour la cible — il en faut exactement 1."
                    )
                target, target_email = str(users[0][0]), users[0][1]
                print(f"▸ propriétaire cible : {target} ({target_email})")

                # 2) Refus si le schéma trame porte déjà des lignes pour la cible.
                existing = {t: _count(cur, t, target) for t in TABLES}
                if any(existing.values()):
                    raise ImportError_(
                        "le schéma trame contient déjà des lignes pour ce propriétaire : "
                        + ", ".join(f"{t} {n}" for t, n in existing.items() if n)
                        + " — pas de fusion silencieuse, rien n'est supprimé."
                    )

                # 3) Remappage explicite des owner_id (table temporaire).
                cur.execute(
                    "create temp table trame_owner_map "
                    "(old_owner uuid primary key, new_owner uuid not null) on commit drop"
                )
                for old in old_owners:
                    cur.execute(
                        "insert into trame_owner_map values (%s::uuid, %s::uuid)", (old, target)
                    )
                    print(f"  owner {old} → {target}")

                # 4) Insertion dans l'ordre des dépendances, comptes vérifiés après chaque table.
                for t in TABLES:
                    rows = tables.get(t, [])
                    inserted = 0
                    for row in rows:
                        present = [c for c in COLUMNS[t] if c in row]
                        params = tuple(row[c] for c in present)
                        cur.execute(_insert_sql(t, present), params)
                        inserted += cur.rowcount
                    got = _count(cur, t, target)
                    foreign = _foreign(cur, t, target)
                    if t == "organization_alias":
                        # Le trigger de la 013 ajoute l'alias canonique de chaque organisation :
                        # la table contient donc PLUS que le snapshot (vérifié à l'étape 5).
                        ok = inserted == len(rows) and got >= inserted and foreign == 0
                    else:
                        ok = inserted == len(rows) == got and foreign == 0
                    mark = "✓" if ok else "✗"
                    print(
                        f"  {mark} {t:21} attendu {len(rows):4}  inséré {inserted:4}  "
                        f"en base {got:4}  autres propriétaires {foreign}"
                    )
                    if mark == "✗":
                        raise ImportError_(f"écart de compte sur {t}")

                # 5) Alias canoniques (trigger) : chaque organisation doit en avoir un.
                cur.execute(
                    """
                    select o.name from trame.organization o
                    where o.owner_id = %s::uuid
                      and not exists (select 1 from trame.organization_alias a
                                       where a.organization_id = o.id)
                    order by lower(o.name)""",
                    (target,),
                )
                missing = [r[0] for r in cur.fetchall()]
                cur.execute(
                    "select count(*) from trame.organization_alias where owner_id = %s::uuid",
                    (target,),
                )
                n_alias = int(cur.fetchone()[0])
                print(f"  alias : {n_alias} (dont canoniques par trigger)")
                if missing:
                    print(
                        "  ⚠ organisations SANS alias canonique "
                        "(collision de clé — à revoir à la main) : " + ", ".join(missing)
                    )

                # 6) Orphelins (les FK l'interdisent déjà ; vérification explicite).
                cur.execute("""
                    select
                      (select count(*) from trame.person_organization po
                        where not exists (select 1 from trame.person p where p.id = po.person_id)
                           or not exists (select 1 from trame.organization o
                                          where o.id = po.org_id)),
                      (select count(*) from trame.reminder r
                        where r.fact_id is not null
                          and not exists (select 1 from trame.fact f where f.id = r.fact_id))""")
                orphans = cur.fetchone()
                if any(orphans):
                    raise ImportError_(f"orphelins détectés : {orphans}")

                if args.dry_run:
                    raise _DryRun()
            print("✅ import validé (transaction commitée)")
        except _DryRun:
            print(
                "▸ --dry-run : tout s'est passé sans écart, transaction ANNULÉE (rien n'est écrit)"
            )
        except ImportError_ as exc:
            print(f"✗ import annulé (rollback) : {exc}")
            sys.exit(1)


class _DryRun(Exception):
    pass


# ----------------------------------------------------------------------------- cli


def main() -> None:
    ap = argparse.ArgumentParser(
        description="Pont Kairo ↔ Trame : export Trame / import dans le schéma trame de Kairo"
    )
    sub = ap.add_subparsers(dest="cmd", required=True)
    ex = sub.add_parser("export", help="lit le projet Trame (service role, lecture seule) → JSON")
    ex.add_argument(
        "--trame-env", required=True, help="chemin du .env.local de Trame (URL + service role)"
    )
    ex.add_argument(
        "--out", help="fichier JSON de sortie (défaut : output/trame-export-<date>.json)"
    )
    ex.set_defaults(func=cmd_export)
    im = sub.add_parser(
        "import", help="importe un snapshot dans le schéma trame d'une base (une transaction)"
    )
    im.add_argument("--snapshot", required=True)
    im.add_argument(
        "--db-url",
        required=True,
        help="postgresql://… de la base CIBLE (locale pour répéter, Kairo pour basculer)",
    )
    im.add_argument(
        "--owner-email",
        default="abensur.benjamin@gmail.com",
        help="utilisateur Auth cible (résolu dans auth.users)",
    )
    im.add_argument("--owner-id", help="UUID Auth cible (prioritaire sur --owner-email)")
    im.add_argument(
        "--skip-seed", action="store_true", help="laisse le seed de démo derrière (voir SEED_SLUGS)"
    )
    im.add_argument("--dry-run", action="store_true", help="joue tout puis annule la transaction")
    im.set_defaults(func=cmd_import)
    args = ap.parse_args()
    args.func(args)


if __name__ == "__main__":
    main()
