"""Langues parlées : reconnaître une langue sous ses écritures, et la retrouver dans une liste.

Module pur. Le profil dit ses langues comme la personne les écrit (« Français », « French »,
« FR », « English - fluent ») ; un formulaire les propose dans ses mots (« French (FRA) »). Une
langue du profil n'est rapprochée d'une option que si UNE seule option la dit : « Chinese »
devant « Mandarin » et « Cantonese » reste à la personne. Rien n'est déduit — ni un niveau, ni
une langue voisine, ni « Other ».
"""

from __future__ import annotations

import re
import unicodedata

# Nom anglais (clé) → autres écritures : français, allemand, espagnol, nom dans la langue.
_NAMES: dict[str, tuple[str, ...]] = {
    "english": ("anglais", "englisch", "ingles"),
    "french": ("francais", "franzosisch", "frances"),
    "german": ("allemand", "deutsch", "aleman"),
    "spanish": ("espagnol", "spanisch", "espanol", "castellano"),
    "italian": ("italien", "italienisch", "italiano"),
    "portuguese": ("portugais", "portugiesisch", "portugues"),
    "dutch": ("neerlandais", "niederlandisch", "nederlands", "hollandais"),
    "hebrew": ("hebreu", "hebraisch", "ivrit"),
    "arabic": ("arabe", "arabisch"),
    "russian": ("russe", "russisch"),
    "mandarin": ("mandarin chinese", "chinese mandarin", "putonghua"),
    "cantonese": ("cantonais", "cantonese chinese", "chinese cantonese"),
    "chinese": ("chinois", "chinesisch"),
    "japanese": ("japonais", "japanisch"),
    "korean": ("coreen", "koreanisch"),
    "hindi": (),
    "bengali": (),
    "urdu": ("ourdou",),
    "turkish": ("turc", "turkisch", "turkce"),
    "polish": ("polonais", "polnisch", "polski"),
    "swedish": ("suedois", "schwedisch", "svenska"),
    "danish": ("danois", "danisch", "dansk"),
    "norwegian": ("norvegien", "norwegisch", "norsk"),
    "finnish": ("finnois", "finnisch", "suomi"),
    "greek": ("grec", "griechisch"),
    "czech": ("tcheque", "tschechisch"),
    "romanian": ("roumain", "rumanisch"),
    "hungarian": ("hongrois", "ungarisch", "magyar"),
    "ukrainian": ("ukrainien", "ukrainisch"),
    "vietnamese": ("vietnamien",),
    "thai": ("thai", "thailandais"),
    "indonesian": ("indonesien",),
    "persian": ("persan", "farsi"),
    "swahili": (),
    "tagalog": ("filipino",),
    "catalan": (),
    "serbian": ("serbe",),
    "croatian": ("croate",),
    "bulgarian": ("bulgare",),
    "luxembourgish": ("luxembourgeois", "letzebuergesch"),
}
# Codes ISO (639-1, 639-2) : lus dans le PROFIL seulement — dans une liste, « No », « It » ou
# « He » sont des mots, pas des langues.
_CODES: dict[str, str] = {
    "en": "english", "eng": "english", "fr": "french", "fra": "french", "fre": "french",
    "de": "german", "deu": "german", "ger": "german", "es": "spanish", "spa": "spanish",
    "it": "italian", "ita": "italian", "pt": "portuguese", "por": "portuguese",
    "nl": "dutch", "nld": "dutch", "he": "hebrew", "heb": "hebrew", "ar": "arabic",
    "ara": "arabic", "ru": "russian", "rus": "russian", "zh": "chinese", "zho": "chinese",
    "ja": "japanese", "jpn": "japanese", "ko": "korean", "kor": "korean", "hi": "hindi",
    "tr": "turkish", "tur": "turkish", "pl": "polish", "pol": "polish", "sv": "swedish",
    "swe": "swedish", "da": "danish", "dan": "danish", "no": "norwegian", "nor": "norwegian",
    "fi": "finnish", "fin": "finnish", "el": "greek", "ell": "greek", "cs": "czech",
    "ro": "romanian", "hu": "hungarian", "uk": "ukrainian", "vi": "vietnamese",
}  # fmt: skip
_BY_NAME: dict[str, str] = {
    alias: name for name, aliases in _NAMES.items() for alias in (name, *aliases)
}
_SIGNED = re.compile(r"\bsign language\b|langue des signes|gebardensprache", re.I)


def _plain(text: object) -> str:
    folded = unicodedata.normalize("NFD", str(text or "")).lower()
    return "".join(c for c in folded if unicodedata.category(c) != "Mn").strip()


def canonical(text: object, *, codes: bool = True) -> str | None:
    """La langue que ce texte nomme (son nom anglais, en minuscules), ou None. Ce qui suit le
    nom — un niveau, un code entre parenthèses — est ignoré : « French (native) », « English -
    fluent ». `codes` : lire aussi un code ISO seul (« FR », « fra »)."""
    plain = _plain(text)
    if not plain or _SIGNED.search(plain):
        return None
    head = re.split(r"\s*[(\[,;:/|]\s*|\s+[-–—]\s+", plain, maxsplit=1)[0].strip(" .")
    if head in _BY_NAME:
        return _BY_NAME[head]
    return _CODES.get(head) if codes and plain == head else None


def is_language_list(options: list[str] | None) -> bool:
    """Ces options sont-elles des langues ? Au moins deux, et la moitié de la liste : une liste
    de niveaux, de langages de programmation ou « Yes / No » n'en est pas une."""
    listed = [o for o in options or [] if str(o).strip()]
    named = [o for o in listed if canonical(o, codes=False) is not None]
    return len(named) >= 2 and 2 * len(named) >= len(listed)


def match(spoken: list[str] | None, options: list[str] | None) -> tuple[list[str], list[str]]:
    """(les options qui disent les langues du profil, dans l'ordre du profil ; les langues du
    profil laissées de côté). Une langue que deux options pourraient dire, ou qu'aucune ne dit,
    n'est pas cochée — elle est rendue, pour être dite à la personne."""
    by_language: dict[str, list[str]] = {}
    for option in options or []:
        name = canonical(option, codes=False)
        if name is not None:
            by_language.setdefault(name, []).append(str(option))
    chosen: list[str] = []
    left: list[str] = []
    for language in spoken or []:
        hits = by_language.get(canonical(language) or "", [])
        if len(hits) != 1:
            left.append(str(language))
        elif hits[0] not in chosen:
            chosen.append(hits[0])
    return chosen, left


def options_for(spoken: list[str] | None, options: list[str] | None) -> list[str]:
    """Les options qui disent les langues du profil (`match`, sans celles laissées de côté)."""
    return match(spoken, options)[0]
