"""Le texte des offres de tête : chez qui il manque, et si une source lisible existe.

Une offre sans texte ne peut être ni lue par les règles (niveau, langue, contrat), ni
analysée pour l'éligibilité : elle garde sa note d'intérêt, donnée sur le titre seul. Ce
rapport prend la tête du classement d'un compte et dit, employeur par employeur, combien
d'offres n'ont pas leur texte et si le catalogue tient une source directe (page carrière)
de cet employeur.

Pourquoi un rapport et pas une collecte (mesure du 13/10, `docs/RANKING.md` § 11) : une
offre sans texte est une reprise LinkedIn, et LinkedIn n'est jamais lu. Son texte n'existe
pour Kairo que sur la page carrière de l'employeur — donc par une source du registre, qui
n'entre qu'après lecture de ses conditions d'utilisation (`docs/SOURCES.md`). La liste
ci-dessous est celle des pages carrières à ajouter, la plus utile d'abord.

    uv run python head_text.py                              # propriétaire, 100 premiers stages
    uv run python head_text.py --top 200 --space job
    uv run python head_text.py --user <email>               # un autre compte

Lecture seule : rien n'est écrit, aucun site n'est interrogé.
"""

from __future__ import annotations

import argparse
from collections import Counter
from dataclasses import dataclass

import dedupe
import personal

_PAGE = 1000


@dataclass(slots=True)
class Employer:
    """Les offres sans texte d'un employeur dans la tête du classement."""

    company: str
    offers: int
    best: int
    # Annonces de cet employeur que le catalogue tient d'une page carrière (0 = aucune source).
    direct: int


def _has_text(row: dict) -> bool:
    return bool(str(row.get("description") or "").strip())


def missing(head: list[dict], direct: dict[str, int]) -> list[Employer]:
    """Les employeurs des offres sans texte, celui qui en retient le plus d'abord.

    `direct` : clé d'employeur (`dedupe.company_key`) → annonces de page carrière au
    catalogue. Un nom inutilisable (vide, « Confidentiel ») reste compté, sous son nom brut.
    """
    names: dict[str, Counter[str]] = {}
    scores: dict[str, list[int]] = {}
    for row in head:
        if _has_text(row):
            continue
        raw = str(row.get("company") or "").strip() or "(sans nom)"
        key = dedupe.company_key(raw) or raw.lower()
        names.setdefault(key, Counter())[raw] += 1
        scores.setdefault(key, []).append(int(row.get("score") or 0))
    lines = [
        Employer(names[key].most_common(1)[0][0], len(found), max(found), direct.get(key, 0))
        for key, found in scores.items()
    ]
    return sorted(lines, key=lambda e: (-e.offers, -e.best, e.company.lower()))


def render(head: list[dict], lines: list[Employer], space: str) -> str:
    """Le rapport, en texte."""
    total, thin = len(head), sum(line.offers for line in lines)
    if not thin:
        return f"Les {total} premières offres ({space}) ont toutes leur texte."
    covered = sum(line.offers for line in lines if line.direct)
    blind = [line for line in lines if not line.direct]
    origins = Counter(str(r.get("source") or "?").split(":")[0] for r in head if not _has_text(r))
    out = [
        f"{thin} des {total} premières offres ({space}) n'ont pas de texte :",
        "  par source : " + ", ".join(f"{name} {n}" for name, n in origins.most_common()) + " ;",
        f"  {covered} chez un employeur qui a déjà une source directe "
        "(l'annonce n'y est pas, ou sous un autre lieu) ;",
        f"  {thin - covered} chez {len(blind)} employeur{'s' if len(blind) > 1 else ''} "
        "sans aucune source lisible : leur page carrière est à ajouter au registre.",
        "",
        f"{'sans texte':>10}  {'meilleure note':>14}  {'source directe':>14}  employeur",
    ]
    for line in lines:
        source = (
            f"{line.direct} annonce{'s' if line.direct > 1 else ''}" if line.direct else "aucune"
        )
        out.append(f"{line.offers:>10}  {line.best:>14}  {source:>14}  {line.company}")
    return "\n".join(out)


def fetch_head(client, space: str, top: int) -> list[dict]:
    """Les `top` premières offres du compte du client : visibles, ni copies, ni écartées
    par ses règles, ni ajoutées par lui."""
    return (
        personal.without_copies(
            client.table(personal.VIEW)
            .select("id,title,company,source,score,description")
            .eq("space", space)
            .is_("added_by", "null")
            .not_.is_("score", "null")
            .or_(personal.NOT_DROPPED)
        )
        .order("score", desc=True)
        .order("id")
        .limit(top)
        .execute()
        .data
    )


def fetch_direct(client) -> dict[str, int]:
    """Annonces de page carrière du catalogue, par employeur (`source` en `ats:…`)."""
    found: Counter[str] = Counter()
    last: str | None = None
    while True:
        query = client.table("opportunity").select("id,company").like("source", "ats:%")
        if last is not None:
            query = query.gt("id", last)
        page = query.order("id").limit(_PAGE).execute().data
        for row in page:
            key = dedupe.company_key(row.get("company"))
            if key:
                found[key] += 1
        if len(page) < _PAGE:
            return dict(found)
        last = page[-1]["id"]


def main() -> None:
    import db
    from scoring import routing

    ap = argparse.ArgumentParser(description="Offres de tête sans texte, par employeur.")
    ap.add_argument("--top", type=int, default=100, help="taille de la tête (défaut 100)")
    ap.add_argument("--space", default="internship", help="espace (défaut internship)")
    ap.add_argument("--user", help="adresse du compte (défaut : le propriétaire)")
    args = ap.parse_args()

    client = db.get_client()
    if args.user:
        user_id = routing.user_id_for(client, args.user.strip().lower())
        if not user_id:
            raise SystemExit("compte inconnu")
        client = db.get_client(acting_for=user_id)
    head = fetch_head(client, args.space, args.top)
    print(render(head, missing(head, fetch_direct(client)), args.space))


if __name__ == "__main__":
    main()
