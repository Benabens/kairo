"""Le délai de recandidature qu'un employeur énonce dans son annonce.

    « If you have completed an online assessment or interviewed […] in the past 8 months,
      please note that you are not yet eligible to reapply. »           (Optiver, 20/10/2026)
    « Candidates may not reapply to the same role while an application is active or within
      90 days of receiving a rejection. »                                         (Figma)

Idée de Ben (16 et 20/10) : « si on ne peut postuler que tous les 6 mois, là ça fait 6 mois,
c'est bon ». Ce module lit ce délai dans le TEXTE de l'annonce, par des règles (aucun modèle),
et ne l'écrit qu'avec sa preuve : la phrase de l'annonce, mot pour mot (`reapply_quote`) — la
règle du projet, tenue aussi par la base (migration 151 : une citation absente de la
description est refusée). Même modèle que `apply_limits.py`.

Deux formes :
- un DÉLAI (`reapply_wait`, durée ISO 8601 : `P90D`, `P4W`, `P8M`, `P1Y`) : « reapply after
  6 months », « within 90 days of receiving a rejection », « in the past 8 months […] not yet
  eligible to reapply » ;
- une RÈGLE DE SAISON (`reapply_wait` vide, la citation seule) : « one application per role
  each year », « reapply when the next recruitment season begins ». Elle n'a pas de date :
  Kairo la cite, la personne juge (« per year » : année civile ou douze mois glissants ? on ne
  le sait pas, on ne le devine pas).

Dans le doute, rien : une durée qui ne parle pas de recandidater (« we keep your data for 24
months »), un plafond sans période (« one application to the Academy program globally » — c'est
`apply_limits.py`), un chiffre hors bornes. Plusieurs délais dans une annonce : le plus long.

    uv run python reapply_delays.py --backfill            # ce qui serait écrit (rien n'est écrit)
    uv run python reapply_delays.py --backfill --apply    # écrit les délais du catalogue existant

L'ingestion appelle `sync` après chaque scan. L'app s'en sert : `app/src/lib/company-history.ts`
(marque des offres, fiche, file « À envoyer », serveur du copilote).
"""

from __future__ import annotations

import argparse
import re
from dataclasses import dataclass

from postgrest import ReturnMethod

# Bornes tenues aussi par la base (migration 151).
MAX_QUOTE = 300
_BOUNDS = {"D": 730, "W": 104, "M": 36, "Y": 3}
_DAYS = {"D": 1.0, "W": 7.0, "M": 30.44, "Y": 365.25}

_WORDS = {
    "a": 1, "an": 1, "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6,
    "seven": 7, "eight": 8, "nine": 9, "ten": 10, "eleven": 11, "twelve": 12, "eighteen": 18,
    "un": 1, "une": 1, "deux": 2, "trois": 3, "quatre": 4, "huit": 8, "douze": 12,
}  # fmt: skip
_N = r"(?P<n>\d{1,3}|" + "|".join(sorted(_WORDS, key=len, reverse=True)) + r")"
_U = r"(?P<u>days?|weeks?|months?|years?|jours?|semaines?|mois|ans?|années?)"
_GAP = r"[^.!?\n<>]"  # rien ne franchit une fin de phrase ni une balise
_RE = r"re-?apply(?:ing)?"
_PERIOD = r"(?:(?:recruitment|recruiting|hiring|application)\s+(?:season|cycle|year|period)|year)"

