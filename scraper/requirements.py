"""Extraction des EXIGENCES des annonces — LLM local GRATUIT, citations vérifiées.

    uv run python requirements.py --dry-run            # plan : combien d'annonces, aucun appel
    uv run python requirements.py                      # stages à deadline < 60 j, jamais analysés
    uv run python requirements.py --days 90 --kind all # élargir le périmètre
    uv run python requirements.py --top 50             # la tête du classement, toute échéance
    uv run python requirements.py --ids <uuid>,<uuid>  # annonces précises
    uv run python requirements.py --refit              # me.yaml a changé : verdicts recalculés
    uv run python requirements.py --batch-size 1       # une annonce par appel (ancien mode)

Module À PART : il écrit dans SES colonnes (`requirements`,
`requirements_checked_at`, `fit_verdict`, `fit_gaps`, `skill_gaps`, migration
012) et ne touche à rien d'autre — jamais `score`, jamais un tri, jamais un
écran existant. Son but : savoir ce qu'on demandera à Ben, pour aller le
chercher (projets, CV) — voir `requirements_report.py` pour l'agrégat.

Garde-fous, identiques à `deadlines_llm.py` :

- **le propriétaire : backend `claude-cli` uniquement** (abonnement Claude Code,
  aucun appel facturé) — un backend facturé lui est refusé. **Un autre compte**
  (docs/RANKING.md § 8) : le worker `sdk` lit les exigences de la tête de SON
  classement (`--top 50 --limit <reste de son quota du jour>`), plafonds de
  dépense vérifiés avant l'appel ; son verdict est calculé avec le profil
  qu'il a déclaré dans l'app (`profile_for`), jamais avec `me.yaml` ;
- **rien d'inventé** : chaque exigence dure doit porter une citation VERBATIM
  retrouvée mot pour mot dans la description (`validate()`, testée) ; citation
  introuvable → l'exigence est jetée ; champ absent → null, jamais déduit ;
  une fenêtre de début dont les mois/années ne sont pas dans la citation → null ;
- **lots de 5 annonces par appel** (`--batch-size`, chantier LLM du 26/09) :
  la réponse est indexée par id et validée STRICTEMENT (ids attendus = ids
  reçus) ; un élément manquant ou invalide est relancé SEUL, un id en trop est
  ignoré, un JSON cassé relance chaque annonce seule ; le schéma JSON
  (`REQUIREMENTS_SCHEMA`) contraint la sortie quand le backend le permet ;
- **reprise par lots** : chaque annonce analysée est marquée
  (`requirements_checked_at`) ; relancer reprend là où on s'est arrêté ; une
  annonce dont l'appel échoue n'est pas marquée et sera retentée ; après
  --max-failures échecs d'affilée, le run s'arrête ;
- le verdict d'éligibilité et les écarts sont calculés SANS LLM par `fit.py`
  (déterministe, testé) contre le profil du compte (`me.yaml` pour le
  propriétaire) — `--refit` les recalcule seuls ; une annonce déjà lue pour un
  compte donne son verdict au suivant sans nouvel appel (`judge_head`).

Journal : `output/requirements.jsonl` (verdict, raisons, exigences jetées).
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import time
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

from dotenv import load_dotenv

import db
import fit
import personal
import switches
from deadlines import _MONTHS
from deadlines_llm import WriteError, _fold, _plain
from dedupe import direct_posting
from scoring import jobs, limiter, llm, routing
from scoring.backends import Completion
from scoring.eligibility import RESEARCH_KIND

ROOT = Path(__file__).resolve().parent
LOG_PATH = ROOT / "output" / "requirements.jsonl"

_PAGE = 100
_WRITE_RETRIES = 3
_WRITE_BACKOFF = 2.0
_SELECT = (
    "id,title,company,kind,source,url,deadline,posted_at,score,description,duplicate_of,requirements"
)
SCHEMA_VERSION = 2


def stale_schema(row: dict) -> bool:
    """Une extraction d'avant les critères durs ajoutés à rank-v8/v9."""
    return (row.get("requirements") or {}).get("schema_version") != SCHEMA_VERSION


_FIT_SELECT = "id,title,company,kind,requirements,description"
# Texte envoyé au LLM : tête + queue quand l'annonce est trop longue (les
# exigences et les documents demandés sont souvent en fin d'annonce).
TEXT_HEAD, TEXT_TAIL = 5000, 4000
DEFAULT_DAYS = 60
DEFAULT_KINDS = ("internship",)
# Un programme de recherche a sa propre lecture (`research_programs.py`, conditions
# d'éligibilité rangées sous `requirements.research`) et son éligibilité calculée au classement
# (`rerank.py`) : ce module ne l'analyse, ne le recalcule ni ne le réécrit jamais.
NOT_HERE_KIND = RESEARCH_KIND
# Annonces par appel LLM (défaut de la ligne de commande) ; `check_rows` garde 1
# par défaut — le seam historique « une annonce = un appel ».
DEFAULT_BATCH = 5

# Prompt validé par Ben sur l'annonce Sony (17/09) — repris tel quel.
PROMPT = (
    "Tu extrais les EXIGENCES d'une annonce. Regle absolue : ne JAMAIS inventer. "
    "Chaque exigence dure (hard) doit etre accompagnee d'une citation VERBATIM tiree "
    "de l'annonce. Si une information est absente, mets null. Ne deduis rien.\n\n"
    "Reponds UNIQUEMENT par un objet JSON, sans texte autour, au schema suivant :\n"
    "{\n"
    ' "study_level": {"min": "highschool|bsc|bsc_final|msc|phd|null", "quote": "..."},\n'
    ' "enrollment_required": {"value": true|false|null, "quote": "..."},\n'
    ' "duration_months": {"value": <nombre>|null, "quote": "..."},\n'
    ' "start_window": {"value": "AAAA-MM..AAAA-MM"|null, "quote": "..."},\n'
    ' "commitment": {"value": "full_time|part_time|null", "quote": "..."},\n'
    ' "degree_country": {"value": "<code pays ISO-2 (US, CA, GB, CH...) où le candidat doit '
    'être inscrit / poursuivre son diplôme>|null", "quote": "..."},\n'
    ' "graduation_year": {"value": <AAAA>|null, "quote": "..."},\n'
    ' "citizenship_countries": {"value": ["<code pays ISO-2>"]|null, "quote": "..."},\n'
    ' "study_stage": {"value": "final_master|null", "quote": "..."},\n'
    ' "contract_type": {"value": "work_study|null", "quote": "..."},\n'
    ' "work_authorization": {"value": "required_no_sponsorship|sponsorship_available|null", '
    '"country": "<code pays ISO-2>|null", "quote": "..."},\n'
    ' "languages": [{"name": "...", "hard": true|false, "quote": "..."}],\n'
    ' "domains": [{"name": "...", "hard": true|false, "quote": "..."}],\n'
    ' "tools": [{"name": "...", "hard": true|false, "quote": "..."}],\n'
    ' "documents": ["..."],\n'
    ' "spoken_languages": [{"name": "...", "level": "...", "quote": "..."}]\n'
    "}\n"
    '"hard" = exige ("must", "you are and have", "required"). "hard": false = souhaite '
    '("beneficial", "nice to have", "is a plus"). '
    '"degree_country" : seulement si l\'annonce exige d\'être inscrit dans un programme '
    'd\'un pays précis ("pursuing a degree program in the US"), null sinon. '
    '"work_authorization" : "required_no_sponsorship" si le droit au travail est exigé sans '
    'sponsoring ("must be authorized to work", "will not sponsor"), "sponsorship_available" '
    'si l\'annonce propose explicitement un visa ("will provide a skilled worker visa", '
    '"visa sponsorship available"), null si rien n\'est dit. Une simple obligation de '
    'présence ("located in the US for the duration") n\'est NI un pays de diplôme NI un '
    'droit au travail : null.'
    ' "study_stage" vaut "final_master" seulement si la citation exige explicitement la '
    'dernière année de master. "contract_type" vaut "work_study" seulement pour une alternance, '
    'un apprentissage ou un contrat de professionnalisation explicitement cité.'
)

