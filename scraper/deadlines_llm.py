"""Relecture LLM des annonces sans deadline — option B, LOCAL et GRATUIT.

    uv run python deadlines_llm.py --limit 200     # relit 200 annonces via la CLI Claude Code
    uv run python deadlines_llm.py --dry-run       # plan : combien de candidates, aucun appel
    uv run python deadlines_llm.py --limit 0       # tout le backlog, par lots, reprise possible

L'extracteur par règles (`deadlines.py`) ne lit que les formules explicites.
Ce script fait relire par un LLM les annonces qui ont DÉJÀ une description en
base mais aucune deadline, pour attraper les formulations que les règles
ratent (« Please complete your application before October 9, 2026 », « we
review applications until… »). Périmètre et garde-fous :

- **backend `claude-cli` uniquement** (abonnement Claude Code, aucun appel
  facturé, aucune clé API) — un backend facturé est refusé ;
- seules les annonces avec description non vide, sans deadline, hors
  événements (hackathon, conférence : leurs dates vivent dans starts_at/ends_at)
  et hors offres écartées par les règles ; les plus pertinentes d'abord (score) ;
  les annonces LinkedIn sans description sont hors périmètre (pas de fetch) ;
- **jamais de date inventée** : la date doit être CITÉE mot pour mot dans
  l'annonce (la citation est vérifiée), avec jour et mois explicites ; année
  déduite seulement de la date de publication ; « rolling / open until
  filled », « end of October », « 8/12/2026 » (ambigu), date de début de
  contrat ou de diplôme, date incohérente (avant la publication, > 2 ans) →
  rien n'est écrit ; en cas de doute du LLM (`confidence != high`), rien ;
- **reprise par lots** : chaque annonce relue est marquée
  (`deadline_llm_checked_at`, migration 011), qu'une deadline ait été trouvée
  ou non ; relancer la même commande reprend là où on s'est arrêté (Ctrl-C
  compris). Un lot en échec (CLI indisponible, réponse illisible) n'écrit rien
  et sera retenté ; après --max-failures échecs d'affilée, le run s'arrête.

Chaque deadline écrite est journalisée avec sa citation dans
`output/deadlines_llm.jsonl` (contrôle a posteriori).
"""

from __future__ import annotations

import argparse
import html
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
from backfill_deadlines import coverage
from deadlines import (
    _DATE_RE,
    _MONTHS,
    MAX_PAST_DAYS,
    _candidates,
    _clean,
    _plausible,
)
from scoring import jobs, limiter, llm, routing

ROOT = Path(__file__).resolve().parent
LOG_PATH = ROOT / "output" / "deadlines_llm.jsonl"

_BATCH = 8
_PAGE = 100
_WRITE_RETRIES = 3
_WRITE_BACKOFF = 2.0
_SELECT = "id,title,company,kind,source,posted_at,scraped_at,score,description"

# Extraits envoyés au LLM : fenêtre autour de chaque signal de date, bornée
# par annonce (les descriptions font 5 000 caractères en médiane, 25 000 au
# pire : on n'envoie que ce qui peut porter une date).
SNIPPET_RADIUS = 160
SNIPPET_MAX_CHARS = 1400

