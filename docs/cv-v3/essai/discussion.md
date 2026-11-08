# Essai réel de la Discussion (03/11, local) : ligne NanoSynex

Base de répétition et PostgREST locaux (jamais la prod), vrai worker (`llm_worker.run_job`, job `cv_chat`), vraie CLI `claude` sur l'abonnement du propriétaire (modèle `claude-haiku-5-5`). Les messages « Toi » sont des phrases reprises mot pour mot de ta note `CV/NanoSynex — dossier.md` (partie « Faits validés » seulement). L'ajout « depuis Claude » est passé par le vrai outil MCP `ajouter_a_la_ligne`, sous un jeton du compte propriétaire (RLS réelle).

Temps mesurés : jury (Crible + Barclays, trois juges en parallèle puis le chef, l'un après l'autre) 113 s ; tours de Discussion chat1 12.2 s, chat2 18.3 s, chat3 27.8 s, chat4 87.6 s.

## Tour 1 (12.2 s)

**Toi** : Deux LLM hors ligne via Ollama (Mistral 7B, Llama 3 8B) sur les Mac de la CEO, derrière un routeur (pour qu'ils travaillent ensemble sans saturer la machine) avec une mémoire commune dans Obsidian. Motif : RGPD et confidentialité des documents R&D / investisseurs.

**Kairo** : Le routeur et la mémoire partagée : c'est toi qui as choisi cette architecture et mis en place les deux modèles, ou tu l'as fait avec l'équipe ? Dis-moi ce que tu as décidé toi-même.

Fiche : 10 élément(s).

## Tour 2 (18.3 s)

**Toi** : Scripts Python qui trient ses mails Gmail et Outlook avec un classifieur LLM. Harmonisation, consolidation et nettoyage des données d'expériences (Python/pandas).

**Kairo** : Qu'est-ce que ça a donné concrètement, et comment as-tu vérifié que rien ne sortait des Mac ?

Fiche : 11 élément(s).

## Tour 3 (27.8 s)

**Toi** : Pas de contrat, pas de stage, non rémunéré, à distance, pour la CEO uniquement. 2024, environ 3 mois.

**Kairo** : Combien de mails ton classifieur a-t-il triés, et est-ce que ça a changé quelque chose concrètement pour la CEO ?

Fiche : 18 élément(s).

## Tour 4 (87.6 s)

**Ajouté depuis Claude** : Analyse d'accord (confirmée par la CEO) : croisement avec les résultats de référence d'un labo vétérinaire partenaire, taux d'accord. Ne jamais nommer le labo : « a veterinary lab I can't name ». À faire : savoir expliquer la logique de routage (quel modèle pour quelle requête, pas les deux chargés en même temps).

**Kairo** : Quel taux d'accord as-tu obtenu avec le labo vétérinaire de référence, et sur combien d'échantillons ?

Fiche : 37 élément(s).