# Complément pour les LOTS : plusieurs annonces par appel, réponse indexée par id.
BATCH_PROMPT = (
    "\n\nPlusieurs annonces peuvent etre fournies, chacune avec son ID. Reponds par UN objet "
    'JSON {"items": [...]} contenant EXACTEMENT un objet par annonce, dans le meme ordre, '
    'chaque objet portant "id" recopie tel quel puis les champs du schema ci-dessus. '
    "N'invente jamais un id ; une annonce = un objet, meme si tu n'y lis aucune exigence."
)


def _nullable(t: str) -> dict:
    return {"anyOf": [{"type": t}, {"type": "null"}]}


def _quoted(value_key: str, value_schema: dict, extra: dict | None = None) -> dict:
    props = {value_key: value_schema, "quote": {"type": "string"}}
    if extra:
        props.update(extra)
    return {
        "type": "object",
        "properties": props,
        "required": list(props),
        "additionalProperties": False,
    }


def _named(extra: dict) -> dict:
    props = {"name": {"type": "string"}, **extra, "quote": {"type": "string"}}
    return {
        "type": "array",
        "items": {
            "type": "object",
            "properties": props,
            "required": list(props),
            "additionalProperties": False,
        },
    }


# Schéma de la réponse d'un lot (structured outputs SDK, `--json-schema` CLI) —
# même forme que le prompt : un objet par annonce, indexé par id, null autorisé.
REQUIREMENTS_ITEM_SCHEMA: dict = {
    "type": "object",
    "properties": {
        "id": {"type": "string"},
        "study_level": _quoted("min", _nullable("string")),
        "enrollment_required": _quoted("value", _nullable("boolean")),
        "duration_months": _quoted("value", _nullable("number")),
        "start_window": _quoted("value", _nullable("string")),
        "commitment": _quoted("value", _nullable("string")),
        "degree_country": _quoted("value", _nullable("string")),
        "graduation_year": _quoted("value", _nullable("integer")),
        "citizenship_countries": _quoted(
            "value", {"anyOf": [{"type": "array", "items": {"type": "string"}}, {"type": "null"}]}
        ),
        "study_stage": _quoted("value", _nullable("string")),
        "contract_type": _quoted("value", _nullable("string")),
        "work_authorization": _quoted(
            "value", _nullable("string"), {"country": _nullable("string")}
        ),
        "languages": _named({"hard": {"type": "boolean"}}),
        "domains": _named({"hard": {"type": "boolean"}}),
        "tools": _named({"hard": {"type": "boolean"}}),
        "documents": {"type": "array", "items": {"type": "string"}},
        "spoken_languages": _named({"level": {"type": "string"}}),
    },
    "required": [
        "id", "study_level", "enrollment_required", "duration_months", "start_window",
        "commitment", "degree_country", "graduation_year", "citizenship_countries",
        "study_stage", "contract_type",
        "work_authorization", "languages", "domains",
        "tools", "documents", "spoken_languages",
    ],
    "additionalProperties": False,
}
REQUIREMENTS_SCHEMA: dict = {
    "type": "object",
    "properties": {"items": {"type": "array", "items": REQUIREMENTS_ITEM_SCHEMA}},
    "required": ["items"],
    "additionalProperties": False,
}

# Règle TEXTUELLE déterministe (26/09) : Google écrit « Currently attending a
# degree program in the US / in Canada » dans ses annonces (le LLM ne la relève
# qu'une fois sur deux). La phrase exacte devient la citation ; le pays vient de
# la phrase elle-même. Appliquée après le LLM (validate) et au refit.
_DEGREE_COUNTRY_TEXT_RE = re.compile(
    r"(?:attending|pursuing|enrolled in|enrolled at)[^.\n]{0,40}?"
    r"degree program(?:me)? in (?:the )?"
    r"(US|USA|U\.S\.|United States|Canada|UK|United Kingdom|Switzerland|France|Germany|"
    r"Poland|Ireland|Israel|India|Singapore|Australia|Netherlands|Japan)\b",
    re.I,
)
_COUNTRY_CODE = {
    "us": "US",
    "usa": "US",
    "u.s.": "US",
    "united states": "US",
    "canada": "CA",
    "uk": "GB",
    "united kingdom": "GB",
    "switzerland": "CH",
    "france": "FR",
    "germany": "DE",
    "poland": "PL",
    "ireland": "IE",
    "israel": "IL",
    "india": "IN",
    "singapore": "SG",
    "australia": "AU",
    "netherlands": "NL",
    "japan": "JP",
}


def degree_country_rule(description: str | None) -> dict | None:
    """« attending a degree program in the US » → {"value": "US", "quote": phrase exacte}."""
    m = _DEGREE_COUNTRY_TEXT_RE.search(description or "")
    if not m:
        return None
    code = _COUNTRY_CODE.get(m.group(1).lower())
    if not code:
        return None
    return {"value": code, "quote": " ".join(m.group(0).split())}


def apply_text_rules(req: dict, description: str | None) -> dict:
    """Complète les exigences stockées avec les règles textuelles (jamais n'écrase une
    valeur déjà citée par le LLM)."""
    dc = req.get("degree_country") or {}
    if not dc.get("value"):
        found = degree_country_rule(description)
        if found:
            req = dict(req, degree_country=found)
    text = description or ""
    stage = req.get("study_stage") or {}
    if not stage.get("value"):
        found = re.search(
            r"(?i)\b(?:final|last|derni[eè]re)\s+(?:academic\s+)?(?:year|ann[ée]e)"
            r"[^.\n]{0,45}\b(?:master(?:'s)?|msc)\b|"
            r"\b(?:master(?:'s)?|msc)\b[^.\n]{0,45}"
            r"(?:final|last|derni[eè]re)\s+(?:academic\s+)?(?:year|ann[ée]e)\b",
            text,
        )
        if found:
            req = dict(
                req,
                study_stage={
                    "value": "final_master",
                    "quote": " ".join(found.group(0).split()),
                },
            )
    contract = req.get("contract_type") or {}
    if not contract.get("value"):
        found = re.search(
            r"(?i)\b(?:contrat\s+de\s+professionnalisation|alternance|apprentissage|"
            r"work[- ]study\s+(?:contract|programme?))\b",
            text,
        )
        if found:
            req = dict(
                req,
                contract_type={
                    "value": "work_study",
                    "quote": " ".join(found.group(0).split()),
                },
            )
    return req


