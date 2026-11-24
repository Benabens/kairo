"use client";

/**
 * La fiche d'une offre : son contenu et ses actions, les mêmes dans la fenêtre (modale, clic simple
 * sur une offre) et sur la page de l'offre (`/offres/<id>`, nouvel onglet, lien partagé, rechargement).
 *
 * Ordre de lecture (refonte du 21/10) : le titre, puis l'entreprise et le lieu, puis l'état de
 * l'offre hors d'elle (retirée, en process, déjà postulé) ; à droite, la note, les propriétés et
 * les actions, qui restent à l'écran pendant qu'on lit l'annonce ; au téléphone, le titre d'abord,
 * puis la note et les actions, puis le reste. Le texte de l'annonce est rendu (titres, listes,
 * gras, liens) sans jamais insérer ni exécuter le HTML de l'employeur (`lib/annonce-text.ts`).
 */
import Link from "next/link";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ApplyCloud } from "./apply-cloud";
import { venueOf } from "@/lib/user";
import { ApplyDossier } from "./apply-dossier";
import { EligibilitySection, FitQualifications } from "./eligibility-section";
import { Icon } from "@/components/ui/icons";
import { ResearchSection } from "./research-section";
import { MoreMenu } from "./more-menu";
import { TimelineSection } from "./timeline-section";
import { canLinkNetwork, OfferNetwork } from "./offer-network";
import { AgedCopyNotice, CompanyProcessLine, ProcessConfirm, RetiredNotice, useOfferExpiry } from "./offer-state";
import { localToday, processOf } from "@/lib/company-process";
import { reapplyQuestion, standingOf } from "@/lib/company-history";
import { entreprisesHref } from "@/lib/company-book";
import { CompanyHistoryLine } from "@/components/history/company-history";
import { ApplyQueuePanel } from "@/components/history/apply-queue";
import { useAdaptedOffers } from "@/components/cv/use-adapted";
import { ACTION_LABELS, dryRunCommand, ficheActions, type ActionId } from "@/lib/actions";
import { PairExtension } from "@/components/copilot/pair-extension";
import { OfficialForm } from "@/components/modal/official-form";
import { AnnonceText } from "@/components/ui/annonce-text";
import { Tile } from "@/components/ui/atoms";
import { AGGREGATOR_LABELS, aggregatorOf, loginFirst, platformOfOffer } from "@/lib/ats";
import { copilotReady, openInCopilot, RULES_SEEDED_NOTE } from "@/lib/copilot-client";
import { fetchOfficialForm } from "@/lib/data-actions";
import { nothingToOpen } from "@/lib/official-form";
import { leaveOverlay } from "@/lib/offer-nav";
import { takeFicheAction } from "@/lib/fiche-intent";
import { offerHref, opensElsewhere } from "@/lib/offer-route";
import type { OfferExpiry } from "@/lib/offer-health";
import { presentedOfferFacts } from "@/lib/offer-presentation";
import {
  isProvisionalScore,
  KANBAN_COLUMNS,
  KIND_LABELS,
  SCORE_TIERS,
  scoreColorVar,
  scoreReasonText,
  sourceLabel,
  SPACE_LABELS,
} from "@/lib/constants";
import { cityOf } from "@/lib/inbox";
import { KANBAN_OF_STEP, STEP_LABELS, currentStepOf } from "@/lib/timeline";
import {
  daysSince,
  deadlineInfo,
  formatDateShort,
  formatRelative,
  formatSalary,
} from "@/lib/format";
import { selectHistoryIndex, useAppState, useAppStore } from "@/lib/store";
import type { ActivityType, ApplicationStatus, OpportunityWithApplication } from "@/lib/types";
import { LevierFromOffer } from "@/components/leviers/levier-from-offer";

/** « Préparer l'entretien » (Mon CV) : dès qu'une réponse est arrivée, jusqu'à l'offre. */
const PREP_STATUSES = new Set<ApplicationStatus>(["replied", "interview", "offer"]);

