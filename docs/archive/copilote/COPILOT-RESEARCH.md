# Kairo — Copilote de candidature : état de l'art (06/10/2026)

Recherche à l'appui de `docs/COPILOT-SPEC.md`. La spec y renvoie par `[R §A.2]` (section),
`[R §P1, point 42]` (point numéroté des parties P1 à P4) ou `[R §I.3]`.

## Comment ce document a été fait, et ce qu'il vaut

- **Deux agents de recherche** ont travaillé en parallèle, avec une règle : sources primaires
  (docs officielles de Chrome, code source de Chromium, protocole DevTools, docs développeur et
  pages d'aide des ATS, appels réels à leurs API publiques, conditions d'utilisation, fiches du
  Chrome Web Store, dépôts officiels, résumés arXiv). Chaque point = fait → source →
  conséquence. Ce qu'ils n'ont pas pu lire à la source est marqué **NON VÉRIFIÉ** ; les avis
  d'utilisateurs sont étiquetés comme tels et ne servent qu'à dire ce qu'un outil fait mal.
- **La session qui a écrit la spec a relu à la source** les faits dont la spec dépend
  directement : § I ci-dessous. Le reste est repris des agents sans seconde lecture — en
  particulier les numéros de version de Chrome et les chiffres d'audience des outils. Avant de
  bâtir sur un point précis, relire sa source.
- **Les « conséquences » des agents ont été écrites avant la spec.** Certaines supposent que le
  copilote utilisera `chrome.debugger` ; la spec recommande le contraire par défaut (§ 5.1).
  Une note entre crochets le rappelle aux cinq endroits concernés. En cas d'écart, la spec
  fait foi.
- **Limite de moyens** : le quota de recherches web de la session a été épuisé en cours de
  route ; les dernières vérifications sont des lectures directes de pages connues.

## Ce que la recherche change dans la spec

| # | Constat | Source | Effet sur la spec |
|---|---|---|---|
| 1 | Depuis Chrome 136, le port de débogage distant est refusé sur le profil par défaut : on ne pilote plus le vrai Chrome de l'extérieur | § E.3 | Le copilote est une **extension** ; l'exécuteur Playwright ne peut pas servir à l'envoi |
| 2 | `chrome.debugger` : barre sur tous les onglets de toutes les fenêtres, « Annuler » ne détache rien ; permission non optionnelle ; `DOM.setFileInputFiles` refusé aux extensions ; `isTrusted = true` jamais écrit dans une source primaire | § A.2, A.3, A.4, I.2 | Événements synthétiques par défaut ; `chrome.debugger` en voie de secours mesurée, hors Web Store (§ 5.1, Q2) |
| 3 | La bibliothèque de tests de react-select l'ouvre et y choisit par trois événements synthétiques | § I.4, B.3 | Pilote `react_select` ; hypothèse à prouver sur le banc en semaine 1 |
| 4 | Aucune API d'accessibilité utilisable par une extension publiée sans `debugger` ; `computedRole` jamais livré | § E.1 | Nom accessible calculé dans la page, en JavaScript (§ 5.2) |
| 5 | `sidePanel.open()` exige un geste ; panneau configurable par onglet ; `close` / `onOpened` depuis Chrome 141 seulement | § C | Ouverture au clic sur l'icône, une fois par lot (§ 9.1) |
| 6 | Service worker arrêté après 30 s d'inactivité ; une réponse réseau de plus de 30 s le tue ; alarmes à 30 s au mieux | § D.3 | Tout l'état en base ; aucun appel n'attend un modèle ; l'interrogation vit dans le panneau (§ 9.2) |
| 7 | `requestAnimationFrame` ne tourne pas dans un onglet caché ; Memory Saver décharge les onglets inactifs | § D.2 | Sonde par onglet, remplissage à l'affichage si besoin, `autoDiscardable: false` (§ 9.2) |
| 8 | Web Store : code distant interdit, données « strictement nécessaires » et annoncées (règle du 01/08/2026), revue plus longue pour une permission dangereuse | § F | Pilotes dans le paquet, recettes d'adaptateurs en données ; pas de `debugger` (§ 8.1, § 12) |
| 9 | Supabase ne documente aucun schéma d'authentification pour une extension | § G | Session propre à l'extension, stockage sur mesure, code par e-mail (§ 12.1) |
| 10 | Tout scope de lecture Gmail est restreint : vérification + audit annuel par un tiers ; en « Testing », jeton à 7 jours | § H.1-H.2 | Lecture sur le Mac pour Ben, adresse de transfert pour les autres comptes (§ 11.2) |
| 11 | Seul Greenhouse publie le schéma de ses formulaires ; Lever écrit que son API ne l'expose pas ; Ashby par un accès interne non documenté ; SmartRecruiters sous DataDome ; Workday sans captcha tiers mais avec un champ piège | § P1 | La page est la source partout ailleurs ; jamais d'écriture dans un contrôle invisible ; SmartRecruiters repoussé (§ 5.2, § 8.4) |
| 12 | « L'humain relit et envoie » est déjà la norme des outils sérieux ; personne ne montre la source ni la confiance par champ ; plainte récurrente : des compétences inventées | § P2 | Source et confiance au centre du panneau ; le modèle ne produit jamais un fait (§ 7.2, § 9.1) |
| 13 | Bancs publics : un modèle livré à lui-même remplit mal un formulaire (moins de 5 % sur FormFactory), beaucoup mieux avec un outil dédié de localisation des champs | § P4 | Adaptateurs et pilotes en code ; le générique par IA en dernier, avec des seuils bas (§ 8.4, § 14.2) |
| 14 | Presque aucune plateforme de test ne documente son adresse d'expédition ; un employeur peut envoyer de son propre domaine | § P1, P3 | Classement par expéditeur seulement quand il est documenté, sinon par lien, sinon par modèle avec citation (§ 11.2) |
| 15 | 94 % des offres de Ben notées ≥ 75 pointent vers LinkedIn ou Indeed, dont les conditions interdisent l'automatisation | § I.6, I.9 | Rien d'automatique sur ces sites ; la personne clique « Postuler » ; mesure en semaine 1 de ce qu'il y a derrière (§ 8.4) |

---

# Première partie — Chrome, Web Store, Supabase, Gmail (A à H)

## A. chrome.debugger

### A.1 Permission requise, avertissement, domaines CDP autorisés

1. Permission manifest `"debugger"` obligatoire pour tout usage de l'API.
   Source : https://developer.chrome.com/docs/extensions/reference/api/debugger.
   → Conséquence : toute fonctionnalité CDP du copilote (remplissage via Input.*, OOPIF, lecture AX tree) force cette permission large, visible dès l'installation.

2. Avertissement d'installation en deux lignes distinctes, confirmé verbatim.
   Source : https://developer.chrome.com/docs/extensions/reference/permissions-list — « Access the page debugger backend. » + « Read and change all your data on all websites. »
   → Conséquence : le warning n'est pas « doux » — le second message est celui des host_permissions larges, indépendant du scoping réel des domaines ciblés par le copilote (les 5 ATS). À anticiper dans le discours produit et le store listing.

3. Liste exacte des 26 domaines CDP exposés aux extensions, citée par la doc officielle : Accessibility, Audits, CacheStorage, Console, CSS, Database, Debugger, DOM, DOMDebugger, DOMSnapshot, Emulation, Fetch, IO, Input, Inspector, Log, Network, Overlay, Page, Performance, Runtime, Storage, Target, Tracing, WebAudio, WebAuthn.
   Source : même page, section listant les domaines pris en charge.
   → **Input, DOM, Accessibility, Runtime, Page, Emulation et Target sont tous inclus** — réponse positive franche à la question posée. Conséquence : le copilote peut lire l'AX tree (Accessibility), manipuler le DOM, émettre des inputs synthétiques « navigateur » (Input), et suivre les iframes cross-origin (Target) — tout le socle technique nécessaire est disponible sans domaine CDP manquant.

4. Modèle de restriction entreprise tout-ou-rien.
   Source : même doc, section « Enterprise policy restrictions » — `runtime_blocked_hosts` → erreur « Host access is restricted by policy. » ; politique DLP de captures d'écran → « Screenshot capture is restricted by policy. »
   → Conséquence : sur un poste managé (entreprise), `chrome.debugger` peut être bloqué unilatéralement ; sans objet sur le Chrome personnel visé par Ben et les premiers utilisateurs du copilote.

5. **Chrome 155** (bêta le 16/09/2026, stable précisément le 6/10/2026 — jour de cette recherche) durcit ce modèle pour les navigateurs managés.
   Source : https://developer.chrome.com/blog/debugger-enterprise-policy-restrictions — « Starting in Chrome 155, Chrome updates how enterprise policy restrictions apply to extensions using the chrome.debugger API. » Contournement temporaire admin : `--disable-features=ExtensionDebuggerStrictPolicyRestrictions`, retiré en Chrome 160.
   → Conséquence : n'affecte que les postes managés avec policies précises ; hors périmètre pour un Chrome perso, mais à surveiller si Kairo cible un jour des utilisateurs en entreprise. Surprise annexe : ce durcissement sort en stable le jour même de cette recherche.

6. Évolutions d'API confirmées dans la doc : Chrome 96+ bascule `attach()`/`detach()`/`sendCommand()` sur des Promises ; Chrome 125+ ajoute les « flat sessions » (voir A.5).
   → Conséquence : cibler Chrome 125+ comme plancher technique simplifie fortement le code d'attache multi-cibles (OOPIF, onglets multiples).

### A.2 La barre d'info « "X" started debugging this browser »

1. Texte exact de la bannière, retrouvé dans la chaîne GRD `IDS_DEV_TOOLS_INFOBAR_LABEL` du code source Chromium : `"<ClientName>" started debugging this browser`.
   Source : https://chromium.googlesource.com/chromium/src/+/main/chrome/app/generated_resources.grd. Commentaire officiel dans le même fichier : « The label does not disappear until the user dismisses it, even if the debugger is detached, and so should not imply that the debugger must still be debugging the browser, only that it was, and could still be. »
   → NB : ce commentaire s'avère partiellement périmé par rapport au code réel (voir point 4).

2. Portée : **tous** les onglets de **toutes** les fenêtres du profil, pas seulement l'onglet attaché.
   Source : code de la classe `GlobalConfirmInfoBar`, https://chromium.googlesource.com/chromium/src/+/main/chrome/browser/devtools/global_confirm_info_bar.cc — un `BrowserTabStripTracker` observe tous les navigateurs/fenêtres sans filtre, et la bannière s'ajoute aussi aux onglets ouverts *après* l'attache (`OnTabStripModelChanged` / `OnTabChangedAt`).
   → **Surprise : ce n'est pas une bannière par onglet.** Conséquence directe : si le copilote ouvre 5 onglets de candidature et attache `chrome.debugger` sur l'un d'eux, Ben verra la bannière sur ses 5 onglets ET sur tout nouvel onglet ouvert ensuite (mail, LinkedIn…) tant qu'une session reste attachée où que ce soit.

3. Un seul bouton, « Cancel ».
   Source : code `extension_dev_tools_infobar_delegate.cc` — `GetButtons()` ne retourne que `BUTTON_OK` relabellisé « Cancel » ; `Accept()` appelle simplement `Cancel()` ; aucun des deux n'a de comportement au-delà de fermer la bannière.
   → **Surprise : cliquer « Cancel » ne détache PAS le debugger et ne révoque rien** — ça ferme juste la notification visuelle. Un utilisateur peut croire qu'il coupe l'accès de l'extension alors que rien ne change côté CDP.

4. Fermeture automatique réelle, 5 secondes après le **dernier** `detach()` de l'extension (et seulement si plus aucune session de cette extension n'est attachée nulle part).
   Source : commit https://chromium.googlesource.com/chromium/src/+/d73ce43f031b7e5acdc5c501d9c93e08a89307eb (9 oct. 2023), constante `kAutoCloseDelay`.
   → Conséquence : ne pas promettre à l'utilisateur une disparition instantanée au detach ; prévoir ~5 s de latence visuelle. Le commentaire GRD (point 1) n'est plus exact depuis ce fix.

5. Masquage officiel : flag de lancement `--silent-debugger-extension-api` (nécessite relance complète de Chrome, pas applicable à un utilisateur final standard) ; requis aussi pour attacher à la background page d'une extension (« Attaching to an extension background page is only possible when the --silent-debugger-extension-api command-line switch is used. », doc A.1). Les extensions force-installées par policy (`ExtensionInstallForcelist`) ne déclenchent pas la bannière.
   Source : doc officielle A.1 + revue de code Chromium officielle (groups.google.com/a/chromium.org/g/devtools-reviews, issue 2696283007, pfeldman@chromium.org) discutant une policy entreprise dédiée (nom historique `DeveloperToolsSilentManagedDebuggerAPIEnabled`) — nom/statut exact en 2026 **NON VÉRIFIÉ** sur la liste de policies live.
   → Conséquence : pour Kairo (extension grand public, pas force-installée par une entreprise), **aucun moyen officiel de masquer la bannière**. Il faut concevoir le flux UX en l'assumant comme visible, pas en cherchant à la contourner.

6. Précédent documenté sur l'extension officielle « Claude in Chrome » d'Anthropic elle-même : un ticket a été ouvert et fermé « not planned » sur ce sujet.
   Source : https://github.com/anthropics/claude-code/issues/69287.
   → Conséquence : même Anthropic, avec les mêmes contraintes Chrome, n'a pas de solution — à ne pas chercher à contourner côté copilote, à documenter côté UX comme un signal de confiance plutôt qu'un bug à cacher.

### A.3 Input.dispatchMouseEvent / dispatchKeyEvent / insertText

1. Paramètres confirmés directement depuis le JSON officiel du protocole CDP.
   Source : github.com/ChromeDevTools/devtools-protocol, `json/browser_protocol.json` — `dispatchMouseEvent` (types mousePressed/mouseReleased/mouseMoved/mouseWheel, coordonnées CSS px), `dispatchKeyEvent` (keyDown/keyUp/rawKeyDown/char), `insertText` (marqué expérimental, « emulates inserting text that doesn't come from a key press »).

2. `isTrusted = true` : **NON VÉRIFIÉ** à la source dans cette recherche — ni le JSON du protocole ni la doc `chrome.debugger` n'affirment explicitement ce point. C'est un comportement d'implémentation Blink largement établi par la pratique de l'écosystème d'automatisation (ces événements sont injectés au niveau du pipeline d'input du process navigateur, pas via `dispatchEvent()` script), mais aucune doc primaire lue ne le dit mot pour mot.
   → Conséquence : traiter comme « très probable mais à vérifier empiriquement avant de bâtir toute l'architecture dessus ».

3. Activation utilisateur : la spec HTML n'accorde la « transient activation » qu'à des événements avec `isTrusted=true` parmi {keydown (hors Esc/raccourcis réservés), mousedown, pointerdown (souris), pointerup (non-souris), touchend}.
   Source : https://html.spec.whatwg.org/multipage/interaction.html, « activation triggering input event ».
   → Si le point 2 est vrai, les événements `Input.dispatch*` de CDP comptent comme déclencheurs légitimes d'activation. Conséquence pratique : c'est ce qui expliquerait pourquoi les outils basés sur CDP peuvent déclencher des actions gated par un geste utilisateur (sélecteur de fichier, popup) alors qu'un événement synthétique de content script ne le peut jamais (voir B.1).

4. Onglet en arrière-plan : le protocole expose précisément deux leviers pour ce cas — `Page.setWebLifecycleState` (états frozen/active, expérimental, aligné sur le spec WICG Web Lifecycle) et `Emulation.setFocusEmulationEnabled` (« Enables or disables simulating a focused and active page », expérimental).
   Source : JSON du protocole CDP ; complété par le blog officiel Chrome sur le throttling (https://developer.chrome.com/blog/background_tabs, depuis Chrome 57) qui confirme que rAF est totalement coupé en arrière-plan et que les timers ont un budget (10 s avant activation, régénération de 0,01 s/s).
   → **NON VÉRIFIÉ** : l'interaction précise entre une session `chrome.debugger` attachée et ce throttling (le blog ne dit pas explicitement si l'attache CDP exempte l'onglet). Conséquence pour le copilote : prévoir `Emulation.setFocusEmulationEnabled(true)` comme hypothèse de travail pour fiabiliser le remplissage en arrière-plan, mais la valider par un test réel avant d'en dépendre.

### A.4 DOM.setFileInputFiles

1. Confirmé via le JSON officiel du protocole : le paramètre `files` est un « Array of file paths to set » — un chemin disque, pas des octets en mémoire. Ciblage possible via `nodeId`/`backendNodeId`/`objectId`.

2. **Cassé en pratique pour toute extension Web Store**, y compris celle d'Anthropic elle-même.
   Source : https://github.com/anthropics/claude-code/issues/32561 documente une erreur `{"code":-32000,"message":"Not allowed"}` sur `DOM.setFileInputFiles` via `chrome.debugger` depuis l'extension officielle « Claude in Chrome » (id Web Store `fcoeoabgfenejglbffodgkkbkcdhcgfn`), qui référence le bug historique crbug/40090289 (« Security: DevTools protocol clients (e.g. extensions) can read arbitrary local files via DOM.setFileInputFiles »). Confirmation convergente indépendante : https://github.com/openclaw/openclaw/issues/159985 précise que le toggle « Allow access to file URLs » de `chrome://extensions` n'apparaît que pour les extensions non empaquetées ou celles déclarant `activeTab`/un motif `file://`.
   → **Surprise/conséquence majeure** : une extension Web Store normale n'a pas accès à ce toggle. La méthode CDP la plus naturelle pour injecter un CV est indisponible pour le copilote distribué sur le Store ; il faut une autre voie (point 4).

3. Le workaround « chooser interception » au niveau protocole ne contourne pas la restriction de permission.
   Source : `Page.setInterceptFileChooserDialog` confirmé dans le JSON officiel (« Instead... Page.fileChooserOpened is emitted » avec un `backendNodeId`) ; crbug 928255 (cité par plusieurs sources convergentes, non lu intégralement, tracker en JS) indique que `DOM.setFileInputFiles` reste rejeté sous `chrome.debugger` d'extension quelle que soit la méthode d'obtention du nodeId.

4. Alternative content-script, confirmée directement à la spec HTML : aucune restriction d'origine n'est imposée par la spec sur le `FileList` assigné à `input.files`.
   Source : https://html.spec.whatwg.org/multipage/input.html, attribut IDL `files`.
   → Un content script peut construire un `DataTransfer`, y ajouter des objets `File` déjà en mémoire (octets déjà récupérés par l'extension via fetch/cache — PAS un chemin disque arbitraire), faire `input.files = dt.files`, puis dispatcher `change`/`input`. Conséquence pour le copilote : c'est la voie réellement viable pour l'upload de CV — récupérer les octets du PDF (stockage de l'extension ou de Kairo), les reconstruire en `File`, puis les injecter par cette voie DOM, jamais par `DOM.setFileInputFiles`.

### A.5 iframes d'origine différente (OOPIF), sessions à plat

1. Confirmé sur la doc officielle `chrome.debugger` (A.1) : « Starting in Chrome 125, the browser.debugger API supports flat sessions » — on écoute `Target.attachedToTarget`, on construit `{...source, sessionId: params.sessionId}`, et on envoie `Target.setAutoAttach` avec `flatten: true` et un `filter` par type de cible (ex. `iframe`).

2. Limite documentée explicitement : l'auto-attach n'est **pas récursif** — pour une hiérarchie A→B→C cross-origin, attacher sur A attache automatiquement B, mais il faut rappeler `setAutoAttach` sur B pour atteindre C.
   → Conséquence pour un formulaire Greenhouse embarqué à plusieurs niveaux (rare mais possible avec des widgets tiers) : prévoir une boucle récursive sur `attachedToTarget`.

3. `Target.setAutoAttach` expose aussi (JSON du protocole) `waitForDebuggerOnStart` (pause les nouvelles cibles avant exécution JS) et `filter` (expérimental) — utile pour intercepter un iframe avant qu'il n'ait fini de charger son propre JS.

### A.6 Position du Chrome Web Store sur la permission `debugger`

1. La permission `debugger` n'est jamais nommée explicitement dans la doc de revue, mais elle liste les facteurs qui rallongent la revue.
   Source : https://developer.chrome.com/docs/webstore/review-process — « new developers, new extensions, dangerous permission requests, significant code changes » — `debugger` entre clairement dans la catégorie « dangerous permission requests » / permissions d'exécution sensibles.
   → Conséquence : prévoir un délai de revue initial plus long que la moyenne pour la première soumission du copilote.

2. Règle générale « Excessive permissions ».
   Source : https://developer.chrome.com/docs/webstore/troubleshooting — « Request only the narrowest permission required to implement your extension's functionality » ; rejet si la permission n'est ni utilisée ni nécessaire à la fonctionnalité déclarée. **NON VÉRIFIÉ** : aucune mention nominative de `debugger` dans la liste des « commonly misunderstood permissions » de cette page — pas de preuve primaire d'un taux de rejet spécifique chiffré, seulement la règle générique de nécessité.
   → Conséquence : la justification dans le store listing doit expliciter en une phrase pourquoi `debugger` (et pas une alternative plus faible) est strictement nécessaire au remplissage de formulaire.

---

## B. Événements synthétiques depuis un content script

### B.1 isTrusted = false et ce que ça bloque

1. `isTrusted` est `[LegacyUnforgeable]` ; `dispatchEvent()` initialise toujours `isTrusted` à `false` ; seul l'agent utilisateur lui-même peut produire `true`.
   Source : https://dom.spec.whatwg.org. Exception notée explicitement dans la spec : même `element.click()` appelé depuis du script « causes the user agent to dispatch an event whose isTrusted attribute is initialized to false ».
   → Conséquence : il n'existe aucune astuce DOM légale pour obtenir `isTrusted=true` depuis un content script, quelle que soit la méthode d'appel — y compris `click()` natif.

2. Une « activation triggering input event » exige `isTrusted=true` ET type ∈ {keydown (hors Esc/raccourcis), mousedown, pointerdown (souris), pointerup (non-souris), touchend}.
   Source : https://html.spec.whatwg.org/multipage/interaction.html.
   → Ce que ça bloque concrètement pour le copilote : la « transient activation » ne peut jamais être établie ni consommée par un événement synthétique de content script — tout ce qui est gated par l'activation (ouverture native d'un sélecteur de fichier via `click()`/`showPicker()` hors d'une vraie pile d'appel utilisateur, popups, plein écran) échoue systématiquement en pur JS de content script. C'est la raison structurelle qui pousse vers `chrome.debugger` (A.3) pour tout ce qui touche à un geste « gated ».

### B.2 Monde ISOLATED vs MAIN, iframes cross-origin

1. Le monde `ISOLATED` (défaut) est « a private execution environment that isn't accessible to the page or other extensions » ; le monde `MAIN` partage l'environnement JS de la page et sa CSP s'applique.
   Source : https://developer.chrome.com/docs/extensions/develop/concepts/content-scripts. `world` disponible pour `chrome.scripting.executeScript()` depuis **Chrome 95+** (https://developer.chrome.com/docs/extensions/reference/api/scripting) ; `registerContentScripts()` depuis **Chrome 96+**. Version exacte d'introduction de `content_scripts[].world` statique dans le manifest : **NON VÉRIFIÉE** précisément (non affichée sur la doc lue).
   → Conséquence : pour poser le setter natif React (B.3), qui doit s'exécuter dans le contexte JS réel de la page, le monde `MAIN` est requis — à cibler Chrome 95+ comme plancher.

2. `all_frames` (bool, défaut `false`) injecte le content script dans tous les cadres correspondant au pattern, pas seulement le frame principal.
   → Sans ce flag, un formulaire Greenhouse en iframe ne reçoit jamais le content script.