_HTML_TAG_RE = re.compile(r"<[^>]+>")
_WS_RE = re.compile(r"\s+")
_MONTH_WORDS = "|".join(sorted(_MONTHS, key=len, reverse=True))
# Ce qui peut porter une date : une année, un nom de mois, une date numérique.
_SIGNAL_RE = re.compile(
    rf"\b20\d\d\b|(?<![^\W\d_])(?:{_MONTH_WORDS})\.?(?![^\W\d_])"
    r"|(?<![\d/.])\d{1,2}[/.]\d{1,2}(?:[/.]\d{2,4})?(?![\d/.])",
    re.I,
)
# Une fenêtre qui parle de candidature passe avant une fenêtre qui parle
# d'autre chose quand il faut couper (les dates de stage, de diplôme ou de
# publication sont légion ; la clôture est souvent en fin d'annonce).
_CUE_RE = re.compile(
    r"appl(?:y|ications?|ication)|deadline|clos(?:e|es|ing)|until|before|no later"
    r"|candidat|postul|limite|jusqu|avant le|cl[oô]ture|sluit|solliciteer|bewerb"
    r"|frist|plazo|fecha|submit|submission|dossier|inscription|register",
    re.I,
)
# Citation qui n'est PAS une clôture de candidature : on refuse même si le
# LLM l'a prise pour telle.
_NOT_DEADLINE_RE = re.compile(
    r"start(?:ing)?\s+date|start\s+on|starts?\s+in|date\s+de\s+d[ée]but|d[ée]but\s+(?:du|de|le)"
    r"|prise\s+de\s+poste|posted|publi[ée]|date\s+posted|graduat|dipl[oô]m"
    r"|available\s+(?:from|to\s+start)|disponib|interview|entretien|onboarding"
    r"|orientation|term\s+dates?|internship\s+(?:dates?|period|runs)|end\s+date|date\s+de\s+fin"
    r"|rolling|until\s+filled|as\s+soon\s+as|\btbc\b|\btbd\b|until\s+further",
    re.I,
)
_YEAR_RE = re.compile(r"(?<!\d)(20\d\d)(?!\d)")


class WriteError(RuntimeError):
    """Écriture en base impossible après plusieurs tentatives — la ligne reste candidate."""


@dataclass(slots=True)
class Verdict:
    """Issue de la relecture d'UNE annonce.

    - ``found``    : deadline sûre, citée dans l'annonce → écrite ;
    - ``none``     : rien lu (ou aucun signal de date) → seulement marquée relue ;
    - ``rejected`` : le LLM a proposé une date que la validation refuse → marquée
      relue, rien d'écrit (jamais de date douteuse en base).
    """

    status: str
    deadline: str | None = None
    quote: str = ""
    note: str = ""


# --------------------------------------------------------------------------- #
# Extraits
# --------------------------------------------------------------------------- #
def _plain(text: str) -> str:
    """Description → texte brut : HTML des ATS et markdown de JobSpy retirés."""
    text = html.unescape(_HTML_TAG_RE.sub(" ", text))
    return _WS_RE.sub(" ", _clean(text)).strip()


def date_snippets(
    text: str | None, *, radius: int = SNIPPET_RADIUS, max_chars: int = SNIPPET_MAX_CHARS
) -> str | None:
    """Fenêtres de texte autour de chaque signal de date, fusionnées, bornées.

    None si la description ne porte aucun signal de date : inutile d'appeler
    le LLM, il n'y a rien à lire. Quand il faut couper, les fenêtres qui
    parlent de candidature passent d'abord, puis les autres dans l'ordre.
    """
    if not text:
        return None
    plain = _plain(text)
    spans: list[tuple[int, int]] = []
    for m in _SIGNAL_RE.finditer(plain):
        lo, hi = max(0, m.start() - radius), min(len(plain), m.end() + radius)
        if spans and lo <= spans[-1][1]:
            spans[-1] = (spans[-1][0], max(spans[-1][1], hi))
        else:
            spans.append((lo, hi))
    if not spans:
        return None
    windows = [plain[lo:hi].strip() for lo, hi in spans]
    ranked = sorted(range(len(windows)), key=lambda i: (not _CUE_RE.search(windows[i]), i))
    kept: set[int] = set()
    used = 0
    for i in ranked:
        w = windows[i]
        if used + len(w) > max_chars:
            if not kept:  # première fenêtre trop longue : on la tronque plutôt que rien
                windows[i] = w[:max_chars]
                kept.add(i)
            break
        kept.add(i)
        used += len(w) + 3
    return " … ".join(windows[i] for i in sorted(kept))


