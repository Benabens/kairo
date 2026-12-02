# Manifeste de Simplify Copilot — relevé de faits (07/10/2026)

Méthode : CRX via `clients2.google.com/service/update2/crx` (id lu dans
`COPILOT-RESEARCH.md` pt.70), dézippé par `unzip` (en-tête CRX3 sans souci). Brut hors dépôt :
scratchpad session, `simplify/extracted/` (`manifest.json` + `remoteConfig.json`).

- **Identifiant** : `pbanhockgagggenencehbnadejlgchfc` · **Version** : `3.1.8` (inchangée
  depuis le pt.70 du 06/10) · **manifest_version** : `3`
- **permissions** (10, exactes) : `activeTab, alarms, cookies, contextMenus, offscreen,
  storage, tabs, unlimitedStorage, webNavigation, webRequest`
- **optional_permissions** : absente (pas de clé) · **host_permissions** : `*://*/*` ·
  **optional_host_permissions** : absente (pas de clé)
- **content_scripts.matches** : 2 entrées, toutes `*://*/*` (une `document_end`/tous cadres,
  une `document_start`/cadre principal) — pas de matches par ATS. Reconnaissance par site via
  `remoteConfig.json` embarqué (7,6 Mo) : **57 ATS/portails** par URL (Workday, Greenhouse,
  Lever, AshbyHQ, ICIMS, Taleo, SmartRecruiters, Workable, BambooHR, Jobvite, Recruitee,
  SuccessFactors, OracleCloud, Teamtailor… + portails maison Amazon/Apple/Google/Meta/Tesla)
- **externally_connectable** : `https://*.simplify.jobs/*, https://*.village.do/*,
  https://*.village.ai/*`

## Réponse nette

**`debugger` ABSENTE** — ni `permissions`, ni `optional_permissions` (inexistante), ni
ailleurs. Tranche la contradiction du pt.73 : la liste à 10 permissions ci-dessus était la
bonne lecture.

## Grep sur le code du paquet (8 `.js` + `remoteConfig.json` + HTML/CSS/JSON)

`chrome.debugger` : **0** · `Input.dispatch*` : **0**. Simplify pré-remplit par événements
synthétiques, pas `chrome.debugger`. Tranche Q2/§5.1 : le leader du secteur n'en a pas besoin.
