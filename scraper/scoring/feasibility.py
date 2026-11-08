"""Faisabilité d'une offre pour UN compte — déterministe, sans LLM.

La note d'intérêt (celle de l'IA : le rôle plaît-il à ce profil ?) ne dit pas si le compte
peut réellement y aller. `rerank` la corrige avec ce que l'annonce dit d'elle-même
(`scoring/signals.py`) et ce que le compte déclare (`profile`) :

- lieu      pays où il travaille sans visa (`work_countries`) : rien ; pays où il partirait
            avec un visa (`visa_countries`) : forte pénalité ; ailleurs : quasi-exclusion.
            Une annonce qui dit sponsoriser lève l'essentiel de la pénalité ; une annonce qui
            dit ne pas sponsoriser ferme la porte ; lieu illisible : signalé, presque sans effet ;
- niveau    niveau demandé au-dessus de celui du compte : pénalité selon l'écart ;
            formulation ambiguë (« Student Researcher ») : signalée, presque sans effet ;
- langue    annonce écrite dans une langue que le compte ne déclare pas parler ; langue
            seulement suggérée par le titre : signalée, presque sans effet ;
- contrat   annonce rangée en stage dont ni le titre ni le texte ne parlent de stage (la
            recherche « internship » de LinkedIn rend aussi des postes salariés) : la moitié ;
            titre de poste confirmé : moins encore. La seule règle qui ne lit pas le profil ;
- entreprise cible (rank-v5)  une offre d'une entreprise que le compte a mise dans SA liste
            (migration 175, `scoring/top_firms.py`), au niveau 1 « rêve » ou 2 « cible », que
            l'IA juge dans ses domaines (intérêt ≥ 70 : son barème plafonne un poste salarié à
            49) et que rien ne ferme (niveau trop haut ou ambigu, poste salarié, langue, visa
            refusé, pays hors de portée) : une prime, et les
            pénalités d'incertitude allégées — visa dont l'annonce ne dit rien, annonce sans
            texte —, le rêve plus que la cible. Ce qu'une autre règle ferme reste fermé, et la
            raison dit « sans bonus ». Elle ne lit que le nom de l'employeur ;
- éligibilité (rank-v6)  un programme de recherche (CONTEXT.md) dont les conditions citées
            contredisent le profil (école, pays d'inscription, nationalité, année, niveau :
            `scoring/eligibility.py`) : forte pénalité, la raison cite l'exigence ; à vérifier
            (profil muet, condition illisible) : légère. Jamais caché, jamais à 0. Le visa
            reste à la règle du lieu.

Un champ non déclaré éteint SA règle : profil vide = seule la règle du contrat joue. Les
pénalités se multiplient, et la raison les nomme avant celle de l'IA. Rien ici ne lit un
texte libre du compte et rien ne part dans un prompt.

`version` change quand le barème ou ces champs du profil changent : `rerank.py` sait alors
quelles lectures recalculer, sans jamais refaire une note d'IA.
"""

from __future__ import annotations

import hashlib
import json
import re
from dataclasses import dataclass

from . import eligibility as el
from .geo import EU_EEA, REGIONS
from .top_firms import Target

# À incrémenter quand le barème ci-dessous change. v2 (13/10/2026) : type de contrat.
# v4 (20/10/2026) : firme de tête. v5 (21/10/2026) : entreprises cibles du compte, deux niveaux ;
# visa non dit sans effet au niveau « rêve » ; une région (« Europe ») jugée par les pays qu'elle
# couvre.
# v6 (26/10/2026) : éligibilité d'un programme de recherche.
# v7 (06/11/2026) : visa à obtenir et pays hors liste ne baissent plus la note ; seul un refus
# explicite de sponsoring la baisse, avec un plancher Inbox pour les entreprises cibles.
# v9 (08/11/2026) : dates imposées, dernière année de master et alternance citées.
RANK_VERSION = "rank-v9"

LEVELS = {"highschool": 0, "bsc": 1, "bsc_final": 2, "msc": 3, "phd": 4}