3. `match_about_blank` injecte dans un frame `about:blank` si le parent/opener correspond au pattern. `match_origin_as_fallback` va plus loin : il injecte dans des frames `about:`, `data:`, `blob:`, `filesystem:` en comparant l'**origine du frame créateur** plutôt que l'URL de la cible.
   → C'est précisément le mécanisme à activer pour atteindre un formulaire Greenhouse/Lever/Ashby embarqué en iframe cross-origin sur le site carrière d'une entreprise (domaine différent du domaine déclaré dans `matches`). Version exacte d'introduction : **NON VÉRIFIÉE** (non affichée sur la page lue).

### B.3 Le « setter natif » pour les champs React contrôlés

1. Root cause : React attache un `_valueTracker` et un setter d'instance qui intercepte `element.value = x` ; lors de l'événement natif, React compare la valeur DOM réelle à sa propre valeur trackée — si l'assignation a été faite via le setter d'instance (shadowé par React), React croit qu'aucun changement réel n'a eu lieu et n'appelle jamais `onChange`.
   Source : issue officielle facebook/react#10135 (« dispatchEvent on input/textarea is ignored », depuis React 15.6.0).

2. Pattern de contournement confirmé en lisant le code source réel de testing-library.
   Source : https://github.com/testing-library/dom-testing-library/blob/main/src/events.js, fonction `setNativeValue`, qui référence littéralement le commentaire de Kent C. Dodds (facebook/react#10135, comment 401496776, 29/06/2018) : récupérer `Object.getOwnPropertyDescriptor(element, 'value')` ET `Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), 'value')`, puis appeler le setter du **prototype** (`prototypeValueSetter.call(element, value)`) si différent de celui de l'instance — pour contourner le setter shadowé par React — puis dispatcher un `Event('input', {bubbles: true})` pour que React le détecte.
   → C'est le pattern exact à implémenter dans le remplisseur de formulaire du copilote pour tout champ React contrôlé (Greenhouse/Lever sont très majoritairement en React).

3. Variante alternative trouvée dans le même fil : lire/écrire directement `input._valueTracker.setValue(previousValue)` avant de dispatcher `change`.
   Source : facebook/react#11488, comment 347775628 — fonctionne, mais un utilisateur rapporte un bug de position du curseur (caret jump) dans un cas d'usage `onKeyDown`.
   → À éviter comme méthode principale, garder en fallback documenté.

### B.4 Shadow DOM fermé

1. `chrome.dom.openOrClosedShadowRoot(element: HTMLElement)` — « Gets the open shadow root or the closed shadow root hosted by the specified element. If the element doesn't attach the shadow root, it will return null. »
   Source : https://developer.chrome.com/docs/extensions/reference/api/dom. Disponible depuis **Chrome 88+**, sans permission manifest spécifique documentée au-delà d'avoir accès à l'élément (content script classique) — pas besoin de `debugger` pour cette API précise.

2. Contexte d'usage (content script vs background) : **NON VÉRIFIÉ** explicitement — la doc ne précise pas de restriction de contexte au-delà du namespace `chrome.dom`, accessible a priori depuis un content script normal.
   → Conséquence : certains widgets de formulaire encapsulés en Shadow DOM fermé (rare chez les ATS ciblés mais présent chez certains fournisseurs de composants tiers) restent accessibles sans passer par `chrome.debugger`.

---

## C. chrome.sidePanel

1. API de base `setOptions({tabId, path, enabled})` — **Chrome 114+**, MV3. Si `tabId` est fourni, la configuration ne s'applique qu'à cet onglet.
   Source : https://developer.chrome.com/docs/extensions/reference/api/sidePanel — « If specified, the side panel options will only apply to the tab with this id. »
   → Chaque onglet de candidature ouvert par le copilote peut avoir son propre panneau, indépendant des autres onglets.

2. Piège documenté dans une issue officielle du dépôt d'exemples Google : déclarer un `default_path` dans le manifest fait que `setOptions({tabId,...})` se comporte **globalement** au lieu d'être par-onglet, contrairement à l'intuition.
   Source : GoogleChrome/chrome-extensions-samples#987. Issue ouverte, aucune réponse de l'équipe Chrome visible.
   → À tester soi-même avant de se fier au happy-path de la doc ; ne pas déclarer `default_path` si le panneau doit rester strictement par-onglet.

3. `open()` — **Chrome 116+**, exige un geste utilisateur : « This may only be called in response to a user action. »
   → Le copilote ne peut pas auto-ouvrir le panneau quand il crée un onglet de candidature en arrière-plan ; il faut un clic explicite de l'utilisateur (icône de l'extension ou bouton dans une UI déjà ouverte).

4. `setPanelBehavior({openPanelOnActionClick})` — défaut `false` : « Whether clicking the extension's icon will toggle showing the extension's entry in the side panel. Defaults to false. »
   → À activer explicitement, sinon le clic sur l'icône ouvre un popup classique, pas le panneau.

5. `close()` — **Chrome 141+**, no-op si déjà fermé, prend `{tabId}` ou `{windowId}`.

6. `onOpened` — **Chrome 141+** ; `onClosed` — **Chrome 142+** (payloads `PanelOpenedInfo`/`PanelClosedInfo` : path, tabId?, windowId).
   → Ajouts très récents (été/automne 2025) : toute doc/tutoriel publié avant cette fenêtre décrira un sidePanel incomplet. Prévoir un feature-detect (`'close' in chrome.sidePanel`) plutôt que d'appeler ces méthodes sans garde.

7. `getLayout()` — **Chrome 140+**, renvoie le côté (gauche/droite) où Chrome a placé le panneau. `getOptions()`/`getPanelBehavior()` : API de base, sans version récente notable.

8. Le panneau est une page d'extension à part entière : « As an extension page, side panels have access to all Chrome APIs. »
   → Communication avec le content script = pattern standard `chrome.tabs.sendMessage()` (panneau → content script) et `chrome.runtime.sendMessage` filtré par `sender.tab.id` (content script → panneau) — pas d'API dédiée spécifique au sidePanel.

9. Comportement par onglet confirmé par la doc : « When a user temporarily switches to a tab where the side panel is not enabled, the side panel will be hidden. » / « The side panel remains open when navigating between tabs (if set to do so). »

10. Limite « un seul panneau visible par fenêtre » et largeur exacte du panneau : **NON VÉRIFIÉ** — pas trouvées dans la doc officielle malgré plusieurs tentatives ciblées ; seulement corroborées par des forums/communautés tierces.

---

## D. Onglets et lot

### D.1 chrome.tabs.group / chrome.tabGroups

1. `chrome.tabs.group({tabIds, groupId?, createProperties:{windowId}})` → `Promise<number>`, **Chrome 88+**. Crée un groupe si `groupId` est omis ; `createProperties` et `groupId` s'excluent mutuellement.

2. Permission : `group()`/`ungroup()` eux-mêmes n'exigent **aucune permission spéciale** — « Most features don't require any permissions to use. » En revanche **`chrome.tabGroups`** (renommer, colorer, replier, lister) exige la permission manifest `"tabGroups"` (Chrome 89+, MV3), avec l'avertissement utilisateur « View and manage your tab groups. »

3. Nommer/colorer/replier via `chrome.tabGroups.update(groupId, {title, color, collapsed})`. Couleurs autorisées : grey, blue, red, yellow, green, pink, purple, cyan, orange. `collapsed:true` replie le groupe.

4. Limitation structurelle confirmée par la doc : « To group and ungroup tabs… use the chrome.tabs API. »
   → L'extension ne peut pas créer un groupe directement via `tabGroups` ; séquence obligatoire pour « un groupe nommé et coloré » : `tabs.group()` d'abord, puis `tabGroups.update()` pour nommer/colorer — utile pour un groupe « Candidatures en cours » par lot de candidatures lancées ensemble.

### D.2 Onglets en arrière-plan : throttling, gel, Memory Saver

1. Throttling des timers chaînés — blog officiel Chrome 88 (janv. 2021).
   Source : https://developer.chrome.com/blog/background_tabs — s'applique quand l'onglet est « hidden for more than 5 minutes » + « chain count is 5 or greater » + « silent for at least 30 seconds » + absence de WebRTC actif ; clamp minimal à 4 ms sous ces conditions.

2. **Surprise confirmée par la doc officielle** : rAF ne se contente pas d'être ralenti en onglet caché, il **s'arrête complètement** : « requestAnimationFrame will wait for the page to be visible, so it doesn't use any CPU when the page is hidden. »
   → Toute UI du content script basée sur rAF (highlight de champ, indicateur de progression animé) ne tournera jamais dans un onglet de candidature laissé en arrière-plan ; utiliser `setTimeout`/`setInterval`/animations CSS à la place pour tout feedback visuel pendant le remplissage en masse.

3. Gel (« freezing ») sous Energy Saver — **Chrome 133 (février 2025)**.
   Source : blog officiel Chrome — déclenché si « all pages within the group have been hidden and silent for more than five minutes » ET qu'un sous-groupe same-origin est « CPU-intensive » ; exclut les pages avec audio/vidéo-conférence, contrôle de périphérique externe (WebUSB/Bluetooth/HID/Serial), Web Lock ou connexion IndexedDB bloquante. Le gel suspend « Event handlers…, Timers, Promise resolvers. » Détectable via les événements `freeze`/`resume` de la Page Lifecycle API (observable depuis **Chrome 68**). Échappatoire via l'origin trial `BackgroundPageFreezeOptOut` (temporaire, pas une solution pérenne).

4. Memory Saver (source officielle support.google.com) : décharge les onglets inactifs, rechargés au clic. Exceptions documentées explicitement : « Active audio or video… Screen share… Page notifications… Active downloads… Partially filled forms… Pinned tabs… Connected devices (USB or Bluetooth). »
   → **Surprise** : Chrome protège déjà, de son propre chef, les « formulaires partiellement remplis » — mais c'est une heuristique interne non documentée précisément (pas d'API pour l'interroger), donc le copilote ne peut pas s'y fier et doit explicitement poser `autoDiscardable:false`.

5. `chrome.tabs.update({autoDiscardable:false})` / `Tab.discarded` / `discard()` — **Chrome 54+**. `discard()` explicite : « the tab is discarded unless it is active or already discarded. » Un onglet déchargé = « content has been unloaded from memory… reloaded the next time it is activated ».
   → **Tout état DOM non persisté (champs remplis mais pas encore soumis) est perdu** à la décharge. Le copilote doit sérialiser la progression de remplissage dans `chrome.storage` et ne jamais compter sur la survie du DOM, même avec `autoDiscardable:false` explicite (qui protège seulement contre la décharge *automatique*, pas contre un crash ou une fermeture complète de Chrome).

6. Onglet jamais affiché : la doc officielle de `chrome.tabs.create()` ne précise pas si un onglet créé en arrière-plan (`active:false`) charge réellement sa page immédiatement ou diffère le chargement. Le doc de conception ChromiumOS confirme un ordre de priorité de décharge exact : « Internal pages… / Tabs selected a long time ago / Tabs selected recently / Tabs playing audio / Apps running in a window / Pinned tabs / The selected tab » — mais ne tranche pas explicitement le cas « ouvert en arrière-plan mais jamais vu ». L'affirmation répandue « Chromium ne produit aucune frame de compositeur pour un onglet caché » n'a été retracée qu'à des issues GitHub tierces, jamais à bugs.chromium.org/source.chromium.org dans cette session → **NON VÉRIFIÉ**.

### D.3 Cycle de vie du service worker MV3, storage, alarms, offscreen