_SCALARS = (
    "study_level",
    "enrollment_required",
    "duration_months",
    "start_window",
    "commitment",
    "degree_country",
    "work_authorization",
)
_COUNTRY_RE = re.compile(r"^[A-Z]{2}$")
_WORK_AUTH = ("required_no_sponsorship", "sponsorship_available")
_LISTS = ("languages", "domains", "tools")
_MIN_QUOTE = 6
_MONTH_BY_NUM: dict[int, list[str]] = {}
for _name, _num in _MONTHS.items():
    _MONTH_BY_NUM.setdefault(_num, []).append(_name)


# --------------------------------------------------------------------------- #
# Prompt et parsing
# --------------------------------------------------------------------------- #
def description_text(text: str | None) -> str:
    plain = _plain(text or "")
    if len(plain) <= TEXT_HEAD + TEXT_TAIL:
        return plain
    return plain[:TEXT_HEAD] + " […] " + plain[-TEXT_TAIL:]


def build_batch_prompt(rows: list[dict], texts: list[str]) -> tuple[str, str]:
    """(system, user) pour un LOT d'annonces — chacune identifiée par son id."""
    blocks: list[str] = []
    for n, (row, text) in enumerate(zip(rows, texts, strict=True), start=1):
        blocks.append(
            f"ANNONCE {n} (id: {row['id']})\n"
            f"Titre : {(row.get('title') or '').strip()}\n"
            f"Société : {(row.get('company') or '').strip() or '(inconnue)'}\n"
            f"Type : {(row.get('kind') or 'job').strip()}\n"
            f"Date limite de candidature : {row.get('deadline') or '(inconnue)'}\n"
            f"Texte :\n{text}"
        )
    return PROMPT + BATCH_PROMPT, "\n\n".join(blocks)


def build_prompt(row: dict, text: str) -> tuple[str, str]:
    """Une annonce = un lot de un."""
    return build_batch_prompt([row], [text])


def _max_out(n: int) -> int:
    """Plafond de sortie d'un lot (SDK ; la CLI gère le sien) : ~1 500 tokens par annonce."""
    return min(8192, 800 + 1500 * max(1, n))


def parse_response(text: str) -> dict:
    """Réponse LLM → objet JSON (clôtures ``` tolérées). ValueError sinon."""
    body = text.strip()
    body = re.sub(r"^```(?:json)?\s*|\s*```$", "", body, flags=re.I | re.S)
    start, end = body.find("{"), body.rfind("}")
    if start < 0 or end <= start:
        raise ValueError("aucun objet JSON dans la réponse")
    obj = json.loads(body[start : end + 1])
    if not isinstance(obj, dict):
        raise ValueError("la réponse n'est pas un objet JSON")
    return obj


def parse_batch_response(
    payload: str | dict, expected_ids: list[str]
) -> tuple[dict[str, dict], list[str]]:
    """Réponse d'un lot (texte, ou objet déjà validé par le schéma) → {id: objet}.

    STRICT sur les ids : un id absent de la réponse est signalé « manquant » (à
    relancer seul), un id inattendu est ignoré, un doublon garde la première
    réponse, un élément qui n'est pas un objet est ignoré. Un lot de UNE annonce
    accepte l'ancienne forme (l'objet nu, sans `items`). JSON illisible ou sans
    `items` → ValueError (tout le lot est à relancer annonce par annonce).
    """
    obj = parse_response(payload) if isinstance(payload, str) else payload
    if not isinstance(obj, dict):
        raise ValueError("la réponse n'est pas un objet JSON")
    items = obj.get("items")
    if not isinstance(items, list):
        if len(expected_ids) == 1 and "items" not in obj:
            return {expected_ids[0]: obj}, []
        raise ValueError("réponse sans tableau « items »")
    expected = set(expected_ids)
    by_id: dict[str, dict] = {}
    problems: list[str] = []
    for pos, item in enumerate(items, start=1):
        if not isinstance(item, dict):
            problems.append(f"élément {pos} : pas un objet, ignoré")
            continue
        rid = str(item.get("id") or "").strip()
        if rid not in expected:
            problems.append(f"id inattendu {rid or '(vide)'!r} : ignoré")
            continue
        if rid in by_id:
            problems.append(f"id {rid} en double : première réponse gardée")
            continue
        by_id[rid] = {k: v for k, v in item.items() if k != "id"}
    for rid in expected_ids:
        if rid not in by_id:
            problems.append(f"id {rid} manquant dans la réponse : relancé seul")
    return by_id, problems


# --------------------------------------------------------------------------- #
# Validation — chaque exigence citée, jamais déduite
# --------------------------------------------------------------------------- #
def _cited(quote: object, folded_desc: str) -> str | None:
    """Citation retrouvée mot pour mot (forme repliée) → citation nettoyée, sinon None."""
    q = " ".join(str(quote or "").split())
    fq = _fold(q)
    if len(fq) < _MIN_QUOTE or fq not in folded_desc:
        return None
    return q


_DURATION_RE = re.compile(
    r"(?<![\d.])(\d{1,2}(?:[.,]\d)?)\s*(?:-|–|to|à|a)?\s*(?:\d{1,2}(?:[.,]\d)?\s*)?"
    r"(months?|mois|monate?n?|maanden|meses|weeks?|semaines?|wochen|weken|semanas)\b",
    re.I,
)
_WEEK_UNITS = ("week", "semaine", "woche", "weken", "semana")


def months_from_quote(quote: str) -> float | None:
    """Durée en mois lue dans la citation — « 10 weeks » → 2.3, « 3-6 months » → 3 (le
    minimum, le moins bloquant). None si la citation ne porte aucune durée."""
    found: list[float] = []
    for m in _DURATION_RE.finditer(quote or ""):
        n = float(m.group(1).replace(",", "."))
        unit = m.group(2).lower()
        found.append(round(n / 4.33, 1) if unit.startswith(_WEEK_UNITS) else n)
    return min(found) if found else None


def normalize(req: dict) -> tuple[dict, list[str]]:
    """Cohérences déterministes après validation (rejouées par --refit sur les lignes
    stockées) : la durée doit se lire dans sa citation, semaines converties en mois."""
    out = dict(req)
    notes: list[str] = []
    dur = dict(out.get("duration_months") or {})
    if dur.get("value") is not None:
        cited = months_from_quote(dur.get("quote") or "")
        if cited is None:
            notes.append(f"duration_months={dur['value']!r} : aucune durée dans la citation")
            dur["value"] = None
        elif abs(float(dur["value"]) - cited) > 0.6:
            notes.append(f"duration_months={dur['value']!r} → {cited:g} (durée citée)")
            dur["value"] = cited
        out["duration_months"] = dur
    wa = dict(out.get("work_authorization") or {})
    if wa.get("value") == "required_no_sponsorship" and not fit.no_sponsorship_cited(
        str(wa.get("quote") or "")
    ):
        notes.append(
            "work_authorization=required_no_sponsorship : "
            "citation sans refus explicite de sponsoring"
        )
        out["work_authorization"] = {"value": None, "quote": ""}
    return out, notes


