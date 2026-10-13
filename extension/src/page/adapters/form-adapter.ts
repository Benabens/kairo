/**
 * Le socle d'un adaptateur d'ATS à formulaire d'UNE page : tout ce qui ne dépend pas de la
 * plateforme (attendre le formulaire, le relever, écrire par les pilotes, observer les gestes de
 * la personne, son clic final, la confirmation) — la plateforme, elle, n'est que des DONNÉES
 * (`FormSpec` : sélecteurs, motifs, lecture de l'adresse). Écrit pour Lever (chantier 2), d'après
 * ce qui est éprouvé sur Greenhouse (`greenhouse.ts`, qui garde son code propre : ses gabarits
 * React et « maison » demandent des sondes que les autres n'ont pas).
 *
 * Mêmes garanties que l'interface `Adapter` : lecture seule tant qu'on ne lui demande pas
 * d'écrire ; jamais un clic, un survol ni un focus sur le bouton final ; `watch` observe.
 */
import type { Provider } from "@kairo/lib/copilot";
import { writeControl } from "../drivers";
import { isVisible, quiet, textOf, until } from "../drivers/dom";
import { surveyForm, type FormSurvey, type SurveyRecipe } from "../survey";
import type { Adapter, Match, PageEvent, PageInfo, Stage } from "./types";

export interface FormSpec {
  id: Provider;
  recipe: SurveyRecipe;
  /** Le formulaire de candidature : un sélecteur, ou de quoi le trouver quand aucun ne le désigne. */
  form: string | ((doc: Document) => Element | null);
  /** Bouton FINAL : jamais cliqué, survolé, ciblé ni marqué. Un sélecteur, ou « cet élément en est-il (dans) un ? ». */
  finalButton: string | ((el: Element) => boolean);
  /**
   * Cet élément est-il dans une étape qui n'est PAS l'envoi de la candidature (« Enregistrer »
   * d'un « crée ton profil ») ? Son bouton reste couvert par `finalButton` — le copilote n'y
   * touche jamais — mais le clic de la PERSONNE n'y est pas lu comme son envoi.
   */
  ownStep?: (el: Element) => boolean;
  /** Messages d'erreur de validation que la page affiche après un envoi refusé. */
  errors: string;
  /** L'annonce de cette adresse et ce qu'elle affiche ; null : pas une page de cette plateforme. */
  posting(url: URL): { jobRef: string; formUrl: string; stage: Stage } | null;
  /** Après SON clic, formulaire disparu : ce que dit une page qui a bien reçu la candidature. */
  thanks: RegExp;
  /** L'annonce est fermée. */
  closed: RegExp;
  /** Sans formulaire, la page n'est PAS de cette plateforme (mode générique : aucune adresse ne le dit). */
  formRequired?: boolean;
  /**
   * Pas de formulaire, mais une page de CONNEXION : le site demande un compte candidat d'abord.
   * La page est alors reconnue, à l'étape « login » — rien n'y est relevé ni écrit.
   */
  loginWall?: (doc: Document) => boolean;
  /**
   * Application à page unique (Ashby) : le formulaire arrive APRÈS le chargement. Quand
   * l'adresse dit « formulaire », elle fait foi — `ready()` l'attend ; s'il ne vient pas, la
   * personne l'apprend (« pas de formulaire sur la page »).
   */
  lateForm?: boolean;
}

/** Gestes que seul un humain peut produire « de confiance » (un script n'en fabrique pas). */
const GESTURES = ["keydown", "pointerdown", "paste", "cut", "drop"] as const;

