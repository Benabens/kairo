"""« Mon CV » — le modèle propose la Fiche d'une ligne du CV (job `cv_sheet`, migration 165).

L'app (Vercel) n'appelle aucun modèle : la page « Mon CV » marque des lignes « à proposer »
(RPC `cv_sheet_request`) et ce module, appelé par `llm_worker.py`, écrit pour chacune une
proposition dans `cv_line.proposal` — le Mac du propriétaire sur son abonnement, le worker
Railway pour tout autre compte, quota et plafonds vérifiés avant chaque appel.

Le modèle ne lit que les LIGNES du CV que la personne a validées (jamais le PDF, jamais
l'en-tête : il n'est pas enregistré) et ce qu'elle a écrit pour la ligne, sa ligne parente et
ses puces. Ce qu'il rend passe par `ground` avant d'être écrit :
  · une citation qui n'est pas dans sa source est retirée (`quote_in`, même règle que l'écran) ;
  · un texte qui cite un nombre absent des sources est jeté (`apply/figures.added`) ;
  · un lien qu'aucune source ne donne est jeté ;
  · le diagramme n'est gardé que s'il est du Mermaid, sans lien sortant ni balise.
Ce qui reste sans source est montré « à confirmer » par l'écran (app/src/lib/cv/sheet.ts).
Jamais une ligne du CV dans un journal.
"""

from __future__ import annotations

import json
import re
import unicodedata

from apply import figures

KIND = "cv_sheet"
MAX_OUTPUT_TOKENS = 3500
# Un appel : une fiche (claude -p peut mettre une à deux minutes).
CALL_TIMEOUT_S = 180.0
# La dernière clé attendue : sa présence dit que la réponse est allée au bout.
LAST_KEY = "dont_claim"
# Le CV lu par le modèle, borné : un CV de deux pages tient en 8 000 caractères.
MAX_CV_CHARS = 24000
MAX_FAR_LINE_CHARS = 400

STORY_PARTS = ("situation", "goal", "action", "result")
KIND_LABEL = {
    "education": "formation",
    "experience": "expérience",
    "project": "projet",
    "skills": "compétences",
    "activity": "activité",
}
LIMITS = {
    "story": 2000,
    "value": 40,
    "short": 200,
    "defend": 1000,
    "question": 400,
    "answer": 3000,
    "why": 400,
    "title": 120,
    "mermaid": 6000,
    "quote": 300,
    "figures": 10,
    "questions": 8,
    "advice": 6,
}
MERMAID_TYPES = (
    "flowchart",
    "graph",
    "sequenceDiagram",
    "timeline",
    "stateDiagram",
    "stateDiagram-v2",
    "classDiagram",
    "journey",
    "mindmap",
)

SCHEMA_EXAMPLE = {
    "story": {
        part: {"text": "…", "sources": [{"ref": "L2", "quote": "passage copié mot pour mot"}]}
        for part in STORY_PARTS
    },
    "figures": [
        {"value": "…", "what": "…", "defend": "…", "sources": [{"ref": "L2", "quote": "…"}]}
    ],
    "diagram": {
        "title": "…",
        "mermaid": "flowchart LR\n  A[…] --> B[…]",
        "sources": [{"ref": "L2", "quote": "…"}],
    },
    "questions": [
        {
            "kind": "technical | behavioral",
            "question": "…",
            "answer": "…",
            "sources": [{"ref": "N2", "quote": "…"}],
        }
    ],
    "pitfalls": [{"avoid": "…", "say": "…", "why": "…"}],
    "dont_claim": [{"text": "…", "why": "…"}],
}


