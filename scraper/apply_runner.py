"""« Candidater » — exécuteur LOCAL (Playwright, fenêtre visible, profil navigateur dédié).

    uv run python apply_runner.py                  # DRY-RUN (défaut) : remplit, capture, 0 envoi
    uv run python apply_runner.py --application <uuid>   # un dossier précis
    uv run python apply_runner.py --keep-open 120  # dry-run : fenêtre ouverte N s après remplissage
    uv run python apply_runner.py --send --max 5   # ENVOI RÉEL (jamais par défaut) : capture avant,
                                                   # hash vérifié, plafond quotidien

Ne prend que `apply_status = approved`. Profil navigateur : ~/.kairo/browser-profile
(jamais le Chrome principal). CAPTCHA, champ introuvable, erreur de validation, écart
entre ce qui est saisi et le dossier validé (hash) → `needs_human` + notification macOS,
fenêtre laissée ouverte, rien n'est envoyé. Après un envoi réel : capture de la
confirmation, `submitted`, carte Pipeline → « Candidaté » avec la date.
"""

from __future__ import annotations

import argparse
import contextlib
import json
import re
import subprocess
import time
import uuid
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

from dotenv import load_dotenv

import db
from apply import profile as prof
from apply.planner import dossier_hash

ROOT = Path(__file__).resolve().parent
CAPTURES = ROOT.parent / "apply" / "captures"
BROWSER_PROFILE = Path.home() / ".kairo" / "browser-profile"
DEFAULT_MAX_PER_DAY = 5
_SELECT = "id,opportunity_id,status,apply_status,dossier,dossier_hash,captures,submitted_at"


def notify(title: str, text: str) -> None:
    # La notification est un confort : un échec (osascript absent…) ne bloque rien.
    with contextlib.suppress(Exception):
        subprocess.run(
            ["osascript", "-e", f'display notification "{text}" with title "{title}"'],
            check=False,
            capture_output=True,
            timeout=5,
        )


def log(msg: str) -> None:
    print(f"[{datetime.now():%H:%M:%S}] {msg}", flush=True)


# --------------------------------------------------------------------------- #
# Valeurs sensibles : lues dans le profil local au moment de l'envoi seulement
# --------------------------------------------------------------------------- #
def sensitive_value(field: dict, profile: dict) -> str | None:
    label = field["label"].lower()
    eeo = profile.get("eeo") or {}
    if re.search(r"gender|sexe", label):
        return eeo.get("gender")
    if re.search(r"hispanic|latino", label):
        return eeo.get("hispanic")
    if re.search(r"race|ethnic", label):
        return eeo.get("race")
    if re.search(r"veteran", label):
        return eeo.get("veteran")
    if re.search(r"disabilit", label):
        return eeo.get("disability")
    # Droit au travail : uniquement si le profil le dit pour ce pays (dict authorized /
    # sponsorship_required), jamais deviné — sinon vide (À CONFIRMER PAR BEN).
    wa = profile.get("work_authorization") or {}
    country = None
    if re.search(r"\b(u\.?s\.?a?|united states|america)\b", label):
        country = "US"
    elif re.search(r"\b(uk|united kingdom|britain)\b", label):
        country = "GB"
    elif re.search(r"\b(switzerland|swiss|suisse)\b", label):
        country = "CH"
    elif re.search(r"\b(eu|european union|europe)\b", label):
        country = "EU"
    entry = wa.get(country) if country else None
    if not isinstance(entry, dict):
        return None
    if re.search(r"sponsor", label):
        val = entry.get("sponsorship_required")
    elif re.search(r"authori[sz]ed|legally|eligible|right to work|permit", label):
        val = entry.get("authorized")
    else:
        return None
    if val is None:
        return None
    return "Yes" if str(val).strip().lower() in ("yes", "oui", "true") else "No"