/** Le journal d'activité hérité ne montre plus d'empreinte technique (« hash 319e57… »). */
function activityText(content: string): string {
  return content.replace(/\s*\(hash [0-9a-f]+\)/i, "").replace(/ — prêt pour l'exécuteur local\./, ".");
}

const ACTIVITY_TITLE: Record<ActivityType, string> = {
  email_sent: "Email envoyé",
  reply: "Réponse reçue",
  status_change: "Statut modifié",
  note: "Note",
};

const HORIZON_GLYPH = (
  <svg className="glyph" width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <line x1="4" y1="16.5" x2="20" y2="16.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    <circle cx="12" cy="9" r="3.2" fill="currentColor" />
  </svg>
);

function ago(iso: string | null): string {
  if (!iso) return "—";
  const d = daysSince(iso);
  return d <= 0 ? "auj." : `${d} j`;
}

/** Où vit l'offre, dans les mots du glossaire : un signal (pas trié) ou une candidature. */
export function ficheContext(opp: OpportunityWithApplication): string {
  return opp.application ? "Candidature" : "Offre";
}

/** Copier l'adresse de la fiche : l'outil de l'en-tête (l'annonce d'origine est une puce de la fiche). */
export function FicheTools({ opp }: { opp: OpportunityWithApplication }) {
  function copyLink(): void {
    const url = `${window.location.origin}${offerHref(opp.id)}`;
    void navigator.clipboard.writeText(url).then(
      () => toast.success("Lien de la fiche copié"),
      () => toast(`Lien de la fiche : ${url}`),
    );
  }
  return (
    <>
      <button type="button" className="iconbtn" onClick={copyLink} aria-label="Copier le lien de la fiche" title="Copier le lien de la fiche">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7" />
          <path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7" />
        </svg>
      </button>
      {/* L'annonce d'origine : la puce « Voir l'annonce » de la fiche (proposition AIApply, 25/10). */}
    </>
  );
}

export function OfferFiche({
  opp,
  open,
  variant,
  titleId,
  onClose,
  initialExpiry,
}: {
  opp: OpportunityWithApplication;
  /** La fiche est à l'écran (la modale se ferme en gardant son contenu le temps du fondu). */
  open: boolean;
  variant: "modal" | "page";
  titleId: string;
  /** Après « Ignorer », « Wishlist », « Archiver » : la fenêtre se ferme ; la page reste. */
  onClose: () => void;
  /** Lue par le serveur avec la page : pas d'attente pour le bandeau « Retirée ». */
  initialExpiry?: OfferExpiry | null;
}) {
  const store = useAppStore();
  // Offres au PDF adapté (Mon CV adapté) : le bouton dit « CV adapté à cette offre ».
  const adapted = useAdaptedOffers();
  const state = useAppState();
  const router = useRouter();

  const [notes, setNotes] = useState("");
  // Sélecteur d'étape du Parcours et liaison au Réseau : ouverts à la demande (actions).
  const [stepPicker, setStepPicker] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [pairOpen, setPairOpen] = useState(false);
  /** « Candidater avec le copilote » est en cours : un second clic ne crée pas un second remplissage. */
  const copilotBusy = useRef(false);
  // Demande « va au champ à régler » adressée au dossier (compteur : un 2e clic rejoue).
  const [focusRequest, setFocusRequest] = useState(0);
  // « En process » dans l'entreprise (126) : formulaire ouvert par le menu « Plus » (compteur),
  // question avant le copilote, et la réponse « Préparer quand même » pour le prochain envoi.
  const [processEdit, setProcessEdit] = useState(0);
  const [processAsk, setProcessAsk] = useState<{ message?: string } | null>(null);
  const processConfirmed = useRef(false);
  // Délai de recandidature pas écoulé, ou règle de saison avec une candidature déjà partie
  // (historique par entreprise, 150-151) : la question avant le copilote, jamais un blocage.
  const [reapplyAsk, setReapplyAsk] = useState<{ message: string } | null>(null);
  const reapplyConfirmed = useRef(false);
  const [dryRunRequest, setDryRunRequest] = useState(0);
  // Carte suivie : le texte de l'annonce se lit à la demande (replié en bas de la fiche).
  const [annonceOpen, setAnnonceOpen] = useState(false);
  // Le pli est visé (survol, focus) : le texte part avant le clic, et s'ouvre déjà là.
  const [annonceWanted, setAnnonceWanted] = useState(false);
  useEffect(() => {
    if (open) setNotes(opp.application?.notes ?? "");
    setStepPicker(false);
    setLinkOpen(false);
    setFocusRequest(0);
    setProcessEdit(0);
    setProcessAsk(null);
    processConfirmed.current = false;
    setReapplyAsk(null);
    reapplyConfirmed.current = false;
    setAnnonceOpen(false);
    setAnnonceWanted(false);
  }, [open, opp.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Annonce retirée (passe de nuit, 125) : lue à l'ouverture ; le copilote ne la prépare plus.
  const expiry = useOfferExpiry(open ? opp.id : null, initialExpiry);

  // Texte de l'annonce : absent du snapshot initial (trop lourd), chargé à l'ouverture de la
  // fiche (signal) ou du pli « Texte de l'annonce » (candidature) — dès qu'il est visé, avant le
  // clic — et mis en cache par le store.
  const tracked = opp.application !== null;
  const [descriptionFailed, setDescriptionFailed] = useState(false);
  const descriptionId = open && opp.description === null && (!tracked || annonceOpen || annonceWanted) ? opp.id : null;
  useEffect(() => {
    if (!descriptionId) return;
    let cancelled = false;
    setDescriptionFailed(false);
    store.loadDescription(descriptionId).then((ok) => {
      if (!cancelled && !ok) setDescriptionFailed(true);
    });
    return () => {
      cancelled = true;
    };
  }, [descriptionId, store]);

  // Éligibilité du compte : lue à l'ouverture (signal ou carte suivie), gardée par le store.
  const eligibilityId = open && opp.eligibility === undefined ? opp.id : null;
  useEffect(() => {
    if (eligibilityId) void store.loadEligibility(eligibilityId);
  }, [eligibilityId, store]);

  const app = opp.application;
  const sc = scoreColorVar(opp.score);
  // Score de REPLI (heuristique titre + société) : dit en clair, jamais
  // présenté comme une évaluation de l'annonce.
  const provisional = isProvisionalScore(opp);
  const presented = presentedOfferFacts(opp);
  const reason = scoreReasonText(presented.reason);
  const dl = opp.deadline ? deadlineInfo(opp.deadline) : null;
  const salary = formatSalary(opp.salaryMin, opp.salaryMax, opp.currency);
  const activities = app ? state.activities[app.id] ?? [] : [];

  const events = app ? state.events[app.id] ?? [] : [];
  const step = app ? currentStepOf(app, events) : null;
  const stepCol = step ? KANBAN_COLUMNS.find((c) => c.statuses.includes(KANBAN_OF_STEP[step])) : undefined;
  const stepColor = stepCol?.colorVar ?? "var(--st-archived)";
  const cloud = venueOf(state) === "cloud";
  const ficheActs = ficheActions(opp, app, events, { canLinkNetwork: canLinkNetwork(state, opp), cloud });
  // Une offre retirée ne s'ouvre plus dans le copilote : le bandeau dit pourquoi.
  const actions = expiry ? { ...ficheActs, copilot: false } : ficheActs;
  const process = processOf(opp.company, state.companyProcesses);
  const place = opp.remote || presented.location.trim() ? cityOf({ ...opp, location: presented.location }) : "";
  const Title = variant === "page" ? "h1" : "h2";

  /**
   * Quitter la fiche pour un autre écran (Chemins, Mon CV). Dans la fenêtre, l'adresse de l'offre
   * est remplacée par celle de l'écran (pas de retour arrière qui courrait contre la navigation) ;
   * sur la page de l'offre, une navigation ordinaire (le retour y ramène).
   */
  const leaving = variant === "modal";
  function leaveFiche(): void {
    if (!leaving) return;
    leaveOverlay();
    onClose();
  }

  function like() {
    const oppId = opp.id;
    const company = opp.company;
    onClose();
    store.follow(oppId);
    toast(`${company} ajouté à la Wishlist`, {
      action: { label: "Annuler", onClick: () => store.restoreToInbox(oppId, "saved") },
    });
  }
  function skip() {
    const oppId = opp.id;
    onClose();
    store.ignore(oppId);
    toast("Signal ignoré", {
      action: { label: "Annuler", onClick: () => store.restoreToInbox(oppId, "ignored") },
    });
  }
  function archive() {
    if (!app) return;
    const oppId = opp.id;
    const prev: ApplicationStatus = app.status;
    store.setStatus(oppId, "rejected");
    onClose();
    toast(`${opp.company} archivé`, {
      action: { label: "Annuler", onClick: () => store.setStatus(oppId, prev) },
    });
  }
  function updateNotes(value: string) {
    setNotes(value);
    if (tracked) store.saveNotes(opp.id, value);
  }

  function run(id: ActionId) {
    const oppId = opp.id;
    const company = opp.company;
    switch (id) {
      case "wishlist":
        return like();
      case "ignore":
        return skip();
      case "prepare":
        store.queueApply(oppId);
        toast(`${company} · dossier en préparation : il apparaîtra dans la fiche`);
        return;
      case "applied":
      case "applied_elsewhere":
        store.appliedElsewhere(oppId);
        toast(`${company} · candidature notée comme envoyée aujourd'hui`);
        return;
      case "complete":
      case "show_local":
        // Le dossier calcule le champ visé : éditeur ouvert, ou champ « local » montré et expliqué.
        setFocusRequest((n) => n + 1);
        return;
      case "copy_dry_run": {
        if (!app) return;
        const cmd = dryRunCommand(app.id);
        void navigator.clipboard.writeText(cmd).then(
          () => toast.success("Commande copiée : colle-la dans le Terminal de ton Mac. Rien n'est envoyé."),
          () => toast(`À lancer dans le Terminal de ton Mac : ${cmd}`),
        );
        return;
      }
      case "open_copilot": {
        if (copilotBusy.current) return;
        // Déjà en process dans l'entreprise (126) : la question d'abord, jamais en silence.
        if (processOf(company, state.companyProcesses) && !processConfirmed.current) {
          setProcessAsk({});
          return;
        }
        // Trop tôt pour repostuler (délai de l'annonce ou le sien), ou une candidature par saison : la question d'abord.
        const day = localToday();
        const standing = standingOf(company, oppId, selectHistoryIndex(state), state.postingRules[oppId], { title: opp.title, kind: opp.kind });
        const tooEarly = standing ? reapplyQuestion(standing, day) : null;
        if (tooEarly && !reapplyConfirmed.current) {
          setReapplyAsk({ message: tooEarly });
          return;
        }
        const confirmInProcess = processConfirmed.current;
        processConfirmed.current = false;
        const confirmReapply = reapplyConfirmed.current;
        reapplyConfirmed.current = false;
        // Tout de suite : le clic a été pris (l'extension est cherchée, puis le remplissage créé).
        copilotBusy.current = true;
        const pending = toast.loading(`${company} · préparation du copilote…`);
        // Le résultat REMPLACE ce toast d'attente (même identifiant). Le fermer puis en ouvrir un
        // autre ne marche pas quand la réponse arrive dans l'instant — sans extension, justement :
        // l'attente restait affichée pour toujours et masquait le message (série du 13/10, point 15).
        // Un type explicite (réussite / échec) : sans lui le toast garderait son état « en attente »
        // — la roue qui tourne, et aucune fermeture automatique.
        const done = (message: string): void => void toast.success(message, { id: pending });
        const failed = (message: string, help?: { label: string; url: string }): void => {
          // Avec une action (« Guide d'installation », « Comment la recharger ») : le temps de la lire et de cliquer.
          toast.error(message, { id: pending, ...(help ? { duration: 12_000, action: { label: help.label, onClick: () => window.open(help.url, "_blank", "noopener,noreferrer") } } : {}) });
        };
        // Eightfold, Workday, Oracle : le site demande un compte candidat avant le formulaire.
        const gated = loginFirst(platformOfOffer(opp));
        void (async () => {
          // L'extension d'abord : sans elle rien n'est créé, pas même la candidature d'une offre
          // pas encore suivie (elle ne part pas en Wishlist pour rien).
          const ready = await copilotReady();
          if (!ready.ok) {
            // L'extension est là mais pas connectée à ce compte : le code est proposé ici même.
            if (ready.signedOut) setPairOpen(true);
            return failed(ready.message, ready.help);
          }
          // Offre pas encore suivie : la candidature se crée maintenant (Wishlist), puis s'ouvre.
          const fresh = !app;
          if (fresh) store.follow(oppId);
          const target = app?.id ?? store.getState().applications[oppId]?.id;
          if (!target) return failed("Cette offre n'a pas pu être ajoutée à ta Wishlist. Réessaie dans un instant.");
          // Offre vue sur un agrégateur dont on ne connaît pas le formulaire officiel : le copilote
          // n'aurait rien à remplir là-bas. La candidature existe, la fiche montre « Formulaire
          // officiel » ; rien n'est ouvert tant que l'adresse manque (série du 13/10, point 14).
          const aggregator = aggregatorOf(opp.url);
          if (aggregator && nothingToOpen(opp, await fetchOfficialForm(target, opp.id))) {
            window.setTimeout(() => document.getElementById("formulaire-officiel")?.scrollIntoView({ behavior: "smooth", block: "center" }), 600);
            return failed(`${company} · cette offre vient de ${AGGREGATOR_LABELS[aggregator]}, où le copilote ne remplit rien. Indique la page de candidature de l'employeur dans « Formulaire officiel », dans cette fiche.`);
          }
          const r = await openInCopilot(target, undefined, { fresh, extensionId: ready.extensionId, confirmInProcess, confirmReapply });
          if (!r.ok) {
            if (r.signedOut) setPairOpen(true);
            // Le serveur sait un process que cette fiche ignorait (autre onglet) : la question, ici.
            if (r.inProcess) {
              toast.dismiss(pending);
              setProcessAsk({ message: r.message });
              return;
            }
            // Le serveur voit un délai que la fiche ignorait (annonce lue entre-temps) : la question, ici.
            if (r.reapply) {
              toast.dismiss(pending);
              setReapplyAsk({ message: r.message });
              return;
            }
            // Extension muette, trop ancienne… : l'action mène là où ça se règle (guide de l'app, fiche du store).
            return failed(r.message, r.help);
          }
          done(
            r.generic
              ? // Plateforme que Kairo ne connaît pas : c'est la personne qui mène l'onglet jusqu'au formulaire.
                gated
                ? `${company} · annonce ouverte. Ce site demande une connexion : connecte-toi toi-même (Kairo ne le fait jamais à ta place), va jusqu'au formulaire, puis clique l'icône Kairo.`
                : `${company} · annonce ouverte. Va jusqu'au formulaire de candidature, puis clique l'icône Kairo : il remplit ce qu'il reconnaît.`
              : r.resumed
                ? `${company} · remplissage repris dans le copilote, là où tu l'avais laissé.`
                : `${company} · formulaire ouvert dans le copilote. Relis, puis envoie toi-même.`,
          );
          // Ses règles viennent d'être écrites (première ouverture, ou nouveau type de case) — un réglage qu'on n'a pas vu n'est pas un choix.
          if (r.rulesSeeded) toast(RULES_SEEDED_NOTE);
        })()
          .catch(() => failed("Le copilote n'a pas pu être ouvert. Réessaie dans un instant."))
          .finally(() => {
            copilotBusy.current = false;
          });
        return;
      }
      case "connect_copilot":
        setPairOpen(true);
        requestAnimationFrame(() => document.getElementById("copilote-fiche")?.scrollIntoView({ block: "center", behavior: "smooth" }));
        return;
      case "cloud_dry_run":
        // Le bloc « Essai et envoi » lance l'essai et vient à l'écran : c'est là que le résultat s'affiche.
        setDryRunRequest((n) => n + 1);
        return;
      case "validate":
        void store.approveDossier(oppId).then(() => toast(`${company} · dossier validé`));
        return;
      case "note_step":
        setStepPicker(true);
        requestAnimationFrame(() => document.getElementById("parcours")?.scrollIntoView({ block: "center", behavior: "smooth" }));
        return;
      case "archive":
        return archive();
      case "abandon_dossier": {
        const before = store.rejectDossier(oppId);
        toast(`${company} · dossier abandonné`, before ? { action: { label: "Annuler", onClick: () => store.restoreApplication(before) } } : undefined);
        return;
      }
      case "link_network":
        setLinkOpen(true);
        return;
      case "find_contact": {
        // Réseau › Chemins : qui peut t'ouvrir une porte ici ; l'offre donne au brouillon son intitulé et l'étape.
        const href = `/reseau/chemins?${new URLSearchParams({ entreprise: company, offre: oppId }).toString()}`;
        leaveFiche();
        if (leaving) router.replace(href);
        else router.push(href);
        return;
      }
    }
  }

  // « Postuler » depuis une liste (lib/fiche-intent.ts) : la fiche qui s'ouvre lance l'action demandée,
  // avec toutes ses questions d'abord (en process, trop tôt, extension, agrégateur). Une fois par ouverture.
  const runRef = useRef(run);
  useEffect(() => {
    runRef.current = run;
  });
  useEffect(() => {
    if (!open) return;
    const asked = takeFicheAction(opp.id);
    if (!asked || (asked === "open_copilot" && !actions.copilot)) return;
    runRef.current(asked);
  }, [open, opp.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const description =
    opp.description === null ? (
      <p className="block-empty" role="status">
        {descriptionFailed ? (
          <>
            Description indisponible.{" "}
            <button type="button" className="tlink-btn" onClick={() => void store.loadDescription(opp.id)}>Réessayer</button>
          </>
        ) : (
          "Chargement de la description…"
        )}
      </p>
    ) : (
      <AnnonceText text={opp.description} />
    );

  // Badge d'adéquation (« 92/100 | Perfect fit » de la référence) : la note et son palier, en mots.
  const tierLabel = opp.score === null ? "Pas encore notée" : opp.score <= 0 ? "Écartée par les règles" : (SCORE_TIERS.find((t) => opp.score! >= t.min)?.label ?? "Faible");
  const deadlineChip = opp.deadline ? `${formatDateShort(opp.deadline)} · ${dl!.label}` : opp.startsAt ? `Début ${formatDateShort(opp.startsAt)}` : null;

  return (
    <>
      <header className="m-headline fit-head">
        <div className="fit-id">
          <Tile company={opp.company} size={38} className="fit-logo" />
          <div className="fit-name">
            <Title id={titleId} className="m-title">{opp.title}</Title>
            {/* L'entreprise vit sous le titre (choix de Ben, labo épure) : lien vers la page Entreprises. */}
            <p className="m-org">
              <Link
                className="m-co m-org-link"
                href={entreprisesHref(opp.company)}
                replace={leaving}
                onClick={(e) => {
                  if (!opensElsewhere(e)) leaveFiche();
                }}
                title={`Toutes tes candidatures chez ${opp.company}`}
              >
                {opp.company}
              </Link>
            </p>
          </div>
        </div>

        {/* Les puces de la référence (salaire, niveau, lieu, « View Job ») : ce que Kairo sait de l'offre. */}
        <ul className="fit-chips" aria-label="L'offre en bref">
          {salary ? (
            <li className="fit-chip"><Icon name="money" size={15} />{salary}</li>
          ) : null}
          <li className="fit-chip"><Icon name="level" size={15} />{KIND_LABELS[opp.kind]}</li>
          {place || presented.location ? (
            <li className="fit-chip"><Icon name="pin" size={15} />{opp.remote ? `${presented.location || place} (Remote)` : presented.location || place}</li>
          ) : null}
          {deadlineChip ? (
            <li className={`fit-chip${dl && dl.urgent ? (dl.overdue ? " danger" : " warn") : ""}`}><Icon name="flag" size={15} />{deadlineChip}</li>
          ) : null}
          {opp.url ? (
            <li>
              <a className="fit-chip fit-chip-link" href={opp.url} target="_blank" rel="noreferrer">
                <Icon name="external" size={15} />
                Voir l&apos;annonce<span className="sr-only"> (nouvel onglet)</span>
              </a>
            </li>
          ) : null}
        </ul>

        <p className="fit-badge" style={{ "--sc": sc } as CSSProperties}>
          <Icon name="check-circle" size={16} />
          <b>{opp.score ?? "—"}/100</b>
          <span className="fit-bar" aria-hidden="true" />
          {provisional ? <span title="Repli heuristique (titre et entreprise), pas encore évalué par l'IA">{tierLabel} · provisoire</span> : tierLabel}
        </p>

        <div className="m-actions fit-actions">
          {actions.primary ? (
            <button className="btn btn-primary btn-pill" onClick={() => run(actions.primary!)}>
              {ACTION_LABELS[actions.primary]}
            </button>
          ) : null}
          {actions.copilot ? (
            <button className="btn btn-go btn-pill" onClick={() => run("open_copilot")}>
              {ACTION_LABELS.open_copilot}
            </button>
          ) : null}
          <Link
            className="btn btn-ghost btn-pill"
            href={`/cv/offre/${opp.id}`}
            replace={leaving}
            onClick={(e) => {
              if (!opensElsewhere(e)) leaveFiche();
            }}
          >
            {adapted.has(opp.id) ? "CV adapté à cette offre" : "Adapter mon CV à cette offre"}
          </Link>
          {app && PREP_STATUSES.has(app.status) ? (
            <Link
              className="btn btn-ghost btn-pill"
              href={`/cv/entretien/${app.id}`}
              replace={leaving}
              onClick={(e) => {
                if (!opensElsewhere(e)) leaveFiche();
              }}
            >
              Préparer l&apos;entretien
            </Link>
          ) : null}
          <LevierFromOffer opp={opp} replace={leaving} onLeave={leaveFiche} />
          {actions.secondary ? (
            <button className={actions.secondary === "ignore" ? "btn-text danger" : "btn btn-ghost btn-pill"} onClick={() => run(actions.secondary!)}>
              {ACTION_LABELS[actions.secondary]}
            </button>
          ) : null}
          <MoreMenu
            items={[
              ...actions.more.map((id) => ({
                id,
                label: ACTION_LABELS[id],
                danger: id === "abandon_dossier" || id === "archive",
                onSelect: () => run(id),
              })),
              {
                id: "company_process",
                label: process ? "Modifier « en process »" : `Je suis en process chez ${opp.company}`,
                onSelect: () => setProcessEdit((n) => n + 1),
              },
            ]}
          />
        </div>
        {processAsk ? (
          <ProcessConfirm
            process={process}
            message={processAsk.message}
            onConfirm={() => {
              processConfirmed.current = true;
              setProcessAsk(null);
              run("open_copilot");
            }}
            onCancel={() => setProcessAsk(null)}
          />
        ) : null}
        {reapplyAsk ? (
          <ProcessConfirm
            process={null}
            message={reapplyAsk.message}
            onConfirm={() => {
              // La réponse « en process », s'il y en a eu une, tient toujours : elle n'est lue qu'à l'ouverture.
              reapplyConfirmed.current = true;
              setReapplyAsk(null);
              run("open_copilot");
            }}
            onCancel={() => {
              setReapplyAsk(null);
              processConfirmed.current = false;
            }}
          />
        ) : null}

        <CompanyProcessLine company={opp.company} editRequest={processEdit} />
        <CompanyHistoryLine opp={opp} />
        <ApplyQueuePanel opp={opp} />
        {expiry ? <RetiredNotice expiry={expiry} /> : expiry === null ? <AgedCopyNotice opp={opp} /> : null}
      </header>

      {/* La colonne grise de la référence : pourquoi cette note, puis les exigences de l'annonce
          comparées à ton profil (« Key Matches » / « Key Gaps »). Collante pendant la lecture. */}
      <aside className="m-meta fit-aside" aria-label="Pourquoi cette note">
        <div className="m-meta-in">
          <section className="fit-why" aria-labelledby={`${titleId}-why`}>
            <h3 id={`${titleId}-why`}>
              {HORIZON_GLYPH}
              {provisional ? "Pourquoi ce score · provisoire" : "Pourquoi ce score"}
            </h3>
            <p>{reason}</p>
            {provisional ? (
              <p className="prov-note">
                Score de repli calculé sur le titre et l&apos;entreprise (IA indisponible au
                scan) — pas une évaluation de l&apos;annonce. Renoté au prochain rattrapage.
              </p>
            ) : null}
          </section>
          {/* Programme de recherche : son éligibilité dit « Éligible / À vérifier / Non éligible »
              avec la phrase de sa page (CONTEXT.md), pas les exigences d'une annonce. */}
          {opp.kind === "research_program" ? (
            opp.eligibility ? <EligibilitySection eligibility={opp.eligibility} research /> : null
          ) : (
            <FitQualifications eligibility={opp.eligibility} />
          )}
        </div>
      </aside>

      <div className="m-main">
        {opp.kind === "research_program" ? <ResearchSection opp={opp} /> : null}
        {/* « Summary » de la référence : les faits de l'offre, une ligne chacun. */}
        <section className="m-sect fit-summary" aria-labelledby={`${titleId}-sum`}>
          <h3 id={`${titleId}-sum`}>En bref</h3>
          <dl className="m-props">
            {step && (
              <div className="m-prop">
                <dt>Étape</dt>
                <dd className="val">
                  <span className="st-label">
                    <span className="st-dot" style={{ "--st": stepColor } as CSSProperties} />
                    {STEP_LABELS[step]}
                  </span>
                </dd>
              </div>
            )}
            <div className="m-prop">
              <dt>{!opp.deadline && opp.startsAt ? "Événement" : "Date limite"}</dt>
              <dd className={`val${dl && dl.urgent ? (dl.overdue ? " danger" : " warn") : ""}`}>
                {opp.deadline
                  ? `${formatDateShort(opp.deadline)} · ${dl!.label}`
                  : opp.startsAt
                    ? `${formatDateShort(opp.startsAt)}${opp.endsAt && opp.endsAt !== opp.startsAt ? ` → ${formatDateShort(opp.endsAt)}` : ""}`
                    : "Rolling"}
              </dd>
            </div>
            <div className="m-prop">
              <dt>Espace</dt>
              <dd className="val">{SPACE_LABELS[opp.space]}</dd>
            </div>
            <div className="m-prop">
              <dt>Source</dt>
              <dd className="val">{sourceLabel(opp.source)}</dd>
            </div>
            <div className="m-prop">
              <dt>Publiée</dt>
              <dd className="val" title={formatDateShort(opp.postedAt)}>{formatRelative(opp.postedAt)}</dd>
            </div>
            {tracked ? (
              <div className="m-prop">
                <dt>Dans l&apos;étape</dt>
                <dd className="val">{ago(app!.lastContactAt ?? app!.appliedAt ?? opp.scrapedAt)}</dd>
              </div>
            ) : null}
          </dl>
        </section>

        {pairOpen ? (
          <div className="m-sect" id="copilote-fiche">
            <h3>Connecter l&apos;extension du copilote</h3>
            <PairExtension />
            <button type="button" className="tlink-btn" onClick={() => setPairOpen(false)}>Fermer</button>
          </div>
        ) : null}
        {/* Offre vue sur un agrégateur, pas encore envoyée : où candidater pour de bon. */}
        {app && actions.copilot ? <OfficialForm opp={opp} app={app} /> : null}
        <OfferNetwork opp={opp} linkOpen={linkOpen} onLinkClose={() => setLinkOpen(false)} />
        <ApplyDossier opp={opp} app={app} focusRequest={focusRequest} />
        {cloud && app ? <ApplyCloud opp={opp} app={app} dryRunRequest={dryRunRequest} onCopilot={actions.copilot ? () => run("open_copilot") : undefined} /> : null}

        {!tracked ? (
          <section className="m-sect m-annonce" aria-labelledby={`${titleId}-desc`}>
            <h3 id={`${titleId}-desc`}>Description</h3>
            {description}
          </section>
        ) : null}

        {tracked ? (
          <TimelineSection opp={opp} app={app!} pickerOpen={stepPicker} onPickerOpen={setStepPicker} />
        ) : null}
        {tracked && activities.length > 0 ? (
          // Journal hérité (avant la timeline #61) : replié, le Parcours fait foi.
          <details className="m-sect m-journal">
            <summary>Journal <span className="dim">{activities.length}</span></summary>
            <div className="timeline">
              {activities.map((a) => (
                <div key={a.id} className="tl-event">
                  <b>{ACTIVITY_TITLE[a.type]}</b>
                  <time dateTime={a.createdAt}>{formatRelative(a.createdAt)}</time>
                  {a.content ? <p>{activityText(a.content)}</p> : null}
                </div>
              ))}
            </div>
          </details>
        ) : null}

        <div className="m-sect">
          <h3>Notes</h3>
          {tracked ? (
            <textarea
              className="notes"
              aria-label="Notes sur l'offre"
              placeholder="Une note, un contact, un angle d'attaque…"
              value={notes}
              onChange={(e) => updateNotes(e.target.value)}
            />
          ) : (
            // Une note ne vit que sur une candidature : sur un signal, la saisie serait perdue.
            <p className="block-empty">Les notes se gardent sur une candidature : ajoute l&apos;offre à la Wishlist pour en écrire une.</p>
          )}
        </div>

        {tracked ? (
          // Candidature : le texte de l'annonce reste à portée, replié (lu à l'ouverture du pli).
          <details
            className="m-sect m-journal m-annonce"
            open={annonceOpen}
            onToggle={(e) => {
              const isOpen = e.currentTarget.open;
              setAnnonceOpen(isOpen);
              // Refermé : la prochaine ouverture relance la lecture si elle avait échoué.
              if (!isOpen) setAnnonceWanted(false);
            }}
          >
            <summary onPointerEnter={() => setAnnonceWanted(true)} onFocus={() => setAnnonceWanted(true)}>
              Texte de l&apos;annonce
            </summary>
            {annonceOpen ? description : null}
          </details>
        ) : null}
      </div>
    </>
  );
}