# --------------------------------------------------------------------------- #
# Prompt et parsing
# --------------------------------------------------------------------------- #
# Schéma de la réponse (structured outputs SDK, `--json-schema` CLI) : un objet
# {"items": [...]} — deadline null autorisée, quote et confidence facultatives.
DEADLINE_SCHEMA: dict = {
    "type": "object",
    "properties": {
        "items": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "i": {"type": "integer"},
                    "deadline": {"anyOf": [{"type": "string"}, {"type": "null"}]},
                    "quote": {"type": "string"},
                    "confidence": {"type": "string", "enum": ["high", "low"]},
                },
                "required": ["i", "deadline", "quote", "confidence"],
                "additionalProperties": False,
            },
        }
    },
    "required": ["items"],
    "additionalProperties": False,
}


def build_prompt(rows: list[dict], snippets: list[str], today: date) -> tuple[str, str]:
    system = (
        "Tu lis des extraits d'annonces (stages, postes, programmes) et tu cherches "
        "UNIQUEMENT la DATE LIMITE DE CANDIDATURE : la date avant laquelle il faut "
        "postuler / déposer son dossier / s'inscrire.\n\n"
        "Règles strictes :\n"
        "- Ne renvoie une date QUE si l'extrait dit explicitement qu'elle borne la "
        "candidature (« apply by », « applications close », « deadline », « submit "
        "your application before », « candidatures jusqu'au », « date limite », "
        "« sluitingsdatum », « Bewerbungsfrist », « fecha límite »… quelle que soit "
        "la langue ou la tournure).\n"
        "- N'est PAS une date limite de candidature : un début de contrat ou de stage, "
        "une période de stage (« September 14 - December 4 »), une date de "
        "publication, d'entretien, d'événement, de fin de contrat, de diplôme "
        "(« graduating by May 2027 »), une disponibilité (« available from »).\n"
        "- « rolling », « open until filled », « as soon as possible », « until "
        "further notice » → null.\n"
        "- Une date sans jour précis (« end of October », « mid-November », "
        "« Q4 2026 ») → null. Ne complète jamais, ne déduis jamais.\n"
        "- Jour et mois écrits mais pas l'année → l'année la plus proche APRÈS la "
        "date de publication indiquée.\n"
        "- Plusieurs lectures possibles (« 8/12/2026 » : jour/mois ou mois/jour) ou "
        "plusieurs dates candidates → null.\n\n"
        "Pour CHAQUE annonce numérotée, renvoie un objet :\n"
        '{"i": <numéro>, "deadline": "AAAA-MM-JJ" ou null, '
        '"quote": "<citation EXACTE de l\'extrait, 10 à 120 caractères, contenant la '
        'date et la formule de clôture>", "confidence": "high" ou "low"}\n'
        "Sans deadline : {\"i\": <numéro>, \"deadline\": null, \"quote\": \"\", "
        "\"confidence\": \"low\"}.\n"
        "Réponds UNIQUEMENT par un objet JSON {\"items\": [...]}, un objet par annonce, "
        "dans l'ordre, sans aucun texte autour."
    )
    lines: list[str] = []
    for i, (row, snip) in enumerate(zip(rows, snippets, strict=True), start=1):
        lines.append(
            f"Annonce {i}\n"
            f"Titre: {(row.get('title') or '').strip()}\n"
            f"Société: {(row.get('company') or '').strip() or '(inconnue)'}\n"
            f"Type: {(row.get('kind') or 'job').strip()}\n"
            f"Publiée le: {_reference(row, today).isoformat()}\n"
            f"Extraits: {snip}"
        )
    user = (
        f"Aujourd'hui : {today.isoformat()}. {len(rows)} annonce(s) à relire :\n\n"
        + "\n\n".join(lines)
    )
    return system, user


def parse_response(payload: str | dict | list, n: int) -> dict[int, dict]:
    """Réponse LLM (texte, ou objet déjà validé par le schéma) → {numéro: objet}.
    Les objets malformés sont ignorés."""
    if isinstance(payload, str):
        data = llm._extract_json_array(payload)
    else:
        data = llm._unwrap_items(payload)
        if data is None:
            raise ValueError("réponse structurée sans tableau « items »")
    out: dict[int, dict] = {}
    for pos, obj in enumerate(data, start=1):
        if not isinstance(obj, dict):
            continue
        try:
            idx = int(obj.get("i", pos))
        except (TypeError, ValueError):
            idx = pos
        if 1 <= idx <= n:
            out[idx] = obj
    return out


