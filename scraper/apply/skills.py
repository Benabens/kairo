"""Copilote — les langages de programmation du profil (test réel du 13/10, point 26).

Constat : sur une liste à cocher, seul « Python » partait, alors que la personne pratique sept
langages — le profil n'avait pas de place pour eux, la question allait donc au jugement. Ils ont
désormais leur fait : `skills.programming_languages`, une liste, dans ses mots.

Ce module répond aux questions qui les demandent, sans modèle :
- choix MULTIPLE : tout ce qui correspond est coché, rien d'autre ;
- champ libre : sa liste, telle qu'elle l'a écrite ;
- choix UNIQUE (« lequel préfères-tu ? ») : une préférence n'est pas dans le profil — le seul
  de ses langages que la liste propose, à vérifier ; plusieurs : à elle, les siens proposés.

Un langage n'en est jamais un autre : « Java » n'est pas « JavaScript », « C » n'est ni « C++ »
ni « C# ». Une option est reconnue par les langages qu'elle NOMME (« C / C++ », « JS / TS »,
« Python 3 »), jamais par une ressemblance. Rien n'est propre à une personne : tout vient de
son profil et de la liste du formulaire.
"""

from __future__ import annotations

import re

from apply import fill
from apply import profile as prof
from apply.planner import hand_written

DOTTED = "skills.programming_languages"
SOURCE = f"profile:{DOTTED}"
MISSING = (
    "Tes langages de programmation ne sont pas dans ton profil : ajoute-les dans Réglages › "
    "Profil candidat, ou réponds ici."
)

# Un langage (son nom d'abord) et les façons dont un formulaire ou une personne l'écrit.
_LANGUAGES: tuple[tuple[str, ...], ...] = (
    ("Python",),
    ("JavaScript", "JS", "ECMAScript"),
    ("TypeScript", "TS"),
    ("Java",),
    ("C",),
    ("C++", "CPP", "C plus plus"),
    ("C#", "CSharp", "C sharp"),
    ("Objective-C", "Objective C", "ObjC"),
    ("Go", "Golang"),
    ("Rust",),
    ("SQL", "Structured Query Language"),
    ("Verilog",),
    ("SystemVerilog",),
    ("VHDL",),
    ("Assembly", "Assembler", "ASM", "Assembleur"),
    ("Kotlin",),
    ("Swift",),
    ("Scala",),
    ("Ruby",),
    ("PHP",),
    ("R",),
    ("MATLAB",),
    ("Haskell",),
    ("OCaml",),
    ("Julia",),
    ("Bash", "Shell", "Shell scripting"),
    ("PowerShell",),
    ("Perl",),
    ("Lua",),
    ("Dart",),
    ("Fortran",),
    ("COBOL",),
    ("F#", "FSharp"),
    ("Elixir",),
    ("Erlang",),
    ("Clojure",),
    ("Groovy",),
    ("Visual Basic", "VBA", "VB.NET"),
    ("Solidity",),
    ("Pascal", "Delphi"),
    ("Lisp",),
    ("Prolog",),
    ("Zig",),
    ("HTML",),
    ("CSS",),
    ("kdb+", "kdb"),
)
_NAME = {spelling.lower(): names[0] for names in _LANGUAGES for spelling in names}
# Le plus long d'abord (« JavaScript » avant « Java », « C++ » avant « C ») ; un nom ne commence
# ni ne finit au milieu d'un mot, ni collé à « + », « # », « . » ou « - » (« Objective-C »).
_SCAN = re.compile(
    r"(?<![a-z0-9+#.\-])(?:"
    + "|".join(re.escape(s) for s in sorted(_NAME, key=len, reverse=True))
    + r")(?![a-z0-9+#])",
    re.I,
)
# Ce qui, dans une liste, n'est ni un langage ni une compétence : « Other », « None »…
_RX_FILLER = re.compile(
    r"^\s*(other|others|autre|autres|none|aucun|n/?a|not applicable|none of the above|"
    r"prefer not to (say|answer))\b",
    re.I,
)
# Le libellé NOMME les langages de programmation.
_RX_NAMED = re.compile(
    r"(programming|coding|scripting) languages?|languages?\s*\(?(of|for) (programming|coding)|"
    r"langages? de programmation|langages? (informatiques?|maîtris|connus|utilis)|"
    r"programmiersprache",
    re.I,
)
# Un libellé qui PEUT les demander : c'est alors la liste qui le dit (des langages, pas des
# langues).
_RX_MAYBE = re.compile(
    r"\blanguages?\b|\blangages?\b|\bskills?\b|\bcompétences?\b|\btechnolog|\btech stack\b|"
    r"\bstack\b|\btools?\b",
    re.I,
)
# Un champ libre qui demande un TEXTE sur le sujet, pas une liste de langages.
_RX_ESSAY = re.compile(
    r"\bwhy\b|\bhow\b|tell us|describe|explain|\bproject|\bexperience\b|\bexample\b|"
    r"pourquoi|comment|décri|expliqu|racont|projet",
    re.I,
)


def named(text: str) -> list[str]:
    """Les langages qu'un texte NOMME, par leur nom, dans l'ordre (« C / C++ » → C, C++)."""
    return list(dict.fromkeys(_NAME[m.group(0).lower()] for m in _SCAN.finditer(text or "")))


