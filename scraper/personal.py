"""Lecture personnelle d'une offre — le seul point d'écriture d'`opportunity_user`.

Le catalogue (`opportunity`) est partagé par tous les comptes ; ce qui dépend du lecteur —
note, raison, verdict des règles de son profil, éligibilité, écarts, alerte envoyée — vit
dans `opportunity_user`, une ligne par (compte, offre). Contrat : docs/TENANCY.md § 4.

Lire : la vue `my_opportunity` rend le catalogue + la lecture d'UN compte sous les noms de
colonnes d'avant (`score`, `rule_action`…). Ce compte est celui pour lequel le client agit
(`db.get_client()` envoie son identifiant dans l'en-tête `x-kairo-user`).

Écrire : `write()` pour une lecture complète ou partielle, `mark()` pour poser les mêmes
champs sur plusieurs offres. Jamais d'écriture directe de la table ailleurs.

Deux notes par lecture (docs/RANKING.md) : `base_score` = la note d'intérêt, `score` = cette
note corrigée par la faisabilité. Elles s'écrivent ensemble (`scoring/ranking.py`). Une note
écrite seule — un script qui ne connaît pas le classement — est gardée comme note d'intérêt
et la lecture marquée « à recalculer » (`rank_version` vide) : `rerank.py` la reprend.
"""

from __future__ import annotations

from typing import Any

from postgrest import ReturnMethod

# Catalogue visible + lecture du compte pour lequel le client agit.
VIEW = "my_opportunity"
TABLE = "opportunity_user"

# Les colonnes qui dépendent du lecteur. Tout le reste d'une offre est un fait de l'annonce.
PERSONAL_COLUMNS = (
    "score",
    "score_reason",
    "score_version",
    "rule_action",
    "rule_flags",
    "fit_verdict",
    "fit_gaps",
    "skill_gaps",
    "fit_checked_at",
    "alerted_at",
    "base_score",
    "base_reason",
    "rank_version",
    "rank_flags",
)

# « Pas écartée par les règles du compte » : une offre jamais lue (aucune ligne, donc
# rule_action NULL — un ajout manuel, par exemple) n'est pas écartée.
NOT_DROPPED = "rule_action.is.null,rule_action.neq.drop"

# Une demande à un labo (offre privée `lab_request`, migration 211) n'a pas d'annonce : elle n'est
# jamais notée par l'IA (décision de Ben du 27/10), ni pour un compte, ni pour le propriétaire.
UNSCORED_KIND = "lab_request"



def without_copies(query: Any) -> Any:
    """Restreint une requête sur la vue aux lignes qui ne sont PAS la copie d'une annonce
    gardée sous une autre source (`opportunity.duplicate_of`, migration 091) : une copie ne se
    note pas, ne s'analyse pas — la ligne gardée le fait pour elle."""
    return query.is_("duplicate_of", "null")


_CHUNK = 200


class NoAccount(RuntimeError):
    """Le client n'agit pour aucun compte : une lecture ne s'écrit pas « à personne »."""


def user_of(client: Any) -> str:
    """Le compte pour lequel ce client agit (posé par `db.get_client`)."""
    user_id = getattr(client, "kairo_user_id", None)
    down = getattr(client, "kairo_db_down", None)
    if not user_id and isinstance(down, str):
        raise NoAccount(f"compte du propriétaire illisible : {down} — aucune note écrite")
    if not user_id:
        raise NoAccount(
            "compte inconnu : ALLOWED_EMAIL / KAIRO_USER_EMAIL absent ou sans compte Kairo "
            "(vue kairo_users) — aucune note écrite"
        )
    return str(user_id)


def split(row: dict) -> tuple[dict, dict]:
    """Sépare une ligne mixte en (faits de l'annonce, lecture personnelle)."""
    catalogue = {k: v for k, v in row.items() if k not in PERSONAL_COLUMNS}
    mine = {k: v for k, v in row.items() if k in PERSONAL_COLUMNS}
    return catalogue, mine


def _with_base(fields: dict) -> dict:
    """Une note écrite sans rien dire du classement : c'est une note d'intérêt brute."""
    if "score" not in fields or "rank_version" in fields:
        return fields
    captured = {**fields, "base_score": fields["score"], "rank_version": None}
    if "score_reason" in fields:
        captured["base_reason"] = fields["score_reason"]
    return captured


def write(client: Any, rows: list[dict], user_id: str | None = None) -> None:
    """Écrit des lectures personnelles : `rows` = [{"opportunity_id": …, <colonnes>}].

    Seules les colonnes fournies sont écrites ; les autres gardent leur valeur. Les lignes
    sont envoyées par groupes de mêmes colonnes : dans un lot PostgREST, une colonne absente
    d'une ligne y serait écrite à NULL.
    """
    uid = user_id
    groups: dict[tuple[str, ...], list[dict]] = {}
    for row in rows:
        fields = _with_base({k: v for k, v in row.items() if k in PERSONAL_COLUMNS})
        if not fields:
            continue  # rien de personnel dans cette ligne : aucun compte requis
        uid = uid or user_of(client)
        payload = {"user_id": uid, "opportunity_id": row["opportunity_id"], **fields}
        groups.setdefault(tuple(sorted(fields)), []).append(payload)
    for payloads in groups.values():
        for i in range(0, len(payloads), _CHUNK):
            # Rien n'est relu : sans `return=minimal`, chaque ligne écrite revenait en entier
            # (des milliers par passe de classement, docs/egress.md).
            client.table(TABLE).upsert(
                payloads[i : i + _CHUNK],
                on_conflict="user_id,opportunity_id",
                returning=ReturnMethod.minimal,
            ).execute()


def mark(
    client: Any, opportunity_ids: list[str], fields: dict, user_id: str | None = None
) -> None:
    """Pose les mêmes champs sur plusieurs offres (ex. `alerted_at` après l'envoi d'un email)."""
    write(client, [{"opportunity_id": oid, **fields} for oid in opportunity_ids], user_id)
