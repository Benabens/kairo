"""Réponses retenues — « retenir pour mes prochaines candidatures » (décision de Ben du 13/10).

Le copilote ne devine plus : il demande. Ce que la personne répond dans le panneau, et demande
de garder, vit dans `copilot_answer` (migration 116) — une ligne par question : son libellé, sa
réponse, les options de la liste d'alors (None : un champ libre), l'employeur si la réponse lui
est propre (`scope`), et le fait du profil que la question demandait (`profile_key`), s'il y en
avait un. Module pur : ces lignes (les plus récentes d'abord), un profil, des champs.

Deux usages, dans cet ordre :

- `overlay` : une réponse qui DIT un fait du profil le complète là où il est muet (le mois de
  fin d'études choisi une fois vaut pour tous les formulaires, quelle que soit leur façon de le
  demander). Ce qu'elle a écrit dans son profil passe toujours devant ; une option choisie
  dans une liste n'est pas prise pour le fait lui-même (« Europe » n'est pas un pays) — sauf
  quand la liste EST le fait (un mois, une année) ;
- `apply` : la même question (même libellé ; même employeur, si la réponse lui est propre)
  reçoit sa réponse, sans la reposer — seulement là où elle s'écrit telle quelle (une option
  de la liste), et comme SA réponse : « sûre ».

Jamais une réponse sensible, une case de consentement, un document ni un texte rédigé : ni
retenus (l'app les refuse), ni rejoués ici (double garde).
"""

from __future__ import annotations

import copy
import re

from apply import fill
from apply import profile as prof
from apply.planner import asks_relative_at_employer, event_or_referral

SOURCE = "retained"
EMPLOYER = "employer"
# Ce qu'aucune réponse retenue ne porte : diversité, identité, droit au travail. LE MÊME motif
# que la base (contrainte `copilot_answer_label_check`, migration 116) et que l'app
# (`NEVER_RETAINED`, app/src/lib/copilot.ts) : ce qui n'a pas pu être retenu n'est pas rejoué.
_RX_NEVER_KEPT = re.compile(
    r"(authori[sz]|eligib\w* to work|(right|permit|permission|permitted|allowed|"
    r"entitled) to work|legally (able|eligible|entitled|permitted|allowed)|work (permit|"
    r"visa|status)|sponsor|\bvisa\b|citizen|nationalit|immigra|asylum|refugee|green card|"
    r"residen(ce|cy|t) (permit|status)|permanent resident|passport|national id|"
    r"social security|\bgender\b|\bsexe?\b|pronoun|\b(fe)?male\b|\b(wo)?m[ae]n\b|"
    r"non[- ]binary|transgender|lgbt|orientation|\brace\b|ethnic|hispanic|latin[oax]\b|"
    r"person of colou?r|minorit|underrepresent|\bidentify as\b|veteran|military|disabilit|"
    r"handicap|religio|marital|date of birth|birth ?date|\bage\b|pregnan|criminal|convict|"
    r"felon|\beeo\b)",
    re.I,
)


def _month(value: object, _row: dict) -> int | None:
    """Un mois, et rien d'autre : son nom entier (« July », « juillet ») ou son numéro. « August
    2028 » ou « January 2028 - July 2028 » répondent à une AUTRE question (une date, une
    période) : jamais lus comme le mois d'un fait du profil."""
    text = prof.normalize(str(value))
    if text.isdigit():
        return int(text) if 1 <= int(text) <= 12 else None
    names = {
        prof.normalize(name): i + 1
        for months in fill._MONTHS.values()
        for i, name in enumerate(months)
    }
    return names.get(text)


def _year(value: object, _row: dict) -> int | None:
    text = str(value).strip()
    return int(text) if re.fullmatch(r"(19|20)\d\d", text) else None


def _typed(value: object, row: dict) -> str | None:
    """Un texte qu'elle a ÉCRIT (champ libre) : le fait, dans ses mots. Une option choisie dans
    une liste est une lecture du fait, pas le fait."""
    if row.get("options") is not None or not isinstance(value, str):
        return None
    return value.strip() or None


# Faits du profil qu'une réponse retenue peut compléter, et comment elle se lit.
_FACTS = {
    "education.start_month": _month,
    "education.graduation_month": _month,
    "education.start_year": _year,
    "education.graduation_year": _year,
    "education.high_school_year": _year,
    "education.high_school": _typed,
    "education.high_school_country": _typed,
    "employment.current": _typed,
    "application.heard_from": _typed,
}


def _single(value: object) -> object:
    return value[0] if isinstance(value, list) and len(value) == 1 else value


