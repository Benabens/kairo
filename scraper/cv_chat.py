"""« Mon CV » — la Discussion d'une Ligne (job `cv_chat`, migration 198, refonte du 02/11/2026).

La personne parle d'une Ligne de son CV, au clavier ou à la voix ; elle peut aussi envoyer depuis
Claude (connecteur MCP) un Matériau : un texte, des notes, le résumé d'un dépôt, d'un document ou
d'une conversation. L'app (Vercel) n'appelle aucun modèle : chaque message passe en file (RPC
`cv_chat_send` / `cv_material_add`) et ce module, appelé par `llm_worker.py`, fait un tour :

  · Kairo pose UNE question, celle qu'un recruteur poserait ensuite (le chiffre et comment il a
    été mesuré, le rôle exact — toi ou l'équipe —, les outils, le résultat) ;
  · Kairo range tout ce que disent les Sources dans la Fiche de la Ligne (contexte, ce que j'ai
    fait, résultats, stack, liens, questions probables et réponses, pièges).

Ce que le modèle rend passe par `ground` avant d'être écrit :
  · un fait cite sa Source (ce que la personne a dit, un Matériau, l'ancienne fiche, la Ligne du
    CV, son profil) par un passage retrouvé mot pour mot — sinon il est écarté ; une question de
    Kairo n'est jamais une Source ;
  · un nombre absent des Sources fait écarter le fait (`apply/figures.added`) ; un outil (stack)
    ou un lien qu'aucune Source ne donne est écarté ;
  · une question probable reste, mais sa réponse n'est gardée que sourcée ;
  · une note scolaire ou une coordonnée ne part jamais au modèle (masquées), et un texte qui
    porte un masque est écarté.
L'écran relit chaque citation (app/src/lib/cv/fiche.ts) : un message retiré depuis rend « à
confirmer » ce qui ne tenait qu'à lui. Jamais un message ni une Ligne dans un journal.
"""

from __future__ import annotations

import hashlib
import json
import re
from dataclasses import dataclass, field

import cv_jury
import cv_sheet
from apply import figures

KIND = "cv_chat"
PARTS = ("context", "did", "results", "stack", "links", "questions", "pitfalls")
FACT_PARTS = ("context", "did", "results")
MAX_OUTPUT_TOKENS = 3000
# Un tour : quelques secondes par l'API, jusqu'à une minute ou deux avec `claude -p`.
CALL_TIMEOUT_S = 150.0
# Le prompt montre les 60 derniers messages, dans une borne TOTALE (les plus récents d'abord ; un
# message coupé le dit) ; toute la Discussion reste une Source pour l'ancrage.
MAX_MESSAGES = 60
MAX_MESSAGE_CHARS = 4000
MAX_MATERIAL_CHARS = 20000
MAX_PROMPT_CHARS = 30000
MAX_ITEMS = 60
MAX_REMOVED = 60
MAX_TEXT = 600
MAX_REPLY = 400
# Ce que dit Kairo quand sa question avance un chiffre ou une coordonnée qu'aucune Source ne
# donne (la question part quand même : la Discussion ne s'arrête pas sur un écart).
FALLBACK_REPLY = "Qu'est-ce que tu ajouterais sur cette ligne, que le CV ne dit pas encore ?"
MATERIAL_KIND = {
    "text": "texte",
    "notes": "notes",
    "repo": "dépôt de code",
    "document": "document",
    "conversation": "conversation",
}


def _mask(text: str) -> str:
    """Ni note scolaire ni coordonnée au modèle."""
    return cv_sheet.scrub(cv_jury.mask_notes_text(str(text or "")))


def _one_line(text: str) -> str:
    return re.sub(r"\s*\n\s*", " · ", str(text or "")).strip()