# Lieu : (sans mot de l'annonce sur le visa, sponsoring proposé, sponsoring refusé).
_VISA_FACTORS = {None: 1.0, "offered": 1.0, "refused": 0.2}
_OUT_FACTORS = {None: 1.0, "offered": 1.0, "refused": 0.2}
_PLACE_UNKNOWN_FACTOR = 0.9
# Niveau demandé au-dessus de celui du compte, par nombre de crans d'écart.
_LEVEL_GAP_FACTORS = {1: 0.7, 2: 0.4, 3: 0.2}
_LEVEL_UNSURE_FACTOR = 0.85
# Annonce sans texte : le niveau n'a pas pu être vérifié. 0,90 : décision de Ben du 13/10,
# sur la mesure de `docs/RANKING.md` § 12 (0,85 retirait deux fois plus d'offres du palier 70).
_NO_TEXT_FACTOR = 0.9
_FOREIGN_LANGUAGE_FACTOR = 0.3
_LANGUAGE_UNSURE_FACTOR = 0.85
# Annonce rangée en stage dont ni le titre ni le texte ne parlent de stage : la moitié, soit
# sous le plafond des postes salariés du barème de l'IA (`scoring/llm.JOB_CEILING`, 49) même
# pour la meilleure note. Titre de poste confirmé (« Senior », « Lead ») : plus bas encore.
_UNMARKED_ROLE_FACTOR = 0.5
_SENIOR_ROLE_FACTOR = 0.3
# Programme de recherche (rank-v6) : non éligible = sous tout programme ouvert de même intérêt,
# jamais à 0 ; à vérifier = juste derrière ceux qu'on sait ouverts.
_NOT_ELIGIBLE_FACTOR = 0.3
_ELIGIBILITY_UNSURE_FACTOR = 0.9
# Entreprise cible (rank-v4 du 20/10 « firme de tête », rank-v5 du 21/10 : la liste du compte,
# deux niveaux). Seulement au-dessus d'une note d'intérêt qui dit que l'IA voit le rôle dans les
# domaines du compte (barème de l'IA : 80-100 = stage dans ses domaines, 50-79 = adéquation
# imparfaite) ; jamais sur ce qu'une autre règle ferme.
_TARGET_MIN_INTEREST = 70


# Par niveau (1 rêve, 2 cible) :
# - visa : visa à obtenir dont l'annonce ne dit rien → la pénalité d'un pays « visa » (0,55)
#   devient celle-ci ; un refus écrit reste un refus (`visa:refusé` ferme). Rêve : il ne pèse
#   plus (décision de Ben du 21/10 pour les firmes de tête ; 0,90 du 20/10 au 21/10) ;
# - sans texte : annonce sans texte (reprise d'un agrégateur), le niveau reste « à vérifier »,
#   la pénalité (0,90) devient celle-ci ;
# - écart : part de l'écart à 100 qui reste (rêve : réduit de 40 %, 92 → 95, 83 → 90 ; cible :
#   de 20 %, 92 → 94, 83 → 86). La prime place l'entreprise devant une offre de même intérêt,
#   sans jamais saturer à 100 ni changer l'ordre entre deux offres du même niveau. Mesure du
#   20/10 (docs/RANKING.md § 13) : un multiplicateur ×1,10 mettait dix offres à 100.
@dataclass(frozen=True, slots=True)
class _TierRule:
    label: str
    flag: str
    visa: float
    no_text: float
    gap: float


_TARGET_TIERS: dict[int, _TierRule] = {
    1: _TierRule("entreprise de rêve", "entreprise:rêve", visa=1.0, no_text=0.95, gap=0.6),
    2: _TierRule("entreprise cible", "entreprise:cible", visa=0.75, no_text=0.92, gap=0.8),
}
_TARGET_BLOCKERS = frozenset(
    {
        "niveau:trop-haut",
        "type:poste-confirmé",
        "type:à-vérifier",
        "langue:non-parlée",
        "visa:refusé",
        "geo:hors-zone",
        "eligibilite:non",
    }
)
TARGET_FLAGS = frozenset(rule.flag for rule in _TARGET_TIERS.values())

# Groupes acceptés dans `work_countries` / `visa_countries`.
_GROUPS: dict[str, frozenset[str]] = {"EU": EU_EEA, "UE": EU_EEA, "EEA": EU_EEA, "EEE": EU_EEA}