# Un délai : l'ordre compte à égalité de durée (la première phrase trouvée est citée).
_DELAYS = [
    # « in the past 8 months, please note that you are not yet eligible to reapply »
    re.compile(
        rf"\b(?:in|within|during)\s+the\s+(?:last|past|previous)\s+{_N}[\s-]{_U}\b{_GAP}{{0,80}}?"
        rf"\b(?:not\s+(?:yet\s+)?eligible\s+to\s+{_RE}|cannot\s+{_RE}|may\s+not\s+{_RE})",
        re.I,
    ),
    # « may not reapply […] within 90 days of receiving a rejection »
    re.compile(
        rf"\b{_RE}\b{_GAP}{{0,80}}?\bwithin\s+{_N}[\s-]{_U}\s+(?:of|after|from)\s+"
        r"(?:receiving\s+)?(?:(?:a|an|the|your)\s+)?(?:rejection|decline|decision)",
        re.I,
    ),
    # « reapply after 6 months », « re-apply after the 8-month cool off period »
    re.compile(rf"\b{_RE}\b{_GAP}{{0,40}}?\bafter\s+(?:(?:a|an|the)\s+)?{_N}[\s-]{_U}\b", re.I),
    # « reapply 4 weeks after receiving a decision »
    re.compile(rf"\b{_RE}\s+(?:only\s+)?{_N}[\s-]{_U}\s+(?:after|from|following)\b", re.I),
    # « wait at least 3 months before reapplying »
    re.compile(rf"\bwait\s+(?:at\s+least\s+)?{_N}[\s-]{_U}\s+before\s+{_RE}", re.I),
    # « postuler à nouveau après un délai de 6 mois »
    re.compile(
        rf"\b(?:re)?postuler(?:\s+(?:à|de)\s+nouveau)?\s+(?:qu'\s*)?(?:après|dans)\s+"
        rf"(?:un\s+délai\s+de\s+)?{_N}\s+{_U}",
        re.I,
    ),
    # « un délai de 12 mois est requis avant toute nouvelle candidature »
    re.compile(
        rf"\bdélai\s+(?:minimum\s+)?de\s+{_N}\s+{_U}\b{_GAP}{{0,60}}?"
        r"\b(?:nouvelle\s+candidature|(?:re)?postuler)",
        re.I,
    ),
]
# Une règle de saison : pas de date.
_SEASONS = [
    re.compile(
        rf"\b{_RE}\b{_GAP}{{0,30}}?\b(?:when|once)\s+the\s+next\s+"
        r"(?:recruitment|recruiting|hiring|application)\s+(?:season|cycle|year|period)",
        re.I,
    ),
    re.compile(
        r"\bone\s+application\s+per\s+(?:(?:role|position|candidate|person|applicant),?\s+)?"
        rf"(?:(?:per|each|a)\s+)?(?:(?:calendar|academic)\s+)?{_PERIOD}\b",
        re.I,
    ),
    re.compile(rf"\b{_RE}\s+(?:only\s+)?once\s+(?:per|a|every|each)\s+(?:year|season|cycle)", re.I),
    re.compile(
        r"\bune\s+(?:seule\s+)?candidature\s+par\s+(?:an|année|saison|campagne|période|cycle)\b",
        re.I,
    ),
]
_SENTENCE_BREAK = re.compile(r"[.!?\n<>]")
# Le bruit HTML qu'une phrase peut porter en tête (« Please note:&nbsp;If you have… »).
_ENTITY = re.compile(r"&[a-z]+;|&#\d+;", re.I)
_LEAD = "*•·-–— \t\xa0"


@dataclass(frozen=True, slots=True)
class Reapply:
    """Le délai (durée ISO 8601) ou, sans délai, une règle de saison ; et sa phrase."""

    wait: str | None
    quote: str


def _unit(raw: str) -> str:
    u = raw.lower()
    if u.startswith(("day", "jour")):
        return "D"
    if u.startswith(("week", "semaine")):
        return "W"
    if u.startswith("mo"):  # months, mois
        return "M"
    return "Y"  # years, ans, années


def _quote(text: str, start: int, end: int) -> str:
    """La phrase qui porte la correspondance, telle quelle dans le texte, sans bruit de tête."""
    left = max((m.end() for m in _SENTENCE_BREAK.finditer(text, 0, start)), default=0)
    stop = _SENTENCE_BREAK.search(text, end)
    # Le point final fait partie de la phrase ; une balise ou un saut de ligne, non.
    right = len(text) if stop is None else stop.end() if stop.group() in ".!?" else stop.start()
    left = max([left, *(m.end() for m in _ENTITY.finditer(text, left, start))])
    while left < right and text[left] in _LEAD:
        left += 1
    return text[left:right].rstrip()


def _valid(text: str, quote: str) -> bool:
    return bool(quote) and len(quote) <= MAX_QUOTE and quote in text


