"""Résout l'adresse du propriétaire depuis son identifiant canonique en base."""

from __future__ import annotations

import db


def main() -> None:
    client = db.get_client()
    owner = db.owner_id(client)
    if not owner:
        raise SystemExit("propriétaire Kairo introuvable (kairo_owner_id)")
    rows = client.table("kairo_users").select("email").eq("id", owner).limit(1).execute().data
    email = str(rows[0].get("email") or "").strip().lower() if rows else ""
    if "@" not in email:
        raise SystemExit("adresse du propriétaire absente de kairo_users")
    print(email)


if __name__ == "__main__":
    main()