_COUNTRY_LABEL = {
    "AE": "Émirats arabes unis",
    "AT": "Autriche",
    "AU": "Australie",
    "BE": "Belgique",
    "BR": "Brésil",
    "CA": "Canada",
    "CH": "Suisse",
    "CN": "Chine",
    "CZ": "Tchéquie",
    "DE": "Allemagne",
    "DK": "Danemark",
    "ES": "Espagne",
    "FI": "Finlande",
    "FR": "France",
    "GB": "Royaume-Uni",
    "HK": "Hong Kong",
    "IE": "Irlande",
    "IL": "Israël",
    "IN": "Inde",
    "IT": "Italie",
    "JP": "Japon",
    "KR": "Corée du Sud",
    "LU": "Luxembourg",
    "NL": "Pays-Bas",
    "NO": "Norvège",
    "PL": "Pologne",
    "PT": "Portugal",
    "QA": "Qatar",
    "RO": "Roumanie",
    "RS": "Serbie",
    "SE": "Suède",
    "SG": "Singapour",
    "TW": "Taïwan",
    "US": "États-Unis",
    "SA": "Arabie saoudite",
    "NZ": "Nouvelle-Zélande",
}
_LANGUAGE_LABEL = {
    "ar": "arabe",
    "de": "allemand",
    "el": "grec",
    "en": "anglais",
    "es": "espagnol",
    "fr": "français",
    "he": "hébreu",
    "hi": "hindi",
    "it": "italien",
    "ja": "japonais",
    "ko": "coréen",
    "nl": "néerlandais",
    "pl": "polonais",
    "pt": "portugais",
    "ru": "russe",
    "sv": "suédois",
    "th": "thaï",
    "uk": "ukrainien",
    "zh": "chinois",
}
_LEVEL_LABEL = {"bsc_final": "dernière année de bachelor", "msc": "master", "phd": "doctorat"}
_QUOTE_IN_REASON = 48
# Marqueur technique en tête d'une raison (« [heuristique] », lu par l'app et par l'Inbox).
_TAG_RE = re.compile(r"^(\[[^\]]+\])\s*")


def _codes(values: object, *, upper: bool) -> frozenset[str]:
    out = set()
    for value in values if isinstance(values, (list, tuple, set, frozenset)) else ():
        code = str(value or "").strip()
        if code:
            out.add(code.upper() if upper else code.lower())
    return frozenset(out)


def _countries(values: object) -> frozenset[str]:
    out: set[str] = set()
    for code in _codes(values, upper=True):
        out |= _GROUPS.get(code, frozenset({code}))
    return frozenset(out)


def country_label(code: str) -> str:
    """Le pays tel qu'on le dit à la personne (« Royaume-Uni ») ; à défaut, son code."""
    return _COUNTRY_LABEL.get(code, code)


@dataclass(frozen=True, slots=True)
class Seeker:
    """Ce qu'un compte déclare et que les règles lisent. Vide = aucune règle."""

    work: frozenset[str] = frozenset()
    visa: frozenset[str] = frozenset()
    languages: frozenset[str] = frozenset()
    level: str | None = None
    worldwide: bool = False
    # Ce que l'éligibilité d'un programme de recherche lit (école, pays d'inscription,
    # nationalités, année : migration 192). None = aucun programme jugé (ancien appelant).
    applicant: el.Applicant | None = None

    @classmethod
    def from_profile(
        cls, row: dict | None, institutions: dict[str, el.Institution] | None = None
    ) -> Seeker:
        """Ligne `profile` d'un compte (colonnes des migrations 090 et 192 + `study_level`) ;
        `institutions` : les établissements du registre, pour reconnaître son école."""
        row = row or {}
        level = row.get("study_level")
        return cls(
            work=_countries(row.get("work_countries")),
            visa=_countries(row.get("visa_countries")),
            languages=_codes(row.get("languages"), upper=False),
            level=level if level in LEVELS else None,
            worldwide=row.get("worldwide") is True,
            applicant=el.Applicant.from_profile(row, institutions or {}),
        )