def system_prompt() -> str:
    return "\n".join(
        [
            "Tu prépares une personne à défendre UNE ligne de son CV en entretien d'embauche. Tu écris en français, à la première personne pour l'histoire et les réponses (c'est elle qui parlera), de façon concrète et sobre, sans superlatifs.",
            "",
            "Sources : les lignes de son CV (L1, L2…), ce qu'elle a écrit elle-même (N…) et, s'il est donné, son profil candidat (P). Rien d'autre.",
            "",
            "Règles, sans exception :",
            "1. N'invente aucun fait. Tout fait sur la personne (ce qu'elle a fait, avec qui, quand, combien, avec quel outil, pour quel résultat) vient des sources. Pour chaque texte qui avance un fait, remplis « sources » : la référence (L…, N… ou P) et un passage de 3 à 12 mots COPIÉ MOT POUR MOT de cette source.",
            "2. Aucun nombre absent des sources : ni pourcentage, ni durée, ni effectif, ni date, ni montant. S'il manque un chiffre, écris la phrase sans chiffre.",
            "3. Ce que les sources ne disent pas, ne le comble pas : laisse le texte vide (\"\") plutôt que de supposer. Une question probable peut porter sur ce qui manque ; sa réponse reste alors vide.",
            "4. Aucune adresse web, aucun nom de personne ou d'entreprise qui ne soit pas dans les sources.",
            "5. Histoire en quatre parties : situation (le contexte), goal (ce qu'il fallait obtenir), action (ce que la personne a fait, elle), result (ce que ça a donné). Deux ou trois phrases chacune au plus.",
            "6. Chiffres (figures) : chaque nombre de la ligne, ce qu'il mesure, et comment le défendre si on le creuse (comment il a été compté, à quoi le comparer). « value » est le nombre tel qu'il est écrit dans la source.",
            "7. Diagramme : seulement si la ligne décrit un système, un projet technique ou un déroulé en étapes ; en Mermaid (« flowchart LR », « flowchart TD », « sequenceDiagram » ou « timeline »), de 3 à 10 éléments aux libellés courts, uniquement ce que disent les sources, sans « click », sans lien, sans style. Sinon null.",
            "8. Questions probables : 3 à 6, celles qu'un recruteur poserait sur CETTE ligne, techniques (« technical ») et comportementales (« behavioral »), avec une réponse préparée courte, à la première personne, sourcée.",
            "9. Pièges (pitfalls) : 0 à 4 formulations à éviter et celle à dire à la place (vocabulaire exact du métier, exagération, terme flou), avec la raison.",
            "10. À ne pas affirmer (dont_claim) : 0 à 4 choses que la personne pourrait être tentée de dire mais que ses sources ne permettent pas (rôle grossi, résultat non mesuré, outil non cité), avec la raison.",
            "",
            "Réponds UNIQUEMENT avec UN objet JSON de cette forme, toutes les clés présentes, sans texte autour ni bloc markdown :",
            json.dumps(SCHEMA_EXAMPLE, ensure_ascii=False, separators=(",", ":")),
        ]
    )  # fmt: skip


def person_text(sheet: dict | None) -> str:
    """Ce que la personne a écrit pour une ligne, tel que le modèle le lit (miroir de
    `personText`, app/src/lib/cv/sheet.ts) : notes, histoire, chiffres."""
    sheet = sheet if isinstance(sheet, dict) else {}
    story = sheet.get("story") if isinstance(sheet.get("story"), dict) else {}
    parts = [str(sheet.get("notes") or "")]
    parts += [str(story.get(p) or "") for p in STORY_PARTS]
    for f in sheet.get("figures") if isinstance(sheet.get("figures"), list) else []:
        if isinstance(f, dict):
            parts.append(
                " — ".join(
                    s
                    for s in (str(f.get(k) or "") for k in ("value", "what", "defend"))
                    if s.strip()
                )
            )
    return "\n".join(p.strip() for p in parts if p.strip())


def fold(text: str) -> str:
    """Miroir de `foldText` (app) : casse, accents, apostrophes, tirets, espaces."""
    text = unicodedata.normalize("NFD", text or "")
    text = "".join(c for c in text if not unicodedata.combining(c)).lower()
    text = re.sub(r"[’‘`´]", "'", text)
    text = re.sub(r"[“”«»]", '"', text)
    text = re.sub(r"[‐‑‒–—]", "-", text)
    return re.sub(r"\s+", " ", text).strip()


def quote_in(source: str, quote: str) -> bool:
    """La citation est-elle dans la source ? Morceaux séparés par « … » : dans l'ordre."""
    hay = fold(source)
    parts = [p for p in re.split(r"\s*(?:…|\.\.\.)\s*", fold(quote)) if p]
    if not parts or len(re.sub(r"[^a-z0-9]", "", "".join(parts))) < 3:
        return False
    start = 0
    for part in parts:
        at = hay.find(part, start)
        if at < 0:
            return False
        start = at + len(part)
    return True


