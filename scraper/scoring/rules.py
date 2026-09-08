"""Pré-filtre à règles (gratuit) appliqué avant le scoring LLM.

But : retirer le gros bruit — géographie hors périmètre, métiers clairement
hors-sujet — et marquer « suspects » les incohérences (ex. « Senior » étiqueté
stage) SANS tout supprimer. Le LLM tranche ensuite sur ce qui reste, ce qui
réduit d'autant le volume (et le coût) des appels LLM.

Trois verdicts :
- ``keep``    : rien à signaler → envoyé au LLM.
- ``suspect`` : anomalie non bloquante (séniorité, hors-sujet possible) → envoyé
                au LLM, mais marqué pour audit.
- ``drop``    : hors périmètre certain (géo ou métier) → écarté avant le LLM.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from functools import lru_cache

KEEP = "keep"
SUSPECT = "suspect"
DROP = "drop"


@dataclass(slots=True)
class RuleResult:
    action: str = KEEP
    reasons: list[str] = field(default_factory=list)
    flags: list[str] = field(default_factory=list)

    @property
    def dropped(self) -> bool:
        return self.action == DROP


# Villes ambiguës : existent aussi dans un pays hors périmètre (Ontario…).
# À elles seules, elles ne « sauvent » pas une offre d'un pays exclu nommé.
_AMBIGUOUS_CITY_TOKENS = frozenset({"london", "cambridge", "manchester", "oxford"})


@lru_cache(maxsize=4096)
def _token_re(token: str) -> re.Pattern[str]:
    """Regex insensible à la casse, mot entier via lookarounds ``\\w``.

    ``(?<!\\w)…(?!\\w)`` évite les faux positifs (``india`` ne matche pas
    « Indiana », ``ml`` pas « html », ``ai`` pas « email ») TOUT en gérant les
    tokens à ponctuation terminale — ``sr.``, ``u.s.``, ``u.a.e`` — que des
    ``\\b`` classiques rendraient impossibles à matcher (pas de frontière de mot
    après un « . »).
    """
    return re.compile(r"(?<!\w)" + re.escape(token) + r"(?!\w)", re.IGNORECASE)


def _matches(text: str, tokens: list[str]) -> list[str]:
    """Tokens (mots entiers) présents dans `text`, dans l'ordre de la liste."""
    return [t for t in tokens if _token_re(t).search(text)]


def apply_rules(offer: dict, profile: dict) -> RuleResult:
    """Évalue une offre (dict de colonnes CSV) contre le profil."""
    title = (offer.get("title") or "").strip()
    company = (offer.get("company") or "").strip()
    location = (offer.get("location") or "").strip()
    kind = (offer.get("kind") or "job").strip()

    haystack = f"{title} {company}".lower()
    loc = location.lower()

    # `keywords` est éditable dans l'app ; `core_keywords` porte les domaines
    # structurels (cyber, quant, data engineering…) et n'est pas écrasé par la
    # fusion du profil Supabase.
    keywords: list[str] = list(dict.fromkeys(
        [*profile.get("keywords", []), *profile.get("core_keywords", [])]
    ))
    exclude_keywords: list[str] = profile.get("exclude_keywords", [])
    seniority_terms: list[str] = profile.get("seniority_terms", [])
    priority_companies: list[str] = profile.get("priority_companies", [])
    in_locations: list[str] = profile.get("locations", [])
    out_locations: list[str] = profile.get("exclude_locations", [])

    res = RuleResult()

    company_signals = _matches(company.lower(), priority_companies)
    if company_signals:
        res.flags.append("company:priority")
        res.reasons.append(f"firme prioritaire ({company_signals[0]})")

    # 1) Géographie — le plus gros gisement de bruit (étape 1 : « Remote » mondial).
    geo_in = _matches(loc, in_locations)
    geo_out = _matches(loc, out_locations)
    if geo_out:
        # Une ville ambiguë seule (London/Ontario…) ne sauve pas d'un pays exclu.
        strong_in = [t for t in geo_in if t not in _AMBIGUOUS_CITY_TOKENS]
        if not strong_in:
            res.action = DROP
            res.flags.append("geo:hors-périmètre")
            res.reasons.append(f"lieu hors zone cible ({', '.join(geo_out)})")
            return res  # inutile d'aller plus loin, l'offre est écartée

    # 2) Métiers interdits — hors-sujet évident (Mécanicien, Territory Manager…).
    positives = _matches(haystack, keywords)
    forbidden = _matches(haystack, exclude_keywords)
    if forbidden and not positives:
        res.action = DROP
        res.flags.append("kw:hors-sujet")
        res.reasons.append(f"métier hors-sujet ({', '.join(forbidden)})")
        return res
    if forbidden and positives:
        # ambigu (ex. « Sales Engineer ») → on laisse le LLM trancher
        res.action = SUSPECT
        res.flags.append("kw:ambigu")
        res.reasons.append(f"mot-clé hors-sujet mais aussi tech ({', '.join(forbidden)})")

    # 3) Séniorité incohérente avec le kind annoncé (stage « Senior », etc.).
    seniority = _matches(title, seniority_terms)
    if seniority:
        early_career = _matches(title, profile.get("early_career_terms", []))
        if profile.get("drop_explicit_seniority", False) and not early_career:
            res.action = DROP
            res.flags.append("séniorité:inaccessible")
            res.reasons.append(f"séniorité explicite ({', '.join(seniority)})")
            return res
        res.action = SUSPECT
        if kind == "internship":
            res.flags.append("kind:incohérent")
            res.reasons.append(f"« stage » mais séniorité ({', '.join(seniority)})")
        else:
            res.flags.append("séniorité")
            res.reasons.append(f"séniorité élevée ({', '.join(seniority)}) vs new-grad")

    # 4) Aucun signal tech : peut-être hors-sujet (le LLM confirme / infirme).
    if not positives and res.action != SUSPECT:
        res.action = SUSPECT
        res.flags.append("aucun-signal-tech")
        res.reasons.append("aucun mot-clé tech dans le titre/société")

    return res
