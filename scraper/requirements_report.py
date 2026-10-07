"""Agrégat des exigences — QUOI CODER ENSUITE, QUOI METTRE SUR LE CV.

    uv run python requirements_report.py                 # → docs/requirements-report.md
    uv run python requirements_report.py --out chemin.md

Lit les annonces déjà analysées par `requirements.py` (colonnes `requirements`,
`fit_verdict`, `fit_gaps`, `skill_gaps`) et classe les exigences par
fréquence : combien d'offres demandent chaque compétence, lesquelles les
projets actuels couvrent déjà (`me.yaml`), lesquelles manquent — chacune avec
le nombre d'offres concernées et une citation d'exemple. Aucun appel LLM,
aucune écriture en base : un rapport Markdown, régénérable à volonté.
"""

from __future__ import annotations

import argparse
import re
from collections import Counter
from datetime import date
from pathlib import Path

from dotenv import load_dotenv

import db
import fit
import personal

ROOT = Path(__file__).resolve().parent
DEFAULT_OUT = ROOT.parent / "docs" / "requirements-report.md"
_PAGE = 200
_SELECT = (
    "id,title,company,kind,space,deadline,score,url,requirements_checked_at,"
    "fit_verdict,fit_gaps,skill_gaps"
)
_STATUS_LABEL = {
    fit.ACQUIS: "acquis ✓",
    fit.PARTIEL: "partiel ~",
    fit.MANQUANT: "manquant ✗",
    fit.EN_COURS: "en cours 📘",
    fit.AU_PROGRAMME: "au programme 📅",
}
_CAT_LABEL = {
    "langage": "langage",
    "domaine": "domaine",
    "outil": "outil",
    "langue": "langue parlée",
    "document": "document",
}


def fetch_analysed(client) -> list[dict]:
    rows: list[dict] = []
    while True:
        page = (
            client.table(personal.VIEW)
            .select(_SELECT)
            .not_.is_("requirements_checked_at", "null")
            .order("deadline", desc=False, nullsfirst=False)
            .order("id")
            .range(len(rows), len(rows) + _PAGE - 1)
            .execute()
            .data
        )
        rows.extend(page)
        if len(page) < _PAGE:
            return rows


def _canon(name: str, prof: fit.Profile) -> str:
    """Clé de regroupement : minuscules, alias de me.yaml, pluriels/ponctuation neutralisés."""
    n = prof.alias(fit._norm(name))
    n = re.sub(r"\s*\(.*?\)\s*", " ", n).strip()
    n = re.sub(r"\b(programming|language|skills?|experience|knowledge|proficiency)\b", "", n)
    n = re.sub(r"\s+", " ", n).strip(" .,;:-")
    return prof.alias(n) or fit._norm(name)


def _md(s: str | None) -> str:
    return " ".join(str(s or "").split()).replace("|", "\\|")


def _q(s: str | None, n: int = 110) -> str:
    s = " ".join(str(s or "").split())
    return s if len(s) <= n else s[: n - 1] + "…"


