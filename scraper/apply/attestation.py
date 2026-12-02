"""Cases de consentement et d'attestation : les reconnaître, lire leur sens, appliquer le
choix de la personne (migration 083).

Gardé au retrait du copilote (02/12/2026) : règle de remplissage réutilisable par le
planificateur ou le MCP ; branché nulle part aujourd'hui.

Règle de Ben : une case n'est JAMAIS cochée d'office — seulement selon un choix enregistré par
TYPE de case, sous le jeton de la personne. Ce module ne lit ni n'écrit ces choix : on les lui
passe. Il fait trois choses, toutes par règles ÉCRITES (jamais par un modèle) :

- `read`   : les types d'une case (dix types ; aucun = inconnue), son SENS (la cocher vaut
             accord, ou refus : « cochez pour ne pas recevoir… »), et toute clause étrangère
             qu'elle embarque (arbitrage, renonciation, cession de droits…) ;
- `decide` : ce qu'on en fait — appliquer l'accord, appliquer le refus, ou la poser. L'accord,
             pas le geste : sur « cocher pour moi », une case tournée à l'envers reste décochée ;
- `fingerprint` : l'empreinte d'une formulation que la personne a rangée elle-même.

Une case inconnue, de sens incertain ou portant une clause étrangère est TOUJOURS posée, quel
que soit le compte. L'absence de règle vaut « demander », jamais accord.
"""

from __future__ import annotations

import hashlib
import re
import unicodedata
from dataclasses import dataclass

from apply import profile as prof

# Les dix types, dans l'ordre de la spec (et des réglages).
TYPES = (
    "truthfulness",
    "privacy_notice",
    "data_processing",
    "data_retention",
    "talent_pool",
    "marketing",
    "background_check",
    "criminal_record",
    "sanctions",
    "non_compete",
    # Onzième type (migration 088, décision du 09/10) : l'accusé de lecture — « j'ai bien noté
    # que… », sans autre engagement. Presque toujours une liste à UNE option.
    "acknowledgment",
)

ACKNOWLEDGMENT = "acknowledgment"

# Règles de reconnaissance, sur le texte en minuscules et SANS accents (français, anglais,
# allemand). Chaque motif vient d'une formulation réelle (banc du 07/10) ou de la spec.
_RULES: dict[str, re.Pattern[str]] = {
    "truthfulness": re.compile(
        r"certif\w* .{0,80}(true|accurate|correct|complete|exact|veridique)|"
        r"(informations?|answers|statements|angaben|reponses|renseignements) .{0,60}"
        r"(true|accurate|correct|exactes?|veridiques?|wahrheitsgem|richtig)|"
        r"accuracy of my (answers|information|statements)"
    ),
    "privacy_notice": re.compile(
        r"(privacy|data protection) (policy|notice|statement)|candidate privacy|"
        r"politique de confidentialite|datenschutz(erklarung|hinweis|richtlinie)"
    ),
    "data_processing": re.compile(
        r"consent\w* .{0,80}(collect|stor|process)|"
        r"process(ing|ed)? .{0,30}\b(my|mes|meiner) .{0,25}(data|donnees|daten|responses|reponses)|"
        r"traitement de mes donnees|mes donnees soient traitees|"
        r"consentement .{0,60}(trait|recueil|stock)|verarbeitung meiner .{0,25}daten"
    ),
    "data_retention": re.compile(
        r"retain my (data|information|application|details|profile)|"
        r"keep my (data|application|details|profile|cv|resume)|"
        r"conserver (mes donnees|ma candidature|mon dossier|mon cv|mon profil)|"
        r"(for|about) (future|other) (opportunities|positions|roles|vacancies|openings)|"
        r"futurs postes|d'autres postes|autres opportunites|aufbewahr|"
        r"fur (zukunftige|kunftige|andere) (stellen|positionen)"
    ),
    "talent_pool": re.compile(
        r"talent (pool|community|network)|talentpool|vivier|communaute de talents|"
        r"etre recontacte|contact(ed)? (me )?(about|for|regarding) (future|other)"
    ),
    "marketing": re.compile(
        r"(receive|recevoir|erhalten) .{0,60}"
        r"(news|updates|marketing|communications?|offers|alerts|informations?|offres|nouvelles|"
        r"actualites|angebote|informationen)|"
        r"newsletter|marketing (communications?|e-?mails?|messages?)|job alerts?"
    ),
    "background_check": re.compile(
        r"background (check|screening|verification|investigation)|pre-?employment screening|"
        r"verification (de mes |des |d')?antecedents|hintergrund(uberprufung|prufung)"
    ),
    "criminal_record": re.compile(
        r"criminal (record|conviction|history|offen[cs]e)|convicted|condamn|casier judiciaire|"
        r"vorbestraft|vorstrafen|fuhrungszeugnis"
    ),
    "sanctions": re.compile(
        r"sanction|export controls?|(restricted|denied) part(y|ies)|embargo|"
        r"controle des exportations|restriction d'exportation|ausfuhrkontroll"
    ),
    "non_compete": re.compile(
        r"non-?compet|non-?concurrence|restrictive covenant|wettbewerbsverbot|"
        r"post-?employment restriction"
    ),
    "acknowledgment": re.compile(
        r"\bi (am aware|understand|acknowledge|have read|have reviewed|confirm that i (am|have) "
        r"(aware|read|understood))\b|\backnowledg(e|ed|ement)\b|"
        r"j'ai (bien )?(lu|compris|note|pris connaissance)|je (reconnais|comprends) (que|avoir)|"
        r"zur kenntnis genommen|ich habe .{0,40}(gelesen|verstanden)"
    ),
}

