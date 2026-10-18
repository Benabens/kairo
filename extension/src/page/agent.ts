/**
 * Agent de page : mène UN remplissage sur la page où il tourne, du relevé à la confirmation
 * (spec § 4.2). Il tient ensemble l'adaptateur (lire / écrire le formulaire), les marques,
 * et l'API de Kairo — atteinte par un transport, jamais directement : le script de page n'a
 * aucun jeton.
 *
 * Règles qu'il porte, chacune éprouvée par tests/page/agent.spec.ts :
 *  - il n'écrit que les champs « sûrs » et « à vérifier » ; jamais une case de consentement,
 *    jamais une réponse sensible ouverte, jamais un champ vide (S1 : aucune règle
 *    d'attestation n'existe encore — les cases sont à la personne) ;
 *  - un champ « à vérifier » n'est écrit que si sa marque est posée (invariant du choix 3) ;
 *  - un champ que la page fait répéter (confirmation d'e-mail : `mirrors`) est écrit avec ses
 *    répétitions ; une seule qui ne prend pas, et le champ est « écriture ratée » ;
 *  - il ne touche jamais au bouton final : il observe le clic de la personne ;
 *  - une correction de la personne DANS LA PAGE part dans le dossier ; ses propres écritures
 *    n'en déclenchent aucune (il compare ce que la page montre à ce qu'il y a laissé, après
 *    un vrai geste — `isTrusted` seul ne suffit pas : le `change` né d'un clic synthétique
 *    sur une case est « de confiance », constaté) ;
 *  - une réponse sensible ouverte, une case de consentement, un fichier déposé à la main ne
 *    quittent jamais la page ;
 *  - après le clic de la personne (`unconfirmed`), plus aucune écriture.
 */
import type { FieldOutcome, FieldValue, PanelField, RunPatch, RunView, SubmittedBody, WriteReason, WriteStatus } from "@kairo/lib/copilot";
import { TERMINAL_STATES, declines } from "@kairo/lib/copilot";
import { fileKindOf, type Owner } from "../shared/documents";
import type { FileKind } from "../shared/messages";
import type { Adapter, PageEvent } from "./adapters/types";
import { anchorOf, readControl, type WriteHints } from "./drivers";
import { sleep } from "./drivers/dom";
import { markAppeared } from "./survey";
import { sameShown } from "./text";

export type MarkState = "sure" | "check" | "reviewed" | "failed";

/** Ce que l'agent demande au calque de marques (`marks/index.ts` le satisfait). */
export interface MarksPort {
  /** false : la marque n'a PAS pu être posée. */
  mark(key: string, anchor: Element, state: MarkState): boolean;
  has(key: string): boolean;
  unmark(key: string): void;
  clear(): void;
}

/** Ce que le panneau peut demander à la page. */
export type AgentCommand = { type: "sync" } | { type: "show"; key: string };
/** Ce que la page dit au panneau. */
export type AgentNotice = { type: "changed" } | { type: "chosen"; key: string };

/** Le lien de l'agent avec le reste de l'extension. Aucun jeton, aucune adresse ne passe par ici. */
export interface Transport {
  /**
   * Le remplissage que ce document sert, s'il y en a un. La page ne dit rien d'elle : qui
   * répond lit son adresse là où elle ne peut pas la choisir (revue de sécurité du 08/10).
   */
  hello(): Promise<{ runId: string } | null>;
  /** Appel de l'API du remplissage : chemin relatif à `/api/copilot/runs/<id>`. */
  api<T>(method: "GET" | "POST" | "PUT" | "PATCH", path: string, body?: unknown): Promise<T>;
  /**
   * Le document à déposer : celui choisi sur l'appareil, sinon celui que le compte a déposé
   * dans Kairo (nommé d'après `owner`) ; null : absent.
   */
  file(kind: FileKind, owner?: Owner): Promise<File | null>;
  /**
   * Mémoire courte qui survit à un changement de page : le sort des champs au moment du clic
   * final. Sa présence EST la marque que la personne a cliqué. Sans valeur : lire ; `null` :
   * effacer (le site a refusé l'envoi).
   */
  stash(value?: FieldOutcome[] | null): Promise<FieldOutcome[] | null>;
  notify(notice: AgentNotice): void;
  onCommand(handler: (command: AgentCommand) => void): () => void;
}

