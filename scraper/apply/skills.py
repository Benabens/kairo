"""Copilote — les langages de programmation du profil (test réel du 13/10, point 26).

Constat : sur une liste à cocher, seul « Python » partait, alors que la personne pratique sept
langages — le profil n'avait pas de place pour eux, la question allait donc au jugement. Ils ont
désormais leur fait : `skills.programming_languages`, une liste, dans ses mots.

Ce module répond aux questions qui les demandent, sans modèle :
- choix MULTIPLE : tout ce qui correspond est coché, rien d'autre ;
- champ libre : sa liste, telle qu'elle l'a écrite ;
- choix UNIQUE (« lequel préfères-tu ? ») : une préférence n'est pas un fait de son profil —
  la question est à elle, toujours ; la raison nomme ceux des siens que la liste propose.

Un langage n'en est jamais un autre : « Java » n'est pas « JavaScript », « C » n'est ni « C++ »
ni « C# ». Une option est reconnue par les langages qu'elle NOMME (« C / C++ », « JS / TS »,
« Python 3 »), jamais par une ressemblance. Rien n'est propre à une personne : tout vient de
son profil et de la liste du formulaire.
"""

from __future__ import annotations

import re

from apply import fill
from apply import profile as prof

DOTTED = "skills.programming_languages"
SOURCE = f"profile:{DOTTED}"
WHY_MISSING = (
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
    ("PL/SQL", "PLSQL"),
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


# Ce qu'elle AIMERAIT apprendre ou utiliser n'est pas ce qu'elle pratique.
_RX_WISH = re.compile(
    r"interested in|would (you )?like|want to (learn|use|work|try)|like to (learn|use|work|try)|"
    r"excited|curious|hope to|souhait|aimerais|envie|intéress",
    re.I,
)
# UN langage parmi les siens — le plus fort, le préféré : une préférence, pas un fait du profil.
_RX_ONE = re.compile(
    r"\b(strongest|favou?rite|prefer(red)?|primary|main|best|top|"
    r"most (comfortable|proficient|experienced|familiar|fluent)|préfér\w*|principal\w*|"
    r"meilleur\w*)\b",
    re.I,
)


def named(text: str) -> list[str]:
    """Les langages qu'un texte NOMME, par leur nom, dans l'ordre (« C / C++ » → C, C++)."""
    return list(dict.fromkeys(_NAME[m.group(0).lower()] for m in _SCAN.finditer(text or "")))


# Ce qui accompagne un nom de langage dans une option sans en faire autre chose : un mot de
# liaison, une version, une architecture, le mot « langage ».
_BESIDE_A_NAME = frozenset(
    [
        "and",
        "or",
        "et",
        "ou",
        "x86",
        "x64",
        "arm",
        "risc",
        "v",
        "es",
        "es6",
        "net",
        "dotnet",
        "language",
        "languages",
        "langage",
        "langages",
        "programming",
        "scripting",
    ]
)


def languages_of(option: str) -> list[str]:
    """Les langages qu'une option DÉSIGNE — quand elle n'est faite que de cela (« C / C++ »,
    « Python 3 », « Java or Kotlin »). Une phrase qui en cite un (« I have no experience in
    Python »), un niveau (« Python (advanced) »), un autre mot qui y ressemble (« C-level »,
    « Ruby on Rails », « R&D ») : aucun — la cocher serait répondre autre chose."""
    names = named(option)
    words = re.findall(r"[^\W\d_]+\d*", _SCAN.sub(" ", option).lower())
    return names if names and all(w in _BESIDE_A_NAME for w in words) else []


def code_list(options: list[str] | None, at_least: int = 2) -> bool:
    """Une liste de langages de programmation : `at_least` de ses options en désignent un."""
    return sum(1 for o in options or [] if languages_of(str(o))) >= at_least


def asked(label: str, options: list[str] | None) -> bool:
    """La question demande-t-elle les langages de programmation de la personne ? Une liste :
    seulement si c'en est une de langages — un langage au moins quand le libellé les nomme
    (« Programming languages » au-dessus de « Python, Other »), deux quand il ne dit que
    « Languages » ou « Skills » (au-dessus de « English, French », ce sont des langues ; au-dessus
    de « 0-1 years », une durée ; au-dessus de noms d'équipes, des équipes). Un champ libre :
    seulement si le libellé les nomme et ne demande pas un texte (« why… », « tell us… »).
    Jamais une ENVIE (« which would you like to learn? ») : rien dans un profil n'y répond."""
    if _RX_WISH.search(label):
        return False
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
        names = languages_of(option)
        if any(n in known for n in names):
            out.append((option, [n for n in names if n not in known]))
        elif not named(option) and option.strip().casefold() in own:
            out.append((option, []))
    return out


def _quoted(items: list[str], limit: int = 4) -> str:
    shown = ", ".join(items[:limit])
    return shown + ("…" if len(items) > limit else "")


def _answer(f: dict, value: object, why: str | None = None) -> None:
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
        f["advice"] = {"why": why}


def _answer_list(f: dict, mine: list[str], options: list[str], one: bool) -> None:
    """Une liste. Tout ce qui correspond — sauf quand la question n'en veut qu'UN (`one` : choix
    unique, ou « ton plus fort », « ton préféré ») : lequel n'est pas dans son profil, la
    question est à elle (« il ne devine pas, il demande »)."""
    hits = _matching(mine, options)
    if not hits:
        why = f"Aucun de tes langages ({_quoted(mine)}) n'est dans cette liste : choisis ici."
        return fill._ask(f, why, SOURCE, options)
    picked = [option for option, _ in hits]
    if one:
        why = (
            f"Tu pratiques plusieurs langages de cette liste ({_quoted(picked)}) : choisis."
            if len(picked) > 1
            else f"« {picked[0]} » est le seul de tes langages que cette liste propose : "
            "choisis-le si c'est bien ta réponse."
        )
        return fill._ask(f, why, SOURCE, options)
    extra = list(dict.fromkeys(n for _, others in hits for n in others))
    rest = [
        o for o in options if o not in picked and not languages_of(o) and not _RX_FILLER.search(o)
    ]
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
    return _answer(f, picked, why)


def block(fields: list[dict], profile: dict) -> None:
    """Chaque question RESTÉE SANS RÉPONSE qui demande ses langages de programmation reçoit ceux
    de son profil. Ce qu'elle a saisi ou corrigé n'est jamais touché ; une question sensible,
    une case de consentement, un document, un brouillon déjà rédigé, la réponse d'une autre
    règle non plus."""
    mine = declared(profile)
    for f in fields:
        # (Une zone de texte restée SANS brouillon est à remplir comme un champ ordinaire.)
        blank_draft = f.get("kind") == "free_text" and not f.get("value") and not f.get("edited")
        if fill.owned(f) and not blank_draft:
            continue
        if not fill._empty(f):
            # Une autre règle y a déjà répondu depuis son profil (des langues parlées dans une
            # liste qui mêle les deux) : ce module complète, il ne remplace jamais.
            continue
        options = [str(o) for o in f.get("options") or []]
        listed = fill._listed(f)
        label = str(f.get("label") or "")
        if not asked(label, options if listed else None):
            continue
        one = bool(_RX_ONE.search(label)) or (
            listed and f.get("type") != "multi_value_multi_select"
        )
        if not mine:
            fill._ask(f, WHY_MISSING, SOURCE, options or None)
        elif listed:
            _answer_list(f, mine, options, one)
        elif one:
            why = (
                f"Lequel de tes langages ({_quoted(mine)}) répond à cette question n'est pas "
                "dans ton profil : écris-le ici."
            )
            fill._ask(f, why, SOURCE)
        else:
            _answer(f, ", ".join(mine))