1. Cycle de vie du SW : arrêt après **30 secondes d'inactivité** — « Receiving an event or calling an extension API resets this timer. » Plafond dur : « When a single request, such as an event or API call, takes longer than 5 minutes to process » → terminé même actif. Plafond réseau spécifique : « When a fetch() response takes more than 30 seconds to arrive » → le SW peut être tué **au milieu d'un fetch**, indépendamment du plafond des 5 minutes.
   Source : doc officielle developer.chrome.com sur les service workers d'extension.
   → Conséquence : aucune requête réseau longue (ex. upload d'un gros CV, appel LLM lent) ne doit dépasser 30 s sans découpage, sous peine de coupure brutale du SW.

2. Consigne officielle explicite : concevoir le SW comme « resilient against unexpected termination », ne pas chercher à le garder vivant par des hacks de type keep-alive, persister tout état via les API de storage puisque toutes les variables globales sont perdues à l'arrêt.

3. `chrome.storage.session` — **Chrome 102+**. En mémoire uniquement, « will not be persisted to disk », mais « holds data in memory while an extension is loaded » → survit aux redémarrages/réveils du SW (c'est tout son intérêt), mais effacé à la désactivation/mise à jour/rechargement de l'extension OU au redémarrage du navigateur. Quota 10 Mo (1 Mo avant Chrome 111). Non exposé aux content scripts par défaut (`setAccessLevel()` pour changer).

4. `chrome.storage.local` — persiste sur disque ; « Data is stored locally and cleared when the extension is removed » → **survit** à la fermeture complète de Chrome / batterie à plat. Quota 10 Mo (5 Mo avant Chrome 113), extensible via la permission `"unlimitedStorage"`.
   → C'est le stockage obligatoire pour toute file d'attente de candidatures qui doit survivre à un redémarrage machine.

5. `chrome.alarms` — période minimale inchangée depuis des années : « Chrome limits alarms to at most once every 30 seconds… setting delayInMinutes or periodInMinutes to less than 0.5 will not be honored. » Aucune limite en mode développeur (extension non empaquetée). Nouveauté **Chrome 150+** : `persistAcrossSessions` — avant cette version, « the behavior can be unpredictable » pour la survie d'une alarme au redémarrage du navigateur (issue w3c/webextensions#406, non supporté par les autres navigateurs). Conseil officiel complémentaire : si une alarme est créée dynamiquement, « store that an alarm was created elsewhere so you know to recreate it if needed. »
   → **Surprise** : avant Chrome 150, tout mécanisme de reprise de file construit sur `chrome.alarms` reposait sur un comportement explicitement non garanti par la doc elle-même.

6. Offscreen documents — **Chrome 109+**, permission manifest `"offscreen"` requise. Un seul document offscreen actif à la fois par extension installée : « an installed extension can only have one open at a time. » Sert à exécuter des API DOM que le SW n'a pas (le SW n'a pas accès au DOM) — ne garde pas le SW vivant en soi, c'est un contexte d'exécution complémentaire, pas un hack anti-timeout.

7. **Conséquence directe pour la file d'attente du copilote** : une file qui doit reprendre après fermeture complète de Chrome ou batterie vide doit (a) stocker son état dans `chrome.storage.local` (jamais `.session`, jamais une variable globale du SW), (b) recréer ses `chrome.alarms` à chaque démarrage du SW (`chrome.runtime.onStartup` + relecture du storage), en passant `persistAcrossSessions:true` seulement si Chrome 150+ est garanti côté utilisateur, (c) accepter qu'**aucun code ne tourne tant que Chrome lui-même n'est pas relancé** — pas de vrai processus OS-level en arrière-plan ; la reprise se fait au premier événement qui réveille le SW après relance (alarme, clic icône, message externe), jamais pendant que la machine est éteinte ou en batterie morte.

### D.4 externally_connectable

1. Déclare quelles origines web (`matches`) et quelles extensions (`ids`) peuvent appeler `runtime.connect()`/`runtime.sendMessage()` directement dans l'extension, sans passer par un content script injecté sur ce domaine.

2. Comportement par défaut si la clé est absente : « all extensions can connect, but no web pages can connect. »
   → Kairo doit déclarer explicitement `"matches": ["https://kairocareer.app/*"]` (et tout domaine Vercel que Ben contrôle) sinon aucune page web — y compris la sienne — ne peut parler à l'extension.

3. Pattern confirmé par l'exemple de code exact du guide officiel de messagerie.
   Source : https://developer.chrome.com/docs/extensions/develop/concepts/messaging — côté page web, `chrome.runtime.sendMessage(extensionId, message, callback)` ; côté extension, `chrome.runtime.onMessageExternal.addListener((request, sender, sendResponse) => {...})`, avec validation possible via `sender.url`/`sender.origin`/`sender.id`. Note officielle : « It is not possible to send a message from an extension to a web page » directement (seulement requête/réponse one-shot, ou passage par un content script pour le push inverse).

4. Incohérence de doc notée : la page de référence générique de `onMessageExternal` dit littéralement « Fired when a message is sent from another extension », sans mentionner les pages web (texte probablement périmé) — alors que `onConnectExternal` mentionne explicitement « or from an externally connectable web site » et que le guide de messagerie prouve par l'exemple que `onMessageExternal` fonctionne bien pour les pages web listées dans `externally_connectable`.

5. Pas de TLS imposé par l'API elle-même : `accepts_tls_channel_id` est un opt-in séparé, défaut `false` — c'est au développeur de n'autoriser que des origines `https://` et de traiter le contenu du message comme une entrée non fiable (le `sender` n'est pas une preuve d'authentification cryptographique forte).

6. Restriction de largeur des match patterns dans `externally_connectable.matches` (ex. interdiction de `*://*/*` ou `<all_urls>`) : **NON VÉRIFIÉ** — pas trouvée explicitement dans la doc manifeste.
   → À défaut, se limiter par prudence à `https://kairocareer.app/*` et aux domaines Vercel précis que Ben possède.

### D.5 Rythme de version Chrome (contexte transversal pour toute la spec)

1. Chrome est passé d'un cycle de release de 4 semaines à **2 semaines dès Chrome 153 (8 septembre 2026)**, sur toutes les plateformes : « a new beta and stable version of Chrome will ship every two weeks. »
   → Conséquence transversale pour toute cette spec : les mentions « Chrome XX+ » qu'elle contient vont se périmer environ deux fois plus vite qu'avant — à revérifier à intervalles plus courts qu'avant 2026.

2. **Chrome 148** a introduit un espace de noms `browser.*` standardisé (en plus de `chrome.*`, alias identique : `chrome.tabs === browser.tabs`), porté par le W3C WebExtensions Community Group. Nouveauté notable : `runtime.onMessage` peut désormais **retourner une Promise directement** pour une réponse async, remplaçant le vieux pattern `return true` + `sendResponse` tardif.
   → `chrome.*` n'est pas déprécié, mais Chrome recommande `browser.*` pour tout nouveau code avec `minimum_chrome_version: "148"` — à évaluer pour le code du copilote écrit après cette version.

---

## E. Lire un formulaire

### E.1 Arbre d'accessibilité

1. `chrome.automation` : **INUTILISABLE pour une extension stable publiée**. La page actuelle sur developer.chrome.com renvoie 404 et l'API n'apparaît plus dans l'index `/docs/extensions/reference/api` ; la doc miroir disponible dit : « This API is experimental. It is only available to Chrome users on the dev channel », et `getDesktop()` est en plus restreint à ChromeOS.
   → À écarter entièrement : cette API cible ChromeVox/les technologies d'assistance internes sur canal dev, pas une extension MV3 publique sur stable.

2. CDP `Accessibility.getFullAXTree` / `queryAXTree` via `chrome.debugger` : **viable**, c'est le chemin réel utilisé par l'écosystème 2025-2026 (voir E.2). Le domaine `Accessibility` fait partie de la liste blanche confirmée en A.1.
   → **NON VÉRIFIÉ** : confirmation normative explicite (au-delà de la liste de domaines déjà vue) que ce domaine précis fonctionne sans restriction supplémentaire — des fils communautaires chromium-extensions confirment l'usage en pratique, sans doc normative dédiée retrouvée.

3. `Element.computedRole` / `computedName` : **probablement jamais expédié en stable**. Seule trace trouvée : l'« Intent to Implement » de 2014, qui dit explicitement « Requesting approval to ship? No » et prévoyait un déploiement derrière le flag « experimental web platform features ».
   Source : groups.google.com/a/chromium.org/g/blink-dev/c/WToTEn4lveY. Aucune entrée MDN ni caniuse.com ne confirme une expédition ultérieure ; aucune rétractation officielle documentée non plus (absence de ship, pas une annonce d'abandon — **NON VÉRIFIÉ** formellement pour la seconde partie).
   → **Surprise** : une API DOM native proposée dès 2014 pour le rôle/nom accessible n'a jamais atteint le stable — à ne pas utiliser, ni attendre.

4. `dom-accessibility-api` (eps1lon/dom-accessibility-api, GitHub) : réimplémentation JS pure de l'algorithme accname du W3C (« Computes the accessible name or description of a given DOM Element », spec https://w3c.github.io/accname/), qui ne s'appuie sur AUCUNE API navigateur native (cohérent avec le point 3).
   → C'est la voie standard et éprouvée pour calculer rôle/nom accessible depuis un content script, sans permission spéciale ni CDP — à utiliser en complément léger de l'approche CDP, pour les cas où `chrome.debugger` n'est pas attaché.

### E.2 Ce que font les agents navigateur 2025-2026

**Playwright MCP (microsoft/playwright-mcp)**

1. Représentation de page : arbre d'accessibilité, pas de pixels.
   Source : playwright.dev/mcp — outil `browser_snapshot` = « Capture accessibility snapshot of the current page, this is better than screenshot » ; README GitHub : « Uses Playwright's accessibility tree, not pixel-based input. »

2. Mode « extension » (« Playwright Extension »/« Playwright MCP Bridge ») : « connects to your existing browser tabs, reusing your logged-in sessions, cookies, and installed extensions » (playwright.dev/mcp/configuration/browser-extension). Mécanisme d'entrée confirmé par la doc Playwright et par des issues GitHub convergentes : **`chrome.debugger` sous le capot**. Chrome bloque `chrome.debugger` sur les pages internes `chrome://`/Web Store, contrainte absente du mode CDP externe classique.

3. Deux modes distincts documentés : `--cdp-endpoint` (port externe classique) vs `--extension` (extension installée, CDP via `chrome.debugger`). Limite documentée : `Browser.setDownloadBehavior`/`Page.setDownloadBehavior` ne passent pas par `chrome.debugger.sendCommand()`. Issue connue : popup d'approbation à chaque connexion (#921, #1396).
   → **C'est exactement l'architecture visée par le copilote** (extension réelle + CDP via `chrome.debugger`), avec les mêmes limites (téléchargements, popups d'approbation) à anticiper.
   → *[Note de la session principale : ce constat établit qu'une **extension** est la porte d'entrée vers le vrai Chrome. Il n'impose pas `chrome.debugger` : la spec (§ 5.1) recommande des événements synthétiques par pilote et garde `chrome.debugger` comme voie de secours mesurée, hors Web Store.]*

**chrome-devtools-mcp (ChromeDevTools/chrome-devtools-mcp)**

4. Construit sur Puppeteer (donc CDP sous le capot). README : « Chrome current stable version or newer », « officially supports Google Chrome and Chrome for Testing only. »

5. Représentation de page priorisée : arbre d'accessibilité.
   Source : `docs/tool-reference.md` — outil `take_snapshot` = « Take a text snapshot of the target page based on the a11y tree », avec consigne explicite « Prefer taking a snapshot over taking a screenshot. »

6. Peut se connecter à une instance Chrome déjà lancée. Impact concret du durcissement Chrome 136 (voir E.3) : issue GitHub #1830, titre exact « autoConnect fails against default Chrome profile on macOS after Chrome 136+ remote-debugging hardening » — preuve directe que ce durcissement casse la connexion au profil par défaut pour cet outil précis.

**browser-use (browser-use/browser-use)**

7. A migré de Playwright vers CDP direct.
   Source : billet officiel browser-use.com/posts/playwright-to-cdp — le relais Playwright (« a 2nd network hop going through a node.js playwright server websocket ») coûtait en latence/fiabilité sur des cas limites (crash d'onglet, captures plein-écran >16000px, iframes cross-origin).

8. Représentation : approche DOM/CDP « super-selectors » combinant `targetId`, `frameId`, `backendNodeId`, position x/y + sélecteurs de repli — plus proche d'une sérialisation DOM enrichie côté CDP que d'un arbre d'accessibilité épuré.

9. Peut piloter le vrai profil Chrome : README confirme `Browser.from_system_chrome()` pour réutiliser un profil existant, ou se connecter en CDP à un navigateur local/cloud/distant.

**Stagehand (browserbase/stagehand)**

10. Approche hybride DOM + arbre d'accessibilité, construite au-dessus de Playwright (même mécanisme CDP). Doc/retours communautaires : « hybrid accessibility-tree trimming », réduction de 80-90 % de la taille vs DOM brut ; pour chaque frame, capture de l'arbre d'accessibilité simplifié + XPath absolu.

11. Débat actif en 2026 chez les mainteneurs eux-mêmes sur l'évolution de l'approche : issue GitHub #1572 « Should we consider using the Accessibility Tree approach from vercel-labs/agent-browser? »

**Claude in Chrome (Anthropic)** — précédent le plus proche du projet

12. Extension Chrome Web Store, doc officielle support.claude.com/en/articles/12012173. Mécanisme confirmé mot pour mot : « The extension uses Chrome's debugger API — the same low-level interface behind Chrome DevTools — which gives it access to the console, the DOM, network requests, and browser-level click and type actions. »

13. Permission `debugger` justifiée explicitement par Anthropic : « This is what allows Claude to actually control your browser – clicking buttons, typing text, and taking screenshots. »

14. Panneau latéral par onglet : permission `sidePanel` — « lets Claude appear as a panel on the side of your browser » — exactement le pattern UI visé par le copilote.

15. Autres permissions citées (support.claude.com + recoupement secondaire, liste **non confirmée à 100 % sur un manifest.json unique**) : `scripting`, `tabs`, `storage`, `webNavigation`, `downloads`, `nativeMessaging`, `declarativeNetRequestWithHostAccess`, `offscreen` — total ~14-15 permissions. La fiche Chrome Web Store elle-même n'affiche publiquement que des catégories de données (« Personally identifiable information », « Website content »…), pas le détail manifest.

16. Modes d'approbation documentés : « Manually approve » (pause avant chaque action), « Automatically approve » (défaut dans les panneaux Cowork), « Skip all approvals ».
   → **Surprise : « Claude in Chrome » est quasiment un prototype grandeur réelle de la spec visée** — extension MV3, panneau latéral, `chrome.debugger` pour piloter le vrai navigateur, modèle d'approbation à paliers. Précédent utile pour calibrer le geste « l'utilisateur clique lui-même sur Submit » du copilote.
   → *[Note de la session principale : ce constat établit qu'une **extension** est la porte d'entrée vers le vrai Chrome. Il n'impose pas `chrome.debugger` : la spec (§ 5.1) recommande des événements synthétiques par pilote et garde `chrome.debugger` comme voie de secours mesurée, hors Web Store.]*

**WebMCP / navigator.modelContext** — logique inverse (le site expose des outils, pas l'agent qui lit la page)

17. Statut : Draft Community Group Report du W3C Web Machine Learning CG, coécrit par les équipes Chrome (Google) et Edge (Microsoft) ; MCP-B d'Amazon cité comme précurseur conceptuel ; Intel/Samsung/Apple/Huawei listés comme participants du CG (participation ≠ engagement d'implémentation).
   Source : w3c-cg.github.io/aikr/webMCP/webmcp-technical-notes.html.

18. Chronologie confirmée à la source primaire Chromium (blink-dev, « Intent to Experiment », groups.google.com/a/chromium.org/g/blink-dev/c/gmYffo5WOE8) : essai Chrome 146 Canary dès le 10/02/2026 derrière le flag « WebMCP for testing » (developer.chrome.com/blog/webmcp-epp), puis origin trial confirmé « Origin trial desktop first: 149 » → « Origin trial desktop last: 156 », citation de l'approbateur : « LGTM to experiment from M149 to M156 inclusive. » Une cible de passage par défaut à Chrome 157, vue uniquement en sources secondaires, reste **NON VÉRIFIÉE** à une source primaire.

19. Mécanisme : `navigator.modelContext.registerTool()` (API impérative) + attributs HTML déclaratifs sur formulaires — le site publie un contrat d'outils, l'agent appelle directement la fonction au lieu de parser le DOM.
   → **Surprise : WebMCP inverse le problème** (le site expose des outils plutôt que l'agent qui lit la page) et progresse vite, mais ne sert à rien pour le copilote tant que Greenhouse/Lever/Ashby/Workday/SmartRecruiters ne l'implémentent pas, ce qui n'est a priori pas pour tout de suite. À surveiller sur 12-24 mois si l'origin trial M149-156 débouche sur une adoption côté ATS.

### E.3 Chrome 136+ et --remote-debugging-port sur le profil par défaut

1. À partir de **Chrome 136**, « --remote-debugging-port and --remote-debugging-pipe » « will no longer be respected if attempting to debug the default Chrome data directory » ; il faut désormais coupler avec un `--user-data-dir` non standard.
   Source : https://developer.chrome.com/blog/remote-debugging-port.

2. Rationale citée : hausse constatée des attaquants utilisant le remote debugging pour voler des cookies après le déploiement de l'App-Bound Encryption ; « a non-standard data directory uses a different encryption key meaning Chrome's data is now protected from attackers. »

3. Conséquence directe confirmée par un cas réel : il devient **impossible** de piloter le vrai profil par défaut de l'utilisateur via le port CDP externe classique ; ça ne marche que sur un profil jetable séparé. C'est précisément ce qui force Playwright MCP et chrome-devtools-mcp à passer par une extension installée (`chrome.debugger`) plutôt que par le port externe — preuve concrète : issue #1830 de chrome-devtools-mcp, cassure documentée sur macOS après ce durcissement.

4. → **Conséquence stratégique pour le copilote** : l'architecture « extension MV3 installée avec permission `debugger`, pas de processus externe sur `--remote-debugging-port` » est la **seule voie viable** pour toucher le vrai profil Chrome de l'utilisateur en 2026. Ce changement sécuritaire valide le choix de départ (extension) au lieu de le menacer.
   → *[Note de la session principale : ce constat établit qu'une **extension** est la porte d'entrée vers le vrai Chrome. Il n'impose pas `chrome.debugger` : la spec (§ 5.1) recommande des événements synthétiques par pilote et garde `chrome.debugger` comme voie de secours mesurée, hors Web Store.]*

### E.4 IA intégrée à Chrome (Prompt API / Gemini Nano)

1. Liste des API IA embarquées disponibles aux extensions : Prompt API, Writer, Rewriter, Translator, Language Detector, Summarizer, Proofreader — statuts mixtes (certaines encore en origin trial).
   Source : https://developer.chrome.com/docs/extensions/ai.

2. « No data is sent to Google or any third party when using the model » ; le réseau n'est requis que pour le téléchargement initial du modèle, pas pour l'usage ensuite.
   Source : https://developer.chrome.com/docs/ai/prompt-api. L'origin trial spécifique aux extensions a couru de **Chrome 131 à Chrome 136** (developer.chrome.com/blog/prompt-api-origin-trial), et la doc actuelle demande explicitement de « remove the expired origin trial permissions: "permissions": ["aiLanguageModelOriginTrial"] » — signe que l'API est sortie de la phase essai côté extensions.
   → **Surprise** : Gemini Nano côté extensions a terminé sa phase d'essai en un seul cycle de releases et tourne réellement 100 % hors-ligne — une option de classification locale gratuite déjà disponible, alors qu'elle est souvent perçue comme encore expérimentale.

3. Conséquence pour le copilote : Gemini Nano local est une option réelle pour classer des champs de formulaire localement sans toucher un backend, avec un argument coût/vie privée fort. Limites non vérifiées dans cette session : disponibilité dépendante du matériel de l'utilisateur (modèle téléchargé par appareil), et **NON VÉRIFIÉ** la prise en charge d'une sortie structurée (JSON schema) pour un cas d'usage de classification de champs — à tester empiriquement avant d'en dépendre dans l'architecture.

---

## F. Chrome Web Store (règles 2026)

1. Objet unique obligatoire : « An extension must have a single purpose that is narrow and easy to understand » ; fonctionnalités non liées interdites dans la même extension.
   Source : https://developer.chrome.com/docs/webstore/program-policies/policies.
   → Le copilote doit déclarer UN objet (« remplir des candidatures sur Greenhouse/Lever/Ashby/Workday/SmartRecruiters ») sans y greffer d'autres fonctions Kairo (ex. pas le suivi Gmail dans la même extension si ça complique l'objet déclaré — à trancher à la conception).

2. Limited Use : usage strictement limité à l'objet unique déclaré ; interdictions explicites citées : « Transferring, using, or selling data for personalized advertisements », « Transferring or selling user data to third parties like advertising platforms, data brokers... », usage pour évaluer la solvabilité interdit, « Collection and use of web browsing activity is prohibited » hors fonctionnalité utilisateur explicitement divulguée.
   Source : même politique, section `/program-policies/limited-use`.

3. Mise à jour 2026 (annoncée le 01/07/2026, appliquée dès le 01/08/2026) : désormais « any user data collected by an extension must now be strictly necessary to the extension's disclosed single purpose » et toute collecte doit être « prominently disclosed to the user — regardless of whether the data is closely related to the extension's single purpose » ; obligation de signaler proactivement tout changement ultérieur de pratique de données. Même mise à jour interdit les extensions « designed to circumvent safety guardrails... of AI-powered services ».
   Source : developer.chrome.com/blog/cws-policy-updates-2026.
   → Le copilote (qui lit des données de profil/candidature sensibles) doit tout divulguer, même ce qui semble évident à l'équipe.

4. Remote code (MV3) : « the full functionality of an extension must be easily discernible from its submitted code » ; `eval()` sur une chaîne récupérée à distance est explicitement cité comme violation type ; exceptions étroites explicitement nommées : « the Debugger API » et « User Scripts API ».
   → Le pilotage CDP via `chrome.debugger` est dans le périmètre toléré ; un éventuel moteur de mapping/LLM côté copilote ne doit renvoyer que des données, jamais du code exécutable récupéré à distance.

5. `host_permissions` larges vs `activeTab`/`optional_host_permissions` : « Adding or changing match patterns in the "host_permissions"... fields... will also trigger a warning », recommandation explicite : « Consider implementing optional permissions or a less powerful API to avoid alarming warnings. »
   Source : developer.chrome.com/docs/extensions/develop/concepts/declare-permissions.
   → Pour les 5 ATS ciblés, préférer des `host_permissions` scopés aux domaines exacts (pas `<all_urls>`) ou des `optional_host_permissions` demandés à l'usage.

6. Permission `debugger`, avertissement officiel confirmé : « Access the page debugger backend » + « Read and change all your data on all websites. »
   Source : developer.chrome.com/docs/extensions/reference/permissions-list.
   → Ce second avertissement est large et **indépendant** du scoping des host_permissions (le `debugger` n'est pas limité par domaine) — à anticiper dans le discours utilisateur/store listing, avertissement effrayant mais incontournable si le copilote lit l'AX tree via CDP.

7. Délais de revue : « For most extensions, review is completed within a few days, but it can take up to a few weeks » ; facteurs de ralentissement cités explicitement : nouveau développeur/nouvelle extension, demande de « dangerous permission », host_permissions larges (`*://*/*`, `<all_urls>`), changements de code importants ; escalade possible si plus de 3 semaines sans nouvelles.
   Source : https://developer.chrome.com/docs/webstore/review-process.

8. Visibilité Public/Non répertorié/Privé : même politique et même processus de revue pour les trois (point recoupé via sources secondaires citant la doc officielle, **non re-vérifié par fetch direct réussi** cette session). Privé = testeurs désignés par email de compte Google dans le dashboard ; Non répertorié = installable par lien direct, non indexé.

9. Politique de confidentialité obligatoire : toute extension traitant des données utilisateur « must post an accurate and up to date privacy policy » qui, combinée aux divulgations in-produit, « comprehensively disclose[s] how your Product collects, uses and shares user data and all parties the user data will be shared with. »
   → Non négociable dès que le copilote lit des données de profil/candidature.

10. Mode développeur / extensions non empaquetées, changements 2025-2026 :
    - **Chrome 134** (reporté de 133 ; fil officiel chromium-extensions, groups.google.com/a/chromium.org/g/chromium-extensions/c/cTdMVtxxooY, 04/02/2025) : « unpacked extensions loaded from the chrome://extensions page will only be enabled if the developer mode switch is turned on » — avant, elles restaient actives même après avoir désactivé le mode développeur ; désormais désactivation immédiate.
    - **Chrome 137** (juin 2025, developer.chrome.com/blog/extension-news-june-2025) : suppression totale du flag `--load-extension`, « commonly abused to load malicious and unwanted software into the browser » ; Google a travaillé avec Puppeteer pour fournir une alternative de test légitime (pptr.dev/guides/chrome-extensions).
      → **Surprise** : Chrome a purement et simplement supprimé (pas juste restreint) un outil de confort très utilisé par les développeurs/tests, au motif qu'il servait à charger des logiciels malveillants.
    - Conséquence pour le pipeline de dev/CI du copilote : ne pas prévoir de chargement d'extension par ligne de commande (`--load-extension`) sur Chrome ≥137 ; passer par le mode développeur + chargement « non empaqueté » manuel, par les guides Puppeteer mis à jour, ou par un canal Privé du Web Store pour les machines de test.

---

## G. Auth extension ↔ Supabase

1. Pas de page dédiée « browser extension » dans la doc officielle Supabase.
   Vérifié en lisant `supabase.com/docs/guides/auth/sessions/managing-user-sessions` (aucune mention de chrome.storage/extension) et `supabase.com/docs/guides/auth/server-side/advanced-guide` (page exclusivement SSR/cookies).
   → Il faudra documenter nous-mêmes le pattern extension ; Supabase ne le garantit officiellement pas.

2. Le mécanisme générique de stockage custom existe, mais n'est documenté que pour SSR/React Native.
   Source : `supabase.com/docs/guides/auth/server-side/advanced-guide` — « Supabase client libraries provide a customizable storage option when a client is initiated, allowing you to change where tokens are stored. » / `reference/javascript/initializing` montre `auth: { storage: AsyncStorage, autoRefreshToken: true, persistSession: true, detectSessionInUrl: false }` (exemple React Native, avec un `LargeSecureStore` chiffré).
   → Un adaptateur `chrome.storage.local` est une extrapolation légitime du contrat d'interface storage, mais pas un pattern officiellement validé par Supabase pour MV3.

3. PKCE (`flowType`) : **NON VÉRIFIÉ** à cet endroit précis de la doc — la page `reference/javascript/initializing` lue ne liste que `autoRefreshToken`, `persistSession`, `detectSessionInUrl`, `storage`, aucune option `flowType` visible dans le contenu récupéré (possible qu'elle soit documentée ailleurs, non localisée dans cette session).

4. Discussions officielles du repo supabase/supabase : **aucune réponse de mainteneur Supabase** dans les deux discussions GitHub trouvées (`github.com/orgs/supabase/discussions/19547` et `/34966`), toutes deux portant sur `chrome.identity.launchWebAuthFlow()` + `signInWithOAuth({skipBrowserRedirect:true})`, se terminant par des bricolages communautaires (client OAuth type « Web application » plutôt qu'un type « extension » dédié, ajout de `https://<extension-id>.chromiumapp.org` en redirect autorisé, parsing manuel du hash). Un commentateur déconseille même l'approche directe pour des raisons de sécurité (clé API exposée).
   → **Surprise** : le pattern Supabase-extension qui circule en ligne est entièrement communautaire, jamais validé par l'équipe Supabase — à durcir nous-mêmes.

5. Mécanique `chrome.identity` confirmée côté Chrome : `launchWebAuthFlow()` « Starts an auth flow at the specified URL », génère un callback sur `https://<app-id>.chromiumapp.org/*`, nécessite la permission `identity`, conçu pour « authentication flows with non-Google identity providers ».
   Source : developer.chrome.com/docs/extensions/reference/api/identity. Ceci correspond au cas Supabase (le fournisseur vu par Chrome est le serveur Supabase, pas Google).
   → Le flux est mécaniquement valide côté Chrome ; l'intégration Supabase reste à notre charge et à tester.

6. Rafraîchissement du jeton dans un service worker MV3 : **NON VÉRIFIÉ** à la source. Rien trouvé dans la doc Supabase ni dans les deux discussions GitHub qui documente le cas MV3 (service worker éphémère, `autoRefreshToken` basé sur un timer qui ne survit pas à la suspension du worker — cf. D.3).
   → À traiter comme risque architecture non couvert par la doc officielle ; prévoir un rafraîchissement déclenché à chaque réveil du SW plutôt qu'un timer qui tourne en continu.

---

## H. Gmail (suivi des réponses de recruteurs)

### H.1 Classification des scopes Gmail

Source unique faisant autorité : `developers.google.com/workspace/gmail/api/auth/scopes`. Définition citée : « Restricted: These scopes provide wide access to Google user data and require restricted scope OAuth App Verification. »

1. `gmail.readonly` → **Restricted** (« View your email messages and settings. »)
   → Lire les réponses recruteurs en entier impose la vérification restreinte lourde (voir H.2).

2. `gmail.metadata` → **Restricted** (« View your email message metadata such as labels and headers, but not the email body. »)
   → Même contrainte de vérification que readonly, pour un gain de surface d'attaque mais sans dispense de CASA.

3. `gmail.modify` → **Restricted** (lecture/écriture sauf suppression définitive)
   → Nécessaire pour taguer/archiver les réponses, même contrainte que readonly.

4. `gmail.labels` → **Non-sensitive** (« See and edit your email labels. »)
   → Seul scope Gmail utile au copilote qui échappe à la vérification restreinte/CASA — mais ne permet ni de lire ni de rechercher le contenu des mails, seulement de gérer les labels existants.

5. Pour contexte, `gmail.send` est **Sensitive** (catégorie intermédiaire, pas Restricted) selon la même page.

### H.2 Contraintes d'un scope restreint

1. Vérification + évaluation de sécurité obligatoires.
   Source : `developers.google.com/identity/protocols/oauth2/production-readiness/restricted-scope-verification` — « Apps requesting sensitive or restricted Google API scopes to access consumer data require additional verification and potentially a security assessment » ; « To standardize our security assessment we use the App Defense Alliance and the cloud application security assessment framework (CASA). »
   → Passer `gmail.readonly`/`gmail.modify`/`gmail.metadata` en prod = parcours CASA obligatoire, pas un simple formulaire.

2. Terminologie actuelle (oct. 2026) côté Google = **AL1/AL2** (Assurance Level), pas « Tier 2/3 ».
   Source : `support.google.com/cloud/answer/13465431` — « Applications are assigned to either the AL1 or AL2 assurance level » selon sensibilité des données, nombre d'utilisateurs, « internal risk indicators. »
   → **Surprise** : les nombreux billets de blog qui parlent de « Tier 2/Tier 3 » décrivent une terminologie antérieure/parallèle (App Defense Alliance), pas la nomenclature Google actuelle — ces deux nomenclatures coexistent et créent de la confusion dans tout ce qu'on trouve en ligne.

3. Réévaluation périodique.
   Source : `support.google.com/cloud/answer/13463816` — « Apps that access restricted scopes are required to complete a security assessment every 12 months » et « a comprehensive test of your app, regardless of any changes made to the app. »
   → Coût récurrent annuel, pas un one-shot.

4. Coût : Google ne facture rien directement ; le tarif de l'auditeur tiers est libre.
   Source : `support.google.com/cloud/answer/13463817` — « Google does not charge the developer any fees for security assessment » et « The cost for such a service is agreed on between the developer and the assessor without any involvement from Google. »
   → **NON VÉRIFIÉ** : aucun chiffre officiel Google/App Defense Alliance trouvé (la page officielle App Defense Alliance `appdefensealliance.dev/casa` et `/casa/casa-tiering` ne donne aucun prix non plus) — les montants ~500-4500 $ qui circulent en ligne viennent uniquement de sites d'auditeurs tiers, jamais confirmés à une source Google/ADA.

5. Mode Testing : plafond de 100 utilisateurs.
   Source : `support.google.com/cloud/answer/15549945` — « Projects configured with a publishing status of Testing are limited to up to 100 test users listed in the OAuth consent screen. »
   → Largement suffisant pour un usage perso/bêta fermée de Kairo, zéro vérification nécessaire tant qu'on reste sous 100 testeurs listés.

6. Mode Testing : refresh token à 7 jours.
   Même page : « If your OAuth client requests an `offline` access type and receives a refresh token, that token will also expire » après sept jours pour les utilisateurs de test.
   → En Testing, il faudra ré-autoriser l'app chaque semaine — gênant pour un suivi automatique en continu, argument de plus pour soit viser la vérification complète, soit éviter le scope restreint (voir H.5).

### H.3 Limited Use (transfert à un LLM tiers, entraînement de modèle)

1. La politique générale encadre transfert et lecture humaine mais **ne mentionne pas du tout l'IA/le ML**.
   Source : `developers.google.com/terms/api-services-user-data-policy` — vérifié explicitement en relisant toute la page pour les mots AI/ML/train/model : aucune occurrence. Citations : « Don't allow humans to read the data, unless: You first obtained the user's affirmative agreement... » et interdiction de « Transferring, selling, or using user data for serving ads. »
   → Cette page seule ne suffit pas à répondre à la question d'entraînement de modèle — voir point 2.

2. La clause sur l'entraînement de modèle IA/ML est dans une politique **séparée et plus spécifique**, applicable à Gmail.
   Source : `developers.google.com/workspace/workspace-api-user-data-developer-policy`, section « Limited use of user data » — « Transferring, selling, or using user data to create, train, or improve a machine learning or artificial intelligence model beyond that specific user's personalized model for the appropriate use case or user-facing feature. »
   → **Conséquence directe pour le copilote** : envoyer le texte d'un mail recruteur à un LLM tiers (Claude/GPT) pour classer/résumer **est permis** si ça reste au service de la fonctionnalité utilisateur et n'entraîne/n'améliore pas un modèle général côté fournisseur LLM ; il faut s'assurer contractuellement (ToS de l'API LLM utilisée) qu'aucune donnée n'est utilisée pour entraîner un modèle de fondation.

3. Les apps CRM / reporting email sont un usage **explicitement autorisé** des scopes Gmail.
   Même page, section « Appropriate access to and use of Gmail Scopes » — « Applications that enhance the email experience for productivity purposes (such as applications for customer relationship management...) » et « Applications that use information from emails to provide reporting or monitoring services for the benefit of users. »
   → **Surprise** : le cas d'usage exact de Kairo (CRM de candidature qui classe les réponses recruteurs) correspond quasi mot pour mot à un cas approuvé par Google.

4. Exigence de sécurité obligatoire et peu connue : protection anti prompt-injection pour toute app à scope restreint qui traite les données avec de l'IA.
   Même page, section « Maintain a secure operating environment » — « Protecting against prompt injection techniques by either using Google Cloud Platform's Model Armor or other prompt injection protection » (formulé comme obligation, pas option).
   → **Conséquence sous-estimée** : si le copilote fait lire du contenu Gmail par un LLM, Google impose une protection anti-injection (Model Armor ou équivalent) **avant** de demander la vérification du scope restreint — à ajouter dès l'architecture du pipeline, pas après coup.

### H.4 Mécanique watch/Pub/Sub/history/quotas

1. `users.watch` déclenche les notifications via Pub/Sub.
   Source : `developers.google.com/workspace/gmail/api/guides/push` — « The Gmail API uses the Cloud Pub/Sub API to deliver push notifications. »
   → Il faut créer un topic Pub/Sub côté GCP, pas juste appeler l'API Gmail seule.

2. Renouvellement obligatoire tous les 7 jours.
   Même page : « You must call the watch method at least once every 7 days or you'll stop receiving updates for the user. »
   → Il faut un cron de renouvellement du watch, sans quoi le suivi des réponses s'arrête silencieusement.

3. Débit limité à 1 évènement/s par utilisateur surveillé (« Each Gmail user being watched has a maximum notification rate of one event per second »), sans chiffre de quota Pub/Sub détaillé sur cette page (renvoi à la doc Cloud Pub/Sub, **non vérifiée** dans cette session).

4. Synchronisation incrémentale via `history.list` + `startHistoryId`.
   Source : `developers.google.com/workspace/gmail/api/guides/sync` — « you can perform a partial sync using the history.list method to return all history records newer than the startHistoryId » et « History records are typically available for at least one week and often longer... might be unavailable in rare cases. » Si le `startHistoryId` est hors fenêtre : HTTP 404.
   → Si le backend Kairo tombe en panne plus d'une semaine, il doit prévoir un fallback vers une full-sync (`messages.list`), pas juste un retry de l'historique.

5. Coûts en unités de quota confirmés verbatim.
   Source : `developers.google.com/workspace/gmail/api/reference/quota` — `watch`=100, `history.list`=2, `messages.list`=5, `messages.get`=20, `drafts.create`=10, `messages.send`=100 ; plafond « Per minute per project: 1,200,000 quota units » et « Per minute per user per project: 6,000 quota units. »
   → Le pattern watch+history (100+2 unités par cycle) est très économe comparé à un polling `messages.list`+`messages.get` répété (5+20=25 unités par mail relu).

6. Recherche par requête `q=` : « supports most of the same advanced search syntax as the Gmail web interface » (renvoi à support.google.com/mail/answer/7190), exemple officiel donné : `q=in:sent after:2014/01/01 before:2014/02/01`. Attention : « All dates used in the search query are interpreted as midnight on that date in the PST timezone » (sauf passage en secondes Unix), et deux divergences documentées avec l'UI web : pas d'expansion d'alias, pas de recherche thread-wide.
   → **NON VÉRIFIÉ** spécifiquement pour l'opérateur `newer_than:` cité dans la question initiale — la page officielle illustre `after:`/`before:`, pas `newer_than:` nommément (l'opérateur existe côté UI Gmail donc probablement supporté via « most of the same syntax », mais pas de citation directe le confirmant).

### H.5 Alternatives sans scope restreint

1. Transfert automatique par filtre Gmail.
   Source : `support.google.com/mail/answer/10957` (forwarding) et `developers.google.com/workspace/gmail/api/guides/forwarding_settings` (méthode `updateAutoForwarding`) — nécessite une adresse de forwarding **vérifiée** au préalable.
   → Viable sans scope Gmail restreint côté copilote (toute la lecture se fait sur la boîte de réception, pas via l'API Gmail de l'utilisateur), mais demande une étape de vérification d'adresse côté Gmail et une infra de réception (ex. une adresse @kairocareer.app) — cohérent avec le routage IA déjà en place dans Kairo (llm_job côté Vercel/Railway).

2. IMAP + mot de passe d'application. Aide officielle Google : toujours disponibles en oct. 2026 mais seulement si la 2-Step Verification est activée, et Google déconseille explicitement : « App passwords aren't recommended and are unnecessary in most cases. To help keep your account secure, use 'Sign in with Google' to connect apps to your Google Account. » Révoqués automatiquement si le mot de passe du compte change.
   → Alternative fonctionnelle mais fragile (dépend de 2FA activée côté utilisateur, cassée au moindre changement de mot de passe) et officiellement déconseillée par Google lui-même — pas un choix d'architecture solide pour un produit ouvert à d'autres utilisateurs.

3. Lecture de l'onglet Gmail par l'extension (content script / DOM) : **NON VÉRIFIÉ** pour une règle spécifique. Lecture de `developer.chrome.com/docs/webstore/program-policies/policies` et `.../user-data-faq` en cherchant explicitement toute mention de Gmail/DOM/webmail : rien de spécifique à Gmail trouvé. Seules les règles génériques du Chrome Web Store s'appliquent (déjà confirmées en F) : « Developers are only allowed to use permissions, which collect, to provide or improve your single purpose or user-facing features », interdiction de transfert hors du périmètre du single purpose, interdiction de lecture humaine sans consentement, obligation de politique de confidentialité publiée et de disclosure « Limited Use » visible depuis la page d'accueil du Store.
   → Pas de règle Google trouvée interdisant nommément le DOM-scraping de Gmail (contrairement à l'API Gmail où les scopes restreints sont nommés explicitement) — zone grise à traiter avec prudence plutôt qu'à exploiter.

---

## Plateforme — ce qui n'a pas pu être vérifié

- **A.3** : `isTrusted=true` produit nommément par `Input.dispatchMouseEvent`/`dispatchKeyEvent`/`insertText` — aucune doc primaire lue ne l'affirme explicitement (déduction d'architecture Blink, pas une citation directe).
- **A.3** : interaction précise entre une session `chrome.debugger` attachée et le throttling rAF/timers d'un onglet non visible (seules les définitions isolées de `Page.setWebLifecycleState` et `Emulation.setFocusEmulationEnabled` sont confirmées, pas leur effet combiné documenté).
- **A.2** : nom exact et statut 2026 de la policy entreprise masquant la bannière pour les extensions force-installées (`DeveloperToolsSilentManagedDebuggerAPIEnabled` confirmé seulement dans une revue de code de 2017, non relu sur une liste de policies live).
- **A.4** : détail technique exact (quelle fonction source, quel check de permission) bloquant `DOM.setFileInputFiles` pour `chrome.debugger` d'extension — convergence d'issues GitHub tierces, pas de lecture directe du .cc source Chromium (crbug 928255 et issues.chromium.org/40090289 non lisibles en JS dans cette session).
- **A.6** : taux de rejet Chrome Web Store spécifique à la permission `debugger` — aucune page officielle ne la cite nommément, seulement la catégorie générique « dangerous permission requests ».
- **B.2** : version Chrome exacte d'introduction de `match_origin_as_fallback` et de `content_scripts[].world` statique dans le manifest.
- **C.10** : limite « un seul panneau visible par fenêtre » et largeur exacte du side panel — seulement corroborées par des forums tiers, absentes de la doc officielle malgré plusieurs tentatives.
- **C.2** : résolution officielle de l'issue GoogleChrome/chrome-extensions-samples#987 (`default_path` + `tabId` → panneau global) — issue ouverte, aucune réponse d'équipe Chrome visible.
- **D.2** : chiffre exact de la résolution des timers dans un onglet caché « ordinaire » hors throttling chaîné intensif — seule la mécanique Chrome 88 précise (clamp 4ms, conditions chain≥5/hidden>5min/silent≥30s) est confirmée.
- **D.2** : l'affirmation « Chromium ne produit aucune frame de compositeur pour un onglet caché » — corroborée par des issues GitHub tierces, jamais retracée à bugs.chromium.org/source.chromium.org.
- **D.4** : restriction explicite sur la largeur des match patterns autorisés dans `externally_connectable.matches` (ex. interdiction de `*://*/*`).
- **E.1** : confirmation normative (au-delà de la liste de domaines CDP) que `Accessibility.getFullAXTree`/`queryAXTree` fonctionnent sans restriction supplémentaire pour une extension — fonctionne en pratique selon des fils communautaires, pas de doc normative dédiée.
- **E.1** : absence d'annonce officielle explicite d'abandon d'`Element.computedRole`/`computedName` — déduite de l'absence totale de ship, pas d'une rétractation documentée.
- **E.2** : liste canonique exacte des permissions manifest de « Claude in Chrome » — recoupée via support.claude.com + sources secondaires, pas via lecture directe d'un manifest.json officiel ou de la fiche CWS détaillée.
- **E.2** : permissions/manifest exact du « Playwright Extension »/« Playwright MCP Bridge » — l'usage de `chrome.debugger` est confirmé via des sources secondaires convergentes, mais le manifest.json lui-même n'a pas pu être lu cette session.
- **E.2** : Chrome 157 comme cible de passage par défaut de WebMCP — chiffre vu uniquement en sources secondaires ; seul le trial M149-M156 est confirmé à la source blink-dev primaire.
- **E.4** : prise en charge d'une sortie structurée (JSON schema) par la Prompt API/Gemini Nano pour un cas d'usage de classification de champs — plausible par design, non démontré à la source.
- **F.8** : égalité de traitement en revue entre visibilité Public/Non répertorié/Privé — obtenu par agrégation de recherche, pas par fetch direct réussi de la page officielle de distribution.
- **G.3** : option `flowType`/PKCE dans le client JS Supabase — non localisée dans la page précise consultée (probablement documentée ailleurs chez Supabase).
- **G.6** : comportement du rafraîchissement de jeton Supabase dans un service worker MV3 éphémère — aucune doc officielle trouvée.
- **H.2** : tout chiffre de coût CASA en devise réelle provenant d'une source Google ou App Defense Alliance — aucun chiffre officiel publié par l'un ou l'autre.
- **H.4** : support explicite de l'opérateur de recherche `newer_than:` dans le paramètre `q=` de l'API Gmail (uniquement `after:`/`before:` illustrés à la source).
- **H.5** : règle Chrome Web Store spécifique au DOM-scraping d'un onglet Gmail par une extension — rien trouvé de nommé, seules les règles génériques Limited Use/single purpose s'appliquent.

---

## Plateforme — surprises

- **La bannière de debug n'est pas par onglet** : elle s'affiche sur tous les onglets de toutes les fenêtres du profil dès qu'une session `chrome.debugger` est active, y compris les onglets ouverts après l'attache (code source `GlobalConfirmInfoBar`).
- **Cliquer « Cancel » sur la bannière ne détache rien** : ça ferme juste la notification, le debugger reste attaché et pleinement fonctionnel — contre-intuitif pour l'utilisateur, qui peut croire qu'il coupe l'accès de l'extension.
- **La spec HTML n'accorde explicitement à `click()` aucun statut « trusted »**, même appelé depuis le DOM natif — tout repose sur la fenêtre de « transient activation » ouverte par un vrai geste antérieur, jamais sur la confiance de l'appel lui-même.
- **`DOM.setFileInputFiles` est cassé pour toute extension Web Store**, y compris celle d'Anthropic (« Claude in Chrome ») elle-même, confirmé par un ticket GitHub ouvert sur leur propre repo — la méthode CDP la plus naturelle pour injecter un CV est une impasse ; il faut repasser par `input.files = dataTransfer.files` en content script (lui-même sans restriction d'origine côté spec HTML, mais exigeant d'avoir déjà les octets en mémoire).
- **Chrome 155 (durcissement entreprise de `chrome.debugger`) sort en stable précisément le jour de cette recherche** (6 oct. 2026) — mais ne concerne que les navigateurs managés avec policies spécifiques, donc hors périmètre pour un Chrome personnel.
- **rAF ne ralentit pas en onglet caché, il s'arrête complètement** jusqu'au retour en visible — contrairement à l'idée répandue d'un throttling à ~1 Hz.
- **Chrome est passé à un cycle de release de 2 semaines dès Chrome 153** (8 septembre 2026, toutes plateformes) — toute mention « Chrome XX+ » dans une spec va se périmer environ deux fois plus vite qu'avant.
- **Chrome 148 a introduit un espace de noms `browser.*` standardisé** (alias de `chrome.*`, porté par le W3C WebExtensions CG) avec `runtime.onMessage` pouvant retourner une Promise directement — `chrome.*` n'est pas déprécié mais Chrome recommande `browser.*` pour tout nouveau code.
- **Le changement le plus déterminant pour cette catégorie d'outils en 2025-2026 n'est pas une règle du Web Store mais un durcissement sécurité** (Chrome 136, anti-vol de cookies via App-Bound Encryption) qui bloque `--remote-debugging-port` sur le profil par défaut — et qui force justement Playwright MCP et chrome-devtools-mcp à migrer vers une extension installée + `chrome.debugger`, exactement l'architecture déjà envisagée pour le copilote. La contrainte valide le choix de départ au lieu de le menacer.
  *[Note de la session principale : ce constat établit qu'une **extension** est la porte d'entrée vers le vrai Chrome. Il n'impose pas `chrome.debugger` : la spec (§ 5.1) recommande des événements synthétiques par pilote et garde `chrome.debugger` comme voie de secours mesurée, hors Web Store.]*
- **`chrome.automation` et `Element.computedRole`/`computedName`**, les deux pistes DOM/accessibilité les plus « évidentes » a priori, sont toutes deux des impasses : la première cantonnée au canal dev/ChromeOS, la seconde proposée en 2014 et jamais expédiée en stable — l'écosystème a préféré réimplémenter l'algorithme accname en JS pur (`dom-accessibility-api`) plutôt que d'obtenir une API navigateur dédiée.
- **« Claude in Chrome » est quasiment un prototype grandeur réelle de la spec visée** : extension MV3, panneau latéral, `chrome.debugger` pour piloter le vrai navigateur, modèle d'approbation à paliers — un précédent concret, pas une simple analogie.
  *[Note de la session principale : ce constat établit qu'une **extension** est la porte d'entrée vers le vrai Chrome. Il n'impose pas `chrome.debugger` : la spec (§ 5.1) recommande des événements synthétiques par pilote et garde `chrome.debugger` comme voie de secours mesurée, hors Web Store.]*
- **WebMCP inverse le problème** (le site publie des outils plutôt que l'agent qui lit la page) et a progressé vite (Canary en février 2026, origin trial M149-156 dès l'automne 2026) — mais ne sert à rien pour le copilote tant que les ATS ciblés ne l'implémentent pas.
- **Gemini Nano/Prompt API côté extensions a terminé sa phase d'essai en un seul cycle de releases** (Chrome 131→136) et tourne réellement 100 % hors-ligne — une option de classification locale gratuite et déjà disponible, alors qu'elle est souvent perçue comme encore expérimentale.
- **Chrome a purement et simplement supprimé** (pas juste restreint) le flag `--load-extension` très utilisé par les développeurs/tests (Chrome 137), au motif qu'il servait à charger des logiciels malveillants — à anticiper pour tout pipeline CI du copilote.
- **Chrome protège déjà, de son propre chef, les « formulaires partiellement remplis » contre Memory Saver** — mais c'est une heuristique interne non documentée précisément (pas d'API pour l'interroger), donc le copilote ne peut pas s'y fier et doit poser `autoDiscardable:false` explicitement.
- **`chrome.alarms.persistAcrossSessions` (Chrome 150+)** révèle que, avant cette version, la survie d'une alarme au redémarrage du navigateur était officiellement « unpredictable » selon la doc elle-même — tout mécanisme de reprise de file construit sur `chrome.alarms` avant Chrome 150 reposait sur un comportement non garanti.
- **La politique qui interdit réellement d'entraîner un modèle IA/ML avec les données Gmail n'est pas celle qu'on cite habituellement** (la « Google API Services User Data Policy » généraliste ne mentionne pas l'IA à la lecture directe) mais une politique Workspace séparée et plus spécifique (`workspace-api-user-data-developer-policy`), qui par ailleurs **autorise explicitement** les apps de type CRM/reporting email comme usage légitime — le cas d'usage exact de Kairo est cité quasi mot pour mot comme cas approuvé — et impose en même temps une protection anti prompt-injection obligatoire, peu documentée ailleurs.
- **La terminologie officielle des niveaux de vérification Gmail est « AL1/AL2 »** (support.google.com), alors que la quasi-totalité du contenu en ligne parle encore de « Tier 2/Tier 3 » — deux nomenclatures coexistent (ADA vs Google) et créent de la confusion.
- **`gmail.labels` est le seul scope Gmail non-sensible** — gère les labels sans jamais déclencher la vérification restreinte/CASA, mais sans aucun accès en lecture au contenu : utile en brique annexe, pas comme solution de suivi des réponses.
- **Les discussions officielles du repo supabase/supabase sur l'auth en extension Chrome sont restées sans réponse de l'équipe Supabase** dans les deux cas trouvés — le pattern qui circule (`chrome.identity.launchWebAuthFlow` + `skipBrowserRedirect`) est entièrement communautaire, jamais validé par Supabase.

---

# Deuxième partie — vérifications de la session principale

## I. Vérifications faites par la session principale (06/10/2026)

Faits dont la spec dépend directement, relus un par un à la source par la session qui a écrit
la spec (pas par un agent). Le quota de recherches web de la session a été consommé par les
deux agents de recherche : ces vérifications sont des lectures directes de pages connues.

1. **Prix des modèles Claude.** Lu sur https://platform.claude.com/docs/en/about-claude/pricing :
   Haiku 4.5 = 1 $ / 5 $ par million de tokens (entrée / sortie), lecture de cache 0,10 $ ;
   Sonnet 5 = 2 $ / 10 $, lecture de cache 0,20 $ — et la page précise que ce prix
   d'introduction « is now the standard price », la hausse prévue au 01/09/2026 « will not
   occur » ; Sonnet 5.5 = 2 $ / 10 $ ; Opus 5 = 5 $ / 25 $ ; Opus 5.5 = 4 $ / 20 $. Message
   Batches : « 50% discount on both input and output tokens ». Écriture de cache 1,25× (5 min)
   ou 2× (1 h), lecture 0,1×. Même page : « Claude 4.7 and later models … use a newer
   tokenizer … approximately 30% more tokens for the same text » → un même prompt pèse ≈ 30 %
   de plus sur Sonnet 5 que sur Haiku 4.5 ; la spec (§ 17) en tient compte.
   → Conséquence : Haiku 4.5 pour tout ce que le code sait vérifier, Sonnet 5 pour la rédaction.
2. **`debugger` ne peut pas être une permission optionnelle.** Lu sur
   https://developer.chrome.com/docs/extensions/reference/api/permissions : « Most Chrome
   extension permissions can be specified as optional, with the following exceptions » —
   `debugger`, `declarativeNetRequest`, `devtools`, `geolocation`, `mdns`, `proxy`, `tts`,
   `ttsEngine`, `wallpaper`. Même page : « Permissions must be requested from inside a user
   gesture », et pour des hôtes découverts à l'exécution : « include "https://*/*" in your
   extension's optional_host_permissions ».
   → Conséquence : impossible de ne demander `debugger` qu'aux personnes qui en auraient
   besoin. La déclarer, c'est l'imposer à tous dès l'installation. En revanche l'accès à un
   site inconnu peut, lui, se demander site par site.
3. **Tester une extension dans un navigateur automatisé.** Lu sur
   https://playwright.dev/docs/chrome-extensions : seul le Chromium livré avec Playwright
   charge une extension — « Google Chrome and Microsoft Edge removed the command-line flags
   needed to side-load extensions » ; il faut un contexte persistant
   (`launchPersistentContext`) et les arguments `--load-extension` /
   `--disable-extensions-except` ; le mode sans fenêtre est possible ; le service worker MV3
   se récupère par `context.serviceWorkers()`.
   → Conséquence : le banc (spec § 14.1) tourne sur ce Chromium, pas sur Chrome.
4. **Comment une bibliothèque de tests pilote react-select.** Lu dans le code de
   `react-select-event` (https://github.com/romgain/react-select-event, `src/index.ts`) :
   ouvrir = `fireEvent.focus(input)` puis `fireEvent.keyDown(input, { key: "ArrowDown",
   keyCode: 40 })` ; choisir = `fireEvent.click(optionElement)`. Ce sont des événements
   synthétiques (`dispatchEvent`).
   → Conséquence : react-select répond à des événements non « de confiance » — dans jsdom.
   Dans un vrai Chrome, sur le vrai formulaire Greenhouse, c'est **à prouver sur le banc**
   (spec § 5.1, critère de la semaine 1).
5. **Frais du Chrome Web Store.** https://developer.chrome.com/docs/webstore/register dit
   « pay a one-time registration fee » sans donner le montant sur la page lue.
6. **Où sont les offres de Ben.** Requête en lecture seule sur la base de prod
   (`opportunity`, 21 378 lignes, 06/10), par domaine de l'adresse de l'offre :

   | Adresse | Offres | Note ≥ 60 | Note ≥ 75 | Cartes au Pipeline (hors ignorées) |
   |---|---|---|---|---|
   | linkedin.com | 12 067 | 4 998 | 2 785 | 2 |
   | indeed.* | 5 220 | 1 546 | 914 | 3 |
   | greenhouse.io | 2 820 | 214 | 183 | 15 |
   | ashbyhq.com | 604 | 17 | 17 | 0 |
   | lever.co | 259 | 44 | 41 | 0 |
   | smartrecruiters.com | 40 | 5 | 2 | 0 |
   | myworkdayjobs.com | 0 | 0 | 0 | 0 |
   | autre | 368 | 85 | 7 | 0 |

   → Conséquence : 3 699 des 3 949 offres notées ≥ 75 (94 %) pointent vers un agrégateur ;
   l'ATS réel n'est connu qu'après le clic « Postuler ». Greenhouse d'abord (c'est là que
   sont les cartes), puis un adaptateur générique tôt, et une mesure en semaine 1 de ce
   qu'il y a derrière LinkedIn et Indeed (spec § 8.4).
7. **Mesures internes reprises telles quelles.** Un appel `claude -p` isolé : 3,0 s et
   1 220 tokens d'entrée (`docs/LLM-ROUTING.md`, mesure du 26/09). Coût d'un dossier
   « Candidater » retenu par le chantier 2 : ≈ 0,012 $, marqué « non mesuré »
   (`docs/PRICING-DECISIONS.md`, branche `kpub-ai`). Limite du cloud selon le chantier 3 :
   « presque tous les formulaires Greenhouse portent un reCAPTCHA […] un envoi bloqué finit en
   *à toi de finir* » (`docs/APPLY-CLOUD.md`, branche `apply-cloud`).
8. **Outil « browser use » de l'API Claude.** La page des prix (point 1) décrit un
   `browser_toolset_20260801` (≈ 6 600 tokens par requête pour ses définitions, plus les
   arbres d'accessibilité et captures renvoyés). Non retenu : il fait piloter un navigateur
   par le modèle, côté appelant ; le copilote, lui, garde le modèle loin des actions (il ne
   fait que désigner une réponse, spec § 7.2).
9. **Conditions d'utilisation de LinkedIn.** Lu sur https://www.linkedin.com/legal/user-agreement
   (« Effective Date: November 3, 2025 »), section 8.2, parmi les interdits : « Develop,
   support or use software, devices, scripts, robots or any other means or processes (such as
   crawlers, browser plugins and add-ons or any other technology) to scrape or copy the
   Services » et « Use bots or other unauthorized automated methods to access the Services,
   add or download contacts, send or redirect messages… ».
   → Conséquence : l'extension n'a aucune permission sur linkedin.com et n'y injecte rien ; la
   personne clique « Postuler » elle-même, le copilote prend la main sur le formulaire de
   l'employeur (spec § 8.4).
10. **Capture d'écran d'un onglet** (vérifié le 07/10). Lu sur
   https://developer.chrome.com/docs/extensions/reference/api/tabs : « In order to call this
   method, the extension must have either the <all_urls> permission or the activeTab
   permission » ; elle « captures the visible area of the currently active tab in the
   specified window » ; au plus 2 appels par seconde.
   → Conséquence : une permission d'hôte sur le seul domaine de l'ATS ne suffit pas. Sans
   clic de la personne sur l'icône (ce qui donne `activeTab` à cet onglet) et sans demander
   l'accès à tous les sites, pas de capture : la preuve d'un envoi auto est textuelle
   (spec § 9.6 et § 11.1).

---

# Troisième partie — ATS, outils existants, e-mails, bancs académiques (P1 à P4)

## P1. Les ATS

### 1. Greenhouse

1. L'offre publique vit sous deux domaines : l'ancien `boards.greenhouse.io/<board>/jobs/<id>` et le nouveau `job-boards.greenhouse.io/<board>/jobs/<id>?gh_jid=<id>` (React). Vérifié par appel réel à `boards-api.greenhouse.io/v1/boards/greenhouse/jobs?content=true` : les `absolute_url` renvoyés pointent vers `job-boards.greenhouse.io`.
   → *Source : appel direct à l'API officielle (developers.greenhouse.io/job-board.html) + redirection HTTP réelle observée `boards.greenhouse.io/embed/job_app?for=robinhood&token=6669758` → 301 → `job-boards.greenhouse.io/embed/job_app?…` → 200.*
   → *Conséquence : le copilote doit reconnaître les deux domaines comme un seul ATS Greenhouse, y compris après redirection.*

2. L'URL d'embed en iframe existe officiellement : `https://boards.greenhouse.io/embed/job_app?for=<board>&token=<job_id>` pour le formulaire seul, et `<div id="greenhouse_app">` + `<script src="https://boards.greenhouse.io/embed/job_board?for=[TOKEN]">` pour un board complet.
   → *Source : page d'aide officielle « Choose a careers page integration option » (support.greenhouse.io/hc/en-us/articles/200721644) et « Embed a Greenhouse job board on your career site » (support.greenhouse.io/hc/en-us/articles/46365908766875).*
   → *Conséquence : le copilote doit détecter le formulaire même chargé en iframe sur un domaine tiers (site carrière du client), pas seulement sur greenhouse.io.*

3. `GET https://boards-api.greenhouse.io/v1/boards/{board_token}/jobs/{id}?questions=true` est un GET public sans clé. « Authentication is not required for any GET endpoints. »
   → *Source : docs.greenhouse.io/job-board.html (doc officielle).*
   → *Conséquence : le schéma des questions standards EST exposé publiquement, exploitable pour pré-remplir sans deviner de sélecteur.*

4. Schéma exact confirmé par appels réels sur plusieurs boards (robinhood, stripe, asana, pinterest) : `questions[]` {description, label, required, fields[] {name, type, values[]}}, types observés `input_text`, `input_file`, `textarea`, `multi_value_single_select`, `multi_value_multi_select`, `input_hidden`, noms de champ `question_<id>`.
   → *Source : appels directs à l'API officielle.*
   → *Conséquence : le copilote peut construire un mapping générique type→widget avant même d'ouvrir le DOM.*

5. La réponse ajoute aussi `location_questions` (latitude/longitude en `input_hidden` + champ `location` en `input_text`), `compliance` (questions EEOC si activées — la clé s'appelle bien `compliance`, pas `compliance_questions`), et `demographic_questions` {header, description, questions[] {id, label, required, type, answer_options[] {id, label, free_form, decline_to_answer}}}.
   → *Source : même API officielle (docs.greenhouse.io/job-board.html).*
   → *Conséquence : le copilote peut distinguer question « métier » et question de conformité/démographique dès la lecture de l'API, et laisser l'utilisateur répondre lui-même aux questions démographiques (jamais pré-rempli automatiquement).*
6. `data_compliance[]` renvoie `type: "gdpr"`, `requires_consent`, `requires_processing_consent`, `requires_retention_consent`, `retention_period`, `demographic_data_consent_applies` ; des champs plus récents `ai_disclaimer`, `include_ai_disclaimer`, `ai_opt_out_request_url` existent aussi.
   → *Source : même API officielle (docs.greenhouse.io/job-board.html).*
   → *Conséquence : le copilote peut savoir à l'avance si une case consentement RGPD ou un opt-out IA sera présente, et laisser l'utilisateur la cocher lui-même.*

7. Soumettre par la Job Board API (`POST …/boards/{token}/jobs/{id}`) exige une Basic Auth avec la clé API de l'employeur ; Greenhouse recommande même que « any form posts should be proxied by your own servers ». L'API Harvest (lecture/écriture RH) est également à clé.
   → *Source : docs.greenhouse.io/job-board.html.*
   → *Conséquence : confirmé, aucun dépôt par API n'est possible pour un candidat — seul le vrai formulaire DOM, rempli puis soumis par l'utilisateur, est viable.*

8. Le nouveau domaine `job-boards.greenhouse.io` est une application React (confirmé par le comportement SPA observé et par la configuration d'intégration officielle `targetDomain`/`applicationURI`), avec la chaîne `react-select` présente dans le HTML embarqué.
   → *Source : page d'aide embed officielle + observation directe du HTML servi.*
   → *Conséquence : le copilote doit attendre l'hydratation React avant d'injecter des valeurs, pas de simple `fill` sur DOM statique ; traiter les menus comme des react-select (pas des `<select>` natifs).*

9. Greenhouse propose nativement l'« Invisible reCAPTCHA » de Google sur les job boards (tiers Core/Plus/Pro), qui « analyzes activity on a job post, like mouse movements and typing patterns, to determine if a user is a robot », sensibilité réglable par l'admin.
   → *Source : support.greenhouse.io/hc/en-us/articles/115005448066.*
   → *Conséquence : un remplissage assisté où c'est l'utilisateur qui tape/clique réellement ne devrait pas déclencher ce détecteur comportemental — contrairement à un bot qui soumet seul.*

10. Greenhouse a lancé « Real Talent™ » le 3 juin 2025 pour contrer « spam, fraud and cheating in hiring » (détection de soumissions bot, candidatures en masse via outils automatisés) ; un partenariat avec CLEAR pour la vérification d'identité est disponible depuis février 2026, avec des chiffres communiqués : « more than 10.2 million fraud checks, flagging one in four candidates for review and failing one in 33 at verification ».
   → *Source : greenhouse.com/newsroom (communiqué officiel), greenhouse.com/blog/introducing-greenhouse-real-talent, support.greenhouse.io/hc/en-us/articles/41452459037467.*
   → *Conséquence : le positionnement produit doit rester strictement « assistance au remplissage + humain qui relit et clique Submit », jamais une automatisation de masse, sous peine d'être dans la cible exacte de ce dispositif anti-fraude.*

11. Le MSA Greenhouse (« Last Updated: February 1, 2026 », greenhouse.com/master-subscription-agreement) lie l'employeur et contient une clause d'usage raisonnable de l'API, sans clause explicite « scraping/spider/bot » trouvée côté candidat.
   → *Source : texte officiel du MSA.*
   → *Conséquence : aucune interdiction contractuelle candidate explicite trouvée sur l'automatisation assistée — seule la communication publique anti-fraude (point 10) fait foi comme signal de ligne rouge.*

12. Les e-mails automatiques Greenhouse partent de l'un de ces domaines no-reply selon la région : `no-reply@greenhouse.io`, `no-reply@us.greenhouse-mail.io`, `no-reply@eu.greenhouse-mail.io`, `no-reply@anz.greenhouse.io`.
   → *Source : « Greenhouse Recruiting no-reply email addresses » (support.greenhouse.io/hc/en-us/articles/17675865619099).*
   → *Conséquence : le classeur de suivi peut fiabiliser la détection « accusé Greenhouse » sur ces domaines précis, avec variante régionale.*

13. Pour les rappels d'entretien (contexte proche mais distinct de l'accusé de candidature), Greenhouse documente : e-mails envoyés « from Greenhouse Recruiting's no-reply address, or from your organization's own verified no-reply address ».
   → *Source : support.greenhouse.io/hc/en-us/articles/17435302491547.*
   → *Conséquence : un domaine expéditeur personnalisé par client est possible — ne pas se fier uniquement aux domaines génériques `greenhouse-mail.io`.*

14. Une page de confirmation réelle existe au format `job-boards.greenhouse.io/<board>/jobs/<id>/confirmation` (observée sur une vraie URL indexée).
   → *Source : observation directe d'une URL Greenhouse réelle.*
   → *Conséquence : un suffixe `/confirmation` sur ce domaine est un signal fiable de soumission réussie.*


### 2. Lever

15. Les offres vivent sous `https://jobs.lever.co/<company>/<uuid>`, formulaire sur `…/<uuid>/apply`.
   → *Source : observation directe + API Postings officielle (`api.lever.co/v0/postings/{site}`).*
   → *Conséquence : identifiant d'offre = UUID, pas d'ID numérique séquentiel comme Greenhouse.*

16. Le README officiel de l'API Postings dit explicitement : « Does not provide an iframe view for job detail pages or for application forms » — seule la liste d'offres est embarquable via `?mode=iframe`, jamais le formulaire.
   → *Source : github.com/lever/postings-api (dépôt officiel, lu intégralement).*
   → *Conséquence : contrairement à Greenhouse, Lever ne propose aucun embed officiel du formulaire de candidature — si un site carrière client l'embarque quand même en iframe « sauvage », ce n'est pas un mécanisme supporté par Lever.*

17. Le même README dit aussi explicitement : l'API « does not expose custom questions, custom fields, or selectableOptions ». La réponse publique ne contient que `id`, `text`, `categories`, `description`, `lists`, `additional`, `hostedUrl`, `applyUrl`, `workplaceType`, `salaryRange`.
   → *Source : github.com/lever/postings-api.*
   → *Conséquence : contrairement à Greenhouse, Lever NE donne aucun accès public au schéma réel des questions — le copilote doit obligatoirement lire le DOM du vrai formulaire, sans raccourci API possible.*

18. `POST /v0/postings/{site}/{posting-id}?key=APIKEY` (dépôt de candidature) exige une clé API générée par un Super Admin, limité à 2 requêtes/seconde (429 sinon) ; champs supportés limités (name, email requis, phone, org, urls, comments, resume multipart, consent.*) — et toujours aucune question personnalisée. « The candidate will be emailed after they apply… unless the silent field is set to true. »
   → *Source : même dépôt officiel github.com/lever/postings-api.*
   → *Conséquence : même conclusion que Greenhouse (clé réservée à l'employeur), avec en plus le fait que cette API ne couvrirait même pas les questions custom si elle était accessible.*

19. Observation directe du DOM sur deux boards réels (leverdemo, ro) : attributs `data-qa` cohérents mais non documentés officiellement (`btn-submit`, `name-input`, `email-input`, `phone-input`, `org-input`, `input-resume`, `location-input`, `eeo-section`, `multiple-choice`, `checkboxes`…) ; le champ téléphone est un `<input type="text" name="phone">` simple (pas de librairie intl-tel-input détectée) ; les listes EEO utilisent des `<select>` HTML natifs (pas de react-select détecté).
   → *Source : observation directe du DOM, pas une doc officielle.*
   → *Conséquence : contrairement à l'hypothèse de départ, Lever semble plus « low-tech » que Greenhouse côté formulaire — mais `data-qa` n'étant pas documenté par Lever, le copilote doit prévoir un repli (libellé/placeholder) si la convention change sans préavis.*

20. Le captcha observé sur les boards Lever est hCaptcha (`js.hcaptcha.com/1/secure-api.js?host=jobs.lever.co`), pas reCAPTCHA. Une page d'aide Lever (« Configuring your Lever application form », vue par extrait indexé, accès direct 401) indiquerait spécifiquement : « If the applicant is a suspicious user (a bot), they will not be able to use the Current Location dropdown unless they solve the hCaptcha puzzle. »
   → *Source : observation directe du script chargé + extrait indexé d'une page d'aide officielle (non lue en entier, à traiter avec réserve).*
   → *Conséquence : le champ « localisation actuelle » peut être spécifiquement gardé par un captcha interactif chez Lever — à tester en conditions réelles avant d'automatiser son remplissage.*

21. Les CGU Lever (lever.co/terms-of-service/, lues intégralement) ne contiennent aucune clause explicite visant bots/scraping/soumission automatisée de candidature ; seule une clause générale impose l'usage « in compliance with all applicable laws and regulations » et interdit la rétro-ingénierie.
   → *Source : texte officiel.*
   → *Conséquence : pas de position contractuelle publique spécifique sur l'automatisation candidate chez Lever — ne pas l'affirmer comme « autorisé », seulement comme non traité explicitement.*

22. NON VÉRIFIÉ : l'adresse exacte de l'e-mail d'accusé de réception candidat Lever. Le domaine `hire.lever.co` existe (utilisé pour des e-mails système comme le reset de mot de passe), mais aucune page d'aide officielle lue en entier ne confirme que l'accusé de candidature utilise la même adresse. Lever n'a pas de portail candidat central : « all communication will come directly via recruiter emails » selon des pages d'aide citées. → Conséquence : ne pas coder de règle de classement automatique sur `hire.lever.co` sans échantillon réel confirmé.

### 3. Ashby

23. Board hébergé sous `https://jobs.ashbyhq.com/{jobBoardName}`, annonce `…/{jobBoardName}/{uuid}`, formulaire `…/{uuid}/application`.
   → *Source : developers.ashbyhq.com/docs/public-job-posting-api + vérification empirique (l'API renvoie `jobUrl` et `applyUrl` réels se terminant en `/application`, alors que l'exemple de la doc montre `/apply`).*
   → *Conséquence : motif à reconnaître : `jobs.ashbyhq.com/<slug>/<uuid>(/application)?`.*

24. Embed officiel par script, rendu en iframe : `<div id="ashby_embed">` + `<script src="https://jobs.ashbyhq.com/[SLUG]/embed?version=2">`, avec réglages `window.__Ashby.settings.displayMode` (`full-job-board` ou `application-form-only`), attributs `data-jid`, `data-tab="application"`, `data-noChrome="true"`, paramètre `?ashby_jid=<uuid>` sur la page carrière du client. Ashby précise : « custom domains aren't currently supported. We suggest embedding your job board via script or using an iFrame. »
   → *Source : docs.ashbyhq.com/embedding-ashby-job-boards-in-an-external-careers-page, ashbyhq.com/job-board-embed-examples/*.*
   → *Conséquence : sur un site client, le formulaire vit dans une iframe d'origine `jobs.ashbyhq.com` ; le copilote a besoin d'un content script actif dans toutes les frames, et doit lire `ashby_jid` sur la page parente pour identifier l'annonce.*

25. Une troisième voie existe : page carrière 100% sur mesure via l'API complète, mais « the full Ashby API isn't intended to be used directly from a browser » ; et un client peut désactiver totalement le board hébergé (« no longer accessible via jobs.ashbyhq.com or via the unauthenticated job posting API »).
   → *Source : docs.ashbyhq.com/build-an-entirely-custom-careers-page-using-the-ashby-api, docs.ashbyhq.com/can-i-disable-my-ashby-job-board.*
   → *Conséquence : pour certaines entreprises, aucun DOM Ashby standard n'existera — repli sur l'adaptateur générique obligatoire.*

26. `GET https://api.ashbyhq.com/posting-api/job-board/{JOB_BOARD_NAME}` est public sans clé (vérifié : HTTP 200 sans authentification, 62 offres sur le board « ashby »), mais ne renvoie que des métadonnées (titre, lieu, département, description, URLs, compensation) — **aucun schéma de formulaire**.
   → *Source : developers.ashbyhq.com/docs/public-job-posting-api + appel réel.*
   → *Conséquence : bon pour pré-charger la structure d'un board et l'UUID des offres, inutile pour le schéma des questions.*

27. Le schéma documenté du formulaire (`applicationFormDefinition` + `surveyFormDefinitions`, objet `sections[].fields[] {isRequired, field:{id, type, path, humanReadablePath, title, isNullable}}`, types String/Email/File/Date/Number/Boolean/LongText/ValueSelect/MultiValueSelect/Phone/Score/SocialLink, chemins système `_systemfield_name/_systemfield_email/_systemfield_resume`) existe bien dans l'API, mais derrière `jobPosting.info`, qui « Requires the jobsRead permission » en Basic Auth avec la clé de l'employeur.
   → *Source : developers.ashbyhq.com/reference/jobpostinginfo, developers.ashbyhq.com/docs/authentication.*
   → *Conséquence : inaccessible à un candidat, mais ce modèle de données (types de champs, chemins système) est une référence utile pour concevoir le mapping interne du copilote.*

28. Fait notable (non documenté officiellement, observé empiriquement) : le board hébergé public appelle lui-même, sans clé, un endpoint non documenté `POST https://jobs.ashbyhq.com/api/non-user-graphql?op=ApiJobPosting` qui renvoie le schéma complet du formulaire (10 champs réels observés : String/Email/File/Location/Boolean/LongText, plus un questionnaire « Diversity Survey » en ValueSelect/MultiValueSelect). Le type `Location` n'apparaît même pas dans la liste de types documentée officiellement.
   → *Source : observation empirique directe, aucune doc officielle.*
   → *Conséquence : un raccourci technique existe (accélérateur possible pour pré-construire le formulaire) mais ce n'est PAS un contrat documenté — le DOM réel reste la seule source de vérité fiable à long terme, cet endpoint pouvant changer sans préavis.*

29. `POST https://api.ashbyhq.com/applicationForm.submit` (dépôt de candidature) est protégé par Basic Auth avec la clé de l'employeur — inutilisable par un candidat.
   → *Source : developers.ashbyhq.com/reference/applicationformsubmit.*
   → *Conséquence : confirmé, seul le formulaire web est une voie viable.*

30. Les « Application Limits » d'Ashby peuvent bloquer silencieusement une candidature (reconnue par l'e-mail saisi) sans que l'écran de confirmation ne le signale, sauf si l'admin a configuré un message spécifique. L'API interne documente `formMessages.blocked` et précise : « the candidate should not be informed that they were blocked unless… ».
   → *Source : docs.ashbyhq.com/application-limits, developers.ashbyhq.com/docs/creating-a-custom-careers-page.*
   → *Conséquence : l'écran de confirmation Ashby ne prouve pas toujours l'entrée réelle dans le pipeline recruteur — ne jamais afficher « candidature reçue » comme une certitude absolue dans le tracker.*

31. Ashby propose une « Application Spam Protection » avec 4 niveaux (Strict/Permissive recommandé/Less Permissive/No Protection) ; Ashby avertit lui-même que « a strict setting might cause Ashby to reject applications from actual candidates ». Observation directe : la page embarque `recaptchaPublicSiteKey` et `recaptchaUniversalPublicSiteKey`, avec une règle CSS qui masque le badge reCAPTCHA (`.grecaptcha-badge`) — donc un reCAPTCHA à score, sans défi visible (version v3 ou Enterprise : NON VÉRIFIÉ).
   → *Source : docs.ashbyhq.com/job-board-application-spam-protection + observation directe.*
   → *Conséquence : rien à « résoudre » pour l'utilisateur ; un score comportemental trop bas entraîne un rejet silencieux à l'envoi.*

32. Ashby propose aussi une « Candidate Fraud Detection » (tous plans), analysant IP/e-mail/téléphone à la soumission, et recommande aux recruteurs d'ajouter une question de validation pour écarter les « low-effort submissions » ; l'API interne expose `candidate.listClientInfo` et `candidate.listFraudChecks`.
   → *Source : docs.ashbyhq.com/candidate-fraud-detection-overview-and-admin-settings.*
   → *Conséquence : postuler depuis le vrai navigateur et la vraie IP de l'utilisateur est le bon modèle ; des réponses ouvertes génériques/dupliquées sont précisément ce que ce dispositif cible.*

33. L'e-mail de confirmation « will always use the default no-reply email », par défaut `no-reply@ashbyhq.com` sauf si le client configure son propre domaine (fonctionnalité Enterprise).
   → *Source : docs.ashbyhq.com/email-domain-setup, docs.ashbyhq.com/job-postings.*
   → *Conséquence : `no-reply@ashbyhq.com` est un signal fort mais non exhaustif (certains clients Enterprise ont leur propre domaine) ; l'objet exact et le texte/URL de la page de confirmation restent NON VÉRIFIÉ (modèles libres par client).*

34. Les CGU client Ashby (ashbyhq.com/resources/terms, màj 29/09/2025) ne contiennent aucune occurrence de « automated », « scrap » ou « bot » ; seule une clause 4.5 « Data Accuracy and Candidate Authenticity ».
   → *Source : texte officiel.*
   → *Conséquence : ni interdiction ni autorisation écrite trouvée sur le pré-remplissage assisté côté candidat.*


### 4. SmartRecruiters

35. Formes d'URL confirmées : annonce `https://jobs.smartrecruiters.com/{CompanyIdentifier}/{postingId}-{slug}`, `applyUrl` = la même + `?oga=true`, formulaire `https://jobs.smartrecruiters.com/oneclick-ui/company/{Company}/publication/{uuid}?dcr_ci={Company}` (variante `www.smartr.me/oneclick-ui/…`), page carrière `https://careers.smartrecruiters.com/{companyIdentifier}`. Deux identifiants coexistent : `id` numérique dans l'URL d'annonce, `uuid` dans l'URL du formulaire.
   → *Source : champs `postingUrl`/`applyUrl`/`referralUrl` de l'API officielle (developers.smartrecruiters.com/docs/endpoints) + observation directe du HTML.*
   → *Conséquence : le copilote doit extraire et faire correspondre les deux identifiants (id et uuid) pour une même offre.*

36. L'intégration côté client se fait via des « job widgets » JavaScript personnalisables, ou une page carrière entièrement sur mesure via Posting API + Application API, ou une « customSiteUrl ». Aucun embed iframe officiel du formulaire lui-même n'a été trouvé documenté.
   → *Source : developers.smartrecruiters.com/reference/configurationcareersitesget.*
   → *Conséquence : contrairement à Greenhouse/Ashby, pas d'iframe standard documentée — le formulaire SmartRecruiters est probablement rencontré nativement sur le domaine `jobs.smartrecruiters.com`/`smartr.me`, pas embarqué.*

37. La Posting API est publique sans clé pour les annonces publiques (`GET https://api.smartrecruiters.com/v1/companies/{companyIdentifier}/postings`), vérifié par appels réels (Wise 398 offres, BoschGroup 4846, Ubisoft2 331 — HTTP 200 sans auth). La réponse détaillée contient titre, description structurée (`jobAd.sections`), lieu, type d'emploi, mais **aucune question**. Un identifiant inconnu renvoie 200 avec `totalFound: 0` plutôt qu'une 404.
   → *Source : developers.smartrecruiters.com/docs/authentication (« No authentication… Posting API ») + appels réels.*
   → *Conséquence : bon pour les métadonnées d'offre, inutile pour le schéma du formulaire.*

38. Le schéma complet du formulaire existe et est richement documenté, mais protégé : `GET /postings/{uuid}/configuration` exige un header `X-SmartToken` ou OAuth avec le scope `candidate_applications_manage` (vérifié : appel sans clé → HTTP 401 `{"message":"Authentication data missing"}`). Schéma documenté : `questions[]` {id, label, repeatable, aiGenerated, fields[] {type ∈ INPUT_TEXT/SINGLE_SELECT/MULTI_SELECT/RADIO/CHECKBOX/TEXTAREA/INFORMATION, required, complianceType:"DIVERSITY", values[]}}, plus `settings.conditionals[]` (questions conditionnelles), `consentSettings.scopes[]` (SINGLE/SMART_RECRUIT/SMART_CRM/SMART_MESSAGE_SMS/SMART_MESSAGE_WHATSAPP/CUSTOM), `aiSettings.aiDisclosureLabel`.
   → *Source : developers.smartrecruiters.com/docs/application-api, .../docs/partners-get-application-screening-questions-and-privacy-policies.*
   → *Conséquence : pas de schéma public exploitable, mais la doc dit précisément ce que le DOM contiendra (questions conditionnelles, blocs répétables type langues, question diversité en dernier, consentements séparés par canal, mention IA) — utile pour concevoir le parseur DOM.*

39. `POST /postings/:uuid/candidates` (dépôt) est protégé de la même façon ; pièces en Base64, 2 Mo max par fichier, formats PDF/DOC(X)/RTF/JPG/PNG.
   → *Source : developers.smartrecruiters.com/docs/partners-post-an-application.*
   → *Conséquence : inutilisable par un candidat, confirmé.*

40. Observation directe : la page d'annonce utilise des web components avec shadow DOM — le script officiel `c.smartrecruiters.com/sr-jobad/static/…/jobad.all.nodot.min.js` contient `customElements.define`, `attachShadow`, et 119 noms d'éléments `spl-*` (`spl-icon`, `spl-job-location`, `spl-typography-label`…), avec des attributs `data-sr-id`, `data-sr-track*`, `data-i18n`.
   → *Source : observation directe du JS officiel servi.*
   → *Conséquence : confirme l'hypothèse initiale — le copilote doit prévoir la traversée de shadow roots pour SmartRecruiters (au moins sur la page d'annonce ; la présence de shadow DOM dans le formulaire `oneclick-ui` lui-même reste NON VÉRIFIÉ, le formulaire n'ayant pas pu être chargé hors navigateur réel, voir point 42).*

41. Le CV déclenche une analyse qui pré-remplit automatiquement le formulaire : « upload their resume/CV, which triggers resume parsing. This feature automatically populates the application form », avec logique conditionnelle et choix de consentement « Single » ou « Separated ».
   → *Source : learning.sap.com/courses/smartrecruiters-for-sap-successfactors-academy/exploring-the-candidate-experience (doc officielle SAP, SmartRecruiters étant désormais « SmartRecruiters for SAP SuccessFactors »).*
   → *Conséquence : le copilote doit agir après l'analyse automatique du CV par SmartRecruiters, sinon ses valeurs seraient écrasées par le parsing natif.*

42. Le formulaire `oneclick-ui` demandé hors navigateur (requête directe) répond HTTP 403 avec un script `https://ct.captcha-delivery.com/c.js` — signature de **DataDome**, un anti-bot nettement plus agressif qu'un simple reCAPTCHA. La page d'annonce, elle, répond 200 sans défi.
   → *Source : observation empirique directe + docs.datadome.co (doc officielle DataDome sur ses propres domaines). Déclaration officielle de SmartRecruiters sur ce choix : NON VÉRIFIÉ.*
   → *Conséquence : ne jamais charger le formulaire SmartRecruiters depuis un serveur/une requête hors navigateur — l'extension doit impérativement hériter de la session et du fingerprint du vrai navigateur de l'utilisateur, sous peine de blocage immédiat.*

43. Les CGU candidat SmartRecruiters (smartrecruiters.com/legal/terms-of-use/, « Last modified May 14 2019 ») interdisent : « in any manner that could damage, disable, overburden or impair any SmartRecruiters server », « Harvest, collect… data regarding other users », « Use automatic means to access content or data from other users ». Rien sur le remplissage assisté de sa propre candidature.
   → *Source : texte officiel.*
   → *Conséquence : l'interdit documenté vise la donnée d'autrui et la surcharge serveur, pas le remplissage assisté de son propre dossier.*

44. À la soumission : « the candidate receives a confirmation message and an email. The email contains a link… candidate portal, without requiring a profile… a one-time passcode » ; la notification par défaut s'intitule « Thank You for Applying to [m_brand_name] » (modifiable par le client).
   → *Source : learning.sap.com (cours officiel SAP/SmartRecruiters), customers.smartrecruiters.com/kb/articles/5362.*
   → *Conséquence : motif d'objet probable « Thank you for applying to <marque> » + lien d'accès au portail par code à usage unique (pas de compte requis) ; l'adresse ou le domaine exact d'expédition reste NON VÉRIFIÉ.*


### 5. Workday

45. Forme d'URL : `https://{tenant}.wd{N}.myworkdayjobs.com/{locale?}/{siteId}/job/{lieu}/{titre}_{reqId}` (ex. `nvidia.wd5.myworkdayjobs.com/en-US/NVIDIAExternalCareerSite/job/China-Shanghai/Custom-SOC-Intern---2027_JR2024692`). Le script candidat (`cx-jobs.min.js`) définit des routes `job/:location?/:id/apply/:applyMethod?` avec `applyManually`, `autofillWithResume`, `useMyLastApplication`, `applyWithSeek`, plus `/apply/LinkedIn`, `introduceYourself`, `sso`.
   → *Source : observation directe + doc officielle « Enable Alternate External Career Site URL » (doc.workday.com/admin-guide/.../san1394588983205.html).*
   → *Conséquence : extraire tenant, « shard » (`wdN`) et site depuis l'URL ; prévoir que des URL alternatives personnalisées existent par tenant.*

46. Un « Embed Mode » officiel existe pour afficher le site carrière Workday dans une autre page, mais avec des limites documentées : les cookies tiers bloqués (tous navigateurs iPhone/iPad, Safari bureau) peuvent empêcher la connexion et la candidature ; pas de candidature via LinkedIn en mode embarqué ; pas de connexion Google/Apple en mode embarqué.
   → *Source : doc.workday.com/admin-guide/.../san1394588983205.html, .../lng1653000955284.html.*
   → *Conséquence : le copilote doit gérer le cas iframe `myworkdayjobs.com`, en sachant que certains chemins de connexion seront simplement indisponibles dans ce mode.*

47. Aucune API candidat publique documentée chez Workday. Les Workday Web Services « Recruiting » (v45.0/2025R2, répertoire v47.0/2026R2 — `Put_Candidate`, `Get_Job_Postings`, `Get_Candidates`…) sont décrits « for integration with Talent Management and Applicant Tracking systems », donc des services d'intégration côté tenant, pas candidat ; `Put_Candidate` porte « Contextual Security: Yes ».
   → *Source : community.workday.com/sites/default/files/file-hosting/productionapi/Recruiting/v45.0/Recruiting.html (doc officielle).*
   → *Conséquence : confirmé, aucune voie API candidat, ni en lecture du schéma ni en dépôt — le DOM réel après connexion est la seule source.*

48. Le site carrière appelle lui-même, sans authentification candidat, des endpoints JSON non documentés officiellement par Workday : `POST …/wday/cxs/{tenant}/{siteId}/jobs` (recherche d'offres) et `GET …/wday/cxs/{tenant}/{siteId}{externalPath}` (détail d'offre, incluant un `questionnaireId` opaque mais jamais le schéma du formulaire lui-même).
   → *Source : observation empirique directe (aucune doc officielle Workday ne documente cet endpoint ; seule une source tierce en parle).*
   → *Conséquence : utilisable pour des métadonnées d'offre, mais fragile (non contractuel) ; le schéma du formulaire reste accessible uniquement après connexion, via le DOM.*

49. Workday pré-remplit lui-même activement : « Quick Apply… populates fields on the job application from their resume or CV automatically », bouton « Autofill with Resume » conditionné à `includeResumeParsing`, option « Use My Last Application » qui recharge les infos de la candidature la plus récente (même tenant), brouillons sauvegardés automatiquement (« My Draft Applications »), et un format de date qui dépend de la langue du site (JJ/MM/AAAA vs MM/JJ/AAAA).
   → *Source : doc.workday.com/admin-guide/.../san1431625385171.html, .../ijz1499291475964.html, vidéo officielle Workday « How Candidates Apply for Jobs ».*
   → *Conséquence : le copilote doit comparer avant d'écraser un champ déjà pré-rempli par Workday, agir après l'analyse du CV, et lire le format de date attendu avant d'écrire une date.*

50. Parcours officiel documenté (vidéo Workday) : Apply → Apply Manually (ou CV analysé / Apply with LinkedIn / compte Candidate Home) → My Information → My Experience (éducation, langues, CV, expérience) → Application Questions (1-2 pages, avec questionnaires potentiellement ramifiés) → Voluntary Disclosures → **Self Identify** (handicap, US uniquement, affiché « after Personal Information Collection and before the candidate submits ») → Review → Submit → retour à Candidate Home.
   → *Source : vidéo officielle + doc.workday.com/admin-guide/.../qae1605872030805.html (infos personnelles US vs non-US, variables par pays : nationalité, date de naissance, handicap, religion, orientation selon le pays).*
   → *Conséquence : le copilote doit implémenter un adaptateur par étape détectée, pas une séquence fixe — l'étape Self Identify n'existe par exemple que pour les postes basés aux États-Unis.*

51. Ce qui varie officiellement d'un tenant à l'autre : exigence de compte (« Require Candidate Home Account » recommandé par Workday vs simple vérification e-mail), connexion sociale Google/Apple optionnelle, sections de « My Experience » activées/masquées/obligatoires et libellés renommés, questionnaires avec logique conditionnelle à n'importe quelle étape, conditions légales par pays, et deux générations du parcours qui coexistent (« External Career Site Apply Flow Improvements »).
   → *Source : doc.workday.com/admin-guide/.../gtv1538650489786.html, .../lde1511812666156.html, .../concept--social-sign-in-for-candidate-accounts.html, questionnaire-video-examples.*
   → *Conséquence : aucune hypothèse de structure fixe n'est valable d'un tenant Workday à l'autre — le copilote doit détecter dynamiquement, jamais supposer.*

52. L'attribut `data-automation-id`, largement cité dans la communauté comme « le » sélecteur stable Workday, N'EST PAS documenté par Workday lui-même comme un contrat public (recherche dans l'organisation GitHub Workday : seulement un fichier de test de canvas-kit) ; il est néanmoins bien présent dans le code livré (55 occurrences observées dans `cx-jobs.min.js`, plus 133 `data-uxi-*`), rendu en React (pas de shadow DOM détecté, coquille initiale `<div id="root">`).
   → *Source : observation empirique directe du code servi + absence de documentation officielle trouvée.*
   → *Conséquence : utile en pratique mais non garanti contractuellement par Workday — prévoir un repli par libellé si l'attribut change sans préavis ; les identifiants précis des champs du vrai formulaire de candidature (après connexion) restent NON VÉRIFIÉS dans cette recherche.*

53. Aucune mention officielle Workday d'un captcha tiers. Observation empirique directe : le script candidat ne référence ni reCAPTCHA, ni hCaptcha, ni Turnstile ; il contient en revanche sa propre protection anti-bot maison sur les formulaires de connexion/création de compte — un champ piège (`addSpamBotProtection`/`honeyPot`) et une fonction `isUserHuman()` qui conditionne l'envoi.
   → *Source : observation directe du code.*
   → *Conséquence : règle de sécurité générale à en tirer — un adaptateur qui remplirait « tous les champs d'un formulaire », y compris les champs invisibles, ferait passer l'utilisateur pour un robot chez Workday ; ne jamais toucher à un champ non visible/non interactif, laisser l'utilisateur cliquer lui-même sur Submit.*

54. Aucune CGU candidat Workday globale trouvée — elles sont configurées par employeur et par pays ; variable, NON VÉRIFIÉ de façon générale.
55. Page de confirmation : « Apply Confirmation Message » configurable par site carrière, affiché dans un « Apply Confirmation pop-up », puis retour vers « Candidate Home »/« My Applications ». Texte ou URL fixe : NON VÉRIFIÉ (configurable par tenant). → Source : doc.workday.com/admin-guide/.../gtv1538650489786.html, .../ddo1548786792678.html.
56. Les e-mails Workday sont envoyés via Amazon SES depuis les domaines `myworkday.com` et `otp.workday.com` (avec sous-domaines de rebond régionaux, ex. `eu-west-1.bounce.myworkday.com`), ainsi que `myworkdaygov.com` et `myworkday.eu` ; un tenant peut configurer son propre SMTP et alors « Workday displays the From Address you specify ».
   → *Source : doc.workday.com/admin-guide/.../concept--amazon-ses-email-delivery.html, .../wil1451433814625.html.*
   → *Conséquence : une règle de classement sur ces domaines génériques est un bon signal mais non exhaustif (tenant avec SMTP personnalisé) ; la partie locale exacte de l'adresse et l'objet restent NON VÉRIFIÉS (libres par tenant).*


### 6. Second cercle d'ATS (Workable, Teamtailor, Recruitee, Personio, iCIMS, SuccessFactors, Taleo/Oracle, Jobvite, BambooHR)

57. **Workable** — URL annonce `apply.workable.com/j/{shortcode}` ; `GET https://www.workable.com/api/accounts/{slug}?details=true` est public sans clé mais ne renvoie que titre/lieu/description/URL de candidature, jamais les questions ; l'API complète (`developer.workable.com`) exige un token Super Admin.
   → *Source : help.workable.com/hc/en-us/articles/115012771647, workable.readme.io/reference/jobs.*
   → *Conséquence : aucun schéma de formulaire public, DOM obligatoire.*

58. **Teamtailor** — annonces sous `*.teamtailor.com` ; l'API (docs.teamtailor.com) exige un `X-Api-Key` généré côté client même pour le niveau « Public ».
   → *Source : support.teamtailor.com/en/articles/5963369-use-our-teamtailor-api.*
   → *Conséquence : aucune liste d'offres ni schéma accessible sans clé employeur, malgré une image de marque « API ouverte ».*

59. **Recruitee** — `GET https://{company}.recruitee.com/api/offers` public sans clé pour la liste d'offres (vérifié HTTP 200) ; l'API complète candidature/questions est gated par token côté compte client.
   → *Source : support.recruitee.com/en/articles/1066282-api-documentation, docs.recruitee.com.*
   → *Conséquence : liste d'offres publique exploitable, schéma de questions non exposé.*

60. **Personio** — flux XML public sans authentification `GET https://{company}.jobs.personio.de/xml?language=en` (liste d'offres uniquement) ; la Recruiting API (lecture + dépôt de candidature) est sous clé OAuth côté compte employeur.
   → *Source : developer.personio.de/docs/getting-started-with-the-personio-api, support.personio.de/hc/en-us/articles/209328509.*
   → *Conséquence : même limite — flux public utile pour les métadonnées, rien pour le schéma de formulaire.*

61. **iCIMS** — aucune API candidat self-service publique ; le Developer Community est gated derrière un Partner Program (candidature + parrainage client + credentials par client, pas de clé auto-générée, pas de sandbox public).
   → *Source : developer-community.icims.com (accès connexion requis), community.icims.com/s/article/Where-Can-I-Find-Developer-Resources-and-API-Information.*
   → *Conséquence : zéro voie API, parsing DOM uniquement, avec des pages carrière réputées très variables d'un client iCIMS à l'autre (observation, pas une doc officielle sur ce point précis).*

62. **SAP SuccessFactors** — l'OData API v2 (entités Candidate/JobRequisition) exige une authentification SAP côté intégrateur, aucun accès anonyme documenté ; SAP utilise par ailleurs le reCAPTCHA Google sur son site carrière externe selon une note de support officielle.
   → *Source : help.sap.com/docs/successfactors-recruiting/.../odata-operation-for-candidate-profile, userapps.support.sap.com/sap/support/knowledge/en/2082087.*
   → *Conséquence : comme Workday, parsing DOM pur ; prévoir reCAPTCHA sur le formulaire externe.*

63. **Taleo / Oracle Recruiting Cloud** — aucune doc développeur publique d'API candidat trouvée ; la doc Oracle disponible couvre la configuration admin des « career sections », pas une API candidat ouverte ; l'API REST documentée (docs.oracle.com, api-recruiting-job-requisitions) nécessite une authentification.
   → *Source : docs.oracle.com/en/cloud/saas/human-resources/farws/api-recruiting-job-requisitions.html, docs.oracle.com/cloud/18a/taleo/OTRCG/_jobboard_admin.htm.*
   → *Conséquence : traiter comme Workday (DOM pur), avec un markup potentiellement daté (legacy Taleo encore répandu).*

64. **Jobvite** — aucune API publique cross-employeur trouvée ; un flux XML existe par client, désactivé par défaut et à activer côté admin client ; sites carrière publics sous `jobs.jobvite.com/<company>`.
   → *Source : careers.jobvite.com/careersite/integration.html.*
   → *Conséquence : DOM pur, et même le flux XML (une fois activé) ne couvrirait pas le schéma de questions.*

65. **BambooHR** — seul ATS du second cercle dont la doc confirme explicitement un schéma de questions dans l'API : `GET .../applicant_tracking/applications/{id}` renvoie le détail d'une candidature avec questions/réponses — mais c'est une API authentifiée côté RH (OAuth/token admin), pas un accès candidat, et pas d'API publique de liste d'offres.
   → *Source : documentation.bamboohr.com/reference/applicant-tracking, .../reference/get-application-details, .../docs/getting-started.*
   → *Conséquence : confirme que même quand le schéma existe dans la doc, il reste structurellement inaccessible à un candidat — DOM obligatoire partout dans ce second cercle.*


### 7. Part de marché des ATS (2025-2026)

66. Aucune source chiffrée et méthodologiquement transparente sur la part de marché des ATS par éditeur n'a été trouvée en accès libre (pas de Fosway 9-Grid ni Gartner Peer Insights agrégé accessibles publiquement). Les seules sources trouvées sont contradictoires : Greenhouse à 49,0% des « top-rated employers » selon resumegeni.com/research/ats-market-share-2026 (échantillon 3222 entreprises, méthodo non détaillée) contre Greenhouse à 5,2% et Ashby 1er à 15,6% selon pin.com/blog/ats-market-share-report/ (600+ équipes, méthodo non auditée) ; les tailles de marché total 2025-2026 varient d'un facteur 6 selon la source (Fortune Business Insights 17,22 Md$, Mordor Intelligence 2,65 Md$, Insight Partners 3,52 Md$, Research and Markets 2,96 Md$).
   → *Source : sites cités (aucun n'est une source primaire fiable avec méthodologie publiée et auditable).*
   → *Conséquence : NON VÉRIFIÉ, ne citer aucun pourcentage de part de marché dans la spec produit.*

67. La seule mesure à méthodologie transparente et vérifiable trouvée est centrée sur le Fortune 500 (grandes entreprises US), pas représentative du marché global startups/scale-ups que vise Kairo : Workday &gt;40%, SAP SuccessFactors ≈12%, 97,4% des entreprises du Fortune 500 ont un ATS détectable.
   → *Source : jobscan.co/blog/fortune-500-use-applicant-tracking-systems/ (étude Jobscan, méthodologie décrite : scan direct des pages carrière).*
   → *Conséquence : chiffre citable uniquement pour le segment « grand compte US », à ne jamais généraliser au segment tech/startup européen que vise un étudiant EPFL.*


---

## P2. Outils existants

### Simplify Copilot (simplify.jobs)

68. Extension qui remplit dans le navigateur de l'utilisateur ; l'utilisateur relit et soumet lui-même : « Before submitting an application, review the information Copilot has added and make any desired edits. »
   → *Source : help.simplify.jobs/articles/1749022-installing-and-setting-up-copilot.*
   → *Conséquence : modèle quasi identique à celui visé pour notre copilote — humain dans la boucle déjà la norme chez le leader du secteur.*

69. ATS nommés officiellement : Workday, Lever, Greenhouse, Ashby, iCIMS, Taleo, plus « la plupart des sites majeurs » (+100 job boards selon leur blog).
   → *Source : help.simplify.jobs (même article).*
   → *Conséquence : couvrir ces 6 ATS nommés est le minimum pour être compétitif.*

70. Fiche Chrome Web Store officielle (id `pbanhockgagggenencehbnadejlgchfc`) : ~600 000 utilisateurs, 4,9/5 sur ~3 800 avis, v3.1.8, dernière mise à jour 01/10/2026 ; catégories de données déclarées : « Personally identifiable information », « Location », « Website content » ; déclare ne pas vendre les données à des tiers hors cas d'usage approuvés.
   → *Source : fiche officielle chromewebstore.google.com/detail/simplify-copilot-autofill/pbanhockgagggenencehbnadejlgchfc.*
   → *Conséquence : barre de référence de traction à battre ou à justifier de ne pas viser (public plus niche EPFL/quant).*

71. Politique de confidentialité officielle (simplify.jobs/privacy, màj 19/08/2026) : collecte identité/contact, CV, historique études/emploi, compétences, et données démographiques volontaires (genre, ethnicité, statut vétéran, handicap, LGBTQ+) ; partage avec employeurs lors de candidature + prestataires sous contrat ; hébergement aux États-Unis.
   → *Source : simplify.jobs/privacy.*
   → *Conséquence : notre politique doit être au moins aussi précise sur le sort des données démographiques volontaires, avec un soin particulier RGPD (candidat basé en Suisse/UE face à un hébergement US).*

72. Avis utilisateurs (NON vérifié à la source primaire) : un article tiers évoque un incident de février 2026 où des conversations de support privées auraient fuité publiquement, et Trustpilot afficherait 3,0/5 sur 9 avis (67% à 1 étoile) — contraste frappant avec le 4,9/5 Chrome Web Store. → Source (avis utilisateurs) : agrégation de recherche web, pas d'URL unique fiable confirmée. → Conséquence : ne jamais se fier à la seule note Chrome Web Store (souvent gonflée) pour juger la fiabilité réelle d'un concurrent.
73. NON VÉRIFIÉ (conflit interne entre deux lectures de la même fiche à des moments différents) : la liste exacte des permissions manifest Chrome Web Store. Une lecture rapporte qu'aucune liste de permissions techniques n'est visible dans le rendu consulté ; une autre lecture (via agrégateur tiers) cite `activeTab, alarms, cookies, contextMenus, offscreen, storage, tabs, unlimitedStorage, webNavigation, webRequest` + accès hôte `*://*/*`. → Conséquence : à reconfirmer manuellement avant toute comparaison chiffrée de permissions dans la spec finale — ne pas citer cette liste comme certaine.

### LazyApply (lazyapply.com)

74. Se présente comme un « Job application bot » avec **soumission automatique** : « automatically fills job applications... and apply to all of the jobs that are suitable for you... in one click », sur LinkedIn, Indeed, Greenhouse, Dice, ZipRecruiter.
   → *Source : lazyapply.com (site officiel).*
   → *Conséquence : modèle opposé au nôtre — à citer comme contre-exemple explicite de ce que notre produit refuse de faire.*

75. Prix officiels : Basic 99$/an (15 candidatures/jour), Premium 149$ (150/jour), Ultimate 999$ (1500/jour).
   → *Source : lazyapply.com.*
   → *Conséquence : prix élevés pour un volume brut — le marché paie pour le volume mais (voir ci-dessous) sanctionne la qualité perçue.*

76. La politique de confidentialité officielle (lazyapply.com/privacy) autorise explicitement le partage avec « advertisers » et partenaires marketing, conserve les données jusqu'à 6 ans, tout en affirmant ne pas « vendre » les données.
   → *Source : texte officiel.*
   → *Conséquence : contre-exemple direct à éviter — notre politique doit exclure tout partage marketing par défaut.*

77. Avis utilisateurs : Trustpilot 2,1/5 sur 110 avis (« Poor »), 58% à 1 étoile ; plaintes récurrentes sur un service client absent et un outil qui cesserait de fonctionner après paiement. → Source (avis utilisateurs) : Trustpilot (via recherche, non lu ligne à ligne). → Conséquence : un SAV réactif et une fiabilité technique continue sont des attentes minimales visiblement non tenues par ce concurrent.
78. Une mention tierce (NON confirmée par une source officielle LinkedIn) situerait LazyApply parmi les outils identifiés comme en infraction avec les CGU anti-bot de LinkedIn. → Source (tierce, non officielle) : agrégation de recherche. → Conséquence : risque réel de bannissement de compte pour l'auto-apply complet — argument fort en faveur du modèle « humain clique Submit ».

### JobRight — Autofill vs Agent (jobright.ai)

79. Jobright distingue clairement deux produits : « Autofill » (extension Chrome, remplissage assisté dans le navigateur) et « Jobright Agent » (automatisation complète incluant soumission), ce dernier en **bêta limitée** début 2026 selon plusieurs sources tierces convergentes.
   → *Source : jobright.ai/blog (contenu officiel repris, confirmé par recoupement).*
   → *Conséquence : même le concurrent le plus avancé garde l'auto-apply complet en bêta fermée — valide la prudence de notre approche à grande échelle.*

80. Fiche Chrome Web Store « Jobright Autofill » (id `odcnpipkhjegpefkfplmedhmkmmhmoko`) : ~200-300k utilisateurs selon la lecture, 4,9/5 (~368 avis), badge « Featured », dernière version 1.23.0 (10/09/2026).
   → *Source : fiche officielle (consultée via deux lectures, chiffre d'utilisateurs légèrement incohérent entre elles — 200k vs 300k, à reconfirmer).*
   → *Conséquence : deuxième acteur mesuré après Simplify en traction.*

81. Couverture ATS revendiquée « 90% des ATS majeurs (Workday, Greenhouse, Lever, iCIMS, Ashby, Workable...) » côté blog officiel ; la page produit officielle reste vague (« thousands of ATS platforms ») sans liste exhaustive.
   → *Source : jobright.ai/job-autofill, jobright.ai/blog.*
   → *Conséquence : aucun concurrent majeur ne publie de liste ATS exhaustive et vérifiable — publier la nôtre serait un différenciateur de transparence.*

82. Politique de confidentialité officielle (jobright.ai/legal/privacy) : partage explicite avec des fournisseurs IA nommés **OpenAI et Anthropic** ; accès Gmail strictement scopé et documenté : « locate verification-code emails sent by employers' applicant tracking systems. We do not read, store, or analyze any other email content », tokens supprimés à la déconnexion.
   → *Source : texte officiel.*
   → *Conséquence : modèle exact à copier si notre copilote lit un jour la boîte mail — scope minimal, documenté explicitement, pas un accès large type `gmail.readonly` ; être transparent sur les sous-traitants IA (y compris Anthropic si Claude est utilisé) est une pratique désormais attendue.*

83. Prix officiels : gratuit (2 crédits/jour), Weekly 14,99$, Monthly 29,99$ (-25%), Quarterly 69,99$ (-42%).
   → *Source : jobright.ai (pricing).*
   → *Conséquence : repère de prix freemium.*

84. Avis utilisateurs : plaintes sur le renouvellement automatique difficile à annuler, des bullet points de CV générés par IA avec des compétences « hallucinées », des annonces expirées encore affichées actives, et l'Agent full auto-apply vendu en pricing mais verrouillé en liste d'attente. → Source (avis utilisateurs) : agrégation de recherche. → Conséquence : (1) toute donnée générée par IA doit être vérifiable/citée, jamais inventée ; (2) ne jamais promettre une fonctionnalité en bêta/waitlist comme disponible.

### Teal (tealhq.com)

85. « Teal Autofill » : « AI analyzes job descriptions and your career history to create tailored responses for application questions in seconds », import depuis le profil Teal.
   → *Source : tealhq.com/tools/autofill-job-applications (page officielle, accès direct bloqué 403, information reprise des résultats de recherche indexant cette même page).*
   → *Conséquence : rédaction IA des réponses ouvertes = fonctionnalité désormais standard, pas un luxe différenciant.*

86. Fiche Chrome Web Store officielle : 4,9/5 sur ~3 100 avis, ~200 000 utilisateurs, éditeur « Teal Labs, Inc » (contact support membersupport@tealhq.com).
   → *Source : fiche officielle (via résultats de recherche).*
   → *Conséquence : acteur de taille comparable à JobRight.*

87. NON VÉRIFIÉ : liste exacte des ATS couverts (revendication « 40+ job boards » sans liste nommée), permissions Chrome Web Store exactes, grille de prix précise — fetch direct de la page officielle bloqué (403) dans cette recherche. → Conséquence : à re-vérifier manuellement avant toute comparaison chiffrée.

### Huntr (huntr.co)

88. « Job Application Autofill » : extension Chrome gratuite, remplissage sur LinkedIn/Indeed ou « directement sur le site d'un employeur » (aucune liste ATS nommée) ; le site reconnaît lui-même les limites : « in rare cases... you can add your personal touch ».
   → *Source : huntr.co/product/job-application-autofill.*
   → *Conséquence : admettre publiquement les limites de l'autofill est plus crédible que de promettre 100% — à reprendre dans notre copy produit.*

89. Fiche Chrome Web Store officielle : 4,8/5, &gt;90 000 utilisateurs. Prix officiel : 100 premières candidatures gratuites puis abonnement Huntr Pro (30-40$/mois selon la page consultée).
   → *Source : fiche officielle + huntr.co/product/job-application-autofill.*
   → *Conséquence : traction significative avec une approche « tracker-first » plutôt que « autofill-first ».*

90. NON VÉRIFIÉ : permissions exactes (host permissions larges, `debugger`), bibliothèque de réponses sauvegardées détaillée, score de confiance par champ, scope Gmail.

### Careerflow (careerflow.ai)

91. « Job Autofill » : détection automatique des champs sur Greenhouse, Workday, Lever « et d'autres plateformes majeures » ; précision proportionnelle à la complétude du profil Careerflow.
   → *Source : careerflow.ai/autofill (via résultats de recherche).*
   → *Conséquence : couverture ATS comparable aux autres concurrents (Greenhouse/Workday/Lever = socle minimum partagé par tous).*

92. Fiche Chrome Web Store : chiffres incohérents entre deux lectures de la même fiche officielle (4,4/5 sur 288 avis et 200 000 utilisateurs selon une lecture ; 4,9/5 sur 4 879 avis selon une autre) — NON VÉRIFIÉ, fetch direct non confirmé dans cette recherche. Plan gratuit limité à « 10 jobs tracked with Job Autofill » ; Premium Weekly 8,99$, Monthly 23,99$, Quarterly 54,99$, Annual 172,99$ ; Premium Plus Weekly 19,99$, Monthly 44,99$.
   → *Source : careerflow.ai/premium.*
   → *Conséquence : modèle de monétisation par quota de candidatures à étudier pour notre propre produit.*


### Jobscan (jobscan.co)

93. Jobscan est fondamentalement un outil d'optimisation de CV par mots-clés (« match rate » face à une offre), auquel une extension Chrome a ajouté un « 1-click autofill », la visibilité du match rate sur les cartes d'offres, et le suivi d'entretiens ; &gt;500 000 utilisateurs selon la fiche officielle citée.
   → *Source : fiche Chrome Web Store officielle (via résultats de recherche).*
   → *Conséquence : stratégie « feature add-on » sur un produit d'analyse déjà installé, différente du pur jeu « autofill-first » de Simplify/JobRight — à distinguer d'une extension homonyme non liée, « Job Scanner ».*

94. NON VÉRIFIÉ : permissions Chrome Web Store exactes, liste ATS précise couverte par la fonction autofill elle-même (distincte de celle du scanner de CV, qui cite iCIMS/Lever/Greenhouse/Taleo pour son propre usage), prix des plans, politique de confidentialité détaillée.

### Sonara (sonara.ai)

95. Modèle le plus proche d'un robot d'auto-apply à déclenchement manuel par offre : l'utilisateur clique « Auto-Fill » pour une offre donnée, puis « Sonara's AI automatically populates the online application form... fills in all fields (including pre-screening questions)... then submits the application on your behalf » — une fois le bouton cliqué, **c'est Sonara qui soumet**, pas l'utilisateur sur l'écran final de l'ATS.
   → *Source : contenu repris de pages tierces citant de façon cohérente le fonctionnement officiel (sonara.ai lui-même inaccessible par timeout dans cette recherche — à considérer comme fortement probable mais pas une source primaire strictement confirmée).*
   → *Conséquence : contre-modèle exact à notre « jamais d'envoi automatique » — à citer explicitement comme ce qu'on refuse de faire.*

96. Une clause de facturation comportementale serait documentée dans les CGU (sonara.ai/terms-conditions, citation reprise, fetch direct non confirmé) : renouvellement déclenché si l'utilisateur n'annule pas avant sa 11e candidature soumise. → Conséquence (si confirmé) : pratique de facturation à éviter absolument — tout mécanisme lié au volume de candidatures doit être transparent et non punitif.
97. Avis utilisateurs (tiers) : une source qualifie Sonara de « A Shutdown, a Relaunch, and Weak User Reviews ». → Source (avis utilisateurs/presse tierce) : titre d'article (remotejobassistant.com). → Conséquence : l'auto-apply complet semble associé historiquement à une instabilité business (arrêt puis relance) — signal de risque produit/réputation pour ce segment.

### Massive (usemassive.com)

98. Robot côté serveur, sans validation avant envoi : « We Apply for You », jusqu'à « 200 great jobs every month », et revendique explicitement : « they can't detect that your application came through Massive ».
   → *Source : usemassive.com (site officiel).*
   → *Conséquence : promesse publique et assumée d'indétectabilité — positionnement diamétralement opposé au nôtre, et probablement un risque juridique/réputation pour ce concurrent (incite de facto à contourner les politiques anti-fraude des ATS, cf. Greenhouse Real Talent point 10).*

99. La politique de confidentialité officielle (usemassive.com/privacy) autorise le partage avec des partenaires publicitaires ET l'utilisation des données pour « train and improve our AI ».
   → *Source : texte officiel.*
   → *Conséquence : contre-exemple direct à éviter — toute utilisation de CV pour entraîner un modèle doit être opt-in explicite, jamais une clause noyée.*


### JobCopilot (jobcopilot.com)

100. Modèle hybride : compte web centralisé (CV, profil, réponses) + extension d'autofill. Humain dans la boucle confirmé textuellement : « On external sites, you stay in control. The extension auto‑fills the fields, and you review and submit the application yourself. »
   → *Source : jobcopilot.com/chrome-extension/ (officiel).*
   → *Conséquence : deuxième précédent produit (après Simplify) qui revendique explicitement « jamais d'envoi automatique » — aligné avec notre exigence.*

101. Revendique « used by over 100,000 job seekers to send millions of applications » (chiffre plateforme globale) ; la fiche Chrome Web Store précise de cette extension (id `bnnacanndojemikeabbdejlamlecikcn`) afficherait ~10 000 utilisateurs et 4,4/5 sur 26 avis selon un agrégateur tiers (accès direct à la fiche CWS bloqué par redirection consent, NON VÉRIFIÉ directement).
   → *Source : jobcopilot.com + agrégateur tiers (chrome-stats.com cité).*
   → *Conséquence : écart net entre le chiffre marketing global et la fiche Chrome Web Store précise — ne jamais prendre un chiffre « plateforme » comme équivalent d'un chiffre « extension ».*

102. La politique de confidentialité officielle (jobcopilot.com/privacy-policy) autorise le partage avec « third-party service providers, partners, or affiliates » non nommés explicitement, pour « processing job applications » entre autres ; données démographiques sensibles traitées « uniquement sur consentement explicite ».
   → *Source : texte officiel.*
   → *Conséquence : nommer précisément chaque destinataire de données (pas de formule générique « partners or affiliates ») est un point de vigilance RGPD à ne pas reproduire.*


### Wonsulting AutoApply (wonsulting.com/autoapply)

103. Produit de la suite WonsultingAI, revendique « you approve the final product » avant envoi, abonnement ≈19,99$/mois.
   → *Source : wonsulting.com/autoapply (officiel).*
   → *Conséquence : positionnement humain-dans-la-boucle comparable à JobCopilot/Swooped, à confirmer plus précisément (le modèle technique exact — extension navigateur vs service centralisé — et la liste des ATS couverts restent NON VÉRIFIÉS, les pages officielles trouvées étant surtout des pages marketing/checkout).*


### Swooped (swooped.co)

104. Extension Chrome officielle « Swooped — Job Search Tracker, Resume Optimization, and AI Cover Letters » (id `nafkdopjabijmpmfnogbnccgipnocljm`). Humain dans la boucle confirmé : « lets you review before submission ».
   → *Source : help.swooped.co, swooped.co/job-application-autofill-extension, fiche Chrome Web Store officielle.*
   → *Conséquence : troisième précédent produit confirmant explicitement « jamais d'envoi automatique ».*

105. ATS/sites couverts officiellement : « LinkedIn, Indeed, Workday, Greenhouse, Lever, Workable and 50+ other boards », avec une distinction officielle entre sites « entièrement intégrés » (autofill auto-activé) et sites génériques (copier-coller manuel de la description requis).
   → *Source : swooped.co/job-application-autofill-extension, help.swooped.co/en/articles/9247065.*
   → *Conséquence : la distinction officielle « intégration profonde vs générique » est le bon modèle d'architecture à reproduire (adaptateurs par ATS + repli générique assumé, pas caché).*

106. Revendique « trusted by more than 630,000 job seekers » (chiffre marketing officiel, non audité) ; des sources tierces nuancent que la fiche Chrome Web Store elle-même ne reposerait que sur ~4 avis pour ~10 000 installs, contre un Trustpilot à 3,6-3,8/5.
   → *Source : swooped.co (officiel) + commentaire tiers (étiqueté avis/analyse tierce).*
   → *Conséquence : un chiffre marketing officiel n'est pas un chiffre Chrome Web Store — ne jamais les confondre dans un comparatif.*

107. Avis utilisateurs (Trustpilot) : plaintes sur des annonces republiées obsolètes dans leur propre job board, et sur l'IA qui ajouterait parfois des compétences que l'utilisateur ne possède pas réellement. → Source (avis utilisateurs) : Trustpilot (via synthèse, non lu ligne à ligne). → Conséquence : ne jamais inventer une compétence/expérience absente du CV source — n'afficher que ce qui est extrait, avec indication de la source du champ (déjà une règle Kairo à répliquer ici).

### AIHawk / Auto_Jobs_Applier_AI_Agent (GitHub)

108. Le dépôt historique `feder-cr/Jobs_Applier_AI_Agent_AIHawk` a complètement pivoté : vérifié via `gh api`, il résout désormais vers `feder-cr/invisible_playwright_mcp` (31 777 étoiles, licence MIT, poussé le 06/10/2026), décrit comme « Anti detect browser and web browsing agent: an open-source MCP server for undetected browsing, AI web scraping and computer use agents. No captchas. » — ce n'est plus un outil d'auto-candidature.
   → *Source : appel direct `gh api` sur le dépôt officiel GitHub.*
   → *Conséquence majeure : le projet open source le plus connu d'auto-candidature IA (31k+ étoiles) a abandonné ce créneau pour devenir un outil générique de navigation furtive anti-détection.*

109. Une citation attribuée au créateur dans l'issue GitHub #1084 (non revérifiée mot à mot par une lecture directe complète) affirmerait : « LinkedIn requested the removal of all links to the platform and banned all contributors to the project. » D'autres issues (#16, #81, #160) évoquent des restrictions de compte subies par des utilisateurs.
   → *Source : issues GitHub citées, lecture partielle (à traiter avec réserve, NON entièrement vérifié).*
   → *Conséquence : argument fort et réel (pas seulement théorique) pour justifier notre choix produit « humain clique Submit, jamais d'envoi automatique » — un projet open source majeur a cessé d'exister sous cette forme suite à une pression de plateforme.*

110. Le code original d'auto-candidature subsiste dans des forks communautaires (ex. `levg88/Auto_Jobs_Applier_AI_Agent`), dont le README reconnaît lui-même : « This tool... is intended for use at your own risk... Users are advised to comply with the terms of service of relevant platforms... The use of automated tools for job applications may carry risks, including potential impacts on user accounts. »
   → *Source : raw.githubusercontent.com/levg88/Auto_Jobs_Applier_AI_Agent/main/README.md (lu directement).*
   → *Conséquence : même les forks qui perpétuent l'auto-candidature intégrale documentent eux-mêmes le risque de bannissement — ce risque n'est pas une spéculation de notre part.*


### JobWizard (bonus — trouvé en cours de recherche, jobwizard.ai)

111. Outil d'autofill trouvé en cours de recherche, non listé dans la demande initiale mais significatif : revendique « Never shared with model providers, never used for training » ; plans Free (30 remplissages/semaine), Plus (19,99$), Pro (39,99$).
   → *Source : jobwizard.ai (officiel).*
   → *Conséquence : la clause « jamais utilisé pour l'entraînement d'un modèle » est un argument de confiance explicite qu'aucun des grands acteurs (Simplify, JobRight) n'affiche aussi frontalement — bon modèle de formulation pour notre propre politique.*


### Remplissage automatique natif Chrome

112. Chrome propose un « Enhanced Autofill » (Paramètres &gt; Autofill and passwords &gt; Enhanced autofill) permettant, pour un compte Google connecté, de remplir des données étendues (passeport, permis de conduire, véhicule, Google Wallet), et une fonctionnalité « Fill more fields with smarter form understanding » — mais « Not all websites and forms are compatible with smarter form understanding. » Rien n'est spécifique aux candidatures d'emploi.
   → *Source : support.google.com/chrome/answer/142893 (page officielle).*
   → *Conséquence : l'autofill natif Chrome couvre des formulaires génériques (identité/paiement/voyage), pas les questions spécifiques de candidature (screening questions, exigences légales) — notre copilote reste nécessaire.*

113. Une fonctionnalité « Auto Browse » / « Find and Fill with Gemini », au-delà de l'autofill classique, est en déploiement (voir point 119). → Conséquence : convergence à moyen terme entre autofill natif et agent généraliste — à surveiller.

### Claude in Chrome (Anthropic)

114. Capacités officielles : « can read what's on a page, click buttons, fill in forms, extract data and scroll through content, including pages behind a login », peut « fill in a form, click through a multi-step flow ».
   → *Source : claude.com/blog/claude-in-chrome-generally-available.*
   → *Conséquence : capacité générique de remplissage confirmée officiellement par Anthropic.*

115. Garde-fous officiels documentés : « Action confirmations for certain high-risk actions such as downloading a file or entering sensitive information », « Granular permissions », allowlists/blocklists pour Team/Enterprise, sites bloqués par défaut (contenu adulte, sites de contenu piraté), demande de permission avant d'accéder à des sites financiers. **CAPTCHA : « Claude is prohibited from Bypassing captchas »** — interdiction documentée explicitement. Un taux d'attaque par injection de prompt aurait été réduit de 23,6% à 11,2% grâce aux garde-fous (chiffre officiel cité dans le blog).
   → *Source : support.claude.com/en/articles/12902428-use-claude-in-chrome-safely, claude.com/blog/claude-for-chrome.*
   → *Conséquence : point de différenciation clair à mettre dans notre spec — comme Claude in Chrome, notre copilote ne doit jamais tenter de contourner un captcha, c'est une règle déjà établie par l'écosystème IA responsable, pas seulement notre choix. Aucune mention spécifique aux formulaires de candidature d'emploi dans cette doc (NON VÉRIFIÉ pour un comportement dédié).*


### ChatGPT agent / Atlas (OpenAI)

116. Cas d'usage explicitement cité par OpenAI : « Find all the job postings I was looking at last week and create a summary of industry trends so I can prepare for interviews » — un exemple de recherche/synthèse, pas de remplissage/soumission de candidature.
   → *Source : openai.com/index/introducing-chatgpt-atlas/.*
   → *Conséquence : OpenAI positionne Atlas sur la préparation de candidature, pas sur le remplissage automatique de formulaire — pas un concurrent frontal documenté sur notre cas d'usage précis.*

117. Garde-fous officiels : « It cannot run code in the browser, download files, or install extensions. It cannot access other apps on your computer or file system. It will pause to ensure you're watching it take actions on specific sensitive sites such as financial institutions », avec un « watch mode » déclenché sur contextes sensibles, et confirmation utilisateur requise avant actions à impact réel. OpenAI reconnaît lui-même le risque d'injection d'instructions cachées (prompt injection) sur une page web ou dans un e-mail, et que « our safeguards will not stop every attack ».
   → *Source : help.openai.com/en/articles/12628199, openai.com/index/introducing-chatgpt-agent/.*
   → *Conséquence : même logique de pause avant action à conséquence réelle que Claude in Chrome ; le risque de prompt injection documenté par OpenAI lui-même est pertinent si notre copilote lit un jour des pages tierces (annonces, formulaires) pour pré-remplir.*


### Perplexity Comet

118. Le centre d'aide officiel documente un contrôle des permissions (Paramètres → Confidentialité et sécurité) et un article dédié « Control what Comet Assistant can use » — accès direct bloqué (403) dans cette recherche, contenu détaillé NON VÉRIFIÉ directement. La description officielle reprise via recherche indique que l'assistant « can act by clicking, typing, submitting forms, and autofilling details », avec des cas d'usage comme une réservation de vol menée « jusqu'à l'étape de confirmation de paiement ». Perplexity communique avant tout sur la sécurité face à l'injection de prompt (perplexity.ai/hub/blog/how-we-built-security-into-comet-from-day-one).
   → *Source : pages officielles citées, accès direct partiellement bloqué.*
   → *Conséquence : POSSIBLE AMBIGUÏTÉ à surveiller — « submitting forms » est listé explicitement dans la description officielle, contrairement à Claude in Chrome/ChatGPT agent qui insistent plus fortement sur la pause de confirmation ; à vérifier manuellement avant d'affirmer que Comet s'arrête toujours avant l'action finale.*


### Gemini in Chrome / Auto Browse (Google)

119. « Auto Browse » (Gemini 3) est « designed to shift routine web interactions such as filling out forms, gathering data, and planning itineraries from the user to a digital agent », peut « fill in forms for you, for example, with information from a PDF ».
   → *Source : blog.google/products-and-platforms/products/chrome/gemini-3-auto-browse/ (billet officiel Google, lu directement).*
   → *Conséquence : concurrent potentiel sur le remplissage générique de formulaire, officiellement documenté.*

120. Garde-fou officiel explicite : « auto browse is designed to pause and explicitly ask for your confirmation or prompt you to complete some tasks like making a purchase or posting on social media. » Déploiement : « rolling out starting today to AI Pro and AI Ultra subscribers in the US » (fin janvier 2026) — payant et limité géographiquement aux États-Unis à la date citée. Aucune mention de gestion de CAPTCHA dans ce billet.
   → *Source : même billet officiel.*
   → *Conséquence : même garde-fou volontaire que Claude in Chrome/ChatGPT agent — Google documente la même limite que notre choix de design ; fonctionnalité pas encore disponible pour un étudiant EPFL en Suisse à la date du rapport, fenêtre de différenciation encore ouverte.*


### Tableau comparatif

| Outil | Modèle | Envoi final | ATS couverts (officiel) | Traction (CWS) | Prix | Point fort | Point faible principal |
|---|---|---|---|---|---|---|---|
| Simplify Copilot | Extension navigateur | Humain | Workday, Lever, Greenhouse, Ashby, iCIMS, Taleo (+100 boards) | ~600k, 4,9/5 | Freemium (NON VÉRIFIÉ en détail) | Leader de traction, discours confiance CWS soigné | Écart CWS (4,9) vs Trustpilot (3,0, avis utilisateurs) |
| LazyApply | Extension + envoi serveur | **Automatique** | LinkedIn, Indeed, Greenhouse, Dice, ZipRecruiter | ~20k, 3,2/5 | 99-999$/an | Volume brut élevé | Trustpilot 2,1/5 (avis utilisateurs), partage marketing explicite |
| JobRight Autofill / Agent | Extension (Autofill) + bêta fermée (Agent) | Humain (Autofill) / auto en bêta fermée (Agent) | « 90% des ATS majeurs » (non listés tous) | ~200-300k, 4,9/5 | Freemium → 14,99-69,99$ | Scope Gmail minimal et documenté | Agent vendu en pricing mais verrouillé waitlist (avis utilisateurs) |
| Teal | Extension | Humain (implicite) | « 40+ job boards » non listés | ~200k, 4,9/5 | NON VÉRIFIÉ | Rédaction IA réponses ouvertes | Permissions/ATS non publiés en détail |
| Huntr | Extension | Humain | Générique, LinkedIn/Indeed | &gt;90k, 4,8/5 | 100 gratuites puis ~30-40$/mois | Admet ses limites publiquement | Pas de liste ATS précise |
| Careerflow | Extension | Humain (implicite) | Greenhouse, Workday, Lever + autres | ~200k (chiffres incohérents) | 8,99-44,99$ | Monétisation par quota claire | Chiffres CWS incohérents entre sources |
| Jobscan | Extension (add-on) | Humain (implicite) | iCIMS/Lever/Greenhouse/Taleo (scanner, pas forcément autofill) | &gt;500k | NON VÉRIFIÉ | Produit d'analyse CV déjà installé | Autofill en add-on secondaire, peu détaillé |
| Sonara | Déclenchement manuel puis **envoi auto par Sonara** | **Automatique après clic** | NON VÉRIFIÉ liste | NON VÉRIFIÉ | NON VÉRIFIÉ | — | Historique instable (arrêt/relance), facturation comportementale citée |
| Massive | Robot serveur | **Automatique**, revendique l'indétectabilité | NON VÉRIFIÉ liste | — | NON VÉRIFIÉ | — | Promesse publique d'indétectabilité + données utilisées pour entraîner un modèle IA |
| JobCopilot | Compte web + extension | Humain (revendiqué explicitement) | Non listé précisément | ~10k (extension seule) vs 100k (plateforme) | Abonnement (NON VÉRIFIÉ montant) | Phrase « you stay in control » très claire | Partage avec « partners/affiliates » non nommés |
| Wonsulting AutoApply | NON VÉRIFIÉ (extension/service) | Humain (revendiqué) | NON VÉRIFIÉ | NON VÉRIFIÉ | ~19,99$/mois | — | Quasi tout NON VÉRIFIÉ (pages marketing seulement) |
| Swooped | Extension | Humain (revendiqué explicitement) | LinkedIn, Indeed, Workday, Greenhouse, Lever, Workable +50 | ~10k (fiche) vs 630k (marketing) | Gratuit + payant (montant NON VÉRIFIÉ) | Distinction officielle intégration profonde/générique | Écart marketing/CWS, avis sur compétences inventées |
| AIHawk (historique) | Robot local (Selenium), auto-apply | **Automatique** (version historique, abandonnée par l'auteur d'origine) | Large (LinkedIn et autres, non ATS-spécifique) | 31,8k étoiles GitHub (projet pivoté) | Gratuit, open source | Transparence radicale sur les risques (README) | Projet d'origine abandonné sous pression LinkedIn |
| JobWizard | Extension | NON VÉRIFIÉ précisément | NON VÉRIFIÉ | NON VÉRIFIÉ | Free / 19,99$ / 39,99$ | Clause anti-entraînement IA explicite | Peu de données indépendantes disponibles |
| Autofill natif Chrome | Navigateur natif | Humain | Formulaires génériques, pas ATS-spécifique | — | Gratuit | Omniprésent, zéro installation | Ne couvre pas les questions de candidature spécifiques |
| Claude in Chrome | Agent généraliste | Confirmation humaine sur actions à risque (documentée) | Générique | — | Abonnement Claude | Interdiction documentée de contourner les captchas | Pas de garde-fou dédié aux candidatures |
| ChatGPT Atlas/agent | Agent généraliste | Pause de confirmation sur sites sensibles (documentée) | Générique | — | Abonnement ChatGPT | Reconnaît lui-même le risque de prompt injection | Pas positionné sur le remplissage de candidature |
| Perplexity Comet | Agent généraliste | Ambigu — « submitting forms » listé explicitement (à vérifier) | Générique | — | Abonnement Comet | — | Garde-fou de confirmation finale moins explicite que les autres (NON VÉRIFIÉ) |
| Gemini Auto Browse | Agent généraliste (navigateur) | Pause de confirmation documentée | Générique | — | AI Pro/Ultra, US uniquement | Même garde-fou volontaire que nous | Pas encore disponible hors US à la date du rapport |

### Leçons à voler / erreurs à éviter (8-12 points concrets)

121. Toujours garder l'utilisateur comme dernier clic avant l'envoi : c'est déjà la norme affichée par les leaders (Simplify, JobCopilot, Swooped le disent tous explicitement et textuellement) — ne pas en faire un argument marketing unique, mais une hygiène de base non négociable.
122. Ne jamais revendiquer l'indétectabilité (contre-exemple Massive) : c'est un risque juridique/réputation assumé publiquement par un concurrent, strictement à éviter.
123. Ne jamais remplir un champ caché/honeypot ni un champ non visible pour l'utilisateur (cf. le piège anti-bot maison observé chez Workday) : un adaptateur « qui remplit tout » ferait passer l'utilisateur pour un robot.
124. Publier une liste d'ATS couverts précise et vérifiable : aucun concurrent majeur ne le fait clairement (tous restent vagues : « 90% des ATS majeurs », « 40+ job boards ») — c'est un vrai différenciateur de confiance à faible coût.
125. Si un accès à la boîte mail est un jour nécessaire, copier le modèle JobRight : scope minimal documenté explicitement (« uniquement les codes de vérification »), jamais un scope large type lecture complète, et suppression des tokens à la déconnexion.
126. Ne jamais inventer une compétence/expérience absente du CV source (plainte récurrente en avis utilisateurs chez Swooped et JobRight) : toujours citer la source exacte du champ pré-rempli, avec un score de confiance visible.
127. Afficher un score de confiance ou une indication de source par champ : aucun concurrent majeur analysé ne le propose clairement — différenciateur UX réel et peu coûteux à construire.
128. Comparer avant d'écraser : plusieurs ATS pré-remplissent déjà nativement (Workday « Use My Last Application », SmartRecruiters resume parsing) — le copilote doit agir après ces mécanismes natifs, jamais les écraser aveuglément.
129. S'aligner sur la règle déjà établie par les agents IA légitimes (« jamais contourner un captcha », documentée explicitement par Claude in Chrome) — c'est un standard de l'écosystème, pas une concession de notre part.
130. Être radicalement transparent sur la facturation et le renouvellement (contre-exemples LazyApply et Sonara, critiqués en avis utilisateurs pour des pratiques agressives) : pas de clause de renouvellement liée à un volume d'usage caché dans les CGU.
131. Construire un adaptateur par étape détectée plutôt qu'une séquence fixe, en particulier pour Workday où la structure varie énormément par tenant (compte obligatoire ou non, sections masquées, Self Identify uniquement US) — ne jamais supposer une structure universelle.
132. Ne jamais afficher une fonctionnalité en bêta/liste d'attente comme si elle était disponible (contre-exemple JobRight Agent, critiqué en avis utilisateurs pour cet écart) — la transparence sur l'état réel d'une fonctionnalité évite une déception coûteuse en confiance.

---

## P3. E-mails de suivi

133. **HackerRank** : le centre d'aide candidat officiel séparé (candidatesupport.hackerrank.com) documente l'existence d'un « test invitation email » sans jamais nommer de domaine/adresse d'expéditeur précis ; le contact support officiel confirmé est `candidate-care@hackerrank.com` (ce n'est pas l'expéditeur des invitations).
   → *Source : candidatesupport.hackerrank.com/hc/en-us/articles/4402913804435, .../articles/7734678532.*
   → *Conséquence : NON VÉRIFIÉ pour l'adresse d'envoi des invitations — ne pas coder de règle de classement par domaine fixe.*

134. **CodeSignal** : centre d'aide candidat officiel confirmé (support.codesignal.com), accès direct bloqué (403) dans cette recherche, aucun domaine d'expéditeur trouvé dans les extraits accessibles. → NON VÉRIFIÉ.
135. **Codility** : la page officielle « How to Invite Candidates » recommande elle-même aux recruteurs de vérifier que les liens envoyés pointent bien vers `codility.com` en cas de doute — confirmation officielle indirecte du domaine des LIENS, pas d'une adresse d'expéditeur fixe.
   → *Source : support.codility.com/hc/en-us/articles/360043826673.*
   → *Conséquence : règle possible = détecter un lien `codility.com` dans le corps du message, pas un expéditeur fixe.*

136. **TestGorilla** : deux centres d'aide officiels distincts (clients et candidats) confirmés ; **adresse d'envoi confirmée officiellement** : « Candidate invitations come from hello@testgorilla.com. »
   → *Source : support.testgorilla.com/hc/en-us/articles/9027616233371.*
   → *Conséquence : règle fiable et directement codable pour le classeur Kairo.*

137. **HireVue** : les pages d'aide officielles candidat précisent que l'invitation « vient de l'équipe de recrutement de l'entreprise » — donc PAS d'un domaine HireVue fixe, structurellement variable par employeur.
   → *Source : hirevuesupport.zendesk.com/hc/en-us/articles/360028139312.*
   → *Conséquence : ne jamais coder de règle par domaine fixe pour HireVue — classer plutôt par mots-clés dans le corps (« HireVue », lien hirevue.com) plutôt que par expéditeur.*

138. **Karat** : CGU candidat officielles (karat.com/candidate-termsofuse/) et FAQ officielle (karat.com/trust-center/) confirmées comme existantes ; support confirmé `support@karat.com` ; aucune page officielle ne documente l'adresse d'expédition des invitations. → NON VÉRIFIÉ.
139. **SHL** : la plateforme candidat TalentCentral est documentée officiellement (support.shl.com) avec un flux d'invitation décrit (lien, délai, création de compte), mais aucun domaine/adresse d'expéditeur cité dans les pages accessibles. → NON VÉRIFIÉ.
140. **Pymetrics / Harver** : le rachat de Pymetrics par Harver est confirmé par un communiqué officiel Harver (harver.com/press/pymetrics-customizable-capabilities/) — un candidat peut donc légitimement voir les deux noms selon l'ancienneté du déploiement client. Aucun domaine d'expéditeur officiellement documenté trouvé. → NON VÉRIFIÉ pour l'adresse.
141. **SmartRecruiters (bonus, suivi d'e-mail)** : la notification automatique par défaut à la candidature s'intitule « Thank You for Applying to [m_brand_name] » (point 44) ; domaine d'expédition précis NON VÉRIFIÉ.
142. **Greenhouse (rappel, voir points 12-13)** : domaines no-reply confirmés `no-reply@greenhouse.io`, `no-reply@us.greenhouse-mail.io`, `no-reply@eu.greenhouse-mail.io`, `no-reply@anz.greenhouse.io`, avec possibilité de domaine personnalisé par client pour les rappels d'entretien.
143. **Ashby scheduling** : « Direct Booking » et « Candidate Availability Links » documentés officiellement, PLUS une page « Email Domain Setup » qui permet à chaque client Ashby de configurer son propre domaine d'envoi.
   → *Source : docs.ashbyhq.com/direct-booking-and-candidate-availability-links, docs.ashbyhq.com/emails-and-candidate-texting.*
   → *Conséquence : piège documenté officiellement — un classifieur basé sur un domaine fixe `ashbyhq.com` est structurellement incomplet pour Ashby ; mieux vaut matcher sur l'URL du lien de réservation que sur l'expéditeur.*

144. **Greenhouse scheduling (self-scheduling)** : documentation officielle complète du flux, avec un token obligatoire `{{INTERVIEW_REQUEST_LINK}}` dans le modèle d'e-mail et une fenêtre de réservation ≥24h.
   → *Source : support.greenhouse.io/hc/en-us/articles/4409526364443, .../4409534692507.*
   → *Conséquence : signal fiable = présence du token/URL de réservation dans le corps, pas un domaine expéditeur figé.*

145. **Calendly** : flux documenté officiellement (clic → créneau → confirmation automatique par e-mail) ; **adresse d'envoi confirmée officiellement** : « Sent from notifications@calendly.com » pour les notifications système, l'invitation de rendez-vous elle-même partant du calendrier de l'hôte (donc du recruteur).
   → *Source : calendly.com/help/calendly-scheduling-notifications.*
   → *Conséquence : détecter `notifications@calendly.com` pour les notifications système, et le domaine `calendly.com` dans un lien pour l'invitation elle-même — Calendly n'étant pas un ATS, il est branché par n'importe quel recruteur individuellement.*

146. **GoodTime / ModernLoop** : outils de planification officiellement documentés (portail de marque + e-mail/SMS/WhatsApp pour GoodTime ; « Zero Click Scheduling » pour ModernLoop), mais aucun domaine expéditeur fixe documenté — ils envoient souvent depuis le domaine du client recruteur.
   → *Source : modernloop.com/scheduling/, goodtime.io/blog/talent-operations/best-interview-scheduling-software/.*
   → *Conséquence : NON VÉRIFIÉ, détection par domaine générique probablement impossible pour ces deux outils — privilégier la détection par mots-clés/liens dans le corps.*


---

## P4. Recherche académique sur le remplissage de formulaires web par LLM (2024-2026)

147. **Mind2Web** (arXiv:2306.06070, abstract lu directement) : plus de 2000 tâches, 137 sites, 31 domaines ; conclusion explicite des auteurs : « substantial room to improve towards truly generalizable agents » — même le papier fondateur du domaine ne revendique aucune fiabilité suffisante pour de la production. Des chiffres plus détaillés circulant dans la littérature secondaire (≈52% de succès par étape en cross-task, ≈39% en cross-site/cross-domain — chute nette dès qu'un site n'a pas été vu à l'entraînement) sont repris via des sources croisées, pas lus mot à mot dans le corps du papier par les agents de recherche. → Source : arxiv.org/abs/2306.06070.
148. **WebArena** (arXiv:2307.13854, abstract lu directement) : GPT-4 atteint 14,41% de succès bout-en-bout contre 78,24% pour un humain sur des tâches web réalistes.
   → *Source : arxiv.org/abs/2307.13854.*
   → *Conséquence : un agent généraliste sans garde-fous échoue sur ~85% des tâches web réalistes — argument fort pour garder l'humain qui relit et clique Submit.*

149. **WebVoyager** (arXiv:2401.13919) : 59,1% de succès en multimodal (GPT-4V) sur 15 sites réels, contre 40,1% en texte seul et 30,8% pour GPT-4 « All Tools » ; l'évaluation automatique est elle-même validée à 85,3% d'accord avec un jugement humain. → Source : arxiv.org/abs/2401.13919.
150. **WorkArena** (arXiv:2403.07718) : 33 tâches sur la vraie plateforme ServiceNow ; l'abstract confirme un « considerable gap » vers l'automatisation complète. Des chiffres détaillés circulant dans la littérature secondaire donnent 42,7% de réussite globale pour GPT-4, avec un sous-score « Forms » à 40% et un sous-score « List-filter » à **0%** pour tous les modèles testés.
   → *Source : arxiv.org/abs/2403.07718 (abstract direct ; détails via sources secondaires, non lus mot à mot).*
   → *Conséquence directe et très pertinente : le sous-test le plus proche de notre cas d'usage réel (listes déroulantes, filtres) obtient un score nul pour tous les modèles — exactement le type de champ (listes de ville, dropdowns custom) identifié comme à risque dans notre spec.*

151. **Mind2Web-Live** (arXiv:2406.12373) : benchmark plus récent évaluant des agents sur des sites web réellement en ligne (pas des captures figées) ; taux de succès cité de 23,1% pour les meilleurs agents. → Source : arxiv.org/abs/2406.12373 (via source secondaire, non lu en entier).
152. **FormFactory** (arXiv:2506.01520, abstract lu directement) : benchmark dédié spécifiquement au remplissage de formulaires multimodal ; conclusion textuelle de l'abstract : **« no model surpasses 5% accuracy »** — le papier le plus directement pertinent pour notre cas d'usage, et le verdict le plus sévère. Des détails secondaires évoquent un taux de clic &lt;10%, une complétion bout-en-bout &lt;2%, et 0% de succès pour tous les modèles sur les widgets non standards (dropdowns personnalisés) alors que cette tâche est « fairly simple for humans ». → Source : arxiv.org/abs/2506.01520.
153. **FormGym** (arXiv:2506.14079) : moins de 1% de réussite en vision pure, mais 2% → 56% quand l'agent dispose d'un outil dédié de localisation de champ.
   → *Source : arxiv.org/abs/2506.14079 (via source secondaire).*
   → *Conséquence : la littérature elle-même suggère qu'un outil spécialisé de localisation/mapping de champ (notre adaptateur par ATS) améliore radicalement la fiabilité par rapport à un agent de vision générique seul — validation indirecte de notre architecture.*

154. **Synthèse pour la spec** : aucun benchmark 2023-2026 (Mind2Web, WebArena, WebVoyager, WorkArena, Mind2Web-Live, FormFactory, FormGym) ne rapporte une fiabilité zero-shot suffisante sur un formulaire inconnu pour justifier un envoi automatique sans relecture humaine. FormFactory, le plus proche de notre cas, donne le chiffre le plus sévère (&lt;5%) ; WorkArena isole précisément le sous-cas des listes déroulantes à 0% ; FormGym montre qu'un outil spécialisé (pas un agent de vision générique) change radicalement la donne. C'est la justification académique la plus solide, sourcée à l'abstract arXiv, du choix produit « architecture par adaptateurs ATS spécifiques + humain qui relit et clique Submit », par opposition à un simple agent généraliste plug-and-play sur un formulaire jamais vu.

---

## ATS et outils — ce qui n'a pas pu être vérifié

- **Lever** : adresse exacte de l'e-mail d'accusé de réception candidat (domaine `hire.lever.co` probable par analogie avec d'autres e-mails système, mais jamais confirmé texte-à-texte sur une page d'aide officielle lue en entier).
- **Ashby** : framework front exact du formulaire, version précise de reCAPTCHA (v3 vs Enterprise), objet exact de l'e-mail de confirmation, texte/URL fixe de la page de confirmation (configurables par client, donc variables par construction).
- **SmartRecruiters** : adresse exacte d'expéditeur de l'e-mail de confirmation, déclaration officielle de SmartRecruiters sur son choix d'utiliser DataDome, présence confirmée de shadow DOM dans le formulaire `oneclick-ui` lui-même (observée seulement sur la page d'annonce, le formulaire protégé par DataDome n'a pas pu être chargé hors navigateur réel).
- **Workday** : statut officiel de `data-automation-id` comme convention publique (observé dans le code, non documenté comme contrat par Workday), identifiants précis des champs du formulaire de candidature réel (après connexion, non atteint dans cette recherche), partie locale exacte des adresses d'envoi, CGU candidat (variables par tenant/pays), mécanisme d'authentification exact des Web Services SOAP.
- **Second cercle** : existence même d'une quelconque API candidat publique chez iCIMS, Taleo/Oracle, SuccessFactors ou Jobvite (toutes gated derrière des programmes partenaires/clients, documentation d'absence plutôt que documentation positive).
- **Part de marché des ATS 2025-2026** : aucune source chiffrée fiable et méthodologiquement transparente trouvée ; les chiffres disponibles sont contradictoires d'un facteur 3 à 9 selon la source — ne pas citer de pourcentage dans la spec.
- **Teal, Huntr, Careerflow, Jobscan** : permissions Chrome Web Store exactes (notamment présence ou non de `debugger`), scopes Gmail, scores de confiance par champ — accès direct aux pages officielles bloqué (403) ou non confirmé dans cette recherche.
- **Wonsulting AutoApply et « Massive »** : pour Wonsulting, le modèle technique exact (extension vs service centralisé) et la liste précise des ATS couverts restent flous (seulement des pages marketing/checkout atteintes) ; « Massive » a finalement été identifié (usemassive.com) après qu'une première passe de recherche n'ait rien trouvé — à surveiller comme signal que certains concurrents peuvent être mal indexés par les moteurs de recherche grand public.
- **Comet (Perplexity)** : le comportement exact avant une soumission de formulaire (pause de confirmation systématique ou non) reste ambigu — page d'aide officielle dédiée inaccessible (403) dans cette recherche, et la description officielle générale liste « submitting forms » sans la nuance de confirmation que documentent explicitement Claude in Chrome et ChatGPT agent.
- **Partie 3** : pour la quasi-totalité des plateformes de test technique/psychométrique (HackerRank, CodeSignal, Codility, HireVue, Karat, SHL, Pymetrics/Harver), aucune page d'aide officielle ne documente un domaine ou une adresse d'expéditeur fixe et exploitable pour un classeur automatique — seuls TestGorilla (`hello@testgorilla.com`) et Calendly (`notifications@calendly.com`) ont une adresse confirmée à la source primaire.
- **Partie 4** : les chiffres détaillés au-delà des abstracts (répartitions fines de Mind2Web, WorkArena, Mind2Web-Live, FormGym) proviennent de sources secondaires croisant les papiers, pas d'une lecture mot à mot du PDF complet — seuls les abstracts de Mind2Web, WebArena, WebVoyager et FormFactory ont été lus directement.
- **Simplify** : liste exacte des permissions Chrome Web Store (deux lectures de la même fiche se contredisent — l'une ne montre aucune permission technique, l'autre en liste une dizaine incluant un accès `*://*/*`).

## ATS et outils — surprises

- **AIHawk**, le projet open source le plus connu d'auto-candidature IA (31 777 étoiles GitHub), a complètement abandonné ce créneau — vérifié par appel direct `gh api`, le dépôt historique résout aujourd'hui vers un outil générique de navigation furtive anti-détection, sous pression documentée (de façon non totalement revérifiée mais citée dans plusieurs issues GitHub) de LinkedIn ayant fait bannir ses contributeurs. C'est le cas d'école réel, pas théorique, du risque juridique/plateforme de l'auto-apply agressif.
- **Lever**, pourtant un ATS majeur largement utilisé, ne donne aucun accès API aux questions personnalisées du formulaire — et son propre README officiel le dit en toutes lettres : « does not expose custom questions, custom fields, or selectableOptions ». Greenhouse, à l'inverse, expose volontairement un schéma de formulaire quasi complet (y compris conformité RGPD et questions démographiques) via une API publique sans clé — alors que des ATS plus récents et mieux financés (Ashby, SmartRecruiters) protègent cette même donnée derrière une authentification.
- Le benchmark académique le plus directement pertinent pour notre cas d'usage (FormFactory, formulaires web réels) donne moins de 5% de réussite pour TOUS les modèles testés ; et le sous-test « listes déroulantes/filtres » de WorkArena tombe à 0% de réussite pour tous les modèles — exactement le type de champ (listes de ville, menus custom) identifié a priori comme à risque. Ça valide fortement une architecture par adaptateurs spécifiques par ATS plutôt qu'un simple agent générique.
- Les quatre agents de navigateur grand public documentent OFFICIELLEMENT la même règle produit que la nôtre (pause et confirmation humaine avant action à conséquence réelle, interdiction explicite de contourner les captchas chez Claude in Chrome) — notre différenciateur n'est donc pas « humain dans la boucle » en soi (déjà un standard affiché par l'industrie IA responsable ET par les leaders du secteur candidature comme Simplify/JobCopilot/Swooped), mais la spécialisation ATS profonde qu'aucun agent généraliste ne propose.
- **Workday**, souvent perçu comme la forteresse la plus complexe, n'a aucun captcha tiers (reCAPTCHA/hCaptcha/Turnstile) dans son script candidat — seulement un champ honeypot fait maison — alors que **SmartRecruiters**, moins connu du grand public, protège son formulaire de candidature par **DataDome**, une solution anti-bot nettement plus agressive que ce qu'utilisent Greenhouse ou Ashby (reCAPTCHA) ou Lever (hCaptcha).
- La « part de marché des ATS » n'a tout simplement aucune source publique fiable : même des estimations de taille de marché total pour la même période varient d'un facteur 6 selon la source (2,65 à 17,22 milliards de dollars) — un signal que ce segment est mal couvert par la recherche de marché accessible librement.
- Un concurrent identifié en cours de recherche (**Massive**) revendique explicitement et publiquement, dans sa propre documentation officielle, que les employeurs « ne peuvent pas détecter » que la candidature est passée par leur robot — une promesse d'indétectabilité assumée ouvertement, à l'opposé total de notre positionnement, et qui combine ce risque avec une clause de partage de données à des fins publicitaires et d'entraînement de modèle IA.
- Un endpoint non documenté officiellement par Ashby (`jobs.ashbyhq.com/api/non-user-graphql?op=ApiJobPosting`) renvoie en réalité le schéma complet du formulaire sans authentification, alors que l'API publique officiellement documentée par Ashby, elle, ne le fait pas — un raccourci technique réel existe donc, mais il n'est contractualisé nulle part et peut disparaître sans préavis.
