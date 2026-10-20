"""Le texte d'un message, comparé mot à mot : casse, accents et ponctuation neutralisés.

`key_of` est le miroir de `reseau.organization_match_key` (migration 024) : la clé d'un nom
d'entreprise telle que la base la calcule. Un nom « est écrit » dans un texte quand sa clé y
figure en mots entiers — jamais une ressemblance.
"""

from __future__ import annotations

import html
import re
import unicodedata

_NON_ALNUM = re.compile(r"[^0-9a-z]+")


# Les lettres que la décomposition Unicode ne sépare pas de leur accent, lues comme `unaccent`
# les lit en base (vérifié le 20/10 ; témoin : test_la_cle_du_worker_est_celle_de_la_base).
_UNACCENT = str.maketrans({
    "Ø": "O", "ø": "o", "Æ": "AE", "æ": "ae", "Œ": "OE", "œ": "oe", "ß": "ss", "Đ": "D", "đ": "d",
    "Ł": "L", "ł": "l", "Þ": "TH", "þ": "th", "Ð": "D", "ð": "d", "ı": "i", "ŀ": "l", "Ħ": "H",
    "ħ": "h",
})  # fmt: skip


def fold(text: str) -> str:
    """Minuscules, sans accents (NFKD, marques retirées, lettres liées lues comme `unaccent`)."""
    decomposed = unicodedata.normalize("NFKD", (text or "").translate(_UNACCENT))
    return "".join(ch for ch in decomposed if not unicodedata.combining(ch)).lower()


def key_of(text: str) -> str:
    """La clé d'un texte : mots en minuscules sans accents, séparés d'une espace."""
    return _NON_ALNUM.sub(" ", fold(text)).strip()


def compact(key: str) -> str:
    return key.replace(" ", "")


def contains_words(haystack_key: str, needle_key: str) -> bool:
    """La clé `needle_key` figure-t-elle en mots entiers dans `haystack_key` ?"""
    if not needle_key:
        return False
    return f" {needle_key} " in f" {haystack_key} "


_TAG = re.compile(r"<[^>]+>")
_BLOCK = re.compile(r"(?i)<\s*(br|/p|/div|/li|/tr|/h[1-6])\b[^>]*>")
_SCRIPT = re.compile(r"(?is)<(script|style|head)\b.*?</\1\s*>")


def plain_text(raw_html: str) -> str:
    """Le texte d'un corps HTML : balises retirées, entités décodées, lignes gardées."""
    text = _SCRIPT.sub(" ", raw_html or "")
    text = _BLOCK.sub("\n", text)
    text = html.unescape(_TAG.sub(" ", text))
    lines = (re.sub(r"[ \t ]+", " ", line).strip() for line in text.splitlines())
    return "\n".join(line for line in lines if line)


_QUOTE_HEAD = re.compile(
    r"(?im)^(on .{0,200} wrote:|le .{0,200} a écrit\s?:"
    r"|-{2,}\s*(original message|message d'origine)\s*-{2,}|from: .+@.+)$"
)


def without_quoted(text: str) -> str:
    """Le message sans la conversation citée en dessous (« On … wrote: », lignes « > »)."""
    head = _QUOTE_HEAD.search(text or "")
    body = text[: head.start()] if head else (text or "")
    return "\n".join(
        line for line in body.splitlines() if not line.lstrip().startswith(">")
    ).strip()


def squash(text: str) -> str:
    """Espaces resserrés, guillemets et tirets typographiques ramenés à leur forme simple."""
    text = (text or "").translate(
        str.maketrans(
            {"’": "'", "‘": "'", "“": '"', "”": '"', "–": "-", "—": "-", " ": " ", " ": " "}
        )
    )
    return re.sub(r"\s+", " ", text).strip()


_HREF = re.compile(r'href\s*=\s*["\'](https://[^"\'\s<>]+)["\']', re.IGNORECASE)
_URL = re.compile(r"https://[^\s<>\"')\]]+")


def links_of(html_body: str, text: str) -> tuple[str, ...]:
    """Les liens https d'un e-mail (`href` du HTML, puis adresses du texte), sans doublon."""
    return tuple(dict.fromkeys([*_HREF.findall(html_body or ""), *_URL.findall(text or "")]))