# --------------------------------------------------------------------------- #
# Remplissage
# --------------------------------------------------------------------------- #
# Ids/names vus sur les job boards Greenhouse personnalisés, par rôle sémantique
# (dossier.fields[].role, posé par le planificateur). Le formulaire standard
# utilise les noms de l'API (first_name, question_<id>…), essayés en premier.
ROLE_ALIASES: dict[str, tuple[str, ...]] = {
    "first_name": ("first_name",),
    "last_name": ("last_name",),
    "preferred_name": ("preferred_name",),
    "email": ("email",),
    "university_email": ("university_email", "school_email"),
    "phone": ("phone-number", "phone_number", "phone"),
    "linkedin": ("linkedin_profile", "linkedin", "linkedin_url"),
    "github": ("github", "github_profile", "github_url"),
    "website": ("website", "portfolio", "personal_website"),
    "employer": ("current_position", "current_employer", "employer"),
    "resume": ("resume", "resume_file"),
    "cover_letter": ("cover_letter",),
    "comments": ("comments", "additional_information", "extra"),
    "education_level": ("education_level", "degree", "degree_level"),
    "student": ("student",),
    "interviewed": ("interviewed", "interviewed_before"),
    "recruiting_timelines": ("recruiting_timelines",),
    "visitor_visa": ("visitor_visa",),
    "hear_about": ("source", "how_did_you_hear"),
    "school": ("college", "school", "university"),
    "major": ("major", "field_of_study"),
    "grad_year": ("ft_employment_start_year", "graduation_year", "grad_year", "degree_end_year"),
    "degree_start": ("degree_start_year", "undergrad_start_year", "start_year"),
    "high_school_year": ("high_school_grad_year",),
    "pronouns": ("pronouns",),
}