@dataclass
class Sources:
    """La Ligne et sa famille (L…), ce que la personne a dit (P…), les Matériaux envoyés depuis
    Claude (M…), l'ancienne fiche (N), ce qu'elle a écrit dans la Fiche (F…), son profil (PR), et
    les questions de Kairo (Q, jamais une Source)."""

    line: dict
    family: list[dict]
    messages: list[dict]  # toute la Discussion, dans l'ordre
    profile: str
    person_items: list[dict] = field(default_factory=list)
    fiche: dict = field(default_factory=dict)
    # Les clés que la personne a retirées de sa Fiche (`cv_line.sheet.seen`).
    seen: set[str] = field(default_factory=set)
    texts: dict[str, str] = field(
        default_factory=dict
    )  # étiquette → texte masqué (ce que lit le modèle)
    refs: dict[str, str] = field(default_factory=dict)  # étiquette → référence stable

    @classmethod
    def of(
        cls,
        lines: list[dict],
        line_id: str,
        messages: list[dict],
        *,
        profile: str = "",
        person_items: list[dict] | None = None,
        fiche: dict | None = None,
        seen: list[str] | None = None,
    ) -> Sources:
        by_id = {r["id"]: r for r in lines}
        line = by_id[line_id]
        parent = by_id.get(line.get("parent_id")) if line.get("parent_id") else None
        head = parent or line
        family = sorted(
            [head, *[r for r in lines if r.get("parent_id") == head["id"]]],
            key=lambda r: r.get("position") or 0,
        )
        src = cls(
            line,
            family,
            sorted(messages, key=lambda m: str(m.get("created_at") or "")),
            _mask(profile),
            list(person_items or []),
            fiche if isinstance(fiche, dict) else {},
            set(seen or []),
        )
        for i, r in enumerate(family):
            src._add(f"L{i + 1}", f"line:{r['id']}", r["text"])
        legacy = cv_sheet.person_text(line.get("sheet"))
        if legacy:
            src._add("N", f"notes:{line['id']}", legacy)
        people = materials = 0
        for m in src.messages:
            if m.get("author") == "person":
                people += 1
                src._add(f"P{people}", f"msg:{m['id']}", str(m["body"])[:MAX_MESSAGE_CHARS])
            elif m.get("author") == "claude":
                materials += 1
                src._add(f"M{materials}", f"msg:{m['id']}", str(m["body"])[:MAX_MATERIAL_CHARS])
        for i, it in enumerate(src.person_items):
            text = " — ".join(
                str(it.get(k) or "") for k in ("text", "answer", "say", "why") if it.get(k)
            )
            src._add(f"F{i + 1}", f"item:{it.get('id')}", text)
        if src.profile.strip():
            src.texts["PR"], src.refs["PR"] = src.profile, "profile"
        return src

    def _add(self, label: str, ref: str, text: str) -> None:
        self.texts[label] = _mask(text)
        self.refs[label] = ref

    def label_of(self, ref: str) -> str | None:
        """L'étiquette d'une référence stable (« msg:… » → « P3 »), pour reprendre une citation."""
        return next((label for label, r in self.refs.items() if r == ref), None)

    def previous_items(self) -> list[dict]:
        items = self.fiche.get("items") if isinstance(self.fiche, dict) else None
        return [i for i in items if isinstance(i, dict)] if isinstance(items, list) else []

    def removed_items(self) -> list[dict]:
        """Ce que la personne a retiré de sa Fiche : gardé (texte compris) pour que le modèle ne le
        remette pas, même reformulé."""
        kept = self.fiche.get("removed") if isinstance(self.fiche, dict) else None
        out = [r for r in kept if isinstance(r, dict)] if isinstance(kept, list) else []
        for it in self.previous_items():
            if it.get("key") in self.seen and not any(r.get("key") == it.get("key") for r in out):
                out.append({"key": it.get("key"), "part": it.get("part"), "text": it.get("text")})
        return out[-MAX_REMOVED:]

    def known_texts(self) -> list[str]:
        """Les textes d'où un nombre, un outil ou un lien peut venir (jamais une question de Kairo)."""
        return list(self.texts.values())


# --- les consignes ---------------------------------------------------------------------------

SCHEMA_EXAMPLE = {
    "reply": "ta prochaine question, ou \"\" si la fiche est complète",
    "fiche": [
        {"part": "context | did | results", "text": "…", "sources": [{"ref": "P2", "quote": "passage copié mot pour mot"}]},
        {"part": "stack", "text": "FastAPI", "sources": [{"ref": "P2", "quote": "…"}]},
        {"part": "links", "text": "libellé", "url": "https://…", "sources": [{"ref": "M1", "quote": "…"}]},
        {"part": "questions", "text": "la question d'un recruteur", "answer": "la réponse de la personne, ou \"\"", "sources": [{"ref": "P3", "quote": "…"}]},
        {"part": "pitfalls", "text": "ce qu'il ne faut pas dire", "say": "ce qu'il faut dire à la place", "why": "pourquoi"},
    ],
    "retire": ["clé d'un élément des tours précédents qu'un message plus récent contredit"],
}  # fmt: skip