def _window_matches_quote(value: str, quote: str) -> bool:
    """Les années ET les mois de « AAAA-MM..AAAA-MM » doivent se lire dans la citation."""
    w = fit.parse_window(value)
    if w is None:
        return False
    fq = _fold(quote)
    for y, m in {w[0], w[1]}:
        if str(y) not in fq:
            return False
        names = _MONTH_BY_NUM.get(m, [])
        has_name = any(re.search(rf"(?<![^\W\d_]){re.escape(n)}(?![^\W\d_])", fq) for n in names)
        has_num = re.search(rf"(?<!\d)0?{m}(?!\d)", fq) is not None
        if not (has_name or has_num):
            return False
    return True


def validate(row: dict, obj: dict) -> tuple[dict, list[str]]:
    """Objet LLM → exigences gardées (citées, typées) + liste de ce qui a été jeté."""
    folded = _fold(row.get("description") or "")
    out: dict = {}
    dropped: list[str] = []

    def scalar(key: str, field_name: str, check: Callable[[object], object | None]) -> None:
        raw = obj.get(key)
        raw = raw if isinstance(raw, dict) else {}
        value = check(raw.get(field_name))
        quote = _cited(raw.get("quote"), folded) if value is not None else None
        if value is not None and quote is None:
            dropped.append(f"{key}={raw.get(field_name)!r} : citation absente ou introuvable")
            value = None
        if (
            key == "start_window"
            and value is not None
            and not _window_matches_quote(str(value), quote or "")
        ):
            dropped.append(f"start_window={value!r} : mois/année absents de la citation")
            value, quote = None, None
        out[key] = {field_name: value, "quote": quote or ""}

    scalar("study_level", "min", lambda v: v if v in fit.LEVELS else None)
    scalar("enrollment_required", "value", lambda v: v if isinstance(v, bool) else None)

    def _months(v: object) -> float | None:
        try:
            f = float(v)  # type: ignore[arg-type]
        except (TypeError, ValueError):
            return None
        return f if 0 < f <= 36 else None

    scalar("duration_months", "value", _months)
    scalar("start_window", "value", lambda v: v if fit.parse_window(v) else None)
    scalar("commitment", "value", lambda v: v if v in ("full_time", "part_time") else None)

    def _country(v: object) -> str | None:
        c = str(v or "").strip().upper()
        return c if _COUNTRY_RE.match(c) else None

    # Pays du diplôme exigé : citation verbatim obligatoire (blocage administratif),
    # et la citation doit parler d'études — « located in Canada » n'en est pas une.
    scalar("degree_country", "value", _country)
    dc = out["degree_country"]
    if dc["value"] and not fit.degree_country_cited(dc["quote"]):
        dropped.append(
            f"degree_country={out['degree_country']['value']!r} : la citation ne parle pas d'études"
        )
        out["degree_country"] = {"value": None, "quote": ""}
    scalar(
        "graduation_year",
        "value",
        lambda v: v if isinstance(v, int) and 2020 <= v <= 2100 else None,
    )
    grad = out["graduation_year"]
    if grad["value"] and not re.search(rf"(?<!\d){grad['value']}(?!\d)", grad["quote"]):
        dropped.append(f"graduation_year={grad['value']!r} : année absente de la citation")
        out["graduation_year"] = {"value": None, "quote": ""}
    raw_cit = obj.get("citizenship_countries")
    raw_cit = raw_cit if isinstance(raw_cit, dict) else {}
    countries = [_country(v) for v in raw_cit.get("value") or []]
    countries = [v for v in countries if v]
    cit_quote = _cited(raw_cit.get("quote"), folded) if countries else None
    named = {
        code
        for name, code in _COUNTRY_CODE.items()
        if re.search(rf"(?i)(?<!\w){re.escape(name)}(?!\w)", cit_quote or "")
    }
    if countries and not set(countries) <= named:
        dropped.append("citizenship_countries : pays absent de la citation")
        countries = []
        cit_quote = None
    if countries and cit_quote is None:
        dropped.append("citizenship_countries : citation absente ou introuvable")
        countries = []
    out["citizenship_countries"] = {"value": countries or None, "quote": cit_quote or ""}
    scalar("study_stage", "value", lambda v: v if v == "final_master" else None)
    scalar("contract_type", "value", lambda v: v if v == "work_study" else None)
    # Droit au travail : exigé sans sponsoring = bloquant (citation parlant de
    # sponsoring / autorisation / permis / visa), sponsoring proposé = ok.
    scalar("work_authorization", "value", lambda v: v if v in _WORK_AUTH else None)
    wa = out["work_authorization"]
    if wa["value"] == "required_no_sponsorship" and not fit.no_sponsorship_cited(wa["quote"]):
        dropped.append(
            "work_authorization=required_no_sponsorship : citation sans sponsoring/autorisation"
        )
        out["work_authorization"] = {"value": None, "quote": ""}
    wa_raw = obj.get("work_authorization")
    if out["work_authorization"]["value"] is not None and isinstance(wa_raw, dict):
        out["work_authorization"]["country"] = _country(wa_raw.get("country"))

    for key in _LISTS:
        kept: list[dict] = []
        for item in obj.get(key) or []:
            if not isinstance(item, dict):
                continue
            name = " ".join(str(item.get("name") or "").split())
            if not name:
                continue
            quote = _cited(item.get("quote"), folded)
            if quote is None:
                dropped.append(f"{key}:{name} : citation absente ou introuvable")
                continue
            kept.append({"name": name, "hard": bool(item.get("hard")), "quote": quote})
        out[key] = kept

    kept_sp: list[dict] = []
    for item in obj.get("spoken_languages") or []:
        if not isinstance(item, dict):
            continue
        name = " ".join(str(item.get("name") or "").split())
        if not name:
            continue
        quote = _cited(item.get("quote"), folded)
        if quote is None:
            dropped.append(f"spoken_languages:{name} : citation absente ou introuvable")
            continue
        level = " ".join(str(item.get("level") or "").split())
        kept_sp.append({"name": name, "level": level, "quote": quote})
    out["spoken_languages"] = kept_sp

    docs: list[str] = []
    for doc in obj.get("documents") or []:
        label = " ".join(str(doc or "").split())
        if not label:
            continue
        # Le libellé est lui-même la citation : il doit se lire dans l'annonce.
        if _cited(label, folded) is None:
            dropped.append(f"documents:{label[:40]} : libellé introuvable dans l'annonce")
            continue
        docs.append(label)
    out["documents"] = docs
    out = apply_text_rules(out, row.get("description"))
    out, notes = normalize(out)
    out["schema_version"] = SCHEMA_VERSION
    dropped.extend(notes)
    return out, dropped