def code_list(options: list[str] | None, at_least: int = 2) -> bool:
    """Une liste de langages de programmation : `at_least` de ses options en nomment un."""
    return sum(1 for o in options or [] if named(str(o))) >= at_least


def asked(label: str, options: list[str] | None) -> bool:
    """La question demande-t-elle les langages de programmation de la personne ? Une liste :
    seulement si c'en est une de langages — un langage au moins quand le libellé les nomme
    (« Programming languages » au-dessus de « Python, Other »), deux quand il ne dit que
    « Languages » ou « Skills » (au-dessus de « English, French », ce sont des langues ; au-dessus
    de « 0-1 years », une durée). Un champ libre : seulement si le libellé les nomme et ne
    demande pas un texte (« why… », « tell us… »)."""
    if options:
        if _RX_NAMED.search(label):
            return code_list(options, 1)
        return bool(_RX_MAYBE.search(label)) and code_list(options)
    return bool(_RX_NAMED.search(label)) and not _RX_ESSAY.search(label)


def declared(profile: dict) -> list[str]:
    """Ses langages, tels qu'elle les a écrits, sans vide ni doublon."""
    raw = (profile.get("skills") or {}).get("programming_languages")
    entries = [str(x).strip() for x in (raw if isinstance(raw, list) else []) if prof.known(x)]
    return list(dict.fromkeys(entries))


def _matching(mine: list[str], options: list[str]) -> list[tuple[str, list[str]]]:
    """Les options qui nomment un de ses langages — ou qui SONT, mot pour mot, une de ses
    entrées (un langage que ce module ne connaît pas) —, chacune avec les langages qu'elle
    nomme et qui ne sont pas les siens (« Java or Kotlin » : Kotlin)."""
    known = {name for entry in mine for name in named(entry)}
    # (À la lettre près : sans la ponctuation, « C# » et « C++ » deviendraient « C ».)
    own = {entry.casefold() for entry in mine if not named(entry)}
    out = []
    for option in options:
        names = named(option)
        if any(n in known for n in names):
            out.append((option, [n for n in names if n not in known]))
        elif not names and option.strip().casefold() in own:
            out.append((option, []))
    return out


def _quoted(items: list[str], limit: int = 4) -> str:
    shown = ", ".join(items[:limit])
    return shown + ("…" if len(items) > limit else "")


def _answer(f: dict, value: object, *, why: str | None = None, choices: list[dict] = ()) -> None:
    """Sa réponse, depuis son profil : sûre, ou « à vérifier » avec sa raison."""
    listed = fill._listed(f)
    f.update(
        kind="choice" if listed else "known",
        value=value,
        source=SOURCE,
        confidence="medium" if why else "high",
        flag="a_valider" if why else None,
    )
    for stale in ("wanted", "advice", "sources", "degree_gate"):
        f.pop(stale, None)
    if why:
        f["advice"] = {"why": why, **({"choices": list(choices)} if choices else {})}


def _answer_one(f: dict, mine: list[str], options: list[str]) -> None:
    """Une liste : tout ce qui correspond (choix multiple), le seul qui correspond (choix
    unique), ou la question à elle."""
    hits = _matching(mine, options)
    if not hits:
        why = f"Aucun de tes langages ({_quoted(mine)}) n'est dans cette liste : choisis ici."
        return fill._ask(f, why, SOURCE, options)
    picked = [option for option, _ in hits]
    if f.get("type") != "multi_value_multi_select":
        if len(picked) > 1:
            # Lequel elle préfère n'est pas dans son profil : les siens, d'un clic.
            why = f"Tu pratiques plusieurs langages de cette liste ({_quoted(picked)}) : choisis."
            fill._ask(f, why, SOURCE, options)
            f["advice"]["choices"] = [{"label": o, "value": o} for o in picked]
            return None
        why = f"« {picked[0]} » est le seul de tes langages que cette liste propose."
        return _answer(f, picked[0], why=why)
    extra = list(dict.fromkeys(n for _, others in hits for n in others))
    rest = [o for o in options if o not in picked and not named(o) and not _RX_FILLER.search(o)]
    reasons = []
    if extra:
        reasons.append(
            f"Une option cochée nomme aussi {_quoted(extra)}, que ton profil ne dit pas : vérifie."
        )
    if rest:
        reasons.append(
            f"Cette liste propose aussi autre chose que des langages ({_quoted(rest, 3)}) : "
            "complète si besoin."
        )
    why = ("J'ai coché tes langages. " + " ".join(reasons)) if reasons else None
    return _answer(f, picked, why=why)


def block(fields: list[dict], profile: dict) -> None:
    """Chaque question qui demande ses langages de programmation reçoit ceux de son profil. Ce
    qu'elle a saisi ou corrigé n'est jamais touché ; une question sensible, une case de
    consentement, un document, un brouillon déjà rédigé non plus."""
    mine = declared(profile)
    for f in fields:
        if f.get("edited") or hand_written(f):
            continue
        if f.get("kind") in ("sensitive", "attestation", "hidden", "file"):
            continue
        if f.get("kind") == "free_text" and f.get("value"):
            continue
        options = [str(o) for o in f.get("options") or []]
        listed = fill._listed(f)
        if not asked(str(f.get("label") or ""), options if listed else None):
            continue
        if not mine:
            fill._ask(f, MISSING, SOURCE, options or None)
        elif listed:
            _answer_one(f, mine, options)
        else:
            _answer(f, ", ".join(mine))