def system_prompt() -> str:
    return "\n".join(
        [
            "Tu aides une personne à préparer UNE ligne de son CV pour ses entretiens. Tu mènes la discussion comme un recruteur exigeant mais bienveillant : tu la tutoies, tu es direct, concret, sans jargon.",
            "",
            "À chaque tour, deux choses :",
            "A. « reply » : UNE question, la suivante qu'un recruteur poserait sur cette ligne. Relance sur ce qui manque ou reste flou : le chiffre et comment il a été mesuré (sur quelles données ?), le rôle exact (toi ou l'équipe ? qu'as-tu décidé, toi ?), les outils et pourquoi eux, la difficulté, le résultat. Une ou deux phrases. Ne répète pas une question déjà posée. Si la fiche est complète, \"\".",
            "B. « fiche » : TOUT ce que les sources disent de cette ligne, rangé en rubriques (la fiche entière, pas seulement ce qui est nouveau) :",
            "   context (le contexte, l'enjeu), did (ce que la personne a fait, elle), results (ce que ça a donné, chiffré quand une source le chiffre), stack (un outil ou une technologie par élément), links (un lien écrit dans une source), questions (les questions probables d'un recruteur, avec la réponse de la personne si une source la donne, sinon \"\"), pitfalls (une formulation à éviter, celle à dire à la place, et pourquoi).",
            "",
            "Sources : la ligne et son entrée (L…), ce que la personne a dit (P…), ce qu'elle a envoyé depuis Claude (M…), son ancienne fiche (N), ce qu'elle a écrit elle-même dans sa fiche (F…), son profil (PR). Les questions de Kairo (Q) ne sont PAS des sources.",
            "",
            "Règles, sans exception :",
            "1. N'invente rien. Chaque élément de context, did, results, stack, links et chaque réponse cite au moins une source : sa référence (P2, M1, L1…) et un passage de 3 à 15 mots COPIÉ MOT POUR MOT de cette source.",
            "2. Aucun nombre, aucun outil, aucun lien, aucun nom qui ne soit pas dans les sources. Un chiffre que la personne n'a pas donné ne s'écrit pas : demande-le.",
            "3. Écris chaque élément à la première personne, comme la personne le dirait, en une ou deux phrases. Garde qui fait quoi et à qui sont les choses : « ses mails » (ceux de quelqu'un d'autre) ne devient jamais « mes mails », « l'équipe a fait » ne devient jamais « j'ai fait ».",
            "4. Range CHAQUE fait de CHAQUE message de la personne (P…) et de chaque ajout (M…), même s'il ne répond pas à ta dernière question : rien de ce qu'elle a dit ne doit manquer à la fiche.",
            "5. Ce qu'elle a écrit elle-même (F…) est définitif : ne le répète pas, ne le contredis pas.",
            "6. Si deux messages se contredisent, garde le plus récent ; un élément des tours précédents qu'il contredit va dans « retire » (sa clé). Un élément retiré par la personne ne revient jamais, même reformulé.",
            f"7. {MAX_ITEMS} éléments au plus.",
            "",
            "Réponds UNIQUEMENT avec UN objet JSON de cette forme, sans texte autour :",
            json.dumps(SCHEMA_EXAMPLE, ensure_ascii=False, separators=(",", ":")),
        ]
    )  # fmt: skip