# --------------------------------------------------------------------------- #
# Boucle — pure vis-à-vis de la base (client LLM + writer injectés)
# --------------------------------------------------------------------------- #
@dataclass
class RunReport:
    checked: int = 0
    blocking: int = 0
    ok: int = 0
    failed: int = 0
    dropped_items: int = 0
    write_failures: int = 0
    # Annonces relancées SEULES après un lot partiel / illisible (chantier LLM, point 3).
    retried_alone: int = 0
    stopped_early: bool = False
    interrupted: bool = False
    examples: list[tuple[dict, fit.Fit, list[str]]] = field(default_factory=list)


def check_rows(
    rows: list[dict],
    client: llm.LLMClient,
    write: Callable[[dict, dict, fit.Fit, list[str]], None],
    *,
    me: dict,
    today: date | None = None,
    workers: int = 1,
    batch_size: int = 1,
    max_failures: int = 3,
    log: Callable[[str], None] = print,
) -> RunReport:
    """Lots de `batch_size` annonces par appel LLM, `workers` lots en parallèle,
    écriture immédiate. Un lot partiel ou illisible relance les annonces
    manquantes SEULES ; un appel en échec ne marque rien (retenté au prochain run)."""
    today = today or date.today()
    report = RunReport()
    started = time.monotonic()
    workers = max(1, workers)
    batch_size = max(1, batch_size)

    def _request(batch: list[dict]) -> llm.Request:
        texts = [description_text(r.get("description")) for r in batch]
        system, user = build_batch_prompt(batch, texts)
        # Haiku 5.5 refuse la grammaire compilée de ce schéma (3 534 octets). Pour les
        # comptes facturés, le prompt impose le JSON puis parse_batch_response + validate
        # gardent les ids et les citations. La CLI propriétaire conserve son schéma strict.
        schema = None if client.billed else REQUIREMENTS_SCHEMA
        return system, user, _max_out(len(batch)), schema

    def _parse(batch: list[dict], comp: Completion | None) -> dict[str, dict] | None:
        """{id: objet} du lot (ids manquants absents), ou None si l'appel a échoué."""
        if comp is None:
            return None
        expected = [r["id"] for r in batch]
        try:
            payload = comp.structured if comp.structured is not None else comp.text
            by_id, problems = parse_batch_response(payload, expected)
        except Exception as exc:  # noqa: BLE001 — réponse illisible : lot à relancer
            client.record_error(exc)
            return None
        for p in problems:
            log(f"  · lot : {p}")
        return by_id

    # Mode lot (sdk, Message Batches) : tous les lots en une soumission (puis une
    # seconde pour les relances seules) ; sinon des vagues de `workers` lots.
    batch_mode = getattr(client, "batch_mode", False)

    def _ask_many(wave: list[list[dict]]) -> list[dict[str, dict] | None]:
        keys = [llm.content_key(r["id"] for r in b) for b in wave]
        comps = client.complete_each([_request(b) for b in wave], keys, pool)
        return [_parse(b, c) for b, c in zip(wave, comps, strict=True)]

    consecutive = 0
    done = 0

    def _settle(row: dict, obj: dict) -> None:
        nonlocal done
        requirements, dropped = validate(row, obj)
        verdict = fit.assess(requirements, me, today)
        try:
            write(row, requirements, verdict, dropped)
        except WriteError as exc:
            report.write_failures += 1
            if report.write_failures <= 3:
                log(f"  ⚠ écriture impossible ({exc}) — annonce laissée candidate")
            return
        done += 1
        report.checked += 1
        report.dropped_items += len(dropped)
        if verdict.verdict == fit.BLOQUANT:
            report.blocking += 1
        else:
            report.ok += 1
        report.examples.append((row, verdict, dropped))
        missing = [g.exigence for g in verdict.skill_gaps if g.statut == fit.MANQUANT and g.dur]
        log(
            f"  {done}/{len(rows)} — {verdict.verdict:<8} "
            f"{_trunc(row.get('company'), 16):<16} {_trunc(row.get('title'), 38):<38} "
            f"manquant : {', '.join(missing[:4]) or '—'}"
            + (f" · {len(dropped)} jetée(s)" if dropped else "")
            + f" · {time.monotonic() - started:.0f} s"
        )

    def _fail(row: dict, why: str) -> bool:
        """Compte un échec ; True si le run doit s'arrêter."""
        nonlocal consecutive
        report.failed += 1
        consecutive += 1
        log(f"  ✗ {_trunc(row.get('title'), 40)} — {why} ({consecutive} d'affilée)")
        return consecutive >= max_failures

    batches = [rows[i : i + batch_size] for i in range(0, len(rows), batch_size)]
    step = max(1, len(batches) if batch_mode else workers)
    pool = ThreadPoolExecutor(max_workers=workers)
    try:
        for w in range(0, len(batches), step):
            wave = batches[w : w + step]
            results = _ask_many(wave)
            retry: list[dict] = []
            for batch, by_id in zip(wave, results, strict=True):
                if by_id is None:
                    if len(batch) > 1:
                        consecutive += 1
                        log(f"  lot de {len(batch)} en échec → annonces relancées seules")
                        retry.extend(batch)
                    elif _fail(batch[0], "échec LLM, annonce laissée candidate"):
                        report.stopped_early = True
                    if consecutive >= max_failures:
                        report.stopped_early = True
                        break
                    continue
                consecutive = 0
                for row in batch:
                    obj = by_id.get(row["id"])
                    if obj is None:
                        if len(batch) > 1:
                            retry.append(row)
                        elif _fail(row, "réponse sans cet id, annonce laissée candidate"):
                            report.stopped_early = True
                        continue
                    _settle(row, obj)
                if report.stopped_early:
                    break
            if report.stopped_early:
                break
            if retry:
                report.retried_alone += len(retry)
                singles = _ask_many([[r] for r in retry])
                for row, by_id in zip(retry, singles, strict=True):
                    obj = None if by_id is None else by_id.get(row["id"])
                    if obj is None:
                        if _fail(row, "relance seule en échec, annonce laissée candidate"):
                            report.stopped_early = True
                            break
                        continue
                    consecutive = 0
                    _settle(row, obj)
                if report.stopped_early:
                    break
    except KeyboardInterrupt:
        report.interrupted = True
    finally:
        pool.shutdown(wait=not report.interrupted, cancel_futures=True)
    return report


# --------------------------------------------------------------------------- #
# Base
# --------------------------------------------------------------------------- #
def _scope(
    q,
    *,
    days: int | None,
    kinds: tuple[str, ...],
    today: date,
    recheck: bool = False,
    stale_only: bool = False,
):
    q = personal.without_copies(q.or_(personal.NOT_DROPPED).not_.is_("description", "null"))
    q = q.neq("kind", NOT_HERE_KIND)
    if not recheck:
        q = q.is_("requirements_checked_at", "null")
    if stale_only:
        q = q.or_(
            f"requirements.is.null,requirements->>schema_version.neq.{SCHEMA_VERSION}"
        )
    if days is not None:
        q = q.gte("deadline", today.isoformat()).lte(
            "deadline", (today + timedelta(days=days)).isoformat()
        )
    if kinds:
        q = q.in_("kind", list(kinds))
    return q