# --------------------------------------------------------------------------- #
# Validation — la date doit être CITÉE, jamais déduite
# --------------------------------------------------------------------------- #
def _reference(row: dict, today: date) -> date:
    """Publication si connue, sinon premier passage du scraper, sinon aujourd'hui."""
    for key in ("posted_at", "scraped_at"):
        raw = row.get(key)
        if raw:
            try:
                return date.fromisoformat(str(raw)[:10])
            except ValueError:
                continue
    return today


def _fold(s: str) -> str:
    """Forme comparable : minuscules, ponctuation et espaces neutralisés."""
    return re.sub(r"[^0-9a-zÀ-ɏ]+", " ", _plain(s).lower()).strip()


def _month_in(folded: str, month: int) -> bool:
    return any(
        v == month and re.search(rf"(?<![^\W\d_]){re.escape(name)}(?![^\W\d_])", folded)
        for name, v in _MONTHS.items()
    )


def _next_occurrence(month: int, day: int, reference: date) -> date | None:
    """Première date (mois, jour) qui n'est pas nettement avant la publication."""
    floor = reference - timedelta(days=MAX_PAST_DAYS)
    for year in range(reference.year - 1, reference.year + 3):
        try:
            d = date(year, month, day)
        except ValueError:
            return None
        if d >= floor:
            return d
    return None


def validate(row: dict, obj: dict | None, today: date) -> Verdict:
    """Verdict sur la proposition du LLM pour `row` — conservateur par construction."""
    if not obj or not obj.get("deadline"):
        return Verdict("none", note="aucune deadline lue")
    if (row.get("kind") or "") in db.EVENT_KINDS:
        return Verdict("rejected", note="événement : hors périmètre")
    if str(obj.get("confidence") or "").strip().lower() != "high":
        return Verdict("rejected", note="confiance basse")
    try:
        dl = date.fromisoformat(str(obj["deadline"]).strip()[:10])
    except ValueError:
        return Verdict("rejected", note=f"date illisible ({obj['deadline']!r})")
    quote = str(obj.get("quote") or "").strip()
    fq = _fold(quote)
    if len(fq) < 6:
        return Verdict("rejected", dl.isoformat(), quote, "citation absente")
    if fq not in _fold(row.get("description") or ""):
        return Verdict("rejected", dl.isoformat(), quote, "citation introuvable dans l'annonce")
    if _NOT_DEADLINE_RE.search(quote):
        return Verdict("rejected", dl.isoformat(), quote, "citation : pas une clôture")
    reference = _reference(row, today)
    if not _plausible(dl, reference):
        return Verdict("rejected", dl.isoformat(), quote, "hors fenêtre de plausibilité")

    # 1) La citation porte une date complète : elle doit se lire sans ambiguïté
    #    et donner exactement la date proposée.
    matches = list(_DATE_RE.finditer(_clean(quote)))
    if matches:
        for m in matches:
            readings = {d for d in _candidates(m) if _plausible(d, reference)}
            if readings == {dl}:
                return Verdict("found", dl.isoformat(), quote, "date citée")
            if len(readings) > 1 and dl in readings:
                return Verdict("rejected", dl.isoformat(), quote, "date ambiguë (jj/mm ou mm/jj)")
        return Verdict("rejected", dl.isoformat(), quote, "la date citée ne correspond pas")

    # 2) Pas de date complète : jour ET mois doivent être écrits, l'année vient
    #    de la publication (première occurrence à venir) — sinon c'est déduit.
    year_in_quote = _YEAR_RE.search(quote)
    if year_in_quote and int(year_in_quote.group(1)) != dl.year:
        return Verdict("rejected", dl.isoformat(), quote, "année citée différente")
    if not re.search(rf"(?<!\d)0?{dl.day}(?!\d)", fq):
        return Verdict("rejected", dl.isoformat(), quote, "jour absent de la citation")
    if not _month_in(fq, dl.month):
        return Verdict("rejected", dl.isoformat(), quote, "mois absent de la citation")
    if not year_in_quote and _next_occurrence(dl.month, dl.day, reference) != dl:
        return Verdict("rejected", dl.isoformat(), quote, "année déduite incohérente")
    return Verdict("found", dl.isoformat(), quote, "jour et mois cités, année de publication")