def user_prompt(src: Sources) -> str:
    out = ["La ligne du CV et son entrée :"]
    for i, r in enumerate(src.family):
        label = f"L{i + 1}"
        tag = "LA LIGNE : " if r["id"] == src.line["id"] else ""
        kind = cv_sheet.KIND_LABEL.get(r["kind"], "puce")
        out.append(f"{label} [{kind}] {tag}{_one_line(src.texts[label])}")
    if "N" in src.texts:
        out += ["", f"N (l'ancienne fiche de la personne) : {_one_line(src.texts['N'])}"]
    out += ["", "La discussion, dans l'ordre (les messages les plus anciens peuvent manquer ici) :"]
    labels: dict[str, str] = {}
    people = materials = 0
    for m in src.messages:
        if m.get("author") == "person":
            people += 1
            labels[m["id"]] = f"P{people}"
        elif m.get("author") == "claude":
            materials += 1
            labels[m["id"]] = f"M{materials}"
    # Les plus récents d'abord, dans la borne totale ; puis remis dans l'ordre.
    shown: list[str] = []
    budget = MAX_PROMPT_CHARS
    for m in reversed(src.messages[-MAX_MESSAGES:]):
        if budget <= 0:
            break
        label = labels.get(m["id"])
        body = src.texts[label] if label else _mask(m["body"])
        if len(body) > budget:
            body = body[: max(0, budget)].rstrip() + " … (tronqué)"
        budget -= len(body)
        if m.get("author") == "person":
            shown.append(f"{label} (la personne) : {body}")
        elif m.get("author") == "claude":
            nature = MATERIAL_KIND.get(str(m.get("kind") or "text"), "texte")
            title = f" « {_mask(m['title'])} »" if m.get("title") else ""
            shown.append(f"{label} (ajouté depuis Claude, {nature}{title}) : {body}")
        else:
            shown.append(f"Q (question de Kairo, pas une source) : {body}")
    out += list(reversed(shown)) or ["(rien encore : pose la première question)"]
    if src.person_items:
        out += ["", "Ce que la personne a écrit elle-même dans sa fiche (définitif) :"]
        out += [
            f"F{i + 1} [{it.get('part')}] {src.texts[f'F{i + 1}']}"
            for i, it in enumerate(src.person_items)
        ]
    previous = [it for it in src.previous_items() if it.get("key") not in src.seen]
    if previous:
        out += [
            "",
            "La fiche rangée aux tours précédents. Reprends chaque élément (avec sa source) sauf s'il est contredit par un message plus récent ; pour en retirer un, mets sa clé dans « retire » :",
        ]
        for it in previous[:MAX_ITEMS]:
            cites = "; ".join(
                f"{src.label_of(r.get('ref', '')) or '?'} « {_mask(r.get('quote'))} »"
                for r in it.get("sources") or []
                if isinstance(r, dict)
            )
            out.append(
                f"- {it.get('key')} [{it.get('part')}] {_mask(it.get('text'))}{f' (d’après {cites})' if cites else ''}"
            )
    removed = src.removed_items()
    if removed:
        out += ["", "Éléments retirés par la personne : ne les remets JAMAIS, même reformulés :"]
        out += [f"- [{r.get('part')}] {_mask(r.get('text'))}" for r in removed]
    if src.profile.strip():
        out += ["", "PR (le profil candidat de la personne) :", src.profile]
    return "\n".join(out)


# --- l'ancrage -------------------------------------------------------------------------------


@dataclass
class Turn:
    reply: str
    fiche: list[dict]
    rejected: int
    # Ce que la personne a retiré, gardé pour les tours suivants (jamais remontré).
    removed: list[dict] = field(default_factory=list)


def _str(value: object, limit: int) -> str:
    return re.sub(r"\s+", " ", value).strip()[:limit].strip() if isinstance(value, str) else ""


MASKS = (cv_sheet.CONTACT_MASK, cv_jury.NOTE_MASK, "⟦")


def _masked(text: str) -> bool:
    return any(m in text for m in MASKS)


def _sources(raw: object, src: Sources) -> list[dict]:
    """Les citations retrouvées mot pour mot dans leur source, en références stables."""
    out = []
    for r in raw if isinstance(raw, list) else []:
        if not isinstance(r, dict):
            continue
        raw_ref = _str(r.get("ref"), 80)
        label = raw_ref.upper() if len(raw_ref) <= 8 else (src.label_of(raw_ref) or "")
        quote = _str(r.get("quote"), 300)
        text = src.texts.get(label)
        if text is None or not quote or _masked(quote) or not cv_sheet.quote_in(text, quote):
            continue
        ref = {"ref": src.refs[label], "quote": quote}
        if ref not in out:
            out.append(ref)
    return out


def _key(part: str, text: str) -> str:
    folded = cv_sheet.fold(text)[:200]
    return f"{part}:{hashlib.sha256(folded.encode()).hexdigest()[:12]}"


def _in_sources(term: str, src: Sources) -> bool:
    folded = cv_sheet.fold(term).strip()
    return bool(folded) and any(folded in cv_sheet.fold(t) for t in src.known_texts())


def ground_item(raw: object, src: Sources) -> dict | None:
    if not isinstance(raw, dict) or raw.get("part") not in PARTS:
        return None
    part = raw["part"]
    text = _str(raw.get("text"), MAX_TEXT)
    if not text or _masked(text):
        return None
    known = src.known_texts()
    out: dict = {"key": _key(part, text), "part": part, "text": text}
    if part == "pitfalls":
        say, why = _str(raw.get("say"), MAX_TEXT), _str(raw.get("why"), MAX_TEXT)
        if any(_masked(t) for t in (say, why)) or figures.added(f"{text} {say} {why}", *known):
            return None
        return {**out, "say": say, "why": why}
    sources = _sources(raw.get("sources"), src)
    if part == "questions":
        answer = _str(raw.get("answer"), 2000)
        if not sources or _masked(answer) or figures.added(answer, *known):
            answer = ""
        if figures.added(text, *known):
            return None
        return {**out, "answer": answer, "sources": sources if answer else []}
    if not sources or figures.added(text, *known):
        return None
    if part == "stack" and not _in_sources(text, src):
        return None
    if part == "links":
        url = _str(raw.get("url"), 500)
        if not re.match(r"^https?://", url) or not _in_sources(url.rstrip("/"), src):
            return None
        out["url"] = url
    return {**out, "sources": sources}