def with_direct_text(client, rows: list[dict]) -> list[dict]:
    """Une reprise d'agrégateur est analysée sur sa copie directe connue (`duplicate_of`, dans
    les deux sens), jamais sur un texte tronqué. Sans copie directe, son texte reste inchangé."""
    if not rows:
        return rows
    ids = [str(r["id"]) for r in rows]
    direct_ids = [str(r["duplicate_of"]) for r in rows if r.get("duplicate_of")]
    found: list[dict] = []
    if direct_ids:
        found += (
            client.table("opportunity")
            .select("id,duplicate_of,source,url,description")
            .in_("id", direct_ids)
            .execute()
            .data
            or []
        )
    found += (
        client.table("opportunity")
        .select("id,duplicate_of,source,url,description")
        .in_("duplicate_of", ids)
        .execute()
        .data
        or []
    )
    by_id = {str(r["id"]): r for r in rows}
    for copy in found:
        if not copy.get("description") or not direct_posting(copy.get("source"), copy.get("url")):
            continue
        target = str(copy.get("duplicate_of") or "")
        if target in by_id:
            by_id[target] = {**by_id[target], "description": copy["description"]}
        for row in rows:
            if str(row.get("duplicate_of") or "") == str(copy.get("id")):
                by_id[str(row["id"])] = {**row, "description": copy["description"]}
    return [by_id[str(r["id"])] for r in rows]


def fetch_candidates(
    client,
    *,
    days: int | None,
    kinds: tuple[str, ...],
    limit: int,
    ids: list[str] | None = None,
    today: date | None = None,
    recheck: bool = False,
    stale_only: bool = False,
) -> list[dict]:
    """Annonces jamais analysées dans le périmètre — deadline la plus proche d'abord, puis
    score. `recheck` : aussi celles déjà analysées (nouveaux champs du schéma)."""
    today = today or date.today()
    if ids:
        rows = (
            client.table(personal.VIEW)
            .select(_SELECT)
            .in_("id", ids)
            .neq("kind", NOT_HERE_KIND)
            .execute()
            .data
        )
        return with_direct_text(client, rows)
    rows: list[dict] = []
    while limit <= 0 or len(rows) < limit:
        hi = len(rows) + _PAGE - 1 if limit <= 0 else min(len(rows) + _PAGE, limit) - 1
        q = _scope(
            client.table(personal.VIEW).select(_SELECT),
            days=days,
            kinds=kinds,
            today=today,
            recheck=recheck,
            stale_only=stale_only,
        )
        page = (
            q.order("deadline", desc=False, nullsfirst=False)
            .order("score", desc=True, nullsfirst=False)
            .order("id")
            .range(len(rows), hi)
            .execute()
            .data
        )
        rows.extend(with_direct_text(client, page))
        if len(page) < _PAGE:
            break
    return rows


_PROFILE_COLUMNS = (
    "study_level,earliest_start,max_full_time_months,work_countries,languages,"
    "school,school_country,citizenships,study_year,graduation_year"
)


def profile_for(client) -> dict:
    """Le profil d'éligibilité du compte pour lequel `client` agit : le fichier `me.yaml`
    pour le propriétaire (c'est le sien), ce que le compte a déclaré dans l'app pour tout
    autre — jamais le fichier du propriétaire prêté à quelqu'un d'autre."""
    if getattr(client, "kairo_is_owner", False):
        return fit.load_me()
    rows = (
        client.table("profile")
        .select(_PROFILE_COLUMNS)
        .eq("user_id", personal.user_of(client))
        .limit(1)
        .execute()
        .data
    )
    return fit.me_from_profile(rows[0] if rows else None)


def _head(client, columns: str, *, kinds: tuple[str, ...], top: int, today: date) -> list[dict]:
    """La tête du classement du compte : les `top` offres ouvertes les mieux notées (note
    corrigée par la faisabilité) qui ont leur texte, quelle que soit leur échéance.

    Pour un autre compte que le propriétaire, jamais une offre qu'il a ajoutée à la main : son
    texte est le sien, il ne quitte pas sa lecture (docs/TENANCY.md § 9) — ni vers un modèle,
    ni vers le journal du worker."""
    q = (
        personal.without_copies(client.table(personal.VIEW).select(columns))
        .gt("score", 0)
        .not_.is_("description", "null")
        .neq("kind", NOT_HERE_KIND)
        .or_(f"deadline.is.null,deadline.gte.{today.isoformat()}")
    )
    if not getattr(client, "kairo_is_owner", False):
        q = q.is_("added_by", "null")
    if kinds:
        q = q.in_("kind", list(kinds))
    rows = q.order("score", desc=True).order("id").limit(max(0, top)).execute().data
    return with_direct_text(client, rows)


def fetch_top(
    client, *, kinds: tuple[str, ...], top: int, limit: int = 0, today: date | None = None
) -> tuple[list[dict], int]:
    """Dans la tête du classement du compte, les annonces jamais analysées — au plus `limit`
    (0 = toutes ; le worker y met le reste du quota du jour d'un compte public). Rend (à
    analyser, taille de la tête).

    C'est ce que le compte regarde en premier : l'éligibilité y est calculée d'abord. À
    chaque passe, seules les offres ENTRÉES dans la tête depuis la dernière coûtent un appel."""
    head = _head(
        client,
        _SELECT + ",requirements_checked_at",
        kinds=kinds,
        top=top,
        today=today or date.today(),
    )
    unread = [r for r in head if not r.get("requirements_checked_at")]
    return (unread[:limit] if limit > 0 else unread), len(head)


def judge_head(
    client, me: dict, *, kinds: tuple[str, ...], top: int, today: date | None = None
) -> int:
    """Dans la tête du classement du compte, les annonces DÉJÀ lues (leurs exigences sont un
    fait du catalogue, lues pour ce compte ou pour un autre) : le verdict est calculé avec SON
    profil, et écrit quand il manque ou qu'il n'est plus celui de son profil d'aujourd'hui
    (il a changé son niveau, ses pays…). Aucun appel LLM, rien à payer. Rend le nombre de
    verdicts écrits."""
    today = today or date.today()
    columns = (
        "id,requirements,requirements_checked_at,fit_checked_at,fit_verdict,fit_gaps,skill_gaps"
    )
    head = _head(client, columns, kinds=kinds, top=top, today=today)
    done = 0
    for row in head:
        if not row.get("requirements_checked_at"):
            continue
        verdict = fit.assess(row.get("requirements") or {}, me, today).to_columns()
        current = {k: row.get(k) or ([] if k != "fit_verdict" else None) for k in verdict}
        if row.get("fit_checked_at") and current == verdict:
            continue
        payload = {**verdict, "fit_checked_at": datetime.now(UTC).isoformat()}
        db.update_offer(client, row["id"], payload)
        done += 1
    return done