# La case est tournée à l'envers : la cocher REFUSE (ou déclare le fait redouté).
_REFUSES = re.compile(
    r"(do not|don't|not) (wish|want) to (receive|be contacted|hear)|"
    r"do not (send|contact|e-?mail) me|opt(-| )out|unsubscribe|"
    r"ne (souhaite|veux|desire) pas (recevoir|etre)|pour ne pas (recevoir|etre)|"
    r"si vous ne (souhaitez|voulez) pas|"
    r"(mochte|will) kein\w* .{0,40}(erhalten|bekommen)|"
    r"(mochte|will) nicht .{0,40}(erhalten|bekommen|kontaktiert)|"
    r"(if|si) (you|vous) (have|avez) (ever |deja )?(been|ete) (convicted|condamn)|"
    r"\bi have (ever )?been convicted|j'ai (deja )?ete condamn"
)
# Une volonté affirmée ailleurs dans la même case : accord et refus mêlés → sens incertain.
_WANTS = re.compile(
    r"\bi (want|wish|would like|agree|consent)\b|\byes\b|"
    r"\bje (souhaite|veux|accepte|consens)\b|\bich (mochte|will|stimme)\b"
)

# Engagements d'un type inconnu, repérés par une liste écrite (Q20) : la case est posée.
_FOREIGN: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("arbitrage", re.compile(r"arbitrat|arbitrage|schiedsverfahren|schiedsgericht")),
    ("renonciation", re.compile(r"\bwaive|waiver|renonc|verzicht")),
    (
        "cession de droits",
        re.compile(
            r"assign(ment)? of (my )?(rights|inventions|intellectual)|"
            r"transfer of (my )?(rights|ownership)|cession de (mes )?droits|abtretung"
        ),
    ),
    (
        "prélèvement",
        re.compile(r"direct debit|prelevement|lastschrift|authori[sz]e .{0,40}(charge|debit)"),
    ),
    ("exclusivité", re.compile(r"exclusiv")),
    (
        "conditions générales",
        re.compile(
            r"terms (of (use|service)|and conditions|& conditions)|conditions generales|"
            r"conditions d'utilisation|nutzungsbedingungen|\bagb\b"
        ),
    ),
    ("action collective", re.compile(r"class action")),
    ("indemnisation", re.compile(r"indemnif")),
)


@dataclass(frozen=True, slots=True)
class Reading:
    """Ce qu'une case dit d'elle-même."""

    types: tuple[str, ...]
    """Types reconnus, dans l'ordre de la spec ; vide : inconnue."""
    sense: str
    """`accept` (la cocher vaut accord), `refuse` (tournée à l'envers) ou `unclear`."""
    foreign: tuple[str, ...]
    """Clauses étrangères nommées (« arbitrage »…)."""