def _carried(item: dict, src: Sources) -> dict | None:
    """Un élément d'un tour précédent, repris tel quel si TOUTES ses citations se retrouvent encore
    et qu'aucun de ses nombres n'est sorti des sources (un message retiré : il tombe)."""
    part, text = item.get("part"), item.get("text")
    if part not in PARTS or not isinstance(text, str) or not text.strip():
        return None
    cites = [r for r in item.get("sources") or [] if isinstance(r, dict)]
    for r in cites:
        label = src.label_of(str(r.get("ref") or ""))
        source = src.texts.get(label or "")
        if source is None or not cv_sheet.quote_in(source, str(r.get("quote") or "")):
            return None
    if part not in ("questions", "pitfalls") and not cites:
        return None
    said = " ".join(str(item.get(k) or "") for k in ("text", "answer", "say", "why"))
    if figures.added(said, *src.known_texts()):
        return None
    return item


def _said_again(prev: dict, kept: list[dict]) -> bool:
    """Un élément précédent que le modèle a redit autrement : même rubrique, même passage cité."""
    cited = {
        (r.get("ref"), r.get("quote")) for r in prev.get("sources") or [] if isinstance(r, dict)
    }
    return bool(cited) and any(
        k["part"] == prev["part"]
        and cited & {(r.get("ref"), r.get("quote")) for r in k.get("sources") or []}
        for k in kept
    )


def ground(answer: object, src: Sources) -> Turn:
    """La réponse du modèle → la question suivante et la Fiche ancrée (sans doublon).

    Rien ne se perd d'un tour à l'autre : un élément précédent que le modèle n'a pas redit est
    repris si ses sources tiennent encore, sauf s'il le retire (« retire ») ou si la personne l'a
    retiré (`seen`). Un élément retiré par la personne ne revient pas, même reformulé."""
    answer = answer if isinstance(answer, dict) else {}
    reply = _str(answer.get("reply"), MAX_REPLY)
    if reply and (
        _masked(reply)
        or cv_sheet.CONTACT_RX.search(reply)
        or figures.added(reply, *src.known_texts())
    ):
        reply = FALLBACK_REPLY
    removed = src.removed_items()
    gone = {(str(r.get("part")), cv_sheet.fold(str(r.get("text") or "")).strip()) for r in removed}
    gone_keys = {str(r.get("key")) for r in removed} | src.seen
    raw_retire = answer.get("retire")
    retired = (
        {str(k) for k in raw_retire if isinstance(k, str)}
        if isinstance(raw_retire, list)
        else set()
    )
    raw_items = answer.get("fiche")
    kept: list[dict] = []
    rejected = 0
    for raw in (raw_items if isinstance(raw_items, list) else [])[: MAX_ITEMS * 2]:
        item = ground_item(raw, src)
        if item is None:
            rejected += 1
            continue
        if item["key"] in gone_keys or (item["part"], cv_sheet.fold(item["text"]).strip()) in gone:
            continue
        if any(k["key"] == item["key"] for k in kept):
            continue
        kept.append(item)
        if len(kept) == MAX_ITEMS:
            break
    fresh = list(kept)  # ce que le modèle a dit à ce tour : seul lui « redit » un élément précédent
    for prev in src.previous_items():
        if len(kept) >= MAX_ITEMS:
            break
        key = str(prev.get("key") or "")
        if not key or key in gone_keys or key in retired or any(k["key"] == key for k in kept):
            continue
        carried = _carried(prev, src)
        if carried is None or _said_again(carried, fresh):
            continue
        kept.append(carried)
    return Turn(reply, kept, rejected, removed)


def turn(llm_client, src: Sources) -> Turn:
    """Un tour de Discussion : un appel, la réponse ancrée."""
    comp = llm_client.complete_structured(system_prompt(), user_prompt(src), MAX_OUTPUT_TOKENS)
    answer = (
        comp.structured if isinstance(comp.structured, dict) else cv_sheet.parse_answer(comp.text)
    )
    return ground(answer, src)