def count_candidates(
    client,
    *,
    days: int | None,
    kinds: tuple[str, ...],
    today: date | None = None,
    recheck: bool = False,
    stale_only: bool = False,
) -> int | None:
    try:
        q = client.table(personal.VIEW).select("id", count="exact", head=True)
        return (
            _scope(
                q,
                days=days,
                kinds=kinds,
                today=today or date.today(),
                recheck=recheck,
                stale_only=stale_only,
            )
            .execute()
            .count
        )
    except Exception:  # noqa: BLE001 — purement informatif
        return None


def make_writer(
    client, log_path: Path | None = LOG_PATH
) -> Callable[[dict, dict, fit.Fit, list[str]], None]:
    """Écrit exigences + verdict + écarts, marque l'annonce analysée. Jamais `score`.

    Les exigences sont un fait de l'annonce (catalogue, pour tous les comptes) ; le verdict
    et les écarts dépendent du profil : ils vont à la lecture du compte du client."""

    def write(row: dict, requirements: dict, verdict: fit.Fit, dropped: list[str]) -> None:
        now = datetime.now(UTC).isoformat()
        payload = {
            "requirements": requirements,
            "requirements_checked_at": now,
            **verdict.to_columns(),
            "fit_checked_at": now,
        }
        assert "score" not in payload and "score_reason" not in payload  # module à part
        for attempt in range(_WRITE_RETRIES):
            try:
                db.update_offer(client, row["id"], payload, shared_fact=True)
                break
            except Exception as exc:  # noqa: BLE001 — réseau/PostgREST : on retente
                if attempt == _WRITE_RETRIES - 1:
                    raise WriteError(f"{type(exc).__name__}: {exc}") from exc
                time.sleep(_WRITE_BACKOFF * (attempt + 1))
        if log_path is not None:
            log_path.parent.mkdir(parents=True, exist_ok=True)
            with log_path.open("a", encoding="utf-8") as fh:
                fh.write(
                    json.dumps(
                        {
                            "at": now,
                            "id": row["id"],
                            "title": row.get("title"),
                            "company": row.get("company"),
                            "verdict": verdict.verdict,
                            "bloquant": fit.blocking_reasons(verdict.fit_gaps),
                            "manquant": [
                                g.exigence for g in verdict.skill_gaps if g.statut == fit.MANQUANT
                            ],
                            "dropped": dropped,
                        },
                        ensure_ascii=False,
                    )
                    + "\n"
                )

    return write


def refit(
    client, me: dict, today: date | None = None, log: Callable[[str], None] = print
) -> tuple[int, int]:
    """me.yaml (ou une règle de cohérence) a changé : renormalise les exigences stockées
    et recalcule verdict + écarts — aucun appel LLM."""
    today = today or date.today()
    done = blocking = 0
    offset = 0
    while True:
        page = (
            client.table(personal.VIEW)
            .select(_FIT_SELECT)
            .not_.is_("requirements", "null")
            .neq("kind", NOT_HERE_KIND)
            .order("id")
            .range(offset, offset + _PAGE - 1)
            .execute()
            .data
        )
        for row in page:
            stored = row.get("requirements") or {}
            req, notes = normalize(apply_text_rules(stored, row.get("description")))
            verdict = fit.assess(req, me, today)
            payload = {**verdict.to_columns(), "fit_checked_at": datetime.now(UTC).isoformat()}
            if notes or req != stored:
                payload["requirements"] = req
                log(f"  {row.get('company')} — {row.get('title')} : {'; '.join(notes)}")
            db.update_offer(client, row["id"], payload, shared_fact=True)
            done += 1
            blocking += verdict.verdict == fit.BLOQUANT
        offset += len(page)
        if len(page) < _PAGE:
            break
        log(f"  {done} recalculée(s)…")
    return done, blocking


# --------------------------------------------------------------------------- #
# Compte-rendu
# --------------------------------------------------------------------------- #
def _trunc(s: str | None, n: int) -> str:
    s = " ".join((s or "").split())
    return s if len(s) <= n else s[: n - 1] + "…"


def _fmt_duration(seconds: float) -> str:
    m, s = divmod(int(seconds), 60)
    return f"{m} min {s:02d} s" if m else f"{s} s"