def build_report(rows: list[dict], me: dict, today: date) -> str:
    prof = fit.Profile(me)
    n = len(rows)
    blocking_rows = [r for r in rows if r.get("fit_verdict") == fit.HORS_CIBLE]
    risk_rows = [r for r in rows if r.get("fit_verdict") == fit.A_RISQUE]
    ok_rows = [r for r in rows if r.get("fit_verdict") == fit.OK]

    # --- compétences : une entrée par (clé canonique), offres distinctes -------
    groups: dict[str, dict] = {}
    for r in rows:
        seen: set[str] = set()
        for g in r.get("skill_gaps") or []:
            if g.get("categorie") == "document":
                continue
            key = _canon(g.get("exigence") or "", prof)
            if not key or key in seen:
                continue
            seen.add(key)
            grp = groups.setdefault(
                key,
                {
                    "label": g.get("exigence") or key,
                    "categorie": g.get("categorie") or "",
                    "offres": 0,
                    "dur": 0,
                    "statut": g.get("statut") or fit.MANQUANT,
                    "note": g.get("note") or "",
                    "example": None,
                },
            )
            grp["offres"] += 1
            grp["dur"] += bool(g.get("dur"))
            ex = grp["example"]
            if g.get("citation") and (ex is None or (r.get("score") or 0) > ex["score"]):
                grp["example"] = {
                    "score": r.get("score") or 0,
                    "citation": g["citation"],
                    "title": r.get("title"),
                    "company": r.get("company"),
                    "url": r.get("url"),
                }
    ranked = sorted(groups.values(), key=lambda x: (-x["offres"], -x["dur"], x["label"].lower()))

    # --- documents ---------------------------------------------------------------
    docs: dict[str, dict] = {}
    for r in rows:
        kinds_seen: set[str] = set()
        for g in r.get("skill_gaps") or []:
            if g.get("categorie") != "document":
                continue
            kind = fit.doc_kind(g.get("exigence") or "")
            if kind in kinds_seen:
                continue
            kinds_seen.add(kind)
            d = docs.setdefault(
                kind,
                {
                    "offres": 0,
                    "statut": g.get("statut"),
                    "note": g.get("note"),
                    "ex": g.get("exigence"),
                },
            )
            d["offres"] += 1

    # --- éligibilité --------------------------------------------------------------
    reasons: Counter[str] = Counter()
    risk_reasons: Counter[str] = Counter()
    for r in blocking_rows:
        for reason in fit.blocking_reasons(r.get("fit_gaps") or []):
            reasons[reason] += 1
    for r in blocking_rows + risk_rows:
        for reason in fit.risk_reasons(r.get("fit_gaps") or []):
            risk_reasons[reason] += 1

    # --- rendu -----------------------------------------------------------------
    out: list[str] = []
    out.append(
        f"# Ce qu'on te demande — exigences des stages à échéance proche ({today.isoformat()})\n"
    )
    out.append(
        f"Généré par `scraper/requirements_report.py` à partir de **{n} annonces** analysées par "
        "`requirements.py` (stages dont la deadline tombe dans les 60 jours, hors écartées). "
        "Chaque exigence dure a été **citée mot pour mot** dans l'annonce (sinon jetée) ; les statuts "
        "viennent de `scraper/me.yaml` (à confirmer par Ben — après modification : "
        "`uv run python requirements.py --refit` puis régénérer ce rapport). "
        "Ce rapport est **informatif** : il ne touche ni au score, ni au tri, ni aux écrans de l'app.\n"
    )
    by_status = Counter(g["statut"] for g in ranked)
    missing = [g for g in ranked if g["statut"] == fit.MANQUANT]
    partial = [g for g in ranked if g["statut"] == fit.PARTIEL]
    in_progress = [g for g in ranked if g["statut"] == fit.EN_COURS]
    upcoming = [g for g in ranked if g["statut"] == fit.AU_PROGRAMME]
    acquired = [g for g in ranked if g["statut"] == fit.ACQUIS]
    out.append("## En bref\n")
    out.append(
        f"- **{n} annonces** analysées · **{len(ok_rows)} ok · {len(risk_rows)} à risque · "
        f"{len(blocking_rows)} hors cible** (administratif / calendaire, "
        "non négociable ; à risque = négociable, il postule quand même)."
    )
    out.append(
        f"- **{len(ranked)} exigences distinctes** : {by_status.get(fit.ACQUIS, 0)} acquises (cursus ou techno), "
        f"{by_status.get(fit.EN_COURS, 0)} en cours ce semestre, {by_status.get(fit.AU_PROGRAMME, 0)} au programme BA5/BA6, "
        f"{by_status.get(fit.PARTIEL, 0)} partielles, **{by_status.get(fit.MANQUANT, 0)} manquantes** (technos à coder)."
    )
    if missing:
        top = ", ".join(f"**{g['label']}** ({g['offres']})" for g in missing[:6])
        out.append(f"- À aller chercher en priorité (offres concernées) : {top}.")
    if docs.get("transcript"):
        out.append(
            f"- ⚠ **Relevé de notes demandé par {docs['transcript']['offres']} annonces** — "
            "pas de relevé de notes EPFL disponible : trou à combler avant de candidater."
        )
    out.append("")

    def table(items: list[dict], title: str, intro: str, *, show_status: bool) -> None:
        if not items:
            return
        out.append(f"## {title}\n")
        out.append(intro + "\n")
        head = (
            "| # | Exigence | Offres | dont exigée | "
            + ("Toi | " if show_status else "")
            + "Exemple |"
        )
        sep = "|---|---|---:|---:|" + ("---|" if show_status else "") + "---|"
        out.append(head)
        out.append(sep)
        for i, g in enumerate(items, start=1):
            ex = g["example"]
            example = (
                f"« {_md(_q(ex['citation']))} » — {_md(ex['company'])}"
                + (f" ([annonce]({ex['url']}))" if ex.get("url") else "")
                if ex
                else "—"
            )
            statut = _STATUS_LABEL.get(g["statut"], g["statut"])
            if g.get("note") and g["statut"] != fit.ACQUIS:
                statut += f" <br><small>{_md(g['note'])}</small>"
            cat = _CAT_LABEL.get(g["categorie"], g["categorie"])
            row = f"| {i} | **{_md(g['label'])}** <small>{cat}</small> | {g['offres']} | {g['dur']} | "
            row += (f"{statut} | " if show_status else "") + f"{example} |"
            out.append(row)
        out.append("")

    table(
        ranked[:40],
        "Ce qu'on te demande le plus",
        "Toutes catégories, par nombre d'offres (« dont exigée » = formulée comme obligatoire, le reste est souhaité).",
        show_status=True,
    )
    table(
        missing,
        "À aller chercher (manquant) — quoi coder ensuite",
        "Technos demandées que ni le cursus ni tes projets ne couvrent : c'est à coder toi-même. En haut : ce qui ouvre le plus d'offres.",
        show_status=False,
    )
    table(
        partial,
        "À approfondir (partiel)",
        "Une partie d'une exigence composée est couverte : un projet ciblé en fait un « acquis ».",
        show_status=False,
    )
    table(
        in_progress,
        "En cours ce semestre (automne 2026)",
        "Domaines académiques dont le cours est en cours : à mentionner comme tels, pas à coder.",
        show_status=False,
    )
    table(
        upcoming,
        "Au programme (BA5/BA6)",
        "Domaines académiques au plan d'études SC : « je l'aurai », pas « je ne l'ai pas ».",
        show_status=False,
    )
    table(
        acquired,
        "Ce que le cursus et tes projets couvrent déjà (acquis) — à mettre en avant sur le CV",
        "Demandé par les annonces ET couvert (cours validé ou techno pratiquée) : ce sont les lignes à rendre visibles.",
        show_status=False,
    )

    if docs:
        out.append("## Documents demandés\n")
        out.append("| Document | Offres | Toi | Note |")
        out.append("|---|---:|---|---|")
        labels = {
            "cv": "CV / résumé",
            "transcript": "Relevé de notes / transcript",
            "cover_letter": "Lettre de motivation",
            "autre": "Autre",
        }
        for kind, d in sorted(docs.items(), key=lambda kv: -kv[1]["offres"]):
            out.append(
                f"| {labels.get(kind, kind)} | {d['offres']} | {_STATUS_LABEL.get(d['statut'], d['statut'])} | {_md(d['note'])} |"
            )
        out.append("")

    out.append(
        f"## Éligibilité — {len(ok_rows)} ok · {len(risk_rows)} à risque · {len(blocking_rows)} hors cible\n"
    )
    out.append(
        "Purement informatif (aucun écran, tri ni score ne s'en sert). **Hors cible** = non négociable : "
        "doctorat exigé, programme réservé aux inscrits d'une université d'un autre pays, dates objectivement "
        "impossibles. **À risque** = négociable, il postule quand même : « MSc or equivalent », qualifications "
        "« preferred », début un peu tôt, durée ou calendrier discutable, droit au travail / visa (jamais "
        "bloquant). Un temps plein pendant un semestre n'est pas un risque en soi.\n"
    )
    if reasons:
        out.append("| Raison hors cible | Annonces |")
        out.append("|---|---:|")
        for reason, c in reasons.most_common():
            out.append(f"| {_md(reason)} | {c} |")
        out.append("")
    if risk_reasons:
        out.append("| Raison à risque | Annonces |")
        out.append("|---|---:|")
        for reason, c in risk_reasons.most_common():
            out.append(f"| {_md(reason)} | {c} |")
        out.append("")
    out.append(f"### Hors cible ({len(blocking_rows)})\n")
    for r in blocking_rows:
        head = f"- **{_md(r.get('title'))}** — {_md(r.get('company'))} · deadline {r.get('deadline') or '—'} · score {r.get('score') if r.get('score') is not None else '—'}"
        if r.get("url"):
            head += f" · [annonce]({r['url']})"
        out.append(head)
        for g in r.get("fit_gaps") or []:
            if g.get("niveau") == fit.HORS_CIBLE or g.get("bloquant"):
                out.append(
                    f"  - ✗ {_md(g.get('exigence'))} — « {_md(_q(g.get('citation'), 140))} »"
                )
            elif g.get("niveau") == fit.A_RISQUE or g.get("preavis"):
                out.append(
                    f"  - ⚠ à risque · {_md(g.get('exigence'))} — « {_md(_q(g.get('citation'), 140))} »"
                )
    out.append("")
    out.append(f"### À risque ({len(risk_rows)}) — il postule quand même\n")
    for r in risk_rows:
        head = f"- **{_md(r.get('title'))}** — {_md(r.get('company'))} · deadline {r.get('deadline') or '—'} · score {r.get('score') if r.get('score') is not None else '—'}"
        if r.get("url"):
            head += f" · [annonce]({r['url']})"
        out.append(head)
        for g in r.get("fit_gaps") or []:
            if g.get("niveau") == fit.A_RISQUE or g.get("preavis"):
                out.append(
                    f"  - ⚠ {_md(g.get('exigence'))} — « {_md(_q(g.get('citation'), 140))} »"
                )
    out.append("")

    out.append("## Méthode et garanties\n")
    out.append(
        "- Extraction : `scraper/requirements.py`, CLI Claude Code locale (abonnement, aucun appel facturé), "
        "une annonce par appel, schéma fixe (niveau, inscription, durée, fenêtre de début, engagement, "
        "langages, domaines, outils, documents, langues). Chaque exigence dure sans citation retrouvée "
        "mot pour mot dans l'annonce est jetée ; un champ absent reste null.\n"
        "- Verdict et statuts : `scraper/fit.py`, déterministe, testé, contre `scraper/me.yaml`. "
        "Éligibilité et compétences sont deux sorties séparées ; aucune n'écrit dans `score`.\n"
        "- Régénérer : `cd scraper && uv run python requirements_report.py` ; élargir le périmètre : "
        "`uv run python requirements.py --days 90 --kind all`."
    )
    return "\n".join(out) + "\n"


def main() -> None:
    load_dotenv(ROOT / ".env")
    ap = argparse.ArgumentParser(description="Agrégat des exigences → Markdown.")
    ap.add_argument("--out", type=Path, default=DEFAULT_OUT)
    args = ap.parse_args()
    client = db.get_client()
    rows = fetch_analysed(client)
    if not rows:
        raise SystemExit("Aucune annonce analysée — lance d'abord requirements.py.")
    md = build_report(rows, fit.load_me(), date.today())
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(md, encoding="utf-8")
    counts = Counter(r.get("fit_verdict") for r in rows)
    print(
        f"Rapport écrit : {args.out} — {len(rows)} annonce(s) analysée(s) : "
        f"{counts.get(fit.OK, 0)} ok · {counts.get(fit.A_RISQUE, 0)} à risque · "
        f"{counts.get(fit.HORS_CIBLE, 0)} hors cible."
    )


if __name__ == "__main__":
    main()