export interface AgentOptions {
  /** Délai entre deux interrogations du cerveau (2 s, spec § 7.1). */
  pollMs?: number;
  /** Regroupement des frappes de la personne (400 ms, spec § 9.4). */
  settleMs?: number;
  /** Durée maximale d'attente du cerveau avant de rendre la main au panneau. */
  brainTimeoutMs?: number;
}

interface Track {
  field: PanelField;
  /** Ce que le copilote a laissé dans le contrôle (valeur relue), null s'il n'a rien écrit. */
  proposed: FieldValue | null;
  /** Ce que le dossier sait de ce contrôle : sa valeur, puis ce qu'on y a écrit ou rapporté. */
  last: FieldValue;
  written: boolean;
  /** Une valeur de la personne, lue dans la page, est partie dans le dossier. */
  reported: boolean;
  verified: boolean | null;
  correctedIn: "panel" | "page" | null;
}

const isEmpty = (v: FieldValue | null | undefined): boolean => v === null || v === undefined || v === "" || v === false || (Array.isArray(v) && v.length === 0);

/** Une case de consentement (ou le choix à une seule option qui en tient lieu). */
const isConsent = (f: PanelField): boolean => f.kind === "attestation" || f.cls === "attestation";

/**
 * Ce champ peut-il recevoir une écriture du copilote ? Une case de consentement : seulement
 * quand la règle écrite de la personne l'a cochée (`uncheck`, posé par le serveur d'après le
 * dossier — spec § 7.5). Toute autre case à cocher : jamais.
 */
function fillable(f: PanelField): boolean {
  if (!f.surveyKey || f.state === "you") return false;
  if (f.local || f.kind === "hidden") return false;
  if (isConsent(f)) return f.uncheck === true && !isEmpty(f.value);
  if (f.type === "checkbox") return false;
  return !isEmpty(f.value);
}

/**
 * Ce que la personne met dans ce contrôle peut-il partir dans le dossier ? Une case de
 * consentement qu'elle coche elle-même ne quitte pas la page ; celle que SA règle a cochée, si
 * elle la décoche, oui : le dossier doit l'apprendre, sinon rien n'empêcherait de la recocher.
 */
function reportable(f: PanelField): boolean {
  if (isConsent(f)) return f.uncheck === true;
  return !f.local && f.kind !== "file" && f.kind !== "hidden" && f.type !== "input_file" && f.type !== "checkbox" && f.editable;
}

export interface Agent {
  /**
   * Démarre le remplissage ; se résout quand la page attend la personne (ou n'a rien à faire).
   * Faux : ce document ne sert aucun remplissage (pas un formulaire reconnu, ou pas admis).
   */
  start(): Promise<boolean>;
  /** L'élément à marquer pour un champ du dossier, retrouvé à l'instant (re-rendu du formulaire). */
  anchor(key: string): Element | null;
  stop(): void;
}