# Le profil candidat (Réglages, ou apply/profile.yaml du propriétaire) : seulement les faits
# de parcours, jamais l'identité, les liens, la disponibilité ni une réponse sensible.
PROFILE_SECTIONS = ("education", "employment", "skills", "spoken_languages")
MAX_PROFILE_CHARS = 3000
# Les notes et mentions sont hors de portée d'un modèle (règle de remplissage, CLAUDE.md).
_GRADE_KEY = re.compile(r"gpa|grade|note|mention|transcript|ranking|classement|rank", re.I)
# Coordonnées écrites dans une ligne (pied de page, rubrique « Références ») : jamais au modèle.
_CONTACT = re.compile(
    r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+"
    r"|\+\d{1,3}(?:[ .-]?\(?\d{1,4}\)?){2,6}"
    r"|\b0\d(?:[ .-]?\d{2}){4}\b"
)
CONTACT_MASK = "[coordonnée retirée]"
# Lus aussi par le Jury (`cv_jury.py`) : mêmes règles de coordonnées et de liens.
CONTACT_RX = _CONTACT


def scrub(text: str) -> str:
    """Le texte sans adresse e-mail ni numéro de téléphone."""
    return _CONTACT.sub(CONTACT_MASK, text or "")


def profile_text(profile: dict | None) -> str:
    """Les faits de parcours du profil, une ligne « chemin : valeur » par fait, bornés."""
    out: list[str] = []

    def walk(node: object, path: str) -> None:
        if isinstance(node, dict):
            for key, value in node.items():
                if not _GRADE_KEY.search(str(key)):
                    walk(value, f"{path}.{key}" if path else str(key))
        elif isinstance(node, list | tuple):
            for i, value in enumerate(node):
                walk(value, f"{path}[{i}]")
        elif node is not None and not isinstance(node, bool) and str(node).strip():
            out.append(f"{path} : {scrub(_one_line(str(node)))}")

    for section in PROFILE_SECTIONS:
        walk((profile or {}).get(section), section)
    return "\n".join(out)[:MAX_PROFILE_CHARS]


def _one_line(text: str) -> str:
    return re.sub(r"\s*\n\s*", " · ", str(text or "")).strip()


def user_prompt(
    lines: list[dict], target_id: str, profile: str = ""
) -> tuple[str, dict[str, tuple[str, str]]]:
    """Le CV étiqueté (L1…), les notes de la ligne, de sa parente et de ses puces (N…), le
    profil candidat (P), et la ligne à préparer. Rend aussi les étiquettes : étiquette →
    (référence, texte de la source)."""
    live = sorted(
        (r for r in lines if not r.get("retired_at")), key=lambda r: r.get("position") or 0
    )
    index = {r["id"]: i + 1 for i, r in enumerate(live)}
    target = next(r for r in live if r["id"] == target_id)
    near = {target_id, target.get("parent_id")} | {
        r["id"] for r in live if r.get("parent_id") == target_id
    }
    labels: dict[str, tuple[str, str]] = {}
    out = ["Le CV, une ligne par entrée (l'en-tête et les coordonnées n'en font pas partie) :"]
    used = 0
    for r in live:
        n = index[r["id"]]
        text = scrub(_one_line(r["text"]))
        if r["id"] not in near:
            text = text[:MAX_FAR_LINE_CHARS]
            if used + len(text) > MAX_CV_CHARS:
                continue
        used += len(text)
        parent = r.get("parent_id")
        tag = (
            f"puce de L{index[parent]}"
            if r["kind"] == "bullet" and parent in index
            else ("puce" if r["kind"] == "bullet" else KIND_LABEL.get(r["kind"], r["kind"]))
        )
        out.append(f"L{n} [{tag}] {text}")
        labels[f"L{n}"] = (r["id"], scrub(str(r["text"])))
    notes = []
    for r in live:
        if r["id"] in near:
            written = scrub(person_text(r.get("sheet")))
            if written:
                n = index[r["id"]]
                notes.append(f"N{n} (ce que la personne a écrit pour L{n}) : {written}")
                labels[f"N{n}"] = (f"notes:{r['id']}", written)
    if notes:
        out += ["", *notes]
    if profile.strip():
        out += ["", "P (le profil candidat que la personne a rempli dans Kairo) :", profile]
        labels["P"] = ("profile", profile)
    out += ["", f"La ligne à préparer : L{index[target_id]}."]
    return "\n".join(out), labels


