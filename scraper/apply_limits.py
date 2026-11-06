"""Le plafond de candidatures qu'un employeur énonce dans son annonce.

    « If you are interested in more than one business or office location, you may submit a
      maximum of 2 applications. »                                  (Millennium, 13/10/2026)

Kairo l'ignorait : quatre offres du même employeur attendaient dans la file « À envoyer ».
Ce module lit ce plafond dans le TEXTE de l'annonce, par des règles (aucun modèle), et ne
l'écrit qu'avec sa preuve : la phrase de l'annonce, mot pour mot (`apply_limit_quote`). C'est
la règle du projet — rien d'inventé, citation vérifiée sinon jeté — tenue aussi par la base
(migration 111 : un plafond dont la citation n'est pas dans la description est refusé).

Trois tournures : « a maximum of N applications / positions », « limit your applications to
N », et une seule candidature (« We do not allow multiple applications. », Hudson River
Trading, 04/11 ; « Please only apply to one job posting. »).

Dans le doute, rien :
- un plafond PAR PÉRIODE (« within a 6-month period », « per calendar year ») n'est pas lu
  ici : la colonne n'a pas de période, et le lire comme un plafond tout court bloquerait à tort
  (Coinbase, Figma, Optiver, Salesforce). Depuis la 199, `apply_policy.py` le lit AVEC sa
  fenêtre (`company_apply_policy.period`), qui compte les candidatures par date d'envoi ;
- une règle d'en-cours (« one job at a time ») non plus : ce n'est pas un total ;
- un total composé (« one primary role and up to 3 additional roles ») non plus ;
- la phrase doit parler de ce que LA PERSONNE peut envoyer, pas de ce que l'employeur recrute.

    uv run python apply_limits.py --backfill            # ce qui serait écrit (rien n'est écrit)
    uv run python apply_limits.py --backfill --apply    # écrit les plafonds du catalogue existant

L'ingestion appelle `sync` après chaque scan (les annonces dont le texte vient d'être lu).
La file et le serveur du copilote s'en servent : `app/src/lib/send-queue.ts`,
`app/src/lib/copilot-server.ts` (`refuseOverEmployerLimit`).
"""

from __future__ import annotations

import argparse
import re
from dataclasses import dataclass

# Bornes tenues aussi par la base (migration 111).
MAX_LIMIT = 10
MAX_QUOTE = 300

_NUMBER = {
    "one": 1,
    "two": 2,
    "three": 3,
    "four": 4,
    "five": 5,
    "six": 6,
    "seven": 7,
    "eight": 8,
    "nine": 9,
    "ten": 10,
}
_N = r"(?P<n>\d{1,3}|" + "|".join(_NUMBER) + r")"
_CAP = r"(?:a\s+maximum\s+of|maximum\s+of|up\s+to|no\s+more\s+than|at\s+most)"
_NOUN = r"(?:applications?|positions|roles)"
_WHO = r"(?:you|candidates?|applicants?|students?)"

# « you may submit a maximum of 2 applications », « Candidates may apply to a maximum of two
# positions », « Candidates should submit applications for a maximum of two positions ». Le
# verbe et le plafond se suivent, à une préposition près : « apply your skills in up to 3
# roles » ou « be considered for up to 5 roles » ne parlent pas de candidatures.
_BY_SUBJECT = re.compile(
    rf"\b{_WHO}\b[^.!?\n<>]{{0,30}}?\b(?:apply|submit)\s+(?:applications?\s+)?"
    rf"(?:(?:to|for)\s+)?{_CAP}\s+{_N}\s+{_NOUN}\b",
    re.I,
)
# « Please limit your applications to a maximum of three positions. »
_BY_LIMIT = re.compile(
    rf"\blimit\s+your\s+applications?\s+to\s+(?:{_CAP}\s+)?{_N}(?:\s+{_NOUN})?\b",
    re.I,
)
# « We do not allow multiple applications. » (Hudson River Trading), « Please only apply to one
# job posting. », « we ask that you only submit one application » : une seule candidature.
_ONLY_ONE = re.compile(
    r"\b(?:do\s+not|don't|cannot|can\s*not)\s+(?:allow|accept|permit|consider)\s+multiple\s+applications\b"
    r"|\bonly\s+(?:apply|submit)\s+(?:to\s+|for\s+)?(?:the\s+)?one\s+"
    r"(?:job|role|position|posting|application|internship)s?\b"
    r"|\b(?:apply|submit)\s+(?:to\s+|for\s+)?only\s+one\s+(?:job|role|position|posting|application)s?\b",
    re.I,
)
# « one job at a time » : une règle d'en-cours, pas un total — hors de portée.
_AT_A_TIME = re.compile(r"\bat\s+(?:a|any\s+one|one)\s+time\b|\bat\s+once\b|\bsimultaneous", re.I)
# Un plafond par période : hors de portée (voir l'en-tête).
_WINDOW = re.compile(
    r"\b(?:within|per|during|every|each|over|in\s+any|in\s+a)\b[^.!?\n<>]{0,24}"
    r"(?:\b|-)(?:day|week|month|year|period|season|cycle|quarter)s?\b|\brolling\b",
    re.I,
)
# Fin de phrase : ponctuation, saut de ligne, ou bord de balise (la citation n'en contient pas).
_SENTENCE_BREAK = re.compile(r"[.!?\n<>]")


@dataclass(frozen=True, slots=True)
class Limit:
    """N candidatures au plus chez cet employeur, et la phrase de l'annonce qui le dit."""

    max: int
    quote: str