@dataclass(frozen=True, slots=True)
class Decision:
    action: str
    """`check` (accord appliqué), `leave` (refus appliqué) ou `ask` (posée à la personne)."""
    value: bool | None
    """L'état voulu de la case ; None quand elle est posée."""
    types: tuple[str, ...]
    why: str | None = None
    """Pourquoi elle est posée : `unknown`, `foreign`, `unclear`, `no_rule`."""
    clause: str | None = None


def _plain(text: str) -> str:
    """Minuscules, sans accents, apostrophes et espaces unifiés — la ponctuation reste."""
    decomposed = unicodedata.normalize("NFKD", str(text).replace("’", "'"))
    bare = "".join(c for c in decomposed if not unicodedata.combining(c))
    return re.sub(r"\s+", " ", bare.lower()).strip()


def fingerprint(label: str) -> str:
    """Empreinte d'une formulation (24 hex) : la même à la casse, aux accents et à la
    ponctuation près — jamais celle d'une formulation voisine."""
    return hashlib.sha256(prof.normalize(label).encode("utf-8")).hexdigest()[:24]


def read(label: str, wordings: dict[str, dict] | None = None) -> Reading:
    """Lit une case. `wordings` : les formulations que la personne a rangées elle-même
    (empreinte → {type, checked_means}) ; la sienne passe avant les règles du code."""
    mine = (wordings or {}).get(fingerprint(label))
    if mine:
        kind = mine.get("type")
        sense = "refuse" if mine.get("checked_means") == "refuse" else "accept"
        return Reading((kind,) if kind in TYPES else (), sense, ())
    text = _plain(label)
    types = tuple(t for t in TYPES if t != ACKNOWLEDGMENT and _RULES[t].search(text))
    # L'accusé de lecture est le type de ce qui n'engage à RIEN D'AUTRE : une case qui a déjà
    # un type (« I have read the Privacy Policy ») ne dépend que de la règle de ce type.
    if not types and _RULES[ACKNOWLEDGMENT].search(text):
        types = (ACKNOWLEDGMENT,)
    foreign = tuple(name for name, rx in _FOREIGN if rx.search(text))
    if not _REFUSES.search(text):
        return Reading(types, "accept", foreign)
    # Tournée à l'envers — sauf si la même case affirme aussi une volonté : on ne tranche pas.
    rest = _REFUSES.sub(" ", text)
    return Reading(types, "unclear" if _WANTS.search(rest) else "refuse", foreign)


def as_acknowledgment(reading: Reading) -> Reading:
    """Une liste à UNE seule option qu'aucun type ne reconnaît est, par sa forme, un accusé de
    lecture (« Acknowledge », « Confirmed ») : il n'y a rien à y choisir. Clause étrangère et
    sens gardés : ils la laissent posée comme toute autre case."""
    return reading if reading.types else Reading((ACKNOWLEDGMENT,), reading.sense, reading.foreign)


def decide(reading: Reading, choices: dict[str, str]) -> Decision:
    """Ce qu'on fait de la case, d'après les choix de la personne (type → check | leave | ask ;
    pas de ligne = demander). Tous ses types sur « cocher » : l'accord. Un seul à demander :
    elle est posée. Sinon : le refus."""
    types = reading.types
    if not types:
        return Decision("ask", None, (), "unknown")
    if reading.foreign:
        return Decision("ask", None, types, "foreign", reading.foreign[0])
    if reading.sense == "unclear":
        return Decision("ask", None, types, "unclear")
    picked = [choices.get(t) for t in types]
    if any(choice not in ("check", "leave") for choice in picked):
        return Decision("ask", None, types, "no_rule")
    if all(choice == "check" for choice in picked):
        # L'accord, pas le geste : une case qui refuse quand on la coche reste décochée.
        return Decision("check", reading.sense == "accept", types)
    if reading.sense == "refuse":
        # Refuser une case tournée à l'envers voudrait la cocher : à la personne de le décider.
        return Decision("ask", None, types, "unclear")
    return Decision("leave", False, types)
