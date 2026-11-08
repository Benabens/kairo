[Expérience] NanoSynex (Technion medtech spin-off), AI & Automation (project-based), reporting to the CEO · Remote · Jun – Sep 2024

Contexte :
- Mission AI & Automation chez NanoSynex, spin-off medtech du Technion, avec un rattachement direct à la CEO. (d'après : Ta ligne du CV)
- Je travaillais à distance, de juin à septembre 2024. (d'après : Ta ligne du CV)
- Je n'avais ni contrat ni stage, j'étais non rémunéré, uniquement pour la CEO, pendant environ trois mois. (d'après : Toi, dans la discussion)
- Le motif était le RGPD et la confidentialité des documents R&D et investisseurs. (d'après : Toi, dans la discussion)

Ce que j'ai fait :
- J'ai déployé deux LLM hors ligne sur les Mac de la CEO. (d'après : Ton CV, Toi, dans la discussion)
- J'ai placé les deux modèles derrière un routeur, pour qu'ils travaillent ensemble sans saturer la machine. (d'après : Toi, dans la discussion)
- J'ai relié les modèles à une mémoire commune dans Obsidian. (d'après : Toi, dans la discussion)
- J'ai écrit en Python un classifieur LLM qui trie les mails Gmail et Outlook de la CEO dans des catégories prioritaires (investisseurs, subventions, R&D). (d'après : Toi, dans la discussion, Ton CV)
- J'ai harmonisé, consolidé et nettoyé des données d'expériences avec Python et pandas. (d'après : Toi, dans la discussion)
- J'ai comparé le test rapide d'antibiotiques à un labo vétérinaire de référence, fusionné les deux jeux de résultats par identifiant d'échantillon et calculé les taux d'accord. (d'après : Ton CV, Ajouté depuis Claude : NanoSynex — dossier (vault))
- J'ai simulé des courbes de croissance bactérienne chargées selon une loi de Poisson. (d'après : Ton CV)
- J'ai implémenté un test séquentiel du rapport de probabilités pour trancher sensible ou résistant plus tôt. (d'après : Ton CV)

Résultats :
- En simulation, j'ai réduit le temps de résultat de 20 %. (d'après : Ton CV)
- Avec moins de 3 % d'erreurs majeures, face à la règle à seuil fixe publiée. (d'après : Ton CV)
- La CEO a confirmé cette analyse d'accord. (d'après : Ajouté depuis Claude : NanoSynex — dossier (vault))
- J'ai rendu possible l'analyse de documents R&D et investisseurs confidentiels, sans qu'aucune donnée ne quitte la machine. (d'après : Ton CV)

Stack :
- Ollama (d'après : Toi, dans la discussion)
- Mistral 7B (d'après : Toi, dans la discussion)
- Llama 3 8B (d'après : Toi, dans la discussion)
- Obsidian (d'après : Toi, dans la discussion)
- Python (d'après : Toi, dans la discussion)
- pandas (d'après : Ton CV)
- NumPy (d'après : Ton CV)
- Gmail (d'après : Toi, dans la discussion)
- Outlook (d'après : Toi, dans la discussion)

Questions probables :
- Pourquoi des modèles hors ligne plutôt qu'une API cloud ? — réponse : Pour le RGPD et la confidentialité des documents R&D et investisseurs. (d'après : Toi, dans la discussion)
- Le routeur et la mémoire partagée : c'est toi qui as choisi cette architecture, ou l'équipe ? — réponse : (pas encore)
- Quelle est la logique de routage : quel modèle pour quelle requête, et pourquoi pas les deux chargés en même temps ? — réponse : (pas encore)
- Qu'est-ce que le classifieur a donné concrètement, et comment as-tu vérifié que rien ne sortait des Mac ? — réponse : (pas encore)
- Combien de mails ont été triés, et est-ce que ça a changé quelque chose pour la CEO ? — réponse : (pas encore)
- Sur quelles données simulées le 20 % a-t-il été mesuré, et face à quelle règle ? — réponse : (pas encore)
- Quel taux d'accord as-tu obtenu, et sur combien d'échantillons ? — réponse : (pas encore)

Pièges :
- Dire que le système est conforme RGPD. — dire plutôt : Les modèles tournaient hors ligne pour protéger les documents confidentiels, dans l'esprit du RGPD.
- Présenter cette mission comme un emploi ou un stage rémunéré. — dire plutôt : Mission non rémunérée, à distance, sans contrat ni stage, pendant environ trois mois.
- mes mails Gmail et Outlook — dire plutôt : les mails Gmail et Outlook de la CEO
- nommer le labo vétérinaire — dire plutôt : un labo vétérinaire partenaire
- le temps de résultat réduit de 20 % — dire plutôt : En simulation, le temps de résultat baisse de 20 %

Discussion (derniers messages) :
Toi : Deux LLM hors ligne via Ollama (Mistral 7B, Llama 3 8B) sur les Mac de la CEO, derrière un routeur (pour qu'ils travaillent ensemble sans saturer la machine) avec une mémoire commune dans Obsidian. Motif : RGPD et confidentialité des documents R&D / investisseurs.
Kairo : Le routeur et la mémoire partagée : c'est toi qui as choisi cette architecture et mis en place les deux modèles, ou tu l'as fait avec l'équipe ? Dis-moi ce que tu as décidé toi-même.
Toi : Scripts Python qui trient ses mails Gmail et Outlook avec un classifieur LLM. Harmonisation, consolidation et nettoyage des données d'expériences (Python/pandas).
Kairo : Qu'est-ce que ça a donné concrètement, et comment as-tu vérifié que rien ne sortait des Mac ?
Toi : Pas de contrat, pas de stage, non rémunéré, à distance, pour la CEO uniquement. 2024, environ 3 mois.
Kairo : Combien de mails ton classifieur a-t-il triés, et est-ce que ça a changé quelque chose concrètement pour la CEO ?
Ajouté depuis Claude (« NanoSynex — dossier (vault) ») : Analyse d'accord (confirmée par la CEO) : croisement avec les résultats de référence d'un labo vétérinaire partenaire, taux d'accord. Ne jamais nommer le labo : ' a veterinary lab I can't name '. À faire : savoir expliquer la logique de routage (quel modèle pour quelle requête, pas les deux chargés en même temps).
Kairo : Quel taux d'accord as-tu obtenu avec le labo vétérinaire de référence, et sur combien d'échantillons ?