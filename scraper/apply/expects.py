"""Copilote — ce qu'une question ATTEND quand ce n'est pas un texte (test réel du 13/10, point 23).

Constat : chez Lever, les « Prompts » d'une carte « VIDEO PROMPTS… URL » attendaient l'adresse
d'une vidéo non répertoriée ; le copilote y a collé un texte rédigé. Un champ de saisie ne dit pas
ce qu'il attend : c'est son libellé, son aide, ou l'en-tête de sa section (le `group` du relevé)
qui le disent.

- Une VIDÉO à enregistrer : la question est à la personne, toujours. Ni brouillon, ni fait du
  profil, ni modèle.
- Un LIEN : seul un lien y entre — celui de son profil (LinkedIn, GitHub, site) quand la question
  le demande ; tout autre texte est retiré, et la question lui revient avec sa raison.

Étroit exprès : une question qui PARLE de vidéo (« your experience with video editing ») ou qui
cite une adresse (« more details here: https://… ») reste une question ordinaire. Dans le doute
la règle ne s'applique pas — et quand elle s'applique à tort, elle demande : elle n'écrit rien.
Rien n'est propre à une plateforme ou à un employeur.
"""

from __future__ import annotations

import re

VIDEO, LINK = "video", "link"
_TEXT_TYPES = ("input_text", "textarea")

# Une vidéo DEMANDÉE : « vidéo » avec ce qu'on en fait, ou un service où on la dépose AVEC ce
# qu'on en attend (« YouTube URL ») — cité seul, c'est une provenance (« LinkedIn, YouTube… »).
_HOSTS = r"(youtube|vimeo|loom)"
_ASKED = r"(urls?|links?|liens?|vid[eé]os?)"
_RX_VIDEO = re.compile(
    rf"\b{_HOSTS}\b[^.?!]{{0,30}}\b{_ASKED}\b|\b{_ASKED}\b[^.?!]{{0,30}}\b{_HOSTS}\b|"
    r"\bunlisted\b|non[- ]répertoriée?|"
    r"\bvid[eé]os? (prompt|response|introduction|intro|submission|answer|pitch|presentation|"
    r"interview|url|link|de présentation)s?\b|"
    r"\b(record|film|submit|upload|share|send|provide|attach|make|enregistre\w*|envoie\w*|"
    r"partage\w*)\b[^.?!]{0,60}\bvid[eé]os?\b|"
    r"\bvid[eé]os?\b[^.?!]{0,40}\b(url|link|lien)\b|\bscreen ?recording\b",
    re.I,
)
# Un lien DEMANDÉ : « URL », « link to… », « share a link », « lien vers… ».
_RX_LINK = re.compile(
    r"\burls?\b|\bhyperlinks?\b|\blinks? to\b|"
    r"\b(share|provide|paste|submit|include|add|insert|enter|send|attach|post|give|drop)\b"
    r"[^.?!]{0,60}\blinks?\b|"
    r"\bliens? (vers|de|du|d['’])|"
    r"\b(colle|indique|partage|ajoute|donne|envoie|insère)\w*\b[^.?!]{0,60}\bliens?\b",
    re.I,
)
# Une section dont le TITRE n'est que cela : « Links », « Useful links », « Liens ».
_RX_LINK_TITLE = re.compile(
    r"\s*(your |useful |relevant |other |social |vos |tes )?(links?|urls?|liens?)\s*", re.I
)
# Ce qui a la forme d'une adresse : un domaine, avec ou sans « https:// », d'un seul tenant.
_RX_URL = re.compile(r"(https?://)?([\w-]+\.)+[a-z]{2,}(:\d+)?([/?#]\S*)?", re.I)


def wanted(label: str, helped: str = "", section: str = "") -> tuple[str, str] | None:
    """Ce que la question attend, et le passage qui le dit : (`video` | `link`, ce passage). None :
    un texte ordinaire. Une vidéo passe avant un lien (« YouTube URL »)."""
    title = section.split(" — ", 1)[0]
    texts = [t for t in (label, helped, section) if t and t.strip()]
    for kind, rx in ((VIDEO, _RX_VIDEO), (LINK, _RX_LINK)):
        said = next((t for t in texts if rx.search(t)), None)
        if said is None and kind == LINK and title and _RX_LINK_TITLE.fullmatch(title):
            said = title
        if said is not None:
            return kind, said
    return None


def is_link(value: object) -> bool:
    """Cette valeur a-t-elle la forme d'un lien (et rien d'autre) ?"""
    return isinstance(value, str) and bool(_RX_URL.fullmatch(value.strip()))


def why(kind: str, said: str) -> str:
    """Ce que la personne lit : ce qu'on attend d'elle, et ce qui, dans la page, le dit."""
    quoted = re.sub(r"\s+", " ", said).strip()
    quoted = quoted if len(quoted) <= 90 else quoted[:89].rstrip() + "…"
    if kind == VIDEO:
        return (
            f"Cette question attend une vidéo, pas un texte (« {quoted} ») : enregistre-la, "
            "puis colle son lien ici."
        )
    return f"Ce champ attend un lien, pas un texte (« {quoted} ») : colle-le ici."


def refused(q_type: str, label: str, helped: str, section: str, value: object) -> str | None:
    """La raison pour laquelle cette valeur n'a PAS sa place dans ce champ — None : elle l'a.
    Seulement pour un champ de saisie : une liste ou une case de la même section répond
    autrement."""
    if q_type not in _TEXT_TYPES:
        return None
    asked = wanted(label, helped, section)
    if asked is None:
        return None
    kind, said = asked
    return None if kind == LINK and is_link(value) else why(kind, said)


def guard(fields: list[dict], questions: dict[str, dict]) -> None:
    """Dernier passage sur le dossier : aucun champ qui attend une vidéo ou un lien ne garde un
    texte, d'où qu'il vienne (brouillon, fait du profil, mémoire, modèle). Ce que la personne a
    saisi, corrigé ou demandé de retenir n'est jamais touché. `questions` : le relevé, par clé —
    c'est lui qui porte l'aide et l'en-tête de section."""
    for f in fields:
        if f.get("edited") or f.get("kind") in ("sensitive", "attestation", "hidden", "file"):
            continue
        if str(f.get("source") or "").startswith("retained"):
            continue
        q = questions.get(str(f.get("survey_key") or "")) or {}
        value = f.get("value")
        reason = refused(
            str(f.get("type") or ""),
            str(f.get("label") or ""),
            str(q.get("help") or ""),
            str(q.get("group") or ""),
            value,
        )
        if reason is None:
            continue
        if value in ("", None) and (f.get("advice") or {}).get("why"):
            continue  # déjà à elle, avec sa raison (le lien qui manque à son profil)
        f.update(
            kind="unknown",
            value="",
            confidence="low",
            flag="a_remplir" if f.get("required") else "optionnel",
            advice={"why": reason},
        )
        for stale in ("sources", "wanted", "answered", "degree_gate"):
            f.pop(stale, None)
        if not str(f.get("source") or "").startswith("profile:links."):
            f["source"] = "(aucune source)"