def version(seeker: Seeker, targets: str = "") -> str:
    """Empreinte du barème, des champs du profil lus par les règles, et de ce qui décide des
    entreprises cibles du compte (`top_firms.AccountTargets.key`)."""
    payload = {
        "rank": RANK_VERSION,
        "work": sorted(seeker.work),
        "visa": sorted(seeker.visa),
        "languages": sorted(seeker.languages),
        "level": seeker.level,
        "worldwide": seeker.worldwide,
        "targets": hashlib.sha256(targets.encode("utf-8")).hexdigest()[:12] if targets else "",
    }
    who = seeker.applicant
    if who is not None:
        # L'école compte par l'établissement reconnu (sinon son nom normalisé) ; la nationalité
        # n'entre que dans cette empreinte, jamais en clair dans un journal.
        payload["applicant"] = [
            who.institution or el.norm_name(who.school),
            who.school_country,
            sorted(who.citizenships),
            who.study_year,
            who.graduation_year,
            who.earliest_start,
        ]
    raw = json.dumps(payload, sort_keys=True, separators=(",", ":"))
    return f"{RANK_VERSION}-{hashlib.sha256(raw.encode('utf-8')).hexdigest()[:12]}"


@dataclass(frozen=True, slots=True)
class Reading:
    """La lecture d'une offre par un compte : note, raison lisible, drapeaux."""

    score: int
    reason: str
    flags: tuple[str, ...] = ()


def _place(
    signals: dict, seeker: Seeker, tier: int | None = None
) -> tuple[float, str | None, list[str]]:
    """(facteur, phrase, drapeaux) du lieu : le meilleur des pays de l'annonce. `tier` :
    entreprise cible, un pays « visa » dont l'annonce ne refuse pas le visa pèse moins."""
    countries = [c for c in signals.get("countries") or [] if isinstance(c, str)]
    if not seeker.work:
        return 1.0, None, []
    if not countries and signals.get("region") in REGIONS:
        return _region(REGIONS[signals["region"]], seeker, tier)
    if not countries:
        # « In-Office », « Hybrid », « Remote » : on ne sait pas où. Signalé, presque sans effet.
        return _PLACE_UNKNOWN_FACTOR, "lieu non précisé", ["geo:inconnu"]
    allowed = next((c for c in countries if c in seeker.work), None)
    if allowed:
        return 1.0, f"{_COUNTRY_LABEL.get(allowed, allowed)} : sans visa", []
    sponsor = signals.get("sponsor") if signals.get("sponsor") in ("offered", "refused") else None
    with_visa = next((c for c in countries if c in seeker.visa), None)
    if seeker.worldwide and with_visa is None:
        with_visa = countries[0]
    country = with_visa or countries[0]
    label = _COUNTRY_LABEL.get(country, country)
    factor = (_VISA_FACTORS if with_visa else _OUT_FACTORS)[sponsor]
    if tier and with_visa and sponsor != "refused":
        factor = max(factor, _TARGET_TIERS[tier].visa)
    flags = ["geo:visa" if with_visa else "geo:hors-zone"]
    note = f"{label} : visa à obtenir" if with_visa else f"{label} : hors de tes pays"
    if sponsor == "offered":
        note += ", sponsorisé par l'employeur"
        flags.append("visa:sponsorisé")
    elif sponsor == "refused":
        note += ", que l'annonce dit ne pas sponsoriser"
        flags.append("visa:refusé")
    return factor, note, flags


def _region(
    region: tuple[str, frozenset[str]], seeker: Seeker, tier: int | None
) -> tuple[float, str | None, list[str]]:
    """Une région à la place d'un lieu (« Europe ») : jugée par les pays qu'elle couvre, sans
    jamais en nommer un. Toute dans les pays sans visa : rien ; aucun de ses pays à portée :
    hors zone ; dans les pays du compte, avec ou sans visa selon le bureau : le bureau reste à
    préciser — allégé pour une entreprise cible comme un visa dont l'annonce ne dit rien, sans
    effet au niveau « rêve » (rank-v5)."""
    label, countries = region
    reach = seeker.work | seeker.visa
    if countries <= seeker.work:
        return 1.0, f"{label} : sans visa", []
    if not countries & reach:
        return _OUT_FACTORS[None], f"{label} : hors de tes pays", ["geo:hors-zone"]
    note = f"{label} : bureau non précisé"
    if tier and countries <= reach:
        return max(_PLACE_UNKNOWN_FACTOR, _TARGET_TIERS[tier].visa), note, ["geo:inconnu"]
    return _PLACE_UNKNOWN_FACTOR, note, ["geo:inconnu"]