class FormFiller:
    def __init__(self, page, *, log=log) -> None:
        self.page = page
        self.log = log
        self.filled: dict[str, object] = {}
        self.missing: list[str] = []
        self.problems: list[str] = []

    def _candidates(self, field: dict) -> list[str]:
        base = field["field_name"].rstrip("[]")
        role = field.get("role") or ""
        sels = [
            f"#{base}",
            f"[name='job_application[{base}]']",
            f"[name='{base}']",
            f"[id^='{base}']",
        ]
        # Formulaires PERSONNALISÉS (ex. Jane Street) : ids propres au site, par rôle.
        for alias in ROLE_ALIASES.get(role, ()):
            sels += [f"#{alias}", f"[name='{alias}']"]
        return sels

    def _locate(self, field: dict):
        """Élément du formulaire : d'abord un élément VISIBLE, sinon un <input hidden> de liste
        déroulante « maison » (.dropdown-selection), sinon le libellé."""
        hidden_fallback = None
        for sel in self._candidates(field):
            loc = self.page.locator(sel)
            try:
                n = loc.count()
            except Exception:  # noqa: BLE001
                continue
            for i in range(min(n, 4)):
                el = loc.nth(i)
                try:
                    itype = (el.get_attribute("type") or "").lower()
                    if itype != "hidden":
                        return el
                    if hidden_fallback is None and "dropdown-selection" in (
                        el.get_attribute("class") or ""
                    ):
                        hidden_fallback = el
                except Exception:  # noqa: BLE001
                    continue
        if hidden_fallback is not None:
            return hidden_fallback
        try:
            loc = self.page.get_by_label(field["label"], exact=False).first
            if loc.count():
                return loc
        except Exception:  # noqa: BLE001
            pass
        return None

    def _select_native(self, loc, values: list) -> None:
        """<select> natif. Masqué par « chosen » (#<id>_chosen) : on ouvre le widget et on
        clique l'option, pour que l'UI ET le select reflètent le choix ; sinon select_option."""
        sel_id = loc.get_attribute("id") or ""
        chosen = self.page.locator(f"#{sel_id}_chosen") if sel_id else None
        if chosen is not None and chosen.count():
            chosen.locator("a.chosen-single, .chosen-choices").first.click()
            self.page.wait_for_timeout(250)
            search = chosen.locator(".chosen-search-input").first
            if search.count():
                search.fill(str(values[0]))
                self.page.wait_for_timeout(250)
            option = chosen.locator("li.active-result", has_text=str(values[0])).first
            if option.count():
                option.click()
                return
            self.page.keyboard.press("Escape")
        loc.select_option(label=[str(v) for v in values], force=True)
        loc.evaluate("el => { el.dispatchEvent(new Event('change', {bubbles: true})); }")

    def _dropdown_custom(self, hidden_loc, value) -> None:
        """Liste « maison » Greenhouse (Jane Street) : .standard-dropdown > .preview-box (input
        hidden .dropdown-selection) + .search-box > .dropdown-search-input +
        li[data-dropdown-selection]. Clés de plus en plus courtes (texte entier, avant « — »,
        premier mot) ; première option qui contient la clé ; sinon rien n'est choisi."""
        box = hidden_loc.locator("xpath=..")  # .preview-box
        widget = box.locator("xpath=..")  # .standard-dropdown
        text = str(value).strip()
        keys = [text]
        if " — " in text:
            keys.append(text.split(" — ", 1)[0].strip())
        if " (" in text:
            keys.append(text.split(" (", 1)[0].strip())
        first = text.split(" ", 1)[0].strip(" ,;:")
        if len(first) >= 3:
            keys.append(first)
        box.click()
        self.page.wait_for_timeout(300)
        search = widget.locator(".dropdown-search-input").first
        for key in dict.fromkeys(keys):
            if search.count():
                search.fill(key)
                self.page.wait_for_timeout(500)
            option = widget.locator("li[data-dropdown-selection]:visible", has_text=key).first
            if not option.count():
                option = widget.locator("li[data-dropdown-selection]", has_text=key).first
            if option.count():
                option.scroll_into_view_if_needed()
                option.click(force=True)
                self.page.wait_for_timeout(300)
                if (hidden_loc.input_value() or "").strip():
                    return
        self.page.keyboard.press("Escape")
        raise RuntimeError(f"liste « maison » : aucune option ne correspond à {text!r}")

    def fill(self, field: dict, value) -> None:
        loc = self._locate(field)
        if loc is None:
            self.missing.append(field["label"])
            self.log(f"    ? introuvable : {field['label']}")
            return
        t = field["type"]
        try:
            tag = loc.evaluate("el => el.tagName.toLowerCase()")
            itype = (loc.get_attribute("type") or "").lower()
            values = value if isinstance(value, list) else [value]
            if t == "input_file" or itype == "file":
                loc.set_input_files(str(value))
            elif tag == "select":
                self._select_native(loc, values)
            elif itype == "hidden":
                self._dropdown_custom(loc, values[0])
            elif itype == "radio" and str(values[0]).lower() in ("yes", "no"):
                # Paires Oui/Non stylées (input masqué) : on clique le libellé <name>-true / -false.
                radio_name = loc.get_attribute("name") or ""
                suffix = "true" if str(values[0]).lower() == "yes" else "false"
                target = self.page.locator(f"input[name='{radio_name}'][id$='-{suffix}']").first
                target_id = target.get_attribute("id") or ""
                label = self.page.locator(f"label[for='{target_id}']").first
                if label.count():
                    label.click()
                else:
                    target.check(force=True)
            elif itype in ("radio", "checkbox"):
                loc.check(force=True)
            elif t in ("multi_value_single_select", "multi_value_multi_select"):
                for v in values:
                    loc.click()
                    loc.fill(str(v))
                    self.page.keyboard.press("Enter")
            else:
                loc.fill(str(value))
            self.filled[field["key"]] = value
            self.log(f"    ✓ {field['label'][:50]} ← {str(value)[:50]}")
        except Exception as e:  # noqa: BLE001
            self.problems.append(f"{field['label']} : {str(e).splitlines()[0]}")
            self.log(f"    ✗ {field['label']} : {str(e).splitlines()[0]}")

    def read_back(self, fields: list[dict]) -> dict[str, str]:
        """Relit ce que l'on a rempli (contrôle « saisi = validé ») : textes, selects (libellé
        choisi) et listes « maison » (texte affiché)."""
        out: dict[str, str] = {}
        for f in fields:
            if f["key"] not in self.filled:
                continue
            loc = self._locate(f)
            if loc is None:
                continue
            try:
                tag = loc.evaluate("el => el.tagName.toLowerCase()")
                itype = (loc.get_attribute("type") or "").lower()
                if tag == "select":
                    out[f["key"]] = loc.evaluate(
                        "el => (el.options[el.selectedIndex] || {}).text?.trim() || ''"
                    )
                elif itype == "hidden":
                    out[f["key"]] = (
                        loc.locator("xpath=..").locator(".text").first.inner_text().strip()
                    )
                elif itype in ("radio", "checkbox", "file"):
                    continue
                else:
                    out[f["key"]] = loc.input_value()
            except Exception:  # noqa: BLE001
                continue
        return out


