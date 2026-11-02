"""Rejouer la décision des e-mails de recruteurs restés « à vérifier » faute de preuve de
l'employeur (« domaine inconnu ») ou de lecture sûre, avec les règles d'aujourd'hui — pour TOUS
les comptes (migration 196, docs/MAILSYNC.md § 1 bis, docs/mail-domaine/RAPPORT.md).

  uv run python mail_redecide.py --dry-run              # ce qui changerait, en nombres
  uv run python mail_redecide.py --apply                # l'appliquer (annulable dans Courrier)
  uv run python mail_redecide.py --dry-run --user <id>  # un seul compte

Idempotent : un message qui n'attend plus pour l'une de ces raisons n'est pas rejoué. Le sort est
celui que la base aurait décidé (`mail_redecide`, la décision de `mail_record` / `mail_discover`),
dans l'ordre des dates, sur l'état réel des candidatures. Essai à blanc : la base fait puis
défait tout, rien n'est écrit. Sans la 196, l'essai dit seulement combien de messages les
nouvelles règles tranchent.

Service_role (scraper/.env). N'imprime JAMAIS un contenu — ni objet, ni domaine, ni citation, ni
adresse : un compte est dit « propriétaire », ou par 8 caractères de l'empreinte de son id.
"""

from __future__ import annotations

import argparse
import hashlib
import sys
from collections import Counter

import db
from mail import redecide


def _label(user_id: str, owner: str | None) -> str:
    if user_id == owner:
        return "propriétaire"
    return "compte " + hashlib.sha256(user_id.encode()).hexdigest()[:8]


def _counts(counter: Counter) -> str:
    return ", ".join(f"{k} {n}" for k, n in sorted(counter.items(), key=lambda kv: (-kv[1], kv[0])))


def report(out: redecide.Outcome, *, label: str, apply: bool) -> list[str]:
    waiting = sum(out.waiting.values())
    lines = [f"{label} : {waiting} en attente ({_counts(out.waiting)})"]
    if not out.items:
        lines.append("  rien que les règles d'aujourd'hui tranchent")
        return lines
    proofs = Counter(i.proof or "déjà prouvé" for i in out.items)
    lines.append(
        f"  tranchés : {len(out.items)} ({_counts(Counter(i.reading for i in out.items))}) · "
        f"preuve : {_counts(proofs)} · lecture sûre : "
        f"{sum(i.sure for i in out.items)}/{len(out.items)}"
    )
    lines.append(f"  inchangés : {waiting - len(out.items)}")
    if out.results is None:
        lines.append("  sort : migration 196 absente — la base le décidera à l'application")
        return lines
    done = [r for r in out.results if not r.get("skipped")]
    reading = {i.id: i.reading for i in out.items}
    fates = Counter(
        f"{r.get('fate')}" + (f" ({r.get('why')})" if r.get("fate") == "pending" else "")
        for r in done
    )
    by_reading = Counter(f"{reading.get(str(r.get('id')), '?')} → {r.get('fate')}" for r in done)
    created = sum(1 for r in done if r.get("created_application"))
    verb = "appliqué" if apply else "essai à blanc, rien écrit"
    lines.append(f"  sort ({verb}) : {_counts(fates)}")
    lines.append(f"    par lecture : {_counts(by_reading)}")
    if created:
        lines.append(f"    cartes créées : {created}")
    skipped = len(out.results) - len(done)
    if skipped:
        lines.append(f"    sautés (n'attendaient plus) : {skipped}")
    return lines


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--dry-run", action="store_true", help="dire ce qui changerait")
    mode.add_argument("--apply", action="store_true", help="appliquer")
    parser.add_argument("--user", help="un seul compte (identifiant)")
    args = parser.parse_args(argv)

    sb = db.get_client()
    owner = db.owner_id(sb)
    rows = redecide.pending(sb, args.user)
    by_user: dict[str, list[dict]] = {}
    for row in rows:
        by_user.setdefault(str(row["user_id"]), []).append(row)
    if not by_user:
        print("Aucun e-mail en attente d'une preuve ou d'une lecture.")
        return 0
    total = Counter()
    for user_id, mine in sorted(by_user.items(), key=lambda kv: kv[0] != owner):
        try:
            out = redecide.run(sb, user_id, mine, apply=args.apply)
        except Exception as exc:  # noqa: BLE001 — un compte en échec n'arrête pas les autres
            code = getattr(exc, "code", None) or type(exc).__name__
            print(f"{_label(user_id, owner)} : échec ({code}), rien de changé pour ce compte")
            total["échecs"] += 1
            continue
        print("\n".join(report(out, label=_label(user_id, owner), apply=args.apply)))
        total["comptes"] += 1
        total["tranchés"] += len(out.items)
        total["changés"] += out.changed
        total["sans sort"] += out.results is None
    changed = (
        "sort non calculé (196 absente)"
        if total["sans sort"]
        else f"{total['changés']} sort(s) changé(s)"
    )
    print(
        f"— {total['comptes']} compte(s), {total['tranchés']} tranché(s), {changed}"
        + (f", {total['échecs']} échec(s)" if total["échecs"] else "")
        + ("" if args.apply else " — essai à blanc : rien écrit")
    )
    return 1 if total["échecs"] else 0


if __name__ == "__main__":
    sys.exit(main())