def parse_answer(text: str) -> dict:
    """Texte de la réponse (bloc ```json toléré) → l'objet JSON ; autre chose : ValueError.
    Fermetures oubliées en fin de réponse : remises seulement si la dernière clé est là."""
    text = re.sub(r"^```(?:json)?\s*|\s*```$", "", (text or "").strip(), flags=re.IGNORECASE)
    start, end = text.find("{"), text.rfind("}")
    if start < 0 or end <= start:
        raise ValueError("réponse sans objet JSON")
    body = text[start : end + 1]
    try:
        data = json.loads(body)
    except ValueError as exc:
        missing = _unclosed(body) if end == len(text) - 1 else ""
        if not missing:
            raise ValueError("réponse JSON illisible") from exc
        try:
            data = json.loads(body + missing)
        except ValueError:
            raise ValueError("réponse JSON illisible") from exc
        if not isinstance(data, dict) or LAST_KEY not in data:
            raise ValueError("réponse coupée avant la fin") from exc
    if not isinstance(data, dict):
        raise ValueError("réponse sans objet JSON")
    return data


def _unclosed(body: str) -> str:
    opened: list[str] = []
    in_string = escaped = False
    for ch in body:
        if in_string:
            if escaped:
                escaped = False
            elif ch == "\\":
                escaped = True
            elif ch == '"':
                in_string = False
        elif ch == '"':
            in_string = True
        elif ch in "{[":
            opened.append("}" if ch == "{" else "]")
        elif ch in "}]" and opened:
            opened.pop()
    return "" if in_string else "".join(reversed(opened))


_URL = re.compile(
    r"(?:https?://|www\.)\S+|\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|io|dev|app|org|net|ch|fr|ai|co|me|eu|tech)(?:/\S*)?",
    re.I,
)


URL_RX = _URL


def _str(value: object, limit: int) -> str:
    return str(value)[:limit].strip() if isinstance(value, str) else ""


def _list(value: object, limit: int) -> list[dict]:
    return [v for v in value if isinstance(v, dict)][:limit] if isinstance(value, list) else []


def clean_mermaid(text: str) -> str | None:
    """Du Mermaid d'un type connu, sans lien sortant (« click », « href »), sans directive
    d'initialisation ni balise HTML ; sinon None."""
    kept = []
    for raw in (text or "").replace("\r\n", "\n").split("\n"):
        stripped = raw.strip()
        if (
            not stripped
            or stripped.startswith(("click ", "%%"))
            or re.search(r"href|javascript:", stripped, re.I)
        ):
            continue
        kept.append(re.sub(r"<[^>]*>", "", raw.rstrip()))
    if not kept or kept[0].strip().split(" ")[0] not in MERMAID_TYPES:
        return None
    body = "\n".join(kept)[: LIMITS["mermaid"]]
    return body if len(kept) >= 2 else None