def _level(
    signals: dict, seeker: Seeker, tier: int | None = None
) -> tuple[float, str | None, list[str]]:
    asked = signals.get("level")
    if seeker.level is None:
        return 1.0, None, []
    unread = signals.get("no_text") and not signals.get("level_open")
    if asked is None and unread and LEVELS[seeker.level] < LEVELS["phd"]:
        # Ni le titre ni un texte ne disent le niveau : l'annonce passe derrière celles
        # qu'on a pu lire, sans être écartée.
        note = "annonce sans texte : niveau non vérifié"
        unread_factor = _TARGET_TIERS[tier].no_text if tier else _NO_TEXT_FACTOR
        return unread_factor, note, ["niveau:à-vérifier"]
    if asked not in _LEVEL_LABEL:
        return 1.0, None, []
    gap = LEVELS[asked] - LEVELS[seeker.level]
    if gap <= 0:
        return 1.0, None, []
    quote = " ".join(str(signals.get("level_quote") or "").split())
    cited = f" (« {quote} »)" if quote and len(quote) <= _QUOTE_IN_REASON else ""
    if signals.get("level_sure") is False:
        note = f"niveau à vérifier : {_LEVEL_LABEL[asked]} ?{cited}"
        return _LEVEL_UNSURE_FACTOR, note, ["niveau:à-vérifier"]
    note = f"niveau {_LEVEL_LABEL[asked]} demandé{cited}"
    return _LEVEL_GAP_FACTORS[min(gap, 3)], note, ["niveau:trop-haut"]


def _language(
    signals: dict, seeker: Seeker, tier: int | None = None
) -> tuple[float, str | None, list[str]]:
    lang = signals.get("lang")
    if not seeker.languages or not isinstance(lang, str) or lang in seeker.languages:
        return 1.0, None, []
    label = _LANGUAGE_LABEL.get(lang, lang)
    if signals.get("lang_sure") is False:
        # Quelques mots du titre seulement (« (m/w/d) », « Stage ») : signalé, presque sans effet.
        return _LANGUAGE_UNSURE_FACTOR, f"langue à vérifier : {label} ?", ["langue:à-vérifier"]
    return _FOREIGN_LANGUAGE_FACTOR, f"annonce en {label}", ["langue:non-parlée"]


def _contract(
    signals: dict, seeker: Seeker, tier: int | None = None
) -> tuple[float, str | None, list[str]]:
    """Annonce rangée en stage qui n'en est pas un (`signals.role`). Ne lit pas le profil :
    c'est l'annonce qui est mal rangée, pour tous les comptes."""
    role = signals.get("role")
    if role == "senior":
        return _SENIOR_ROLE_FACTOR, "poste confirmé, pas un stage", ["type:poste-confirmé"]
    if role == "unmarked":
        note = "titre sans mention de stage : poste salarié probable"
        return _UNMARKED_ROLE_FACTOR, note, ["type:à-vérifier"]
    return 1.0, None, []


def _eligibility(
    signals: dict, seeker: Seeker, tier: int | None = None
) -> tuple[float, str | None, list[str]]:
    """Programme de recherche : ses conditions (faits du catalogue) contre le profil. Une offre
    sans `eligibility` (pas un programme, ou page pas encore lue) : rien."""
    raw = signals.get("eligibility")
    if not isinstance(raw, list) or seeker.applicant is None:
        return 1.0, None, []
    verdict = el.judge(el.conditions_from(raw), seeker.applicant)
    if verdict.status == el.NON_ELIGIBLE:
        first = next(g for g in verdict.gaps if g["niveau"] == "hors_cible")
        quote = str(first.get("citation") or "").strip()
        cited = f" — « {quote} »" if quote else ""
        return (
            _NOT_ELIGIBLE_FACTOR,
            f"non éligible : {first['exigence']}{cited}",
            ["eligibilite:non"],
        )
    if verdict.status == el.A_VERIFIER:
        return _ELIGIBILITY_UNSURE_FACTOR, "éligibilité à vérifier", ["eligibilite:à-vérifier"]
    return 1.0, None, ["eligibilite:ok"]