export function createAgent(adapter: Adapter, transport: Transport, marks: MarksPort, options: AgentOptions = {}): Agent {
  const pollMs = options.pollMs ?? 2000;
  const settleMs = options.settleMs ?? 400;
  const brainTimeoutMs = options.brainTimeoutMs ?? 5 * 60_000;
  const tracks = new Map<string, Track>();
  const cleanups: (() => void)[] = [];
  let stopped = false;
  let frozen = false; // la personne a cliqué sur le bouton final : plus aucune écriture
  let busy: Promise<void> = Promise.resolve(); // une seule opération sur la page à la fois
  let settle: ReturnType<typeof setTimeout> | null = null;
  let filledOnce = false;
  // Le premier relevé est parti et ses réponses sont écrites : seulement alors un changement du
  // formulaire vaut « question apparue ». Avant, c'est la page qui finit de se construire — ou
  // la sonde d'hydratation qui ouvre une liste (constaté au banc : relevé et écritures partaient
  // pendant la sonde).
  let settled = false;
  /**
   * Les champs où la personne vient d'agir (geste de confiance), tant que sa correction n'est
   * pas partie au dossier. Aucune passe d'écriture n'y touche : une case qu'elle décoche est
   * « vide », et sans cela le copilote la prenait pour une écriture effacée par la page et la
   * recochait (constat du 13/10 : une fois sur deux à quatre, y compris sur main).
   */
  const touched = new Set<string>();
  let lastFields: PanelField[] = [];
  let rewrites = 0;
  let resurveys = 0;
  let lastWritten: string | null = null;
  let survey = adapter.survey();

  const api = transport.api.bind(transport);
  const patch = (body: RunPatch): Promise<unknown> => api("PATCH", "", body);
  const serial = <T>(work: () => Promise<T>): Promise<T> => {
    const next = busy.then(work, work);
    busy = next.then(() => undefined, () => undefined);
    return next;
  };

  function track(f: PanelField): Track {
    const known = tracks.get(f.key);
    if (known) {
      known.field = f;
      return known;
    }
    const t: Track = { field: f, proposed: null, last: f.local ? "" : f.value, written: false, reported: false, verified: null, correctedIn: null };
    tracks.set(f.key, t);
    return t;
  }

  function markOf(f: PanelField, write: WriteStatus | null): MarkState | null {
    if (write === "failed") return "failed";
    if (write !== "ok") return null;
    if (f.reviewedAt) return "reviewed";
    return f.state === "check" ? "check" : "sure";
  }

  /** Le prénom et le nom que le dossier porte : ils nomment un document lu dans le profil. */
  function ownerOf(fields: PanelField[]): Owner {
    const fact = (source: string): string | null => {
      const value = fields.find((f) => f.source === source && typeof f.value === "string" && f.value.trim() !== "")?.value;
      return typeof value === "string" ? value : null;
    };
    return { first: fact("profile:identity.first_name"), last: fact("profile:identity.last_name") };
  }

  async function hintsFor(f: PanelField): Promise<WriteHints | { missing: true }> {
    const hints: WriteHints = { ...(f.hints ?? {}), ...(f.widget === "combobox_remote" ? { remote: true } : {}) };
    if (f.type === "input_file" || f.kind === "file") {
      const file = await transport.file(fileKindOf(f), ownerOf(lastFields));
      if (!file) return { missing: true };
      hints.file = file;
    }
    return hints;
  }

  /**
   * Les contrôles qui répètent ce champ reçoivent la même valeur. Rend l'échec de la première
   * répétition qui ne prend pas (introuvable, masquée, occupée par une autre saisie, relecture
   * ratée) : c'est alors le sort du champ. Rien : toutes ont pris.
   */
  async function writeMirrors(f: PanelField): Promise<{ status: "failed"; reason: WriteReason } | null> {
    for (const key of f.mirrors ?? []) {
      const el = adapter.locate(key);
      const now = el ? readControl(el) : null;
      // Une autre saisie y est déjà : jamais écrasée.
      if (!isEmpty(now) && !sameShown(now, f.value)) return { status: "failed", reason: "occupied" };
      const [res] = await adapter.write([{ key, value: f.value }]);
      if (res.status !== "ok") return { status: "failed", reason: res.reason };
    }
    return null;
  }

  /** Écrit dans la page ce que le dossier propose et que la page ne montre pas encore. */
  async function fill(fields: PanelField[]): Promise<void> {
    lastFields = fields;
    const writes: NonNullable<RunPatch["writes"]> = {};
    let occupied = false;
    if (!filledOnce) await patch({ state: "filling" });
    filledOnce = true;
    const refuse = (f: PanelField, write: WriteStatus, reason: WriteReason): void => {
      writes[f.key] = { write, reason };
    };
    for (const f of fields) {
      const t = track(f);
      if (stopped || frozen) return;
      // Elle a décoché (dans le panneau) une case que sa règle avait cochée : la page suit.
      if (isConsent(f) && isEmpty(f.value) && t.written && !isEmpty(t.last) && f.surveyKey) {
        const el = adapter.locate(f.surveyKey);
        if (el && !isEmpty(readControl(el))) {
          const [res] = await adapter.write([{ key: f.surveyKey, value: Array.isArray(t.last) ? [] : false }]);
          if (res.status !== "ok") {
            refuse(f, res.status, res.reason);
            continue;
          }
        }
        t.last = Array.isArray(t.last) ? [] : false;
        t.reported = true;
        const anchor = el ? anchorOf(el) : null;
        if (anchor) marks.mark(f.key, anchor, "reviewed");
        continue;
      }
      // Elle a retiré sa réponse dans le panneau, ou le cerveau a retiré celle qu'il avait tirée
      // d'un choix d'avant (`withdrawn` : lieux en désaccord, point 37) : ce que le copilote avait
      // écrit ne reste pas dans la page (il partirait à l'envoi). Seulement si la page le montre
      // encore tel quel — une autre saisie est la sienne.
      const withdrawn = t.correctedIn === "panel" || (f.withdrawn === true && t.correctedIn !== "page");
      if (f.surveyKey && isEmpty(f.value) && t.written && !isEmpty(t.last) && withdrawn && reportable(f) && !touched.has(f.key)) {
        const el = adapter.locate(f.surveyKey);
        if (el && sameShown(readControl(el), t.last)) {
          const [res] = await adapter.write([{ key: f.surveyKey, value: Array.isArray(t.last) ? [] : "" }]);
          if (res.status !== "ok") {
            refuse(f, res.status, res.reason);
            continue;
          }
          t.last = res.shown;
          marks.unmark(f.key);
        }
        continue;
      }
      if (!fillable(f)) continue;
      // Elle vient d'agir sur ce champ : rien n'y est écrit avant que sa correction soit lue.
      if (touched.has(f.key)) continue;
      const el = adapter.locate(f.surveyKey!);
      const anchor = el ? anchorOf(el) : null;
      if (!el || !anchor) {
        refuse(f, "failed", "not_found");
        continue;
      }
      const now = readControl(el);
      // La page montre déjà ce qu'on y a laissé (reprise d'un « ok », correction venue de la page).
      if ((t.written || t.reported) && sameShown(now, t.last) && sameShown(t.last, f.value)) {
        marks.mark(f.key, anchor, t.reported ? "reviewed" : markOf(f, "ok")!);
        continue;
      }
      // Elle contient une valeur que ni le dossier ni le copilote n'y ont mise (la personne a
      // tapé pendant que le cerveau réfléchissait, ou le site l'a remplie) : jamais écrasée.
      if (!isEmpty(now) && !sameShown(now, t.last) && !sameShown(now, f.value) && t.correctedIn !== "panel") {
        refuse(f, "skipped", "occupied");
        occupied = true;
        continue;
      }
      const uncertain = f.state === "check" && !f.reviewedAt;
      // Invariant du choix 3 : jamais d'incertain dans la page sans sa marque.
      if (uncertain && !(marks.mark(f.key, anchor, "check") && marks.has(f.key))) {
        marks.unmark(f.key);
        refuse(f, "skipped", "no_mark");
        continue;
      }
      const hints = await hintsFor(f);
      if ("missing" in hints) {
        marks.unmark(f.key);
        refuse(f, "failed", "no_file");
        continue;
      }
      const [main] = await adapter.write([{ key: f.surveyKey!, value: f.value, hints }]);
      const res = main.status === "ok" ? ((await writeMirrors(f)) ?? main) : main;
      lastWritten = f.surveyKey;
      if (res.status === "ok") {
        t.written = true;
        t.verified = true;
        t.proposed = res.shown;
        t.last = res.shown;
        // L'option que la page montre n'est pas la valeur du dossier mot pour mot (alias) : on le dit.
        const chosen = typeof res.shown === "string" && f.kind !== "sensitive" && !sameShown(res.shown, f.value) ? res.shown : null;
        writes[f.key] = { write: "ok", ...(chosen ? { chosen } : {}) };
        marks.mark(f.key, anchorOf(adapter.locate(f.surveyKey!) ?? el) ?? anchor, markOf(f, "ok")!);
      } else {
        // Écrit mais pas tenu pour bon : la relecture a échoué, ou une répétition n'a pas pris.
        t.written = main.status === "ok" || (res.status === "failed" && res.reason === "verify_failed");
        t.verified = t.written ? false : null;
        refuse(f, res.status, res.reason);
        if (res.status === "failed") marks.mark(f.key, anchor, "failed");
        else marks.unmark(f.key);
      }
    }
    if (stopped || frozen) return;
    await patch({ state: "review", ...(Object.keys(writes).length ? { writes } : {}) });
    // Ce qui occupait un contrôle est la saisie de la personne (Greenhouse ne pré-remplit rien
    // seul) : elle rejoint le dossier. À revoir pour un ATS qui pré-remplit depuis le CV (§ 5.2).
    if (occupied) await reconcile();
    transport.notify({ type: "changed" });
  }

  /** Attend que le cerveau ait fini, puis rend la vue à jour. null : il ne répond pas. */
  async function resolved(): Promise<RunView | null> {
    const end = Date.now() + brainTimeoutMs;
    while (!stopped && Date.now() < end) {
      const view = await api<RunView>("GET", "");
      if (view.brain === "idle") return view;
      transport.notify({ type: "changed" });
      await sleep(pollMs);
    }
    return null;
  }

  async function surveyAndFill(): Promise<void> {
    const next = markAppeared(survey, adapter.survey(), lastWritten);
    survey = next;
    await api("POST", "/survey", { step: next.step.index, survey: next });
    const view = await resolved();
    if (view) await fill(view.fields);
  }

  /**
   * Après un vrai geste de la personne : ce que la page montre et qui n'est plus ce qu'on y
   * avait laissé est SA correction. Elle part dans le dossier — sauf ce qui ne quitte pas la page.
   */
  async function reconcile(): Promise<void> {
    let changed = false;
    // Une réponse qui en décide d'autres (le lieu choisi, point 37 du test réel) : le cerveau
    // doit relire le formulaire, sinon la question qui en dépend reste sans réponse.
    let decided = false;
    const seen = [...touched];
    for (const t of tracks.values()) {
      const f = t.field;
      const el = f.surveyKey ? adapter.locate(f.surveyKey) : null;
      let shown = el ? readControl(el) : null;
      if (!el || shown === null || !reportable(f) || sameShown(shown, t.last)) continue;
      // Choix multiple : la page AJOUTE ce qu'elle choisit à ce que le copilote y avait écrit. Une
      // vraie réponse et « ne pas répondre » ne partent pas ensemble (constat du 13/10) : ce que
      // le copilote avait mis s'en va — jamais ce qu'elle a choisi elle-même.
      if (Array.isArray(shown) && t.written) {
        const left = [t.last].flat().filter((v): v is string => typeof v === "string");
        const mine = shown.filter((v) => left.some((l) => sameShown(l, v)));
        const hers = shown.filter((v) => !mine.includes(v));
        const drop = mine.filter((m) => hers.some((h) => declines(h) !== declines(m)));
        if (drop.length) {
          const [res] = await adapter.write([{ key: f.surveyKey!, value: shown.filter((v) => !drop.includes(v)) }]);
          if (res.status === "ok") shown = res.shown;
        }
      }
      // Formulaire inconnu : seules les corrections de ce que le copilote a écrit lui-même
      // remontent à Kairo. Ce qu'elle tape dans un champ qu'il ne remplit pas (droit au travail,
      // réponse rédigée, tout ce qu'un site inconnu peut demander) reste dans la page.
      if (adapter.id === "generic" && !t.written) continue;
      // Un contrôle vide n'est une correction que s'il a déjà porté quelque chose.
      if (isEmpty(shown) && !t.written && !t.reported) continue;
      t.last = shown;
      t.reported = true;
      t.correctedIn = "page";
      changed = true;
      if (f.decides) decided = true;
      await api("PUT", `/fields/${encodeURIComponent(f.key)}`, { value: shown, where: "page" });
      const anchor = anchorOf(el);
      if (anchor) marks.mark(f.key, anchor, "reviewed");
    }
    // Ses gestes d'avant cette lecture sont pris en compte (ceux arrivés pendant attendent la suivante).
    for (const key of seen) touched.delete(key);
    if (changed) transport.notify({ type: "changed" });
    await rereadIf(decided);
  }

  /**
   * Une réponse qui en décide d'autres vient de changer (`decides`) : le cerveau relit le
   * formulaire. Même plafond que les nouveaux relevés que la page provoque d'elle-même.
   */
  async function rereadIf(decided: boolean): Promise<void> {
    if (!decided || frozen || stopped || resurveys >= 5) return;
    resurveys += 1;
    await surveyAndFill();
  }

  /**
   * Mêmes questions, mais la page a remonté son formulaire (hydratation tardive) : ce que le
   * copilote y avait écrit a disparu. Il le réécrit — seulement ses propres écritures, seulement
   * si le contrôle est redevenu VIDE (une valeur que la personne y a mise n'est jamais touchée),
   * et pas plus de trois fois : une page qui efface tout sans fin, c'est à la personne de voir.
   */
  async function rewriteLost(): Promise<void> {
    if (frozen || stopped || rewrites >= 3) return;
    const lost = [...tracks.values()].filter((t) => {
      const el = t.written && t.field.surveyKey ? adapter.locate(t.field.surveyKey) : null;
      // Vidé par ELLE (case décochée, texte effacé) n'est pas « effacé par la page » : jamais réécrit.
      return el !== null && !touched.has(t.field.key) && !isEmpty(t.last) && isEmpty(readControl(el));
    });
    if (!lost.length) return;
    rewrites += 1;
    for (const t of lost) t.written = false;
    // Le dossier tel qu'il est MAINTENANT : ce que la personne a corrigé ou décoché entre-temps
    // ne doit pas revenir sous sa valeur d'avant.
    await fill((await api<RunView>("GET", "")).fields);
  }

  /** Le sort de chaque champ au moment du clic : des booléens, aucune valeur. */
  function outcomes(): FieldOutcome[] {
    return [...tracks.values()].map((t) => {
      const el = t.field.surveyKey ? adapter.locate(t.field.surveyKey) : null;
      const shown = el ? readControl(el) : null;
      return {
        key: t.field.key,
        written: t.written,
        verified: t.verified,
        finalSame: t.proposed === null || shown === null ? null : sameShown(shown, t.proposed),
        finalEmpty: shown === null ? null : isEmpty(shown),
        correctedIn: t.correctedIn,
      };
    });
  }

  async function submitted(confirmation: SubmittedBody["confirmation"]): Promise<void> {
    const kept = (await transport.stash()) ?? outcomes();
    marks.clear();
    await api("POST", "/submitted", { outcomes: kept, confirmation } satisfies SubmittedBody);
    transport.notify({ type: "changed" });
    stop();
  }

  function onPageEvent(e: PageEvent): void {
    if (stopped) return;
    if (e.type === "user_gesture") {
      // Elle agit dans le formulaire (elle vient peut-être d'avancer d'une étape) : le plafond des
      // nouveaux relevés ne vaut que contre une boucle que le copilote provoquerait seul.
      resurveys = 0;
      // Le champ qu'elle touche est à elle jusqu'à ce que sa correction soit partie.
      if (e.target) {
        for (const t of tracks.values()) {
          const el = t.field.surveyKey ? adapter.locate(t.field.surveyKey) : null;
          if (el && (el === e.target || el.contains(e.target) || (anchorOf(el)?.contains(e.target) ?? false))) touched.add(t.field.key);
        }
      }
      if (settle) clearTimeout(settle);
      settle = setTimeout(() => void serial(reconcile).catch(() => undefined), settleMs);
    } else if (e.type === "final_click") {
      // SON clic : dernière lecture de tous les contrôles, puis plus aucune écriture.
      frozen = true;
      if (settle) clearTimeout(settle);
      // La marque du clic part tout de suite, avant toute attente : la page peut se décharger
      // dans l'instant, et seule cette marque fera accepter la page de confirmation qui suit.
      void transport.stash(outcomes()).catch(() => undefined);
      void serial(async () => {
        await reconcile();
        await transport.stash(outcomes());
        await patch({ state: "unconfirmed" });
        transport.notify({ type: "changed" });
      }).catch(() => undefined);
    } else if (e.type === "errors") {
      // Le site a refusé l'envoi : retour à la relecture, la personne corrige. Son clic n'a
      // rien envoyé : sa marque tombe.
      frozen = false;
      void serial(async () => {
        await transport.stash(null);
        await patch({ state: "review" });
        transport.notify({ type: "changed" });
      }).catch(() => undefined);
    } else if (e.type === "confirmation") {
      if (e.afterClick) void serial(() => submitted({ url: e.url, text: e.text })).catch(() => undefined);
      else {
        // La page se dit confirmée, mais aucun clic n'a été observé : on ne l'affirme pas, le
        // panneau le demande (« As-tu bien envoyé ? »). Plus aucune écriture d'ici là.
        frozen = true;
        if (settle) clearTimeout(settle);
        void serial(async () => {
          await patch({ state: "unconfirmed" });
          transport.notify({ type: "changed" });
        }).catch(() => undefined);
      }
    } else if (e.type === "form_changed" && settled && !frozen) {
      const keys = (s: typeof survey): string => s.questions.filter((q) => q.visible).map((q) => q.key).join("\u0000");
      if (keys(adapter.survey()) !== keys(survey)) {
        if (resurveys >= 5) return;
        resurveys += 1;
        void serial(surveyAndFill).catch(() => undefined);
      } else void serial(rewriteLost).catch(() => undefined);
    }
  }

  function onCommand(command: AgentCommand): void {
    if (stopped) return;
    if (command.type === "show") {
      const f = tracks.get(command.key)?.field;
      const el = f?.surveyKey ? adapter.locate(f.surveyKey) : null;
      (el ? anchorOf(el) : null)?.scrollIntoView({ block: "center", behavior: "auto" });
      return;
    }
    // Le dossier a changé côté panneau (correction, « ok ») : la page suit.
    void serial(async () => {
      if (frozen) return;
      const view = await api<RunView>("GET", "");
      // Le panneau n'envoie « sync » qu'après un geste de la personne : une valeur du dossier
      // qui n'est plus celle de la page est SA correction, faite dans le panneau.
      let decided = false;
      for (const f of view.fields) {
        const t = tracks.get(f.key);
        if (t && reportable(f) && !sameShown(t.last, f.value)) {
          t.correctedIn = "panel";
          if (f.decides) decided = true;
        }
      }
      await fill(view.fields);
      await rereadIf(decided);
    }).catch(() => undefined);
  }

  function stop(): void {
    stopped = true;
    if (settle) clearTimeout(settle);
    cleanups.splice(0).forEach((f) => f());
  }

  /** Rend faux quand ce document ne sert aucun remplissage (pas un formulaire, ou pas admis). */
  async function start(): Promise<boolean> {
    const match = adapter.match();
    if (!match) return false;
    const hello = await transport.hello();
    if (!hello) return false;
    await attached(match);
    return true;
  }

  async function attached(match: NonNullable<ReturnType<Adapter["match"]>>): Promise<void> {
    const view = await api<RunView>("GET", "");
    if (TERMINAL_STATES.includes(view.run.state)) return;
    if (match.stage === "confirmation") {
      // Une adresse de confirmation ne prouve rien (c'est l'auteur du lien qui la choisit) :
      // l'envoi n'est marqué que si SON clic a été observé — l'état l'a dit, ou la marque
      // laissée au clic est là (la page s'est déchargée avant que l'état ne parte).
      const clicked = view.run.state === "unconfirmed" || (view.run.state === "review" && (await transport.stash()) !== null);
      if (clicked) {
        await submitted({ url: location.href, text: (document.querySelector("main") ?? document.body).innerText.replace(/\s+/g, " ").trim().slice(0, 300) });
      }
      return;
    }
    if (match.stage === "closed" || match.stage === "login") {
      await patch({ state: "blocked", blockedReason: match.stage === "closed" ? "posting_closed" : "login_required" });
      transport.notify({ type: "changed" });
      // Connexion : c'est la personne qui se connecte — rien n'est relevé ni écrit ici. Dès que
      // la page montre autre chose (le formulaire, une étape du compte), le remplissage reprend seul.
      if (match.stage === "login") awaitLogin();
      return;
    }
    cleanups.push(adapter.watch(onPageEvent), transport.onCommand(onCommand));
    if (view.run.state === "unconfirmed") {
      // Elle a cliqué, la confirmation n'a pas été vue : jamais de nouvelle écriture (spec § 6.3).
      frozen = true;
      return;
    }
    if (match.stage === "posting") {
      await patch({ state: "opening", provider: adapter.id });
      return;
    }
    await patch({ state: "reading", provider: adapter.id, ...(match.formUrl ? { formUrl: match.formUrl } : {}) });
    if (!(await adapter.ready())) {
      await patch({ state: "blocked", blockedReason: "no_form" });
      return;
    }
    await serial(surveyAndFill);
    settled = true;
    // Ce que ces premières écritures ont fait apparaître (bloc révélé par une réponse) a changé
    // le formulaire pendant qu'elles couraient — donc sans être regardé : on le regarde ici.
    onPageEvent({ type: "form_changed" });
  }

  /** Observe la page de connexion, sans y toucher, jusqu'à ce qu'elle laisse place à la suite. */
  function awaitLogin(): void {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const done = (): void => {
      observer.disconnect();
      if (timer) clearTimeout(timer);
    };
    const check = (): void => {
      timer = null;
      if (stopped) return done();
      const next = adapter.match();
      if (!next || next.stage === "login") return;
      done();
      void attached(next).catch(() => undefined);
    };
    // Regroupé sur 400 ms ; sans requestAnimationFrame (inerte dans un onglet caché).
    const observer = new MutationObserver(() => {
      timer ??= setTimeout(check, 400);
    });
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden", "style", "class"] });
    cleanups.push(done);
  }

  function anchor(key: string): Element | null {
    const surveyKey = tracks.get(key)?.field.surveyKey;
    const el = surveyKey ? adapter.locate(surveyKey) : null;
    return el ? anchorOf(el) : null;
  }

  return { start, anchor, stop };
}