# --------------------------------------------------------------------------- #
# Boucle — pure vis-à-vis de la base (client LLM + writer injectés)
# --------------------------------------------------------------------------- #
@dataclass
class RunReport:
    checked: int = 0  # annonces marquées relues (found + none + rejected)
    found: int = 0
    rejected: int = 0
    no_signal: int = 0  # aucune date dans la description : relue sans appel LLM
    batches: int = 0
    failed_batches: int = 0
    write_failures: int = 0
    stopped_early: bool = False
    interrupted: bool = False
    examples: list[tuple[dict, Verdict]] = field(default_factory=list)
    rejected_examples: list[tuple[dict, Verdict]] = field(default_factory=list)


def check_rows(
    rows: list[dict],
    client: llm.LLMClient,
    write: Callable[[dict, Verdict], None],
    *,
    today: date | None = None,
    workers: int = 1,
    batch_size: int = _BATCH,
    max_failures: int = 3,
    log: Callable[[str], None] = print,
) -> RunReport:
    """Relit `rows` par lots ; chaque verdict est écrit immédiatement via `write`.

    Un lot dont l'appel LLM échoue n'écrit rien (les annonces restent
    candidates) ; après `max_failures` échecs d'affilée on s'arrête.
    """
    today = today or date.today()
    report = RunReport()
    started = time.monotonic()
    workers = max(1, workers)

    # Sans signal de date, rien à lire : marquée relue sans appel.
    to_ask: list[tuple[dict, str]] = []
    for row in rows:
        snip = date_snippets(row.get("description"))
        if snip is None:
            _write_verdict(row, Verdict("none", note="aucun signal de date"), write, report, log)
            report.no_signal += 1
        else:
            to_ask.append((row, snip))
    if report.no_signal:
        log(f"  {report.no_signal} annonce(s) sans aucune date dans le texte — relues sans appel")

    batches = [to_ask[i : i + batch_size] for i in range(0, len(to_ask), batch_size)]

    def _request(batch: list[tuple[dict, str]]) -> tuple[str, str, int, dict]:
        b_rows = [r for r, _ in batch]
        system, user = build_prompt(b_rows, [s for _, s in batch], today)
        return system, user, min(4096, 256 + 120 * len(batch)), DEADLINE_SCHEMA

    def _one(req: tuple[str, str, int, dict]):
        try:
            return client.complete_structured(*req)
        except Exception as exc:  # noqa: BLE001 — un lot qui plante ne bloque rien
            with client._lock:
                client.stats.errors.append(f"{type(exc).__name__}: {exc}")
            return None

    def _parse(batch: list[tuple[dict, str]], comp) -> dict[int, dict] | None:
        if comp is None:
            return None
        try:
            payload = comp.structured if comp.structured is not None else comp.text
            return parse_response(payload, len(batch))
        except Exception as exc:  # noqa: BLE001
            with client._lock:
                client.stats.errors.append(f"{type(exc).__name__}: {exc}")
            return None

    # Mode lot (sdk, Message Batches) : tous les lots en une soumission ; sinon des
    # vagues de `workers` lots en parallèle.
    batch_mode = getattr(client, "batch_mode", False)
    step = max(1, len(batches) if batch_mode else workers)
    consecutive = 0
    pool = ThreadPoolExecutor(max_workers=workers)
    try:
        for w in range(0, len(batches), step):
            wave = batches[w : w + step]
            reqs = [_request(b) for b in wave]
            comps = client.complete_many(reqs) if batch_mode else list(pool.map(_one, reqs))
            results = [_parse(b, c) for b, c in zip(wave, comps, strict=True)]
            for k, (batch, parsed) in enumerate(zip(wave, results, strict=True)):
                n = w + k + 1
                report.batches += 1
                elapsed = time.monotonic() - started
                if parsed is None:
                    report.failed_batches += 1
                    consecutive += 1
                    log(
                        f"  lot {n}/{len(batches)} — échec LLM, {len(batch)} annonce(s) "
                        f"laissée(s) candidates ({consecutive} échec(s) d'affilée)"
                    )
                    if consecutive >= max_failures:
                        report.stopped_early = True
                        break
                    continue
                consecutive = 0
                found_here = 0
                for i, (row, _snip) in enumerate(batch, start=1):
                    verdict = validate(row, parsed.get(i), today)
                    if _write_verdict(row, verdict, write, report, log):
                        found_here += verdict.status == "found"
                log(
                    f"  lot {n}/{len(batches)} — {found_here}/{len(batch)} deadline(s) · "
                    f"cumul {report.found} trouvée(s), {report.checked} relue(s) · {elapsed:.0f} s"
                )
            if report.stopped_early:
                break
    except KeyboardInterrupt:
        report.interrupted = True
    finally:
        pool.shutdown(wait=not report.interrupted, cancel_futures=True)
    return report