def _assess(
    signals: dict | None, seeker: Seeker, tier: int | None = None
) -> tuple[float, list[str], list[str]]:
    """(facteur, phrases, drapeaux) : les règles, dans l'ordre lieu, niveau, langue, contrat.
    `tier` : l'offre est un stage éligible d'une entreprise cible du compte (`rerank`)."""
    factor = 1.0
    notes: list[str] = []
    flags: list[str] = []
    for rule in (_eligibility, _place, _level, _language, _contract):
        rule_factor, note, rule_flags = rule(signals or {}, seeker, tier)
        factor *= rule_factor
        if note:
            notes.append(note)
        flags += rule_flags
    # Une annonce sans texte ne paie qu'une fois ce qu'on n'a pas pu y lire : la langue
    # devinée sur le titre seul et le niveau non vérifié sont le même manque. Des deux
    # facteurs, le plus sévère reste : la règle de la langue ne s'en trouve jamais adoucie.
    unread = {"niveau:à-vérifier", "langue:à-vérifier"} <= set(flags)
    if unread and (signals or {}).get("no_text") and (signals or {}).get("level") is None:
        if tier:  # le même manque, pour une entreprise cible : la seule pénalité légère du niveau
            factor /= _LANGUAGE_UNSURE_FACTOR
        else:
            factor /= max(_NO_TEXT_FACTOR, _LANGUAGE_UNSURE_FACTOR)
    return factor, notes, flags


def factor(signals: dict | None, seeker: Seeker) -> float:
    """Ce qui resterait d'une note d'intérêt : 1 = rien ne s'oppose, 0,06 = Séoul en coréen.
    Sert à choisir quelles offres l'IA lit, avant toute note (`scoring/account.py`)."""
    return _assess(signals, seeker)[0]


def _target_applies(base_score: int, signals: dict, seeker: Seeker, flags: list[str]) -> bool:
    """La règle « entreprise cible » joue-t-elle ? Un intérêt suffisant, aucune règle qui ferme,
    et un niveau demandé que le compte a : un compte qui n'a pas dit son niveau ne reçoit pas la
    prime d'une annonce qui demande un master ou un doctorat (rien ne la vérifie), ni personne
    celle d'une annonce qui laisse penser à un niveau au-dessus du sien sans le dire sûrement
    (« Student Researcher ») : elle reste « à vérifier », sans bonus."""
    if base_score < _TARGET_MIN_INTEREST or _TARGET_BLOCKERS & set(flags):
        return False
    asked = signals.get("level")
    if asked not in _LEVEL_LABEL:
        return True
    if seeker.level is None:
        return False
    return not (signals.get("level_sure") is False and LEVELS[asked] > LEVELS[seeker.level])


def rerank(
    base_score: int,
    base_reason: str | None,
    signals: dict | None,
    seeker: Seeker,
    *,
    target: Target | None = None,
) -> Reading:
    """Note d'intérêt + faits de l'annonce + profil → la lecture du compte.

    `target` : l'entreprise de la liste du compte qui publie l'offre (`ranking.Ranker`). La
    prime ne joue que si l'IA voit l'offre dans les domaines du compte et qu'aucune autre règle
    ne ferme la porte ; sinon la raison dit que l'entreprise est dans la liste, « sans bonus ».

    Une note à 0 (offre écartée par les règles) reste telle quelle ; une offre notée ne tombe
    jamais à 0, palier réservé aux offres écartées."""
    base_reason = base_reason or ""
    if base_score <= 0:
        return Reading(base_score, base_reason)
    weight, notes, flags = _assess(signals, seeker)
    raw = base_score * weight
    rule = _TARGET_TIERS.get(target.tier) if target else None
    if target and rule:
        if _target_applies(base_score, signals or {}, seeker, flags):
            weight, notes, flags = _assess(signals, seeker, target.tier)
            raw = 100 - (100 - base_score * weight) * rule.gap
            notes.insert(0, f"{rule.label} ({target.name})")
            flags.append(rule.flag)
        else:
            notes.insert(0, f"{rule.label} ({target.name}), sans bonus")
    score = max(1, min(100, int(raw + 0.5)))
    if target and "visa:refusé" in flags:
        score = max(70, score)
    if score != base_score:
        notes.append(f"intérêt {base_score}")
    tag = _TAG_RE.match(base_reason)
    body = base_reason[tag.end() :] if tag else base_reason
    reason = " — ".join(part for part in (" · ".join(notes), body) if part)
    return Reading(score, f"{tag.group(1)} {reason}" if tag else reason, tuple(flags))