def captcha_present(page) -> bool:
    html = page.content().lower()
    return (
        "recaptcha" in html
        and page.locator("iframe[src*='recaptcha']").count() > 0
        and page.locator(".g-recaptcha, #recaptcha").count() > 0
    )


def record_step(
    client, application_id: str, step: str, *, source: str = "runner", note: str | None = None
) -> None:
    """Étape de timeline (migration 022) + colonnes dérivées ; jamais bloquant si la table
    manque."""
    try:
        client.table("application_event").insert(
            {"application_id": application_id, "step": step, "source": source, "note": note}
        ).execute()
        derived = {"current_step": step}
        if step == "sent":
            derived["next_action"] = "Relancer dans 10 jours"
            derived["next_due_at"] = (datetime.now(UTC) + timedelta(days=10)).isoformat()
        elif step == "prep_needs_human":
            derived["next_action"] = "À toi de finir l'envoi"
            derived["next_due_at"] = datetime.now(UTC).isoformat()
        client.table("application").update(derived).eq("id", application_id).execute()
    except Exception as exc:  # noqa: BLE001 — table absente ou base injoignable : pas bloquant
        log(f"  · timeline non mise à jour : {exc}")


def run_one(
    client, app_row: dict, *, profile: dict, send: bool, keep_open: int, headless: bool
) -> str:
    from playwright.sync_api import sync_playwright

    dossier = app_row["dossier"] or {}
    job = dossier.get("job") or {}
    fields = dossier.get("fields") or []
    if dossier_hash(dossier) != app_row.get("dossier_hash"):
        client.table("application").update(
            {
                "apply_status": "needs_human",
                "apply_error": "hash du dossier ≠ hash validé — relire et revalider dans l'app",
            }
        ).eq("id", app_row["id"]).execute()
        log("  ✗ hash différent de celui validé : rien n'est fait")
        return "needs_human"
    CAPTURES.mkdir(parents=True, exist_ok=True)
    BROWSER_PROFILE.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    prefix = CAPTURES / f"{app_row['id'][:8]}-{stamp}"
    captures: list[str] = list(app_row.get("captures") or [])
    status = "approved"
    client.table("application").update({"apply_status": "submitting" if send else "approved"}).eq(
        "id", app_row["id"]
    ).execute()

    with sync_playwright() as p:
        ctx = p.chromium.launch_persistent_context(
            str(BROWSER_PROFILE), headless=headless, viewport={"width": 1280, "height": 1600}
        )
        page = ctx.new_page()
        opened = None
        for url in job.get("apply_urls") or []:
            try:
                page.goto(url, wait_until="domcontentloaded", timeout=45000)
                page.wait_for_timeout(2500)
                if page.locator("#first_name, [name='job_application[first_name]']").count():
                    opened = url
                    break
            except Exception as e:  # noqa: BLE001
                log(f"  · {url} : {e}")
        if not opened:
            client.table("application").update(
                {
                    "apply_status": "needs_human",
                    "apply_error": (
                        "formulaire Greenhouse introuvable "
                        "(aucune URL n'a chargé le champ First Name)"
                    ),
                }
            ).eq("id", app_row["id"]).execute()
            notify("Kairo — candidature", f"{job.get('company')} : formulaire introuvable")
            page.screenshot(path=str(prefix.with_name(prefix.name + "-error.png")), full_page=True)
            if keep_open:
                time.sleep(keep_open)
            ctx.close()
            return "needs_human"
        log(f"  formulaire : {opened}")
        final_url = page.url
        if str(job.get("gh_id") or "") not in final_url:
            log(
                f"  ⚠ redirigé vers {final_url} : autre annonce que celle du dossier "
                f"(gh {job.get('gh_id')})"
            )
            if send:
                client.table("application").update(
                    {"apply_status": "needs_human", "apply_error": f"redirigé vers {final_url}"}
                ).eq("id", app_row["id"]).execute()
                notify("Kairo — candidature", f"{job.get('company')} : page redirigée, à vérifier")
                ctx.close()
                return "needs_human"
        # Bannière cookies : refuser (jamais accepter) avant toute saisie.
        for sel in ("#btn-reject-all", "a.cc-deny", "button:has-text('Reject all')"):
            try:
                btn = page.locator(sel).first
                if btn.count() and btn.is_visible():
                    btn.click()
                    page.wait_for_timeout(400)
                    log("  cookies : refusés")
                    break
            except Exception:  # noqa: BLE001
                continue

        filler = FormFiller(page)
        for f in fields:
            kind, value = f.get("kind"), f.get("value")
            if kind in ("hidden",):
                continue
            if kind == "sensitive":
                value = sensitive_value(f, profile)
                if not value:
                    filler.missing.append(
                        f"{f['label']} (sensible, non renseigné dans le profil local)"
                    )
                    continue
                if (
                    f["type"] in ("multi_value_single_select", "multi_value_multi_select")
                    and f.get("options")
                    and value not in f["options"]
                ):
                    filler.missing.append(f"{f['label']} (option « {value} » absente)")
                    continue
            if kind == "attestation":
                if value is not True:
                    continue  # jamais cochée sans validation explicite de Ben
                loc = filler._locate(f)
                if loc is not None:
                    try:
                        loc.check()
                        filler.filled[f["key"]] = True
                    except Exception as e:  # noqa: BLE001
                        filler.problems.append(f"{f['label']} : {e}")
                continue
            if value in ("", None, []):
                continue
            filler.fill(f, value)
            # Confirmation d'email des formulaires personnalisés : même valeur, même source.
            if f.get("role") == "email" and page.locator("#email_confirmation").count():
                filler.fill(
                    dict(
                        f,
                        key="email_confirmation",
                        field_name="email_confirmation",
                        label="Email confirmation",
                        role="",
                    ),
                    value,
                )

        page.wait_for_timeout(1000)
        before = str(prefix.with_name(prefix.name + "-before.png"))
        page.screenshot(path=before, full_page=True)
        captures.append(before)
        log(f"  capture avant envoi : {before}")

        # Contrôle : ce qui est dans le formulaire = ce que Ben a validé.
        actual = filler.read_back(fields)
        mismatches = [
            f["label"]
            for f in fields
            if f["key"] in actual
            and f["kind"] not in ("sensitive", "attestation")
            and str(f.get("value") or "").strip().lower() != actual[f["key"]].strip().lower()
        ]
        empties = filler.missing + [
            f["label"]
            for f in fields
            if f.get("required")
            and f["key"] not in filler.filled
            and f.get("kind") not in ("hidden",)
        ]
        report = {
            "filled": len(filler.filled),
            "missing": filler.missing,
            "problems": filler.problems,
            "mismatches": mismatches,
            "required_empty": empties,
            "captcha": captcha_present(page),
            "url": opened,
        }
        log(
            f"  rempli : {report['filled']} · introuvables : {len(filler.missing)} · "
            f"écarts : {len(mismatches)} · requis vides : {len(empties)} · "
            f"captcha : {report['captcha']}"
        )
        (prefix.with_name(prefix.name + "-report.json")).write_text(
            json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8"
        )

        blocked = bool(mismatches or filler.problems or report["captcha"] or empties)
        if not send:
            status = "approved"
            client.table("application").update(
                {
                    "captures": captures,
                    "apply_error": None
                    if not blocked
                    else "dry-run : " + "; ".join(mismatches + filler.problems + empties)[:500],
                }
            ).eq("id", app_row["id"]).execute()
            log(
                "  DRY-RUN : rien n'est envoyé."
                + (f" Fenêtre ouverte {keep_open} s." if keep_open else "")
            )
            if keep_open:
                time.sleep(keep_open)
            ctx.close()
            return status
        if blocked:
            client.table("application").update(
                {
                    "apply_status": "needs_human",
                    "captures": captures,
                    "apply_error": "; ".join(
                        mismatches
                        + filler.problems
                        + empties
                        + (["CAPTCHA"] if report["captcha"] else [])
                    )[:500],
                }
            ).eq("id", app_row["id"]).execute()
            notify(
                "Kairo — candidature",
                f"{job.get('company')} : intervention nécessaire, fenêtre laissée ouverte",
            )
            log("  ✗ needs_human — fenêtre laissée ouverte (Ctrl-C pour fermer)")
            try:
                while True:
                    time.sleep(60)
            except KeyboardInterrupt:
                pass
            ctx.close()
            return "needs_human"
        # Envoi réel.
        submit = page.locator("#submit_app, button[type=submit], input[type=submit]").first
        submit.click()
        page.wait_for_timeout(4000)
        after = str(prefix.with_name(prefix.name + "-after.png"))
        page.screenshot(path=after, full_page=True)
        captures.append(after)
        ok = (
            re.search(
                r"thank you|application (has been )?(submitted|received)|merci",
                page.content(),
                re.I,
            )
            is not None
        )
        if not ok:
            client.table("application").update(
                {
                    "apply_status": "needs_human",
                    "captures": captures,
                    "apply_error": (
                        "pas de confirmation visible après l'envoi — vérifier la fenêtre"
                    ),
                }
            ).eq("id", app_row["id"]).execute()
            notify("Kairo — candidature", f"{job.get('company')} : confirmation absente, vérifier")
            try:
                while True:
                    time.sleep(60)
            except KeyboardInterrupt:
                pass
            ctx.close()
            return "needs_human"
        now = datetime.now(UTC)
        client.table("application").update(
            {
                "apply_status": "submitted",
                "submitted_at": now.isoformat(),
                "captures": captures,
                "apply_error": None,
                "status": "applied",
                "applied_at": now.date().isoformat(),
            }
        ).eq("id", app_row["id"]).execute()
        client.table("activity").insert(
            {
                "id": str(uuid.uuid4()),
                "application_id": app_row["id"],
                "type": "status_change",
                "content": (
                    f"Candidature envoyée par Kairo (Greenhouse, {job.get('company')}) — "
                    f"capture {Path(after).name}"
                ),
            }
        ).execute()
        record_step(
            client,
            app_row["id"],
            "sent",
            source="runner",
            note=f"Envoyée par l'exécuteur ({job.get('company')})",
        )
        notify("Kairo — candidature", f"{job.get('company')} : candidature envoyée")
        log("  ✓ envoyée — Pipeline : Candidaté")
        ctx.close()
        return "submitted"