def _write_verdict(
    row: dict,
    verdict: Verdict,
    write: Callable[[dict, Verdict], None],
    report: RunReport,
    log: Callable[[str], None],
) -> bool:
    try:
        write(row, verdict)
    except WriteError as exc:
        report.write_failures += 1
        if report.write_failures <= 3:
            log(f"  ⚠ écriture impossible ({exc}) — annonce laissée candidate")
        return False
    report.checked += 1
    if verdict.status == "found":
        report.found += 1
        report.examples.append((row, verdict))
    elif verdict.status == "rejected":
        report.rejected += 1
        report.rejected_examples.append((row, verdict))
    return True


# --------------------------------------------------------------------------- #
# Base
# --------------------------------------------------------------------------- #
def fetch_candidates(client, limit: int) -> list[dict]:
    """Annonces jamais relues : description, pas de deadline, hors événements et
    hors écartées — les mieux notées d'abord, puis les plus récentes."""
    rows: list[dict] = []
    while limit <= 0 or len(rows) < limit:
        hi = len(rows) + _PAGE - 1 if limit <= 0 else min(len(rows) + _PAGE, limit) - 1
        page = (
            client.table("opportunity")
            .select(_SELECT)
            .is_("deadline", "null")
            .is_("deadline_llm_checked_at", "null")
            .not_.is_("description", "null")
            .not_.in_("kind", list(db.EVENT_KINDS))
            .neq("rule_action", "drop")
            .order("score", desc=True, nullsfirst=False)
            .order("scraped_at", desc=True)
            .order("id")
            .range(len(rows), hi)
            .execute()
            .data
        )
        # Une description vide ou blanche passe par date_snippets → None :
        # marquée relue sans appel, elle sort des candidates.
        rows.extend(page)
        if len(page) < _PAGE:
            break
    return rows


def count_candidates(client) -> int | None:
    try:
        return (
            client.table("opportunity")
            .select("id", count="exact", head=True)
            .is_("deadline", "null")
            .is_("deadline_llm_checked_at", "null")
            .not_.is_("description", "null")
            .not_.in_("kind", list(db.EVENT_KINDS))
            .neq("rule_action", "drop")
            .execute()
            .count
        )
    except Exception:  # noqa: BLE001 — purement informatif
        return None