def ground(
    answer: dict, lines: list[dict], target_id: str, labels: dict[str, tuple[str, str]]
) -> tuple[dict, int]:
    """La réponse du modèle → la proposition écrite en base (forme de `Proposal`, app), et le
    nombre d'éléments jetés. Références L…/N… → identifiants ; citations vérifiées ; texte au
    nombre ou au lien sans source jeté."""
    by_id = {r["id"]: r for r in lines}
    target = by_id[target_id]
    parent = by_id.get(target.get("parent_id") or "")
    context = [str(target["text"]), person_text(target.get("sheet"))]
    if parent:
        context += [str(parent["text"]), person_text(parent.get("sheet"))]
    context += [
        str(r["text"]) for r in lines if r.get("parent_id") == target_id and not r.get("retired_at")
    ]
    rejected = 0

    def sources(raw: object) -> list[dict]:
        out = []
        for s in _list(raw, 8):
            label = _str(s.get("ref"), 12).upper()
            quote = _str(s.get("quote"), LIMITS["quote"])
            if label in labels and quote_in(labels[label][1], quote):
                out.append({"ref": labels[label][0], "quote": quote})
        return out

    def texts_of(refs: list[dict]) -> list[str]:
        # Le profil n'est relu que par le worker : l'écran n'en connaît que la citation, les
        # deux n'admettent donc que les nombres écrits dans la citation (app : sheet.ts).
        found = {v[0]: v[1] for v in labels.values()}
        return [
            r["quote"] if r["ref"] == "profile" else found[r["ref"]]
            for r in refs
            if r["ref"] in found
        ]

    def backed(text: str, refs: list[dict]) -> bool:
        known = [*context, *texts_of(refs)]
        if figures.added(text, *known):
            return False
        folded = fold(" ".join(known))
        return all(fold(u).rstrip(".,;:") in folded for u in _URL.findall(text))

    story: dict = {}
    raw_story = answer.get("story") if isinstance(answer.get("story"), dict) else {}
    for part in STORY_PARTS:
        item = raw_story.get(part)
        text = _str(item.get("text"), LIMITS["story"]) if isinstance(item, dict) else ""
        if not text:
            continue
        refs = sources(item.get("sources"))
        if backed(text, refs):
            story[part] = {"text": text, "sources": refs}
        else:
            rejected += 1

    figs = []
    for f in _list(answer.get("figures"), LIMITS["figures"]):
        value = _str(f.get("value"), LIMITS["value"])
        what, defend = _str(f.get("what"), LIMITS["short"]), _str(f.get("defend"), LIMITS["defend"])
        refs = sources(f.get("sources"))
        if value and backed(f"{value} {what} {defend}", refs):
            figs.append({"value": value, "what": what, "defend": defend, "sources": refs})
        else:
            rejected += 1

    diagram = None
    raw_d = answer.get("diagram")
    if isinstance(raw_d, dict):
        mermaid = clean_mermaid(_str(raw_d.get("mermaid"), LIMITS["mermaid"] * 2))
        title = _str(raw_d.get("title"), LIMITS["title"])
        refs = sources(raw_d.get("sources"))
        if mermaid and backed(f"{title}\n{mermaid}", refs):
            diagram = {"title": title, "mermaid": mermaid, "sources": refs}
        else:
            rejected += 1

    questions = []
    for q in _list(answer.get("questions"), LIMITS["questions"]):
        question = _str(q.get("question"), LIMITS["question"])
        if not question or not backed(question, []):
            rejected += 1
            continue
        answer_text = _str(q.get("answer"), LIMITS["answer"])
        refs = sources(q.get("sources"))
        if answer_text and not backed(answer_text, refs):
            rejected += 1
            answer_text, refs = "", []
        kind = q.get("kind") if q.get("kind") in ("technical", "behavioral") else "technical"
        questions.append(
            {
                "kind": kind,
                "question": question,
                "answer": answer_text,
                "sources": refs if answer_text else [],
            }
        )

    pitfalls = []
    for p in _list(answer.get("pitfalls"), LIMITS["advice"]):
        item = {
            "avoid": _str(p.get("avoid"), LIMITS["short"]),
            "say": _str(p.get("say"), LIMITS["short"]),
            "why": _str(p.get("why"), LIMITS["why"]),
        }
        if item["avoid"] and backed(" ".join(item.values()), []):
            pitfalls.append(item)
        else:
            rejected += 1

    dont = []
    for d in _list(answer.get("dont_claim"), LIMITS["advice"]):
        item = {
            "text": _str(d.get("text"), LIMITS["short"] * 2),
            "why": _str(d.get("why"), LIMITS["why"]),
        }
        if item["text"] and backed(" ".join(item.values()), []):
            dont.append(item)
        else:
            rejected += 1

    proposal = {
        "story": story,
        "figures": figs,
        "diagram": diagram,
        "questions": questions,
        "pitfalls": pitfalls,
        "dontClaim": dont,
    }
    return proposal, rejected


def propose(llm_client, lines: list[dict], target_id: str, profile: str = "") -> tuple[dict, int]:
    """UN appel : la fiche proposée pour une ligne, déjà ancrée. Une exception remonte."""
    prompt, labels = user_prompt(lines, target_id, profile)
    comp = llm_client.complete_structured(system_prompt(), prompt, max_out=MAX_OUTPUT_TOKENS)
    answer = comp.structured if isinstance(comp.structured, dict) else parse_answer(comp.text)
    return ground(answer, lines, target_id, labels)