def extract(description: str | None) -> Reapply | None:
    """Le délai énoncé (le plus long), sinon la règle de saison ; None : rien de sûr."""
    text = description or ""
    best: tuple[float, Reapply] | None = None
    for pattern in _DELAYS:
        for match in pattern.finditer(text):
            raw = match.group("n").lower()
            n = _WORDS.get(raw) or (int(raw) if raw.isdigit() else 0)
            unit = _unit(match.group("u"))
            if not 1 <= n <= _BOUNDS[unit]:
                continue
            quote = _quote(text, match.start(), match.end())
            if not _valid(text, quote):
                continue
            days = n * _DAYS[unit]
            if best is None or days > best[0]:
                best = (days, Reapply(f"P{n}{unit}", quote))
    if best:
        return best[1]
    for pattern in _SEASONS:
        for match in pattern.finditer(text):
            quote = _quote(text, match.start(), match.end())
            if _valid(text, quote):
                return Reapply(None, quote)
    return None


# Ce que dit la base quand la migration 151 n'est pas appliquée : inutile d'insister.
_NO_COLUMN = ("does not exist", "schema cache", "PGRST204", "42703")


def sync(client, rows: list[dict], *, log=print) -> int:
    """Écrit le délai des annonces de ce scan qui en énoncent un (les autres ne sont pas
    touchées : un texte relu qui ne porte plus la phrase voit son délai retiré par la base).
    Rend le nombre d'annonces écrites. Ne lève jamais : l'ingestion ne dépend pas de lui."""
    written = refused = 0
    for row in rows:
        found = extract(row.get("description"))
        if not found or not row.get("dedupe_hash"):
            continue
        try:
            (
                client.table("opportunity")
                .update({"reapply_wait": found.wait, "reapply_quote": found.quote})
                .eq("dedupe_hash", row["dedupe_hash"])
                .is_("added_by", "null")
                .execute()
            )
            written += 1
        except Exception as exc:  # noqa: BLE001 — colonne absente (151 non appliquée), refus, réseau
            if any(mark in str(exc) for mark in _NO_COLUMN):
                log(f"▸ délais de recandidature : ignoré ({type(exc).__name__}: {str(exc)[:120]})")
                return written
            refused += 1
    if written or refused:
        skipped = f", {refused} refusée(s) par la base" if refused else ""
        log(f"▸ délais de recandidature : {written} annonce(s) en énoncent un{skipped}")
    return written


# Filtre large, côté base : toute annonce que `extract` pourrait lire.
_PREFILTER = (
    r"re-?apply|one application per|postuler (à|de) nouveau|nouvelle candidature"
    r"|candidature par (an|année|saison|campagne|période|cycle)"
)


def _candidates(client) -> list[dict]:
    rows: list[dict] = []
    last = "00000000-0000-0000-0000-000000000000"
    while True:
        page = (
            client.table("opportunity")
            .select("id,company,description,reapply_wait,reapply_quote")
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
        current = (row.get("reapply_wait"), row.get("reapply_quote"))
        wanted = (found.wait, found.quote) if found else (None, None)
        if current == wanted:
            continue
        changed += 1
        by_company[row.get("company") or "?"] = by_company.get(row.get("company") or "?", 0) + 1
        if apply:
            client.table("opportunity").update(
                {"reapply_wait": wanted[0], "reapply_quote": wanted[1]},
                returning=ReturnMethod.minimal,
            ).eq("id", row["id"]).execute()
    verb = "écrites" if apply else "à écrire (essai à blanc : --apply pour écrire)"
    log(f"délais de recandidature : {changed} annonce(s) {verb}")
    for company, n in sorted(by_company.items(), key=lambda kv: -kv[1]):
        log(f"  · {company} : {n}")
    return changed


def main() -> None:
    ap = argparse.ArgumentParser(description="Délais de recandidature énoncés par les annonces.")
    ap.add_argument("--backfill", action="store_true", help="relit le catalogue existant")
    ap.add_argument("--apply", action="store_true", help="écrit (défaut : essai à blanc)")
    args = ap.parse_args()
    if not args.backfill:
        ap.error("rien à faire : --backfill")
    import db  # import tardif : le module reste pur pour les tests

    backfill(db.get_client(), apply=args.apply)


if __name__ == "__main__":
    main()