def make_writer(client, log_path: Path | None = LOG_PATH) -> Callable[[dict, Verdict], None]:
    """Marque l'annonce relue ; pose la deadline seulement si trouvée — et
    seulement si la colonne est encore NULL (une valeur posée entre-temps par
    une source n'est jamais écrasée). Journalise chaque deadline écrite."""

    def write(row: dict, verdict: Verdict) -> None:
        now = datetime.now(UTC).isoformat()
        payload: dict = {"deadline_llm_checked_at": now}
        if verdict.status == "found":
            payload["deadline"] = verdict.deadline
        for attempt in range(_WRITE_RETRIES):
            try:
                q = client.table("opportunity").update(payload).eq("id", row["id"])
                if verdict.status == "found":
                    q = q.is_("deadline", "null")
                q.execute()
                break
            except Exception as exc:  # noqa: BLE001 — réseau/PostgREST : on retente
                if attempt == _WRITE_RETRIES - 1:
                    raise WriteError(f"{type(exc).__name__}: {exc}") from exc
                time.sleep(_WRITE_BACKOFF * (attempt + 1))
        if log_path is not None and verdict.status in ("found", "rejected"):
            log_path.parent.mkdir(parents=True, exist_ok=True)
            with log_path.open("a", encoding="utf-8") as fh:
                fh.write(
                    json.dumps(
                        {
                            "at": now,
                            "id": row["id"],
                            "status": verdict.status,
                            "deadline": verdict.deadline,
                            "quote": verdict.quote,
                            "note": verdict.note,
                            "title": row.get("title"),
                            "company": row.get("company"),
                            "source": row.get("source"),
                        },
                        ensure_ascii=False,
                    )
                    + "\n"
                )

    return write


# --------------------------------------------------------------------------- #
# Compte-rendu
# --------------------------------------------------------------------------- #
def _trunc(s: str | None, n: int) -> str:
    s = " ".join((s or "").split())
    return s if len(s) <= n else s[: n - 1] + "…"