def _sentence(text: str, start: int, end: int) -> str:
    """La phrase qui porte la correspondance, telle qu'elle est dans le texte."""
    left = max((m.end() for m in _SENTENCE_BREAK.finditer(text, 0, start)), default=0)
    stop = _SENTENCE_BREAK.search(text, end)
    # Le point final fait partie de la phrase ; une balise ou un saut de ligne, non.
    right = len(text) if stop is None else stop.end() if stop.group() in ".!?" else stop.start()
    return text[left:right].strip()


def extract(description: str | None) -> Limit | None:
    """Le plafond que l'annonce énonce, avec sa citation ; None : elle n'en dit rien de sûr."""
    text = description or ""
    for pattern in (_BY_SUBJECT, _BY_LIMIT, _ONLY_ONE):
        for match in pattern.finditer(text):
            raw = match.groupdict().get("n")
            raw = raw.lower() if raw else "one"
            n = _NUMBER.get(raw) or (int(raw) if raw.isdigit() else 0)
            quote = _sentence(text, match.start(), match.end())
            if not 1 <= n <= MAX_LIMIT or not quote or len(quote) > MAX_QUOTE:
                continue
            if _WINDOW.search(quote) or _AT_A_TIME.search(quote):
                continue
            # La citation se vérifie mot pour mot dans le texte tel qu'il est en base.
            if quote not in text:
                continue
            return Limit(n, quote)
    return None


# Ce que dit la base quand la migration 111 n'est pas appliquée : inutile d'insister.
_NO_COLUMN = ("does not exist", "schema cache", "PGRST204", "42703")


def sync(client, rows: list[dict], *, log=print) -> int:
    """Écrit le plafond des annonces de ce scan qui en énoncent un (les autres ne sont pas
    touchées : un texte relu qui ne porte plus la phrase voit son plafond retiré par la base).
    Rend le nombre d'annonces écrites. Ne lève jamais : l'ingestion ne dépend pas de lui.

    Une annonce que la base refuse (sa citation n'est pas dans la description GARDÉE en base :
    une reprise garde le texte de la page carrière, `db._merge`) est sautée, pas les suivantes."""
    written = refused = 0
    for row in rows:
        found = extract(row.get("description"))
        if not found or not row.get("dedupe_hash"):
            continue
        try:
            (
                client.table("opportunity")
                .update({"apply_limit": found.max, "apply_limit_quote": found.quote})
                .eq("dedupe_hash", row["dedupe_hash"])
                .is_("added_by", "null")
                .execute()
            )
            written += 1
        except Exception as exc:  # noqa: BLE001 — colonne absente (111 non appliquée), refus, réseau
            if any(mark in str(exc) for mark in _NO_COLUMN):
                log(f"▸ plafonds de candidatures : ignoré ({type(exc).__name__}: {str(exc)[:120]})")
                return written
            refused += 1
    if written or refused:
        skipped = f", {refused} refusée(s) par la base" if refused else ""
        log(f"▸ plafonds de candidatures : {written} annonce(s) en énoncent un{skipped}")
    return written


# Filtre large, côté base : toute annonce que `extract` pourrait lire (ses quatre tournures).
_PREFILTER = (
    r"(maximum of|up to|no more than|at most)\s+\S+\s+(applications?|positions|roles)"
    r"|limit your applications?"
    r"|multiple applications|only (apply|submit)|(apply|submit) (to |for )?only one"
)


def _candidates(client) -> list[dict]:
    """Annonces du catalogue dont le texte peut porter un plafond."""
    rows: list[dict] = []
    last = "00000000-0000-0000-0000-000000000000"
    while True:
        page = (
            client.table("opportunity")
            .select("id,company,description,apply_limit,apply_limit_quote")
            .is_("added_by", "null")
            .filter("description", "imatch", _PREFILTER)
            .gt("id", last)
            .order("id")
            .limit(200)
            .execute()
            .data
        )
        rows.extend(page)
        if len(page) < 200:
            return rows
        last = page[-1]["id"]


def backfill(client, *, apply: bool, log=print) -> int:
    """Le catalogue déjà en base (les annonces lues avant ce module). Rejouable."""
    changed = 0
    by_company: dict[str, int] = {}
    for row in _candidates(client):
        found = extract(row.get("description"))
        current = (row.get("apply_limit"), row.get("apply_limit_quote"))
        wanted = (found.max, found.quote) if found else (None, None)
        if current == wanted:
            continue
        changed += 1
        by_company[row.get("company") or "?"] = by_company.get(row.get("company") or "?", 0) + 1
        if apply:
            client.table("opportunity").update(
                {"apply_limit": wanted[0], "apply_limit_quote": wanted[1]}
            ).eq("id", row["id"]).execute()
    verb = "écrites" if apply else "à écrire (essai à blanc : --apply pour écrire)"
    log(f"plafonds de candidatures : {changed} annonce(s) {verb}")
    for company, n in sorted(by_company.items(), key=lambda kv: -kv[1]):
        log(f"  · {company} : {n}")
    return changed


def main() -> None:
    ap = argparse.ArgumentParser(description="Plafonds de candidatures énoncés par les annonces.")
    ap.add_argument("--backfill", action="store_true", help="relit le catalogue existant")
    ap.add_argument("--apply", action="store_true", help="écrit (défaut : essai à blanc)")
    args = ap.parse_args()
    if not args.backfill:
        ap.error("rien à faire : --backfill")
    import db  # import tardif : le module reste pur pour les tests

    backfill(db.get_client(), apply=args.apply)


if __name__ == "__main__":
    main()