def overlay(profile: dict, rows: list[dict] | None) -> dict:
    """Le profil, complété par les réponses retenues qui disent un de ses faits — là où il est
    muet seulement. Rend une copie : le profil donné n'est pas touché."""
    out = copy.deepcopy(profile)
    for row in rows or []:
        dotted = str(row.get("profile_key") or "")
        read = _FACTS.get(dotted)
        # Une réponse propre à un employeur ne dit rien du profil.
        if read is None or row.get("scope") or prof.get(out, dotted)[0] is not None:
            continue
        fact = read(_single(row.get("value")), row)
        if fact is None:
            continue
        section, key = dotted.split(".", 1)
        if not isinstance(out.get(section), dict):
            out[section] = {}
        out[section][key] = fact
    return out


# Questions dont la réponse ne vaut que pour CET employeur : un proche qui y travaille (la règle
# du planificateur), y avoir déjà travaillé, postulé ou passé un entretien — et toute question
# qui le nomme.
_RX_THIS_EMPLOYER = re.compile(
    r"\b(previously|formerly|ever|already)\b.{0,40}"
    r"\b(worked|employed|applied|interviewed|interned)\b|"
    r"\b(worked|employed|applied|interviewed|interned)\b.{0,60}"
    r"\b(before|previously|in the past)\b|\b(current|former) employee\b",
    re.I,
)


def employer_scoped(label: str, company: str | None) -> bool:
    """La réponse à cette question est-elle propre à l'employeur ? Par ce qu'elle demande, ou
    parce qu'elle le nomme — en toutes lettres, ou par ses initiales en capitales (« HRT »)."""
    if (
        asks_relative_at_employer(label or "")
        or _RX_THIS_EMPLOYER.search(label or "")
        or event_or_referral(label or "")  # son événement, son référent : chez lui seulement
    ):
        return True
    name = prof.normalize(company or "")
    if len(name) >= 3 and f" {name} " in f" {prof.normalize(label or '')} ":
        return True
    initials = "".join(word[0] for word in name.split()).upper()
    return len(initials) >= 2 and re.search(rf"\b{re.escape(initials)}\b", label or "") is not None


def _open(f: dict) -> bool:
    """Un champ ordinaire resté sans réponse : ni à la personne par nature (sensible, case,
    document, texte rédigé — le planificateur les a classés), ni une question dont le libellé
    touche à ce qui ne se retient jamais."""
    label = str(f.get("label") or "")
    return (
        f.get("kind") == "unknown"
        and fill._empty(f)
        and not fill.owned(f)
        and not f.get("degree_gate")
        and (fill._listed(f) or f.get("type") in ("input_text", "textarea"))
        and not _RX_NEVER_KEPT.search(label)
        and not prof.sensitive_key(label)
    )


def _fit(f: dict, value: object) -> str | list[str] | None:
    """La réponse retenue, dans la forme de CETTE question : une option de sa liste (mot pour
    mot, ou la même à la casse et aux accents près), ou son texte. None : elle ne s'y écrit pas."""
    given = value if isinstance(value, list) else [value]
    given = [v.strip() for v in given if isinstance(v, str) and v.strip()]
    if not given:
        return None
    if not fill._listed(f):
        return given[0] if len(given) == 1 else None
    options = [str(o) for o in f.get("options") or []]
    hits = [v if v in options else prof.best_option(options, [v]) for v in given]
    if not all(hits):
        return None
    if f.get("type") == "multi_value_multi_select":
        return [str(h) for h in hits]
    return str(hits[0]) if len(hits) == 1 else None


def apply(fields: list[dict], rows: list[dict] | None, *, company: str | None) -> int:
    """Chaque question restée sans réponse reçoit celle qu'elle a retenue pour la même question ;
    rend le nombre de champs servis. Une question propre à l'employeur ne prend qu'une réponse
    retenue pour LUI ; toute autre prend la sienne d'abord, sinon celle qui vaut partout."""
    here = prof.normalize(company or "")
    by_label: dict[str, dict[bool, dict]] = {}
    for row in rows or []:
        scope = prof.normalize(str(row.get("scope") or ""))
        label = prof.normalize(str(row.get("label") or ""))
        if not label or (scope and scope != here):
            continue
        by_label.setdefault(label, {}).setdefault(bool(scope), row)
    served = 0
    for f in fields:
        found = by_label.get(prof.normalize(str(f.get("label") or "")))
        if not found or not _open(f):
            continue
        own = employer_scoped(str(f.get("label") or ""), company)
        row = found.get(True) or (None if own else found.get(False))
        value = _fit(f, row.get("value")) if row else None
        if value is None:
            continue
        f.update(
            kind="choice" if fill._listed(f) else "known",
            value=value,
            source=SOURCE,
            confidence="high",
            flag=None,
        )
        f.pop("advice", None)
        f.pop("wanted", None)
        served += 1
    return served