def print_examples(report: RunReport, n: int) -> None:
    blocking = [(r, v, d) for r, v, d in report.examples if v.verdict == fit.BLOQUANT]
    if blocking:
        print(f"\nBloquantes ({min(n, len(blocking))} sur {len(blocking)}) :")
        for row, v, _d in blocking[:n]:
            print(f"  {_trunc(row.get('company'), 18):<18} {_trunc(row.get('title'), 44):<44}")
            for g in v.fit_gaps:
                if g.bloquant:
                    print(f"      ✗ {g.exigence} — « {_trunc(g.citation, 90)} »")
    dropped = [(r, d) for r, _v, d in report.examples if d]
    if dropped:
        k = min(max(3, n // 2), len(dropped))
        print(f"\nExigences jetées par la validation ({k} annonce(s) sur {len(dropped)}) :")
        for row, d in dropped[:k]:
            print(f"  {_trunc(row.get('title'), 44):<44}  {'; '.join(d)[:120]}")


def main() -> None:
    sys.stdout.reconfigure(line_buffering=True)  # type: ignore[union-attr]
    load_dotenv(ROOT / ".env")
    ap = argparse.ArgumentParser(
        description="Extrait les exigences des annonces (CLI Claude Code, gratuit)."
    )
    ap.add_argument(
        "--backend",
        default=None,
        choices=["mock"],
        help="tests seulement (mock) ; sinon le backend découle de l'utilisateur (routing.py)",
    )
    ap.add_argument("--model", default=llm.default_model())
    ap.add_argument(
        "--days", type=int, default=DEFAULT_DAYS, help="deadline dans les N jours (0 = sans borne)"
    )
    ap.add_argument(
        "--kind",
        action="append",
        default=None,
        help="type d'annonce (répétable ; défaut internship ; « all » = tous)",
    )
    ap.add_argument("--limit", type=int, default=0, help="annonces par run (0 = tout le périmètre)")
    ap.add_argument(
        "--top",
        type=int,
        default=0,
        metavar="N",
        help="la tête du classement : les N offres ouvertes les mieux notées, sans condition "
        "d'échéance (remplace --days ; --limit borne alors les nouvelles lectures)",
    )
    ap.add_argument("--ids", default=None, help="ids précis, séparés par des virgules")
    ap.add_argument(
        "--batch-size",
        type=int,
        default=DEFAULT_BATCH,
        help=f"annonces par appel LLM (défaut {DEFAULT_BATCH} ; 1 = une annonce par appel)",
    )
    ap.add_argument("--workers", type=int, default=3, help="lots en parallèle (défaut 3)")
    ap.add_argument("--max-failures", type=int, default=3, help="arrêt après N échecs d'affilée")
    ap.add_argument("--show", type=int, default=8, help="exemples affichés en fin de run")
    ap.add_argument(
        "--dry-run", action="store_true", help="plan seul : aucun appel, aucune écriture"
    )
    ap.add_argument(
        "--recheck",
        action="store_true",
        help="ré-analyse aussi les annonces déjà vues (schéma d'exigences enrichi)",
    )
    ap.add_argument(
        "--stale-schema",
        action="store_true",
        help="ré-analyse seulement les annonces lues avant le schéma courant des exigences",
    )
    ap.add_argument(
        "--refit",
        action="store_true",
        help="recalcule verdicts et écarts depuis les exigences stockées",
    )
    ap.add_argument("--usage-json", default=None, help="compteurs du run (worker de la file)")
    args = ap.parse_args()
    started = time.monotonic()

    client = db.get_client()
    me = profile_for(client)
    if args.refit:
        done, blocking = refit(client, me)
        print(
            f"Recalculé : {done} annonce(s), {blocking} bloquante(s) — "
            "depuis le profil du compte, aucun appel LLM."
        )
        return
    if not args.dry_run and not switches.is_on("ai_scoring", client):
        switches.say_off("ai_scoring", "exigences")
        return

    kinds: tuple[str, ...] = tuple(args.kind) if args.kind else DEFAULT_KINDS
    if "all" in kinds:
        kinds = ()
    days = args.days if args.days > 0 else None
    ids = [s.strip() for s in args.ids.split(",") if s.strip()] if args.ids else None

    route = routing.resolve_for_user(model=args.model, failure_mode="none", override=args.backend)
    llm_client, notes = route.client, route.notes
    llm_client.auto_degrade = False
    for n in notes:
        print(f"  · {n}")
    if isinstance(llm_client, llm.MockClient):
        print("Claude Code CLI indisponible → rien à faire (rien d'inventé).")
        raise SystemExit(2)
    if llm_client.billed and routing.is_owner(route.user_email):
        # Jamais un appel facturé pour le propriétaire ; un externe est servi par sdk.
        raise SystemExit("Backend facturé refusé pour le propriétaire (abonnement seulement).")

    if args.top > 0 and not ids:
        if not args.dry_run:
            judged = judge_head(client, me, kinds=kinds, top=args.top)
            if judged:
                print(f"  · {judged} annonce(s) déjà lue(s) : verdict calculé, sans appel")
        rows, head = fetch_top(client, kinds=kinds, top=args.top, limit=args.limit)
        total = len(rows)
        kinds_label = "/".join(kinds) or "tous types"
        scope = f"{kinds_label}, tête du classement ({head} offre(s) avec texte)"
    else:
        recheck = args.recheck or args.stale_schema
        total = count_candidates(
            client,
            days=days,
            kinds=kinds,
            recheck=recheck,
            stale_only=args.stale_schema,
        )
        rows = fetch_candidates(
            client,
            days=days,
            kinds=kinds,
            limit=args.limit,
            ids=ids,
            recheck=recheck,
            stale_only=args.stale_schema,
        )
        horizon = f"< {days} j" if days else "sans borne"
        scope = f"{'/'.join(kinds) or 'tous types'}, deadline {horizon}"
    print(
        f"▸ exigences : {total if total is not None else '?'} annonce(s) "
        f"{'à ré-analyser' if args.recheck or args.stale_schema else 'jamais analysée(s)'} "
        f"({scope}) "
        f"→ {len(rows)} ce run · {'facturé (API)' if llm_client.billed else 'gratuit'} — "
        f"{llm_client.mode}, modèle {args.model}"
    )
    if not rows:
        print("Rien à analyser — périmètre à jour.")
        llm.write_usage_json(
            args.usage_json, llm_client, scored=0, planned=0, remaining=0, nothing_to_do=True
        )
        return
    jobs.enable_batch_mode(llm_client, client)
    bs = max(1, args.batch_size)
    n_calls = (len(rows) + bs - 1) // bs
    if args.dry_run:
        print(
            f"--dry-run : {n_calls} appel(s) LLM prévus (lots de ≤{bs} annonce(s)). "
            "Aucune écriture."
        )
        return
    workers = limiter.effective_workers(args.workers)
    print(
        f"▸ {n_calls} lot(s) de ≤{bs}, {workers} en parallèle"
        f"{limiter.workers_note(args.workers, workers)} — Ctrl-C reprend au prochain run"
    )
    report = RunReport()
    written = 0
    inner = make_writer(client)

    def write(*row_and_verdict) -> None:
        nonlocal written
        inner(*row_and_verdict)
        written += 1

    try:
        report = check_rows(
            rows,
            llm_client,
            write,
            me=me,
            workers=workers,
            batch_size=bs,
            max_failures=args.max_failures,
        )
    finally:
        # sdk seulement. Même si la passe casse en route : le coût ET les annonces déjà
        # écrites comptent dans les plafonds et dans le quota du jour du compte, sinon la
        # reprise les repaierait sans les voir.
        routing.record_usage_env(route, "requirements", items=max(report.checked, written))

    st = llm_client.stats
    print(
        f"\nTerminé : {report.checked} annonce(s) analysée(s) en "
        f"{_fmt_duration(time.monotonic() - started)} · "
        f"{report.blocking} bloquante(s), {report.ok} ok · "
        f"{report.dropped_items} exigence(s) jetée(s) "
        f"(citation introuvable) · {report.failed} annonce(s) en échec"
        + (f" · {report.retried_alone} relancée(s) seule(s)" if report.retried_alone else "")
        + (
            f" · coût ${st.cost_usd:.4f} (API, facturé au compte)"
            if llm_client.billed
            else f" · coût nominal ${st.cost_usd:.2f} (abonnement Claude Code, non facturé)"
        )
    )
    if report.write_failures:
        print(
            f"  ⚠ {report.write_failures} annonce(s) non écrite(s) (base injoignable) — "
            "retentées au prochain run"
        )
    if report.interrupted:
        print("  · interrompu (Ctrl-C) — relance pour reprendre")
    if report.stopped_early:
        print(
            f"  ⚠ arrêt après {args.max_failures} échec(s) d'affilée — "
            "CLI indisponible ? Relance plus tard."
        )
    for e in list(dict.fromkeys(st.errors))[:3]:
        print(f"  ⚠ {e}")
    print_examples(report, args.show)
    # Ce qui reste à lire dans CE périmètre : la tête du classement, ou la fenêtre d'échéances.
    if args.top > 0 and not ids:
        remaining = max(0, len(rows) - report.checked)
    else:
        remaining = count_candidates(client, days=days, kinds=kinds)
    if remaining is not None:
        print(
            f"\nReste dans le périmètre : {remaining} annonce(s) jamais analysée(s)"
            + (" — à jour." if not remaining else ".")
        )
    print("Agrégat : uv run python requirements_report.py")
    llm.write_usage_json(
        args.usage_json,
        llm_client,
        scored=report.checked,
        planned=len(rows),
        remaining=remaining or 0,
        blocking=report.blocking,
        failed=report.failed,
        stopped_early=report.stopped_early,
        nothing_to_do=not remaining,
    )
    sys.stdout.flush()
    if report.interrupted:
        os._exit(130)
    if report.stopped_early:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