def print_examples(report: RunReport, n: int) -> None:
    if report.examples:
        print(f"\nDeadlines trouvées ({min(n, len(report.examples))} sur {len(report.examples)}) :")
        for row, v in report.examples[:n]:
            print(
                f"  {v.deadline}  {_trunc(row.get('source'), 14):<14} "
                f"{_trunc(row.get('title'), 40):<40}  {_trunc(row.get('company'), 18):<18}"
            )
            print(f"             « {_trunc(v.quote, 100)} »")
    if report.rejected_examples:
        k = min(max(3, n // 2), len(report.rejected_examples))
        total = len(report.rejected_examples)
        print(f"\nPropositions refusées par la validation ({k} sur {total}) :")
        for row, v in report.rejected_examples[:k]:
            print(
                f"  {v.deadline or '—':<10}  {_trunc(row.get('title'), 40):<40}  {v.note}"
            )
            if v.quote:
                print(f"             « {_trunc(v.quote, 100)} »")


def _fmt_duration(seconds: float) -> str:
    m, s = divmod(int(seconds), 60)
    return f"{m} min {s:02d} s" if m else f"{s} s"


def main() -> None:
    sys.stdout.reconfigure(line_buffering=True)  # type: ignore[union-attr]
    load_dotenv(ROOT / ".env")
    ap = argparse.ArgumentParser(
        description="Relit par LLM (CLI Claude Code, gratuit) les annonces sans deadline."
    )
    ap.add_argument(
        "--backend",
        default=None,
        choices=["mock"],
        help="tests seulement (mock) ; sinon le backend découle de l'utilisateur (routing.py)",
    )
    ap.add_argument("--model", default=llm.default_model())
    ap.add_argument(
        "--limit", type=int, default=200, help="annonces relues par run (0 = tout le backlog)"
    )
    ap.add_argument("--batch-size", type=int, default=_BATCH, help="annonces par appel LLM")
    ap.add_argument("--workers", type=int, default=2, help="lots en parallèle (défaut 2)")
    ap.add_argument(
        "--max-failures", type=int, default=3, help="arrêt après N lots en échec d'affilée"
    )
    ap.add_argument("--show", type=int, default=12, help="exemples affichés en fin de run")
    ap.add_argument(
        "--dry-run", action="store_true", help="plan seul : aucun appel LLM, aucune écriture"
    )
    ap.add_argument("--usage-json", default=None, help="compteurs du run (worker de la file)")
    args = ap.parse_args()
    started = time.monotonic()

    client = db.get_client()
    route = routing.resolve_for_user(model=args.model, failure_mode="none", override=args.backend)
    llm_client, notes = route.client, route.notes
    llm_client.auto_degrade = False
    for n in notes:
        print(f"  · {n}")
    if isinstance(llm_client, llm.MockClient):
        print(
            "Claude Code CLI indisponible → rien à faire (aucune date inventée).\n"
            "  Installe Claude Code et connecte-toi une fois (`claude`)."
        )
        raise SystemExit(2)
    if llm_client.billed:  # ceinture et bretelles : jamais d'appel facturé ici
        raise SystemExit("Backend facturé refusé : deadlines_llm.py ne tourne qu'en claude-cli.")

    total = count_candidates(client)
    rows = fetch_candidates(client, args.limit)
    print(
        f"▸ deadlines LLM : {total if total is not None else '?'} annonce(s) candidate(s) "
        f"(description, sans deadline, jamais relue) → {len(rows)} ce run · "
        f"gratuit — {llm_client.mode}, modèle {args.model}"
    )
    if not rows:
        print("Rien à relire — backlog à jour.")
        llm.write_usage_json(
            args.usage_json, llm_client, scored=0, planned=0, remaining=0, nothing_to_do=True
        )
        return
    if args.dry_run:
        with_signal = sum(1 for r in rows if date_snippets(r.get("description")) is not None)
        print(
            f"--dry-run : {with_signal} portent une date dans le texte (appel LLM), "
            f"{len(rows) - with_signal} aucune (marquées relues sans appel). Aucune écriture."
        )
        return

    jobs.enable_batch_mode(llm_client, client)
    n_batches = (len(rows) + args.batch_size - 1) // args.batch_size
    workers = limiter.effective_workers(args.workers)
    print(
        f"▸ ≤{n_batches} lot(s) de ≤{args.batch_size}, {workers} en parallèle"
        f"{'' if workers >= max(1, args.workers) else f' ({args.workers} demandés, budget global)'}"
        " — Ctrl-C reprend au prochain run"
    )
    report = check_rows(
        rows,
        llm_client,
        make_writer(client),
        workers=workers,
        batch_size=args.batch_size,
        max_failures=args.max_failures,
    )

    st = llm_client.stats
    elapsed = _fmt_duration(time.monotonic() - started)
    routing.record_usage_env(route, "deadlines", items=report.checked)  # sdk seulement
    print(
        f"\nTerminé : {report.found} deadline(s) trouvée(s) sur {report.checked} annonce(s) "
        f"relue(s) en {elapsed} · {report.rejected} proposition(s) refusée(s) · "
        f"{report.batches} lot(s) dont {report.failed_batches} en échec · "
        f"coût nominal ${st.cost_usd:.2f} (abonnement Claude Code, non facturé)"
    )
    if report.write_failures:
        print(
            f"  ⚠ {report.write_failures} verdict(s) non écrit(s) (base injoignable) — "
            "annonces laissées candidates, retentées au prochain run"
        )
    if report.interrupted:
        print("  · interrompu (Ctrl-C) — ce qui est relu est en base, relance pour reprendre")
    if report.stopped_early:
        print(
            f"  ⚠ arrêt après {args.max_failures} lot(s) en échec d'affilée — CLI "
            "indisponible ? Relance plus tard, rien n'a été inventé."
        )
    for e in list(dict.fromkeys(st.errors))[:3]:
        print(f"  ⚠ {e}")
    print_examples(report, args.show)

    remaining = count_candidates(client)
    if remaining is not None:
        print(
            f"\nReste en base : {remaining} annonce(s) jamais relue(s)"
            + (" → relance la même commande pour continuer." if remaining else " — backlog à jour.")
        )
    print("\nCouverture des deadlines en base :")
    for line in coverage(client):
        print(line)
    llm.write_usage_json(
        args.usage_json,
        llm_client,
        scored=report.checked,
        planned=len(rows),
        remaining=remaining or 0,
        found=report.found,
        failed_batches=report.failed_batches,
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