def main() -> None:
    load_dotenv(ROOT / ".env")
    ap = argparse.ArgumentParser(
        description="Remplit (et, sur demande explicite, envoie) les dossiers approuvés."
    )
    ap.add_argument(
        "--application", help="id de la candidature (sinon tous les dossiers approuvés)"
    )
    ap.add_argument(
        "--send", action="store_true", help="ENVOI RÉEL — par défaut dry-run : rien n'est envoyé"
    )
    ap.add_argument(
        "--max", type=int, default=DEFAULT_MAX_PER_DAY, help="plafond d'envois par jour"
    )
    ap.add_argument(
        "--keep-open", type=int, default=0, help="dry-run : laisser la fenêtre ouverte N secondes"
    )
    ap.add_argument("--headless", action="store_true", help="sans fenêtre (dry-run seulement)")
    args = ap.parse_args()
    if args.send and args.headless:
        ap.error("--send exige une fenêtre visible")

    profile = prof.load_profile()
    client = db.get_client()
    q = client.table("application").select(_SELECT).eq("apply_status", "approved")
    if args.application:
        q = q.eq("id", args.application)
    rows = q.execute().data
    if not rows:
        print("Aucun dossier approuvé — valide d'abord dans l'app.")
        return
    sent_today = 0
    if args.send:
        today = date.today().isoformat()
        sent_today = len(
            client.table("application")
            .select("id")
            .eq("apply_status", "submitted")
            .gte("submitted_at", today)
            .execute()
            .data
        )
    mode = "ENVOI RÉEL" if args.send else "DRY-RUN (rien n'est envoyé)"
    print(
        f"▸ {len(rows)} dossier(s) approuvé(s) — mode {mode} · "
        f"envoyés aujourd'hui : {sent_today}/{args.max}"
    )
    for row in rows:
        if args.send and sent_today >= args.max:
            print(f"  plafond quotidien atteint ({args.max}) — arrêt")
            break
        job = (row.get("dossier") or {}).get("job") or {}
        log(f"— {job.get('company')} · {job.get('title')} ({job.get('location')})")
        result = run_one(
            client,
            row,
            profile=profile,
            send=args.send,
            keep_open=args.keep_open,
            headless=args.headless,
        )
        if result == "submitted":
            sent_today += 1
    print("Terminé.")


if __name__ == "__main__":
    main()