export function createFormAdapter(page: PageInfo, spec: FormSpec): Adapter {
  const { doc } = page;
  let last: FormSurvey | null = null;
  const form = (): Element | null => (typeof spec.form === "string" ? doc.querySelector(spec.form) : spec.form(doc));
  const isFinal = (el: Element): boolean => (typeof spec.finalButton === "string" ? el.closest(spec.finalButton) !== null : spec.finalButton(el));
  const here = (): URL => new URL(doc.location?.href ?? page.url.href);

  /**
   * La page confirme-t-elle l'envoi ? Par son adresse (l'adresse d'après l'envoi de CETTE
   * annonce) ; à défaut, et seulement APRÈS le clic de la personne : le formulaire a disparu et
   * la page remercie. Jamais sur un simple texte tant que le formulaire est là.
   */
  const confirmation = (afterClick = false): { url: string; text: string } | null => {
    const body = textOf(doc.querySelector("main") ?? doc.body);
    const byAddress = spec.posting(here())?.stage === "confirmation";
    if (!byAddress && !(afterClick && !form() && spec.thanks.test(body.slice(0, 2000)))) return null;
    return { url: here().href, text: body.slice(0, 300) };
  };

  return {
    id: spec.id,

    match(): Match | null {
      const at = spec.posting(page.url);
      if (!at) return null;
      if (at.stage === "confirmation") return { jobRef: at.jobRef, stage: "confirmation" };
      if (form() || (spec.lateForm && at.stage === "form")) return { jobRef: at.jobRef, formUrl: at.formUrl, stage: "form" };
      if (spec.loginWall?.(doc)) return { jobRef: at.jobRef, stage: "login" };
      if (spec.formRequired) return null;
      if (spec.closed.test(textOf(doc.body).slice(0, 4000))) return { jobRef: at.jobRef, formUrl: at.formUrl, stage: "closed" };
      return { jobRef: at.jobRef, formUrl: at.formUrl, stage: "posting" };
    },

    // Formulaire rendu par le serveur : prêt quand il est là et que la page a fini de l'habiller.
    async ready(): Promise<boolean> {
      const root = await until(form, 10_000, 100);
      if (!root) return false;
      await quiet(root, 300, 5000);
      return form() !== null;
    },

    survey() {
      const root = form();
      if (!root) return { provider: spec.id, step: { index: 0, count: 1, title: null }, questions: [] };
      last = surveyForm(root, spec.recipe);
      return last.survey;
    },

    locate: (key) => last?.locate(key) ?? null,

    async write(fills) {
      const out = [];
      for (const fill of fills) {
        const el = last?.locate(fill.key) ?? null;
        // Jamais le bouton final, quoi que désigne la clé (défense en profondeur).
        if (el && isFinal(el)) out.push({ key: fill.key, status: "skipped" as const, reason: "forbidden" as const });
        else if (!el) out.push({ key: fill.key, status: "failed" as const, reason: "not_found" as const });
        else if (spec.recipe.manual?.(el)) out.push({ key: fill.key, status: "skipped" as const, reason: "no_driver" as const });
        else out.push({ key: fill.key, ...(await writeControl(el, fill.value, fill.hints)) });
      }
      return out;
    },

    // Une seule étape : le seul bouton du formulaire est le bouton final.
    advance: async () => ({ moved: false, reason: "final" }),

    watch(on: (e: PageEvent) => void): () => void {
      const off: (() => void)[] = [];
      const listen = (type: string, handler: (e: Event) => void): void => {
        doc.addEventListener(type, handler, { capture: true, passive: true });
        off.push(() => doc.removeEventListener(type, handler, { capture: true }));
      };
      const inForm = (e: Event): boolean => e.target instanceof Element && (form()?.contains(e.target) ?? false);
      for (const type of GESTURES) {
        listen(type, (e) => {
          if (e.isTrusted && inForm(e)) on({ type: "user_gesture", target: e.target as Element });
        });
      }
      // Saisie sans touche ni clic (remplissage automatique de Chrome, dictée) : un `input` de
      // confiance sur une zone de TEXTE ne peut venir que de la personne (voir greenhouse.ts).
      listen("input", (e) => {
        const t = e.target;
        const textual = t instanceof HTMLTextAreaElement || (t instanceof HTMLInputElement && !["checkbox", "radio", "file"].includes(t.type));
        if (e.isTrusted && textual && inForm(e)) on({ type: "user_gesture", target: t as Element });
      });
      let clicked = false;
      /** Les champs visibles du formulaire à l'instant de SON clic : s'ils changent, c'était une étape. */
      let atClick: string | null = null;
      const shownFields = (): string =>
        [...(form()?.querySelectorAll("input, select, textarea") ?? [])]
          .filter((el) => isVisible(el))
          .map((el) => (el as HTMLInputElement).name || el.id)
          .join("\u0000");
      const final = (): void => {
        clicked = true;
        atClick = shownFields();
        on({ type: "final_click" });
        setTimeout(() => {
          if (!confirmation(true) && [...doc.querySelectorAll(spec.errors)].some(isVisible)) on({ type: "errors" });
        }, 2500);
      };
      /** Une étape du compte (« crée ton profil ») : la valider n'envoie pas la candidature. */
      const ownStep = (el: EventTarget | null): boolean => el instanceof Element && (spec.ownStep?.(el) ?? false);
      listen("click", (e) => {
        if (e.isTrusted && e.target instanceof Element && isFinal(e.target) && !ownStep(e.target)) final();
      });
      listen("submit", (e) => {
        // Un envoi du formulaire déclenché par un bouton qui ne fait qu'avancer (« Next ») n'est pas SON envoi.
        const by = (e as SubmitEvent).submitter;
        if (e.isTrusted && !clicked && inForm(e) && (!by || isFinal(by)) && !ownStep(by ?? e.target)) final();
      });

      let confirmed = false;
      let timer: ReturnType<typeof setTimeout> | null = null;
      const check = (): void => {
        timer = null;
        const c = confirmed ? null : confirmation(clicked);
        if (c) {
          confirmed = true;
          on({ type: "confirmation", ...c, afterClick: clicked });
        } else if (!confirmed) {
          // Formulaire en plusieurs étapes : son clic sur un bouton d'envoi n'a fait qu'avancer —
          // le formulaire est toujours là, avec d'autres champs. Rien n'est parti : on le dit
          // (retour à la relecture), et l'étape qui vient d'apparaître se relève comme les autres.
          if (clicked && form() && shownFields() !== atClick) {
            clicked = false;
            on({ type: "errors" });
          }
          on({ type: "form_changed" });
        }
      };
      // Regroupé sur 300 ms ; sans requestAnimationFrame (inerte dans un onglet caché).
      const observer = new MutationObserver(() => {
        timer ??= setTimeout(check, 300);
      });
      observer.observe(doc.body, { childList: true, subtree: true });
      off.push(() => observer.disconnect(), () => timer && clearTimeout(timer));
      return () => off.forEach((f) => f());
    },
  };
}
